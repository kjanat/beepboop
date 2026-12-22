import { Effect, Schema } from 'effect';
import { GraphQL } from 'effect/graphql';
import type { PullRequestBranchPolicy, PullRequestDraft } from '@/automation/preparation-pull-requests.ts';
import {
	enableAutoMerge,
	publishedPullRequest,
	pullRequest,
	refreshPullRequest,
} from '@/automation/preparation-pull-requests.ts';
import { previousRender } from '@/automation/previous-pull-request-render.ts';
import type { StageSetup } from '@/automation/setup-revision.ts';
import { configurationPath } from '@/domain/configuration/path.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { decode, textSchema } from '@/domain/parsing/schema-result.ts';
import { fromJson } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { isSetupBranch, setupBranches } from '@/domain/setup-branches.ts';
import type { AutoMergeMethod } from '@/domain/setup-terms.ts';
import { autoMergeMethods } from '@/domain/setup-terms.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import { githubWebUrl } from '@/github/origins.ts';
import { readDefaultBranch } from '@/github/repositories.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { comparisonSchema, pullSchema, repositorySchema } from '@/github/resources.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { placeBlock, setupBlock, withStatus } from '@/setup/blocks.ts';
import { editOnlyMigratesBeginOperationFromPromoteToRelease } from '@/setup/workflows/begin-operation-promote-to-release-migration.ts';

export interface SetupProposalRewrite {
	readonly stage?: StageSetup;
	readonly previouslyGeneratedSetupEdits: Edit[];
	readonly existingPull?: number | undefined;
	readonly takeOver?: boolean;
}

function setupProposalBranchPolicy(
	gateway: RepositoryGateway,
	snapshot: Pick<Snapshot, 'repository' | 'sha'>,
	branch: string,
	rewrite: SetupProposalRewrite | undefined,
	stage?: StageSetup,
): PullRequestBranchPolicy {
	const { name, id } = snapshot.repository;
	return {
		editsAlreadyOnBranch: rewrite?.previouslyGeneratedSetupEdits ?? [],
		checkExistingBranchBeforeCommit: (branchHead, token) =>
			Effect.gen(function*() {
				if (!rewrite || rewrite.takeOver === true) return;
				const changed =
					(yield* readEndpoint(gateway, comparisonSchema, token, 'GET /repos/{owner}/{repo}/compare/{basehead}', {
						...restRepository(name),
						basehead: `${snapshot.sha}...${branchHead}`,
					})).files;
				if (
					changed.length >= 300
					|| changed.some(file => !rewrite.previouslyGeneratedSetupEdits.some(edit => edit.path === file.filename))
				) {
					return yield* precondition('Setup branch contains unrelated changes; review it before refreshing');
				}
				for (const edit of rewrite.previouslyGeneratedSetupEdits) {
					if ((yield* gateway.file(name, edit.path, branchHead, token)) !== edit.after) {
						return yield* precondition(`Setup branch was edited: ${edit.path}`);
					}
				}
			}),
		commitParent: 'snapshot',
		forcePush: true,
		checkBeforeBranchUpdate: (branchHead, token) =>
			Effect.gen(function*() {
				if (rewrite?.existingPull === undefined) return;
				const pull = yield* readEndpoint(gateway, pullSchema, token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}', {
					...restRepository(name),
					pull_number: rewrite.existingPull,
				});
				if (
					pull.state !== 'open' || pull.head.sha !== branchHead || pull.head.ref !== branch
					|| pull.head.repo.id !== id
				) return yield* precondition('Setup pull request changed during refresh');
			}),
		pullRequestBody: (raw, existing, token, head) =>
			Effect.gen(function*() {
				const body = stage ? yield* stage(raw, head, existing?.html_url) : raw;
				if (!existing) return `${setupBlock(body)}\n`;
				const previousBody = typeof existing.body === 'string' ? existing.body : '';
				return placeBlock(
					previousBody,
					setupBlock(body),
					yield* previousRender(gateway, name, existing.number, previousBody, token),
				);
			}),
		kind: 'setup',
	};
}

