import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import type { Edit, Snapshot } from '@/domain/inventory.ts';

export const inlineFileLimit = 1_048_576;
export const maxVersionFileBytes = 4 * inlineFileLimit;
export const maxLargeFileBytes = 8 * inlineFileLimit;
export const inlineEditLimit = 32 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

export function blobOid(bytes: Uint8Array): string {
	return createHash('sha1').update(`blob ${bytes.length}\0`).update(bytes).digest('hex');
}

export function digestText(text: string): string {
	return blobOid(encoder.encode(text));
}

function continuation(bytes: Uint8Array, i: number): boolean {
	return ((bytes[i] ?? 0) & 0xc0) === 0x80;
}

/** Keep the smallest contiguous replacement bounded by complete UTF-8 characters. */
export function compactEdit(edit: Edit): Edit {
	if (edit.splice) return edit.before || edit.after ? { ...edit, before: '', after: '' } : edit;
	if (!edit.before) return edit;
	if (Buffer.byteLength(edit.before) < inlineEditLimit && Buffer.byteLength(edit.after) < inlineEditLimit) return edit;
	const a = encoder.encode(edit.before);
	const b = edit.before === edit.after ? a : encoder.encode(edit.after);
	return {
		path: edit.path,
		before: '',
		after: '',
		splice: { beforeOid: blobOid(a), afterOid: blobOid(b), size: a.length, ...replacement(a, b) },
	};
}

export function replacement(a: Uint8Array, b: Uint8Array) {
	const limit = Math.min(a.length, b.length);
	let offset = 0;
	while (offset < limit && a[offset] === b[offset]) offset++;
	while (continuation(a, offset)) offset--;
	let tail = 0;
	while (tail < limit - offset && a[a.length - tail - 1] === b[b.length - tail - 1]) tail++;
	while (continuation(a, a.length - tail)) tail--;
	return {
		offset,
		remove: a.length - offset - tail,
		insert: decoder.decode(b.subarray(offset, b.length - tail)),
	};
}

export function matchesOutput(edit: Edit, actual: string | undefined): boolean {
	return actual !== undefined && (edit.splice ? digestText(actual) === edit.splice.afterOid : actual === edit.after);
}

export function matchesSnapshotOutput(edit: Edit, snapshot: Snapshot): boolean {
	const blob = snapshot.versionBlobs?.get(edit.path);
	return blob
		? blob.oid === (edit.splice?.afterOid ?? digestText(edit.after))
		: matchesOutput(edit, snapshot.files[edit.path]);
}

export function expandEdit(edit: Edit, source: string): Edit {
	const s = edit.splice;
	if (!s) {
		if (edit.before !== source) throw new Error(`${edit.path} changed since planning`);
		return edit;
	}
	if (s.artifact) throw new Error(`Unresolved preparation artifact: ${edit.path}`);
	const bytes = encoder.encode(source);
	if (s.size !== bytes.length || blobOid(bytes) !== s.beforeOid) throw new Error(`${edit.path} changed since planning`);
	const after = decoder.decode(bytes.subarray(0, s.offset)) + s.insert
		+ decoder.decode(bytes.subarray(s.offset + s.remove));
	if (!matchesOutput(edit, after)) throw new Error(`Planned output mismatch: ${edit.path}`);
	return { path: edit.path, before: source, after };
}

// A workflow can persist its reviewed plan and its final submitted edits together.
// Reserve space for both, configuration and execution history in one projection row.
export function withinEditBudget(edits: readonly Edit[]): boolean {
	let remaining = 512 * 1024 - 2 - Math.max(0, edits.length - 1);
	for (const edit of edits) {
		remaining -= Buffer.byteLength(JSON.stringify(edit));
		if (remaining < 0) return false;
	}
	return true;
}

/** Present the actual change with nearby source context, even for one-line files. */
export function reviewEdit(edit: Edit): Edit {
	if (edit.splice) return edit;
	const compact = compactEdit(edit);
	if (!compact.splice) return compact;
	return { ...compact, ...excerpt(encoder.encode(edit.before), compact.splice) };
}

export function excerpt(a: Uint8Array, s: ReturnType<typeof replacement>) {
	let start = Math.max(0, s.offset - 128);
	while (continuation(a, start)) start--;
	const end = s.offset + s.remove;
	let stop = Math.min(a.length, end + 128);
	while (continuation(a, stop)) stop++;
	const before = decoder.decode(a.subarray(start, stop));
	const after = decoder.decode(a.subarray(start, s.offset)) + s.insert + decoder.decode(a.subarray(end, stop));
	return { before, after };
}
