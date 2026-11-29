import { Schema } from 'effect';
import type { ExecutionState } from '@/domain/execution-states.ts';
import { storedActor } from '@/domain/stored-actor.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';

export const settledStates: readonly ExecutionState[] = ['succeeded', 'failed', 'cancelled'];
export const retiredStates: readonly ExecutionState[] = ['failed', 'cancelled'];
export const runningStates: readonly ExecutionState[] = ['dispatching', 'running', 'uncertain'];
export const activeStates: readonly ExecutionState[] = ['running', 'ready', 'dispatching', 'verifying'];
export const unfinishedStates: readonly ExecutionState[] = [
	'pending',
	'ready',
	'dispatching',
	'running',
	'verifying',
	'awaiting-approval',
];
export const statesWaitingForDispatch: readonly ExecutionState[] = ['pending', 'ready'];
export const statesNeedingAttention: readonly ExecutionState[] = ['blocked', 'failed', 'cancelled', 'uncertain'];
export const statesShowingTheGitHubRunLabel: readonly ExecutionState[] = ['running', 'blocked', 'uncertain', 'failed'];
export const statesClearingAnUnchangedReason: readonly ExecutionState[] = ['running', 'succeeded'];

export const approvalRequest = mutableStruct({ actor: storedActor, sourceSha: Schema.String });
