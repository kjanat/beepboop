import { Schema } from 'effect';
import type { RefPlan } from '@/domain/refs.ts';
import { autoMergeMethods } from '@/domain/setup-terms.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { PreparationResult } from '@/release/domain/execution/types.ts';

export const refPlanSchema: Schema.Codec<RefPlan, unknown> = mutableStruct({
	distribution: Schema.optional(mutableStruct({
		sourceSha: Schema.String,
		commit: Schema.String,
		tree: Schema.String,
		ancestryCommit: Schema.String,
		branch: Schema.String,
		expected: Schema.String,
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
