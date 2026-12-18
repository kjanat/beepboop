import { Schema } from 'effect';
import { countSchema, textSchema } from '@/domain/parsing/schema-result.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct, strictStruct } from '@/kernel/schema/structs.ts';

export const approvalCheck = mutableStruct({
	message: Schema.String,
	runId: Schema.optional(countSchema),
	checkName: Schema.optional(Schema.String),
	checkSource: Schema.optional(textSchema),
});
export type ApprovalCheck = Decoded<typeof approvalCheck>;

export const approvalReadinessFields = {
	stale: Schema.optional(Schema.Literal(true)),
	pending: mutableArray(approvalCheck),
	failed: mutableArray(approvalCheck),
	blocked: mutableArray(Schema.String),
};
export const approvalReadinessSchema = strictStruct(approvalReadinessFields);
export type ApprovalReadiness = Decoded<typeof approvalReadinessSchema>;
