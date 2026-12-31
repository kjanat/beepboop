import { Array as Arr, Effect, Schema, SchemaGetter, SchemaTransformation, Struct } from 'effect';
import { distributionPathProblem } from '@/domain/distribution-validation.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { versionFilePath } from '@/domain/version-file-rules.ts';
import { versionFieldSchema } from '@/domain/version-files.ts';
import { tagPrefixSchema } from '@/domain/workflow-setup.ts';
import { isRecord } from '@/kernel/collections/records.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import type { Decoded, Encoded } from '@/kernel/schema/structs.ts';
import { looseStruct, mapped, mutableArray, strictStruct } from '@/kernel/schema/structs.ts';

const aliasSeries = Schema.Literals(['major', 'minor']);
const tagKinds = Schema.Literals(['annotated', 'lightweight']).annotate({
	identifier: 'tagKind',
	description:
		'annotated: a tag object with a message, which can be signed. lightweight: only a name for a commit. Default: annotated version tags, lightweight aliases.',
});
const signed = Schema.optional(
	Schema.Boolean.annotate({
		description:
			'Annotated tags only. true: refuse to release without a signature. false: never sign. Default: sign whenever the signing service is available.',
	}),
);
const tagFields = { kind: Schema.optional(tagKinds), signed };
const metadata = Schema.Union([
	versionFieldSchema,
	strictStruct({ file: versionFilePath, key: textSchema }).pipe(
		Schema.annotateEncoded({ description: 'Shorthand for a top-level JSON field.' }),
	),
]);
export type AliasMetadata = Decoded<typeof metadata>;

