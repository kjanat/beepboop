import type { ArgumentsOf, Route } from '@kjanat/effect-octokit';
import type { GitHubOperation } from '@kjanat/effect-octokit/graphql';
import type { GitRepository } from '@kjanat/effect-octokit/refs';
import { Context, Effect, Layer } from 'effect';
import type { GraphQL } from 'effect/graphql';
import { decode } from '@/domain/parsing/schema-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { upstream } from '@/domain/problems/domain-error.ts';
import type { GitHubAuth } from '@/github/execute.ts';
import { execute, GitHubRejection } from '@/github/execute.ts';
import { githubGraphql } from '@/github/graphql.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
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
	const transport: Fetcher = (input, init) =>
		fetch(input, !auth && init?.redirect === 'error' ? { ...init, redirect: 'follow' } : init);
	return { ...restRepository(repository), fetch: transport, auth, userAgent: githubUserAgent };
}

export interface GitHubRequests {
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
		graphql: (token, operation, variables) => githubGraphql(transport, token, operation, variables),
	};
}
export function githubTransportLayer(transport: Fetcher): Layer.Layer<GitHubTransport> {
	return Layer.succeed(GitHubTransport, githubRequests(transport));
}
