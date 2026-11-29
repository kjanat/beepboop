import { Schema } from 'effect';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { looseStruct } from '@/kernel/schema/structs.ts';

export const setupDocumentSchema = looseStruct({
	url: Schema.optional(Schema.String),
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
	observationsKept: Schema.optional(Schema.Boolean),
	choices: Schema.optional(Schema.Unknown),
	edits: Schema.optional(Schema.Unknown),
	options: Schema.optional(Schema.Unknown),
	streams: Schema.optional(Schema.Unknown),
});
export type SetupDocument = Decoded<typeof setupDocumentSchema>;
