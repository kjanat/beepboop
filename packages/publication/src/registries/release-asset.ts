import { Effect } from 'effect';
import { npmPackageNamePattern } from '@/domain/catalog.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import { precondition, upstream } from '@/domain/problems/domain-error.ts';
import { bareSemverPattern } from '@/domain/semver.ts';
import { base64 } from '@/kernel/crypto/base64.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { boundedBytes, cancelStream } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import type { Publication } from '@/publication/domain/publication.ts';

// Keep the download, digest and upload within the Worker's memory budget.
const maxBytes = 8 * 1024 * 1024;

export const registryReleaseAsset = Effect.fn('registryReleaseAsset')(
	function*(publication: Publication, request: Fetcher) {
		const { manager, name, version, digest } = publication;
		if (
			manager !== 'npm' || publication.outcome !== 'succeeded' || !npmPackageNamePattern.test(name)
			|| !bareSemverPattern.test(version) || !digest?.startsWith('sha512-')
		) {
			return yield* precondition(`Expected a successful npm publication with SHA-512 for ${name}`);
		}
		const filename = `${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
		const url = `https://registry.npmjs.org/${name}/-/${filename}`;
		const response = yield* fromPromise(signal =>
			request(url, { redirect: 'error', signal: AbortSignal.any([signal, AbortSignal.timeout(20000)]) })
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
		const hash = yield* fromPromise(() => crypto.subtle.digest('SHA-512', content));
		if (`sha512-${base64(new Uint8Array(hash))}` !== digest) {
			return yield* precondition(`Registry digest mismatch for ${filename}`);
		}
		const sha = yield* fromPromise(() => sha256Hex(content));
		return { name: filename, contentType: 'application/gzip', content, digest: `sha256:${sha}` };
	},
);