const signable = Schema.makeFilter<{ readonly kind?: string | undefined; readonly signed?: boolean | undefined }>(
	({ kind, signed }) =>
		!(signed && kind === 'lightweight') || { path: ['signed'], issue: 'Only an annotated tag can be signed' },
	{
		toJsonSchema: () => ({
			not: { required: ['kind', 'signed'], properties: { kind: { const: 'lightweight' }, signed: { const: true } } },
		}),
	},
);
const seriesAlias = { series: aliasSeries, prefix: Schema.optional(tagPrefixSchema) };
const metadataAlias = { prefix: tagPrefixSchema, metadata };
const refAlias = Schema.Union([
	aliasSeries,
	strictStruct({ ...seriesAlias, ...tagFields }).check(signable),
	strictStruct({ ...metadataAlias, ...tagFields }).check(signable),
]);
const writtenTagFields = {
	kind: Schema.optional(
		Schema.Union([tagKinds, Schema.Literal('signed').annotate({ deprecated: true })]),
	),
	signed,
};
const writtenAlias = Schema.Union([
	aliasSeries,
	strictStruct({ ...seriesAlias, ...writtenTagFields }).check(signable),
	strictStruct({ ...metadataAlias, ...writtenTagFields }).check(signable),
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
	...tagFields,
	immutable: Schema.optional(Schema.Boolean),
};
const aliases = mutableArray(refAlias).pipe(Schema.withDecodingDefault(Effect.succeed([])));
const writtenFields = {
	...fields,
	aliases: mutableArray(writtenAlias).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
	annotated: Schema.optional(Schema.Boolean).annotate({ deprecated: true }),
};

// Setup reads one layer before preset resolution. Preserve omitted keys and leave defaults
// to the complete policy, including when a preset supplies the phase or distribution ancestry.
export const refPolicyOverrides = looseStruct({
	...Struct.map(Struct.map(writtenFields, Schema.toEncoded), Schema.optional),
	distribution: Schema.optional(looseStruct(Struct.map(distribution.fields, Schema.optional))),
});

const distributionFields = {
	phase: Schema.Literal('version'),
	kind: Schema.optional(Schema.Literal('annotated')),
	signed: Schema.optional(Schema.Literal(true)),
	immutable: Schema.Literal(true),
	distribution,
};
const noDistribution = { distribution: Schema.optional(Schema.Never) };
const policy = Schema.Union([
	strictStruct({ ...fields, aliases, ...noDistribution }),
	strictStruct({ ...fields, aliases, ...distributionFields }),
]);
const writtenPolicy = Schema.Union([
	strictStruct({ ...writtenFields, ...noDistribution }),
	strictStruct({
		...writtenFields,
		...distributionFields,
		annotated: Schema.optional(Schema.Literal(true)).annotate({ deprecated: true }),
	}),
]);

// Check the same combinations in repository input and decoded, persisted bindings.
const validOptions = Schema.makeFilter<
	Pick<Encoded<typeof writtenPolicy>, 'phase' | 'aliases' | 'signed' | 'annotated'>
>(value => {
	if (value.aliases && Arr.dedupe(value.aliases).length !== value.aliases.length) {
		return { path: ['aliases'], issue: 'Duplicate alias' };
	}
	if (value.signed && value.annotated === false) {
		return { path: ['annotated'], issue: 'Only an annotated tag can be signed' };
	}
	return true;
}, {
	toJsonSchema: () => ({
		properties: { aliases: { uniqueItems: true } },
		not: {
			required: ['signed', 'annotated'],
			properties: { signed: { const: true }, annotated: { const: false } },
		},
	}),
});

export const refPolicyValue = Schema.toType(policy).check(signable, validOptions);
export type RefPolicy = Decoded<typeof refPolicyValue>;

type WrittenPolicy = Decoded<typeof writtenPolicy>;
function currentAlias(alias: WrittenPolicy['aliases'][number]): RefPolicy['aliases'][number] {
	if (typeof alias === 'string') return alias;
	const { kind, ...rest } = alias;
	if (kind === undefined) return rest;
	return kind === 'signed' ? { ...rest, kind: 'annotated', signed: true } : { ...rest, kind };
}
function currentPolicy(value: WrittenPolicy): RefPolicy {
	const aliases = value.aliases.map(currentAlias);
	if (value.distribution) {
		const { annotated: _annotated, ...policy } = value;
		return { ...policy, aliases };
	}
	const { annotated, ...policy } = value;
	const written = policy.kind ?? (annotated === undefined ? undefined : annotated ? 'annotated' : 'lightweight');
	const kind = written ?? (policy.signed === false ? defaultKind(policy.phase) : undefined);
	return { ...policy, aliases, ...(kind === undefined ? {} : { kind }) };
}
const written = Schema.flip(Schema.flip(writtenPolicy).check(signable, validOptions));
export const refPolicy = mapped(written, refPolicyValue, currentPolicy, value => value).pipe(
	Schema.annotateEncoded({ identifier: 'refPolicy' }),
);
function currentStoredPolicy(value: WrittenPolicy): RefPolicy {
	const current = currentPolicy(value);
	if (!signingUnclear(value)) return current;
	if (current.kind === defaultKind(current.phase)) return { ...current, kind: undefined };
	const { signed: _signed, ...policy } = current;
	return policy;
}
export const storedRefPolicy = Schema.Unknown.pipe(
	Schema.decodeTo(Schema.Unknown, {
		decode: SchemaGetter.transform(withoutPromotionJob),
		encode: SchemaGetter.passthrough(),
	}),
	Schema.decodeTo(
		mapped(
			written,
			refPolicyValue,
			currentStoredPolicy,
			value => value,
		),
		SchemaTransformation.passthrough({ strict: false }),
	),
);
/** Older stored policies name a job of a workflow that GitHub started. */
function withoutPromotionJob(stored: unknown): unknown {
	if (!isRecord(stored)) return stored;
	const { promotionJob: _promotionJob, ...policy } = stored;
	return policy;
}

function defaultKind(phase: RefPolicy['phase']): 'annotated' | 'lightweight' {
	return phase === 'version' ? 'annotated' : 'lightweight';
}

/**
 * Policies stored before tag kinds have `signed: false` and no kind, also when the repository said
 * nothing about signing.
 */
export function signingUnclear(policy: Pick<RefPolicy, 'kind' | 'signed' | 'distribution'>): boolean {
	return policy.signed === false && policy.kind === undefined && !policy.distribution;
}

/** Whether two policies are the same. An unclear one also equals a policy that it can stand for. */
export function sameRefPolicy(left: RefPolicy | undefined, right: RefPolicy | undefined): boolean {
	if (!left || !right) return left === right;
	if (!signingUnclear(left) && !signingUnclear(right)) return structurallyEqual(left, right);
	const comparable = (policy: RefPolicy) =>
		!policy.signed && !policy.distribution && (policy.kind ?? defaultKind(policy.phase)) === defaultKind(policy.phase)
			? { ...policy, kind: undefined, signed: undefined }
			: policy;
	return structurallyEqual(comparable(left), comparable(right));
}

export interface TagForm {
	readonly kind: 'annotated' | 'lightweight';
	/** Undefined means signed when a signer is available. */
	readonly signed: boolean | undefined;
}
/** The tags that a policy makes, or one of its aliases. An alias inherits what it does not set. */
export function tagForm(
	policy: Pick<RefPolicy, 'phase' | 'kind' | 'signed' | 'distribution'>,
	alias: Pick<RefPolicy, 'kind' | 'signed'> = {},
): TagForm {
	const kind = alias.kind ?? (alias.signed ? 'annotated' : undefined)
		?? policy.kind ?? (policy.signed ? 'annotated' : defaultKind(policy.phase));
	return kind === 'annotated'
		? { kind, signed: alias.signed ?? (signingUnclear(policy) ? undefined : policy.signed) }
		: { kind, signed: false };
}

export function createsLightweightVersionTags(policy: RefPolicy | undefined): boolean {
	return policy?.phase === 'version' && tagForm(policy).kind === 'lightweight';
}
