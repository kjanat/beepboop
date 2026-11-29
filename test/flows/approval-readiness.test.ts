import { expect, test } from 'bun:test';
import { approvalReadiness } from '@/contract/views.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { approvalReadinessSchema } from '@/release/domain/approval-readiness.ts';

test('the coordinator answers approval readiness in exactly the domain shape, and the API tolerates newer fields', () => {
	const readiness = { problems: ['widget lacks license'], blocked: [] };
	expect(decodeSync(approvalReadinessSchema, readiness)).toEqual(readiness);
	expect(() => decodeSync(approvalReadinessSchema, { ...readiness, extra: true })).toThrow();
	expect(decodeSync(approvalReadiness, { ...readiness, extra: true })).toEqual({ ...readiness, extra: true });
});
