import { Array as Arr } from 'effect';
import type { Tone } from '@/contract/views.ts';
import { managerSpec } from '@/domain/catalog.ts';
import { mergeApprover } from '@/domain/execution-approvers.ts';
import { inFlightStates, settledStates, statesWaitingForDispatch } from '@/domain/execution-state-groups.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { matchesPublication, publishedVersion } from '@/domain/package-identity.ts';
import { packageLabel } from '@/domain/package-label.ts';
import { waitingCheckNames } from '@/domain/release-gates.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { startOriginLabels } from '@/domain/release-start.ts';
import { versionPrMergeSentences } from '@/domain/setup-terms.ts';
import { defaultTagPolicy, semVer, tagFor } from '@/domain/version.ts';
import { githubWebUrl } from '@/github/origins.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import { formatTime } from '@/kernel/time.ts';
import { githubHref, registryHref } from '@/publication/domain/links.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { releaseScope } from '@/release/domain/cancellation.ts';
import { isRoutinePush, runFailedNote } from '@/release/domain/execution/execution.ts';
import { orderAttempts } from '@/release/domain/execution/order.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { executionActions, missingPublications, releaseTag } from '@/release/domain/execution-facts.ts';
import { referenceProbe } from '@/release/domain/reference-probe.ts';
import { tagPrefixes } from '@/release/domain/refs.ts';
import { pipelineStages } from '@/release/domain/stages.ts';
import type { CompletedRelease, ReleaseSummary } from '@/release/domain/summaries.ts';
import {
	attemptTarget,
	checksPolicy,
	executionStateLabel,
	isReleaseExecution,
	overduePublications,
	publicationsCoveredBy,
	publishesAutomatically,
	releaseAttention,
	releaseSetSummaries,
	releaseSummaries,
} from '@/release/domain/summaries.ts';
import type { ViewOf } from '@/server/loaders.ts';
import { packageDisplayName } from '@/server/package-name.ts';
import {
	executionLabel,
	releaseSetLabels,
	releaseSetTone,
	releaseStatus,
	runTone,
	shownReason,
} from '@/server/views/tone.ts';

function sameModuleTagTargets(run: Execution, previous: Execution, prefix: string): boolean {
	// Older executions did not freeze their module tag targets.
	if (!run.moduleTags || !previous.moduleTags) return false;
	const targets = tagPrefixes(run.moduleTags).filter(value => value !== prefix);
	const published = tagPrefixes(previous.moduleTags).filter(value => value !== prefix);
	return targets.length === published.length && targets.every(value => published.includes(value));
}

// Keep operator controls for runs the coordinator can still dispatch.
function dormantDuplicate(run: Execution, completed: readonly Execution[]): boolean {
	if (
		run.trigger.kind !== 'release' || run.attempts || run.runId !== undefined || run.publications.length
		|| (run.state !== 'cancelled' && (run.state !== 'awaiting-approval' || publishesAutomatically(run)))
	) return false;
	const target = attemptTarget(run);
	const refs = run.workflow?.refs;
	const verified = completed.filter(previous => attemptTarget(previous) === target).flatMap(previous => {
		const sameRefs = refs && structurallyEqual(refs, previous.workflow?.refs)
			&& (refs.phase !== 'version' || sameModuleTagTargets(run, previous, refs.prefix));
		return previous.publications.filter(p => p.outcome === 'succeeded' && (!p.id.startsWith('refs:') || sameRefs));
	});
	return verified.length > 0 && publicationsCoveredBy(run, verified);
}