export function setupProposalPullRequest<R = never>(
	gateway: RepositoryGateway,
	draft: Omit<PullRequestDraft<R>, 'branchPolicy'> & SetupProposalRewrite,
): Effect.Effect<{ url: string; head: string }, DomainError, R> {
	const { previouslyGeneratedSetupEdits, existingPull, takeOver, stage, ...pull } = draft;
	return pullRequest(gateway, {
		...pull,
		branchPolicy: setupProposalBranchPolicy(gateway, draft.snapshot, draft.branch, {
			previouslyGeneratedSetupEdits,
			existingPull,
			...(takeOver === undefined ? {} : { takeOver }),
		}, stage),
	});
}

/** Refresh the setup documentation without creating an empty commit or overwriting branch edits. */
export function refreshSetupProposalPullRequest(
	gateway: RepositoryGateway,
	snapshot: Snapshot,
	branch: string,
	title: string,
	body: string,
	expectedHead: string,
	stage?: StageSetup,
): Effect.Effect<{ url: string; head: string }, DomainError> {
	return refreshPullRequest(
		gateway,
		snapshot,
		branch,
		title,
		body,
		expectedHead,
		setupProposalBranchPolicy(gateway, snapshot, branch, undefined, stage),
	);
}

function generatedComparison(gateway: RepositoryGateway, name: string, head: string, token: string) {
	return Effect.gen(function*() {
		const base = yield* readDefaultBranch(gateway, name, token);
		const comparison = yield* readEndpoint(
			gateway,
			comparisonSchema,
			token,
			'GET /repos/{owner}/{repo}/compare/{basehead}',
			{ ...restRepository(name), basehead: `${base}...${head}` },
		);
		const commits = comparison.commits;
		if (!commits.length || commits.length !== comparison.ahead_by || commits.at(-1)?.sha !== head) {
			return undefined;
		}
		const bot = yield* gateway.botIdentity;
		const generated = commits.every(commit => commit.author?.id === bot.id && commit.commit.verification.verified);
		return generated ? comparison : undefined;
	});
}
export function generatedFiles(
	gateway: RepositoryGateway,
	name: string,
	id: number,
	head: string,
): Effect.Effect<Edit[] | undefined, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(name, id, { contents: 'read' });
		const comparison = yield* generatedComparison(gateway, name, head, token);
		if (!comparison) return undefined;
		const files = comparison.files;
		if (files.length >= 300) return undefined;
		const mergeBase = comparison.merge_base_commit.sha;
		const paths = yield* Effect.fromResult(decode(mutableArray(textSchema), files.map(file => file.filename)));
		return yield* Effect.forEach(paths, path => {
			return Effect.all({
				path: Effect.succeed(path),
				before: gateway.file(name, path, mergeBase, token).pipe(Effect.map(content => content ?? '')),
				after: gateway.file(name, path, head, token).pipe(Effect.map(content => content ?? '')),
			});
		}, { concurrency: ioConcurrency });
	});
}
export function setupHead(
	gateway: RepositoryGateway,
	name: string,
	id: number,
	branch: string,
): Effect.Effect<string | null, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(name, id);
		const ref = yield* readGitRef(gateway, name, 'heads', branch, token);
		return ref ? ref.object.sha : null;
	});
}
/** Inspect the existing setup proposal; automatic maintenance never opens a replacement PR. */
export function openSetupPull(gateway: RepositoryGateway, name: string, id: number): Effect.Effect<
	{ number: number; head: string; branch: string; url: string; body: string } | undefined,
	DomainError
> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(name, id, { contents: 'read', pull_requests: 'read' });
		const rows: Decoded<typeof pullSchema>[] = [];
		for (const branch of setupBranches) {
			rows.push(
				...yield* readEndpoint(gateway, mutableArray(pullSchema), token, 'GET /repos/{owner}/{repo}/pulls', {
					...restRepository(name),
					state: 'open',
					head: `${name.split('/')[0]}:${branch}`,
				}),
			);
		}
		if (rows.length > 1) return yield* precondition('Multiple open setup pull requests');
		const pull = rows[0];
		if (!pull) return;
		if (pull.head.repo.id !== id || !isSetupBranch(pull.head.ref)) {
			return yield* precondition('Setup pull request repository mismatch');
		}
		return {
			number: pull.number,
			head: pull.head.sha,
			branch: pull.head.ref,
			url: pull.html_url,
			body: typeof pull.body === 'string' ? pull.body : '',
		};
	});
}
function setupPullNumber(name: string, url: string): number | undefined {
	const parsed = githubWebUrl(url);
	const prefix = `/${name}/pull/`;
	const number = parsed && !parsed.search && !parsed.hash && parsed.pathname.startsWith(prefix)
		? parsed.pathname.slice(prefix.length)
		: '';
	return re2(/^[1-9][0-9]*$/).test(number) ? Number(number) : undefined;
}
export function setupMerge(
	gateway: RepositoryGateway,
	name: string,
	id: number,
	url: string,
): Effect.Effect<{ sha: string; body: string } | undefined, DomainError> {
	return Effect.gen(function*() {
		const number = setupPullNumber(name, url);
		if (number === undefined) return undefined;
		const token = yield* gateway.token(name, id, { contents: 'read', pull_requests: 'read' });
		const pull = yield* readEndpoint(gateway, pullSchema, token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}', {
			...restRepository(name),
			pull_number: number,
		});
		if (pull.merged !== true || pull.head.repo.id !== id || !isSetupBranch(pull.head.ref)) {
			return undefined;
		}
		const sha = yield* gateway.mergeCommit(name, number, token);
		return sha === undefined ? undefined : { sha, body: typeof pull.body === 'string' ? pull.body : '' };
	});
}
export const setupAutoMerge = {
	workflows: 'This setup PR edits workflows, so it waits for your review. Beepboop left auto-merge off.',
	revoked:
		'Beepboop turned off auto-merge. The updated proposal changes more than the file format, so it waits for your review.',
	settings:
		'This setup PR changes settings beyond the file format, so it waits for your review. Beepboop left auto-merge off.',
	disallowed: "Auto-merge is off in this repository's settings. Merge this setup PR yourself.",
	enabled: (method: AutoMergeMethod) =>
		`Beepboop turned on ${method} auto-merge. GitHub merges this setup PR once its required checks pass.`,
};
export function proposalScope(
	edits: Edit[],
	format: unknown,
): Effect.Effect<'format' | 'workflows' | 'settings', DomainError> {
	return Effect.gen(function*() {
		const workflowEdits = edits.filter(edit => edit.path !== configurationPath);
		if (!workflowEdits.every(editOnlyMigratesBeginOperationFromPromoteToRelease)) return 'workflows';
		const configurationEdit = edits.find(edit => edit.path === configurationPath);
		if (configurationEdit === undefined && workflowEdits.length) return 'format';
		const rewritten = yield* fromJson(configurationEdit?.after ?? 'null');
		return structurallyEqual(rewritten, format) ? 'format' : 'settings';
	});
}
const disableSchema = Schema.NullOr(mutableStruct({
	disablePullRequestAutoMerge: Schema.NullOr(mutableStruct({
		pullRequest: mutableStruct({ autoMergeRequest: Schema.NullOr(mutableStruct({ mergeMethod: Schema.String })) }),
	})),
}));
const DisablePullRequestAutoMerge = GraphQL.mutation('DisablePullRequestAutoMerge', {
	document: `mutation DisablePullRequestAutoMerge($id: ID!) {
		disablePullRequestAutoMerge(input: { pullRequestId: $id }) {
			pullRequest { autoMergeRequest { mergeMethod } }
		}
	}`,
	variables: { id: Schema.String },
	result: disableSchema,
});

