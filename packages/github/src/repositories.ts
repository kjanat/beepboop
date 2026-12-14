import type { PublicRepository } from '@kjanat/effect-octokit/refs';
import { publicGitRef } from '@kjanat/effect-octokit/refs';
import { Effect } from 'effect';
import { sha } from '@/domain/parsing/schema-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { commitSchema, comparisonSchema, repositorySchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';

export function defaultRevision(
	github: GitHubRequests,
	name: string,
	token: string,
	remote: PublicRepository,
): Effect.Effect<{ ref: string; sha: string }, DomainError> {
	return Effect.gen(function*() {
		const head = yield* publicGitRef(remote, 'HEAD').pipe(Effect.orElseSucceed(() => undefined));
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