export function dashboard(
	recorded: readonly Execution[],
	repositories: readonly RepositoryRecord[],
	completions: readonly CompletedRelease[],
	{ failureCutoff = -Infinity, now = Date.now(), replacements = [] }: {
		failureCutoff?: number;
		now?: number;
		replacements?: readonly Execution[];
	} = {},
) {
	const executions = recorded.filter(run => !isRoutinePush(run) || run.publications.length);
	const archived = new Set<Execution>();
	const published = new Set<Execution>();
	const visible = new Set(executions.map(run => run.id));
	const attempts = [...executions, ...replacements];
	const workflows = attempts.filter(run => !isReleaseExecution(run));
	for (const runs of Object.values(Arr.groupBy(workflows, attemptTarget))) {
		orderAttempts(runs);
		const latest = Arr.lastNonEmpty(runs);
		for (const run of runs) {
			if (run.stopProgress || !settledStates.includes(run.state)) continue;
			if (run.state === 'succeeded' || (run.workflow?.mode === 'observe' && run !== latest)) archived.add(run);
		}
	}
	const versioned = attempts.filter(run =>
		run.version && !run.releaseSet && !run.releaseStopScope && !archived.has(run)
	);
	for (const group of Object.values(Arr.groupBy(versioned, releaseScope))) {
		if (group.some(run => run.stopProgress)) continue;
		orderAttempts(group);
		const retries = group.filter(run => run.state !== 'succeeded');
		const successes = group.filter(run => run.state === 'succeeded');
		const original = successes.reverse().find(run => run.operation === releaseOperation);
		const required = original?.configuration.streams[original.stream]?.mustPublish;
		if (!original || !required?.length || !retries.some(run => run.operation === releaseOperation)) continue;
		const publicationRuns = successes.filter(run => run.sourceSha === original.sourceSha);
		const receipts = publicationRuns.flatMap(run => run.publications.filter(p => p.outcome === 'succeeded'));
		if (
			!required.every(id => receipts.some(p => p.version === original.version && matchesPublication(id, p)))
		) continue;
		if (
			!retries.every(run =>
				group.indexOf(run) > group.indexOf(original) && !successes.some(other => other.sourceSha === run.sourceSha)
				&& (
					(run.state === 'cancelled' && (run.cancelledBy || run.releaseCancelledBy)
						&& run.publications.every(p => p.outcome === 'cancelled' || p.outcome === 'skipped'))
					|| dormantDuplicate(run, publicationRuns)
				)
			)
		) continue;
		for (const run of retries) archived.add(run);
		for (const run of successes) published.add(run);
	}
	// A release-wide stop also marks successful runs. Ignore that marker only
	// when the cancelled retry left the already published release untouched.
	const overdue = overduePublications(attempts, repositories, now);
	const candidates = attempts.filter(run => !archived.has(run)).map(run => {
		const reason = overdue.get(run.id);
		if (published.has(run) && run.releaseCancelledBy) return { ...run, releaseCancelledBy: undefined };
		return reason === undefined ? run : { ...run, reason };
	});
	const attention = releaseAttention(candidates, completions, repositories, visible, overdue);
	const current = candidates.filter(run => visible.has(run.id));
	for (const run of candidates) {
		if (
			run.updatedAt <= failureCutoff && !run.cancelledBy && !run.releaseCancelledBy && !run.stopProgress
			&& (run.state === 'failed' || run.state === 'cancelled')
		) attention.needing.delete(run.id);
	}
	const releases: ReleaseSummary[] = [];
	for (const release of releaseSummaries(candidates, repositories, attention, visible)) {
		if (release.executions.length) releases.push(release);
		else for (const run of release.attempts) archived.add(run);
	}
	return {
		releases,
		history: executions.filter(run => archived.has(run)),
		waiting: current.filter(run => attention.needing.has(run.id)),
		sets: releaseSetSummaries(candidates, repositories, attention, visible),
	};
}

