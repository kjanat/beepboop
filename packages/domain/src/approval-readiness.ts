import { Schema } from 'effect';
import { countSchema } from '@/domain/parsing/schema-result.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct, strictStruct } from '@/kernel/schema/structs.ts';

const finding = mutableStruct({ message: Schema.String, runId: Schema.optional(countSchema) });

export const approvalReadinessFields = {
	pending: mutableArray(finding),
	failed: mutableArray(finding),
	blocked: mutableArray(Schema.String),
};
export const approvalReadinessSchema = strictStruct(approvalReadinessFields);
export type ApprovalReadiness = Decoded<typeof approvalReadinessSchema>;
