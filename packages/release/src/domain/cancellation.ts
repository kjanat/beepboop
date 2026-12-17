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

// A branch observation can carry its version only in publication reports.
// Job-gated continuations share the observed trigger even before they report.
export function cancellationMembers(anchor: Execution, executions: readonly Execution[]): Execution[] {
	const scope = releaseScope(anchor);
	const members = executions.filter(entry => releaseScope(entry) === scope);
	const versions = new Set<string>();
	for (const member of members) {
		if (member.version) versions.add(member.version);
		const plan = member.preparation?.plan;
		if (plan?._tag === 'ReleaseSet') { for (const group of plan.groups) versions.add(group.version); }
	}
	if (!versions.size || anchor.releaseCancelledBy) return members;
	const candidates = executions.filter(entry =>
		entry.repositoryId === anchor.repositoryId && entry.stream === anchor.stream
		&& entry.trigger.kind === 'observed' && !entry.version && !entry.releaseSet && !entry.releaseCancelledBy
	);
	const runs = new Set<number>();
	for (const entry of candidates) {
		if (entry.trigger.kind !== 'observed' || entry.refNamespace !== 'heads') continue;
		if (
			entry.publications.some(publication => versions.has(publication.version))
			|| (!entry.publications.length && entry.workflow?.publications?.length
				&& members.some(member => member.sourceSha === entry.sourceSha))
		) {
			runs.add(entry.trigger.runId);
		}
	}
	for (const entry of candidates) {
		if (entry.trigger.kind === 'observed' && runs.has(entry.trigger.runId)) {
			members.push({ ...entry, releaseStopScope: scope });
		}
	}
	return members;
}

export const releaseCancelled = 'This release was cancelled. Retry it to resume.';