export function revokeAutoMerge(
	gateway: RepositoryGateway,
	name: string,
	id: number,
	number: number,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(name, id, { contents: 'write', pull_requests: 'write' });
		const pull = yield* readEndpoint(gateway, pullSchema, token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}', {
			...restRepository(name),
			pull_number: number,
		});
		const bot = yield* gateway.botIdentity;
		if (pull.auto_merge?.enabled_by?.login !== bot.login) return;
		const response = yield* gateway.graphql(
			token,
			DisablePullRequestAutoMerge,
			{ id: pull.node_id },
		).pipe(Effect.mapError(error =>
			error.problem.code === 'precondition'
				? precondition(`Auto-merge stays on for ${name}#${number}: ${error.message}`)
				: error
		));
		if (!response?.disablePullRequestAutoMerge || response.disablePullRequestAutoMerge.pullRequest.autoMergeRequest) {
			return yield* precondition(`Auto-merge stays on for ${name}#${number}: GitHub kept the auto-merge request`);
		}
		yield* gateway.endpoint(token, 'POST /repos/{owner}/{repo}/issues/{issue_number}/comments', {
			...restRepository(name),
			issue_number: number,
			...({ body: setupAutoMerge.revoked }),
		})
			.pipe(
				Effect.ignore,
			);
	});
}
export function autoMergeSetup(
	gateway: RepositoryGateway,
	name: string,
	id: number,
	url: string,
	edits: Edit[],
	format: unknown,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const number = setupPullNumber(name, url);
		if (number === undefined) return yield* precondition('Invalid setup PR identity');
		const token = yield* gateway.token(name, id, { contents: 'write', pull_requests: 'write' });
		const comment = (body: string) =>
			gateway.endpoint(token, 'POST /repos/{owner}/{repo}/issues/{issue_number}/comments', {
				...restRepository(name),
				issue_number: number,
				...({ body }),
			}).pipe(Effect.ignore);
		const scope = yield* proposalScope(edits, format);
		if (scope !== 'format') return yield* comment(setupAutoMerge[scope]);
		const settings = yield* readEndpoint(gateway, repositorySchema, token, 'GET /repos/{owner}/{repo}', {
			...restRepository(name),
		});
		const allowed = {
			squash: settings.allow_squash_merge,
			merge: settings.allow_merge_commit,
			rebase: settings.allow_rebase_merge,
		};
		const method = autoMergeMethods.find(entry => allowed[entry] === true);
		if (settings.allow_auto_merge !== true || !method) return yield* comment(setupAutoMerge.disallowed);
		const result = yield* enableAutoMerge(gateway, name, id, url, method, 'setup PR');
		if (result.state === 'enabled') yield* comment(setupAutoMerge.enabled(method));
	});
}
/** Update only the bot's status section, including when a human changed the proposal branch. */
export function setupStatus(
	gateway: RepositoryGateway,
	name: string,
	id: number,
	number: number,
	status: string,
	proposal?: { title: string; body: string; head: string },
): Effect.Effect<boolean, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(name, id, { pull_requests: 'write' });
		const pull = yield* readEndpoint(gateway, pullSchema, token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}', {
			...restRepository(name),
			pull_number: number,
		});
		if (
			pull.state !== 'open' || !isSetupBranch(pull.head.ref) || pull.head.repo.id !== id
			|| (proposal && proposal.head !== pull.head.sha)
		) return false;
		const current = typeof pull.body === 'string' ? pull.body : '';
		const body = proposal === undefined
			? withStatus(current, status)
			: placeBlock(
				current,
				setupBlock(proposal.body, status),
				yield* previousRender(gateway, name, number, current, token),
			);
		const title = proposal && proposal.title !== pull.title ? { title: proposal.title } : {};
		const updated = body !== current || 'title' in title
			? yield* readEndpoint(
				gateway,
				pullSchema,
				token,
				'PATCH /repos/{owner}/{repo}/pulls/{pull_number}',
				{
					...restRepository(name),
					pull_number: number,
					...({ body, ...title }),
				},
			)
			: pull;
		return publishedPullRequest(updated, {
			repositoryId: id,
			branch: pull.head.ref,
			head: pull.head.sha,
			base: pull.base.repo.default_branch,
			body,
			number,
		});
	});
}
