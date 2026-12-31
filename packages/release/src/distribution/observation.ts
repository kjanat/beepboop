import { Effect, Schema } from 'effect';
import { isGitFileMode } from '@/domain/git-file-modes.ts';
import { shaSchema } from '@/domain/parsing/schema-result.ts';
import { tagKind } from '@/domain/ref-policy.ts';
import type { RefPlan, RefState } from '@/domain/refs.ts';
import { isWorkflowPath, workflowPath } from '@/domain/workflow-path.ts';
import { readExistingGitRef } from '@/github/git-ref-resources.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { gitCommitSchema, repositorySchema, workflowRunSchema } from '@/github/resources.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

const tree = Schema.Struct({
	truncated: Schema.Boolean,
	tree: Schema.Array(Schema.Struct({
		path: Schema.String,
		type: Schema.String,
		mode: Schema.String,
		sha: shaSchema,
		size: Schema.optional(Schema.Finite),
	})),
});
const comparison = Schema.Struct({
	status: Schema.String,
	merge_base_commit: Schema.Struct({ sha: shaSchema }),
	commits: Schema.Array(Schema.Struct({
		sha: shaSchema,
		parents: Schema.Array(Schema.Struct({ sha: shaSchema })),
		commit: Schema.Struct({ tree: Schema.Struct({ sha: shaSchema }) }),
	})),
});

