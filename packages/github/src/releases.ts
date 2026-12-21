import { GitHubError } from '@kjanat/effect-octokit';
import { Effect, Stream } from 'effect';
import { toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition, upstream } from '@/domain/problems/domain-error.ts';
import { retryableTransferStatus } from '@/domain/problems/download.ts';
import { makeGitHubClient, restRepository } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export function assetError(status: number | undefined, operation: string): DomainError {
	const message = status === undefined
		? `GitHub unreachable ${operation}`
		: `GitHub HTTP ${status} ${operation}`;
	return status === undefined || retryableTransferStatus(status) ? upstream('github', message) : precondition(message);
}

export function copyReleaseAsset(
	transport: Fetcher,
	repository: string,
	asset: { id: number; name: string; contentType: string },
	releaseId: number,
	token: string,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const options = { auth: token, timeoutMs: 60_000, decodeErrorBody: () => Effect.undefined };
		const download = yield* makeGitHubClient(transport, options).pipe(Effect.mapError(toDomainError));
		const content = yield* download.bodyStream('GET /repos/{owner}/{repo}/releases/assets/{asset_id}', {
			...restRepository(repository),
			asset_id: asset.id,
			headers: { accept: 'application/octet-stream' },
		}).pipe(
			Stream.mkUint8Array,
			Effect.mapError(error => assetError(error.status, `downloading release asset ${asset.name}`)),
		);
		yield* uploadReleaseAsset(transport, repository, asset, content, releaseId, token);
	}).pipe(Effect.scoped);
}

export function uploadReleaseAsset(
	transport: Fetcher,
	repository: string,
	asset: { name: string; contentType: string },
	content: Uint8Array,
	releaseId: number,
	token: string,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const options = { auth: token, timeoutMs: 60_000, decodeErrorBody: () => Effect.undefined };
		const received = new GitHubError({ message: 'Release asset accepted' });
		const upload = yield* makeGitHubClient(transport, {
			...options,
			afterResponse: response => response.status >= 200 && response.status < 300 ? Effect.fail(received) : Effect.void,
		}).pipe(Effect.mapError(toDomainError));
		yield* upload.request('POST /repos/{owner}/{repo}/releases/{release_id}/assets', {
			...restRepository(repository),
			release_id: releaseId,
			name: asset.name,
			body: content,
			headers: { 'content-type': asset.contentType },
		}).pipe(
			Effect.asVoid,
			Effect.catch(error =>
				error === received
					? Effect.void
					: Effect.fail(assetError(error.status, `uploading release asset ${asset.name}`))
			),
		);
	}).pipe(Effect.scoped);
}
