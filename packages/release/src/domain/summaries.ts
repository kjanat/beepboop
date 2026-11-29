import { operations } from '@/domain/configuration/schema.ts';
import {
	activeStates,
	settledStates,
	statesNeedingAttention,
	statesShowingTheGitHubRunLabel,
	unfinishedStates,
} from '@/domain/execution-state-groups.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { matchesPackage, matchesPublication, selectorKey } from '@/domain/package-identity.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { compareVersions } from '@/domain/semver.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { semVer } from '@/domain/version.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { listOrder } from '@/release/domain/execution/order.ts';
import { githubRunLabel } from '@/release/domain/execution/run-labels.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

export function publishesAutomatically(run: Execution): boolean {
	return run.state === 'awaiting-approval'
		&& (run.configuration.streams[run.stream]?.release.publishWhen === 'version-commit-pushed'
			|| run.approvedBy !== undefined);
}

export const checksPolicy = 'Releases once the commit is verified and its checks pass';

export function runStateLabel(run: Execution): string {
	if (publishesAutomatically(run)) return 'waiting for checks';
	if (
		run.github && run.github.kind !== 'succeeded' && statesShowingTheGitHubRunLabel.includes(run.state)
	) {
		return githubRunLabel(run.github);
	}
	return runStateLabels[run.state];
}

