import { Clock, Context, Effect, Exit, Layer, Scope } from 'effect';
import { preparedSnapshot } from '@/automation/preparation-pull-requests.ts';
import { ReleaseSetWorkflowLauncher } from '@/automation/release-set-workflow-launcher.ts';
import { Automation } from '@/automation/service.ts';
import { recoveryActionLabels } from '@/contract/views.ts';
import { matchesOutput } from '@/domain/compact-edit.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { matchesPackage } from '@/domain/package-identity.ts';
import { sha } from '@/domain/parsing/schema-result.ts';
import { recover } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { logFailure, logRecovered } from '@/domain/problems/failure-log.ts';
import type { Committed } from '@/persistence/durable/journal.ts';
import { PublicationLedger } from '@/publication/ledger/service.ts';
import { PublishPacing, paced } from '@/publication/publish-pace.ts';
import type { ReleaseSetRecord, ReleaseWake } from '@/release/adapters/do/keys.ts';
import { wakeDue } from '@/release/adapters/do/keys.ts';
import { releaseCancelled, releaseScope, releaseSetPreparationId } from '@/release/domain/cancellation.ts';
import { deferredForRateLimit } from '@/release/domain/execution/transitions.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import type { ReleaseSetMember } from '@/release/domain/release-set.ts';
import { compileReleaseSet, releaseSetWorkflowId } from '@/release/domain/release-set.ts';
import { reconcileInterval } from '@/release/services/coordinator/alarm-planner.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';
import { ReleaseSetStore } from '@/release/services/coordinator/release-set-store.ts';

const interruption = `Release coordination interrupted. ${recoveryActionLabels.reconcile}.`;

const WorkflowRecovery = Context.Reference<Scope.Scope | undefined>('beepboop/automation/WorkflowRecovery', {
	defaultValue: () => undefined,
});

