import { Clock, Context, Effect, Layer } from 'effect';
import { GitHubReleases } from '@/automation/github-releases.ts';
import { PublicationRecheck } from '@/automation/publication-recheck.ts';
import { RefPublication } from '@/automation/ref-publication.ts';
import { ReleaseCommits } from '@/automation/release-commits.ts';
import { ReleaseSets } from '@/automation/release-sets.ts';
import { runJobs } from '@/automation/run-jobs.ts';
import { Automation } from '@/automation/service.ts';
import { wakeUp } from '@/automation/wake-up.ts';
import { beepboopActor } from '@/domain/audit.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { runningStates, statesAwaitingTheDispatchedWorkflowRun } from '@/domain/execution-state-groups.ts';
import type { Edit } from '@/domain/inventory.ts';
import { recover } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import { logFailure } from '@/domain/problems/failure-log.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { requireReady } from '@/domain/repository.ts';
import { executionIdInput, titleInput } from '@/domain/workflow-inputs.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { compareCommits } from '@/github/commit-resources.ts';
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
import { released, runHolder } from '@/publication/ledger.ts';
import {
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
import { createManagedPreparation } from '@/release/domain/managed.ts';
import { AlarmPlanner } from '@/release/services/coordinator/alarm-planner.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

const automaticRetries = 3;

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
	readonly repairMovedChangelog: (
		execution: Execution,
		source: string,
		token: string,
	) => Effect.Effect<ExecutionId | undefined, DomainError>;
}>()('beepboop/automation/Dispatcher') {
	static readonly layer = Layer.effect(
		Dispatcher,
		Effect.gen(function*() {
			const { gateway, store } = yield* Automation;
			const executions = yield* Executions;
			const commits = yield* ReleaseCommits;
			const refs = yield* RefPublication;
			const releases = yield* GitHubReleases;
			const sets = yield* ReleaseSets;
			const ledgers = yield* LedgerStore;
			const planner = yield* AlarmPlanner;
			const recheck = yield* PublicationRecheck;
			const prepareChangelogRepair = Effect.fnUntraced(function*(
				execution: Execution,
				sourceSha: string,
				repair: { readonly edits: Edit[]; readonly invalid?: true },
				expectedBranch?: string,
			) {
				if (
					repair.invalid || !repair.edits.length || execution.operation !== releaseOperation || execution.releaseSet
					|| !execution.version
				) return undefined;
				if (execution.releaseCancelledBy || (yield* executions.releaseStopped(execution))) return undefined;
				const current = yield* store.repositories.get(execution.repositoryId);
				if (
					!current || (current.sha !== sourceSha && (!expectedBranch || current.sha !== execution.sourceSha))
					|| (expectedBranch && current.defaultBranch !== expectedBranch)
					|| !structurallyEqual(
						current.configuration?.streams[execution.stream],
						execution.configuration.streams[execution.stream],
					)
				) return undefined;
				const repository = yield* requireReady(current);
				const preparation = yield* createManagedPreparation(
					{ ...repository, sha: sourceSha },
					execution.stream,
					{
						_tag: 'Release',
						sourceSha,
						version: execution.version,
						edits: repair.edits,
						diagnostics: [],
						packages: [],
						requiresPreparation: false,
					},
					{ via: 'changelog-repair', actor: execution.started?.actor ?? execution.initiatedBy ?? beepboopActor },
				);
				const prior = yield* executions.stored(preparation.id);
				const now = yield* Clock.currentTimeMillis;
				const retired = inState({
					...execution,
					changelogPreparationId: preparation.id,
					reason: 'Changelog reconciliation queued',
					updatedAt: now,
				}, 'cancelled');
				yield* executions.commit(
					[
						{ entity: 'execution', id: retired.id, repositoryId: retired.repositoryId, value: retired },
						...prior
							? []
							: [{
								entity: 'execution' as const,
								id: preparation.id,
								repositoryId: preparation.repositoryId,
								value: preparation,
							}],
					],
					[yield* planner.reconcileWrite(now)],
				);
				return preparation.id;
			});
			const repairMovedChangelog = Effect.fnUntraced(function*(execution: Execution, source: string, token: string) {
				if (
					execution.trigger.kind !== 'release' || execution.operation !== releaseOperation || execution.releaseSet
					|| !execution.version || execution.recoveryTag || execution.attempts !== 1 || execution.workflowSha
					|| execution.artifacts.length
					|| execution.publications.some(publication => publication.outcome === 'succeeded')
				) return undefined;
				const rules = execution.configuration.streams[execution.stream]?.versionFiles;
				if (!rules?.some(rule => rule.format === 'keep-a-changelog')) return undefined;
				const head = yield* commits.head(execution, token);
				if (!head || head.tag || head.sha !== source) return undefined;
				const comparison = yield* compareCommits(gateway, execution.repository, execution.sourceSha, source, token);
				if (
					comparison.status !== 'ahead' || !comparison.files.length || comparison.files.length >= 300
					|| comparison.files.some(file =>
						file.previous_filename !== undefined
						|| !rules.some(rule => rule.format === 'keep-a-changelog' && rule.path === file.filename)
					)
				) return undefined;
				const repair = yield* commits.changelogRepair({ ...execution, sourceSha: source }, token);
				if (!comparison.files.every(file => repair.edits.some(edit => edit.path === file.filename))) return undefined;
				return yield* prepareChangelogRepair(execution, source, repair, head.ref);
			});

			const redispatch = Effect.fnUntraced(function*(
				execution: Execution,
				publications: Publication[],
				cause: RedispatchCause,
			) {
				const clock = yield* Clock.Clock;
				const token = yield* gateway.token(execution.repository, execution.repositoryId, {
					contents: 'read',
					actions: 'write',
				});
				const run = execution.runId
					? yield* readWorkflowRunById(gateway, execution.repository, execution.runId, token)
					: null;
				if (run && cause.kind === 'retry-requested' && execution.cancelledBy) {
					// Cancellation and completion can cross. Use GitHub's current result
					// before checking whether the ref still permits a new run.
					if (
						!execution.workflow || run.repository.id !== execution.repositoryId
						|| run.path !== workflowPath(execution.workflow.file)
						|| (run.head_sha !== execution.sourceSha && !execution.currentWorkflow)
					) {
						return yield* precondition('Run identity changed');
					}
					if (run.status === 'completed' && run.conclusion === 'success') {
						if (execution.releaseCancelledBy) yield* sets.resume(execution);
						const prior = withoutReason({ ...execution, runAttempt: run.run_attempt });
						yield* executions.put(settleRun(prior, classifyRun(run)));
						return yield* wakeUp(sets, planner);
					}
				}
				const moved = yield* commits.moved(
					execution,
					token,
					typeof run?.head_branch === 'string' ? run.head_branch : undefined,
				);
				if (
					moved
					&& !(run !== null && run.head_sha === execution.sourceSha && (yield* refs.versionTagged(execution)))
				) return yield* precondition(moved);
				const changelog = yield* commits.changelogRepair(execution, token);
				if (changelog.reason) return yield* new ChangelogRefusal(changelog.reason);
				if (run !== null && execution.trigger.kind === 'observed' && run.conclusion === 'success') {
					return yield* precondition(
						`Workflow run ${run.id} succeeded, so it has no failed jobs to re-run. Fix the reported problem and re-run the workflow on GitHub`,
					);
				}
				if (cause.kind === 'retry-requested') yield* prepareRetry(execution, sets);
				if (run !== null && (run.head_sha === execution.sourceSha || execution.currentWorkflow)) {
					yield* rerunFailedWorkflowRunJobs(gateway, execution.repository, run.id, token);
					yield* executions.put(
						redispatched(execution, publications, cause, {
							kind: 'rerun-failed-jobs',
							runAttempt: run.run_attempt,
						}),
					);
				} else {
					yield* executions.put(redispatched(execution, publications, cause, { kind: 'new-run' }));
				}
				yield* planner.requestReconcile(clock.currentTimeMillisUnsafe());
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
				return open.every(record =>
					(record.status.state === 'failed-retryable' && record.status.holder === holder)
					|| (result.retry === 'runner-unassigned' && record.status.state === 'planned')
				);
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
						const probed = yield* recheck.probe(execution);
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
						if (
							settled.state === 'failed' && runAttempt <= automaticRetries
							&& (yield* retryable(probed, run, result))
						) {
							const retried = yield* Effect.result(redispatch(
								{ ...probed, runAttempt },
								reopened(probed.publications),
								{ kind: 'automatic-retry', attempt: runAttempt, failure: githubFailureReason(result) },
							));
							if (retried._tag === 'Success') return;
							if (retried.failure instanceof ChangelogRefusal) {
								settled = {
									...settled,
									reason: `${githubFailureReason(result)}. Automatic retry blocked. ${decodeError(retried.failure)}`,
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
				if (statesAwaitingTheDispatchedWorkflowRun.includes(execution.state)) {
					const data = yield* listWorkflowDispatchRuns(gateway, execution.repository, workflow.file, token);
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
				if (!dependenciesReady(execution, all) || (execution.notBefore ?? 0) > clock.currentTimeMillisUnsafe()) {
					return;
				}
				if (busy.has(execution.stream)) {
					const releaseId = execution.releaseSet?.workflowId;
					// Independent operations within one frozen release may run together.
					// Other releases and legacy executions still own the stream exclusively.
					if (
						!releaseId || active.some(other =>
							other.stream === execution.stream
							&& runningStates.includes(other.state)
							&& other.releaseSet?.workflowId !== releaseId
						)
					) return;
				}
				const reason = yield* commits.moved(execution, token);
				if (reason) {
					yield* executions.put(inState({ ...execution, reason }, 'failed'));
					return;
				}
				const repair = yield* commits.changelogRepair(execution, token);
				if (repair.reason) {
					if (!(yield* prepareChangelogRepair(execution, execution.sourceSha, repair))) {
						yield* executions.put(inState({ ...execution, reason: repair.reason }, 'failed'));
					}
					return;
				}
				const resolved: Execution = { ...execution, resolvedInputs: yield* resolveInputs(execution, all) };
				const draftRelease = resolved.recoveryTag ? resolved.draftRelease : yield* releases.draft(resolved);
				const ready: Execution = draftRelease ? { ...resolved, draftRelease } : resolved;
				busy.add(ready.stream);
				yield* executions.put(
					dispatchingSince({ ...ready, attempts: ready.attempts + 1 }, clock.currentTimeMillisUnsafe()),
				);
				const dispatched = yield* Effect.result(dispatchWorkflowRun(gateway, ready.repository, workflow.file, token, {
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
				repairMovedChangelog,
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
				redispatch,
			});
		}),
	);
}
