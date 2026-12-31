import { Clock, Context, Effect, Layer, Schema } from 'effect';
import { ApprovalGate } from '@/automation/approval-gate.ts';
import { Dispatcher, prepareRetry } from '@/automation/dispatcher.ts';
import { GitHubReleases } from '@/automation/github-releases.ts';
import { restatePreparation } from '@/automation/preparation-pull-requests.ts';
import { PreparationWriter } from '@/automation/preparation-writer.ts';
import { PublicationRecheck } from '@/automation/publication-recheck.ts';
import { RefPublication } from '@/automation/ref-publication.ts';
import { ReleaseCommits, WorkflowRefMissing } from '@/automation/release-commits.ts';
import { ReleaseSets, withWorkflowRecovery } from '@/automation/release-sets.ts';
import { runJobs } from '@/automation/run-jobs.ts';
import { Automation } from '@/automation/service.ts';
import { wakeUp } from '@/automation/wake-up.ts';
import { supportsTaggedRecovery, taggedRecoveryTarget } from '@/automation/workflow-recovery.ts';
import type { BinaryProgress, ExecutionProgress } from '@/contract/views.ts';
import type { ApprovalReadiness } from '@/domain/approval-readiness.ts';
import type { Actor } from '@/domain/audit.ts';
import { binaryLegs } from '@/domain/binary-platforms.ts';
import { startApprover } from '@/domain/execution-approvers.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { retiredStates, statesAfterApproval, statesWaitingForDispatch } from '@/domain/execution-state-groups.ts';
import { matches, sha } from '@/domain/parsing/schema-result.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { logFailure, logRecovered } from '@/domain/problems/failure-log.ts';
import type { RecoveryAction } from '@/domain/recovery-actions.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { approvalShaPattern } from '@/domain/release-start.ts';
import type { ReleaseStopProgress } from '@/domain/release-stop.ts';
import { stopNotice } from '@/domain/release-stop.ts';
import { requireReady } from '@/domain/repository.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { executionIdInput, releaseTagInput, titleInput } from '@/domain/workflow-inputs.ts';
import { readReleaseById } from '@/github/release-resources.ts';
import type { GitHubWorkflowRun } from '@/github/resources.ts';
import type { RunJob } from '@/github/run-state.ts';
import { classifyJob, jobProgressState } from '@/github/run-state.ts';
import { cancelWorkflowRun, readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { mutableStruct, safeDecode } from '@/kernel/schema/structs.ts';
import type { Committed } from '@/persistence/durable/journal.ts';
import { Journal } from '@/persistence/durable/journal.ts';
import type { Write } from '@/persistence/durable/keyspace.ts';
import { Keyspace } from '@/persistence/durable/keyspace.ts';
import { DurableStorage } from '@/persistence/durable/storage.ts';
import { publicationHref } from '@/publication/domain/links.ts';
import type { LedgerRecord } from '@/publication/ledger.ts';
import { identifyExecution } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import {
	releaseCancelled,
	releaseScope,
	releaseSetPreparationId,
	versionScope,
	withoutStop,
} from '@/release/domain/cancellation.ts';
import type { ApprovalMode } from '@/release/domain/execution/approval-mode.ts';
import {
	acceptsOwnerMerge,
	createExecution,
	currentWorkflowRedispatchable,
	deriveExecution,
	inState,
	neverDispatched,
	publishedAfterFailure,
	publishesFromTag,
	recheckable,
	recoverable,
	reopened,
	resumedOnTag,
	unapprovedRelease,
	withoutReason,
} from '@/release/domain/execution/execution.ts';
import {
	cancelledBy,
	readyForFreshRun,
	reopenedForApproval,
	restartedRelease,
	supersededBy,
	withoutApprovalRequest,
} from '@/release/domain/execution/transitions.ts';
import type {
	DependentPublications,
	Execution,
	PreparationOutcome,
	ReleaseStarted,
	ResumableDependentOperations,
} from '@/release/domain/execution/types.ts';
import { canResumeSuccessfulExecution } from '@/release/domain/execution-facts.ts';
import { releaseEventId, releaseTagTarget, sameReleaseEvent } from '@/release/domain/identity-keys.ts';
import { preparationBody } from '@/release/domain/managed.ts';
import { downstreamOperations } from '@/release/domain/planning/downstream-operations.ts';
import { landsByCommit } from '@/release/domain/preparation-request.ts';
import { tagOfRun } from '@/release/domain/release-ref.ts';
import { canCancelRelease } from '@/release/domain/summaries.ts';
import { AlarmPlanner, reconcileInterval } from '@/release/services/coordinator/alarm-planner.ts';
import { Background } from '@/release/services/coordinator/background.ts';
import { Executions, RepositoryRevisions, ResumingExecution } from '@/release/services/coordinator/executions.ts';
import { SubscriptionIssues } from '@/release/services/coordinator/subscription-issues.ts';

function startedPreparation(prior: Execution, started: ReleaseStarted): Execution {
	const upgraded: Execution = { ...prior, started };
	return upgraded.preparation?._tag === 'Managed'
		? {
			...upgraded,
			preparation: {
				...upgraded.preparation,
				body: upgraded.preparation.body.replace(preparationBody(prior), preparationBody(upgraded)),
			},
		}
		: upgraded;
}

const runningStep = mutableStruct({
	name: Schema.String,
	number: Schema.Finite,
	status: Schema.Literal('in_progress'),
});

function currentStep(job: RunJob) {
	for (const step of job.steps ?? []) {
		const decoded = safeDecode(runningStep, step);
		if (decoded.success) return { name: decoded.data.name, number: decoded.data.number };
	}
	return undefined;
}

function jobProgress(job: RunJob) {
	const state = classifyJob(job).kind;
	return { id: job.id, name: job.name, state, step: state === 'running' ? currentStep(job) : undefined };
}

function packageProgress({ id, manager, name, version, status }: LedgerRecord, repository: string) {
	const state = status.state;
	const published = state === 'published' || state === 'reused';
	const url = publicationHref(manager, name, published ? version : undefined, repository);
	return { id, manager, name, version, state, url };
}

export class ExecutionControl extends Context.Service<ExecutionControl, {
	readonly execution: (id: string) => Effect.Effect<Execution | undefined, DomainError>;
	readonly releaseStopped: (
		repositoryId: number,
		stream: StreamName,
		version: string,
		head?: string,
	) => Effect.Effect<boolean, DomainError>;
	readonly preparationVersions: (stream: StreamName) => Effect.Effect<string[], DomainError>;
	readonly preparationResults: (
		stream: StreamName,
		version: string,
	) => Effect.Effect<PreparationOutcome[], DomainError>;
	readonly releaseExecutions: (stream: StreamName, version: string) => Effect.Effect<Execution[], DomainError>;
	readonly dependentPublications: (
		stream: StreamName,
		version: string,
	) => Effect.Effect<DependentPublications, DomainError>;
	readonly resumableDependentOperations: (
		stream: StreamName,
	) => Effect.Effect<ResumableDependentOperations, DomainError>;
	readonly resumeDependentOperations: (
		stream: StreamName,
		ids: readonly ExecutionId[],
		duplicateIds: readonly ExecutionId[],
	) => Effect.Effect<Execution[], DomainError>;
	readonly reindex: (repositoryId: number) => Effect.Effect<number, DomainError>;
	readonly exportJournal: Effect.Effect<{ key: string; value: unknown }[], DomainError>;
	readonly openSubscriptionIssue: (
		repository: string,
		repositoryId: number,
		id: string,
		issue: { title: string; body: string },
	) => Effect.Effect<void, DomainError>;
	readonly enqueue: (execution: Execution) => Effect.Effect<Execution, DomainError>;
	readonly approve: (
		id: string,
		commitSha: string,
		actor: Actor,
		mode: ApprovalMode,
	) => Effect.Effect<Execution, DomainError>;
	readonly approvalReadiness: (id: string) => Effect.Effect<ApprovalReadiness, DomainError>;
	readonly binaryProgress: (id: string) => Effect.Effect<BinaryProgress, DomainError>;
	readonly executionProgress: (id: string) => Effect.Effect<ExecutionProgress, DomainError>;
	readonly recover: (
		id: string,
		action: RecoveryAction,
		actor: Actor,
		tagSnapshot?: string,
	) => Effect.Effect<Execution, DomainError>;
	readonly cancel: (id: string, actor: Actor, scope?: 'release' | 'finish') => Effect.Effect<Execution, DomainError>;
	readonly wake: Effect.Effect<void, DomainError>;
	/** GitHub reports a run. An attempt that someone started there continues the execution of a release tag. */
	readonly runReported: (runId: number, runAttempt: number) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/ExecutionControl') {
	static readonly layer = Layer.effect(
		ExecutionControl,
		Effect.gen(function*() {
			const { gateway, store } = yield* Automation;
			const storage = yield* DurableStorage;
			const journal = yield* Journal;
			const executions = yield* Executions;
			const subscriptionIssues = yield* SubscriptionIssues;
			const revisions = yield* RepositoryRevisions;
			const planner = yield* AlarmPlanner;
			const background = yield* Background;
			const sets = yield* ReleaseSets;
			const writer = yield* PreparationWriter;
			const gate = yield* ApprovalGate;
			const refs = yield* RefPublication;
			const releases = yield* GitHubReleases;
			const rechecks = yield* PublicationRecheck;
			const commits = yield* ReleaseCommits;
			const dispatcher = yield* Dispatcher;
			const wake = wakeUp(sets, planner);
			const jobsFor = Effect.fnUntraced(function*({ repository, repositoryId, runId, runAttempt }: Execution) {
				if (runId === undefined) return [];
				const token = yield* gateway.token(repository, repositoryId, { actions: 'read' });
				return yield* runJobs(gateway, repository, { id: runId, run_attempt: runAttempt ?? 1 }, token);
			});

			const supersededExecutions = Effect.fnUntraced(
				function*(incoming: Execution, operations: ReadonlyMap<string, string>) {
					if (incoming.configuration.streams[incoming.stream]?.concurrency !== 'supersede-pending') return [];
					const now = yield* Clock.currentTimeMillis;
					return (yield* executions.all).filter(old =>
						old.stream === incoming.stream && operations.has(old.operation) && operations.get(old.operation) !== old.id
						&& statesWaitingForDispatch.includes(old.state)
					).map((old): Execution => (inState({
						...old,

						reason: 'Superseded before dispatch',
						updatedAt: now,
					}, 'cancelled')));
				},
			);
			const supersedePending = Effect.fnUntraced(function*(incoming: Execution) {
				for (const cancelled of yield* supersededExecutions(incoming, new Map([[incoming.operation, incoming.id]]))) {
					yield* executions.put(cancelled);
				}
			});
			/** Its version tag gets a new object, so aliases need a new plan. */
			const freshMember = (stored: Execution, workflow: Execution['workflow']): Execution => ({
				...readyForFreshRun(stored, workflow),
				...(stored.workflow?.refs?.phase === 'aliases' ? { refPlan: undefined } : {}),
			});
			/** A release that starts over takes its operations along: failed ones run again, and all get its configuration. */
			const restartedMember = (stored: Execution, member: Execution): Execution => ({
				...(stored.state === 'failed' ? freshMember(stored, member.workflow) : stored),
				...(stored.state !== 'succeeded'
					? { workflow: member.workflow, dependencies: member.dependencies }
					: {}),
				configuration: member.configuration,
				configurationSha: member.configurationSha,
				...(member.presetShas ? { presetShas: member.presetShas } : {}),
			});
			const storeReleasePlan = Effect.fnUntraced(function*(
				releaseExecution: Execution,
				existing: boolean,
				restarts = false,
				stopped?: Execution,
			) {
				if (
					releaseExecution.operation !== releaseOperation || releaseExecution.releaseSet
					|| releaseExecution.trigger.kind !== 'release'
				) {
					return false;
				}
				const stream = releaseExecution.configuration.streams[releaseExecution.stream];
				if (!stream) return yield* precondition('Unknown release stream');
				const operations = yield* Effect.fromResult(downstreamOperations(stream));
				if (!operations.length && !restarts && !stopped) return false;
				const repository = yield* revisions.get(releaseExecution.repositoryId);
				if (!repository) return yield* precondition('Release repository unavailable');
				const source = yield* revisions.inventoryAt(releaseExecution);
				const configuration = releaseExecution.configurationSha === releaseExecution.sourceSha
					? source
					: yield* revisions.inventoryAt({ ...releaseExecution, sourceSha: releaseExecution.configurationSha });
				const revision = {
					defaultBranch: repository.defaultBranch,
					inventory: { ...source, workflows: configuration.workflows },
				};
				const saved: Execution[] = [];
				const incoming = new Map<string, string>([[releaseExecution.operation, releaseExecution.id]]);
				for (const operation of operations) {
					const member = yield* deriveExecution(releaseExecution, revision, {
						operation,
						stream: releaseExecution.stream,
						trigger: releaseExecution.trigger,
						sourceSha: releaseExecution.sourceSha,
						version: releaseExecution.version,
					});
					const stored = yield* executions.stored(member.id);
					if (!stored || restarts) {
						incoming.set(operation, member.id);
						saved.push(identifyExecution(stored ? restartedMember(stored, member) : member));
					}
				}
				if (restarts) {
					saved.push(
						...(yield* executions.all)
							.filter(other =>
								other.state === 'ready' && !incoming.has(other.operation) && !other.releaseSet
								&& other.stream === releaseExecution.stream && other.version === releaseExecution.version
								&& other.sourceSha === releaseExecution.sourceSha
							)
							.map(removed =>
								inState({ ...removed, reason: 'The configuration no longer has this operation' }, 'cancelled')
							),
					);
				}
				if (!existing) {
					saved.push(...yield* supersededExecutions(releaseExecution, incoming));
					saved.unshift(identifyExecution(releaseExecution));
				}
				const committed = (value: Execution): Committed => ({
					entity: 'execution',
					id: value.id,
					repositoryId: value.repositoryId,
					value,
				});
				const writes = [yield* planner.reconcileWrite(yield* Clock.currentTimeMillis)];
				if (stopped) {
					// The stop ends in the same write that stores the new plan.
					const resumed = saved.map(withoutStop);
					const member = resumed.find(({ id }) => id === stopped.id) ?? stopped;
					yield* executions.put(member, writes, undefined, resumed.filter(entry => entry !== member).map(committed))
						.pipe(
							Effect.provideService(ResumingExecution, stopped.id),
						);
					return true;
				}
				const [first, ...rest] = saved.map(committed);
				if (first) yield* executions.commit([first, ...rest], writes);
				return true;
			});

			const restate = Effect.fnUntraced(function*(prior: Execution, upgraded: Execution) {
				const previous = preparationBody(prior);
				const next = preparationBody(upgraded);
				const result = upgraded.preparation?.result;
				if (result?.kind === 'pull-request' && previous !== next) {
					const work = restatePreparation(
						gateway,
						upgraded.repository,
						upgraded.repositoryId,
						result.url,
						previous,
						next,
					).pipe(logRecovered('preparation.restate-failed', { executionId: upgraded.id, url: result.url }));
					yield* background.fork(work);
				}
			});
			const restartPreparation = Effect.fnUntraced(function*(prior: Execution, started: ReleaseStarted) {
				const upgraded = startedPreparation(prior, prior.started?.force ? { ...started, force: true } : started);
				yield* dispatcher.redispatch(upgraded, reopened(upgraded.publications), { kind: 'start-requested' });
				yield* supersedePending(upgraded);
				yield* restate(prior, upgraded);
				return yield* executions.get(upgraded.id);
			});
			const restartRelease = Effect.fnUntraced(function*(prior: Execution, request: Execution) {
				const restart = restartedRelease(prior, request);
				switch (restart.kind) {
					case 'unchanged':
						return prior;
					case 'redispatch':
						yield* dispatcher.redispatch(restart.execution, restart.publications, { kind: 'forced-restart' });
						return yield* executions.get(prior.id);
					case 'fresh-run':
					case 'awaiting-approval':
						yield* executions.put(restart.execution);
						yield* wake;
						return restart.execution;
				}
			});
			const dispatchCurrentWorkflow = Effect.fnUntraced(
				function*(execution: Execution, action: RecoveryAction, tagSnapshot?: string) {
					const clock = yield* Clock.Clock;
					if (!retiredStates.includes(execution.state)) {
						return yield* precondition('Only a failed or cancelled release can run the current workflow');
					}
					const workflow = execution.workflow;
					if (!currentWorkflowRedispatchable(execution) || !workflow) {
						return yield* precondition(
							neverDispatched(execution)
								? 'Publish this release first; it never ran'
								: 'This execution has no tagged release to retry',
						);
					}
					const record = yield* store.repositories.get(execution.repositoryId);
					if (publishesFromTag(execution)) {
						if (!record) return yield* precondition('Repository is no longer enrolled');
						const target = yield* taggedRecoveryTarget(
							gateway,
							execution,
							record.defaultBranch,
							yield* commits.releaseTagCommit(execution),
						);
						if (!supportsTaggedRecovery(target.source)) {
							return yield* precondition(
								`${workflow.file} on ${target.branch} needs the workflow_dispatch inputs ${executionIdInput}, ${releaseTagInput} and ${titleInput} to publish ${target.tag}`,
							);
						}
						if (execution.releaseCancelledBy) yield* sets.resume(execution);
						yield* executions.put({
							...readyForFreshRun(execution, {
								...workflow,
								ref: `refs/heads/${target.branch}`,
								inputs: { [releaseTagInput]: target.tag },
							}),
							titled: true,
							recoveryTag: target.tag,
							currentWorkflow: true,
						});
						yield* planner.requestReconcile(clock.currentTimeMillisUnsafe());
						return;
					}
					const current = record
						&& (record.configuration?.streams[execution.stream]?.release.workflow?.ref ?? record.defaultBranch);
					const decision = yield* refs.redispatchTags(execution, action, tagSnapshot);
					if (execution.releaseCancelledBy) yield* sets.resume(execution);
					yield* executions.put({
						...readyForFreshRun(execution, current ? { ...workflow, ref: current } : workflow),
						...(decision.kind === 'preserve-plan'
							? { tagMoves: undefined }
							: {
								// A previous approval to move tags no longer applies.
								tagMoves: decision.kind === 'move-tags' ? decision.tags : [],
								reclaims: undefined,
								confirmedTagOid: undefined,
								refPlan: execution.refPlan?.distribution ? execution.refPlan : undefined,
							}),
						currentWorkflow: true,
						reason: `Dispatching the current ${execution.workflow?.file ?? 'workflow'} for ${
							execution.sourceSha.slice(0, 12)
						}`,
					});
					yield* planner.requestReconcile(clock.currentTimeMillisUnsafe());
				},
			);

			const stopGitHubRun = Effect.fnUntraced(function*(execution: Execution, runId: number) {
				const token = yield* gateway.token(execution.repository, execution.repositoryId, {
					contents: 'read',
					actions: 'write',
				});
				const read = readWorkflowRunById(gateway, execution.repository, runId, token);
				if ((yield* read).status === 'completed') return;
				const cancelled = yield* Effect.result(cancelWorkflowRun(gateway, execution.repository, runId, token));
				// Completion may have raced the cancellation request.
				if (cancelled._tag === 'Failure' && (yield* read).status !== 'completed') return yield* cancelled.failure;
			});
			const saveStop = Effect.fnUntraced(function*(
				members: readonly Execution[],
				actor: Actor,
				stopProgress: ReleaseStopProgress | undefined,
				writes: Write[] = [],
			) {
				const now = yield* Clock.currentTimeMillis;
				const [first, ...rest] = members.map((entry): Committed => {
					const stopped = entry.state === 'succeeded' || entry.cancelledBy ? entry : cancelledBy(entry, actor);
					return {
						entity: 'execution',
						id: entry.id,
						repositoryId: entry.repositoryId,
						value: { ...stopped, releaseCancelledBy: entry.releaseCancelledBy ?? actor, stopProgress, updatedAt: now },
					};
				});
				if (!first) return yield* precondition('Unknown release');
				yield* executions.commit([first, ...rest], writes);
			});
			// A set owns one stop for its workflow and notifications plus an
			// index entry for each version. When two stops overlap, Retry can
			// yield the shared entries without lifting the set's own stop.
			const deferOverlappingSet = Effect.fnUntraced(function*(execution: Execution, actor: Actor) {
				const owner = releaseScope(execution);
				const id = releaseSetPreparationId(execution);
				const preparation = id ? yield* executions.get(id) : execution.releaseStopScope
					? (yield* executions.all).find(entry =>
						entry.preparation?.plan._tag === 'ReleaseSet' && releaseScope(entry) === owner
					)
					: undefined;
				const plan = preparation?.preparation?.plan;
				if (plan?._tag !== 'ReleaseSet') return false;
				const writes: Write[] = [];
				const prior = execution.stopProgress;
				const released = new Set(prior?.phase === 'waiting-for-overlapping-release' ? prior.released : []);
				const blockers: { version: string; owners: string[] }[] = [];
				for (const version of new Set(plan.groups.map(group => group.version))) {
					const scope = versionScope(execution.repositoryId, execution.stream, version);
					const holds = (yield* storage.get(Keys.releaseStopped, scope)) ?? [];
					const others = holds.filter(hold => hold.owner !== owner);
					if (!others.length) continue;
					blockers.push({ version, owners: others.map(hold => hold.owner) });
					if (others.length !== holds.length) {
						released.add(version);
						writes.push(Keyspace.write(Keys.releaseStopped, scope, others));
					}
				}
				if (!blockers.length) return false;
				const progress: ReleaseStopProgress = {
					phase: 'waiting-for-overlapping-release',
					released: [...released],
					blockers,
				};
				if (writes.length || !structurallyEqual(prior, progress)) {
					const members = (yield* executions.all).filter(entry =>
						entry.releaseCancelledBy && releaseScope(entry) === owner
					);
					yield* saveStop(members, actor, progress, writes);
					yield* store.audit(actor, 'execution.retry-deferred', execution.id);
				}
				return true;
			});
			const cancelRelease = Effect.fnUntraced(function*(anchor: Execution, actor: Actor) {
				const scope = releaseScope(anchor);
				const members = (yield* executions.all).filter(entry => releaseScope(entry) === scope);
				const preparationId = releaseSetPreparationId(anchor)
					?? members.find(member => member.preparation?.plan._tag === 'ReleaseSet')?.id;
				if (!anchor.releaseCancelledBy && !canCancelRelease(members)) {
					return yield* precondition('This release has no remaining work to cancel');
				}
				if (anchor.stopProgress?.phase === 'waiting-for-overlapping-release') return anchor;
				const runs = new Set<number>();
				const events = new Set<string>();
				for (const entry of members) {
					const { runId } = entry;
					if (runId !== undefined && entry.state !== 'succeeded' && !entry.github?.completed) runs.add(runId);
					if (entry.version) events.add(releaseEventId({ ...entry, version: entry.version }));
				}
				const writes = members.some(entry => !entry.releaseCancelledBy)
					? yield* executions.stopWrites(scope, members, [...events])
					: [];
				if (members.some(run => run.publications.some(recheckable))) {
					writes.push(yield* planner.reconcileWrite((yield* Clock.currentTimeMillis) + reconcileInterval));
				}
				// Journal the whole outstanding handoff before the first external call.
				// A lost response leaves a repeatable, visible operation.
				const pending: ReleaseStopProgress = {
					phase: 'unconfirmed',
					unknownRuns: [],
					githubRuns: [...runs],
					preparationId,
				};
				const external = pending.githubRuns.length > 0 || preparationId !== undefined;
				yield* saveStop(members, actor, external ? pending : undefined, writes);
				const attempts = yield* Effect.forEach(pending.githubRuns, id => Effect.result(stopGitHubRun(anchor, id)), {
					concurrency: 4,
				});
				const failedRuns = pending.githubRuns.filter((_, index) => attempts[index]?._tag === 'Failure');
				const termination = preparationId ? yield* Effect.result(sets.cancel(preparationId)) : undefined;
				const workflow = termination?._tag === 'Failure' ? preparationId : undefined;
				const remaining = failedRuns.length || workflow
					? { ...pending, githubRuns: failedRuns, preparationId: workflow }
					: undefined;
				if (external && !structurallyEqual(remaining, pending)) yield* saveStop(members, actor, remaining);
				if (remaining) {
					yield* store.audit(actor, 'execution.cancel-release-unconfirmed', anchor.id);
					return yield* precondition(stopNotice(remaining));
				}
				yield* store.audit(actor, 'execution.cancel-release', anchor.id);
				return yield* executions.get(anchor.id);
			});

			const stoppedMember = Effect.fnUntraced(function*(execution: Execution) {
				const scope = releaseScope(execution);
				const cancelled = (yield* executions.all).find(entry =>
					entry.releaseCancelledBy !== undefined && releaseScope(entry) === scope
				);
				if (!cancelled || (yield* executions.releaseStopped(execution, scope))) {
					return yield* precondition(releaseCancelled);
				}
				if (cancelled.stopProgress?.phase === 'unconfirmed') {
					return yield* precondition(stopNotice(cancelled.stopProgress));
				}
				return cancelled;
			});

			const stalledDependentOperations = Effect.fnUntraced(function*(stream: StreamName) {
				const all = yield* executions.all;
				const releases = all.filter(run =>
					run.operation === releaseOperation && run.stream === stream && run.trigger.kind === 'release'
					&& !run.releaseSet
				);
				const latest = releases
					.filter(run => !retiredStates.includes(run.state) && !unapprovedRelease(run))
					.sort((left, right) => right.createdAt - left.createdAt)[0];
				const stalled = latest?.state !== 'succeeded' || (yield* executions.releaseStopped(latest))
					? []
					: all.filter(run =>
						run.operation !== releaseOperation && run.stream === stream && run.version === latest.version
						&& run.state === 'failed' && run.runId === undefined && neverDispatched(run)
						&& sameReleaseEvent(run, latest)
					);
				const duplicates = releases.filter(run => run.version === latest?.version && unapprovedRelease(run));
				return { all, latest, stalled, duplicates };
			});

			/** The tags of a cancelled release are in place, so only the operations that had started run again. */
			const resumeOperations = Effect.fnUntraced(function*(stopped: Execution, release: Execution) {
				const operations = (yield* executions.all).filter(other =>
					other.operation !== releaseOperation && other.stream === release.stream && other.version === release.version
					&& retiredStates.includes(other.state) && other.releaseCancelledBy && other.runId !== undefined
				);
				if (!operations.length) {
					yield* executions.put(stopped).pipe(Effect.provideService(ResumingExecution, stopped.id));
				}
				let refused: DomainError | undefined;
				for (const { id } of operations) {
					const run = yield* executions.get(id);
					const attempt = yield* Effect.result(
						dispatcher.redispatch(run, reopened(run.publications), { kind: 'retry-requested' }).pipe(
							Effect.provideService(ResumingExecution, id),
						),
					);
					if (attempt._tag === 'Success') continue;
					refused ??= attempt.failure;
					yield* executions.put({
						...(yield* executions.get(id)),
						reason: `Could not start again: ${decodeError(attempt.failure)}`,
					});
				}
				if (refused) return yield* Effect.fail(refused);
				return yield* executions.get(release.id);
			});

			const enqueue = Effect.fnUntraced(function*(
				requested: Execution,
				reason: 'start' | 'retry' = 'start',
			) {
				let execution = requested;
				if (Boolean(execution.workflow) === (execution.preparation?._tag === 'Managed')) {
					return yield* precondition('Execution needs exactly one runner');
				}
				const stored = yield* executions.stored(execution.id);
				const startsRelease = execution.operation === releaseOperation && execution.started !== undefined
					&& !execution.started.ownerMerge && execution.approvedBy === startApprover && !execution.releaseSet;
				const restore = startsRelease && stored?.state === 'succeeded'
					? yield* refs.tagsToRestore(stored, execution.workflow?.refs, reason)
					: undefined;
				let stopped: Execution | undefined;
				if (yield* executions.releaseStopped(execution)) {
					const restarts = startsRelease
						&& (!stored || restore || restartedRelease(stored, execution).kind !== 'unchanged');
					const resumes = !restarts && startsRelease && stored?.state === 'succeeded' && (yield* refs.tagged(stored));
					if (!restarts && !resumes) return yield* precondition(releaseCancelled);
					stopped = yield* stoppedMember(execution);
					if (resumes) return yield* resumeOperations(stopped, stored);
				}
				if (stored && restore) {
					execution = {
						...execution,
						sourceSha: stored.sourceSha,
						changelogCorrection: stored.changelogCorrection,
						...(restore.tagMoves.length ? { tagMoves: restore.tagMoves } : {}),
						...(restore.destinations.length ? { earlierDestinations: restore.destinations } : {}),
						...(restore.refPlan ? { refPlan: restore.refPlan, moduleTags: stored.moduleTags } : {}),
						supersededRuns: [...(stored.supersededRuns ?? []), ...(stored.runId === undefined ? [] : [stored.runId])],
					};
				}
				const prior = restore ? undefined : yield* executions.stored(execution.id);
				if (prior && execution.started?.ownerMerge && !acceptsOwnerMerge(prior, execution.started)) return prior;
				if (prior?.operation === prepareOperation && prior.versionPrMerge !== execution.versionPrMerge) {
					return yield* precondition(
						`${execution.version} of ${execution.stream} is already being prepared with versionPrMerge ${
							prior.versionPrMerge ?? 'from the stream'
						}`,
					);
				}
				if (
					prior?.state === 'awaiting-approval' && prior.approvedBy === undefined
					&& execution.approvedBy === startApprover
				) {
					const started = withoutApprovalRequest({
						...prior,
						approvedBy: execution.approvedBy,
						...(execution.started ? { started: execution.started } : {}),
						...(execution.initiatedBy ? { initiatedBy: execution.initiatedBy } : {}),
					});
					yield* executions.put(started);
					return started;
				}
				if (prior?.operation === releaseOperation && execution.approvedBy === startApprover) {
					// Saving the restarted release ends the stop.
					return yield* restartRelease(prior, execution).pipe(
						Effect.provideService(ResumingExecution, stopped && prior.id),
					);
				}
				if (prior?.operation === prepareOperation && execution.started && retiredStates.includes(prior.state)) {
					return yield* restartPreparation(prior, execution.started);
				}
				if (
					prior?.operation === prepareOperation && execution.started
					&& (!prior.started || (execution.started.force && !prior.started.force))
				) {
					const upgraded = startedPreparation(prior, execution.started);
					yield* executions.put(upgraded);
					yield* restate(prior, upgraded);
					return upgraded;
				}
				if (prior) return prior;
				if (!(yield* storeReleasePlan(execution, false, restore !== undefined, stopped))) {
					yield* supersedePending(execution);
					yield* executions.put(execution);
				}
				return execution;
			});
			const restoreTags = Effect.fnUntraced(function*(
				execution: Execution,
				action: 'retry' | 'redispatch',
				actor: Actor,
			) {
				if (execution.operation !== releaseOperation && !retiredStates.includes(execution.state)) return false;
				const release = (yield* executions.all).find(other =>
					other.operation === releaseOperation && other.state === 'succeeded' && !other.releaseSet
					&& other.stream === execution.stream && other.version === execution.version
					&& [other.sourceSha, releaseTagTarget(other)].includes(execution.sourceSha)
				);
				const record = yield* store.repositories.get(execution.repositoryId);
				const stream = release && record?.configuration?.streams[release.stream];
				if (!release || !record || !stream) return false;
				if (!(yield* refs.tagsToRestore(release, stream.release.workflow?.refs, 'retry'))) return false;
				if (
					execution.operation !== releaseOperation
					&& !(yield* Effect.fromResult(downstreamOperations(stream))).includes(execution.operation)
				) {
					return yield* precondition(
						`The configuration no longer has ${execution.operation}. Retry the release instead.`,
					);
				}
				const request = yield* createExecution(yield* requireReady(record), {
					stream: release.stream,
					operation: releaseOperation,
					trigger: release.trigger,
					sourceSha: release.sourceSha,
					version: release.version,
				});
				if (request.id !== release.id) return false;
				yield* enqueue(
					{
						...request,
						approvedBy: startApprover,
						initiatedBy: actor,
						started: { via: release.started?.via ?? 'dashboard', actor },
						...(action === 'redispatch' ? { currentWorkflow: true } : {}),
					},
					'retry',
				);
				// Starting the release over leaves cancelled operations cancelled, except the one that is retried.
				const retried = yield* executions.get(execution.id);
				if (retried.id !== release.id) {
					yield* executions.put({
						...(retried.state === 'cancelled' ? freshMember(retried, retried.workflow) : retried),
						...(action === 'redispatch' ? { currentWorkflow: true } : {}),
					});
				}
				return true;
			});

			return ExecutionControl.of({
				execution: executions.stored,
				releaseStopped: Effect.fnUntraced(function*(repositoryId, stream, version, head) {
					const holds = yield* storage.get(Keys.releaseStopped, versionScope(repositoryId, stream, version));
					if (holds?.length) return true;
					if (!head) return false;
					// The writer checkpoints the exact SHA before updating the branch. An
					// early push must not create a second, unapproved release for that SHA.
					return (yield* executions.all).some(run =>
						run.stream === stream && run.version === version && run.preparation?.head === head
						&& landsByCommit(run) && run.state !== 'succeeded'
					);
				}),
				preparationVersions: stream =>
					executions.all.pipe(
						Effect.map(all => [
							...new Set(
								all.flatMap(execution =>
									execution.stream === stream && !execution.releaseCancelledBy && execution.state === 'succeeded'
										&& execution.version
										&& execution.preparation?.result
										? [execution.version]
										: []
								),
							),
						]),
					),
				preparationResults: (stream, version) =>
					executions.all.pipe(
						Effect.map(all =>
							all.slice().sort((a, b) => b.createdAt - a.createdAt).flatMap(execution => {
								const result = execution.preparation?.result;
								if (
									!result || execution.stream !== stream || execution.version !== version
									|| execution.state !== 'succeeded'
								) return [];
								// A squash or rebase replaces the PR head, but the preparation ID stays stable.
								const started = execution.started && { ...execution.started, preparationId: execution.id };
								return [{ result, ...(started && { started }) }];
							})
						),
					),
				releaseExecutions: (stream, version) =>
					executions.all.pipe(Effect.map(all =>
						all
							.filter(execution =>
								execution.operation === releaseOperation && execution.stream === stream && execution.version === version
							)
							.sort((left, right) => right.createdAt - left.createdAt)
					)),
				dependentPublications: Effect.fnUntraced(function*(stream: StreamName, version: string) {
					const all = yield* executions.all;
					const completed = all.filter(run =>
						run.operation === releaseOperation && run.stream === stream && run.version === version
						&& run.state === 'succeeded'
					);
					const dependents = all.filter(run =>
						run.operation !== releaseOperation && run.stream === stream && run.version === version
						&& run.state !== 'cancelled' && run.workflow?.publications?.length
						&& completed.some(release =>
							sameReleaseEvent(run, release) && release.releaseSet?.group === run.releaseSet?.group
						)
					);
					const publications: string[] = [];
					for (const run of dependents) {
						const moved = yield* Effect.result(
							gateway.token(run.repository, run.repositoryId, { contents: 'read' }).pipe(
								Effect.flatMap(token => commits.moved(run, token)),
							),
						);
						if (moved._tag === 'Success') {
							if (!moved.success) publications.push(...run.workflow?.publications ?? []);
						} else if (!(moved.failure instanceof WorkflowRefMissing)) {
							yield* logFailure('dependent-publications.failed', moved.failure, { executionId: run.id });
							return { kind: 'unchecked' as const, reason: moved.failure.message };
						}
					}
					return { kind: 'finishable' as const, publications };
				}),
				resumableDependentOperations: Effect.fnUntraced(function*(stream: StreamName) {
					const { latest, stalled, duplicates } = yield* stalledDependentOperations(stream);
					if (!latest || !stalled.length) return { resumable: [], duplicates: [] };
					const token = yield* gateway.token(latest.repository, latest.repositoryId, { contents: 'read' });
					const resumable: ExecutionId[] = [];
					let unchecked: string | undefined;
					for (const run of stalled) {
						const moved = yield* Effect.result(commits.moved(run, token));
						if (moved._tag === 'Failure') {
							yield* logFailure('dependent-operation.resume-failed', moved.failure, { executionId: run.id });
							if (!(moved.failure instanceof WorkflowRefMissing)) unchecked ??= moved.failure.message;
						} else if (!moved.success) resumable.push(run.id);
					}
					return {
						resumable,
						duplicates: duplicates.map(run => run.id),
						...(unchecked === undefined ? {} : { unchecked }),
					};
				}),
				resumeDependentOperations: Effect.fnUntraced(function*(
					stream: StreamName,
					ids: readonly ExecutionId[],
					duplicateIds: readonly ExecutionId[],
				) {
					const { all, latest, stalled, duplicates: unapproved } = yield* stalledDependentOperations(stream);
					const resumed = stalled.filter(run => ids.includes(run.id)).map(run => withoutReason(inState(run, 'ready')));
					if (!latest || !resumed.length) return [];
					const duplicates = unapproved.filter(run => duplicateIds.includes(run.id));
					const superseded = all.filter(run =>
						duplicates.some(duplicate =>
							run.id === duplicate.id
							|| (run.stream === stream && run.version === duplicate.version && sameReleaseEvent(run, duplicate)
								&& statesWaitingForDispatch.includes(run.state))
						)
					).map(run => supersededBy(run, latest.id));
					const now = yield* Clock.currentTimeMillis;
					const [first, ...rest] = [...superseded, ...resumed].map((run): Committed => ({
						entity: 'execution',
						id: run.id,
						repositoryId: run.repositoryId,
						value: identifyExecution({ ...run, updatedAt: now }),
					}));
					if (!first) return [];
					yield* executions.commit([first, ...rest], [yield* planner.reconcileWrite(now)]);
					yield* wake;
					return resumed;
				}),
				reindex: repositoryId => journal.reindex(repositoryId),
				exportJournal: storage.dump,
				openSubscriptionIssue: Effect.fnUntraced(function*(
					repository: string,
					repositoryId: number,
					id: string,
					issue: { title: string; body: string },
				) {
					if (yield* subscriptionIssues.opened(id)) return;
					yield* gateway.ensureIssue(repository, repositoryId, issue);
					yield* subscriptionIssues.markOpened(id);
				}),
				enqueue: execution => enqueue(execution),
				approve: Effect.fnUntraced(
					function*(id: string, commitSha: string, actor: Actor, mode: ApprovalMode) {
						const execution = yield* executions.get(id);
						const reference = yield* Effect.fromResult(matches(commitSha, approvalShaPattern));
						const commit = yield* Effect.fromResult(sha(execution.sourceSha));
						if (
							mode === 'force' && commit === reference && execution.approvedAt !== undefined
							&& statesAfterApproval.includes(execution.state)
						) return execution;
						if (execution.state !== 'awaiting-approval' || !commit.startsWith(reference)) {
							return yield* precondition('This release is not waiting for you to publish that commit');
						}
						return yield* gate.approve(execution, actor, mode);
					},
				),
				approvalReadiness: Effect.fnUntraced(function*(id: string) {
					const execution = yield* executions.get(id);
					if (execution.state !== 'awaiting-approval') {
						return {
							stale: true,
							pending: [],
							failed: [],
							blocked: ['This release is not waiting for you to publish it'],
						};
					}
					const [conflict, incomplete, checks] = yield* Effect.all([
						refs.tagProblem(execution),
						gate.metadataBlocks(execution),
						Effect.result(gate.checks(execution)),
					], { concurrency: 'unbounded' });
					if (conflict) return { pending: [], failed: [], blocked: [`${conflict}. Release a new version.`] };
					if (incomplete.length) return { pending: [], failed: [], blocked: incomplete };
					return { ...yield* Effect.fromResult(checks), blocked: [] };
				}),
				executionProgress: Effect.fnUntraced(function*(id: string) {
					const execution = yield* executions.get(id);
					const [jobs, ledger] = yield* Effect.all([jobsFor(execution), storage.get(Keys.ledger, id)], {
						concurrency: 2,
					});
					return {
						runId: execution.runId,
						jobs: jobs.map(jobProgress),
						packages: ledger?.records.map(record => packageProgress(record, execution.repository)) ?? [],
					} satisfies ExecutionProgress;
				}),
				binaryProgress: Effect.fnUntraced(function*(id: string) {
					const execution = yield* executions.get(id);
					const release = execution.workflow?.setup?.binaries;
					if (!release || !execution.version) return { legs: [], assets: [] };
					const legs = binaryLegs(release, execution.version);
					const jobs = yield* jobsFor(execution);
					const draft = execution.draftRelease;
					const uploaded = new Set(
						draft
							? (yield* readReleaseById(
								gateway,
								execution.repository,
								draft.id,
								yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'write' }),
							))?.assets.map(asset => asset.name) ?? []
							: [],
					);
					return {
						legs: legs.map(leg => {
							const job = jobs.find(entry => entry.name === leg.job);
							const kind = job ? classifyJob(job).kind : 'waiting';
							return {
								build: leg.build,
								target: leg.target,
								job: leg.job,
								state: jobProgressState(kind, job?.status === 'completed'),
								kind,
								...(job ? { status: job.status, conclusion: job.conclusion } : {}),
								...(job?.started_at ? { startedAt: job.started_at } : {}),
								...(job?.completed_at ? { completedAt: job.completed_at } : {}),
							};
						}),
						assets: legs.map(leg => ({
							build: leg.build,
							target: leg.target,
							name: leg.asset,
							uploaded: uploaded.has(leg.asset),
						})),
					} satisfies BinaryProgress;
				}),
				recover: Effect.fnUntraced(
					function*(id: string, action: RecoveryAction, actor: Actor, tagSnapshot?: string) {
						if (action === 'reconcile') yield* executions.releaseQuarantine(id);
						const execution = yield* executions.get(id);
						if (execution.releaseCancelledBy && action === 'reconcile') return yield* precondition(releaseCancelled);
						const takeover = action === 'reconcile' || execution.operation !== releaseOperation
							? undefined
							: (yield* executions.all).find(other =>
								other.id !== execution.id && other.operation === releaseOperation && other.stream === execution.stream
								&& other.version === execution.version && (other.reclaims?.length ?? 0) > 0
								&& !retiredStates.includes(other.state)
							);
						if (takeover) {
							return yield* precondition(
								`Release ${takeover.id} takes over the version tag of ${execution.version}; retry that release instead`,
							);
						}
						if ((action === 'retry' || action === 'redispatch') && (yield* restoreTags(execution, action, actor))) {
							yield* store.audit(actor, `execution.${action}`, id);
							return yield* executions.get(id);
						}
						// A stopped member remains retryable until Cloudflare accepts the restart.
						const stopped = Boolean(execution.releaseCancelledBy);
						// GitHub retries an entire run. Only the stop owned by the selected
						// release can be lifted by this request.
						if (action !== 'reconcile') {
							const owner = stopped ? releaseScope(execution) : undefined;
							if (execution.stopProgress?.phase === 'unconfirmed') {
								return yield* precondition(stopNotice(execution.stopProgress));
							}
							if (action === 'retry' && stopped && (yield* deferOverlappingSet(execution, actor))) {
								return yield* executions.get(id);
							}
							if (yield* executions.releaseStopped(execution, owner)) {
								return yield* precondition(
									'Another release is stopped. Retry the overlapping release set or version first, then retry this run.',
								);
							}
						}
						if (action === 'redispatch' || action === 'redispatch-anyway' || action === 'redispatch-retag') {
							yield* dispatchCurrentWorkflow(execution, action, tagSnapshot);
						} else if (action === 'retry' && canResumeSuccessfulExecution(execution)) {
							// Resume downstream work without publishing a successful stage twice.
							if (stopped) {
								yield* sets.resume(execution);
								yield* executions.put(execution);
								yield* wake;
							}
							if (execution.preparation?.result) yield* writer.autoMerge(execution, execution.preparation.result);
						} else if (action === 'retry') {
							if (!retiredStates.includes(execution.state)) {
								return yield* precondition('Only failed or cancelled executions can be retried');
							}
							if (execution.operation === prepareOperation && !execution.preparation) {
								return yield* precondition('This preparation has no plan; prepare the release from Prepare a release');
							}
							const managed = execution.preparation?._tag === 'Managed';
							if (
								managed || (execution.operation === releaseOperation && !execution.runId && neverDispatched(execution))
							) {
								yield* prepareRetry(execution, sets);
								yield* executions.put(managed ? inState(execution, 'ready') : reopenedForApproval(execution));
								yield* wake;
							} else {
								yield* dispatcher.redispatch(execution, reopened(execution.publications), {
									kind: 'retry-requested',
								});
							}
						} else {
							const released = yield* releases.published(execution);
							const published = released.state === 'failed' && released.runId !== undefined
								? publishedAfterFailure(yield* rechecks.probe(released, false, tagOfRun(released))) ?? released
								: released;
							if (published.state === 'succeeded') yield* storeReleasePlan(published, true);
							if (published !== execution) yield* executions.put(published);
							yield* wake;
						}
						if (!stopped) yield* sets.resume(execution);
						yield* store.audit(actor, `execution.${action}`, id);
						return yield* executions.get(id);
					},
					(work, id, action) =>
						action === 'reconcile'
							? work
							: work.pipe(Effect.provideService(ResumingExecution, id), withWorkflowRecovery),
				),
				cancel: Effect.fnUntraced(function*(id: string, actor: Actor, scope?: 'release' | 'finish') {
					const execution = yield* executions.get(id);
					if (scope === 'finish' && execution.stopProgress?.phase !== 'unconfirmed') return execution;
					if (scope === 'release' || scope === 'finish') return yield* cancelRelease(execution, actor);
					if (execution.state === 'succeeded' || (execution.state === 'cancelled' && !recoverable(execution))) {
						return yield* precondition('Execution has already finished');
					}
					if (execution.runId) {
						const token = yield* gateway.token(execution.repository, execution.repositoryId, {
							contents: 'read',
							actions: 'write',
						});
						const workflowRunCompletedSuccessfully = (run: GitHubWorkflowRun) =>
							run.status === 'completed' && run.conclusion === 'success';
						const executionIsVerifyingPublications = execution.state === 'verifying';
						const run = yield* readWorkflowRunById(gateway, execution.repository, execution.runId, token);
						if (workflowRunCompletedSuccessfully(run) && !executionIsVerifyingPublications) {
							return yield* precondition('Workflow run has already completed successfully; reconcile this execution');
						}
						if (run.status !== 'completed') {
							const cancelled = yield* Effect.result(cancelWorkflowRun(gateway, execution.repository, run.id, token));
							const checked = yield* Effect.result(readWorkflowRunById(gateway, execution.repository, run.id, token));
							const workflowRunSucceededDuringCancellation = checked._tag === 'Success'
								&& workflowRunCompletedSuccessfully(checked.success);
							if (workflowRunSucceededDuringCancellation && !executionIsVerifyingPublications) {
								return yield* precondition('Workflow run has already completed successfully; reconcile this execution');
							}
							if (cancelled._tag === 'Failure' && !workflowRunSucceededDuringCancellation) {
								return yield* cancelled.failure;
							}
						}
					}
					const next = cancelledBy(execution, actor);
					yield* executions.put(next);
					yield* store.audit(actor, 'execution.cancel', id);
					return next;
				}),
				wake,
				runReported: Effect.fnUntraced(function*(runId: number, runAttempt: number) {
					const execution = (yield* executions.all).find(entry => entry.runId === runId);
					if (execution && resumedOnTag(execution, runAttempt)) {
						const publications = reopened(execution.publications);
						yield* executions.put(inState(withoutReason({ ...execution, publications, runAttempt }), 'running'));
					}
					yield* wake;
				}),
			});
		}),
	);
}
