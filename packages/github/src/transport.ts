import type { ArgumentsOf, GitHubClient, GitHubOptions, GitHubResponse, Route } from '@kjanat/effect-octokit';
import { GitHubError, makeGitHub } from '@kjanat/effect-octokit';
import { boundedErrorBody } from '@kjanat/effect-octokit/transport';
import { Clock, Context, Data, Effect, Layer } from 'effect';
import { HttpBody } from 'effect/http';
import { decode } from '@/domain/parsing/schema-result.ts';
import { preconditionDiagnostic } from '@/domain/problems/diagnostics.ts';
import type { ApiError } from '@/domain/problems/domain-error.ts';
import { DomainError, domainError, invalid, upstream } from '@/domain/problems/domain-error.ts';
import { repositoryNameParts } from '@/domain/repository-name.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import { cancelStream } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { parseRetryAfter } from '@/kernel/http/http-date.ts';
import { retryTransient } from '@/kernel/http/retry.ts';
import type { Contract, Decoded } from '@/kernel/schema/structs.ts';

export type { ArgumentsOf, Route };

export type GitHubMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export const githubApiVersion = '2026-03-10';

export function restRepository(name: string): { owner: string; repo: string } {
	const parts = repositoryNameParts(name);
	return { owner: parts?.owner ?? '', repo: parts?.repository ?? '' };
}

export interface GitHubRequests {
	endpoint<R extends Route>(
		token: string,
		route: R,
		...args: ArgumentsOf<R>
	): Effect.Effect<unknown, DomainError>;

	call(
		path: string,
		token: string,
		method?: GitHubMethod,
		body?: unknown,
		readOnlyGraphql?: boolean,
	): Effect.Effect<unknown, DomainError>;
	read<S extends Contract>(
		schema: S,
		path: string,
		token: string,
		method?: GitHubMethod,
		body?: unknown,
	): Effect.Effect<Decoded<S>, DomainError>;
}

// GitHub signals a rate limit by GraphQL error type RATE_LIMITED with HTTP 200, or by HTTP 403 or 429 naming the limit.
export function rateLimited(message: string, type?: string): boolean {
	return type === 'RATE_LIMITED' || /rate limit|HTTP 429/i.test(message);
}
function detailOf(body: unknown): string {
	if (typeof body === 'object' && body !== null && 'message' in body) return String(body.message);
	if (typeof body === 'string') return body.slice(0, 200);
	return body === undefined ? '' : JSON.stringify(body)?.slice(0, 200) ?? '';
}

class ServerError extends Data.TaggedError('ServerError')<{ readonly message: string }> {}

function githubRejectionProblem(status: number, message: string, retryAt: number | undefined): ApiError {
	if (retryAt !== undefined) return { code: 'upstream', service: 'github', retryable: true };
	if (status === 401 || status === 403) return { code: 'forbidden', reason: message };
	return { code: 'precondition', diagnostics: [preconditionDiagnostic(message)] };
}

export class GitHubRejection extends DomainError {
	constructor(readonly status: number, message: string, readonly retryAt?: number) {
		super({ problem: githubRejectionProblem(status, message, retryAt), message });
	}
}

export const makeGitHubClient = Effect.fnUntraced(function*(transport: Fetcher, options: GitHubOptions = {}) {
	const responses = new Set<Response>();
	yield* Effect.addFinalizer(() => Effect.forEach(responses, response => {
		const body = response.body;
		return body && !body.locked ? cancelStream(() => body.cancel()) : Effect.void;
	}, { concurrency: 'unbounded', discard: true }));
	return yield* makeGitHub({
		baseUrl: githubApiOrigin,
		apiVersion: githubApiVersion,
		userAgent: githubUserAgent,
		headers: { 'content-type': 'application/json' },
		followRedirects: false,
		decodeErrorBody: boundedErrorBody({ maxBytes: 8192, timeout: '2 seconds' }),
		...options,
		fetch: async (url, init) => {
			const deadline = AbortSignal.timeout(20_000);
			const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
			const response = await transport(url, { ...init, signal });
			if (signal.aborted) {
				void response.body?.cancel().catch(() => undefined);
			} else {
				responses.add(response);
			}
			return response;
		},
	});
});

