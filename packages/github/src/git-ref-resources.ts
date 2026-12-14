import { Effect, Schema } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { gitRefSchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';

export type GitRef = Decoded<typeof gitRefSchema>;
export type GitRefNamespace = 'tags' | 'heads';
export const gitRefNamespaces: readonly GitRefNamespace[] = ['tags', 'heads'];

export function readGitRef(
	github: GitHubRequests,
	repository: string,
	namespace: GitRefNamespace,
	name: string,
	token: string,
): Effect.Effect<GitRef | undefined, DomainError> {
	return readEndpoint(github, Schema.NullOr(gitRefSchema), token, 'GET /repos/{owner}/{repo}/git/ref/{ref}', {
		...restRepository(repository),
		ref: `${namespace}/${name}`,
	}).pipe(
		Effect.map(found => found ?? undefined),
	);
}

export function readExistingGitRef(
	github: GitHubRequests,
	repository: string,
	namespace: GitRefNamespace,
	name: string,
	token: string,
): Effect.Effect<GitRef, DomainError> {
	return readEndpoint(github, gitRefSchema, token, 'GET /repos/{owner}/{repo}/git/ref/{ref}', {
		...restRepository(repository),
		ref: `${namespace}/${name}`,
	});
}
