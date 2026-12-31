import { Array as Arr, Effect, Schema, Struct } from 'effect';
import { distributionPathProblem } from '@/domain/distribution-validation.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { versionFilePath } from '@/domain/version-file-rules.ts';
import { versionFieldSchema } from '@/domain/version-files.ts';
import { tagPrefixSchema } from '@/domain/workflow-setup.ts';
import type { Decoded, Encoded } from '@/kernel/schema/structs.ts';
import { looseStruct, mutableArray, strictStruct } from '@/kernel/schema/structs.ts';

const aliasSeries = Schema.Literals(['major', 'minor']);
const kind = Schema.optional(Schema.Literals(['lightweight', 'annotated', 'signed']));
const metadata = Schema.Union([
	versionFieldSchema,
	strictStruct({ file: versionFilePath, key: textSchema }).pipe(
		Schema.annotateEncoded({ description: 'Shorthand for a top-level JSON field.' }),
	),
]);
export type AliasMetadata = Decoded<typeof metadata>;

const refAlias = Schema.Union([
	aliasSeries,
	strictStruct({ series: aliasSeries, prefix: Schema.optional(tagPrefixSchema), kind }),
	strictStruct({ prefix: tagPrefixSchema, metadata, kind }),
]).annotate({ identifier: 'refAlias' });

const distribution = strictStruct({
	files: mutableArray(textSchema).check(
		Schema.isMinLength(1),
		Schema.makeFilter(files =>
			distributionPathProblem(files) === undefined
			|| 'Use distinct, non-overlapping repository-relative distribution file paths outside Git and workflows', {
			toJsonSchema: () => ({ uniqueItems: true }),
		}),
	),
	ancestry: Schema.Literal('ours'),
});
const fields = {
	phase: Schema.Literals(['version', 'aliases']),
	prefix: tagPrefixSchema.pipe(Schema.withDecodingDefault(Effect.succeed('v'))),
	aliases: mutableArray(refAlias).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
	annotated: Schema.optional(Schema.Boolean),
	promotionJob: Schema.optional(textSchema),
	signed: Schema.optional(Schema.Boolean).pipe(
		Schema.annotateEncoded({
			description:
				'Version tags are signed unless this is false or annotated is false. With true, a version tag that already exists must be signed too. Aliases are signed only with true.',
		}),
	),
	immutable: Schema.optional(Schema.Boolean),
};

// Setup reads one layer before preset resolution. Preserve omitted keys and leave defaults
// to the complete policy, including when a preset supplies the phase or distribution ancestry.
export const refPolicyOverrides = looseStruct({
	...Struct.map(Struct.map(fields, Schema.toEncoded), Schema.optional),
	distribution: Schema.optional(looseStruct(Struct.map(distribution.fields, Schema.optional))),
});

const policy = Schema.Union([
	strictStruct({ ...fields, distribution: Schema.optional(Schema.Never) }),
	strictStruct({
		...fields,
		phase: Schema.Literal('version'),
		promotionJob: Schema.optional(Schema.Never),
		annotated: Schema.optional(Schema.Literal(true)),
		signed: Schema.Literal(true),
		immutable: Schema.Literal(true),
		distribution,
	}),
]);

// Check the same combinations in repository input and decoded, persisted bindings.
const validOptions = Schema.makeFilter<Encoded<typeof policy>>(value => {
	if (value.aliases && Arr.dedupe(value.aliases).length !== value.aliases.length) {
		return { path: ['aliases'], issue: 'Duplicate alias' };
	}
	if (value.signed && value.annotated === false) {
		return { path: ['annotated'], issue: 'Signing requires an annotated tag' };
	}
	if (value.promotionJob !== undefined && value.phase !== 'aliases') {
		return { path: ['promotionJob'], issue: 'Only alias publication can require a promotion job' };
	}
	return true;
}, {
	toJsonSchema: () => ({
		properties: { aliases: { uniqueItems: true } },
		not: {
			anyOf: [
				{ required: ['signed', 'annotated'], properties: { signed: { const: true }, annotated: { const: false } } },
				{ required: ['promotionJob'], properties: { phase: { const: 'version' } } },
			],
		},
	}),
});

export const refPolicy = Schema.flip(Schema.flip(policy).check(validOptions)).pipe(
	Schema.annotateEncoded({ identifier: 'refPolicy' }),
);
export const refPolicyValue = Schema.toType(policy).check(validOptions);
export type RefPolicy = Decoded<typeof refPolicy>;
