import type { ReservedOperation } from '@/domain/release-operation.ts';

export const generatedJobNames = {
	prepare: 'prepare',
	release: 'release',
} as const satisfies Record<ReservedOperation, string>;
export const deprecatedGeneratedReleaseJob = 'publish';
