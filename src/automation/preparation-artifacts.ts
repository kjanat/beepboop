import { Buffer } from 'node:buffer';
import type { Hash } from 'node:crypto';
import { createHash } from 'node:crypto';
import { Effect } from 'effect';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import { artifactRefSchema } from '@/domain/edit-splice.ts';
import { DomainError, decodeRequest, precondition } from '@/domain/problems/domain-error.ts';
import { hex } from '@/kernel/crypto/digest.ts';

interface Metadata {
	readonly size: number;
	readonly checksums: Pick<R2Checksums, 'sha256'>;
}

type Bytes = ReadableStream<Uint8Array> | Uint8Array;

export interface PreparationBucket {
	put(key: string, value: Bytes, options: { onlyIf: Headers; sha256: string }): Promise<Metadata | null>;
	head(key: string): Promise<Metadata | null>;
	get(key: string): Promise<(Metadata & { body: ReadableStream<Uint8Array> }) | null>;
}

export function withPreparationBucket<A>(run: () => Promise<A>) {
	return Effect.tryPromise({
		try: run,
		catch: cause => {
			if (cause instanceof DomainError) return cause;
			const detail = cause instanceof Error ? cause.message : String(cause);
			// R2's BadDigest rejects the upload before it becomes visible.
			if (detail.endsWith('(10037)')) return precondition('Preparation artifact SHA-256 mismatch');
			return new DomainError({
				problem: { code: 'upstream', service: 'r2', retryable: true },
				message: 'Preparation artifact storage unavailable',
				detail,
				cause,
			});
		},
	});
}

function matches(ref: ArtifactRef, object: Metadata) {
	const digest = object.checksums.sha256;
	return object.size === ref.size && digest && hex(new Uint8Array(digest)) === ref.digest;
}

function verify(ref: ArtifactRef) {
	const hash = createHash('sha256');
	let size = 0;
	return new TransformStream<Uint8Array, Uint8Array>({
		transform(chunk, controller) {
			size += chunk.byteLength;
			if (size > ref.size) throw precondition('Preparation artifact exceeds recorded size');
			hash.update(chunk);
			controller.enqueue(chunk);
		},
		flush() {
			if (size !== ref.size || hash.digest('hex') !== ref.digest) {
				throw precondition('Preparation artifact failed integrity check');
			}
		},
	});
}

// Replays validate the supplied body without ever creating another object.
export const verifyReplay = Effect.fnUntraced(
	function*(body: ReadableStream<Uint8Array>, ref: ArtifactRef, expected: string) {
		const hash = createHash('sha1').update(`blob ${ref.size}\0`);
		yield* withPreparationBucket(() =>
			body.pipeThrough(verify(ref)).pipeTo(new WritableStream({
				write(chunk) {
					hash.update(chunk);
				},
			}))
		);
		if (hash.digest('hex') !== expected) return yield* precondition('Replay differs from the saved lockfile');
	},
);

export function artifactPrefix(repositoryId: number, executionId: string) {
	return `v1/${repositoryId}/${Buffer.from(executionId).toString('base64url')}/`;
}

export function preparationArtifacts(bucket: PreparationBucket, repositoryId: number, executionId: string) {
	const prefix = artifactPrefix(repositoryId, executionId);
	const upload = Effect.fnUntraced(function*(value: Bytes, ref: ArtifactRef) {
		yield* decodeRequest(artifactRefSchema, ref);
		const key = prefix + ref.digest;
		// Keep the request's known-length body intact. R2 checks SHA-256 atomically on write.
		const created = yield* withPreparationBucket(() =>
			bucket.put(key, value, { onlyIf: new Headers({ 'If-None-Match': '*' }), sha256: ref.digest })
		);
		const object = created ?? (yield* withPreparationBucket(() => bucket.head(key)));
		if (!object || !matches(ref, object)) return yield* precondition('Preparation artifact metadata mismatch');
	});
	const open = Effect.fnUntraced(function*(ref: ArtifactRef) {
		yield* decodeRequest(artifactRefSchema, ref);
		const object = yield* withPreparationBucket(() => bucket.get(prefix + ref.digest));
		if (!object) return yield* precondition('Preparation artifact is missing');
		if (!matches(ref, object)) {
			yield* withPreparationBucket(() => object.body.cancel());
			return yield* precondition('Preparation artifact metadata mismatch');
		}
		return object.body.pipeThrough(verify(ref));
	});
	const read = Effect.fnUntraced(function*(ref: ArtifactRef, hash?: Hash) {
		const body = yield* open(ref);
		const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
		let text = '';
		function decode(bytes?: Uint8Array) {
			try {
				const chunk = decoder.decode(bytes, { stream: bytes !== undefined });
				if (!hash) text += chunk;
			} catch {
				throw precondition('Preparation artifact is not valid UTF-8');
			}
		}
		yield* withPreparationBucket(() => body.pipeTo(new WritableStream({
			write(chunk) {
				hash?.update(chunk);
				decode(chunk);
			},
			close: () => decode(),
		})));
		return text;
	});
	return {
		upload,
		open,
		restoreMissing: Effect.fnUntraced(function*(body: ReadableStream<Uint8Array>, ref: ArtifactRef) {
			const object = yield* withPreparationBucket(() => bucket.head(prefix + ref.digest));
			if (object) {
				if (!matches(ref, object)) return yield* precondition('Preparation artifact metadata mismatch');
				return false;
			}
			yield* upload(body, ref);
			return true;
		}),
		put: Effect.fnUntraced(function*(bytes: Uint8Array) {
			const ref = { digest: createHash('sha256').update(bytes).digest('hex'), size: bytes.byteLength };
			yield* upload(bytes, ref);
			return ref;
		}),
		bytes: Effect.fnUntraced(function*(ref: ArtifactRef) {
			const body = yield* open(ref);
			const bytes = new Uint8Array(ref.size);
			let offset = 0;
			yield* withPreparationBucket(() => body.pipeTo(new WritableStream({
				write(chunk) {
					bytes.set(chunk, offset);
					offset += chunk.byteLength;
				},
			})));
			return bytes;
		}),
		text: (ref: ArtifactRef) => read(ref),
		inspect: Effect.fnUntraced(function*(ref: ArtifactRef) {
			const hash = createHash('sha1').update(`blob ${ref.size}\0`);
			yield* read(ref, hash);
			return { oid: hash.digest('hex') };
		}),
	};
}
