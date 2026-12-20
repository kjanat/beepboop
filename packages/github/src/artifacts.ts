import { scopedFetch } from '@kjanat/effect-octokit/transport';
import { Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { downloadFailure } from '@/domain/problems/download.ts';
import { validRepository } from '@/domain/repository-name.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import { assetError } from '@/github/releases.ts';
import { githubApiVersion } from '@/github/transport.ts';
import { boundedBytes, scopedResponse } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

const operation = 'downloading workflow artifact';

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
		const failure = (cause: unknown) => downloadFailure(cause, assetError(undefined, operation), token);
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
