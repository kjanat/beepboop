import { Effect, Stream } from 'effect';
import { toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { assetError } from '@/github/releases.ts';
import { makeGitHubClient, restRepository } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export function downloadWorkflowArtifact(
	transport: Fetcher,
	repository: string,
	id: number,
	token: string,
	maximumBytes: number,
): Effect.Effect<Uint8Array, DomainError> {
	return Effect.gen(function*() {
		const client = yield* makeGitHubClient(transport, {
			auth: token,
			timeoutMs: 60_000,
			decodeErrorBody: () => Effect.undefined,
		}).pipe(Effect.mapError(toDomainError));
		let size = 0;
		return yield* client.bodyStream('GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}/{archive_format}', {
			...restRepository(repository),
			artifact_id: id,
			archive_format: 'zip',
		}).pipe(
			Stream.mapError(error => assetError(error, 'downloading workflow artifact')),
			Stream.tap(chunk => {
				size += chunk.byteLength;
				return size > maximumBytes
					? Effect.fail(precondition(`Workflow artifact exceeds ${maximumBytes} bytes`))
					: Effect.void;
			}),
			Stream.mkUint8Array,
		);
	}).pipe(Effect.scoped);
}
