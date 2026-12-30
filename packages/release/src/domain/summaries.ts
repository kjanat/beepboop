import { Array as Arr } from 'effect';
import type { ManagerName } from '@/domain/catalog.ts';
import { destinationLabels, managerSpec } from '@/domain/catalog.ts';
import { operations } from '@/domain/configuration/schema.ts';
import {
	activeStates,
	inFlightStates,
	retiredStates,
	settledStates,
	statesNeedingAttention,
	statesShowingTheGitHubRunLabel,
	unfinishedStates,
} from '@/domain/execution-state-groups.ts';
import type { Inventory, RepositoryRecord } from '@/domain/inventory.ts';
import { matchesPackage, matchesPublication, packageId, selectorKey } from '@/domain/package-identity.ts';
import { stoppedByGates } from '@/domain/release-gates.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { compareVersions } from '@/domain/semver.ts';
import { semVer } from '@/domain/version.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { releaseScope, releaseSetPreparationId } from '@/release/domain/cancellation.ts';
import {
	endedAt,
	isBranchRun,
	isRoutinePush,
	missingOnRegistry,
	needsRefReceipt,
	requiredExecutionPublicationIds,
} from '@/release/domain/execution/execution.ts';
import { listOrder, orderAttempts } from '@/release/domain/execution/order.ts';
import { githubRunLabel } from '@/release/domain/execution/run-labels.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { requiredPublications } from '@/release/domain/execution-facts.ts';
import { executionTags } from '@/release/domain/github-release.ts';
import { resolvePublicationTarget } from '@/release/domain/reference-probe.ts';

export const checksPolicy = 'Releases once the commit is verified and its checks pass';

export function publishesAutomatically(run: Execution) {
	if (run.state !== 'awaiting-approval') return false;
	const policy = run.configuration.streams[run.stream]?.release.publishWhen;
	return run.approvedBy !== undefined || run.approvalRequest?.sourceSha === run.sourceSha
		|| policy === 'version-commit-pushed';
}

const labels: Partial<Record<Execution['state'], string>> = {
	pending: 'waiting to start',
	dispatching: 'starting',
	verifying: 'checking the registries',
	uncertain: 'outcome unknown',
};

export function executionStateLabel(run: Execution, historical = false): string {
	const { github, state } = run;
	if (state === 'awaiting-approval') {
		if (historical) return 'superseded';
		if (!publishesAutomatically(run)) return 'waiting for you to publish';
		return stoppedByGates(run) ? 'cannot publish yet' : 'waiting for checks';
	}
	if (github && github.kind !== 'succeeded' && statesShowingTheGitHubRunLabel.includes(state)) {
		return githubRunLabel(github);
	}
	return labels[state] ?? state;
}

function releaseKey(run: Execution) {
	const { repositoryId, stream, version, id, releaseSet } = run;
	return JSON.stringify([repositoryId, stream, version ?? id, releaseSet?.preparationId, releaseSet?.group]);
}

function observedTargets(run: Execution) {
	if (run.trigger.kind !== 'observed' || run.refNamespace === 'tags') return;
	const targets = new Set(
		[...run.manifestTargets ?? [], ...run.publications].map(({ id, version }) =>
			JSON.stringify([selectorKey(id), version])
		),
	);
	if (targets.size) return [...targets].sort();
}

export function attemptTarget(run: Execution) {
	if (!isReleaseExecution(run)) {
		return JSON.stringify([run.repositoryId, run.stream, run.operation, run.workflow?.file]);
	}
	const plan = run.preparation?.plan;
	const groups = plan?._tag === 'ReleaseSet' && !run.releaseCancelledBy
		? plan.groups.map(({ id, version, packages }) => [id, version, packages])
		: undefined;
	const scope = run.version || run.releaseSet
		? releaseKey(run)
		: [run.repositoryId, run.stream, groups ?? run.package ?? observedTargets(run) ?? run.id];
	return JSON.stringify([scope, run.operation, run.package?.id, run.releaseStopScope]);
}

