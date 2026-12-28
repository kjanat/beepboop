import { Schema } from 'effect';
import { shaSchema } from '@/domain/parsing/schema-result.ts';
import { sha256HexPattern } from '@/kernel/schema/ids.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

export const artifactRefSchema = mutableStruct({
	digest: Schema.String.check(Schema.makeFilter(value => sha256HexPattern.test(value))),
	size: count.check(Schema.isLessThanOrEqualTo(4 * 1024 * 1024)),
});
export type ArtifactRef = typeof artifactRefSchema.Type;
export const artifactUploadSchema = mutableStruct({
	path: Schema.String,
	artifact: artifactRefSchema,
	runId: Schema.optional(count),
	runAttempt: Schema.optional(count),
	priorBytes: Schema.optional(count),
	afterOid: Schema.optional(shaSchema),
});
export type ArtifactUpload = typeof artifactUploadSchema.Type;

/** Git blob IDs and UTF-8 byte coordinates at the plan's immutable sourceSha. */
export const spliceSchema = mutableStruct({
	beforeOid: shaSchema,
	afterOid: shaSchema,
	size: count,
	offset: count,
	remove: count,
	insert: Schema.String,
	artifact: Schema.optional(artifactRefSchema),
}).check(
	Schema.makeFilter(s => s.offset + s.remove <= s.size || 'Splice exceeds source blob'),
	Schema.makeFilter(s => !s.artifact || !s.insert || 'An external splice cannot have inline bytes'),
);
