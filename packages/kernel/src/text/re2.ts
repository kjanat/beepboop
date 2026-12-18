import type { RE2MatchArray } from '@kjanat/re2-wasm';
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

export function* findAll(input: string, pattern: RE2 | RegExp) {
	if (!pattern.global) throw new TypeError('Expected a global expression');
	for (const match of pattern[Symbol.matchAll](input)) {
		assertWholeMatch(match);
		yield match;
	}
}

function assertWholeMatch(match: RE2MatchArray): asserts match is RE2MatchArray & { 0: string; index: number } {
	if (match[0] === undefined || match.index === undefined) throw new TypeError('RE2 returned an incomplete match');
}
