import { Clock, Context, DateTime, Effect, Layer } from 'effect';
import { GitHubReleases } from '@/automation/github-releases.ts';
import { dependenciesPastJobs } from '@/automation/job-gates.ts';
import { PublicationRecheck } from '@/automation/publication-recheck.ts';
import { RefPublication } from '@/automation/ref-publication.ts';
import { ReleaseArchives } from '@/automation/release-archives.ts';
import { ReleaseCommits } from '@/automation/release-commits.ts';
import { ReleaseSets } from '@/automation/release-sets.ts';
import { runJobs } from '@/automation/run-jobs.ts';
import { Automation } from '@/automation/service.ts';
import { wakeUp } from '@/automation/wake-up.ts';
import { runningStates, statesAwaitingTheDispatchedWorkflowRun } from '@/domain/execution-state-groups.ts';
import { recover } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import { logFailure } from '@/domain/problems/failure-log.ts';
import { executionIdInput, titleInput } from '@/domain/workflow-inputs.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import type { GitHubWorkflowRun } from '@/github/resources.ts';
import type { GitHubRunResult } from '@/github/run-state.ts';
import { classifyRun } from '@/github/run-state.ts';
import { GitHubRejection } from '@/github/transport.ts';
import {
	dispatchWorkflowRun,
	listWorkflowDispatchRuns,
	readWorkflowRunById,
	rerunFailedWorkflowRunJobs,
} from '@/github/workflow-run-resources.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { expiresAfter } from '@/kernel/schema/timestamp.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { LedgerStore } from '@/publication/ledger/service.ts';
import { heldByEarlierAttempt, released, runHolder } from '@/publication/ledger.ts';
import {
	confirmCapacityRetry,
	dependenciesReady,
	dispatchingSince,
	expectedRunTitle,
	inState,
	recheckable,
	reopened,
	runTitle,
	settleRun,
	withoutReason,
} from '@/release/domain/execution/execution.ts';
import { resolveInputs } from '@/release/domain/execution/outputs.ts';
import { githubFailureReason } from '@/release/domain/execution/run-labels.ts';
import type { RedispatchCause } from '@/release/domain/execution/transitions.ts';
import { redispatched } from '@/release/domain/execution/transitions.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { sameReleaseEvent } from '@/release/domain/identity-keys.ts';
import { runsOnTag, tagOfRun } from '@/release/domain/release-ref.ts';
import { AlarmPlanner } from '@/release/services/coordinator/alarm-planner.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

const automaticRetries = 3;
const capacityRetries = 6;
const initialCapacityDelay = 60_000;

class ChangelogRefusal extends DomainError {
	constructor(reason: string) {
		const refusal = precondition(reason);
		super({ problem: refusal.problem, message: refusal.message });
	}
}

// Only a new attempt consumes artifacts. Resuming verification needs no inputs.
export const prepareRetry = Effect.fnUntraced(function*(execution: Execution, sets: ReleaseSets['Service']) {
	const now = yield* Clock.currentTimeMillis;
	if (execution.artifacts.some(a => !expiresAfter(a.expiresAt, now))) {
		return yield* precondition('Artifacts expired; use the configured preparation/recovery producer');
	}
	if (execution.releaseCancelledBy) yield* sets.resume(execution);
});

