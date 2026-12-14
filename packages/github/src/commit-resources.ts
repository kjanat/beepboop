import { Effect, Schema } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { checkRunsSchema, commitSchema, commitStatusSchema, comparisonSchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';

export type CommitComparison = Decoded<typeof comparisonSchema>;
export type GitHubCommit = Decoded<typeof commitSchema>;
export type CommitCheckRuns = Decoded<typeof checkRunsSchema>;
export type CombinedCommitStatus = Decoded<typeof commitStatusSchema>;

export function compareCommits(
	github: GitHubRequests,
	repository: string,
	base: string,
	head: string,
	token: string,
): Effect.Effect<CommitComparison, DomainError> {
	return readEndpoint(github, comparisonSchema, token, 'GET /repos/{owner}/{repo}/compare/{basehead}', {
		...restRepository(repository),
		basehead: `${base}...${head}`,
	});
}

export function readCommitAtRef(
	github: GitHubRequests,
	repository: string,
	ref: string,
	token: string,
): Effect.Effect<GitHubCommit | undefined, DomainError> {
	return readEndpoint(github, Schema.NullOr(commitSchema), token, 'GET /repos/{owner}/{repo}/commits/{ref}', {
		...restRepository(repository),
		ref,
	})
		.pipe(Effect.map(found => found ?? undefined));
}

export function readExistingCommit(
	github: GitHubRequests,
	repository: string,
	sha: string,
	token: string,
): Effect.Effect<GitHubCommit, DomainError> {
	return readEndpoint(github, commitSchema, token, 'GET /repos/{owner}/{repo}/commits/{ref}', {
		...restRepository(repository),
		ref: sha,
	});
}

export function listLatestCommitCheckRuns(
	github: GitHubRequests,
	repository: string,
	sha: string,
	token: string,
): Effect.Effect<CommitCheckRuns, DomainError> {
	return readEndpoint(github, checkRunsSchema, token, 'GET /repos/{owner}/{repo}/commits/{ref}/check-runs', {
		...restRepository(repository),
		ref: sha,
		per_page: 100,
		filter: 'latest',
	});
}

export function readCombinedCommitStatus(
	github: GitHubRequests,
	repository: string,
	sha: string,
	token: string,
): Effect.Effect<CombinedCommitStatus, DomainError> {
	return readEndpoint(github, commitStatusSchema, token, 'GET /repos/{owner}/{repo}/commits/{ref}/status', {
		...restRepository(repository),
		ref: sha,
	});
}
