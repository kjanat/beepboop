import { expect, spyOn, test } from 'bun:test';
import { defined } from '@root/test/support/defined.ts';
import { TestPreparationBucket } from '@root/test/support/preparation-bucket.ts';
import { Effect } from 'effect';
import { preparationArtifacts } from '@/automation/preparation-artifacts.ts';
import { digestText, maxVersionFileBytes } from '@/domain/compact-edit.ts';

const encoder = new TextEncoder();

test('artifacts are scoped to the repository and preparation, even with the same digest', async () => {
	const bucket = new TestPreparationBucket();
	const first = preparationArtifacts(bucket, 10, 'plan/../a');
	const second = preparationArtifacts(bucket, 11, 'plan/../a');
	const other = preparationArtifacts(bucket, 10, 'a');
	const text = '\uFEFFπ\r\n';
	const bytes = encoder.encode(text);
	const ref = await Effect.runPromise(first.put(bytes));
	expect(ref.size).toBe(bytes.length);
	expect(await Effect.runPromise(first.text(ref))).toBe(text);
	expect(await Effect.runPromise(first.bytes(ref))).toEqual(bytes);
	expect((await Effect.runPromise(first.inspect(ref))).oid).toBe(digestText(text));
	for (const store of [second, other]) {
		expect((await Effect.runPromise(Effect.flip(store.text(ref)))).message).toContain('missing');
		expect(await Effect.runPromise(store.put(bytes))).toEqual(ref);
	}
	expect(bucket.objects.size).toBe(3);
});

test('bounded conditional puts reject bad digests and never overwrite a conflicting object', async () => {
	const bucket = new TestPreparationBucket();
	const store = preparationArtifacts(bucket, 10, 'a');
	const ref = { digest: 'a'.repeat(64), size: 3 };
	const bytes = encoder.encode('xyz');
	const put = spyOn(bucket, 'put');
	for (const invalid of [{ ...ref, digest: '../a' }, { ...ref, size: maxVersionFileBytes + 1 }]) {
		expect((await Effect.runPromise(Effect.flip(store.upload(bytes, invalid)))).problem.code).toBe('invalid');
	}
	expect(put).not.toHaveBeenCalled();
	expect((await Effect.runPromise(Effect.flip(store.upload(bytes, ref)))).message).toContain('SHA-256');
	expect(bucket.objects.size).toBe(0);
	const saved = await Effect.runPromise(store.put(bytes));
	const key = defined(bucket.objects.keys().next().value);
	bucket.objects.set(key, encoder.encode('abc'));
	expect((await Effect.runPromise(Effect.flip(store.put(bytes)))).message).toContain('metadata mismatch');
	expect((await Effect.runPromise(Effect.flip(store.open(saved)))).message).toContain('metadata mismatch');
	expect(bucket.objects.get(key)).toEqual(encoder.encode('abc'));
});

test('streaming verification rejects corrupt responses even when metadata matches', async () => {
	const bucket = new TestPreparationBucket();
	const store = preparationArtifacts(bucket, 10, 'a');
	const original = encoder.encode('abc');
	const ref = await Effect.runPromise(store.put(original));
	const stored = defined(await bucket.head(defined(bucket.objects.keys().next().value)));
	for (const value of ['ab', 'abd', 'abcd']) {
		spyOn(bucket, 'get').mockResolvedValueOnce({ ...stored, body: defined(new Response(value).body) });
		const error = await Effect.runPromise(Effect.flip(store.bytes(ref)));
		expect(error.problem.code).toBe('precondition');
		expect(error.message).toMatch(/integrity check|recorded size/);
	}
	const invalid = await Effect.runPromise(store.put(new Uint8Array([0xe2])));
	expect((await Effect.runPromise(Effect.flip(store.inspect(invalid)))).message).toContain('UTF-8');
});

test('R2 outages retain the original cause for diagnostics and are retryable', async () => {
	const bucket = new TestPreparationBucket();
	const store = preparationArtifacts(bucket, 10, 'a');
	const cause = new Error('network interrupted');
	spyOn(bucket, 'put').mockRejectedValueOnce(cause);
	const error = await Effect.runPromise(Effect.flip(store.put(encoder.encode('abc'))));
	expect(error.problem).toEqual({ code: 'upstream', service: 'r2', retryable: true });
	expect(error.cause).toBe(cause);
	const ref = await Effect.runPromise(store.put(encoder.encode('abc')));
	spyOn(bucket, 'get').mockRejectedValueOnce(cause);
	const readError = await Effect.runPromise(Effect.flip(store.bytes(ref)));
	expect(readError.problem).toEqual(error.problem);
	expect(readError.cause).toBe(cause);
});
