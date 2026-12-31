import { Clock, Effect } from 'effect';
import { managerSpec } from '@/domain/catalog.ts';
import { mergeApprover, startApprover } from '@/domain/execution-approvers.ts';
import { retiredStates, stoppedStates } from '@/domain/execution-state-groups.ts';
import type { DiscoveredWorkflow, Package, RepositoryRecord } from '@/domain/inventory.ts';
import {
	matchesPackage,
	matchesPublication,
	packageId,
	parseIdentity,
	publishablePackages,
} from '@/domain/package-identity.ts';
import type { PreparationResult } from '@/domain/preparation-result.ts';
import type { PresetRevisions } from '@/domain/preset-revision.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { RefState } from '@/domain/refs.ts';
import type { GateFinding } from '@/domain/release-gates.ts';
import { currentGateFindings } from '@/domain/release-gates.ts';
import { parseOperation, prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import type { ReadyRepository } from '@/domain/repository.ts';
import { isPrerelease } from '@/domain/semver.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { executionIdInput, titleInput } from '@/domain/workflow-inputs.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { outputsComplete } from '@/release/domain/execution/outputs.ts';
import type { RunOutcome } from '@/release/domain/execution/run-labels.ts';
import { githubFailureReason, githubRunLabel } from '@/release/domain/execution/run-labels.ts';
import type { ExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import { sameExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import type {
	Configuration,
	Execution,
	ExecutionIn,
	ExecutionState,
	PackedCommit,
	PreparationPlan,
	ReleaseReference,
	ReleaseStarted,
	WorkflowBinding,
} from '@/release/domain/execution/types.ts';
import { executionId, releaseEventSource, sameRelease } from '@/release/domain/identity-keys.ts';
import { freezePackageTags, packageTagGroups } from '@/release/domain/package-tags.ts';
import { streamModuleTags } from '@/release/domain/refs.ts';
import { releaseRef, runsOnTag } from '@/release/domain/release-ref.ts';

export interface ExecutionRequest {
	stream: StreamName;
	operation: string;
	trigger: ExecutionTrigger;
	sourceSha: string;
	version?: string | undefined;
	upstreamRelease?: ReleaseReference | undefined;
	perPackage?: boolean;
}

interface ExecutionSource {
	repositoryId: number;
	repository: string;
	defaultBranch: string;
	configuration: Configuration;
	configurationSha: string;
	presetShas: PresetRevisions;
	workflows: readonly DiscoveredWorkflow[];
	packages: readonly Package[];
}

export function createExecution(
	repository: ReadyRepository,
	request: ExecutionRequest,
): Effect.Effect<Execution, DomainError> {
	return executionFrom({
		repositoryId: repository.id,
		repository: repository.name,
		defaultBranch: repository.defaultBranch,
		configuration: repository.configuration,
		configurationSha: repository.sha,
		presetShas: repository.presetShas,
		workflows: repository.inventory.workflows,
		packages: repository.inventory.packages,
	}, request);
}

export function deriveExecution(
	parent: Execution,
	revision: Pick<RepositoryRecord, 'defaultBranch' | 'inventory'>,
	request: ExecutionRequest,
): Effect.Effect<Execution, DomainError> {
	return executionFrom({
		repositoryId: parent.repositoryId,
		repository: parent.repository,
		defaultBranch: revision.defaultBranch,
		configuration: parent.configuration,
		configurationSha: parent.configurationSha,
		presetShas: parent.presetShas,
		workflows: revision.inventory.workflows,
		packages: revision.inventory.packages,
	}, request).pipe(
		Effect.map(execution => {
			if (parent.initiatedBy !== undefined) execution.initiatedBy = parent.initiatedBy;
			const origin = releaseEventSource(parent);
			if (origin !== parent.sourceSha && sameExecutionTrigger(parent.trigger, execution.trigger)) {
				execution.releaseEventSourceSha = origin;
			}
			return execution;
		}),
	);
}

function executionFrom(source: ExecutionSource, request: ExecutionRequest): Effect.Effect<Execution, DomainError> {
	return Effect.gen(function*() {
		const clock = yield* Clock.Clock;

		const { stream: streamName, trigger, version, upstreamRelease } = request;
		const operation = parseOperation(request.operation);
		if (!operation) return yield* precondition(`Unknown operation ${request.operation}`);
		const stream = source.configuration.streams[streamName];
		if (!stream) return yield* precondition('Unknown stream');
		const binding: WorkflowBinding | undefined = operation === prepareOperation
			? stream.prepare.workflow
			: operation === releaseOperation
			? stream.release.workflow
			: stream.workflows[operation];
		if (!binding) return yield* precondition('Operation has no workflow binding');
		if (binding.backfill && trigger.kind !== 'backfill') return yield* precondition('Start backfills in Beepboop');
		if (binding.each === 'package' && request.perPackage !== true) {
			return yield* precondition('Per-package operations run inside a release set');
		}
		const workflow = source.workflows.find((w) => w.file === binding.file);
		if (
			binding.file !== undefined
			&& (!workflow?.events.includes('workflow_dispatch')
				|| !workflow.dispatchInputs.includes(executionIdInput))
		) {
			return yield* precondition(`Workflow needs workflow_dispatch and ${executionIdInput}`);
		}
		const tagsModules = binding.refs?.phase === 'version';
		const absent = tagsModules
			? stream.companionModules?.find(reference => !source.packages.some(pkg => matchesPackage(reference, pkg)))
			: undefined;
		if (absent !== undefined) {
			return yield* precondition(
				`Companion module ${absent} of stream ${streamName} is missing from discovery; refresh discovery or remove it from companionModules`,
			);
		}
		const ref = releaseRef(stream, binding.ref ?? source.defaultBranch, version);
		if (ref === undefined) {
			return yield* precondition(
				version === undefined
					? `${binding.file} runs on ${binding.ref}, but this start has no version`
					: `No tag of ${version} matches ${binding.ref}`,
			);
		}
		const id = yield* executionId(source.repositoryId, streamName, operation, trigger);
		const dependencies = yield* Effect.forEach(
			binding.needs ?? [],
			name => executionId(source.repositoryId, streamName, name, trigger),
			{ concurrency: 'unbounded' },
		);
		const execution: Execution = {
			id,
			repositoryId: source.repositoryId,
			...(upstreamRelease ? { upstreamRelease: structuredClone(upstreamRelease) } : {}),
			repository: source.repository,
			stream: streamName,
			operation,
			trigger,
			configuration: structuredClone(source.configuration),
			configurationSha: source.configurationSha,
			presetShas: { ...source.presetShas },
			sourceSha: request.sourceSha,
			...(version ? { version } : {}),
			state: operation === releaseOperation ? 'awaiting-approval' : 'ready',
			dependencies,
			workflow: { ...binding, ref },
			...(operation === releaseOperation && binding.publications === undefined && stream.packages === undefined
				? { discoveredPublicationIds: publishablePackages(source.packages).map(packageId) }
				: {}),
			...(tagsModules ? { moduleTags: streamModuleTags(source.packages, stream) } : {}),
			...(tagsModules && version && stream.packageTags?.length
				? {
					packageTags: freezePackageTags(
						packageTagGroups(stream.packageTags, binding.refs?.prefix ?? '', source.packages),
						version,
					),
				}
				: {}),
			...(workflow?.dispatchInputs.includes(titleInput) ? { titled: true } : {}),
			attempts: 0,
			publications: [],
			artifacts: [],
			createdAt: clock.currentTimeMillisUnsafe(),
			updatedAt: clock.currentTimeMillisUnsafe(),
		};
		return execution;
	});
}
function withCurrentGateFindings<F extends { reason?: string }>(
	fields: F,
	gateFindings: GateFinding[] | undefined,
): F & { gateFindings?: GateFinding[] } {
	return gateFindings && currentGateFindings({ reason: fields.reason, gateFindings }).length
		? { ...fields, gateFindings }
		: fields;
}
export type UndispatchedState = Exclude<ExecutionState, 'dispatching'>;
export function inState<S extends UndispatchedState>(execution: Execution, state: S): ExecutionIn<S>;
export function inState(execution: Execution, state: UndispatchedState): Execution {
	const { approvalRequest, cancelledBy, dispatchedAt: _dispatchedAt, gateFindings, ...rest } = execution;
	const fields = withCurrentGateFindings(rest, gateFindings);
	if (state === 'awaiting-approval') return { ...fields, state, ...(approvalRequest ? { approvalRequest } : {}) };
	if (state === 'cancelled') return { ...fields, state, ...(cancelledBy === undefined ? {} : { cancelledBy }) };
	return { ...fields, state };
}
export function dispatchingSince(execution: Execution, dispatchedAt: number): ExecutionIn<'dispatching'> {
	const { approvalRequest: _approvalRequest, cancelledBy: _cancelledBy, gateFindings, ...rest } = execution;
	const fields = withCurrentGateFindings(rest, gateFindings);
	return { ...fields, state: 'dispatching', dispatchedAt };
}
export function runTitle(execution: Execution): string {
	const label = execution.operation === prepareOperation
		? 'Prepare'
		: execution.operation === releaseOperation
		? 'Release'
		: execution.operation;
	return [label, execution.package?.id, execution.version, `(${execution.id.slice(0, 8)})`]
		.filter(part => part !== undefined)
		.join(' ');
}
export function expectedRunTitle(execution: Execution): string {
	return execution.titled ? runTitle(execution) : `Release operation ${execution.id}`;
}
export function requiredExecutionPublicationIds(execution: Execution): readonly string[] {
	return execution.workflow?.publications
		?? (execution.operation === releaseOperation
			? (execution.configuration.streams[execution.stream]?.mustPublish ?? [])
			: []);
}
export function unreported(execution: Execution): string[] {
	return requiredExecutionPublicationIds(execution).filter(id =>
		!execution.publications.some(p => matchesPublication(id, p))
	);
}
function requiredPublications(execution: Execution): Publication[] {
	const required = requiredExecutionPublicationIds(execution);
	return execution.publications.filter((p) => p.required || required.some(id => matchesPublication(id, p)));
}
export type CompletionState = 'blocked' | 'verifying' | 'succeeded' | 'failed' | 'cancelled' | 'uncertain';
export function needsRefReceipt(execution: Execution): boolean {
	const policy = execution.workflow?.refs;
	return !!policy && !(policy.phase === 'aliases' && execution.version && isPrerelease(execution.version));
}
export function completion(execution: Execution, runSucceeded: boolean): CompletionState {
	if (!runSucceeded) {
		return requiredPublications(execution).length && completion(execution, true) === 'succeeded'
			? 'succeeded'
			: 'failed';
	}
	const preparation = execution.preparation;
	if (preparation?._tag === 'Managed') return preparation.result ? 'succeeded' : 'blocked';
	if (preparation && !preparation.result) return 'blocked';
	if (!outputsComplete(execution)) return 'blocked';
	if (
		needsRefReceipt(execution)
		&& !execution.publications.some(p => p.id === `refs:${execution.operation}` && p.outcome === 'succeeded')
	) return 'blocked';
	if (unreported(execution).length) return 'blocked';
	const publications = requiredPublications(execution);
	if (publications.some((p) => p.outcome === 'failed')) return 'failed';
	if (publications.some((p) => p.outcome === 'uncertain')) return 'uncertain';
	if (publications.some((p) => p.outcome === 'cancelled')) return 'cancelled';
	const open = publications.filter((p) => p.outcome !== 'succeeded');
	if (!open.length) return 'succeeded';
	return open.every(recheckable) ? 'verifying' : 'blocked';
}
export const runFailedNote = 'The workflow run failed after every required publication succeeded.';
export function settle(execution: Execution, runSucceeded: boolean): ExecutionIn<CompletionState> {
	const state = completion(execution, runSucceeded);
	return !runSucceeded && state === 'succeeded'
		? { ...inState(execution, state), reason: runFailedNote }
		: inState(execution, state);
}
/** A successful rerun response or a newer GitHub attempt confirms the pending request. */
export function confirmCapacityRetry(execution: Execution, runAttempt?: number): Execution {
	const attempt = execution.pendingCapacityRetry;
	if (attempt === undefined || (runAttempt !== undefined && runAttempt <= attempt)) return execution;
	return {
		...execution,
		capacityRetryAttempts: [...(execution.capacityRetryAttempts ?? []), attempt],
		pendingCapacityRetry: undefined,
		notBefore: undefined,
	};
}

/** Settle the publication lifecycle without discarding the provider's outcome. */
export function settleRun(execution: Execution, result: RunOutcome): Execution {
	const prior = execution.github && githubRunLabel(execution.github);
	const { reason: priorReason, ...observed } = { ...execution, github: result.observation };
	// A newer attempt may have started outside Beepboop during the capacity delay.
	if (execution.github?.kind === 'runner-unassigned') delete observed.notBefore;
	const kept = prior && priorReason?.startsWith(prior) ? undefined : priorReason;
	const next: Execution = { ...observed, ...(kept === undefined ? {} : { reason: kept }) };
	if (!result.observation.completed) {
		const running = inState(next, result.observation.kind === 'unknown' ? 'uncertain' : 'running');
		return result.observation.kind === 'running'
			? running
			: { ...running, reason: githubRunLabel(result.observation) };
	}
	const succeeded = result.observation.kind === 'succeeded';
	const settled = settle(next, succeeded);
	const missing = unreported(settled);
	if (settled.state === 'blocked' && succeeded && missing.length) {
		return { ...settled, reason: `The workflow run reported no outcome for ${missing.join(', ')}.` };
	}
	if (settled.state === 'succeeded') {
		if (succeeded) return withoutReason(settled);
		return result.observation.kind === 'failed'
			? settled
			: { ...settled, reason: `${githubRunLabel(result.observation)} after every required publication succeeded.` };
	}
	if (succeeded) return settled;
	const state = result.observation.kind === 'action-required'
		? 'blocked'
		: result.observation.kind === 'unknown'
		? 'uncertain'
		: result.observation.kind === 'cancelled' && !requiredPublications(next).some((p) => p.outcome === 'failed')
		? 'cancelled'
		: settled.state;
	return { ...inState(settled, state), reason: githubFailureReason(result) };
}
export function withoutReason(execution: Execution): Execution {
	const { reason: _reason, ...rest } = execution;
	return rest;
}
export function delegatedPreparation(execution: Execution, plan: PreparationPlan): Execution {
	return { ...execution, preparation: { _tag: 'Delegated', plan } };
}
export function reclaiming(execution: Execution, reclaims: RefState[]): Execution {
	return { ...execution, reclaims };
}
export function approvedByStart(execution: Execution, started: ReleaseStarted): Execution {
	return { ...execution, approvedBy: startApprover, started };
}
export function approvedByMerge(execution: Execution): Execution {
	return { ...execution, approvedBy: mergeApprover };
}
export function withPublications(execution: Execution, publications: Publication[]): Execution {
	return { ...execution, publications };
}
export function preparationCheckpoint(execution: Execution, head: string, packed?: PackedCommit): Execution {
	if (!execution.preparation) return execution;
	const { packed: _previous, ...preparation } = execution.preparation;
	return { ...execution, preparation: { ...preparation, head, ...(packed ? { packed } : {}) } };
}
export function preparationFinished(execution: Execution, result: PreparationResult): Execution {
	return execution.preparation ? { ...execution, preparation: { ...execution.preparation, result } } : execution;
}
// A later discovery can supply missing evidence for the same execution.
// Check this again under the coordinator lock so a concurrent stop wins.
export function acceptsOwnerMerge(prior: Execution, started: ReleaseStarted | undefined): boolean {
	return prior.state === 'awaiting-approval' && prior.approvedBy === undefined && prior.runId === undefined
		&& neverDispatched(prior) && started?.ownerMerge?.mergeSha === prior.sourceSha;
}

export function neverDispatched(execution: Execution): boolean {
	return execution.attempts === 0 && execution.approvedAt === undefined;
}
export function unapprovedRelease(execution: Execution): boolean {
	return execution.operation === releaseOperation && execution.state === 'awaiting-approval'
		&& execution.approvedBy === undefined && neverDispatched(execution);
}
export function reopened(publications: Publication[]): Publication[] {
	return publications.map(publication =>
		publication.outcome === 'succeeded' ? publication : { ...publication, outcome: 'pending' as const }
	);
}
function followsTag(execution: Execution): boolean {
	return execution.version !== undefined && execution.operation !== releaseOperation
		&& (runsOnTag(execution.workflow) || execution.recoveryTag !== undefined);
}

/** A failed workflow of a tag can publish that tag again from the default branch, with a workflow that has been fixed. */
export function publishesFromTag(execution: Execution): boolean {
	return followsTag(execution)
		&& (execution.publications.length > 0 || (execution.workflow?.publications?.length ?? 0) > 0);
}

/** Someone can run the jobs of a tag again on GitHub. That continues the stopped execution, unless it was cancelled. */
export function resumedOnTag(execution: Execution, runAttempt: number): boolean {
	return followsTag(execution) && stoppedStates.includes(execution.state)
		&& !execution.cancelledBy && !execution.releaseCancelledBy && runAttempt > (execution.runAttempt ?? 1);
}

export function currentWorkflowRedispatchable(execution: Execution): boolean {
	return retiredStates.includes(execution.state) && execution.workflow !== undefined
		&& (publishesFromTag(execution)
			|| (!neverDispatched(execution) && execution.workflow.refs?.phase === 'version'));
}
export function recoverable(execution: Execution): boolean {
	return execution.state === 'failed' || (execution.state === 'cancelled' && execution.cancelledBy === undefined);
}
export function publishedAfterFailure(execution: Execution): Execution | undefined {
	if (!recoverable(execution) || execution.runId === undefined) return undefined;
	const settled = execution.github?.completed
		? settleRun(execution, { observation: execution.github, jobs: [] })
		: settle(execution, false);
	return settled.state === 'succeeded' ? settled : undefined;
}
export function rechecked(execution: Execution): Execution {
	const published = publishedAfterFailure(execution);
	if (published) return published;
	return execution.state === 'cancelled' && recoverable(execution)
			&& requiredPublications(execution).some((p) => p.outcome === 'failed')
		? inState(execution, 'failed')
		: execution;
}
export function recheckable(publication: Publication): boolean {
	return managerSpec(publication.manager).verifiable
		&& ['pending', 'uncertain'].includes(publication.outcome);
}
/** The packages of a finished run that its registries do not show, or show in another form. */
export function missingOnRegistry(execution: Execution): Publication[] {
	if (execution.releaseCancelledBy) return [];
	if (execution.state === 'verifying') return execution.publications.filter(recheckable);
	if (execution.state !== 'succeeded') return [];
	return (execution.awaited ?? []).filter(({ outcome }) => outcome !== 'succeeded');
}
/** When a run got its outcome. The checks of a registry do not count, because each one updates the run. */
export function endedAt(run: Pick<Execution, 'state' | 'updatedAt' | 'awaitingSince'>): number {
	return retiredStates.includes(run.state) ? run.updatedAt : run.awaitingSince ?? run.updatedAt;
}
export function verifiableCancellation(publication: Publication): boolean {
	return publication.outcome === 'cancelled' && managerSpec(publication.manager).verifiable;
}
export function recheckedPublication(prior: Publication, checked: Publication): Publication {
	return prior.outcome === 'cancelled' && !['succeeded', 'failed'].includes(checked.outcome) ? prior : checked;
}
export function mergePublications(
	prior: Publication[],
	incoming: Publication[],
): Effect.Effect<Publication[], DomainError> {
	return Effect.gen(function*() {
		const key = (p: Publication) => p.id.startsWith('pkg:') || p.id === `${p.manager}:${p.name}` ? packageId(p) : p.id;
		const result = new Map(prior.map((p) => [key(p), p]));
		for (const publication of incoming) {
			const old = result.get(key(publication));
			if (
				old
				&& (old.manager !== publication.manager
					|| old.name !== publication.name
					|| old.version !== publication.version
					|| (old.digest && publication.digest && old.digest !== publication.digest))
			) {
				return yield* precondition('Publication identity changed');
			}
			if (old?.outcome === 'succeeded' && publication.outcome !== 'succeeded') continue;
			result.set(key(publication), { ...publication, required: old?.required || publication.required });
		}
		return [...result.values()];
	});
}

export function validatePublicationIdentity(
	execution: Execution,
	publication: Publication,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const identity = yield* Effect.fromResult(parseIdentity(publication, execution.repository)).pipe(
			Effect.mapError(toDomainError),
		);
		if (!matchesPackage(publication.id, { ...publication, identity })) {
			return yield* precondition('Publication ID does not match its manager and package identity');
		}
		if (
			execution.version && managerSpec(publication.manager).versionPolicy === 'equals-execution'
			&& publication.version !== execution.version
		) {
			return yield* precondition('Publication version does not match the execution');
		}
	});
}

/** An execution can continue after a dependency that succeeded, or whose needed jobs have passed. */
export function dependencyReady(execution: Execution, dependency: Execution): boolean {
	return dependency.state === 'succeeded' || execution.jobsPassed?.includes(dependency.id) === true;
}

export function dependenciesReady(execution: Execution, candidates: Execution[]): boolean {
	return execution.dependencies.every(id =>
		candidates.some(dependency =>
			dependency.id === id && dependencyReady(execution, dependency)
			&& sameRelease(execution, dependency)
		)
	);
}
