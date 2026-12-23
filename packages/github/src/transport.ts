import { createHash } from 'node:crypto';
import type { ArgumentsOf, Route } from '@kjanat/effect-octokit';
import type { GitHubOperation } from '@kjanat/effect-octokit/graphql';
import type { GitRepository } from '@kjanat/effect-octokit/refs';
import { Context, Effect, Layer, Stream } from 'effect';
import type { GraphQL } from 'effect/graphql';
import { maxVersionFileBytes } from '@/domain/compact-edit.ts';
import { decode } from '@/domain/parsing/schema-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition, upstream } from '@/domain/problems/domain-error.ts';
import type { GitHubAuth } from '@/github/execute.ts';
import { execute, GitHubRejection } from '@/github/execute.ts';
import { githubGraphql } from '@/github/graphql.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';
import { re2 } from '@/kernel/text/re2.ts';

export type { GitHubAuth } from '@/github/execute.ts';
export { GitHubRejection, githubApiVersion, makeGitHubClient, rateLimited } from '@/github/execute.ts';

import { repositoryNameParts } from '@/domain/repository-name.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import type { Contract, Decoded } from '@/kernel/schema/structs.ts';

export type { ArgumentsOf, Route };

export function restRepository(name: string): { owner: string; repo: string } {
	const parts = repositoryNameParts(name);
	return { owner: parts?.owner ?? '', repo: parts?.repository ?? '' };
}

export function gitRepository(fetch: Fetcher, repository: string, auth?: string): GitRepository {
	return {
		...restRepository(repository),
		fetch: (input, init) => fetch(input, { ...init, redirect: 'follow' }),
		auth,
		userAgent: githubUserAgent,
	};
}

export interface GitHubRequests {
	scanBlob?(
		token: string,
		name: string,
		oid: string,
		size: number,
		consume: (chunk: Uint8Array) => Effect.Effect<void, DomainError>,
	): Effect.Effect<void, DomainError>;
	rawBlob?(token: string, name: string, oid: string, size: number): Effect.Effect<string, DomainError>;
	gitRemote?(repository: string, token: string): GitRepository;
	endpoint<R extends Route>(
		token: GitHubAuth,
		route: R,
		...args: ArgumentsOf<R>
	): Effect.Effect<unknown, DomainError>;

	graphql<Op extends GitHubOperation>(
		token: string,
		operation: Op,
		variables: GraphQL.Variables<Op>,
	): Effect.Effect<GraphQL.Result<Op>, DomainError>;
}
export type GitHubRead = <R extends Extract<Route, `GET ${string}`>>(
	route: R,
	...args: ArgumentsOf<R>
) => Effect.Effect<unknown, DomainError>;
export function githubEndpoint<R extends Route>(
	transport: Fetcher,
	token: GitHubAuth,
	route: R,
	...args: ArgumentsOf<R>
): Effect.Effect<unknown, DomainError> {
	return restEndpoint(transport)(token, route, ...args);
}

export const unsupportedFile = 'Unsupported file';

// Contents JSON omits the body above 1 MiB. Keep retries, auth and GHES routing
// on the same client, but enforce the exact Git size while consuming raw media.
export function scanBlob(transport: Fetcher, baseUrl = githubApiOrigin): NonNullable<GitHubRequests['scanBlob']> {
	return (token, name, oid, size, consume) => {
		if (!shaPattern.test(oid) || !Number.isSafeInteger(size) || size < 0 || size > maxVersionFileBytes) {
			return Effect.fail(precondition(`Invalid Git blob or size exceeds ${maxVersionFileBytes} bytes`));
		}
		const route = 'GET /repos/{owner}/{repo}/git/blobs/{file_sha}';
		return execute(transport, route, token, client => Effect.gen(function*() {
			const hash = createHash('sha1').update(`blob ${size}\0`);
			let offset = 0;
			const mismatch = () => precondition(`Git blob ${oid} does not match its advertised size of ${size} bytes`);
			yield* client.bodyStream(route, {
				...restRepository(name),
				file_sha: oid,
				headers: { accept: 'application/vnd.github.raw+json' },
			}).pipe(Stream.runForEach(chunk => {
				if (chunk.byteLength > size - offset) return Effect.fail(mismatch());
				hash.update(chunk);
				offset += chunk.byteLength;
				return consume(chunk);
			}));
			if (offset !== size) return yield* mismatch();
			if (hash.digest('hex') !== oid) return yield* precondition(`Git blob does not match expected OID ${oid}`);
		}), { baseUrl });
	};
}

export function restBlob(transport: Fetcher, baseUrl = githubApiOrigin): NonNullable<GitHubRequests['rawBlob']> {
	const scan = scanBlob(transport, baseUrl);
	return (token, name, oid, size) => Effect.gen(function*() {
		const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
		let text = '';
		const invalid = () => precondition(`${unsupportedFile}: Git blob ${oid} is not valid UTF-8`);
		// An invalid encoding may be skipped by optional readers. Always verify
		// the object ID first so corruption cannot be mistaken for binary data.
		let malformed = false;
		yield* scan(token, name, oid, size, chunk => Effect.sync(() => {
			if (malformed) return;
			try {
				text += decoder.decode(chunk, { stream: true });
			} catch {
				malformed = true;
			}
		}));
		if (malformed) return yield* invalid();
		return yield* Effect.try({
			try: () => text + decoder.decode(),
			catch: invalid,
		});
	});
}

export function restEndpoint(transport: Fetcher, baseUrl = githubApiOrigin): GitHubRequests['endpoint'] {
	return (token, route, ...args) =>
		execute(transport, route, token, client => client.request(route, ...args), { baseUrl }).pipe(
			Effect.flatMap(response => {
				if (response.status === 204) return Effect.succeed(null);
				if (re2(/json/i).test(response.headers['content-type'] ?? '') && response.data !== undefined) {
					return Effect.succeed(response.data);
				}
				const data: unknown = response.data;
				return Effect.try({
					try: (): unknown => JSON.parse(data instanceof ArrayBuffer ? new TextDecoder().decode(data) : String(data)),
					catch: () => upstream('github', `GitHub sent invalid JSON on ${route}`),
				});
			}),
			Effect.catchIf(
				error => route.startsWith('GET ') && error instanceof GitHubRejection && error.status === 404,
				() => Effect.succeed(null),
			),
		);
}

export function readEndpoint<S extends Contract, R extends Route>(
	github: Pick<GitHubRequests, 'endpoint'>,
	schema: S,
	token: GitHubAuth,
	route: R,
	...args: ArgumentsOf<R>
): Effect.Effect<Decoded<S>, DomainError> {
	return github.endpoint(token, route, ...args).pipe(Effect.flatMap(value => Effect.fromResult(decode(schema, value))));
}

export class GitHubTransport extends Context.Service<GitHubTransport, GitHubRequests>()(
	'beepboopbot/github/GitHubTransport',
) {}

export function githubRequests(transport: Fetcher): GitHubRequests {
	return {
		gitRemote: (repository, token) => gitRepository(transport, repository, token),
		endpoint: restEndpoint(transport),
		rawBlob: restBlob(transport),
		scanBlob: scanBlob(transport),
		graphql: (token, operation, variables) => githubGraphql(transport, token, operation, variables),
	};
}
export function githubTransportLayer(transport: Fetcher): Layer.Layer<GitHubTransport> {
	return Layer.succeed(GitHubTransport, githubRequests(transport));
}