export class Dispatcher extends Context.Service<Dispatcher, {
	readonly dispatch: (
		execution: Execution,
		executions: Execution[],
		active: Execution[],
		busy: Set<string>,
	) => Effect.Effect<void, DomainError>;
	readonly redispatch: (
		execution: Execution,
		publications: Publication[],
		cause: RedispatchCause,
	) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/Dispatcher') {
	static readonly layer = Layer.effect(
		Dispatcher,
		Effect.gen(function*() {
			const { gateway } = yield* Automation;
			const executions = yield* Executions;
			const commits = yield* ReleaseCommits;
			const refs = yield* RefPublication;
			const releases = yield* GitHubReleases;
			const sets = yield* ReleaseSets;
			const archives = yield* ReleaseArchives;
			const ledgers = yield* LedgerStore;
			const planner = yield* AlarmPlanner;
			const recheck = yield* PublicationRecheck;
			const deferCapacityRetry = Effect.fnUntraced(function*(execution: Execution, reason: string, retryAt = 0) {
				const now = yield* Clock.currentTimeMillis;
				const delay = initialCapacityDelay * 2 ** (execution.capacityRetryAttempts?.length ?? 0);
				const notBefore = Math.max(now + delay, retryAt);
				const due = DateTime.formatIso(DateTime.makeUnsafe(notBefore));
				yield* executions.put(
					inState({ ...execution, notBefore, reason: `${reason}. Retrying at ${due}.` }, 'running'),
				);
				yield* planner.requestReconcile(notBefore);
			});
			const requestRedispatch = Effect.fnUntraced(function*(
				execution: Execution,
				publications: Publication[],
				cause: RedispatchCause,
			) {
				const token = yield* gateway.token(execution.repository, execution.repositoryId, {
					contents: 'read',
					actions: 'write',
				});
				const run = execution.runId
					? yield* readWorkflowRunById(gateway, execution.repository, execution.runId, token)
					: null;
				// A newer attempt can start between observing the failure and requesting the rerun.
				if (
					cause.kind === 'automatic-retry'
					&& (run?.run_attempt !== cause.attempt || run.status !== 'completed')
				) {
					yield* wakeUp(sets, planner);
					return;
				}
				if (run && cause.kind === 'retry-requested' && execution.cancelledBy) {
					// Cancellation and completion can cross. Use GitHub's current result
					// before checking whether the ref still permits a new run.
					if (
						!execution.workflow || run.repository.id !== execution.repositoryId
						|| run.path !== workflowPath(execution.workflow.file)
						|| (run.head_sha !== (execution.runHeadSha ?? execution.sourceSha) && !execution.currentWorkflow)
					) {
						return yield* precondition('Run identity changed');
					}
					if (run.status === 'completed' && run.conclusion === 'success') {
						if (execution.releaseCancelledBy) yield* sets.resume(execution);
						const prior = withoutReason({ ...execution, runAttempt: run.run_attempt });
						yield* executions.put(settleRun(prior, classifyRun(run)));
						yield* wakeUp(sets, planner);
						return;
					}
				}
				if (execution.workflow && execution.workflow.file === undefined) {
					if (cause.kind === 'retry-requested') yield* prepareRetry(execution, sets);
					return redispatched(execution, publications, cause, { kind: 'new-run' });
				}
				const resumesCorrection = run !== null && (yield* commits.retryChangelog(execution, run, token));
				if (!resumesCorrection) {
					const moved = yield* commits.moved(execution, token);
					if (
						moved
						&& !(run !== null && run.head_sha === (execution.runHeadSha ?? execution.sourceSha)
							&& (yield* refs.versionTagged(execution)))
					) return yield* precondition(moved);
					const changelog = yield* commits.changelogRepair(execution, token);
					if (changelog.reason) return yield* new ChangelogRefusal(changelog.reason);
					if ((run || execution.supersededRuns?.length || execution.workflowSha) && changelog.edits.length) {
						const paths = changelog.edits.map(edit => edit.path).join(', ');
						return yield* new ChangelogRefusal(
							`The previous workflow ran before the release changelog correction for ${paths}.`,
						);
					}
				}
				if (run !== null && runsOnTag(execution.workflow) && run.conclusion === 'success') {
					return yield* precondition(
						`Workflow run ${run.id} succeeded, so it has no failed jobs to re-run. Fix the reported problem and run all its jobs again on GitHub`,
					);
				}
				if (cause.kind === 'retry-requested') yield* prepareRetry(execution, sets);
				if (
					run !== null
					&& (resumesCorrection || run.head_sha === (execution.runHeadSha ?? execution.sourceSha)
						|| execution.currentWorkflow)
				) {
					const capacity = cause.kind === 'automatic-retry' && execution.github?.kind === 'runner-unassigned';
					// A lost response or interrupted commit must leave evidence of the POST
					// and a deadline before another request can be sent.
					if (capacity) {
						execution = { ...execution, pendingCapacityRetry: run.run_attempt };
						yield* deferCapacityRetry(execution, cause.failure);
					}
					yield* rerunFailedWorkflowRunJobs(gateway, execution.repository, run.id, token);
					return redispatched(capacity ? confirmCapacityRetry(execution) : execution, publications, cause, {
						kind: 'rerun-failed-jobs',
						runAttempt: run.run_attempt,
					});
				}
				return redispatched(execution, publications, cause, { kind: 'new-run' });
			});
			const commitRedispatch = Effect.fnUntraced(function*(next: Execution | undefined) {
				if (!next) return;
				yield* executions.put(next);
				yield* planner.requestReconcile(yield* Clock.currentTimeMillis);
			});
			const retryable = Effect.fnUntraced(function*(
				execution: Execution,
				run: Pick<GitHubWorkflowRun, 'id' | 'run_attempt'>,
				result: GitHubRunResult,
			) {
				// Classify GitHub first: ledger evidence must never override cancellation,
				// action required, a startup failure, or incomplete/unknown job evidence.
				if (!result.retry) return false;
				const ledger = yield* ledgers.get(execution.id);
				if (ledger === undefined) return result.retry === 'runner-unassigned';
				const open = ledger.records.filter(record => record.required && !released(record));
				if (!open.length) return false;
				const holder = runHolder(run.id, run.run_attempt);
				const capacity = result.retry === 'runner-unassigned';
				return open.every(({ status }) => {
					if (status.state === 'planned') return capacity;
					if (status.state !== 'failed-retryable') return false;
					// An unassigned attempt cannot claim the previous attempt's publication.
					return status.holder === holder || (capacity && heldByEarlierAttempt(status.holder, run.id, run.run_attempt));
				});
			});
			const moveAliases = Effect.fnUntraced(function*(execution: Execution) {
				const outcome = yield* Effect.result(refs.moveAliases(execution));
				const current = yield* executions.get(execution.id);
				const attempts = current.attempts + 1;
				if (outcome._tag === 'Success') {
					return yield* executions.put(
						inState(withoutReason({ ...current, attempts, notBefore: undefined }), 'succeeded'),
					);
				}
				const reason = decodeError(outcome.failure);
				if (outcome.failure.problem.code === 'precondition' || attempts > automaticRetries) {
					return yield* executions.put(inState({ ...current, attempts, reason }, 'failed'));
				}
				const notBefore = (yield* Clock.currentTimeMillis) + initialCapacityDelay;
				yield* executions.put(inState({ ...current, attempts, notBefore, reason }, 'ready'));
				yield* planner.requestReconcile(notBefore);
			});
			const dispatch = Effect.fnUntraced(function*(
				execution: Execution,
				all: Execution[],
				active: Execution[],
				busy: Set<string>,
			) {
				const clock = yield* Clock.Clock;
				const workflow = execution.workflow;
				if (!workflow) return yield* precondition('Execution has no runner');
				const { file } = workflow;
				if (execution.archives && (yield* archives.pending(execution))) return;
				const token = yield* gateway.token(execution.repository, execution.repositoryId, {
					contents: 'read',
					actions: 'write',
				});
				if (execution.runId) {
					const runId = execution.runId;
					const run = yield* readWorkflowRunById(gateway, execution.repository, runId, token);
					if (run.repository.id !== execution.repositoryId || run.path !== workflowPath(workflow.file)) {
						return yield* precondition('Run identity changed');
					}
					const runAttempt = run.run_attempt;
					execution = confirmCapacityRetry(execution, runAttempt);
					const capacityAttempts = execution.capacityRetryAttempts ?? [];
					// GitHub can still return the completed attempt after accepting its rerun.
					if (runAttempt < (execution.runAttempt ?? 0) || capacityAttempts.includes(runAttempt)) return;
					const retryAt = execution.github?.kind === 'runner-unassigned' && execution.runAttempt === runAttempt
						? execution.notBefore
						: undefined;
					if (retryAt !== undefined && retryAt > clock.currentTimeMillisUnsafe()) {
						return yield* planner.requestReconcile(retryAt);
					}
					if (
						run.status === 'completed' && execution.state === 'uncertain' && !execution.github
						&& runAttempt <= (execution.runAttempt ?? 0)
						&& !execution.publications.some(recheckable)
					) {
						return;
					}
					const result = classifyRun(
						run,
						run.status === 'completed' ? yield* runJobs(gateway, execution.repository, run, token) : [],
					);
					if (result.observation.completed) {
						const probed = yield* recheck.probe(
							execution,
							result.observation.kind === 'succeeded',
							tagOfRun(execution),
						);
						const limited = probed.publications.flatMap(publication =>
							publication.outcome === 'rate-limited' ? [Date.parse(publication.retryAfter)] : []
						);
						if (
							limited.length && (result.retry || result.observation.kind === 'succeeded'
								|| (!result.jobs.length && ['failed', 'timed-out'].includes(result.observation.kind)))
						) {
							yield* sets.rateLimited(probed, runId, limited);
							return;
						}
						let settled = settleRun(probed, result);
						const capacity = result.retry === 'runner-unassigned';
						const withinBudget = capacity
							? capacityAttempts.length < capacityRetries
							: runAttempt - capacityAttempts.length <= automaticRetries;
						if (settled.state === 'failed' && withinBudget && (yield* retryable(probed, run, result))) {
							const failure = githubFailureReason(result);
							const retry = { ...probed, github: result.observation, runAttempt };
							if (capacity && retryAt === undefined) return yield* deferCapacityRetry(retry, failure);
							const retried = yield* Effect.result(requestRedispatch(
								retry,
								reopened(probed.publications),
								{ kind: 'automatic-retry', attempt: runAttempt, failure },
							));
							// A failed local commit must never overwrite a potentially accepted rerun with a terminal state.
							if (retried._tag === 'Success') return yield* commitRedispatch(retried.success);
							const error = retried.failure;
							if (capacity && error.problem.code === 'upstream') {
								const current = yield* executions.get(execution.id);
								const rejection = error instanceof GitHubRejection;
								const pending = !rejection && current.pendingCapacityRetry === runAttempt;
								return yield* deferCapacityRetry(
									{ ...retry, pendingCapacityRetry: pending ? runAttempt : undefined },
									`${failure}. ${decodeError(error)}`,
									rejection ? error.retryAt : undefined,
								);
							}
							if (capacity || error instanceof ChangelogRefusal) {
								settled = {
									...settled,
									pendingCapacityRetry: undefined,
									reason: `${failure}. Automatic retry blocked. ${decodeError(error)}`,
								};
							}
						}
						const ended = {
							...settled,
							runAttempt: probed.workflow?.refs?.distribution && !probed.refPlan
								? probed.runAttempt
								: runAttempt,
						};
						yield* executions.put(
							yield* releases.published(ended).pipe(
								recover(error =>
									logFailure('execution.recheck-failed', error, { executionId: ended.id }).pipe(Effect.as(ended))
								),
							),
						);
					} else {
						const next = { ...settleRun(execution, result), runAttempt };
						if (
							next.state !== execution.state || next.reason !== execution.reason || runAttempt !== execution.runAttempt
							|| !structurallyEqual(next.github, execution.github)
						) yield* executions.put(next);
					}
					return;
				}
				if (file !== undefined && statesAwaitingTheDispatchedWorkflowRun.includes(execution.state)) {
					const data = yield* listWorkflowDispatchRuns(gateway, execution.repository, file, token);
					const matches = data.workflow_runs.filter(
						(run) =>
							run.display_title === expectedRunTitle(execution)
							&& run.path === workflowPath(workflow.file)
							&& run.head_branch === workflow.ref?.replace(re2(/^refs\/(heads|tags)\//), '')
							&& run.repository.id === execution.repositoryId
							&& !execution.supersededRuns?.includes(run.id),
					);
					const run = matches.length === 1 ? matches[0] : undefined;
					if (run) {
						yield* executions.put(inState({
							...execution,

							runId: run.id,
							runAttempt: run.run_attempt,
							workflowSha: undefined,
						}, 'running'));
					} else {
						yield* executions.put(inState({
							...execution,

							reason: matches.length
								? 'Multiple matching runs require review'
								: 'Dispatch outcome awaiting reconciliation',
						}, 'uncertain'));
					}
					return;
				}
				if (workflow.needsJobs && !dependenciesReady(execution, all)) {
					execution = { ...execution, dependencies: yield* dependenciesPastJobs(gateway, execution, all, token) };
				}
				if (!dependenciesReady(execution, all) || (execution.notBefore ?? 0) > clock.currentTimeMillisUnsafe()) {
					return;
				}
				if (file === undefined) return yield* moveAliases(execution);
				if (busy.has(execution.stream)) {
					const releaseId = execution.releaseSet?.workflowId;
					// Independent operations within one frozen release may run together, and so may an
					// operation and the workflow whose jobs it needs. Others own the stream exclusively.
					const together = (other: Execution) =>
						releaseId
							? other.releaseSet?.workflowId === releaseId
							: workflow.needsJobs?.[other.operation] !== undefined && sameReleaseEvent(other, execution);
					if (
						active.some(other =>
							other.stream === execution.stream && other.id !== execution.id && runningStates.includes(other.state)
							&& !together(other)
						)
					) return;
				}
				const reason = yield* commits.moved(execution, token, { allowChangelogCorrection: true });
				if (reason) {
					yield* executions.put(inState({ ...execution, reason }, 'failed'));
					return;
				}
				const resolved: Execution = { ...execution, resolvedInputs: yield* resolveInputs(execution, all) };
				const draftRelease = resolved.recoveryTag ? resolved.draftRelease : yield* releases.draft(resolved);
				const ready: Execution = draftRelease ? { ...resolved, draftRelease } : resolved;
				if (workflow.releaseAssets?.length) {
					const planned = yield* Effect.result(archives.waiting(ready, all, token));
					if (planned._tag === 'Failure') {
						if (planned.failure.problem.code !== 'precondition') return yield* planned.failure;
						return yield* executions.put(inState({ ...ready, reason: planned.failure.message }, 'failed'));
					}
					if (planned.success) return;
				}
				busy.add(ready.stream);
				yield* executions.put(
					dispatchingSince({ ...ready, attempts: ready.attempts + 1 }, clock.currentTimeMillisUnsafe()),
				);
				const dispatched = yield* Effect.result(dispatchWorkflowRun(gateway, ready.repository, file, token, {
					ref: workflow.ref,
					inputs: {
						...workflow.inputs,
						...(ready.package ? { package: ready.package.id } : {}),
						...(ready.titled ? { [titleInput]: runTitle(ready) } : {}),
						[executionIdInput]: ready.id,
					},
				}));
				if (dispatched._tag === 'Failure') {
					const error = dispatched.failure;
					if (!(error instanceof GitHubRejection)) return yield* error;
					yield* executions.put(inState({
						...ready,
						attempts: ready.attempts + 1,
						notBefore: error.retryAt,
						reason: `Dispatch rejected: ${decodeError(error)}`,
					}, error.retryAt === undefined ? 'failed' : 'ready'));
					return;
				}
				const runId = dispatched.success?.workflow_run_id;
				if (runId) {
					yield* executions.put(inState({ ...ready, attempts: ready.attempts + 1, runId }, 'running'));
				}
			});

			return Dispatcher.of({
				dispatch: (execution, all, active, busy) =>
					dispatch(execution, all, active, busy).pipe(
						recover(error =>
							Effect.gen(function*() {
								const reason = `Beepboop could not continue: ${decodeError(error)}`;
								const current = yield* executions.get(execution.id);
								if (current.reason !== reason) yield* executions.put({ ...current, reason });
							})
						),
					),
				redispatch: (execution, publications, cause) =>
					requestRedispatch(execution, publications, cause).pipe(Effect.flatMap(commitRedispatch)),
			});
		}),
	);
}
