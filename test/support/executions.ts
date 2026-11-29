import type { ExecutionCommonFields, ExecutionState } from '@/release/domain/execution/types.ts';

export type ExecutionChanges = Partial<ExecutionCommonFields> & { state?: ExecutionState };
