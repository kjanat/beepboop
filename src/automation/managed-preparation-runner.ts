import { Context, Effect, Layer } from 'effect';
import { restoreManagedSources } from '@/automation/preparation-pull-requests.ts';
import { PreparationWriter } from '@/automation/preparation-writer.ts';
import { Automation } from '@/automation/service.ts';
import { recover } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { readDefaultBranch } from '@/github/repositories.ts';
import { inState, preparationFinished, withoutReason } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { landsByCommit, preparationRequest } from '@/release/domain/preparation-request.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

export class ManagedPreparationRunner extends Context.Service<ManagedPreparationRunner, {
	readonly run: (execution: Execution) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/ManagedPreparationRunner') {
	static readonly layer = Layer.effect(
		ManagedPreparationRunner,
		Effect.gen(function*() {
			const { gateway } = yield* Automation;
			const executions = yield* Executions;
			const writer = yield* PreparationWriter;
			return ManagedPreparationRunner.of({
				run: Effect.fnUntraced(function*(execution: Execution) {
					const preparation = execution.preparation;
					if (preparation?._tag !== 'Managed' || execution.workflow) {
						return yield* precondition('Invalid managed preparation execution');
					}
					let current: Execution = execution;
					yield* Effect.gen(function*() {
						if (preparation.result) {
							yield* executions.put(inState(execution, 'succeeded'));
							return;
						}
						if (preparation.plan.requiresPreparation || preparation.plan.sourceSha !== execution.sourceSha) {
							return yield* precondition('Managed preparation plan is not executable');
						}
						// The reviewed edits already identify their sources. Only repository
						// and commit metadata are needed to open or resume preparation.
						const { repository: name, repositoryId: id, sourceSha: sha } = execution;
						const token = yield* gateway.token(name, id, { contents: 'read' });
						const defaultBranch = yield* readDefaultBranch(gateway, name, token);
						const restored = yield* restoreManagedSources(gateway, name, token, preparation);
						const snapshot = { repository: { name, id, defaultBranch }, sha };
						current = inState({ ...execution, preparation: restored, attempts: execution.attempts + 1 }, 'running');
						yield* executions.put(current);
						const submitted = yield* writer.submit(
							preparationRequest(current, restored, snapshot, {
								branch: preparation.branch,
								title: preparation.title,
								body: preparation.body,
								edits: restored.plan.edits,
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
