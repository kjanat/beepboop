import { getObject, getRef } from '@kjanat/effect-octokit/refs';
import { Effect, Schema } from 'effect';
import { decode } from '@/domain/parsing/schema-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { gitRefSchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';

export type GitRef = Decoded<typeof gitRefSchema>;
export type GitRefNamespace = 'tags' | 'heads';
export const gitRefNamespaces: readonly GitRefNamespace[] = ['tags', 'heads'];

export function readGitRef(
	github: Pick<GitHubRequests, 'endpoint' | 'gitRemote'>,
	repository: string,
	namespace: GitRefNamespace,
	name: string,
	token: string,
): Effect.Effect<GitRef | undefined, DomainError> {
	const fallback = () =>
		readEndpoint(github, Schema.NullOr(gitRefSchema), token, 'GET /repos/{owner}/{repo}/git/ref/{ref}', {
			...restRepository(repository),
			ref: `${namespace}/${name}`,
		}).pipe(
			Effect.map(found => found ?? undefined),
		);
	const remote = github.gitRemote?.(repository, token);
	if (!remote) return fallback();
	return Effect.gen(function*() {
		const ref = yield* getRef(remote, `refs/${namespace}/${name}`);
		if (!ref) return undefined;
		// A lightweight tag can also point to a tree or blob.
		const type = namespace === 'heads' ? 'commit' : ref.peeled ? 'tag' : (yield* getObject(remote, ref.oid)).kind;
		return { object: { type, sha: ref.oid } };
	}).pipe(Effect.catch(fallback));
}

export function readExistingGitRef(
	github: Pick<GitHubRequests, 'endpoint' | 'gitRemote'>,
	repository: string,
	namespace: GitRefNamespace,
	name: string,
	token: string,
): Effect.Effect<GitRef, DomainError> {
	return readGitRef(github, repository, namespace, name, token).pipe(
		Effect.flatMap(found => Effect.fromResult(decode(gitRefSchema, found ?? null))),
	);
}