/** npm runs its own checks on a new version before it shows it. That usually takes a few minutes. */
const registryLimit = 30 * 60_000;
/** The time that another workflow gets to build and publish a finished release. */
const publisherLimit = 2 * 60 * 60_000;

function inventoryHas(inventory: Inventory | undefined, id: string, version: string | undefined) {
	return version !== undefined
		&& Boolean(
			inventory?.packages.some(pkg =>
				matchesPackage(id, pkg) && pkg.publicationStatus === 'published' && pkg.published === version
			),
		);
}

/** Runs of a release whose packages are missing for longer than their limit, each with the reason to show. */
export function overduePublications(
	executions: readonly Execution[],
	repositories: readonly RepositoryRecord[],
	now: number,
): Map<string, string> {
	const reasons = new Map<string, string>();
	for (const runs of Object.values(Arr.groupBy(executions.filter(run => run.version), releaseKey))) {
		for (const run of runs) {
			const finished = run.state === 'verifying';
			const limit = finished ? registryLimit : publisherLimit;
			if (run.awaitingSince === undefined || run.cancelledBy || now - run.awaitingSince < limit) continue;
			const others = runs.filter(other => other !== run);
			// A workflow that is still busy with this release can publish what is missing.
			if (!finished && others.some(other => other.state === 'running')) continue;
			const inventory = repositories.find(record => record.id === run.repositoryId)?.inventory;
			const required = [...requiredPublications(run), ...requiredExecutionPublicationIds(run)];
			const missing = missingOnRegistry(run).filter(publication =>
				(publication.required || required.some(id => matchesPublication(id, publication)))
				&& !inventoryHas(inventory, publication.id, publication.version)
				&& !others.some(other =>
					other.publications.some(report =>
						matchesPublication(publication.id, report) && report.version === publication.version
						&& (!finished || report.outcome === 'succeeded')
					)
				)
			);
			if (missing.length) reasons.set(run.id, missing.map(missingReason).join(' '));
		}
	}
	return reasons;
}

function missingReason({ manager, name, version, outcome }: Publication) {
	const primary = managerSpec(manager).destinations?.primary;
	const registry = primary ? destinationLabels[primary] : manager;
	if (outcome === 'uncertain') return `Beepboop could not check whether ${name} ${version} is on ${registry}.`;
	if (outcome === 'failed') {
		return `${name} ${version} is on ${registry}, but it was withdrawn or is not the package that was built.`;
	}
	return `${name} ${version} is not on ${registry}.`;
}

const awaitedOutcomes: readonly string[] = ['waiting', 'pending', 'rate-limited'];

/** Workflows that still have to report a publication of this release. */
function awaitedPublishers(runs: Execution[], latest: Execution, publications: { id: string; outcome: string }[]) {
	const stream = latest.configuration.streams[latest.stream];
	if (!stream || statesNeedingAttention.includes(latest.state) || latest.releaseCancelledBy) return [];
	if (!runs.some(run => run.operation === releaseOperation && run.state === 'succeeded')) return [];
	if (publications.some(p => p.outcome === 'failed' || p.outcome === 'uncertain')) return [];
	const waiting = new Set(publications.filter(p => awaitedOutcomes.includes(p.outcome)).map(p => selectorKey(p.id)));
	const settled = new Set(runs.filter(run => settledStates.includes(run.state)).map(run => run.operation));
	return [...operations(stream)].flatMap(([operation, binding]) => {
		if (settled.has(operation) || !binding.publications?.some(id => waiting.has(selectorKey(id)))) return [];
		// Beepboop records an observed run when GitHub finishes it.
		const onGitHub = binding.mode === 'observe' && !runs.some(run => run.operation === operation)
			&& (binding.needs ?? []).every(need => runs.some(run => run.operation === need && run.state === 'succeeded'));
		return [{ operation, onGitHub }];
	});
}

