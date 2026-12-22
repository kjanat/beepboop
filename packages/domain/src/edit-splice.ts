import { Schema } from 'effect';
import { shaSchema } from '@/domain/parsing/schema-result.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';

const count = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));

/** Git blob IDs and UTF-8 byte coordinates at the plan's immutable sourceSha. */
export const spliceSchema = mutableStruct({
	beforeOid: shaSchema,
	afterOid: shaSchema,
	size: count,
	offset: count,
	remove: count,
	insert: Schema.String,
}).check(Schema.makeFilter(s => s.offset + s.remove <= s.size || 'Splice exceeds source blob'));
