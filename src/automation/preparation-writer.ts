import { Context, Effect, Layer, Match, Ref } from 'effect';
import {
	commitVersion,
	prepareAutoMerge,
	pullRequest,
	resumePreparation,
} from '@/automation/preparation-pull-requests.ts';
import { Automation } from '@/automation/service.ts';
import type { PreparationResult } from '@/domain/preparation-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { logRecovered } from '@/domain/problems/failure-log.ts';
import { retryTransient } from '@/kernel/http/retry.ts';
import { preparationCheckpoint, preparationFinished } from '@/release/domain/execution/execution.ts';
import type { Execution, PackedCommit } from '@/release/domain/execution/types.ts';
import { pendingAutoMerge } from '@/release/domain/execution-facts.ts';
import type { PreparationRequest } from '@/release/domain/preparation-request.ts';
import { Background } from '@/release/services/coordinator/background.ts';
import { CoordinatorLock } from '@/release/services/coordinator/coordinator-lock.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

export interface PreparationSubmission {
	readonly result: PreparationResult;
	readonly execution: Execution;
}

export class PreparationWriter extends Context.Service<PreparationWriter, {
	readonly autoMerge: (execution: Execution, result: PreparationResult) => Effect.Effect<void>;
	readonly submit: (request: PreparationRequest) => Effect.Effect<PreparationSubmission, DomainError>;
}>()('beepboop/automation/PreparationWriter') {
	static readonly layer = Layer.effect(
		PreparationWriter,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const { gateway } = automation;
			const executions = yield* Executions;
			const lock = yield* CoordinatorLock;
			const background = yield* Background;
			const autoMerge = (execution: Execution, result: PreparationResult) => {
				const pending = pendingAutoMerge(execution, result);
				if (!pending) return Effect.void;
				return background.fork(
					Effect.gen(function*() {
						if (yield* executions.releaseStopped(execution)) return;
						const { submit } = yield* prepareAutoMerge(
							gateway,
							execution.repository,
							execution.repositoryId,
							result.url,
							pending.method,
							'version PR',
						);
						// Read the PR outside the lock. Serialize the final check, mutation and
						// result with Cancel release and any competing Retry.
						yield* lock.serialized(Effect.gen(function*() {
							const current = yield* executions.get(execution.id);
							const next = pendingAutoMerge(current);
							if (
								current.releaseCancelledBy || next?.method !== pending.method
								|| next.result.head !== result.head || next.result.url !== result.url
								|| (yield* executions.releaseStopped(current))
							) return;
							const autoMerge = yield* submit;
							yield* executions.put(preparationFinished(current, { ...next.result, autoMerge }));
						}));
					}).pipe(
						retryTransient<DomainError>({
							attempts: 3,
							delay: 1000,
							while: error => error.problem.code === 'upstream',
						}),
						logRecovered('preparation.auto-merge-failed', { executionId: execution.id, url: result.url }),
					),
				);
			};
			const opened = ({ url, head }: { url: string; head: string }): PreparationResult => ({
				kind: 'pull-request',
				url,
				head,
			});
			const write = (request: PreparationRequest): Effect.Effect<PreparationSubmission, DomainError> =>
				Effect.gen(function*() {
					const latest = yield* Ref.make(request.execution);
					const readArtifact = automation.artifacts(request.execution.repositoryId, request.execution.id).bytes;
					const checkpoint = (head: string, packed?: PackedCommit) =>
						Ref.updateAndGet(latest, execution => preparationCheckpoint(execution, head, packed)).pipe(
							Effect.flatMap(executions.put),
						);
					const result = yield* Match.valueTags(request, {
						CommitVersion: ({ snapshot, message, edits, head }) =>
							commitVersion(gateway, snapshot, message, edits, head, checkpoint, undefined, readArtifact),
						ResumePullRequest: ({ snapshot, branch, title, body, head }) =>
							resumePreparation(gateway, snapshot, branch, title, body, head).pipe(Effect.map(opened)),
						OpenPullRequest: ({ snapshot, branch, title, body, edits, coAuthored }) =>
							pullRequest(gateway, {
								snapshot,
								branch,
								title,
								body,
								edits,
								readArtifact,
								checkpoint,
								coAuthored,
								createdAt: request.execution.createdAt,
								packedHead: request.preparation.head,
								packed: request.preparation.packed,
							}).pipe(
								Effect.map(opened),
							),
					});
					return { result, execution: yield* Ref.get(latest) };
				});
			return PreparationWriter.of({
				autoMerge,
				submit: request =>
					write(request).pipe(Effect.tap(submission => autoMerge(request.execution, submission.result))),
			});
		}),
	);
}