export type CompletedRelease = Pick<Execution, 'repositoryId' | 'stream'> & {
	version: string;
	completedAt: number;
	group?: string;
};

// A tag or GitHub release alone is not a registry publication.
function published(run: Execution, inventory?: Inventory) {
	const registry = (manager: ManagerName) => {
		const primary = managerSpec(manager).destinations?.primary;
		return primary && primary !== 'github-release';
	};
	const reports = [...run.publications, ...run.awaited ?? []];
	if (reports.some(p => p.outcome === 'succeeded' && !p.id.startsWith('refs:') && registry(p.manager))) {
		return true;
	}
	if (!inventory) return false;
	const onRegistry = (version: string, ids: readonly string[]) => inventory.packages.some(pkg => {
		if (!registry(pkg.manager) || !ids.some(id => matchesPackage(id, pkg))) return false;
		if (pkg.publicationStatus === 'published' && pkg.published === version) return true;
		return pkg.destinations?.some(entry =>
			entry.destination !== 'github-release' && entry.state === 'published' && entry.version === version
		);
	});
	const plan = run.preparation?.plan;
	if (plan?._tag === 'ReleaseSet') {
		return plan.groups.some(group => onRegistry(group.version, group.packages));
	}
	const targets = [...run.manifestTargets ?? [], ...run.publications].filter(p => !p.id.startsWith('refs:'));
	if (targets.some(p => onRegistry(p.version, [p.id]))) return true;
	if (!run.version) return false;
	// Only unbound packages inherit the version declared by the branch run.
	const bound = new Set(targets.map(p => selectorKey(p.id, inventory.packages)));
	const ids = [
		...requiredPublications(run),
		...run.workflow?.publications ?? [],
		...run.discoveredPublicationIds ?? [],
		...(plan?._tag === 'Release' ? plan.packages.map(packageId) : []),
		...(run.releaseSet ? [] : run.configuration.streams[run.stream]?.packages ?? []),
		...(run.package ? [run.package.id] : []),
	].filter(id => !bound.has(selectorKey(id, inventory.packages)));
	return onRegistry(run.version, ids);
}

export function isReleaseExecution(run: Execution): boolean {
	const { operation, trigger, workflow } = run;
	return operation === prepareOperation || operation === releaseOperation || trigger.kind === 'release'
		|| Boolean(
			run.releaseSet || run.release || run.package || run.publications.length || run.manifestTargets?.length
				|| workflow?.refs
				|| workflow?.publications?.length,
		)
		|| (run.refNamespace === 'tags' && run.version !== undefined && workflow?.publications === undefined);
}

function completedLater(run: Execution, completed: readonly CompletedRelease[]) {
	if (!completed.length || releaseSetPreparationId(run) || run.releaseStopScope) return false;
	if (!run.version && run.trigger.kind === 'observed') return false;
	const previous = safeDecode(semVer, run.version);
	return completed.some(({ repositoryId, stream, group, completedAt, version }) => {
		if (
			repositoryId !== run.repositoryId || stream !== run.stream || group !== undefined || completedAt <= endedAt(run)
		) return false;
		const next = safeDecode(semVer, version);
		if (!next.success) return false;
		if (!previous.success) return true;
		const order = compareVersions(next.data, previous.data);
		return order > 0 || (order === 0 && run.operation === prepareOperation);
	});
}

