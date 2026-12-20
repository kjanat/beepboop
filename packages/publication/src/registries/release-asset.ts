import { Effect } from 'effect';
import { selectorKey } from '@/domain/package-identity.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import { DomainError, precondition, upstream } from '@/domain/problems/domain-error.ts';
import { releaseArchive } from '@/domain/release-archives.ts';
import { bareSemverPattern } from '@/domain/semver.ts';
import { base64 } from '@/kernel/crypto/base64.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { boundedBytes, cancelStream } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import type { Publication } from '@/publication/domain/publication.ts';

// Limit Worker memory during transfer.
export const maxArchiveBytes = 8 * 1024 * 1024;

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
		return yield* precondition(`${filename} exceeds the 8 MiB release asset limit`);
	}
	const sha = yield* fromPromise(() => sha256Hex(content));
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
		const response = yield* Effect.tryPromise({
			try: signal =>
				request(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(20_000)]) }),
			catch: cause => new DomainError({
				problem: { code: 'upstream', service: 'registry', retryable: true },
				message: `Could not download ${filename} from the registry`,
				cause,
			}),
		});
		if (!response.ok || response.redirected) {
			const body = response.body;
			if (body) yield* cancelStream(() => body.cancel());
			if (response.redirected || (response.status >= 300 && response.status < 400)) {
				return yield* precondition(`Registry redirected the download of ${filename}`);
			}
			if (response.status === 404) return undefined;
			return yield* upstream('registry', `Downloading ${filename} returned HTTP ${response.status}`);
		}
		const content = yield* boundedBytes(response, maxArchiveBytes).pipe(
			Effect.mapError(error =>
				error._tag === 'BodyTooLarge'
					? precondition(`${filename} exceeds the 8 MiB release asset limit`)
					: upstream('registry', `Could not read ${filename}`)
			),
		);
		return yield* verifiedArchive(archive, content);
	},
);
