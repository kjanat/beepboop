import { GitHubError, makeGitHub } from '@kjanat/effect-octokit';
import { boundedErrorBody } from '@kjanat/effect-octokit/transport';
import { Clock, Context, Data, Effect, Layer } from 'effect';
import { HttpBody } from 'effect/http';
import { decode } from '@/domain/parsing/schema-result.ts';
import { preconditionDiagnostic } from '@/domain/problems/diagnostics.ts';
import type { ApiError } from '@/domain/problems/domain-error.ts';
import { DomainError, domainError, invalid, upstream } from '@/domain/problems/domain-error.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { parseRetryAfter } from '@/kernel/http/http-date.ts';
import { retryTransient } from '@/kernel/http/retry.ts';
import type { Contract, Decoded } from '@/kernel/schema/structs.ts';

export type GitHubMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
export const githubApiVersion = '2026-03-10';

export interface GitHubRequests {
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

export const githubRequest = Effect.fn('GitHub.request')(function*(
	transport: Fetcher,
	path: string,
	token: string,
	method: GitHubMethod = 'GET',
	body?: unknown,
	readOnlyGraphql = false,
) {
	const clock = yield* Clock.Clock;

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
	const route = `${method} ${path.split('?')[0]}`;
	const safeRead = method === 'GET' || readOnlyGraphql;
	const maxAttempts = 3;
	let attempt = 0;
	const client = yield* makeGitHub({
		baseUrl: githubApiOrigin,
		auth: token || undefined,
		apiVersion: githubApiVersion,
		userAgent: githubUserAgent,
		headers: { 'content-type': 'application/json' },
		followRedirects: false,
		decodeErrorBody: boundedErrorBody({ maxBytes: 8192, timeout: '2 seconds' }),
		fetch: (url, init) =>
			transport(url, {
				...init,
				signal: init.signal
					? AbortSignal.any([init.signal, AbortSignal.timeout(20_000)])
					: AbortSignal.timeout(20_000),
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
	const answered = Effect.gen(function*() {
		attempt++;
		const request = client.raw(`${method} ${path}`, body === undefined ? undefined : { data: HttpBody.jsonUnsafe(body) });
		const response = yield* request.pipe(
			Effect.catch((error): Effect.Effect<null, DomainError | ServerError> => {
				const { status, headers } = error;
				if (status === 404 && method === 'GET') return Effect.succeed(null);
				if (status === undefined) return Effect.fail(upstream('github', `GitHub unreachable on ${route}`));
				if (status >= 200 && status < 300) {
					return Effect.fail(upstream('github', `GitHub sent invalid JSON on ${route}`));
				}
				const detail = detailOf(error.data);
				const accepted = headers?.['x-accepted-github-permissions'];
				const message = `GitHub HTTP ${status} on ${route}${detail ? `: ${detail}` : ''}${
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
			catch: () => upstream('github', `GitHub sent invalid JSON on ${route}`),
		});
	});
	return yield* answered.pipe(
		retryTransient<ServerError | DomainError>({
			attempts: maxAttempts,
			delay: 500,
			while: failure => failure._tag === 'ServerError',
		}),
		Effect.catchTag('ServerError', ({ message }) => upstream('github', message)),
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
		call,
		read: (schema, path, token, method, body) => readGitHubResource(call, schema, path, token, method, body),
	};
}

export function githubTransportLayer(transport: Fetcher): Layer.Layer<GitHubTransport> {
	return Layer.succeed(GitHubTransport, githubRequests(transport));
}
