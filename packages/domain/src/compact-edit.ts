import { createHash } from 'node:crypto';
import type { Edit } from '@/domain/inventory.ts';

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
	if (edit.splice || !edit.before) return edit;
	const a = encoder.encode(edit.before);
	if (a.length < inlineEditLimit) return edit;
	const b = edit.before === edit.after ? a : encoder.encode(edit.after);
	const limit = Math.min(a.length, b.length);
	let offset = 0;
	while (offset < limit && a[offset] === b[offset]) offset++;
	while (continuation(a, offset)) offset--;
	let tail = 0;
	while (tail < limit - offset && a[a.length - tail - 1] === b[b.length - tail - 1]) tail++;
	while (continuation(a, a.length - tail)) tail--;
	return {
		path: edit.path,
		before: '',
		after: '',
		splice: {
			beforeOid: blobOid(a),
			afterOid: blobOid(b),
			size: a.length,
			offset,
			remove: a.length - offset - tail,
			insert: decoder.decode(b.subarray(offset, b.length - tail)),
		},
	};
}

export function matchesOutput(edit: Edit, actual: string | undefined): boolean {
	return actual !== undefined && (edit.splice ? digestText(actual) === edit.splice.afterOid : actual === edit.after);
}

export function expandEdit(edit: Edit, source: string): Edit {
	const s = edit.splice;
	if (!s) {
		if (edit.before !== source) throw new Error(`${edit.path} changed since planning`);
		return edit;
	}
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
	return encoder.encode(JSON.stringify(edits)).length <= 512 * 1024;
}

/** Present the actual change with nearby source context, even for one-line files. */
export function reviewEdit(edit: Edit): Edit {
	const compact = compactEdit(edit);
	const s = compact.splice;
	if (!s || edit.splice) return compact;
	const a = encoder.encode(edit.before);
	let start = Math.max(0, s.offset - 128);
	while (continuation(a, start)) start--;
	const end = s.offset + s.remove;
	let stop = Math.min(a.length, end + 128);
	while (continuation(a, stop)) stop++;
	const before = decoder.decode(a.subarray(start, stop));
	const after = decoder.decode(a.subarray(start, s.offset)) + s.insert + decoder.decode(a.subarray(end, stop));
	return { ...compact, before, after };
}
