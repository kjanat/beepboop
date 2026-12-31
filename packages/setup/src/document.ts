import { Schema, SchemaGetter, SchemaTransformation } from 'effect';
import { setupBootstrap, setupChoicesLegacyCodec } from '@/domain/setup-choices-and-requests.ts';
import { setupCredentialBindings } from '@/domain/setup-plan.ts';
import { isRecord } from '@/kernel/collections/records.ts';
import type { Decoded, Encoded } from '@/kernel/schema/structs.ts';
import { encodeSync, looseStruct, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import { savedSetupOptionsCodec } from '@/setup/types.ts';

export const previouslyGeneratedSetupEditsSchema = mutableArray(
	mutableStruct({ path: Schema.String, before: Schema.String, after: Schema.String }),
);
/** Older choices can watch workflows that started themselves. Setup proposes those again. */
function withoutWatchedWorkflows(stored: unknown): unknown {
	const streams = isRecord(stored) && Array.isArray(stored.streams) ? stored.streams : [];
	return streams.some(stream => isRecord(stream) && Object.hasOwn(stream, 'observe')) ? undefined : stored;
}
const storedChoices = Schema.Unknown.pipe(
	Schema.decodeTo(Schema.Unknown, {
		decode: SchemaGetter.transform(withoutWatchedWorkflows),
		encode: SchemaGetter.passthrough(),
	}),
	Schema.decodeTo(Schema.UndefinedOr(setupChoicesLegacyCodec), SchemaTransformation.passthrough({ strict: false })),
);
export const setupDocumentSchema = looseStruct({
	url: Schema.optional(Schema.String),
	revisioned: Schema.optional(Schema.Boolean),
	head: Schema.optional(Schema.String),
	content: Schema.optional(Schema.String),
	sourceSha: Schema.optional(Schema.String),
	checkedSha: Schema.optional(Schema.String),
	actionsRevision: Schema.optional(Schema.String),
	migration: Schema.optional(Schema.Literal('proposed')),
	maintenanceFingerprint: Schema.optional(Schema.String),
	formatMigration: Schema.optional(Schema.String),
	formatOnly: Schema.optional(Schema.Boolean),
	inferred: Schema.optional(Schema.Boolean),
	choices: Schema.optional(storedChoices),
	credentialBindings: Schema.optional(setupCredentialBindings),
	approvedBootstrap: Schema.optional(mutableArray(mutableStruct({
		...setupBootstrap.fields,
		stream: Schema.String,
		file: Schema.String,
		credentialGeneration: Schema.optional(Schema.NullOr(Schema.String)),
		packages: mutableArray(mutableStruct({ id: Schema.String, name: Schema.String })),
	}))),
	edits: Schema.optional(previouslyGeneratedSetupEditsSchema),
	options: Schema.optional(savedSetupOptionsCodec),
	deprecatedBeginOperationRename: Schema.optional(mutableStruct({
		fingerprint: Schema.String,
		url: Schema.String,
		head: Schema.String,
		edits: previouslyGeneratedSetupEditsSchema,
	})),
});
export type SetupDocument = Decoded<typeof setupDocumentSchema>;
export type StoredSetupDocument = Encoded<typeof setupDocumentSchema>;
export function encodeSetupDocumentForStorage(document: SetupDocument): StoredSetupDocument {
	return encodeSync(setupDocumentSchema, document);
}
