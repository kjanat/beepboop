import { createHash } from 'node:crypto';
import { defined } from '@root/test/support/defined.ts';
import type { PreparationBucket } from '@/automation/preparation-artifacts.ts';

export class TestPreparationBucket implements PreparationBucket {
	readonly objects = new Map<string, Uint8Array<ArrayBuffer>>();
	async put(key: string, value: Uint8Array | ReadableStream<Uint8Array>, options: { onlyIf: Headers; sha256: string }) {
		if (options.onlyIf.get('If-None-Match') !== '*') throw new Error('Expected conditional create');
		const bytes = value instanceof Uint8Array ? value.slice() : new Uint8Array(await new Response(value).arrayBuffer());
		if (createHash('sha256').update(bytes).digest('hex') !== options.sha256) throw new Error('BadDigest (10037)');
		if (this.objects.has(key)) return null;
		this.objects.set(key, bytes);
		return this.head(key);
	}
	async head(key: string) {
		const bytes = this.objects.get(key);
		if (!bytes) return null;
		return { size: bytes.byteLength, checksums: { sha256: await crypto.subtle.digest('SHA-256', bytes) } };
	}
	async get(key: string) {
		const metadata = await this.head(key);
		if (!metadata) return null;
		return { ...metadata, body: defined(new Response(this.objects.get(key)).body) };
	}
}
