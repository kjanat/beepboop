import type { Effect } from 'effect';
import { Schema } from 'effect';
import { stringsSchema, textSchema } from '@/domain/parsing/schema-result.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { tagPrefixSchema } from '@/domain/workflow-setup.ts';
import { digestHex } from '@/kernel/crypto/digest.ts';
import { repositoryRelativePath } from '@/kernel/path/relative-path.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct, refined, strictStruct } from '@/kernel/schema/structs.ts';

const aliasSeries = Schema.Literals(['major', 'minor']);
const aliasKind = Schema.optional(Schema.Literals(['lightweight', 'annotated', 'signed']));
export const refAlias = Schema.Union([
	aliasSeries,
	strictStruct({ series: aliasSeries, prefix: Schema.optional(tagPrefixSchema), kind: aliasKind }),
	strictStruct({
		prefix: tagPrefixSchema,
		metadata: strictStruct({
			file: refined(Schema.String, repositoryRelativePath, 'Use a repository-relative metadata file'),
			key: Schema.String.check(Schema.isMinLength(1)),
		}),
		kind: aliasKind,
	}),
]).annotate({ identifier: 'refAlias' });

const refPolicyShape = refined(
	mutableStruct({
		phase: Schema.Literals(['version', 'aliases']),
		prefix: Schema.String,
		aliases: mutableArray(Schema.toType(refAlias)),
		annotated: Schema.optional(Schema.Boolean),
		promotionJob: Schema.optional(textSchema),
		signed: Schema.Boolean,
		immutable: Schema.optional(Schema.Boolean),
		distribution: Schema.optional(mutableStruct({ files: stringsSchema, ancestry: Schema.Literal('ours') })),
	}),
	value => !value.signed || value.annotated !== false,
	'Signing requires an annotated tag',
);
export const refPolicyValue = refined(
	refined(
		refPolicyShape,
		value => value.promotionJob === undefined || value.phase === 'aliases',
		'Only alias publication can require a promotion job',
	),
	value => !value.distribution || (value.phase === 'version' && value.signed && value.immutable === true),
	'Distribution publication requires signed version refs and immutable Releases',
);
export type RefPolicy = Decoded<typeof refPolicyValue>;
export interface RefState {
	name: string;
	oid: string;
	commit: string;
}
export interface RefChange {
	name: string;
	expected: string | null;
	commit: string;
	annotated: boolean;
	signed: boolean;
	object?: string;
	replaces?: boolean;
}
export interface DistributionEvidence {
	sourceSha: string;
	commit: string;
	tree: string;
	ancestryCommit: string;
	branch: string;
	expected: string | null;
}
export interface RefPlan {
	versionTag?: RefState;
	distribution?: DistributionEvidence;
	repository: string;
	executionId: string;
	version: string;
	changes: RefChange[];
	publicKey?: string;
}
export const refStateSchema = mutableStruct({ name: Schema.String, oid: Schema.String, commit: Schema.String });
export const refPlanSchema: Schema.Codec<RefPlan, unknown> = mutableStruct({
	versionTag: Schema.optional(refStateSchema),
	distribution: Schema.optional(mutableStruct({
		sourceSha: Schema.String,
		commit: Schema.String,
		tree: Schema.String,
		ancestryCommit: Schema.String,
		branch: Schema.String,
		expected: Schema.NullOr(Schema.String),
	})),
	repository: Schema.String,
	executionId: Schema.String,
	version: Schema.String,
	changes: mutableArray(mutableStruct({
		name: Schema.String,
		expected: Schema.NullOr(Schema.String),
		commit: Schema.String,
		annotated: Schema.Boolean,
		signed: Schema.Boolean,
		object: Schema.optional(Schema.String),
		replaces: Schema.optional(Schema.Boolean),
	})),
	publicKey: Schema.optional(Schema.String),
});
export interface SigningIdentity {
	publicKey: string;
	userId: string;
}
/** The `Signer` RPC entrypoint of gpg-signing-service. */
export interface TagSignerBinding {
	identity(): Promise<SigningIdentity>;
	sign(data: string, caller: string): Promise<string>;
}
export function tagObject(change: RefChange, version: string, tagger: string, signature: string): string {
	return `${tagPayload(change, `Release ${version}`, tagger)}${
		signature.endsWith('\n') ? signature : `${signature}\n`
	}`;
}
export function tagPayload(change: RefChange, message: string, tagger: string): string {
	return `object ${change.commit}\ntype commit\ntag ${change.name}\ntagger ${tagger}\n\n${message}\n`;
}
export interface ModuleTag {
	id: string;
	prefix: string;
}
export function tagObjectId(object: string): Effect.Effect<string, DomainError> {
	const bytes = new TextEncoder().encode(object);
	const header = new TextEncoder().encode(`tag ${bytes.length}\0`);
	const data = new Uint8Array(header.length + bytes.length);
	data.set(header);
	data.set(bytes, header.length);
	return fromPromise(() => digestHex('SHA-1', data));
}
