import type { RE2ExecArray } from '@kjanat/re2-wasm';
import { RE2 } from '@kjanat/re2-wasm';

const compiled = new Map<string, RE2>();

export function re2(pattern: string | RegExp, flags = typeof pattern === 'string' ? '' : pattern.flags): RE2 {
	const unicode = flags.includes('u') ? flags : `${flags}u`;
	const source = typeof pattern === 'string' ? pattern : pattern.source;
	const key = `${unicode}:${source}`;
	const cached = compiled.get(key);
	if (cached) {
		cached.lastIndex = 0;
		return cached;
	}
	const expression = new RE2(source, unicode);
	if (compiled.size >= 512) compiled.clear();
	compiled.set(key, expression);
	return expression;
}

export type { RE2 };

export function splitFields(input: string, separator: RE2): string[] {
	const fields = separator.split(input);
	if (fields.every(field => field !== undefined)) return fields;
	throw new TypeError('Field separators cannot contain unmatched capturing groups');
}

// RE2's matchAll clones the WASM program on every scan. Keep the cursor local
// so concurrent scans can safely reuse a compiled expression.
export function* findAll(input: string, pattern: RE2 | RegExp) {
	if (pattern instanceof RegExp) {
		yield* input.matchAll(pattern);
		return;
	}
	if (!pattern.global) throw new TypeError('Expected a global expression');
	let cursor = 0;
	while (cursor <= input.length) {
		pattern.lastIndex = cursor;
		const match = pattern.exec(input);
		pattern.lastIndex = 0;
		if (!match) return;
		assertWholeMatch(match);
		cursor = match.index + match[0].length;
		if (!match[0].length) cursor += (input.codePointAt(cursor) ?? 0) > 0xffff ? 2 : 1;
		yield match;
	}
}

function assertWholeMatch(match: RE2ExecArray): asserts match is RE2ExecArray & { 0: string } {
	if (match[0] === undefined) throw new TypeError('RE2 returned an incomplete match');
}
