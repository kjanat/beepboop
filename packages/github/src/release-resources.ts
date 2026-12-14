import type { ArgumentsOf } from '@kjanat/effect-octokit';
import { Effect, Schema } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { GitHubRelease } from '@/github/resources.ts';
import { releaseNotesSchema, releaseSchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { mutableArray } from '@/kernel/schema/structs.ts';

export interface ReleaseNotesRequest {
	readonly tag_name: string;
	readonly target_commitish: string;
}

export function generateReleaseNotes(
	github: GitHubRequests,
	repository: string,
	token: string,
	request: ReleaseNotesRequest,
): Effect.Effect<string, DomainError> {
	return readEndpoint(github, releaseNotesSchema, token, 'POST /repos/{owner}/{repo}/releases/generate-notes', {
		...restRepository(repository),
		...request,
	}).pipe(
		Effect.map(generated => generated.body),
	);
}

export function readReleaseById(
	github: GitHubRequests,
	repository: string,
	releaseId: number,
	token: string,
): Effect.Effect<GitHubRelease | undefined, DomainError> {
	return readEndpoint(github, Schema.NullOr(releaseSchema), token, 'GET /repos/{owner}/{repo}/releases/{release_id}', {
		...restRepository(repository),
		release_id: releaseId,
	}).pipe(
		Effect.map(found => found ?? undefined),
	);
}

export function readExistingReleaseById(
	github: GitHubRequests,
	repository: string,
	releaseId: number,
	token: string,
): Effect.Effect<GitHubRelease, DomainError> {
	return readEndpoint(github, releaseSchema, token, 'GET /repos/{owner}/{repo}/releases/{release_id}', {
		...restRepository(repository),
		release_id: releaseId,
	});
}

export function releaseExists(
	github: GitHubRequests,
	repository: string,
	releaseId: number,
	token: string,
): Effect.Effect<boolean, DomainError> {
	return github.endpoint(token, 'GET /repos/{owner}/{repo}/releases/{release_id}', {
		...restRepository(repository),
		release_id: releaseId,
	}).pipe(Effect.map(found => found !== null));
}

export function readReleaseByTag(
	github: GitHubRequests,
	repository: string,
	tag: string,
	token: string,
): Effect.Effect<GitHubRelease | undefined, DomainError> {
	return readEndpoint(github, Schema.NullOr(releaseSchema), token, 'GET /repos/{owner}/{repo}/releases/tags/{tag}', {
		...restRepository(repository),
		tag,
	}).pipe(Effect.map(found => found ?? undefined));
}

export function listReleases(
	github: GitHubRequests,
	repository: string,
	token: string,
): Effect.Effect<GitHubRelease[], DomainError> {
	return readEndpoint(github, mutableArray(releaseSchema), token, 'GET /repos/{owner}/{repo}/releases', {
		...restRepository(repository),
		per_page: 100,
	});
}

export function createRelease(
	github: GitHubRequests,
	repository: string,
	token: string,
	release: Omit<ArgumentsOf<'POST /repos/{owner}/{repo}/releases'>[0], 'owner' | 'repo'>,
): Effect.Effect<GitHubRelease, DomainError> {
	return readEndpoint(github, releaseSchema, token, 'POST /repos/{owner}/{repo}/releases', {
		...restRepository(repository),
		...release,
	});
}

export function updateRelease(
	github: GitHubRequests,
	repository: string,
	releaseId: number,
	token: string,
	changes: Omit<ArgumentsOf<'PATCH /repos/{owner}/{repo}/releases/{release_id}'>[0], 'owner' | 'repo' | 'release_id'>,
): Effect.Effect<GitHubRelease, DomainError> {
	return readEndpoint(github, releaseSchema, token, 'PATCH /repos/{owner}/{repo}/releases/{release_id}', {
		...restRepository(repository),
		release_id: releaseId,
		...changes,
	});
}

export function deleteRelease(
	github: GitHubRequests,
	repository: string,
	releaseId: number,
	token: string,
): Effect.Effect<unknown, DomainError> {
	return github.endpoint(token, 'DELETE /repos/{owner}/{repo}/releases/{release_id}', {
		...restRepository(repository),
		release_id: releaseId,
	});
}