// Success on the same operation can settle an unknown outcome only for the
// publications it actually verified. A branch run can publish several versions.
export function publicationsCoveredBy(run: Execution, verified: readonly Publication[]): boolean {
	const covers = (id: string, version: string | undefined) =>
		verified.some(entry => matchesPublication(id, entry) && (version === undefined || entry.version === version));
	if (needsRefReceipt(run) && !covers(`refs:${run.operation}`, run.version)) return false;
	if (!run.version && run.trigger.kind === 'observed') {
		for (const { id, version } of run.manifestTargets ?? []) {
			if (!run.publications.some(p => matchesPublication(id, p) && p.version === version) && !covers(id, version)) {
				return false;
			}
		}
	}
	const required = requiredExecutionPublicationIds(run);
	for (const entry of run.publications) {
		if (entry.outcome === 'succeeded') continue;
		const unresolved = entry.required || required.some(id => matchesPublication(id, entry))
			|| entry.outcome === 'uncertain' || awaitedOutcomes.includes(entry.outcome);
		if (unresolved && !covers(entry.id, entry.version)) return false;
	}
	return required.every(id => {
		if (run.publications.some(entry => matchesPublication(id, entry))) return true;
		const bound = run.manifestTargets?.find(target => selectorKey(target.id) === selectorKey(id));
		const target = resolvePublicationTarget(id, [], bound?.version ?? run.version);
		const version = target?.manager === 'github-release'
			? executionTags(run.version, run.workflow?.refs, run.release?.tag).releaseTag
			: target?.version ?? run.version;
		return covers(id, version);
	});
}

function stopped(run: Execution) {
	return run.releaseCancelledBy || run.cancelledBy;
}

// Older coordinators could create another approval while publication was still
// running. Only a verified release that overlapped the push can retire it.
export function publishedDuringApproval(candidate: Execution, runs: readonly Execution[]) {
	if (
		candidate.operation !== releaseOperation || candidate.trigger.kind !== 'release' || candidate.releaseSet
		|| (candidate.state !== 'awaiting-approval' && candidate.state !== 'cancelled')
		|| candidate.attempts || candidate.initiatedBy || candidate.approvedBy || stopped(candidate)
		|| candidate.publications.length
	) return;
	const target = attemptTarget(candidate);
	return runs.find(run =>
		run.state === 'succeeded' && run.trigger.kind === 'release' && attemptTarget(run) === target
		&& run.createdAt <= candidate.createdAt && run.updatedAt >= candidate.createdAt
		&& run.publications.some(p => p.outcome === 'succeeded')
		&& publicationsCoveredBy(candidate, run.publications.filter(p => p.outcome === 'succeeded'))
	);
}

function needsApproval(run: Execution) {
	return run.state === 'awaiting-approval' && (!publishesAutomatically(run) || stoppedByGates(run));
}

export function releaseAttention(
	executions: readonly Execution[],
	completed: readonly CompletedRelease[] = [],
	repositories: readonly RepositoryRecord[] = [],
	visible?: ReadonlySet<string>,
	overdue: ReadonlyMap<string, string> = new Map(),
) {
	const current = new Set(executions);
	// A retry replaces a failed attempt immediately. An unresolved outcome
	// needs evidence from a successful replacement for that target.
	const releases = executions.filter(isReleaseExecution);
	for (const attempts of Object.values(Arr.groupBy(releases, attemptTarget))) {
		orderAttempts(attempts);
		const latest = Arr.lastNonEmpty(attempts);
		let verified: Publication[] | undefined;
		for (const run of attempts.reverse()) {
			if (run.stopProgress || inFlightStates.includes(run.state)) continue;
			if (publishedDuringApproval(run, attempts)) {
				current.delete(run);
				continue;
			}
			if (retiredStates.includes(run.state)) {
				if (run !== latest || completedLater(run, completed)) current.delete(run);
				continue;
			}
			if (verified && publicationsCoveredBy(run, verified)) current.delete(run);
			if (run.state === 'succeeded') {
				verified ??= [];
				verified.push(...run.publications.filter(p => p.outcome === 'succeeded'));
			}
		}
	}

	// A failed branch run names no version that a retry could replace. The next run of its workflow does.
	const branchRuns = releases.filter(isBranchRun);
	const sameWorkflow = (run: Execution) => JSON.stringify([run.repositoryId, run.stream, run.operation]);
	for (const runs of Object.values(Arr.groupBy(branchRuns, sameWorkflow))) {
		orderAttempts(runs);
		const newest = runs.findLastIndex(run =>
			!isRoutinePush(run) && run.state !== 'cancelled' && !inFlightStates.includes(run.state)
		);
		for (const run of runs.slice(0, Math.max(newest, 0))) {
			if (statesNeedingAttention.includes(run.state) && !stopped(run) && !observedTargets(run)) current.delete(run);
		}
	}

	const needing = new Set<string>();
	const warningScopes = new Set<string>();
	for (const run of current) {
		if (stopped(run) || isRoutinePush(run)) continue;
		if (
			statesNeedingAttention.includes(run.state) || needsApproval(run)
			|| (overdue.has(run.id) && !completedLater(run, completed))
		) needing.add(run.id);
	}
	// A stop can span several display groups. Warn once and link to a retryable member.
	for (const [scope, runs] of Object.entries(Arr.groupBy(executions, releaseScope))) {
		const stoppedRuns = runs.filter(run => current.has(run) && stopped(run));
		const displayed = (run: Execution) => !visible || visible.has(run.id);
		const pending = runs.find(run => run.stopProgress && displayed(run));
		const retry = stoppedRuns.find(run => run.state === 'cancelled' && displayed(run))
			?? stoppedRuns.find(displayed) ?? stoppedRuns[0];
		if (pending) needing.add(pending.id);
		if (!retry) continue;
		const inventory = repositories.find(record => record.id === retry.repositoryId)?.inventory;
		if (!runs.some(run => published(run, inventory))) continue;
		warningScopes.add(scope);
		needing.add((pending ?? retry).id);
	}
	return { needing, current, overdue, warningScopes };
}

