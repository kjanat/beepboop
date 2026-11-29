import { Schema } from 'effect';
import { autoMergeMethods } from '@/domain/setup-terms.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';
import type { PreparationResult } from '@/release/domain/execution/types.ts';

const autoMergeMethod = Schema.Literals(autoMergeMethods);
export const autoMergeSchema = Schema.Union([
	mutableStruct({ method: autoMergeMethod, state: Schema.Literal('enabled') }),
	mutableStruct({ method: autoMergeMethod, state: Schema.Literal('refused'), note: Schema.String }),
]);
export const preparationResultSchema: Schema.Codec<PreparationResult, unknown> = Schema.Union([
	mutableStruct({
		kind: Schema.Literal('pull-request'),
		url: Schema.String,
		head: Schema.String,
		autoMerge: Schema.optional(autoMergeSchema),
	}),
	mutableStruct({ kind: Schema.Literal('commit'), url: Schema.String, head: Schema.String }),
]);