/** All interactive controls refer to the current attempt, never a folded replacement. */
export function runsPage(
	{ executions, now, inventory = [], completed = [], platformParents, tagDispatch }: ViewOf<'executions'>,
) {
	const { readable, replacements } = executions;
	const board = dashboard(readable, inventory, completed, { now, replacements });
	const card = (execution: Execution, grouped = false) => ({
		execution,
		now,
		grouped,
		parents: grouped ? undefined : platformParents?.get(execution.repositoryId),
		tagDispatch: tagDispatch?.get(execution.repositoryId),
	});
	const stops = new Map(
		readable.flatMap(run =>
			run.stopProgress ? [[releaseScope(run), { run, progress: run.stopProgress }] as const] : []
		),
	);
	const sets = board.sets.map(set => ({
		...set,
		badge: { tone: releaseSetTone[set.state], label: releaseSetLabels[set.state] },
		target: `all package groups in ${set.repository} at ${set.sourceSha.slice(0, 12)}`,
		rows: set.executions.map(run => ({
			id: run.id,
			group: run.releaseSet?.group,
			version: run.version,
			task: executionLabel(run.operation),
			pkg: run.package?.id,
			progress: progress(run, now),
		})),
	}));
	const started = new Set(
		[...readable, ...replacements ?? []].flatMap(run =>
			run.releaseSet?.workflowId ? [run.releaseSet.preparationId] : []
		),
	);
	const releases = board.releases.map(release => {
		const { latest, repository, stream, version, commit } = release;
		const view = pipeline(release, now);
		const attempts = view?.stages.flatMap(stage => stage.executions.map(entry => {
			const { execution, earlier, historical } = entry;
			return {
				...entry,
				tone: runTone(execution),
				card: { ...card(execution, true), historical },
				task: [
					executionLabel(execution.operation),
					execution.package && packageLabel(execution.package.id),
					earlier && '(earlier run)',
				].filter(Boolean).join(' '),
			};
		})) ?? [];
		return {
			release,
			view,
			attempts,
			cancellable: release.cancellable && !latest.releaseSet?.workflowId && !started.has(latest.id),
			target: `${repository} / ${stream} ${version ? `version ${version}` : `at ${commit.slice(0, 12)}`}`,
			fold: `release:${latest.repositoryId}:${stream}:${version}:${latest.releaseSet?.group ?? ''}`,
		};
	});
	return {
		card,
		sets,
		releases,
		stops: [...stops.values()],
		updated: Math.max(0, ...readable.map(run => run.updatedAt)),
		history: board.history.map(run => ({ ...card(run), historical: true })),
	};
}

function scheduled(run: Execution, now: number) {
	if (statesWaitingForDispatch.includes(run.state) && run.notBefore && run.notBefore > now) {
		return formatTime(run.notBefore);
	}
}

function progress(run: Execution, now: number) {
	const when = scheduled(run, now);
	return when ? `waiting until ${when}` : executionStateLabel(run);
}

function publicationView(run: Execution, p: Publication, outcome: Publication['outcome'] | 'waiting' = p.outcome) {
	const destination = managerSpec(p.manager).destinations?.primary;
	const version = outcome === 'succeeded' ? publishedVersion(p.manager, p.version) : undefined;
	const parsed = p.id.startsWith('refs:') && safeDecode(semVer, p.version);
	const label = parsed
		? `tag ${parsed.success ? tagFor(run.workflow?.refs ?? defaultTagPolicy, parsed.data) : p.version}`
		: packageDisplayName(p);
	return {
		...p,
		label,
		outcome,
		npmName: p.manager === 'npm' ? p.name : undefined,
		href: destination ? registryHref(destination, p.name, version, run.repository) : undefined,
	};
}

const stateNotes: Partial<Record<Execution['state'], string>> = {
	verifying: 'The workflow finished. Beepboop is waiting for the registries to show every publication.',
	succeeded: 'Run complete.',
};

function approvalNote(run: Execution, reason?: string) {
	const from = run.started
		? `Started from ${startOriginLabels[run.started.via]}.`
		: run.approvedBy === mergeApprover
		? 'You merged the version PR.'
		: undefined;
	return {
		fact: reason ?? 'The release workflow will start automatically once checks pass.',
		detail: [from, `${checksPolicy}.`].filter(Boolean).join(' '),
	};
}

export function executionCard(run: Execution, now: number, historical = false) {
	const { state, repository, stream, operation, version } = run;
	const approving = !historical && state === 'awaiting-approval';
	const reason = approving && waitingCheckNames(run).length ? undefined : shownReason(run.reason);
	const wait = !historical && publishesAutomatically(run) ? approvalNote(run, reason) : undefined;
	const note = state === 'succeeded' && run.reason !== runFailedNote
		? stateNotes.succeeded
		: reason ?? stateNotes[state];
	const result = run.preparation?.result;
	const merge = !historical && result?.kind === 'pull-request' ? result.autoMerge : undefined;
	const tag = state === 'succeeded' && releaseTag(run);
	return {
		name: [repository, stream, operation, version].filter(Boolean).join(' '),
		reason,
		wait,
		approving,
		automatic: !!wait,
		note: wait?.fact ?? note,
		publications: run.publications.map(p => publicationView(run, p)),
		release: tag ? { tag, href: githubHref(repository, 'releases', 'tag', tag) } : undefined,
		preparationUrl: result && githubWebUrl(result.url) ? result.url : undefined,
		autoMerge: !merge
			? undefined
			: merge.state === 'refused'
			? merge.note
			: versionPrMergeSentences[merge.method].replaceAll('`', ''),
		workflowCommit: run.workflowSha
			? undefined
			: run.trigger.kind === 'observed'
			? 'Started on GitHub'
			: 'Not dispatched yet',
		until: historical ? undefined : scheduled(run, now),
		missing: historical ? [] : missingPublications(run),
		...(!historical && executionActions(run)),
	};
}

