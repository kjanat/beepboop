import type { ManagerName } from '@/domain/catalog.ts';
import { managerSpec } from '@/domain/catalog.ts';
import { operations } from '@/domain/configuration/schema.ts';
import {
	activeStates,
	settledStates,
	statesNeedingAttention,
	statesShowingTheGitHubRunLabel,
	unfinishedStates,
} from '@/domain/execution-state-groups.ts';
import type { Inventory, RepositoryRecord } from '@/domain/inventory.ts';
import { matchesPackage, matchesPublication, packageId, selectorKey } from '@/domain/package-identity.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { compareVersions } from '@/domain/semver.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { semVer } from '@/domain/version.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { releaseScope } from '@/release/domain/cancellation.ts';
import { listOrder } from '@/release/domain/execution/order.ts';
import { githubRunLabel } from '@/release/domain/execution/run-labels.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

export function publishesAutomatically(execution: Execution): boolean {
	return execution.state === 'awaiting-approval'
		&& (execution.configuration.streams[execution.stream]?.release.publishWhen === 'version-commit-pushed'
			|| execution.approvalRequest?.sourceSha === execution.sourceSha
			|| execution.approvedBy !== undefined);
}

export const checksPolicy = 'Releases once the commit is verified and its checks pass';

export function executionStateLabel(execution: Execution): string {
	if (publishesAutomatically(execution)) return 'waiting for checks';
	if (
		execution.github && execution.github.kind !== 'succeeded'
		&& statesShowingTheGitHubRunLabel.includes(execution.state)
	) {
		return githubRunLabel(execution.github);
	}
	return executionStateLabels[execution.state];
}

const executionStateLabels = {
	pending: 'waiting to start',
	'awaiting-approval': 'waiting for you to publish',
	blocked: 'blocked',
	ready: 'ready',
	dispatching: 'starting',
	running: 'running',
	verifying: 'checking the registries',
	succeeded: 'succeeded',
	failed: 'failed',
	cancelled: 'cancelled',
	uncertain: 'outcome unknown',
} as const satisfies Record<Execution['state'], string>;

function target(execution: Execution): string {
	const plan = execution.preparation?.plan;
	const groups = plan?._tag === 'ReleaseSet'
		? plan.groups.map(group => [group.id, group.version, group.packages])
		: null;
	const known = execution.version !== undefined || execution.releaseSet !== undefined || execution.package !== undefined
		|| groups;
	return JSON.stringify([
		execution.version ?? null,
		execution.releaseSet?.group ?? null,
		// Only a stopped set retains an independent hold after a later attempt.
		execution.releaseCancelledBy ? execution.releaseSet?.preparationId ?? (groups ? execution.id : null) : null,
		execution.package ?? null,
		groups,
		known ? null : execution.id,
	]);
}

const awaitedOutcomes: readonly string[] = ['waiting', 'pending', 'rate-limited'];

function publishing(
	executions: readonly Execution[],
	latest: Execution,
	publications: readonly { id: string; outcome: string }[],
): boolean {
	const stream = latest.configuration.streams[latest.stream];
	if (
		!stream || latest.state !== 'succeeded'
		|| !executions.some(execution => execution.operation === releaseOperation && execution.state === 'succeeded')
		|| publications.some(publication => publication.outcome === 'failed' || publication.outcome === 'uncertain')
	) return false;
	const owners = [...operations(stream)].filter(([operation]) =>
		!executions.some(execution => execution.operation === operation && settledStates.includes(execution.state))
	);
	return publications.some(publication =>
		awaitedOutcomes.includes(publication.outcome)
		&& owners.some(([, binding]) =>
			binding.publications?.some(reference => selectorKey(reference) === selectorKey(publication.id))
		)
	);
}

