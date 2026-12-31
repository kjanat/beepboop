import type { Execution } from '@/release/domain/execution/types.ts';

// Preparation and publication can target different commits. Independent versions
// in a frozen release set share the preparation that created them.
export function releaseSetPreparationId(execution: Execution) {
	return execution.releaseSet?.preparationId
		?? (execution.preparation?.plan._tag === 'ReleaseSet' ? execution.id : undefined);
}

export function versionScope(repositoryId: number, stream: Execution['stream'], version: string): string {
	return JSON.stringify([repositoryId, stream, 'version', version]);
}

export function releaseScope(execution: Execution): string {
	if (execution.releaseStopScope) return execution.releaseStopScope;
	const preparation = releaseSetPreparationId(execution);
	if (preparation) return JSON.stringify([execution.repositoryId, 'set', preparation]);
	if (execution.version) return versionScope(execution.repositoryId, execution.stream, execution.version);
	return JSON.stringify([execution.repositoryId, 'run', execution.id]);
}

/** The execution as it was before its release was stopped. */
export function withoutStop(execution: Execution): Execution {
	const {
		releaseCancelledBy: _stopped,
		releaseStopScope: _scope,
		stopProgress: _progress,
		...resumed
	} = execution;
	if (!resumed.releaseSet) return resumed;
	const { workflowError: _error, ...releaseSet } = resumed.releaseSet;
	return { ...resumed, releaseSet };
}

export const releaseCancelled = 'This release was cancelled. Retry it to resume.';
