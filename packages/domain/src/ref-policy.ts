import { Array as Arr, Effect, Schema, Struct } from 'effect';
import { distributionPathProblem } from '@/domain/distribution-validation.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { versionFilePath } from '@/domain/version-file-rules.ts';
import { versionFieldSchema } from '@/domain/version-files.ts';
import { tagPrefixSchema } from '@/domain/workflow-setup.ts';
import type { Decoded, Encoded } from '@/kernel/schema/structs.ts';
import { looseStruct, mapped, mutableArray, strictStruct } from '@/kernel/schema/structs.ts';

const aliasSeries = Schema.Literals(['major', 'minor']);
const kind = Schema.optional(
	Schema.Literals(['lightweight', 'annotated', 'signed']).annotate({
		identifier: 'tagKind',
		description:
			'lightweight: only a name. annotated: a tag object with a message. signed: annotated, with a signature. Default: signed version tags, lightweight aliases.',
	}),
);
export type TagKind = NonNullable<Decoded<typeof kind>>;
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
	kind,
	promotionJob: Schema.optional(textSchema),
	immutable: Schema.optional(Schema.Boolean),
};

// Setup reads one layer before preset resolution. Preserve omitted keys and leave defaults
// to the complete policy, including when a preset supplies the phase or distribution ancestry.
export const refPolicyOverrides = looseStruct({
	...Struct.map(Struct.map(fields, Schema.toEncoded), Schema.optional),
	distribution: Schema.optional(looseStruct(Struct.map(distribution.fields, Schema.optional))),
});

const distributionFields = {
	...fields,
	phase: Schema.Literal('version'),
	kind: Schema.optional(Schema.Literal('signed')),
	promotionJob: Schema.optional(Schema.Never),
	immutable: Schema.Literal(true),
	distribution,
};
const policy = Schema.Union([
	strictStruct({ ...fields, distribution: Schema.optional(Schema.Never) }),
	strictStruct(distributionFields),
]);
const writtenPolicy = Schema.Union([
	strictStruct({
		...fields,
		distribution: Schema.optional(Schema.Never),
		signed: Schema.optional(Schema.Boolean).annotate({ deprecated: true }),
		annotated: Schema.optional(Schema.Boolean).annotate({ deprecated: true }),
	}),
	strictStruct({
		...distributionFields,
		signed: Schema.optional(Schema.Literal(true)).annotate({ deprecated: true }),
		annotated: Schema.optional(Schema.Literal(true)).annotate({ deprecated: true }),
	}),
]);

export function legacyTagKind(
	{ phase, signed, annotated }: { phase?: unknown; signed?: unknown; annotated?: unknown },
): TagKind | undefined {
	if (signed === true) return 'signed';
	if (annotated === false) return 'lightweight';
	if (annotated === true) return 'annotated';
	return signed === false && phase !== 'aliases' ? 'annotated' : undefined;
}

// Check the same combinations in repository input and decoded, persisted bindings.
const validOptions = Schema.makeFilter<Encoded<typeof writtenPolicy>>(value => {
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

export const refPolicyValue = Schema.toType(policy).check(validOptions);
function currentPolicy(value: Decoded<typeof writtenPolicy>) {
	if (value.distribution) {
		const { signed: _signed, annotated: _annotated, ...policy } = value;
		return policy;
	}
	const { signed, annotated, ...policy } = value;
	const kind = policy.kind ?? legacyTagKind({ phase: policy.phase, signed, annotated });
	return kind === undefined ? policy : { ...policy, kind };
}
export const refPolicy = mapped(
	Schema.flip(Schema.flip(writtenPolicy).check(validOptions)),
	refPolicyValue,
	currentPolicy,
	value => value,
).pipe(Schema.annotateEncoded({ identifier: 'refPolicy' }));
export type RefPolicy = Decoded<typeof refPolicyValue>;

export function tagKind(policy: Pick<RefPolicy, 'phase' | 'kind'>): TagKind {
	return policy.kind ?? (policy.phase === 'version' ? 'signed' : 'lightweight');
}

export function createsLightweightVersionTags(policy: RefPolicy | undefined): boolean {
	return policy?.phase === 'version' && tagKind(policy) === 'lightweight';
}
