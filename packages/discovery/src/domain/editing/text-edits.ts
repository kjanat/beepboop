import { Buffer } from 'node:buffer';
import type { Hash } from 'node:crypto';
import { createHash } from 'node:crypto';
import { Effect, Result } from 'effect';
import type { TextField, TextRule } from '@/discovery/domain/version-fields/text.ts';
import { textField, textMatches } from '@/discovery/domain/version-fields/text.ts';
import { excerpt, maxVersionFileBytes, replacement, reviewEdit } from '@/domain/compact-edit.ts';
import type { Edit, VersionBlob } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { VersionFile } from '@/domain/version-files.ts';
import { re2 } from '@/kernel/text/re2.ts';

export type TextEdit = TextField & { target: string };

// Conservative subset of multiline RE2. Neither the match nor its replacement
// can cross LF. All other expressions retain whole-document semantics.
const local = re2(/^\^(?:[a-zA-Z0-9 .+=:_,"'*-]|\[0-9\]|\\[.wdt]|\(\?<version>|\))+\$?$/);

export function linePattern(rule: VersionFile): boolean {
	return rule.format === 'text' && 'pattern' in rule && !rule.template.includes('\n') && local.test(rule.pattern);
}

export function textEdit(rule: TextRule, target: string): Result.Result<TextEdit, DomainError> {
	return Result.map(textField(rule), field => ({ ...field, target }));
}

const missing = 'Text version rule must match at least once';

export function applyTextEdit(original: string, current: string, field: TextEdit, seen?: Set<TextEdit>) {
	return Result.gen(function*() {
		const prior = yield* textMatches(original, field);
		const existing = original === current ? prior : yield* textMatches(current, field);
		if (!seen && (!prior.length || !existing.length)) return yield* Result.fail(precondition(missing));
		if (
			prior.length !== existing.length
			|| existing.some((match, index) => match.value !== prior[index]?.value && match.value !== field.target)
		) {
			return yield* Result.fail(precondition(`Conflicting version edit: ${field.path}`));
		}
		if (!existing.length) return current;
		seen?.add(field);
		let result = '', cursor = 0;
		for (const { from, to } of existing) {
			result += current.slice(cursor, from) + field.target;
			cursor = to;
		}
		return result + current.slice(cursor);
	});
}

const encoder = new TextEncoder();
const blockLength = 16 * 1024;
const maxWindow = 4 * blockLength;
const blobHash = (size: number) => createHash('sha1').update(`blob ${size}\0`);

// Git hashes the size before the content. If the size changed, replay the
// reviewed splice against the immutable blob without rerunning the selectors.
export const spliceOid = Effect.fnUntraced(function*(
	blob: VersionBlob,
	{ offset, remove, insert }: ReturnType<typeof replacement>,
	output?: Hash,
) {
	const size = blob.size - remove + Buffer.byteLength(insert);
	if (size > maxVersionFileBytes) return yield* precondition('Version file exceeds 4 MiB');
	const hash = blobHash(size);
	function emit(bytes: string | Uint8Array) {
		hash.update(bytes);
		output?.update(bytes);
	}
	const decoder = new TextDecoder('utf-8', { fatal: true });
	const invalid = () => precondition('Invalid UTF-8 or splice boundary in version file');
	let cursor = 0;
	yield* blob.scan(chunk => Effect.try({
		try: () => {
			decoder.decode(chunk, { stream: true });
			const end = cursor + chunk.length;
			for (const boundary of [offset, offset + remove]) {
				if (boundary >= cursor && boundary < end && ((chunk[boundary - cursor] ?? 0) & 0xc0) === 0x80) throw invalid();
			}
			if (cursor < offset) emit(chunk.subarray(0, offset - cursor));
			if (cursor <= offset && end > offset) emit(insert);
			if (end > offset + remove) emit(chunk.subarray(Math.max(0, offset + remove - cursor)));
			cursor = end;
		},
		catch: invalid,
	}));
	yield* Effect.try({ try: () => decoder.decode(), catch: invalid });
	if (cursor === offset) emit(insert);
	return hash.digest('hex');
});

/** Keep one bounded window around the changed blocks and a partial line.
 * Block boundaries depend only on the decoded input, never network framing. */
export const planTextBlob = Effect.fnUntraced(function*(
	path: string,
	blob: VersionBlob,
	rules: TextEdit[],
): Effect.fn.Return<Edit | undefined, DomainError> {
	const hash = blobHash(blob.size);
	const seen = new Set<TextEdit>();
	const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
	let pending = '', gap = '', before = '', after = '';
	let cursor = 0, start = 0;
	let fallback = false;

	function block(original: string) {
		let updated = original;
		for (const rule of rules) {
			const result = applyTextEdit(original, updated, rule, seen);
			// If edits move matches across block boundaries the whole document
			// must decide whether the composed matches conflict.
			if (Result.isFailure(result)) {
				fallback = true;
				return;
			}
			updated = result.success;
		}
		hash.update(updated);
		if (original !== updated) {
			if (!before) start = cursor;
			if (
				before.length + gap.length + original.length > maxWindow
				|| after.length + gap.length + updated.length > maxWindow
			) {
				fallback = true;
				return;
			}
			before += gap + original;
			after += gap + updated;
			gap = '';
		} else if (before && gap.length < maxWindow) {
			gap += original;
		}
		cursor += Buffer.byteLength(original);
	}

	const invalid = () => precondition(`Git blob ${blob.oid} is not valid UTF-8`);
	yield* blob.scan(chunk => Effect.gen(function*() {
		for (let i = 0; i < chunk.length && !fallback; i += blockLength) {
			pending += yield* Effect.try({
				try: () => decoder.decode(chunk.subarray(i, i + blockLength), { stream: true }),
				catch: invalid,
			});
			while (pending.length >= blockLength && !fallback) {
				const end = pending.lastIndexOf('\n', blockLength - 1) + 1;
				if (!end) {
					fallback = true;
					break;
				}
				block(pending.slice(0, end));
				pending = pending.slice(end);
			}
		}
	}));
	if (!fallback) {
		pending += yield* Effect.try({ try: () => decoder.decode(), catch: invalid });
		if (pending) block(pending);
	}
	if (fallback) {
		const source = yield* blob.read;
		let output = source;
		for (const field of rules) output = yield* Effect.fromResult(applyTextEdit(source, output, field));
		return source === output ? undefined : reviewEdit({ path, before: source, after: output });
	}
	if (seen.size !== rules.length) return yield* precondition(missing);
	if (!before) return undefined;
	const original = encoder.encode(before);
	const change = replacement(original, encoder.encode(after));
	const size = blob.size - change.remove + Buffer.byteLength(change.insert);
	if (size > maxVersionFileBytes) return yield* precondition(`Version file exceeds 4 MiB: ${path}`);
	const range = { ...change, offset: start + change.offset };
	const afterOid = size === blob.size ? hash.digest('hex') : yield* spliceOid(blob, range);
	return {
		path,
		...excerpt(original, change),
		splice: { beforeOid: blob.oid, afterOid, size: blob.size, ...range },
	};
});
