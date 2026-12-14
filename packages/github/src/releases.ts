import { GitHubError } from '@kjanat/effect-octokit';
import { Effect, Stream } from 'effect';
import { fromPromise, toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition, upstream } from '@/domain/problems/domain-error.ts';
import { makeGitHubClient, restRepository } from '@/github/transport.ts';
import { responseBytes, scopedResponse } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

function assetError(error: GitHubError, operation: string): DomainError {
	const message = error.status === undefined ? `GitHub unreachable ${operation}` : `GitHub HTTP ${error.status} ${operation}`;
	return error.status === undefined || error.status >= 500 ? upstream('github', message) : precondition(message);
}

export function copyReleaseAsset(
	transport: Fetcher,
	repository: string,
	asset: { id: number; name: string; contentType: string },
	releaseId: number,
	token: string,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const options = { auth: token, decodeErrorBody: () => Effect.undefined };
		const download = yield* makeGitHubClient(transport, options).pipe(Effect.mapError(toDomainError));
		const saved = yield* download.bodyStream('GET /repos/{owner}/{repo}/releases/assets/{asset_id}', {
			...restRepository(repository), asset_id: asset.id, headers: { accept: 'application/octet-stream' },
		}).pipe(Stream.runCollect, Effect.result);
		let content: Uint8Array;
		if (saved._tag === 'Success') {
			const chunks = saved.success;
			content = new Uint8Array(chunks.reduce((size, chunk) => size + chunk.byteLength, 0));
			let offset = 0;
			for (const chunk of chunks) {
				content.set(chunk, offset);
				offset += chunk.byteLength;
			}
		} else {
			const { status, headers } = saved.failure;
			const location = status === 302 ? headers?.location : undefined;
			if (!location) return yield* assetError(saved.failure, `downloading release asset ${asset.name}`);
			// A signed asset URL needs no GitHub credentials. Never forward the installation token.
			const url = yield* fromPromise(async () => new URL(location));
			if (url.protocol !== 'https:' || url.username || url.password) return yield* precondition('Invalid release asset URL');
			const signed = yield* scopedResponse(fromPromise(signal =>
				transport(url.href, { signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]), redirect: 'error' })
			));
			if (!signed.ok) return yield* assetError(new GitHubError({ message: 'Asset download failed', status: signed.status }), `downloading release asset ${asset.name}`);
			content = yield* responseBytes(signed).pipe(Effect.mapError(({ cause }) => toDomainError(cause)));
		}
		// Copying only needs the acceptance status, not the upload response body.
		const received = new GitHubError({ message: 'Release asset accepted' });
		const upload = yield* makeGitHubClient(transport, {
			...options,
			afterResponse: response => response.status >= 200 && response.status < 300 ? Effect.fail(received) : Effect.void,
		}).pipe(Effect.mapError(toDomainError));
		yield* upload.request('POST /repos/{owner}/{repo}/releases/{release_id}/assets', {
			...restRepository(repository), release_id: releaseId, name: asset.name, body: content, headers: { 'content-type': asset.contentType },
		}).pipe(
			Effect.asVoid,
			Effect.catch(error => error === received ? Effect.void : Effect.fail(assetError(error, `uploading release asset ${asset.name}`))),
		);
	}).pipe(Effect.scoped);
}