export function byAge(a: Execution, b: Execution): number {
	return a.createdAt - b.createdAt || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export interface CompletedRelease {
	repositoryId: number;
	stream: StreamName;
	group?: string;
	version: string;
	completedAt: number;
}

function registry(manager: ManagerName): boolean {
	const destination = managerSpec(manager).destinations?.primary;
	return destination !== undefined && destination !== 'github-release';
}

function publishedInInventory(inventory: Inventory, version: string, ids: readonly string[]): boolean {
	return inventory.packages.some(pkg =>
		registry(pkg.manager)
		&& ((pkg.publicationStatus === 'published' && pkg.published === version)
			|| pkg.destinations?.some(entry =>
				entry.state === 'published' && entry.version === version && entry.destination !== 'github-release'
			))
		&& ids.some(id => matchesPackage(id, pkg))
	);
}

// A package can be published by another job in this release, or reach its
// registry before that job reports. A tag or GitHub release alone is not proof.
function registryPublications(
	executions: readonly Execution[],
	repositories: readonly RepositoryRecord[],
	needing?: ReadonlySet<string>,
) {
	const scopes = new Set<string>();
	const stopped = new Set(
		executions.filter(run => (run.releaseCancelledBy || run.cancelledBy) && (!needing || needing.has(run.id))).map(
			releaseScope,
		),
	);
	if (!stopped.size) return scopes;
	for (const execution of executions) {
		const scope = releaseScope(execution);
		if (!stopped.has(scope) || scopes.has(scope)) continue;
		const reported = execution.publications.some(publication =>
			publication.outcome === 'succeeded' && !publication.id.startsWith('refs:') && registry(publication.manager)
		);
		if (reported) {
			scopes.add(scope);
			continue;
		}
		const inventory = repositories.find(record => record.id === execution.repositoryId)?.inventory;
		if (!inventory) continue;
		const plan = execution.preparation?.plan;
		if (plan?._tag === 'ReleaseSet') {
			if (plan.groups.some(group => publishedInInventory(inventory, group.version, group.packages))) scopes.add(scope);
			continue;
		}
		// A branch run can declare a version while publishing other manifest versions.
		const targets = [...execution.manifestTargets ?? [], ...execution.publications]
			.filter(target => !target.id.startsWith('refs:'));
		if (targets.some(target => publishedInInventory(inventory, target.version, [target.id]))) {
			scopes.add(scope);
			continue;
		}
		if (!execution.version) continue;
		const bound = new Set(targets.map(target => selectorKey(target.id, inventory.packages)));
		const stream = execution.configuration.streams[execution.stream];
		const ids = [
			...execution.releaseSet?.mustPublish ?? stream?.mustPublish ?? [],
			...execution.workflow?.publications ?? [],
			...execution.discoveredPublicationIds ?? [],
			...(plan?._tag === 'Release' ? plan.packages.map(packageId) : []),
			...(execution.releaseSet ? [] : stream?.packages ?? []),
			...(execution.package ? [execution.package.id] : []),
		].filter(id => !bound.size || !bound.has(selectorKey(id, inventory.packages)));
		if (publishedInInventory(inventory, execution.version, ids)) scopes.add(scope);
	}
	return scopes;
}

export function needingUser(
	executions: readonly Execution[],
	completed: readonly CompletedRelease[] = [],
	repositories: readonly RepositoryRecord[] = [],
): ReadonlySet<string> {
	const keys = new Map(
		executions.map(
			execution => [
				execution,
				JSON.stringify([execution.repositoryId, execution.stream, execution.operation, target(execution)]),
			],
		),
	);
	const newest = new Map<string, Execution>();
	for (const [execution, key] of keys) {
		const current = newest.get(key);
		if (!current || byAge(current, execution) < 0) newest.set(key, execution);
	}
	const covers = (later: string | undefined, earlier: string | undefined, same: boolean) => {
		const next = safeDecode(semVer, later), previous = safeDecode(semVer, earlier);
		if (!next.success) return false;
		if (!previous.success) return true;
		const order = compareVersions(next.data, previous.data);
		return order > 0 || (same && order === 0);
	};
	const superseded = (execution: Execution) =>
		completed.some(other =>
			other.repositoryId === execution.repositoryId && other.stream === execution.stream
			&& other.completedAt > execution.updatedAt
			&& other.group === execution.releaseSet?.group
			&& covers(other.version, execution.version, execution.operation === prepareOperation)
		);
	const needing = new Set<string>();
	const stopped = new Map<string, Execution>();
	const published = registryPublications(executions, repositories);
	for (const [execution, key] of keys) {
		const replaced = newest.get(key) !== execution;
		if (execution.releaseCancelledBy || execution.cancelledBy) {
			const scope = releaseScope(execution);
			if (!execution.stopProgress && (!published.has(scope) || replaced || superseded(execution))) continue;
			// A release-wide cancellation also marks completed members. Surface
			// one warning and prefer a cancelled run that can be retried.
			const prior = stopped.get(scope);
			if (!prior || (execution.state === 'cancelled' && prior.state !== 'cancelled')) stopped.set(scope, execution);
			continue;
		}
		if (
			execution.state === 'awaiting-approval'
				? !publishesAutomatically(execution)
				: execution.state === 'blocked' || execution.state === 'uncertain'
				? true
				: (execution.state === 'failed' || execution.state === 'cancelled') && !replaced && !superseded(execution)
		) needing.add(execution.id);
	}
	for (const execution of stopped.values()) needing.add(execution.id);
	return needing;
}

export function releaseSummaries(
	executions: Execution[],
	repositories: RepositoryRecord[] = [],
	needing: ReadonlySet<string> = needingUser(executions, [], repositories),
) {
	const groups = new Map<string, [Execution, ...Execution[]]>();
	// The selected retry may be a versionless observation in a different display group.
	const warningScopes = registryPublications(executions, repositories, needing);
	for (const execution of executions) {
		const identity = JSON.stringify([
			execution.repositoryId,
			execution.stream,
			execution.version ?? execution.id,
			execution.releaseSet?.preparationId,
			execution.releaseSet?.group,
		]);
		const group = groups.get(identity);
		if (group) group.push(execution);
		else groups.set(identity, [execution]);
	}
	return [...groups.values()].map(group => {
		const executions = group.sort(byAge);
		const latest = executions[executions.length - 1] ?? executions[0];
		const required = latest.releaseSet?.mustPublish ?? latest.configuration.streams[latest.stream]?.mustPublish ?? [];
		const active = executions.some(execution => unfinishedStates.includes(execution.state));
		const stopped = latest.releaseCancelledBy || (latest.cancelledBy && !active);
		const publications = required.map(id => {
			const reports = executions.flatMap(execution =>
				execution.publications.filter(publication => matchesPublication(id, publication))
			);
			const succeeded = reports.find(report => report.outcome === 'succeeded');
			const registered = repositories.find(repository => repository.id === latest.repositoryId)?.inventory.packages
				.some(pkg =>
					matchesPackage(id, pkg) && pkg.publicationStatus === 'published' && latest.version !== undefined
					&& pkg.published === latest.version
				);
			const outcome: Publication['outcome'] | 'waiting' = succeeded?.outcome
				?? (registered ? 'succeeded' : reports.at(-1)?.outcome ?? (stopped ? 'skipped' : 'waiting'));
			return { id, outcome };
		});
		const verified = publications.filter(p => p.outcome === 'succeeded').length;
		const awaiting = !latest.releaseCancelledBy && publishing(executions, latest, publications);
		const unfinished = awaiting || active;
		const outstanding = executions.filter(execution => needing.has(execution.id));
		const cancelledAfterPublication = executions.some(run =>
			(run.releaseCancelledBy || run.cancelledBy) && warningScopes.has(releaseScope(run))
		);
		const attention = outstanding.length > 0 || cancelledAfterPublication || executions.some(run => run.stopProgress);
		const cancellable = !latest.releaseCancelledBy
			&& (latest.version !== undefined || latest.preparation?.plan._tag === 'ReleaseSet')
			&& (unfinished || attention || latest.state !== 'succeeded'
				|| (latest.operation === prepareOperation && (!publications.length || verified < publications.length)));
		return {
			repository: latest.repository,
			stream: latest.stream,
			commit: latest.sourceSha,
			version: latest.version,
			executions,
			latest,
			publications,
			verified,
			updatedAt: Math.max(...executions.map(execution => execution.updatedAt)),
			publishing: awaiting,
			unfinished,
			attention,
			cancellable,
			cancelledAfterPublication,
			needing: outstanding.map(execution => execution.id),
		};
	}).sort((a, b) =>
		listOrder(
			{ unfinished: a.unfinished, createdAt: a.latest.createdAt, id: a.latest.id },
			{ unfinished: b.unfinished, createdAt: b.latest.createdAt, id: b.latest.id },
		)
	);
}

export type ReleaseSummary = ReturnType<typeof releaseSummaries>[number];

export type ReleaseProgress =
	| { kind: 'publishing-automatically' }
	| { kind: 'awaiting-approval' }
	| { kind: 'attention' }
	| { kind: 'cancelled' }
	| { kind: 'in-progress' }
	| { kind: 'waiting-to-start' }
	| { kind: 'verified' }
	| { kind: 'publishing' }
	| { kind: 'prepared' }
	| { kind: 'execution'; state: Execution['state'] };

export function releaseProgress(release: ReleaseSummary): ReleaseProgress {
	const { latest } = release;
	if (publishesAutomatically(latest)) return { kind: 'publishing-automatically' };
	if (latest.state === 'awaiting-approval') return { kind: 'awaiting-approval' };
	if (release.attention) return { kind: 'attention' };
	if (latest.releaseCancelledBy || latest.cancelledBy) {
		return release.unfinished ? { kind: 'in-progress' } : { kind: 'cancelled' };
	}
	if (activeStates.includes(latest.state)) return { kind: 'in-progress' };
	if (latest.state === 'pending') return { kind: 'waiting-to-start' };
	if (release.publications.length && release.verified === release.publications.length) return { kind: 'verified' };
	if (release.publishing) return { kind: 'publishing' };
	if (latest.state === 'succeeded' && latest.operation === prepareOperation) return { kind: 'prepared' };
	return { kind: 'execution', state: latest.state };
}

export const releaseSetStates = ['succeeded', 'attention', 'cancelled', 'awaiting-approval', 'in-progress'] as const;
export type ReleaseSetState = (typeof releaseSetStates)[number];

/** Group the operations of one frozen monorepo release, including independent versions. */
export function releaseSetSummaries(executions: Execution[], repositories: readonly RepositoryRecord[] = []) {
	const sets = new Map<string, { first: Execution; operationCount?: number; executions: Execution[] }>();
	for (const execution of executions) {
		const id = execution.releaseSet?.workflowId;
		if (!id) continue;
		const set = sets.get(id);
		if (set) set.executions.push(execution);
		else {
			sets.set(id, { first: execution, operationCount: execution.releaseSet?.operationCount, executions: [execution] });
		}
	}
	if (!sets.size) return [];
	const published = registryPublications(executions, repositories);
	return [...sets].map(([id, { first, operationCount, executions }]) => {
		const total = operationCount ?? executions.length;
		const complete = executions.filter(execution => execution.state === 'succeeded').length;
		const error = executions.find(execution => execution.releaseSet?.workflowError)?.releaseSet?.workflowError;
		const cancelled = executions.some(execution => execution.releaseCancelledBy || execution.cancelledBy);
		const active = executions.some(execution => unfinishedStates.includes(execution.state));
		const cancelledAfterPublication = cancelled && published.has(releaseScope(first));
		const attention = Boolean(error && !first.releaseCancelledBy)
			|| executions.some(execution => !execution.cancelledBy && statesNeedingAttention.includes(execution.state))
			|| cancelledAfterPublication;
		const state: ReleaseSetState = executions.some(run => run.stopProgress)
			? 'attention'
			: complete === total
			? 'succeeded'
			: attention
			? 'attention'
			: cancelled && !active
			? 'cancelled'
			: executions.some(execution => execution.state === 'awaiting-approval' && !publishesAutomatically(execution))
			? 'awaiting-approval'
			: 'in-progress';
		return {
			id,
			repository: first.repository,
			sourceSha: first.sourceSha,
			total,
			complete,
			executions,
			error,
			recoveryId: first.id,
			cancellable: complete !== total && !first.releaseCancelledBy,
			cancelledAfterPublication,
			state,
		};
	});
}

/** Re-evaluate the whole scope from the coordinator's current records on submission. */
export function canCancelRelease(members: Execution[]): boolean {
	const sets = releaseSetSummaries(members);
	return sets.length
		? sets.some(set => set.cancellable)
		: releaseSummaries(members).some(release => release.cancellable);
}
