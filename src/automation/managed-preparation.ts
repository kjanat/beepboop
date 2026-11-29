import { Context, Effect, Layer } from 'effect';
import { PreparationWriter } from '@/automation/preparation-writer.ts';
import { Automation } from '@/automation/service.ts';
import { repositorySnapshot } from '@/discovery/snapshot/repository-snapshot.ts';
import { recover } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { inState, preparationFinished, withoutReason } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { landsByCommit, preparationRequest } from '@/release/domain/preparation-request.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

export class ManagedPreparation extends Context.Service<ManagedPreparation, {
	readonly run: (execution: Execution) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/ManagedPreparation') {
	static readonly layer = Layer.effect(
		ManagedPreparation,
		Effect.gen(function*() {
			const { gateway } = yield* Automation;
			const executions = yield* Executions;
			const writer = yield* PreparationWriter;
			return ManagedPreparation.of({
				run: Effect.fnUntraced(function*(execution: Execution) {
					const operation = execution.preparation;
					if (operation?._tag !== 'Managed' || execution.workflow) {
						return yield* precondition('Invalid managed preparation execution');
					}
					let current: Execution = execution;
					yield* Effect.gen(function*() {
						if (operation.result) {
							yield* executions.put(inState(execution, 'succeeded'));
							return;
						}
						if (operation.plan.requiresPreparation || operation.plan.sourceSha !== execution.sourceSha) {
							return yield* precondition('Managed preparation plan is not executable');
						}
						const snapshot = yield* repositorySnapshot(
							gateway,
							execution.repository,
							execution.repositoryId,
							execution.sourceSha,
							operation.plan.edits.map(edit => edit.path),
						);
						current = inState({ ...execution, attempts: execution.attempts + 1 }, 'running');
						yield* executions.put(current);
						const submitted = yield* writer.submit(
							preparationRequest(current, operation, snapshot, {
								branch: operation.branch,
								title: operation.title,
								body: operation.body,
								edits: operation.plan.edits,
							}),
						);
						current = withoutReason(
							inState(preparationFinished(submitted.execution, submitted.result), 'succeeded'),
						);
						yield* executions.put(current);
					}).pipe(
						recover(error =>
							Effect.gen(function*() {
								const checkpointed = (yield* executions.stored(current.id)) ?? current;
								yield* executions.put(inState(
									{ ...checkpointed, reason: decodeError(error) },
									landsByCommit(checkpointed) && error.problem.code === 'precondition' ? 'failed' : 'uncertain',
								));
							})
						),
					);
				}),
			});
		}),
	);
}
