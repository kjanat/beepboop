import { Effect, Schema } from 'effect';
import { invalidRepositoryPathPattern, repositoryRelativePath } from '@/kernel/path/relative-path.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, strictStruct } from '@/kernel/schema/structs.ts';

export const maximumTextVersionPatternLength = 4096;

export const versionFilePath = Schema.String.check(Schema.makeFilter<string>(
	path => repositoryRelativePath(path) || 'Expected a repository-relative path',
	{ toJsonSchema: () => ({ not: { pattern: invalidRepositoryPathPattern.source } }) },
)).annotate({ identifier: 'repositoryRelativePath' });
const location = {
	path: versionFilePath,
	group: Schema.optional(Schema.String.check(Schema.isMinLength(1))),
};
const editOptions = {
	group: location.group,
	template: Schema.String.check(Schema.isMaxLength(1000)).pipe(Schema.withDecodingDefault(Effect.succeed('{version}'))),
};
const arrayIndex = Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThanOrEqualTo(0));
const fieldName = Schema.String.check(Schema.isMinLength(1));
const manifestKey = mutableArray(Schema.Union([fieldName, arrayIndex])).check(Schema.isMinLength(1));
const tomlKey = mutableArray(Schema.Union([Schema.String, arrayIndex])).check(Schema.isMinLength(1));

/** Reading and updating use the same selectors. Only edits take a version group and a template. */
export function versionFields<P extends Schema.Top, F extends Schema.Struct.Fields>(pattern: P, options: F) {
	const common = { path: versionFilePath, ...options };
	return [
		strictStruct({ ...common, format: Schema.Literal('json'), key: manifestKey }),
		strictStruct({ ...common, format: Schema.Literal('yaml'), key: manifestKey }),
		strictStruct({ ...common, format: Schema.Literal('toml'), key: tomlKey }),
		strictStruct({ ...common, format: Schema.Literal('text'), prefix: fieldName, suffix: fieldName }),
		strictStruct({ ...common, format: Schema.Literal('text'), pattern }),
	] as const;
}

export function versionFileRulesWithPattern<P extends Schema.Top>(pattern: P) {
	return Schema.Union([
		strictStruct({ ...location, format: Schema.Literal('keep-a-changelog') }),
		...versionFields(pattern, editOptions),
	]);
}

export const versionFileRuleSchema = versionFileRulesWithPattern(
	Schema.String.check(Schema.isMinLength(1)).check(Schema.isMaxLength(maximumTextVersionPatternLength)),
);
export type VersionFileRule = Decoded<typeof versionFileRuleSchema>;
