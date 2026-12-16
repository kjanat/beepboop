import { expect, test } from 'bun:test';
import { approvalReadiness } from '@/contract/views.ts';
import { approvalReadinessSchema } from '@/domain/approval-readiness.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';

test('the coordinator answers approval readiness in exactly the domain shape, and the API tolerates newer fields', () => {
	const readiness = {
		pending: [{ message: 'Waiting for check Deploy Site / publish', runId: 77 }],
		failed: [{ message: 'signature unverified' }],
		blocked: [],
	};
	expect(decodeSync(approvalReadinessSchema, readiness)).toEqual(readiness);
	expect(() => decodeSync(approvalReadinessSchema, { ...readiness, extra: true })).toThrow();
	expect(decodeSync(approvalReadiness, { ...readiness, extra: true })).toEqual({ ...readiness, extra: true });
});
