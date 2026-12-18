import { Effect, Schema } from 'effect';
import { repositoryRelativePath } from '@/kernel/path/relative-path.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, refined, strictStruct } from '@/kernel/schema/structs.ts';

export const maximumTextVersionPatternLength = 4096;

const location = {
	path: refined(Schema.String, repositoryRelativePath, 'Expected a repository-relative path'),
	group: Schema.optional(Schema.String.check(Schema.isMinLength(1))),
};
const common = {
	...location,
	template: Schema.String.check(Schema.isMaxLength(1000)).pipe(Schema.withDecodingDefault(Effect.succeed('{version}'))),
};
const arrayIndex = Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThanOrEqualTo(0));
const manifestKey = mutableArray(
	Schema.Union([
		Schema.String.check(Schema.isMinLength(1)),
		arrayIndex,
	]),
).check(Schema.isMinLength(1));

export function versionFileRulesWithPattern<P extends Schema.Top>(pattern: P) {
	return Schema.Union([
		strictStruct({ ...location, format: Schema.Literal('keep-a-changelog') }),
		strictStruct({ ...common, format: Schema.Literal('json'), key: manifestKey }),
		strictStruct({ ...common, format: Schema.Literal('yaml'), key: manifestKey }),
		strictStruct({
			...common,
			format: Schema.Literal('toml'),
			key: mutableArray(Schema.Union([Schema.String, arrayIndex])).check(Schema.isMinLength(1)),
		}),
		strictStruct({
			...common,
			format: Schema.Literal('text'),
			prefix: Schema.String.check(Schema.isMinLength(1)),
			suffix: Schema.String.check(Schema.isMinLength(1)),
		}),
		strictStruct({ ...common, format: Schema.Literal('text'), pattern }),
	]);
}

export const versionFileRuleSchema = versionFileRulesWithPattern(
	Schema.String.check(Schema.isMinLength(1)).check(Schema.isMaxLength(maximumTextVersionPatternLength)),
);
export type VersionFileRule = Decoded<typeof versionFileRuleSchema>;
