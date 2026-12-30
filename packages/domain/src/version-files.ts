import { RE2 } from '@kjanat/re2-wasm';
import { Result, Schema } from 'effect';
import {
	maximumTextVersionPatternLength,
	versionFields,
	versionFileRulesWithPattern,
} from '@/domain/version-file-rules.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';

function compiledTextVersionPattern(pattern: string) {
	return Result.try({
		try: () => {
			if (pattern.length > maximumTextVersionPatternLength) {
				throw new SyntaxError(`Text version pattern exceeds ${maximumTextVersionPatternLength} characters`);
			}
			return new RE2(pattern, 'dgmu');
		},
		catch: error => {
			if (error instanceof SyntaxError) return error;
			throw error;
		},
	});
}

export const re2Pattern = Schema.String.check(Schema.isMinLength(1)).check(
	Schema.makeFilter<string>(pattern =>
		Result.match(compiledTextVersionPattern(pattern), {
			onSuccess: () => true,
			onFailure: error => `Expected an RE2-compatible regular expression: ${error.message}`,
		})
	),
).pipe(Schema.brand('Re2Pattern'));
export type Re2Pattern = typeof re2Pattern.Type;

export function textVersionPattern(pattern: Re2Pattern) {
	return compiledTextVersionPattern(pattern);
}

export const versionFieldSchema = Schema.Union(versionFields(re2Pattern, {})).annotate({
	identifier: 'versionField',
	description: 'Read one string from a JSON, YAML, TOML or text file at a repository-relative path.',
});
export type VersionField = Decoded<typeof versionFieldSchema>;

export const versionFileSchema = versionFileRulesWithPattern(re2Pattern);
export type VersionFile = Decoded<typeof versionFileSchema>;
