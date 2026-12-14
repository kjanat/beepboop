import type { GitRepository } from '@kjanat/effect-octokit/refs';
import { defaultBranch, getRef } from '@kjanat/effect-octokit/refs';
import { Effect } from 'effect';
import { sha, textSchema } from '@/domain/parsing/schema-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { commitSchema, comparisonSchema, repositorySchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';

export function defaultRevision(
	github: GitHubRequests,
	name: string,
	token: string,
	remote: GitRepository,
): Effect.Effect<{ ref: string; sha: string }, DomainError> {
	return Effect.gen(function*() {
		const head = yield* getRef(remote, 'HEAD').pipe(Effect.orElseSucceed(() => undefined));
		if (head?.symrefTarget?.startsWith('refs/heads/')) return { ref: head.symrefTarget, sha: head.oid };
		const { default_branch: branch } = yield* readEndpoint(
			github,
			repositorySchema,
			token,
			'GET /repos/{owner}/{repo}',
			{ ...restRepository(name) },
		);
		const commit = yield* readEndpoint(github, commitSchema, token, 'GET /repos/{owner}/{repo}/commits/{ref}', {
			...restRepository(name),
			ref: branch,
		});
		return { ref: `refs/heads/${branch}`, sha: commit.sha };
	});
}

export function repositoryId(github: GitHubRequests, name: string, token: string): Effect.Effect<number, DomainError> {
	return readEndpoint(github, repositorySchema, token, 'GET /repos/{owner}/{repo}', { ...restRepository(name) }).pipe(
		Effect.map(repository => repository.id),
	);
}

export function contains(
	github: GitHubRequests,
	repository: string,
	commit: string,
	target: string,
	token: string,
): Effect.Effect<boolean, DomainError> {
	return Effect.gen(function*() {
		const base = yield* Effect.fromResult(sha(commit));
		const head = yield* Effect.fromResult(sha(target));
		const comparison = yield* readEndpoint(
			github,
			comparisonSchema,
			token,
			'GET /repos/{owner}/{repo}/compare/{basehead}',
			{ ...restRepository(repository), basehead: `${base}...${head}` },
		);
		return comparison.status === 'identical' || comparison.status === 'ahead';
	});
}

const defaultBranchSchema = mutableStruct({ default_branch: textSchema });
export function readDefaultBranch(github: GitHubRequests, repository: string, token: string) {
	return Effect.gen(function*() {
		const remote = github.gitRemote?.(repository, token);
		const branch = remote ? yield* defaultBranch(remote).pipe(Effect.orElseSucceed(() => undefined)) : undefined;
		return branch
			?? (yield* readEndpoint(
				github,
				defaultBranchSchema,
				token,
				'GET /repos/{owner}/{repo}',
				restRepository(repository),
			)).default_branch;
	});
}
