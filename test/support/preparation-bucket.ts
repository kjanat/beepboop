import { createHash } from 'node:crypto';
import { defined } from '@root/test/support/defined.ts';
import type { PreparationBucket } from '@/automation/preparation-artifacts.ts';
import type { RetirementBucket } from '@/server/scheduled/preparation-artifacts.ts';

export class TestPreparationBucket implements PreparationBucket, RetirementBucket {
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
	async list(options?: R2ListOptions) {
		const keys = [...this.objects.keys()].sort().filter(key =>
			key.startsWith(options?.prefix ?? '') && key > (options?.cursor ?? '')
		);
		const limit = options?.limit ?? 1000;
		const objects = keys.slice(0, limit).map(key => ({
			key,
			uploaded: this.uploads.get(key) ?? new Date(),
			size: defined(this.objects.get(key)).length,
		}));
		return keys.length > limit
			? { objects, truncated: true as const, cursor: defined(objects.at(-1)).key }
			: { objects, truncated: false as const };
	}
	async delete(key: string | string[]) {
		for (const entry of Array.isArray(key) ? key : [key]) this.objects.delete(entry);
	}
	readonly uploads = new Map<string, Date>();
	async get(key: string) {
		const metadata = await this.head(key);
		if (!metadata) return null;
		return { ...metadata, body: defined(new Response(this.objects.get(key)).body) };
	}
}