const execute = Effect.fn('GitHub.request')(function*(
	transport: Fetcher,
	operation: string,
	token: string,
	send: (client: GitHubClient) => Effect.Effect<GitHubResponse<unknown>, GitHubError>,
	readOnlyGraphql = false,
) {
	const clock = yield* Clock.Clock;
	let description = operation.split('?')[0] ?? operation;
	const method = operation.split(' ', 1)[0];
	const safeRead = method === 'GET' || readOnlyGraphql;
	const maxAttempts = 3;
	let attempt = 0;
	const answered = Effect.gen(function*() {
		attempt++;
		const client = yield* makeGitHubClient(transport, {
			auth: token || undefined,
			beforeRequest: request => Effect.sync(() => {
				description = `${request.method} ${new URL(request.url).pathname}`;
				return request;
			}),
			afterResponse: response =>
				(response.status === 404 && method === 'GET')
					|| (safeRead && response.status >= 500 && attempt < maxAttempts)
					? Effect.fail(new GitHubError({
						message: 'GitHub request rejected',
						status: response.status,
						headers: response.headers,
					}))
					: Effect.void,
		}).pipe(Effect.mapError(() => invalid('Invalid GitHub client configuration')));
		const request = send(client);
		const response = yield* request.pipe(
			Effect.catch((error): Effect.Effect<null, DomainError | ServerError> => {
				const { status, headers } = error;
				if (status === 404 && method === 'GET') return Effect.succeed(null);
				if (status === undefined) return Effect.fail(upstream('github', `GitHub unreachable on ${description}`));
				if (status >= 200 && status < 300) {
					return Effect.fail(upstream('github', `GitHub sent invalid JSON on ${description}`));
				}
				const detail = detailOf(error.data);
				const accepted = headers?.['x-accepted-github-permissions'];
				const message = `GitHub HTTP ${status} on ${description}${detail ? `: ${detail}` : ''}${
					accepted ? ` (GitHub accepts ${accepted})` : ''
				}`;
				if (status >= 400 && status < 500 && status !== 408) {
					const now = clock.currentTimeMillisUnsafe();
					const retryAt = status === 429 || status === 403 && rateLimited(message)
						? parseRetryAfter(headers?.['retry-after'] ?? '', now) ?? now + 60_000
						: undefined;
					return Effect.fail(new GitHubRejection(status, message, retryAt));
				}
				if (status >= 500 && safeRead) return Effect.fail(new ServerError({ message }));
				return Effect.fail(status >= 500
					? upstream('github', message)
					: domainError({ code: 'precondition', diagnostics: [preconditionDiagnostic(message)] }, message));
			}),
		);
		if (response === null || response.status === 204) return null;
		if (/json/i.test(response.headers['content-type'] ?? '') && response.data !== undefined) return response.data;
		return yield* Effect.try({
			try: (): unknown => JSON.parse(
				response.data instanceof ArrayBuffer ? new TextDecoder().decode(response.data) : String(response.data),
			),
			catch: () => upstream('github', `GitHub sent invalid JSON on ${description}`),
		});
	});
	return yield* answered.pipe(
		Effect.scoped,
		retryTransient<ServerError | DomainError>({
			attempts: maxAttempts,
			delay: 500,
			while: failure => failure._tag === 'ServerError',
		}),
		Effect.catchTag('ServerError', ({ message }) => upstream('github', message)),
	);
});

export function githubEndpoint<R extends Route>(
	transport: Fetcher,
	token: string,
	route: R,
	...args: ArgumentsOf<R>
): Effect.Effect<unknown, DomainError> {
	return execute(transport, route, token, client => client.request(route, ...args));
}

export function readEndpoint<S extends Contract, R extends Route>(
	github: Pick<GitHubRequests, 'endpoint'>,
	schema: S,
	token: string,
	route: R,
	...args: ArgumentsOf<R>
): Effect.Effect<Decoded<S>, DomainError> {
	return github.endpoint(token, route, ...args).pipe(Effect.flatMap(value => Effect.fromResult(decode(schema, value))));
}

export const githubRequest = Effect.fn('GitHub.request')(function*(
	transport: Fetcher,
	path: string,
	token: string,
	method: GitHubMethod = 'GET',
	body?: unknown,
	readOnlyGraphql = false,
) {

	if (!path.startsWith('/')) {
		return yield* invalid('Invalid API path');
	}
	if (
		readOnlyGraphql
		&& !(method === 'POST' && path === '/graphql' && typeof body === 'object' && body !== null && 'query' in body
			&& typeof body.query === 'string' && /^\s*query\b/.test(body.query))
	) {
		return yield* invalid('Read-only retries require a GraphQL query');
	}
	const route = `${method} ${path}`;
	return yield* execute(
		transport,
		route,
		token,
		client => client.raw(route, body === undefined ? undefined : { data: HttpBody.jsonUnsafe(body) }),
		readOnlyGraphql,
	);
});

export class GitHubTransport extends Context.Service<GitHubTransport, GitHubRequests>()(
	'beepboopbot/github/GitHubTransport',
) {}

export function readGitHubResource<S extends Contract>(
	call: GitHubRequests['call'],
	schema: S,
	path: string,
	token: string,
	method?: GitHubMethod,
	body?: unknown,
): Effect.Effect<Decoded<S>, DomainError> {
	return call(path, token, method, body).pipe(Effect.flatMap(value => Effect.fromResult(decode(schema, value))));
}

export function githubRequests(transport: Fetcher): GitHubRequests {
	const call: GitHubRequests['call'] = (path, token, method, body, readOnlyGraphql) =>
		githubRequest(transport, path, token, method, body, readOnlyGraphql);
	return {
		endpoint: (token, route, ...args) => githubEndpoint(transport, token, route, ...args),
		call,
		read: (schema, path, token, method, body) => readGitHubResource(call, schema, path, token, method, body),
	};
}

export function githubTransportLayer(transport: Fetcher): Layer.Layer<GitHubTransport> {
	return Layer.succeed(GitHubTransport, githubRequests(transport));
}