const urgency: readonly Tone[] = ['error', 'warn', 'active', 'waiting', 'ok', 'neutral'];

/** The release run creates the tags. The release itself is done when its publications are. */
function unpublished(execution: Execution, release: ReleaseSummary) {
	return execution.operation === releaseOperation && execution.state === 'succeeded'
		&& release.verified < release.publications.length;
}

function stageTone(execution: Execution, release: ReleaseSummary): Tone {
	return unpublished(execution, release) ? releaseStatus(release).tone : runTone(execution);
}

/** One release as a row of stages, like a workflow run and its jobs. */
export function pipeline(release: ReleaseSummary, now: number) {
	if (release.version === undefined) return undefined;
	const operations = pipelineStages(release.latest, release.attempts);
	const current = new Set(release.executions);
	const open = (run: Execution) => release.needing.includes(run.id) || inFlightStates.includes(run.state);
	const stages = operations.map(operation => {
		const runs = release.attempts.filter(run => run.operation === operation);
		const targets = Object.values(Arr.groupBy(runs, run => run.package?.id ?? ''));
		const live = targets.map(group => group.filter(run => current.has(run)));
		const visible = live.flatMap(group => group.filter((run, i) => i === group.length - 1 || open(run)));
		const [execution] = visible.sort((a, b) => urgency.indexOf(runTone(a)) - urgency.indexOf(runTone(b)));
		const attempts = Math.max(
			0,
			...targets.map(group =>
				group.reduce((count, run) => count + (run.runId === undefined ? 0 : run.runAttempt ?? 1), 0)
			),
		);
		const done = live.filter(group => group.at(-1)?.state === 'succeeded').length;
		const awaited = release.awaited.find(publisher => publisher.operation === operation);
		const note = [
			execution
				? unpublished(execution, release)
					? `${release.verified} of ${release.publications.length} published`
					: progress(execution, now)
				: awaited?.onGitHub
				? 'waiting for GitHub'
				: awaited
				? 'waiting to start'
				: 'not run',
		];
		if (execution?.state === 'succeeded' && execution.reason === runFailedNote) note.push('workflow run failed');
		if (targets.length > 1) note.push(`${done} of ${targets.length} packages succeeded`);
		if (attempts > 1) note.push(`attempt ${attempts}`);
		return {
			operation,
			execution,
			tone: execution ? stageTone(execution, release) : awaited?.onGitHub ? 'active' : awaited ? 'waiting' : 'neutral',
			note: note.join(', '),
			runHref: execution?.runId
				? githubHref(execution.repository, 'actions', 'runs', String(execution.runId))
				: undefined,
			executions: targets.flatMap(group => group.reverse().map((execution, index) => ({
				execution,
				earlier: index > 0,
				historical: !current.has(execution),
				label: executionStateLabel(execution, !current.has(execution)),
				open: open(execution),
			}))),
		};
	});
	const { reported } = release;
	const preferred = (rows: typeof reported) => rows.find(row => row.publication.outcome === 'succeeded') ?? rows.at(-1);
	const required = release.publications.map(({ id, outcome }) => {
		const report = preferred(reported.filter(row => matchesPublication(id, row.publication)));
		if (report) return { ...publicationView(report.execution, report.publication, outcome), required: true };
		const probe = referenceProbe(id, release.version);
		return {
			required: true,
			label: packageLabel(id),
			version: release.version,
			outcome,
			href: undefined,
			npmName: probe?.manager === 'npm' ? probe.name : undefined,
		};
	});
	const extra = reported.filter(row => !release.publications.some(p => matchesPublication(p.id, row.publication)));
	const groups = Arr.groupBy(extra, ({ publication: p }) => JSON.stringify([p.id, p.version]));
	const additional = Object.values(groups).map(rows => {
		const { execution, publication } = preferred(rows) ?? rows[0];
		return publicationView(execution, publication);
	});
	const status = releaseStatus(release);
	return {
		status,
		open: status.tone === 'warn' || status.tone === 'active' || status.tone === 'waiting',
		stages,
		publications: [...required, ...additional],
	};
}