/** Observe a distribution already published by the execution's completed, bound workflow. */
export function observedDistribution(
	gateway: RepositoryGateway,
	execution: Execution,
	refs: RefState[],
	modulePrefixes: readonly string[] = [],
	sourceSha = execution.sourceSha,
	sourceBranch?: string,
) {
	return Effect.gen(function*() {
		const workflow = execution.workflow;
		const policy = workflow?.refs;
		if (
			!workflow || !policy?.distribution || policy.phase !== 'version' || !execution.version
			|| execution.runId === undefined || execution.runAttempt === undefined
			|| !execution.workflowSha
		) return undefined;
		const name = `${policy.prefix}${execution.version}`;
		const ref = refs.find(ref => ref.name === name);
		if (!ref || ref.commit === sourceSha) return undefined;
		const names = [...new Set([name, ...modulePrefixes.map(prefix => `${prefix}${execution.version}`)])];
		const publicationRefs: RefState[] = [];
		for (const name of names) {
			const required = refs.find(candidate => candidate.name === name);
			if (!required || required.commit !== ref.commit || required.oid === required.commit) return undefined;
			publicationRefs.push(required);
		}
		const token = yield* gateway.token(execution.repository, execution.repositoryId, {
			contents: 'read',
			actions: 'read',
		});
		const run = yield* readEndpoint(
			gateway,
			workflowRunSchema,
			token,
			'GET /repos/{owner}/{repo}/actions/runs/{run_id}',
			{ ...restRepository(execution.repository), run_id: execution.runId },
		);
		if (
			run.status !== 'completed' || run.conclusion !== 'success' || run.repository.id !== execution.repositoryId
			|| run.path !== workflowPath(workflow.file) || run.head_sha !== execution.workflowSha
			|| run.run_attempt !== execution.runAttempt
		) return undefined;
		const source = yield* readEndpoint(
			gateway,
			gitCommitSchema,
			token,
			'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
			{ ...restRepository(execution.repository), commit_sha: sourceSha },
		);
		const commit = yield* readEndpoint(
			gateway,
			gitCommitSchema,
			token,
			'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
			{ ...restRepository(execution.repository), commit_sha: ref.commit },
		);
		if (
			commit.parents.length !== 1 || commit.parents[0]?.sha !== sourceSha
			|| (tagKind(policy) === 'signed' && commit.verification.verified !== true)
		) return undefined;
		const author = yield* readEndpoint(
			gateway,
			Schema.Struct({ author: Schema.NullOr(Schema.Struct({ id: Schema.Finite })) }),
			token,
			'GET /repos/{owner}/{repo}/commits/{ref}',
			{ ...restRepository(execution.repository), ref: ref.commit },
		);
		const bot = yield* gateway.botIdentity;
		if (author.author?.id !== bot.id) return undefined;
		const before = yield* readEndpoint(gateway, tree, token, 'GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
			...restRepository(execution.repository),
			tree_sha: source.tree.sha,
			recursive: '1',
		});
		const after = yield* readEndpoint(gateway, tree, token, 'GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
			...restRepository(execution.repository),
			tree_sha: commit.tree.sha,
			recursive: '1',
		});
		if (before.truncated || after.truncated) return undefined;
		const paths = policy.distribution.files;
		if (
			!paths.length || new Set(paths).size !== paths.length
			|| paths.some(path =>
				!path || path.startsWith('/') || path.includes('\\')
				|| path.split('/').some(part => !part || part === '.' || part === '..' || part.toLowerCase() === '.git')
				|| path.toLowerCase() === '.github' || path.toLowerCase() === '.github/workflows'
				|| isWorkflowPath(path.toLowerCase())
			)
		) return undefined;
		const old = new Map(before.tree.filter(entry => entry.type !== 'tree').map(entry => [entry.path, entry]));
		const current = new Map(after.tree.filter(entry => entry.type !== 'tree').map(entry => [entry.path, entry]));
		for (const path of paths) {
			const file = current.get(path);
			if (file?.type !== 'blob' || !isGitFileMode(file.mode) || !file.size || file.size < 0) {
				return undefined;
			}
		}
		for (const path of new Set([...old.keys(), ...current.keys()])) {
			const a = old.get(path), b = current.get(path);
			if (!paths.includes(path) && (a?.sha !== b?.sha || a?.mode !== b?.mode || a?.type !== b?.type)) return undefined;
		}
		const repository = yield* readEndpoint(gateway, repositorySchema, token, 'GET /repos/{owner}/{repo}', {
			...restRepository(execution.repository),
		});
		if (
			repository.id !== execution.repositoryId
			|| repository.full_name.toLowerCase() !== execution.repository.toLowerCase()
		) return undefined;
		const branch = sourceBranch ?? repository.default_branch;
		const head = yield* readExistingGitRef(gateway, execution.repository, 'heads', branch, token);
		if (head.object.type !== 'commit') return undefined;
		let ancestry: typeof comparison.Type.commits[number] | undefined;
		for (let page = 1;; page++) {
			const compared = yield* readEndpoint(gateway, comparison, token, 'GET /repos/{owner}/{repo}/compare/{basehead}', {
				...restRepository(execution.repository),
				basehead: `${sourceSha}...${head.object.sha}`,
				per_page: 100,
				page: page,
			});
			if (compared.status !== 'ahead' || compared.merge_base_commit.sha !== sourceSha) return undefined;
			ancestry = compared.commits.find(candidate =>
				candidate.parents.length === 2
				&& candidate.parents[0]?.sha === sourceSha && candidate.parents[1]?.sha === ref.commit
				&& candidate.commit.tree.sha === source.tree.sha
			);
			if (ancestry || compared.commits.length < 100) break;
		}
		if (!ancestry) return undefined;
		const verified = yield* readEndpoint(
			gateway,
			gitCommitSchema,
			token,
			'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
			{ ...restRepository(execution.repository), commit_sha: ancestry.sha },
		);
		if (
			verified.verification.verified !== true || verified.tree.sha !== source.tree.sha || verified.parents.length !== 2
			|| verified.parents[0]?.sha !== sourceSha || verified.parents[1]?.sha !== ref.commit
		) return undefined;
		return {
			repository: execution.repository,
			executionId: execution.id,
			version: execution.version,
			changes: publicationRefs.map(ref => ({
				name: ref.name,
				expected: ref.oid,
				commit: ref.commit,
				annotated: true,
				signed: true,
			})),
			distribution: {
				sourceSha,
				commit: ref.commit,
				tree: commit.tree.sha,
				ancestryCommit: ancestry.sha,
				branch,
				expected: sourceSha,
			},
		} satisfies RefPlan;
	});
}
