import { scopedFetch } from '@kjanat/effect-octokit/transport';
import { Effect } from 'effect';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import { validRepository } from '@/domain/repository-name.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import { assetError } from '@/github/releases.ts';
import { githubApiVersion } from '@/github/transport.ts';
import { boundedBytes, scopedResponse } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { re2 } from '@/kernel/text/re2.ts';

const operation = 'downloading workflow artifact';
const credentials = /(?:bearer|basic)\s+\S+|(?:authorization|cookie|secret|token|password)\s*[:=]\s*[^\r\n]+/gi;

function downloadFailure(error: unknown, token: string): DomainError {
	const { message, problem } = assetError(undefined, operation);
	const redact = (text: string) =>
		(token ? text.replaceAll(token, '[REDACTED]') : text)
			.replace(re2(/https?:\/\/\S+|\?\S+/gi), '[REDACTED]')
			.replace(re2(credentials), '[REDACTED]');
	const reasons: string[] = [];
	let cause = error;
	let keepOriginal = true;
	while (cause instanceof Error && reasons.length < 5) {
		const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : undefined;
		const reason = cause.message || cause.name;
		reasons.push(code && !reason.includes(code) ? `${reason} (${code})` : reason);
		// Effect logs nested stacks and serializes enumerable properties such as request headers.
		const stack = cause.stack ?? cause.name;
		if (redact(stack) !== stack || Object.keys(cause).some(key => key !== 'code' || code === undefined)) {
			keepOriginal = false;
		}
		cause = cause.cause;
	}
	if (typeof cause === 'string') reasons.push(cause);
	const diagnostic = reasons.join(': ') || message;
	const detail = redact(diagnostic);
	return new DomainError({
		problem,
		message,
		detail,
		cause: keepOriginal && cause === undefined && diagnostic === detail ? error : new Error(detail),
	});
}

export function downloadWorkflowArtifact(
	transport: Fetcher,
	repository: string,
	id: number,
	token: string,
	maximumBytes: number,
): Effect.Effect<Uint8Array, DomainError> {
	return Effect.gen(function*() {
		if (!validRepository(repository) || !Number.isSafeInteger(id) || id < 1) {
			return yield* precondition('Invalid workflow artifact repository or ID');
		}
		// Octokit's bodyStream discards both the fetch and the response read cause.
		const request = yield* scopedFetch(transport, 60_000);
		const failure = (cause: unknown) => downloadFailure(cause, token);
		const response = yield* scopedResponse(Effect.tryPromise({
			try: signal => request(`${githubApiOrigin}/repos/${repository}/actions/artifacts/${id}/zip`, {
				signal,
				headers: {
					accept: 'application/vnd.github+json',
					authorization: `Bearer ${token}`,
					'user-agent': githubUserAgent,
					'x-github-api-version': githubApiVersion,
				},
			}),
			catch: failure,
		}));
		if (!response.ok) return yield* assetError(response.status, operation);
		if (!response.body) return yield* failure(new Error('Missing workflow artifact response body'));
		return yield* boundedBytes(response, maximumBytes).pipe(
			Effect.mapError(error =>
				error._tag === 'BodyTooLarge'
					? precondition(`Workflow artifact exceeds ${maximumBytes} bytes`)
					: failure(error.cause)
			),
		);
	}).pipe(Effect.scoped);
}