export function releaseSummaries(
	runs: readonly Execution[],
	repositories: readonly RepositoryRecord[] = [],
	{ needing, current, warningScopes } = releaseAttention(runs, [], repositories),
	visible?: ReadonlySet<string>,
) {
	return Object.values(Arr.groupBy(runs, releaseKey)).map(attempts => {
		orderAttempts(attempts);
		const executions = attempts.filter(run => current.has(run));
		const displayed = (run: Execution) => !visible || visible.has(run.id);
		const latest = executions.at(-1) ?? Arr.lastNonEmpty(attempts);
		const { repository, repositoryId, stream, version, sourceSha: commit } = latest;
		const active = executions.some(run => unfinishedStates.includes(run.state));
		const cancelled = latest.releaseCancelledBy || (latest.cancelledBy && !active);
		const inventory = repositories.find(record => record.id === repositoryId)?.inventory;
		const targets = new Map<string, string>();
		for (const run of executions) {
			for (const target of run.manifestTargets ?? []) targets.set(selectorKey(target.id), target.version);
		}
		// Confirmed receipts survive retries, stale failure reports do not.
		const reported = attempts.flatMap(execution =>
			execution.publications
				.filter(p =>
					(current.has(execution) || p.outcome === 'succeeded')
					&& (targets.get(selectorKey(p.id)) ?? p.version) === p.version
				)
				.map(publication => ({ execution, publication }))
		);
		for (const execution of attempts) {
			for (const publication of execution.awaited ?? []) {
				if (publication.outcome === 'succeeded') reported.push({ execution, publication });
			}
		}
		const publications = requiredPublications(latest).map(id => {
			const expected = targets.get(selectorKey(id)) ?? version;
			const reports = reported.filter(entry => matchesPublication(id, entry.publication));
			const verified = reports.some(entry => entry.publication.outcome === 'succeeded')
				|| inventoryHas(inventory, id, expected);
			const outcome: Publication['outcome'] | 'waiting' = verified
				? 'succeeded'
				: reports.at(-1)?.publication.outcome ?? (cancelled ? 'skipped' : 'waiting');
			return { id, outcome };
		});
		const verified = publications.filter(p => p.outcome === 'succeeded').length;
		const awaited = awaitedPublishers(executions, latest, publications);
		const unfinished = awaited.length > 0 || active;
		const outstanding = executions.filter(run => needing.has(run.id));
		const cancelledAfterPublication = executions.some(run => stopped(run) && warningScopes.has(releaseScope(run)));
		const attention = outstanding.length > 0 || cancelledAfterPublication || executions.some(run => run.stopProgress);
		const cancellable = executions.length > 0 && !latest.releaseCancelledBy
			&& (version !== undefined || latest.preparation?.plan._tag === 'ReleaseSet')
			&& (unfinished || attention || latest.state !== 'succeeded'
				|| (latest.operation === prepareOperation && (!publications.length || verified < publications.length)));
		return {
			repository,
			stream,
			commit,
			version,
			executions: executions.filter(displayed),
			attempts: attempts.filter(displayed),
			reported,
			latest,
			publications,
			verified,
			awaited,
			unfinished,
			attention,
			cancellable,
			cancelledAfterPublication,
			needing: outstanding.filter(displayed).map(run => run.id),
		};
	}).sort((a, b) => listOrder({ ...a.latest, unfinished: a.unfinished }, { ...b.latest, unfinished: b.unfinished }));
}

