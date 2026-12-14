import type { GitHubClient, GitHubOptions } from '@kjanat/effect-octokit';
import { GitHubError, makeGitHub } from '@kjanat/effect-octokit';
import type { AppCredentials, } from '@kjanat/effect-octokit/app';
import { makeApp } from '@kjanat/effect-octokit/app';
import { boundedErrorBody } from '@kjanat/effect-octokit/transport';
import { Clock, Data, Effect } from 'effect';
import { preconditionDiagnostic } from '@/domain/problems/diagnostics.ts';
import type { ApiError } from '@/domain/problems/domain-error.ts';
import { DomainError, domainError, invalid, upstream } from '@/domain/problems/domain-error.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import { cancelStream } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { parseRetryAfter } from '@/kernel/http/http-date.ts';
import { retryTransient } from '@/kernel/http/retry.ts';

export type GitHubAuth = string | AppCredentials;
export const githubApiVersion = '2026-03-10';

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

export const makeGitHubClient = Effect.fnUntraced(
	function*(transport: Fetcher, options: GitHubOptions = {}, auth?: GitHubAuth) {
		const cleanup: Array<() => Promise<void>> = [];
		yield* Effect.addFinalizer(() =>
			Effect.forEach(cleanup, cancelStream, { concurrency: 'unbounded', discard: true })
		);
		const clientOptions: GitHubOptions = {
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
				const body = response.body;
				if (!body) return response;
				if (signal.aborted) {
					void body.cancel().catch(() => undefined);
				} else if (response.ok) {
					// Octokit's JSON decoder owns the downstream lock. Retain the source reader
					// so scope exit can interrupt a pending read even with an injected fetch.
					const reader = body.getReader();
					cleanup.push(() => {
						const done = reader.cancel();
						reader.releaseLock();
						return done;
					});
					return new Response(
						new ReadableStream<Uint8Array>(
							{
								async pull(controller) {
									const chunk = await reader.read();
									if (chunk.done) controller.close();
									else controller.enqueue(chunk.value);
								},
							},
							{ highWaterMark: 0 },
						),
						response,
					);
				} else {
					cleanup.push(() => body.locked ? Promise.resolve() : body.cancel());
				}
				return response;
			},
		};
		if (typeof auth === 'object') return (yield* makeApp({ ...auth, clientOptions })).client;
		return yield* makeGitHub({ ...clientOptions, auth: auth || options.auth });
	},
);

export const execute = Effect.fn('GitHub.request')(function*<A>(
	transport: Fetcher,
	operation: string,
	token: GitHubAuth,
	send: (client: GitHubClient) => Effect.Effect<A, GitHubError | DomainError>,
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
		}, token).pipe(Effect.mapError(() => invalid('Invalid GitHub client configuration')));
		const request = send(client);
		return yield* request.pipe(
			Effect.catch((error): Effect.Effect<never, DomainError | ServerError> => {
				if (error instanceof DomainError) return Effect.fail(error);
				const { status, headers } = error;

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
				return Effect.fail(
					status >= 500
						? upstream('github', message)
						: domainError({ code: 'precondition', diagnostics: [preconditionDiagnostic(message)] }, message),
				);
			}),
		);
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