export function withWorkflowRecovery<A, E, R>(work: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> {
	return Effect.scopedWith(scope => Effect.provideService(work, WorkflowRecovery, scope));
}

export class ReleaseSets extends Context.Service<ReleaseSets, {
	readonly start: (preparationId: ExecutionId, target: string) => Effect.Effect<Execution[], DomainError>;
	readonly operations: (
		preparationId: ExecutionId,
		workflowId: string,
	) => Effect.Effect<ReleaseSetMember[], DomainError>;
	readonly reserve: (
		preparationId: ExecutionId,
		workflowId: string,
		id: ExecutionId,
	) => Effect.Effect<number, DomainError>;
	readonly delay: (
		preparationId: ExecutionId,
		workflowId: string,
		id: ExecutionId,
	) => Effect.Effect<number, DomainError>;
	readonly advance: <R>(
		preparationId: ExecutionId,
		workflowId: string,
		id: ExecutionId,
		reconcile: (id: string) => Effect.Effect<void, DomainError, R>,
	) => Effect.Effect<Execution['state'], DomainError, R>;
	readonly interrupted: (preparationId: ExecutionId, workflowId: string) => Effect.Effect<void, DomainError>;
	readonly complete: (preparationId: ExecutionId, workflowId: string) => Effect.Effect<void, DomainError>;
	/** Persist wake-ups separately so failed delivery survives Worker restarts. */
	readonly wake: Effect.Effect<void, DomainError>;
	readonly deliver: (now: number) => Effect.Effect<void, DomainError>;
	readonly cancel: (preparationId: ExecutionId) => Effect.Effect<void, DomainError>;
	readonly resume: (execution: Execution) => Effect.Effect<void, DomainError>;
	readonly rateLimited: (
		execution: Execution,
		runId: number,
		limited: readonly number[],
	) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/ReleaseSets') {
	static readonly layer = Layer.effect(
		ReleaseSets,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const sets = yield* ReleaseSetStore;
			const executions = yield* Executions;
			const ledger = yield* PublicationLedger;
			const pacing = yield* PublishPacing;
			const launcher = yield* ReleaseSetWorkflowLauncher;

			const record = sets.get;
			// A queued Workflow step can outlive termination. Check the durable preparation on replay.
			const cancelled = (id: ExecutionId) =>
				executions.stored(id).pipe(
					Effect.map(preparation => preparation?.releaseCancelledBy !== undefined),
				);
			const put = Effect.fnUntraced(function*(preparationId: ExecutionId, value: ReleaseSetRecord) {
				const preparation = yield* executions.get(preparationId);
				yield* executions.commit([
					{ entity: 'release-set', id: preparationId, repositoryId: preparation.repositoryId, value },
				]);
			});
			const operations = Effect.fnUntraced(function*(preparationId: ExecutionId, workflowId: string) {
				const release = yield* record(preparationId);
				if (!release || release.workflowId !== workflowId) {
					return yield* precondition('Release Workflow identity mismatch');
				}
				if (yield* cancelled(preparationId)) return yield* precondition(releaseCancelled);
				return yield* Effect.forEach(
					release.ids,
					id =>
						executions.get(id).pipe(Effect.map((execution): ReleaseSetMember => ({
							id,
							operation: execution.package ? `${execution.operation} ${execution.package.id}` : execution.operation,
							paced: paced(execution.package?.manager),
							dependencies: execution.dependencies.map(dependency => executionIdentifier.make(dependency)),
						}))),
					{ concurrency: 'unbounded' },
				);
			});
			const remaining = Effect.fnUntraced(function*(id: string) {
				const now = yield* Clock.currentTimeMillis;
				return Math.max(0, ((yield* executions.get(id)).notBefore ?? 0) - now);
			});
			const member = Effect.fnUntraced(function*(preparationId: ExecutionId, workflowId: string, id: ExecutionId) {
				const listed = yield* operations(preparationId, workflowId);
				if (!listed.some(operation => operation.id === id)) {
					return yield* precondition('Operation is not in this release');
				}
			});
			const workflowError = Effect.fnUntraced(function*(
				preparationId: ExecutionId,
				workflowId: string,
				error: string | undefined,
			) {
				for (const operation of yield* operations(preparationId, workflowId)) {
					const execution = yield* executions.get(operation.id);
					if (!execution.releaseSet) continue;
					const failed = { ...execution, releaseSet: { ...execution.releaseSet, workflowError: error } };
					yield* executions.commit([
						{ entity: 'execution', id: failed.id, repositoryId: failed.repositoryId, value: failed },
					]);
				}
			});
			const deliverWake = Effect.fnUntraced(function*(
				preparationId: ExecutionId,
				release: ReleaseSetRecord & { workflowId: string },
				wake: ReleaseWake,
			) {
				const workflowId = release.workflowId;
				if (!release.started) {
					const preparation = yield* executions.get(preparationId);
					yield* launcher.create(workflowId, { repositoryId: preparation.repositoryId, preparationId }).pipe(
						// A create response can be lost after Cloudflare accepts the instance.
						Effect.catch(error =>
							launcher.get(workflowId).pipe(
								Effect.flatMap(instance => instance.status),
								Effect.mapError(() => error),
							)
						),
					);
					yield* put(preparationId, { ...release, started: true });
				}
				const instance = yield* launcher.get(workflowId);
				const status = yield* instance.status;
				if (status === 'interrupted') yield* workflowError(preparationId, workflowId, interruption);
				if (status === 'active') {
					const members = wake === true ? undefined : wake.members;
					for (const id of release.ids.filter(id => !members || members.includes(id))) {
						yield* instance.notify(id);
					}
				}
			});

			return ReleaseSets.of({
				start: Effect.fnUntraced(function*(preparationId: ExecutionId, target: string) {
					const now = yield* Clock.currentTimeMillis;
					const preparation = yield* executions.get(preparationId);
					if (preparation.releaseCancelledBy || (yield* executions.releaseStopped(preparation))) {
						return yield* precondition(releaseCancelled);
					}
					if (yield* automation.suspended(preparation.repositoryId)) {
						return yield* precondition('Repository is suspended');
					}
					const prior = yield* record(preparationId);
					if (prior) {
						if (prior.target !== target) return yield* precondition('Release set already targets another revision');
						return yield* Effect.forEach(prior.ids, id => executions.get(id), { concurrency: 'unbounded' });
					}
					const prepared = preparation.preparation;
					const result = prepared?.result;
					if (!prepared || !result) return yield* precondition('Preparation result unavailable');
					const generated = prepared._tag === 'Delegated' ? prepared.edits : undefined;
					const revision = yield* Effect.fromResult(sha(target));
					const { snapshot, workflowBranch } = yield* preparedSnapshot(
						automation.gateway,
						preparation.repository,
						preparation.repositoryId,
						result,
						revision,
						(generated ?? prepared.plan.edits).map(edit => edit.path),
					);
					for (const edit of generated ?? []) {
						if (!matchesOutput(edit, snapshot.files[edit.path])) {
							return yield* precondition(`Generated preparation file changed: ${edit.path}`);
						}
					}
					const members = yield* compileReleaseSet(preparation, snapshot);
					if (workflowBranch) {
						for (const member of members) {
							if (member.workflow) member.workflow = { ...member.workflow, ref: workflowBranch };
						}
					}
					const workflowId = releaseSetWorkflowId(preparationId);
					const compiled = members.map(execution =>
						execution.releaseSet
							? { ...execution, releaseSet: { ...execution.releaseSet, workflowId, operationCount: members.length } }
							: execution
					);
					const value: ReleaseSetRecord = {
						target,
						ids: compiled.map(execution => executionIdentifier.make(execution.id)),
						workflowId,
					};
					const committedMembers = compiled.map((execution): Committed => ({
						entity: 'execution',
						id: execution.id,
						repositoryId: execution.repositoryId,
						value: execution,
					}));
					yield* sets.commitWithWake(
						[
							{ entity: 'release-set', id: preparationId, repositoryId: preparation.repositoryId, value },
							...committedMembers,
						],
						preparationId,
						now,
					);
					return compiled;
				}),
				operations,
				reserve: Effect.fnUntraced(function*(preparationId: ExecutionId, workflowId: string, id: ExecutionId) {
					const listed = yield* operations(preparationId, workflowId);
					const execution = listed.some(operation => operation.id === id) ? yield* executions.get(id) : undefined;
					const target = execution?.package;
					if (!execution || !target || !paced(target.manager)) {
						return yield* precondition('Operation is not a paced publication in this release');
					}
					if (yield* executions.releaseStopped(execution)) return reconcileInterval;
					const { kind, allowedAt } = yield* ledger.reserve(
						execution.repositoryId,
						target.manager,
						pkg => matchesPackage(target.id, pkg),
						execution.id,
						execution.publishKind,
					);
					if (!execution.publishKind || allowedAt > (execution.notBefore ?? 0)) {
						yield* executions.put({
							...execution,
							publishKind: kind,
							notBefore: Math.max(execution.notBefore ?? 0, allowedAt),
						});
					}
					return yield* remaining(id);
				}),
				delay: Effect.fnUntraced(function*(preparationId: ExecutionId, workflowId: string, id: ExecutionId) {
					yield* member(preparationId, workflowId, id);
					return yield* remaining(id);
				}),
				advance: (preparationId, workflowId, id, reconcile) =>
					member(preparationId, workflowId, id).pipe(
						Effect.andThen(reconcile(id)),
						Effect.andThen(executions.get(id)),
						Effect.map(execution => execution.state),
					),
				interrupted: Effect.fnUntraced(function*(preparationId: ExecutionId, workflowId: string) {
					const release = yield* record(preparationId);
					if (release?.workflowId !== workflowId || release.completed || (yield* cancelled(preparationId))) return;
					// Retry reuses the Workflow ID. A callback from its previous attempt
					// must not stamp an active replacement as interrupted. The failing
					// Workflow can itself still be active while it awaits this RPC.
					const status = yield* (yield* launcher.get(workflowId)).status;
					if (status === 'interrupted') return yield* workflowError(preparationId, workflowId, interruption);
					if (status === 'active' && !(yield* sets.wakes).some(wake => wake.preparationId === preparationId)) {
						yield* sets.deferWake(preparationId, {
							members: [],
							due: (yield* Clock.currentTimeMillis) + reconcileInterval,
						});
					}
				}),
				complete: Effect.fnUntraced(function*(preparationId: ExecutionId, workflowId: string) {
					for (const operation of yield* operations(preparationId, workflowId)) {
						if ((yield* executions.get(operation.id)).state !== 'succeeded') {
							return yield* precondition('Release is incomplete');
						}
					}
					const release = yield* record(preparationId);
					if (!release) return yield* precondition('Release set is missing');
					yield* put(preparationId, { ...release, completed: true });
				}),
				wake: Effect.gen(function*() {
					const now = yield* Clock.currentTimeMillis;
					const active: ExecutionId[] = [];
					for (const { preparationId, record: release } of yield* sets.all) {
						if (release.workflowId && !release.completed && !(yield* cancelled(preparationId))) {
							active.push(preparationId);
						}
					}
					yield* sets.wakeAll(active, now);
				}),
				deliver: Effect.fnUntraced(function*(now: number) {
					for (const entry of yield* sets.wakes) {
						const preparationId = entry.preparationId;
						if (entry.kind === 'unreadable') {
							yield* sets.clearWake(preparationId);
							continue;
						}
						const wake = entry.wake;
						if (wakeDue(wake) > now) continue;
						const release = yield* record(preparationId);
						const workflowId = release?.workflowId;
						if (!release || !workflowId || release.completed || (yield* cancelled(preparationId))) {
							yield* sets.clearWake(preparationId);
							continue;
						}
						yield* deliverWake(preparationId, { ...release, workflowId }, wake).pipe(
							Effect.andThen(sets.clearWake(preparationId)),
							recover(error =>
								Effect.gen(function*() {
									yield* sets.deferWake(preparationId, {
										...(wake === true ? {} : wake),
										due: now + reconcileInterval,
									});
									yield* logFailure('release-wake.failed', error, { preparationId });
								})
							),
						);
					}
				}),
				cancel: Effect.fnUntraced(function*(preparationId: ExecutionId) {
					yield* sets.clearWake(preparationId);
					const release = yield* record(preparationId);
					if (!release?.workflowId || release.completed) return;
					// A lost create response does not imply the instance is absent.
					const lookup = yield* Effect.result(launcher.get(release.workflowId));
					if (lookup._tag === 'Failure') {
						if (lookup.failure.problem.code === 'not-found') return;
						return yield* lookup.failure;
					}
					const instance = lookup.success;
					if ((yield* instance.status) === 'active') yield* instance.terminate;
				}),
				resume: Effect.fnUntraced(function*(execution: Execution) {
					let preparationId = releaseSetPreparationId(execution);
					if (!preparationId && execution.releaseStopScope) {
						const owner = (yield* executions.all).find(entry =>
							releaseScope(entry) === execution.releaseStopScope && releaseSetPreparationId(entry)
						);
						if (owner) preparationId = releaseSetPreparationId(owner);
					}
					if (!preparationId || (!execution.releaseCancelledBy && (yield* cancelled(preparationId)))) return;
					if (
						execution.releaseCancelledBy
						&& (yield* executions.releaseStopped(yield* executions.get(preparationId), releaseScope(execution)))
					) {
						return yield* precondition('Another release is stopped. Resume it before retrying this set.');
					}
					const release = yield* record(preparationId);
					const workflowId = release?.workflowId;
					if (!release || !workflowId || release.completed) return;
					// An accepted create can lose both its reply and the fallback lookup.
					const lookup = yield* Effect.result(launcher.get(workflowId));
					if (lookup._tag === 'Failure') {
						if (release.started || lookup.failure.problem.code !== 'not-found') return yield* lookup.failure;
						return yield* sets.wakeAll([preparationId], yield* Clock.currentTimeMillis);
					}
					const instance = lookup.success;
					if ((yield* instance.status) === 'interrupted') {
						const scope = yield* WorkflowRecovery;
						if (scope && execution.releaseCancelledBy) {
							// A restart or journal write can succeed despite a lost reply.
							// Only the durable stop tells us whether to undo this restart.
							const held = cancelled(preparationId);
							yield* Scope.addFinalizerExit(scope, exit =>
								Exit.isSuccess(exit) ? Effect.void : Effect.gen(function*() {
									if ((yield* held) && (yield* instance.status) === 'active') yield* instance.terminate;
								}).pipe(logRecovered('release-workflow.termination-failed', { preparationId, workflowId })));
						}
						yield* instance.restart;
						if (!execution.releaseCancelledBy) yield* workflowError(preparationId, workflowId, undefined);
					}
					if (!release.started) yield* put(preparationId, { ...release, started: true });
				}),
				rateLimited: Effect.fnUntraced(function*(execution: Execution, runId: number, limited: readonly number[]) {
					const until = Math.max(yield* Clock.currentTimeMillis, ...limited);
					yield* pacing.defer(execution.package?.manager, until);
					yield* executions.put(deferredForRateLimit(execution, runId, until));
				}),
			});
		}),
	);
}