export type ReleaseSummary = ReturnType<typeof releaseSummaries>[number];

export function releaseProgress(
	{ latest, executions, attention, publications, verified, unfinished, awaited }: ReleaseSummary,
) {
	if (latest.state === 'awaiting-approval') {
		return { kind: publishesAutomatically(latest) ? 'publishing-automatically' : 'awaiting-approval' } as const;
	}
	if (attention) return { kind: 'attention' } as const;
	if (stopped(latest) && !unfinished) return { kind: 'cancelled' } as const;
	if (executions.some(run => activeStates.includes(run.state))) return { kind: 'in-progress' } as const;
	if (executions.some(run => run.state === 'pending')) return { kind: 'waiting-to-start' } as const;
	if (verified && verified === publications.length) return { kind: 'verified' } as const;
	if (awaited.length) return { kind: 'publishing' } as const;
	if (latest.state === 'succeeded' && latest.operation === prepareOperation) return { kind: 'prepared' } as const;
	return { kind: 'execution', state: latest.state } as const;
}

export type ReleaseSetState = 'succeeded' | 'attention' | 'cancelled' | 'awaiting-approval' | 'in-progress';

export function releaseSetSummaries(
	runs: readonly Execution[],
	repositories: readonly RepositoryRecord[] = [],
	{ current, overdue, warningScopes } = releaseAttention(runs, [], repositories),
	visible?: ReadonlySet<string>,
) {
	const members = runs.filter(run => current.has(run) && run.releaseSet?.workflowId);
	return Object.entries(Arr.groupBy(members, run => run.releaseSet?.workflowId ?? '')).flatMap(([id, executions]) => {
		const displayed = visible ? executions.filter(run => visible.has(run.id)) : executions;
		const [first] = displayed;
		if (!first) return [];
		const total = first.releaseSet?.operationCount ?? executions.length;
		const complete = executions.filter(run => run.state === 'succeeded').length;
		const error = executions.find(run => run.releaseSet?.workflowError)?.releaseSet?.workflowError;
		const cancelled = executions.some(stopped);
		const active = executions.some(run => unfinishedStates.includes(run.state));
		const cancelledAfterPublication = cancelled && warningScopes.has(releaseScope(first));
		const attention = (error && !first.releaseCancelledBy) || cancelledAfterPublication
			|| executions.some(run =>
				run.stopProgress || (!stopped(run) && (statesNeedingAttention.includes(run.state) || overdue.has(run.id)))
			);
		const state: ReleaseSetState = attention
			? 'attention'
			: complete === total
			? 'succeeded'
			: cancelled && !active
			? 'cancelled'
			: executions.some(needsApproval)
			? 'awaiting-approval'
			: 'in-progress';
		return {
			id,
			repository: first.repository,
			sourceSha: first.sourceSha,
			total,
			complete,
			executions: displayed,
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