const runStateLabels = {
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

function target(run: Execution): string {
	const plan = run.preparation?.plan;
	const groups = plan?._tag === 'ReleaseSet'
		? plan.groups.map(group => [group.id, group.version, group.packages])
		: null;
	const known = run.version !== undefined || run.releaseSet !== undefined || run.package !== undefined || groups;
	return JSON.stringify([
		run.version ?? null,
		run.releaseSet?.group ?? null,
		run.package ?? null,
		groups,
		known ? null : run.id,
	]);
}

const awaitedOutcomes: readonly string[] = ['waiting', 'pending', 'rate-limited'];

function publishing(
	runs: readonly Execution[],
	latest: Execution,
	publications: readonly { id: string; outcome: string }[],
): boolean {
	const stream = latest.configuration.streams[latest.stream];
	if (
		!stream || latest.state !== 'succeeded'
		|| !runs.some(run => run.operation === releaseOperation && run.state === 'succeeded')
		|| publications.some(publication => publication.outcome === 'failed' || publication.outcome === 'uncertain')
	) return false;
	const owners = [...operations(stream)].filter(([operation]) =>
		!runs.some(run => run.operation === operation && settledStates.includes(run.state))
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

export function needingUser(
	executions: readonly Execution[],
	completed: readonly CompletedRelease[] = [],
): ReadonlySet<string> {
	const keys = new Map(
		executions.map(run => [run, JSON.stringify([run.repositoryId, run.stream, run.operation, target(run)])]),
	);
	const newest = new Map<string, Execution>();
	for (const [run, key] of keys) {
		const current = newest.get(key);
		if (!current || byAge(current, run) < 0) newest.set(key, run);
	}
	const covers = (later: string | undefined, earlier: string | undefined, same: boolean) => {
		const next = safeDecode(semVer, later), previous = safeDecode(semVer, earlier);
		if (!next.success) return false;
		if (!previous.success) return true;
		const order = compareVersions(next.data, previous.data);
		return order > 0 || (same && order === 0);
	};
	const superseded = (run: Execution) =>
		completed.some(other =>
			other.repositoryId === run.repositoryId && other.stream === run.stream && other.completedAt > run.updatedAt
			&& other.group === run.releaseSet?.group
			&& covers(other.version, run.version, run.operation === prepareOperation)
		);
	const needing = new Set<string>();
	for (const [run, key] of keys) {
		const replaced = newest.get(key) !== run;
		if (
			run.state === 'awaiting-approval'
				? !publishesAutomatically(run)
				: run.state === 'blocked' || run.state === 'uncertain'
				? true
				: (run.state === 'failed' || run.state === 'cancelled') && !replaced && !superseded(run)
		) needing.add(run.id);
	}
	return needing;
}

export function releaseSummaries(
	executions: Execution[],
	repositories: RepositoryRecord[] = [],
	needing: ReadonlySet<string> = needingUser(executions),
) {
	const groups = new Map<string, [Execution, ...Execution[]]>();
	for (const execution of executions) {
		const identity = JSON.stringify([
			execution.repositoryId,
			execution.stream,
			execution.version ?? execution.id,
			execution.releaseSet?.group,
		]);
		const group = groups.get(identity);
		if (group) group.push(execution);
		else groups.set(identity, [execution]);
	}
	return [...groups.values()].map(group => {
		const runs = group.sort(byAge);
		const latest = runs[runs.length - 1] ?? runs[0];
		const required = latest.releaseSet?.required ?? latest.configuration.streams[latest.stream]?.mustPublish ?? [];
		const publications = required.map(id => {
			const reports = runs.flatMap(run => run.publications.filter(publication => matchesPublication(id, publication)));
			const succeeded = reports.find(report => report.outcome === 'succeeded');
			const registered = repositories.find(repository => repository.id === latest.repositoryId)?.inventory.packages
				.some(pkg =>
					matchesPackage(id, pkg) && pkg.publicationStatus === 'published' && latest.version !== undefined
					&& pkg.published === latest.version
				);
			const outcome: Publication['outcome'] | 'waiting' = succeeded?.outcome
				?? (registered ? 'succeeded' : reports.at(-1)?.outcome ?? 'waiting');
			return { id, outcome };
		});
		const verified = publications.filter(p => p.outcome === 'succeeded').length;
		const awaiting = publishing(runs, latest, publications);
		return {
			repository: latest.repository,
			stream: latest.stream,
			commit: latest.sourceSha,
			version: latest.version,
			runs,
			latest,
			publications,
			verified,
			updatedAt: Math.max(...runs.map(run => run.updatedAt)),
			publishing: awaiting,
			unfinished: awaiting || runs.some(run => unfinishedStates.includes(run.state)),
			attention: runs.some(run => needing.has(run.id)),
			needing: runs.filter(run => needing.has(run.id)).map(run => run.id),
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
	if (activeStates.includes(latest.state)) return { kind: 'in-progress' };
	if (latest.state === 'pending') return { kind: 'waiting-to-start' };
	if (release.publications.length && release.verified === release.publications.length) return { kind: 'verified' };
	if (release.publishing) return { kind: 'publishing' };
	if (latest.state === 'succeeded' && latest.operation === prepareOperation) return { kind: 'prepared' };
	return { kind: 'execution', state: latest.state };
}

export const releaseSetStates = ['succeeded', 'attention', 'awaiting-approval', 'in-progress'] as const;
export type ReleaseSetState = (typeof releaseSetStates)[number];

/** Group the operations of one frozen monorepo release, including independent versions. */
export function releaseSetSummaries(executions: Execution[]) {
	const sets = new Map<string, { first: Execution; operationCount?: number; runs: Execution[] }>();
	for (const execution of executions) {
		const id = execution.releaseSet?.workflowId;
		if (!id) continue;
		const set = sets.get(id);
		if (set) set.runs.push(execution);
		else sets.set(id, { first: execution, operationCount: execution.releaseSet?.operationCount, runs: [execution] });
	}
	return [...sets].map(([id, { first, operationCount, runs }]) => {
		const total = operationCount ?? runs.length;
		const complete = runs.filter(run => run.state === 'succeeded').length;
		const error = runs.find(run => run.releaseSet?.workflowError)?.releaseSet?.workflowError;
		const attention = Boolean(error)
			|| runs.some(run => statesNeedingAttention.includes(run.state));
		const state: ReleaseSetState = complete === total
			? 'succeeded'
			: attention
			? 'attention'
			: runs.some(run => run.state === 'awaiting-approval' && !publishesAutomatically(run))
			? 'awaiting-approval'
			: 'in-progress';
		return {
			id,
			repository: first.repository,
			sourceSha: first.sourceSha,
			total,
			complete,
			runs,
			error,
			recoveryId: first.id,
			state,
		};
	});
}
