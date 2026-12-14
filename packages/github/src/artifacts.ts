import { Effect } from 'effect';
import { fromPromise, toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { makeGitHubClient, restRepository } from '@/github/transport.ts';
import { boundedBytes, scopedResponse } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export function downloadWorkflowArtifact(
	transport: Fetcher,
	repository: string,
	id: number,
	token: string,
	maximumBytes: number,
): Effect.Effect<Uint8Array, DomainError> {
	return Effect.gen(function*() {
		const client = yield* makeGitHubClient(transport, { auth: token, decodeErrorBody: () => Effect.undefined })
			.pipe(Effect.mapError(toDomainError));
		const result = yield* client.request('GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}/{archive_format}', {
			...restRepository(repository),
			artifact_id: id,
			archive_format: 'zip',
		}).pipe(Effect.result);
		const location = result._tag === 'Failure' && result.failure.status === 302
			? result.failure.headers?.location
			: undefined;
		if (!location) return yield* precondition('GitHub did not provide a workflow artifact download URL');
		const response = yield* signedDownload(transport, location, 'workflow artifact download');
		if (!response.ok || !response.body) {
			return yield* precondition(`GitHub HTTP ${response.status} downloading workflow artifact`);
		}
		return yield* boundedBytes(response, maximumBytes).pipe(
			Effect.mapError(error =>
				error._tag === 'BodyTooLarge'
					? precondition(`Workflow artifact exceeds ${maximumBytes} bytes`)
					: toDomainError(error.cause)
			),
		);
	}).pipe(Effect.scoped);
}

// Signed storage URLs are outside the GitHub API. Never attach installation credentials.
export const signedDownload = Effect.fnUntraced(function*(transport: Fetcher, location: string, kind: string) {
	const url = URL.parse(location);
	if (url?.protocol !== 'https:' || url.username || url.password) {
		return yield* precondition(`Invalid ${kind} URL`);
	}
	return yield* scopedResponse(
		fromPromise(signal =>
			transport(url.href, { signal: AbortSignal.any([signal, AbortSignal.timeout(60000)]), redirect: 'error' })
		),
	);
});
