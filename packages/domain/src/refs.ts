import { Effect, Schema } from 'effect';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { digestHex } from '@/kernel/crypto/digest.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';

export type { RefPolicy } from '@/domain/ref-policy.ts';

export const refStateSchema = mutableStruct({ name: Schema.String, oid: Schema.String, commit: Schema.String });
export type RefState = Decoded<typeof refStateSchema>;

const refChangeSchema = mutableStruct({
	name: Schema.String,
	expected: Schema.NullOr(Schema.String),
	commit: Schema.String,
	annotated: Schema.Boolean,
	signed: Schema.Boolean,
	object: Schema.optional(Schema.String),
	replaces: Schema.optional(Schema.Boolean),
});
export type RefChange = Decoded<typeof refChangeSchema>;
/** A planned tag before it is made. `signed` is undefined when the policy leaves it open. */
export type PlannedRef = Omit<RefChange, 'signed'> & { signed: boolean | undefined };

const distributionEvidenceSchema = mutableStruct({
	sourceSha: Schema.String,
	commit: Schema.String,
	tree: Schema.String,
	ancestryCommit: Schema.String,
	branch: Schema.String,
	expected: Schema.NullOr(Schema.String),
	/** The branch already has the ancestry commit, and only tags are made again. */
	landed: Schema.optional(Schema.Boolean),
});
export type DistributionEvidence = Decoded<typeof distributionEvidenceSchema>;

export const refPlanSchema = mutableStruct({
	versionTag: Schema.optional(refStateSchema),
	distribution: Schema.optional(distributionEvidenceSchema),
	repository: Schema.String,
	executionId: Schema.String,
	version: Schema.String,
	changes: mutableArray(refChangeSchema),
	publicKey: Schema.optional(Schema.String),
});
export type RefPlan = Decoded<typeof refPlanSchema>;
export type PlannedRefs = Omit<RefPlan, 'changes'> & { readonly changes: readonly PlannedRef[] };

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
export function tagPayload(change: Pick<RefChange, 'commit' | 'name'>, message: string, tagger: string): string {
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

/** A replacement's lease names the old object. Only a preserved tag can use
 * that lease as its target. Older runners pinned the primary tag separately. */
export const plannedTagOid = Effect.fnUntraced(function*(change: RefChange, confirmed?: string) {
	if (!change.annotated) {
		if (change.signed || change.object !== undefined) return undefined;
		return confirmed === undefined || confirmed === change.commit ? change.commit : undefined;
	}
	const oid = change.object !== undefined
		? yield* tagObjectId(change.object)
		: change.replaces
		? confirmed
		: change.expected ?? confirmed;
	if (oid === change.commit || (confirmed !== undefined && confirmed !== oid)) return undefined;
	return oid;
});
