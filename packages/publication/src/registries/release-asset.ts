import { Effect } from 'effect';
import { selectorKey } from '@/domain/package-identity.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import { precondition, upstream } from '@/domain/problems/domain-error.ts';
import { releaseArchive } from '@/domain/release-archives.ts';
import { bareSemverPattern } from '@/domain/semver.ts';
import { base64 } from '@/kernel/crypto/base64.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { boundedBytes, cancelStream } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import type { Publication } from '@/publication/domain/publication.ts';

// Limit Worker memory during transfer.
const maxBytes = 8 * 1024 * 1024;

export const registryReleaseAsset = Effect.fn('registryReleaseAsset')(
	function*(publication: Publication, request: Fetcher) {
		const { manager, name, version, digest } = publication;
		if (publication.outcome !== 'succeeded' || !bareSemverPattern.test(version) || !digest) {
			return yield* precondition(`Expected a successful publication with a digest for ${name}`);
		}
		const archive = releaseArchive(manager, name, version, selectorKey(publication.id));
		if (!archive) return yield* precondition(`Unsupported release archive for ${publication.id}`);
		const { filename, url, algorithm } = archive;
		const response = yield* fromPromise(signal =>
			request(url, { redirect: 'manual', signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) })
		);
		if (!response.ok) {
			const body = response.body;
			if (body) yield* cancelStream(() => body.cancel());
			return yield* upstream('registry', `Downloading ${filename} returned HTTP ${response.status}`);
		}
		const content = yield* boundedBytes(response, maxBytes).pipe(Effect.mapError(error =>
			error._tag === 'BodyTooLarge'
				? precondition(`${filename} exceeds the 8 MiB release asset limit`)
				: upstream('registry', `Could not read ${filename}`)
		));
		const sha = yield* fromPromise(() => sha256Hex(content));
		const integrity = algorithm === 'sha256' ? sha : yield* fromPromise(async () => {
			const hash = await crypto.subtle.digest('SHA-512', content);
			return `sha512-${base64(new Uint8Array(hash))}`;
		});
		if (integrity !== digest) return yield* precondition(`Registry digest mismatch for ${filename}`);
		return { name: filename, contentType: 'application/gzip', content, digest: `sha256:${sha}` };
	},
);
