import { Effect } from 'effect';
import { sha256 } from 'micro509/crypto';
import { selectorKey } from '@/domain/package-identity.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import { precondition, upstream } from '@/domain/problems/domain-error.ts';
import { downloadFailure, retryableTransferStatus } from '@/domain/problems/download.ts';
import { releaseArchive } from '@/domain/release-archives.ts';
import { bareSemverPattern } from '@/domain/semver.ts';
import { base64 } from '@/kernel/crypto/base64.ts';
import { hex } from '@/kernel/crypto/digest.ts';
import { boundedBytes, cancelStream } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import type { Publication } from '@/publication/domain/publication.ts';

// Limit Worker memory during transfer.
const maxArchiveMiB = 8;
export const maxArchiveBytes = maxArchiveMiB * 1024 * 1024;

function oversized(filename: string, size: string) {
	return precondition(`${filename} exceeds the ${maxArchiveMiB} MiB release asset limit (${size} bytes)`);
}

export const publicationArchive = Effect.fnUntraced(function*(publication: Publication) {
	const { manager, name, version, digest } = publication;
	if (publication.outcome !== 'succeeded' || !bareSemverPattern.test(version) || !digest) {
		return yield* precondition(`Expected a successful publication with a digest for ${name}`);
	}
	const archive = releaseArchive(manager, name, version, selectorKey(publication.id));
	if (!archive) return yield* precondition(`Unsupported release archive for ${publication.id}`);
	return { ...archive, digest };
});

export const verifiedArchive = Effect.fnUntraced(function*(
	archive: { filename: string; digest: string; algorithm: 'sha256' | 'sha512' },
	content: Uint8Array<ArrayBuffer>,
) {
	const { filename, algorithm, digest } = archive;
	if (content.byteLength > maxArchiveBytes) {
		return yield* oversized(filename, String(content.byteLength));
	}
	const sha = hex(yield* fromPromise(() => sha256(content)));
	const integrity = algorithm === 'sha256' ? sha : yield* fromPromise(async () => {
		const hash = await crypto.subtle.digest('SHA-512', content);
		return `sha512-${base64(new Uint8Array(hash))}`;
	});
	if (integrity !== digest) return yield* precondition(`Registry digest mismatch for ${filename}`);
	return { name: filename, contentType: 'application/gzip', content, digest: `sha256:${sha}` };
});

export const registryReleaseAsset = Effect.fn('registryReleaseAsset')(
	function*(publication: Publication, request: Fetcher) {
		const archive = yield* publicationArchive(publication);
		const { filename, url } = archive;
		const failure = (cause: unknown) =>
			downloadFailure(cause, upstream('registry', `Could not download ${filename} from the registry`));
		const response = yield* Effect.tryPromise({
			try: signal => request(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) }),
			catch: failure,
		});
		if (!response.ok) {
			const body = response.body;
			if (body) yield* cancelStream(() => body.cancel());
			if (response.status === 404) return undefined;
			const message = `Downloading ${filename} returned HTTP ${response.status}`;
			return yield* retryableTransferStatus(response.status) ? upstream('registry', message) : precondition(message);
		}
		const content = yield* boundedBytes(response, maxArchiveBytes).pipe(
			Effect.mapError(error => {
				if (error._tag === 'ResponseReadError') return failure(error.cause);
				// Stop at the limit instead of consuming an unbounded stream to measure it.
				const length = Number(response.headers.get('content-length'));
				const size = Number.isSafeInteger(length) && length >= error.receivedBytes
					? `registry reported ${length}`
					: `received at least ${error.receivedBytes}`;
				return oversized(filename, size);
			}),
		);
		return yield* verifiedArchive(archive, content);
	},
);
