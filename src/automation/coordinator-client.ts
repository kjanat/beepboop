import { Context, Effect, Layer, Schema } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import type { BinaryProgress, ExecutionProgress, PackageTagPage, StreamGates } from '@/contract/views.ts';
import { binaryProgress, executionProgress, packageTagPage, streamGates } from '@/contract/views.ts';
import type { ApprovalReadiness } from '@/domain/approval-readiness.ts';
import { approvalReadinessSchema } from '@/domain/approval-readiness.ts';
import type { Actor } from '@/domain/audit.ts';
import type { ManagerName } from '@/domain/catalog.ts';
import type { ArtifactUpload } from '@/domain/edit-splice.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import type { ExecutionState } from '@/domain/execution-states.ts';
import { executionStates } from '@/domain/execution-states.ts';
import type { Edit } from '@/domain/inventory.ts';
import type { PreparationResult } from '@/domain/preparation-result.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { RpcMode } from '@/domain/problems/rpc.ts';
import { fromRpc } from '@/domain/problems/rpc.ts';
import type {
	ClaimStep,
	LedgerPackage,
	NextStep,
	PublishReport,
	ReportStep,
} from '@/domain/publication-ledger-protocol.ts';
import { claimStep, ledgerPackage, nextStep, reportStep } from '@/domain/publication-ledger-protocol.ts';
import type { RecoveryAction } from '@/domain/recovery-actions.ts';
import type { RefPlan, RefState } from '@/domain/refs.ts';
import type { CheckChoice } from '@/domain/release-gates.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import type { InboxEvent } from '@/github/webhooks.ts';
import { decodeSync, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import {
	automationEventSchema,
	executionSchema,
	preparationOutcomeSchema,
	preparationResultSchema,
	refPlanSchema,
	refStatesSchema,
} from '@/release/adapters/codecs/execution-v1.ts';
import type { DistributionArtifact, DistributionFile } from '@/release/domain/distribution-files.ts';
import type { ApprovalMode } from '@/release/domain/execution/approval-mode.ts';
import type {
	Artifact,
	AutomationEvent,
	DependentPublications,
	Execution,
	PreparationOutcome,
	ResumableDependentOperations,
} from '@/release/domain/execution/types.ts';
import type { ReleaseSetMember } from '@/release/domain/release-set.ts';
import { releaseSetMembersSchema } from '@/release/domain/release-set.ts';
import type { SetupEdit } from '@/setup/types.ts';

export interface CoordinatorRpc {
	execution(id: ExecutionId): Promise<unknown>;
	enqueue(execution: Execution, inferredFromRef?: string): Promise<unknown>;
	register(id: ExecutionId, identity: RunIdentity, deadline: number, signal: AbortSignal): Promise<unknown>;
	reserveUploads(id: ExecutionId, identity: RunIdentity, uploads: ArtifactUpload[]): Promise<unknown>;
	prepared(id: ExecutionId, identity: RunIdentity, edits: Edit[]): Promise<unknown>;
	report(id: ExecutionId, identity: RunIdentity, publications: Publication[], artifacts: Artifact[]): Promise<unknown>;
	promote(identity: RunIdentity, artifact?: DistributionArtifact): Promise<unknown>;
	refs(
		id: ExecutionId,
		identity: RunIdentity,
		suppliedFiles?: DistributionFile[],
		artifact?: DistributionArtifact,
	): Promise<unknown>;
	confirmRefs(id: ExecutionId, identity: RunIdentity, versionTag?: RefState): Promise<unknown>;
	publishRelease(id: ExecutionId, identity: RunIdentity): Promise<unknown>;
	releasePublished(tag: string): Promise<unknown>;
	packagePublished(manager: ManagerName, name: string, version: string): Promise<unknown>;
	publishNext(id: ExecutionId, identity: RunIdentity): Promise<unknown>;
	claimedPackage(id: ExecutionId, identity: RunIdentity, purl: string): Promise<unknown>;
	publishClaim(id: ExecutionId, identity: RunIdentity, purl: string, digest: string): Promise<unknown>;
	publishReport(id: ExecutionId, identity: RunIdentity, report: PublishReport): Promise<unknown>;
	approve(id: ExecutionId, commitSha: string, actor: Actor, mode: ApprovalMode): Promise<unknown>;
	binaryProgress(id: ExecutionId): Promise<unknown>;
	executionProgress(id: ExecutionId): Promise<unknown>;
	approvalReadiness(id: ExecutionId): Promise<unknown>;
	gates(repositoryId: number, stream: StreamName): Promise<unknown>;
	resolveChecks(id: ExecutionId, choice: CheckChoice, actor: Actor): Promise<unknown>;
	recover(id: ExecutionId, action: RecoveryAction, actor: Actor, tagSnapshot?: string): Promise<unknown>;
	cancel(id: ExecutionId, actor: Actor, scope?: 'release' | 'finish'): Promise<unknown>;
	wake(): Promise<unknown>;
	receive(delivery: string, repositoryId: number, event: InboxEvent): Promise<unknown>;
	observeRun(repositoryId: number, runId: number): Promise<unknown>;
	trackRun(repositoryId: number, runId: number): Promise<unknown>;
	setupEdited(edit: Omit<SetupEdit, 'due'>, changed: boolean): Promise<unknown>;
	openSubscriptionIssue(
		repository: string,
		repositoryId: number,
		id: string,
		issue: { title: string; body: string },
	): Promise<unknown>;
	releaseStopped(repositoryId: number, stream: StreamName, version: string, head?: string): Promise<unknown>;
	preparationVersions(stream: StreamName): Promise<unknown>;
	preparationResults(stream: StreamName, version: string): Promise<unknown>;
	releaseExecutions(stream: StreamName, version: string): Promise<unknown>;
	dependentPublications(stream: StreamName, version: string): Promise<unknown>;
	resumableDependentOperations(stream: StreamName): Promise<unknown>;
	resumeDependentOperations(
		repositoryId: number,
		stream: StreamName,
		ids: readonly ExecutionId[],
		duplicateIds: readonly ExecutionId[],
	): Promise<unknown>;
	reclaimable(
		repositoryId: number,
		stream: StreamName,
		version: string,
		primary: string,
		conflicts: RefState[],
		restartId?: ExecutionId,
	): Promise<unknown>;
	packageTags(
		repositoryId: number,
		stream: StreamName,
		apply: boolean,
		after: string | undefined,
		actor: Actor,
	): Promise<unknown>;
	reindex(repositoryId: number): Promise<unknown>;
	releaseEvents(): Promise<unknown>;
	beginReleaseEventDelivery(id: string): Promise<unknown>;
	acknowledgeReleaseEvent(id: string): Promise<unknown>;
	startReleaseSet(preparationId: ExecutionId, target: string): Promise<unknown>;
	releaseOperations(preparationId: ExecutionId, workflowId: string): Promise<unknown>;
	reservePublishSlot(preparationId: ExecutionId, workflowId: string, id: ExecutionId): Promise<unknown>;
	operationDelay(preparationId: ExecutionId, workflowId: string, id: ExecutionId): Promise<unknown>;
	advanceReleaseOperation(preparationId: ExecutionId, workflowId: string, id: ExecutionId): Promise<unknown>;
	releaseWorkflowInterrupted(preparationId: ExecutionId, workflowId: string): Promise<unknown>;
	completeReleaseWorkflow(preparationId: ExecutionId, workflowId: string): Promise<unknown>;
}

const strings = mutableArray(Schema.String);
const executionState = Schema.Literals(executionStates);
const executions = mutableArray(executionSchema);
const resumableDependentOperationsSchema = mutableStruct({
	resumable: mutableArray(executionIdentifier),
	duplicates: mutableArray(executionIdentifier),
	unchecked: Schema.optional(Schema.String),
});
const dependentPublicationsSchema = Schema.Union([
	mutableStruct({ kind: Schema.Literal('finishable'), publications: mutableArray(Schema.String) }),
	mutableStruct({ kind: Schema.Literal('unchecked'), reason: Schema.String }),
]);

export class CoordinatorClient extends Context.Service<CoordinatorClient, {
	readonly execution: (repositoryId: number, id: ExecutionId) => Effect.Effect<Execution | undefined, DomainError>;
	readonly enqueue: (
		repositoryId: number,
		execution: Execution,
		inferredFromRef?: string,
	) => Effect.Effect<Execution, DomainError>;
	readonly register: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		deadline: number,
	) => Effect.Effect<Execution, DomainError>;
	readonly reserveUploads: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		uploads: ArtifactUpload[],
	) => Effect.Effect<void, DomainError>;
	readonly prepared: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		edits: Edit[],
	) => Effect.Effect<PreparationResult, DomainError>;
	readonly report: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		publications: Publication[],
		artifacts: Artifact[],
	) => Effect.Effect<Execution, DomainError>;
	readonly promote: (
		identity: RunIdentity,
		artifact?: DistributionArtifact,
	) => Effect.Effect<RefPlan | null, DomainError>;
	readonly refs: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		suppliedFiles?: DistributionFile[],
		artifact?: DistributionArtifact,
	) => Effect.Effect<RefPlan, DomainError>;
	readonly confirmRefs: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		versionTag?: RefState,
	) => Effect.Effect<RefPlan, DomainError>;
	readonly publishRelease: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
	) => Effect.Effect<Execution, DomainError>;
	readonly releasePublished: (repositoryId: number, tag: string) => Effect.Effect<void, DomainError>;
	readonly packagePublished: (
		repositoryId: number,
		manager: ManagerName,
		name: string,
		version: string,
	) => Effect.Effect<void, DomainError>;
	readonly publishNext: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
	) => Effect.Effect<NextStep, DomainError>;
	readonly claimedPackage: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		purl: string,
	) => Effect.Effect<LedgerPackage, DomainError>;
	readonly publishClaim: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		purl: string,
		digest: string,
	) => Effect.Effect<ClaimStep, DomainError>;
	readonly publishReport: (
		repositoryId: number,
		id: ExecutionId,
		identity: RunIdentity,
		report: PublishReport,
	) => Effect.Effect<ReportStep, DomainError>;
	readonly approve: (
		repositoryId: number,
		id: ExecutionId,
		commitSha: string,
		actor: Actor,
		mode: ApprovalMode,
	) => Effect.Effect<Execution, DomainError>;
	readonly binaryProgress: (repositoryId: number, id: ExecutionId) => Effect.Effect<BinaryProgress, DomainError>;
	readonly executionProgress: (repositoryId: number, id: ExecutionId) => Effect.Effect<ExecutionProgress, DomainError>;
	readonly approvalReadiness: (
		repositoryId: number,
		id: ExecutionId,
	) => Effect.Effect<ApprovalReadiness, DomainError>;
	readonly gates: (repositoryId: number, stream: StreamName) => Effect.Effect<StreamGates, DomainError>;
	readonly resolveChecks: (
		repositoryId: number,
		id: ExecutionId,
		choice: CheckChoice,
		actor: Actor,
	) => Effect.Effect<Execution, DomainError>;
	readonly recover: (
		repositoryId: number,
		id: ExecutionId,
		action: RecoveryAction,
		actor: Actor,
		tagSnapshot?: string,
	) => Effect.Effect<Execution, DomainError>;
	readonly cancel: (
		repositoryId: number,
		id: ExecutionId,
		actor: Actor,
		scope?: 'release' | 'finish',
	) => Effect.Effect<Execution, DomainError>;
	readonly wake: (repositoryId: number) => Effect.Effect<void, DomainError>;
	readonly receive: (repositoryId: number, delivery: string, event: InboxEvent) => Effect.Effect<void, DomainError>;
	readonly observeRun: (repositoryId: number, runId: number) => Effect.Effect<void, DomainError>;
	readonly trackRun: (repositoryId: number, runId: number) => Effect.Effect<void, DomainError>;
	readonly setupEdited: (
		repositoryId: number,
		edit: Omit<SetupEdit, 'due'>,
		changed: boolean,
	) => Effect.Effect<boolean, DomainError>;
	readonly openSubscriptionIssue: (
		repositoryId: number,
		repository: string,
		id: string,
		issue: { title: string; body: string },
	) => Effect.Effect<void, DomainError>;
	readonly releaseStopped: (
		repositoryId: number,
		stream: StreamName,
		version: string,
		head?: string,
	) => Effect.Effect<boolean, DomainError>;
	readonly preparationVersions: (repositoryId: number, stream: StreamName) => Effect.Effect<string[], DomainError>;
	readonly preparationResults: (
		repositoryId: number,
		stream: StreamName,
		version: string,
	) => Effect.Effect<PreparationOutcome[], DomainError>;
	readonly releaseExecutions: (
		repositoryId: number,
		stream: StreamName,
		version: string,
	) => Effect.Effect<Execution[], DomainError>;
	readonly dependentPublications: (
		repositoryId: number,
		stream: StreamName,
		version: string,
	) => Effect.Effect<DependentPublications, DomainError>;
	readonly resumableDependentOperations: (
		repositoryId: number,
		stream: StreamName,
	) => Effect.Effect<ResumableDependentOperations, DomainError>;
	readonly resumeDependentOperations: (
		repositoryId: number,
		stream: StreamName,
		ids: readonly ExecutionId[],
		duplicateIds: readonly ExecutionId[],
	) => Effect.Effect<Execution[], DomainError>;
	readonly reclaimable: (
		repositoryId: number,
		stream: StreamName,
		version: string,
		primary: string,
		conflicts: RefState[],
		restartId?: ExecutionId,
	) => Effect.Effect<RefState[], DomainError>;
	readonly packageTags: (
		repositoryId: number,
		stream: StreamName,
		apply: boolean,
		after: string | undefined,
		actor: Actor,
	) => Effect.Effect<PackageTagPage, DomainError>;
	readonly reindex: (repositoryId: number) => Effect.Effect<number, DomainError>;
	readonly releaseEvents: (repositoryId: number) => Effect.Effect<AutomationEvent[], DomainError>;
	readonly beginReleaseEventDelivery: (
		repositoryId: number,
		id: string,
	) => Effect.Effect<AutomationEvent | undefined, DomainError>;
	readonly acknowledgeReleaseEvent: (repositoryId: number, id: string) => Effect.Effect<void, DomainError>;
	readonly startReleaseSet: (
		repositoryId: number,
		preparationId: ExecutionId,
		target: string,
	) => Effect.Effect<Execution[], DomainError>;
	readonly releaseOperations: (
		repositoryId: number,
		preparationId: ExecutionId,
		workflowId: string,
	) => Effect.Effect<ReleaseSetMember[], DomainError>;
	readonly reservePublishSlot: (
		repositoryId: number,
		preparationId: ExecutionId,
		workflowId: string,
		id: ExecutionId,
	) => Effect.Effect<number, DomainError>;
	readonly operationDelay: (
		repositoryId: number,
		preparationId: ExecutionId,
		workflowId: string,
		id: ExecutionId,
	) => Effect.Effect<number, DomainError>;
	readonly advanceReleaseOperation: (
		repositoryId: number,
		preparationId: ExecutionId,
		workflowId: string,
		id: ExecutionId,
	) => Effect.Effect<ExecutionState, DomainError>;
	readonly releaseWorkflowInterrupted: (
		repositoryId: number,
		preparationId: ExecutionId,
		workflowId: string,
	) => Effect.Effect<void, DomainError>;
	readonly completeReleaseWorkflow: (
		repositoryId: number,
		preparationId: ExecutionId,
		workflowId: string,
	) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/CoordinatorClient') {
	static layer(coordinator: (repositoryId: number) => CoordinatorRpc): Layer.Layer<CoordinatorClient> {
		const invoke =
			(mode: RpcMode) =>
			<S extends Schema.ConstraintDecoder<unknown>>(
				schema: S,
				repositoryId: number,
				rpc: (stub: CoordinatorRpc, signal: AbortSignal) => Promise<unknown>,
			): Effect.Effect<S['Type'], DomainError> =>
				fromRpc(mode, signal => rpc(coordinator(repositoryId), signal)).pipe(
					Effect.filterOrElse(Schema.is(schema), value => fromSync(() => decodeSync(schema, value))),
				);
		const idempotent = invoke('idempotent');
		const once = invoke('once');
		const sendOnce = (
			repositoryId: number,
			rpc: (stub: CoordinatorRpc) => Promise<unknown>,
		): Effect.Effect<void, DomainError> => once(Schema.Undefined, repositoryId, rpc);
		return Layer.succeed(CoordinatorClient, {
			execution: (repositoryId, id) =>
				idempotent(Schema.UndefinedOr(executionSchema), repositoryId, rpc => rpc.execution(id)),
			// Observations reuse the run's execution. Other enqueues can restart a release.
			enqueue: (repositoryId, execution, inferredFromRef) =>
				(execution.trigger.kind === 'observed' ? idempotent : once)(
					executionSchema,
					repositoryId,
					rpc => rpc.enqueue(execution, inferredFromRef),
				),
			register: (repositoryId, id, identity, deadline) =>
				idempotent(executionSchema, repositoryId, (rpc, signal) => rpc.register(id, identity, deadline, signal)),
			reserveUploads: (repositoryId, id, identity, uploads) =>
				idempotent(Schema.Undefined, repositoryId, rpc => rpc.reserveUploads(id, identity, uploads)),
			prepared: (repositoryId, id, identity, edits) =>
				idempotent(preparationResultSchema, repositoryId, rpc => rpc.prepared(id, identity, edits)),
			report: (repositoryId, id, identity, publications, artifacts) =>
				idempotent(executionSchema, repositoryId, rpc => rpc.report(id, identity, publications, artifacts)),
			promote: (identity, artifact) =>
				idempotent(Schema.NullOr(refPlanSchema), identity.repositoryId, rpc => rpc.promote(identity, artifact)),
			refs: (repositoryId, id, identity, suppliedFiles, artifact) =>
				idempotent(refPlanSchema, repositoryId, rpc => rpc.refs(id, identity, suppliedFiles, artifact)),
			confirmRefs: (repositoryId, id, identity, versionTag) =>
				idempotent(refPlanSchema, repositoryId, rpc => rpc.confirmRefs(id, identity, versionTag)),
			publishRelease: (repositoryId, id, identity) =>
				idempotent(executionSchema, repositoryId, rpc => rpc.publishRelease(id, identity)),
			releasePublished: (repositoryId, tag) => sendOnce(repositoryId, rpc => rpc.releasePublished(tag)),
			packagePublished: (repositoryId, manager, name, version) =>
				sendOnce(repositoryId, rpc => rpc.packagePublished(manager, name, version)),
			publishNext: (repositoryId, id, identity) =>
				idempotent(nextStep, repositoryId, rpc => rpc.publishNext(id, identity)),
			claimedPackage: (repositoryId, id, identity, purl) =>
				idempotent(ledgerPackage, repositoryId, rpc => rpc.claimedPackage(id, identity, purl)),
			publishClaim: (repositoryId, id, identity, purl, digest) =>
				idempotent(claimStep, repositoryId, rpc => rpc.publishClaim(id, identity, purl, digest)),
			publishReport: (repositoryId, id, identity, report) =>
				idempotent(reportStep, repositoryId, rpc => rpc.publishReport(id, identity, report)),
			approve: (repositoryId, id, commitSha, actor, mode) =>
				once(executionSchema, repositoryId, rpc => rpc.approve(id, commitSha, actor, mode)),
			binaryProgress: (repositoryId, id) => idempotent(binaryProgress, repositoryId, rpc => rpc.binaryProgress(id)),
			executionProgress: (repositoryId, id) =>
				idempotent(executionProgress, repositoryId, rpc => rpc.executionProgress(id)),
			approvalReadiness: (repositoryId, id) =>
				idempotent(approvalReadinessSchema, repositoryId, rpc => rpc.approvalReadiness(id)),
			gates: (repositoryId, stream) => idempotent(streamGates, repositoryId, rpc => rpc.gates(repositoryId, stream)),
			resolveChecks: (repositoryId, id, choice, actor) =>
				once(executionSchema, repositoryId, rpc => rpc.resolveChecks(id, choice, actor)),
			recover: (repositoryId, id, action, actor, tagSnapshot) =>
				once(executionSchema, repositoryId, rpc => rpc.recover(id, action, actor, tagSnapshot)),
			cancel: (repositoryId, id, actor, scope) =>
				once(executionSchema, repositoryId, rpc => rpc.cancel(id, actor, scope)),
			wake: repositoryId => sendOnce(repositoryId, rpc => rpc.wake()),
			receive: (repositoryId, delivery, event) =>
				idempotent(Schema.Undefined, repositoryId, rpc => rpc.receive(delivery, repositoryId, event)),
			observeRun: (repositoryId, runId) => sendOnce(repositoryId, rpc => rpc.observeRun(repositoryId, runId)),
			trackRun: (repositoryId, runId) => sendOnce(repositoryId, rpc => rpc.trackRun(repositoryId, runId)),
			setupEdited: (repositoryId, edit, changed) =>
				once(Schema.Boolean, repositoryId, rpc => rpc.setupEdited(edit, changed)),
			openSubscriptionIssue: (repositoryId, repository, id, issue) =>
				sendOnce(repositoryId, rpc => rpc.openSubscriptionIssue(repository, repositoryId, id, issue)),
			releaseStopped: (repositoryId, stream, version, head) =>
				idempotent(Schema.Boolean, repositoryId, rpc => rpc.releaseStopped(repositoryId, stream, version, head)),
			preparationVersions: (repositoryId, stream) =>
				idempotent(strings, repositoryId, rpc => rpc.preparationVersions(stream)),
			preparationResults: (repositoryId, stream, version) =>
				idempotent(
					mutableArray(preparationOutcomeSchema),
					repositoryId,
					rpc => rpc.preparationResults(stream, version),
				),
			releaseExecutions: (repositoryId, stream, version) =>
				idempotent(executions, repositoryId, rpc => rpc.releaseExecutions(stream, version)),
			dependentPublications: (repositoryId, stream, version) =>
				idempotent(dependentPublicationsSchema, repositoryId, rpc => rpc.dependentPublications(stream, version)),
			resumableDependentOperations: (repositoryId, stream) =>
				idempotent(resumableDependentOperationsSchema, repositoryId, rpc => rpc.resumableDependentOperations(stream)),
			resumeDependentOperations: (repositoryId, stream, ids, duplicateIds) =>
				once(
					executions,
					repositoryId,
					rpc => rpc.resumeDependentOperations(repositoryId, stream, ids, duplicateIds),
				),
			reclaimable: (repositoryId, stream, version, primary, conflicts, restartId) =>
				idempotent(
					refStatesSchema,
					repositoryId,
					rpc => rpc.reclaimable(repositoryId, stream, version, primary, conflicts, restartId),
				),
			packageTags: (repositoryId, stream, apply, after, actor) =>
				(apply ? once : idempotent)(
					packageTagPage,
					repositoryId,
					rpc => rpc.packageTags(repositoryId, stream, apply, after, actor),
				),
			reindex: repositoryId => once(Schema.Finite, repositoryId, rpc => rpc.reindex(repositoryId)),
			releaseEvents: repositoryId =>
				idempotent(mutableArray(automationEventSchema), repositoryId, rpc => rpc.releaseEvents()),
			beginReleaseEventDelivery: (repositoryId, id) =>
				once(Schema.UndefinedOr(automationEventSchema), repositoryId, rpc => rpc.beginReleaseEventDelivery(id)),
			acknowledgeReleaseEvent: (repositoryId, id) =>
				idempotent(Schema.Undefined, repositoryId, rpc => rpc.acknowledgeReleaseEvent(id)),
			startReleaseSet: (repositoryId, preparationId, target) =>
				idempotent(executions, repositoryId, rpc => rpc.startReleaseSet(preparationId, target)),
			releaseOperations: (repositoryId, preparationId, workflowId) =>
				idempotent(releaseSetMembersSchema, repositoryId, rpc => rpc.releaseOperations(preparationId, workflowId)),
			reservePublishSlot: (repositoryId, preparationId, workflowId, id) =>
				idempotent(Schema.Finite, repositoryId, rpc => rpc.reservePublishSlot(preparationId, workflowId, id)),
			operationDelay: (repositoryId, preparationId, workflowId, id) =>
				idempotent(Schema.Finite, repositoryId, rpc => rpc.operationDelay(preparationId, workflowId, id)),
			advanceReleaseOperation: (repositoryId, preparationId, workflowId, id) =>
				once(executionState, repositoryId, rpc => rpc.advanceReleaseOperation(preparationId, workflowId, id)),
			releaseWorkflowInterrupted: (repositoryId, preparationId, workflowId) =>
				sendOnce(repositoryId, rpc => rpc.releaseWorkflowInterrupted(preparationId, workflowId)),
			completeReleaseWorkflow: (repositoryId, preparationId, workflowId) =>
				sendOnce(repositoryId, rpc => rpc.completeReleaseWorkflow(preparationId, workflowId)),
		});
	}
}
