import { Effect } from 'effect';
import type { Package } from '@/domain/inventory.ts';
import { publishablePackages } from '@/domain/package-identity.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { tagPrefix } from '@/domain/version-tags.ts';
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

export function manifestVersions(packages: readonly Package[]): string[] {
	const versions = new Set<string>();
	for (const pkg of packages) {
		if (pkg.version !== undefined && tagPrefix(pkg.versionSource) === undefined) versions.add(pkg.version);
	}
	return [...versions];
}

export function declaredManifestVersions(execution: Execution, packages: readonly Package[]): string[] {
	const stream = execution.configuration.streams[execution.stream];
	return manifestVersions(
		publishablePackages(publishablePackages(packages, stream?.packages), execution.workflow?.publications),
	);
}

// GitHub can only stop a whole run, even when it publishes several versions.
// Job-gated continuations share the observed trigger even before they report.
export const cancellationMembers = Effect.fnUntraced(function*(
	anchor: Execution,
	executions: readonly Execution[],
	resolveVersions: (execution: Execution) => Effect.Effect<string[], DomainError>,
) {
	const scope = releaseScope(anchor);
	const members = executions.filter(entry => releaseScope(entry) === scope);
	const versions = new Set<string>();
	const runs = new Set<number>();
	for (const member of members) {
		if (member.runId !== undefined) runs.add(member.runId);
		if (member.trigger.kind === 'observed') runs.add(member.trigger.runId);
		if (member.version) versions.add(member.version);
		const plan = member.preparation?.plan;
		if (plan?._tag === 'ReleaseSet') { for (const group of plan.groups) versions.add(group.version); }
	}
	if (!versions.size || anchor.releaseCancelledBy) return members;
	const candidates = executions.filter(entry =>
		entry.repositoryId === anchor.repositoryId && entry.stream === anchor.stream
		&& entry.trigger.kind === 'observed' && !entry.version && !entry.releaseSet && !entry.releaseCancelledBy
	);
	for (const entry of candidates) {
		if (entry.trigger.kind !== 'observed' || runs.has(entry.trigger.runId)) continue;
		if (entry.refNamespace === 'heads' && entry.publications.some(publication => versions.has(publication.version))) {
			runs.add(entry.trigger.runId);
			continue;
		}
		// Older registrations did not freeze their publication targets.
		const targets = entry.manifestVersions ?? (
			entry.refNamespace === 'heads' && !entry.publications.length && entry.workflow?.publications?.length
				? yield* resolveVersions(entry)
				: []
		);
		if (targets.some(version => versions.has(version))) runs.add(entry.trigger.runId);
	}
	for (const entry of candidates) {
		if (entry.trigger.kind === 'observed' && runs.has(entry.trigger.runId)) {
			members.push({ ...entry, releaseStopScope: scope });
		}
	}
	return members;
});

export const releaseCancelled = 'This release was cancelled. Retry it to resume.';
