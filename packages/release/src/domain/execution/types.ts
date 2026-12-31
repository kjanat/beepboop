import type { ApprovalCheck } from '@/domain/approval-readiness.ts';
import type { Actor, AuditAction } from '@/domain/audit.ts';
import type { AutomationEventKind } from '@/domain/automation-events.ts';
import type { ManagerName } from '@/domain/catalog.ts';
import type { Configuration, WorkflowBinding } from '@/domain/configuration/schema.ts';
import type { ArtifactUpload } from '@/domain/edit-splice.ts';
import type { ExecutionApprover } from '@/domain/execution-approvers.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import type { ExecutionState } from '@/domain/execution-states.ts';
import type { GitHubRunState } from '@/domain/github-run-state.ts';
import type { Edit, Package } from '@/domain/inventory.ts';
import type { OwnerMerge, PreparationResult } from '@/domain/preparation-result.ts';
import type { PresetRevisions } from '@/domain/preset-revision.ts';
import type { ModuleTag, RefPlan, RefState } from '@/domain/refs.ts';
import type { GateFinding, GateSkip } from '@/domain/release-gates.ts';
import type { Operation } from '@/domain/release-operation.ts';
import type { ReleaseStartedOrigin } from '@/domain/release-start.ts';
import type { ReleaseStopProgress } from '@/domain/release-stop.ts';
import type { VersionPrMerge } from '@/domain/setup-terms.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import type { PublishKind } from '@/publication/domain/publish-kinds.ts';
import type { ResolvedInput } from '@/release/domain/execution/outputs.ts';
import type { ExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import type { SnapshotBudget } from '@/release/domain/freeze-edits.ts';
import type { FrozenPackageTag } from '@/release/domain/package-tags.ts';
import type { LockfilePreparation } from '@/release/domain/planning/lockfiles.ts';
import type { ReleaseSetPlan } from '@/release/domain/planning/plan.ts';

export type { Configuration, Stream, Subscription, WorkflowBinding } from '@/domain/configuration/schema.ts';
export interface ReleasePlan extends SnapshotBudget {
	_tag: 'Release';
	lockfiles?: string[];
	lockfilePreparation?: LockfilePreparation;
	version: string;
	sourceSha: string;
	edits: Edit[];
	packages: Package[];
	diagnostics: string[];
	requiresPreparation: boolean;
}
export interface PackageTarget {
	id: string;
	manager: ManagerName;
}
export interface Artifact {
	id: number;
	runId: number;
	name: string;
	digest: string;
	expiresAt: string;
}
export interface ArchiveCheck {
	producer: ExecutionId;
	package: string;
	version: string;
	digest: string;
	name: string;
	releaseId: number;
	deadline: number;
	nextCheck?: number;
	observation?: string;
	receipt?: { assetId: number; digest: string; size: number };
}
export type { ExecutionState };
export type RefNamespace = 'heads' | 'tags';
export interface ReleaseReference {
	group?: string;
	id: string;
	repository: { id: number; name: string };
	stream: StreamName;
	commit: string;
	version: string;
	tag?: string;
	releaseId?: number;
	artifacts: Artifact[];
	publications: Publication[];
}
export interface AutomationEvent {
	occurredAt?: number;
	id: string;
	source: string;
	event: AutomationEventKind;
	version?: string;
	workflow?: string;
	release?: ReleaseReference;
}
export type SubscriptionDelivery = {
	id: string;
	eventId: string;
	repositoryId: number;
} & ({ execution: Execution } | { issue: { title: string; body: string } });
export interface PreparationOutcome {
	result: PreparationResult;
	started?: ReleaseStarted;
}
export type PreparationPlan = ReleasePlan | ReleaseSetPlan;
export interface PackedCommit {
	readonly author: string;
	readonly message: string;
}
interface PreparationProgress {
	/** Older Contents readers stripped one leading UTF-8 BOM from inline sources. */
	byteExact?: true;
	packed?: PackedCommit;
	head?: string;
	result?: PreparationResult;
}
export type ManagedPreparation = PreparationProgress & {
	_tag: 'Managed';
	plan: PreparationPlan;
	branch: string;
	title: string;
	body: string;
};
export type DelegatedPreparation = PreparationProgress & {
	_tag: 'Delegated';
	plan: PreparationPlan;
	uploads?: ArtifactUpload[];
	edits?: Edit[];
};
export type Preparation = ManagedPreparation | DelegatedPreparation;
export interface ReleaseStarted {
	preparationId?: ExecutionId;
	ownerMerge?: OwnerMerge;
	via: ReleaseStartedOrigin;
	actor: Actor;
	force?: true;
}
export interface ResumableDependentOperations {
	resumable: ExecutionId[];
	duplicates: ExecutionId[];
	unchecked?: string;
}
export type DependentPublications =
	| { kind: 'finishable'; publications: string[] }
	| { kind: 'unchecked'; reason: string };
export interface ExecutionCommonFields {
	releaseCancelledBy?: Actor;
	releaseStopScope?: string;
	stopProgress?: ReleaseStopProgress;
	preparation?: Preparation;
	changelogPreparationId?: ExecutionId;
	releaseSet?: {
		preparationId: ExecutionId;
		group: string;
		mustPublish: string[];
		workflowId?: string;
		operationCount?: number;
		workflowError?: string;
	};
	resolvedInputs?: ResolvedInput[];
	refPlan?: RefPlan;
	confirmedTagOid?: string;
	reclaims?: RefState[];
	tagMoves?: RefState[];
	/** What the plan before a tag repair could publish. None of it may be public when a tag moves. */
	earlierDestinations?: string[];
	discoveredPublicationIds?: string[];
	moduleTags?: ModuleTag[];
	packageTags?: FrozenPackageTag[];
	upstreamRelease?: ReleaseReference;
	release?: ReleaseReference;
	id: ExecutionId;
	repositoryId: number;
	repository: string;
	stream: StreamName;
	operation: Operation;
	trigger: ExecutionTrigger;
	configuration: Configuration;
	configurationSha: string;
	presetShas: PresetRevisions;
	sourceSha: string;
	workflowSha?: string;
	runHeadSha?: string;
	checkoutSha?: string;
	releaseEventSourceSha?: string;
	changelogCorrection?: { base: string; head: string; pullRequestBranch?: string };
	helperShas?: string[];
	/** When Beepboop began to ask the registries for the packages that are still missing. */
	awaitingSince?: number;
	/** Packages of this release that another workflow publishes. */
	awaited?: Publication[];
	version?: string;
	dependencies: ExecutionId[];
	/** Dependencies whose needed jobs have passed. Their workflows may still run or have failed on another job. */
	jobsPassed?: ExecutionId[];
	workflow?: WorkflowBinding & { ref: string };
	runId?: number;
	runAttempt?: number;
	/** Attempts of this GitHub run retried because no runner was assigned. */
	capacityRetryAttempts?: number[];
	/** Failed attempt whose rerun request may have reached GitHub. */
	pendingCapacityRetry?: number;
	github?: GitHubRunState;
	attempts: number;
	initiatedBy?: Actor;
	package?: PackageTarget;
	publishKind?: PublishKind;
	notBefore?: number;
	supersededRuns?: number[];
	currentWorkflow?: boolean;
	recoveryTag?: string;
	draftRelease?: { id: number; tag: string; tagOid?: string };
	archives?: ArchiveCheck[];
	titled?: boolean;
	approvedBy?: ExecutionApprover;
	started?: ReleaseStarted;
	skippedGates?: GateSkip[];
	gateFindings?: GateFinding[];
	waitedChecks?: ApprovalCheck[];
	reruns?: { id: number; attempt: number }[];
	versionPrMerge?: VersionPrMerge;
	approvedAt?: number;
	publications: Publication[];
	artifacts: Artifact[];
	createdAt: number;
	updatedAt: number;
	reason?: string;
}

export interface ApprovalRequest {
	actor: Actor;
	sourceSha: string;
}
interface StateBoundFields {
	approvalRequest: ApprovalRequest;
	cancelledBy: Actor;
	dispatchedAt: number;
}
type NoStateFields = Record<never, never>;
interface StateSpecificFields {
	pending: NoStateFields;
	'awaiting-approval': { approvalRequest?: ApprovalRequest };
	blocked: NoStateFields;
	ready: NoStateFields;
	dispatching: { dispatchedAt: number };
	running: NoStateFields;
	verifying: NoStateFields;
	succeeded: NoStateFields;
	failed: NoStateFields;
	cancelled: { cancelledBy?: Actor };
	uncertain: NoStateFields;
}
export type ExecutionIn<S extends ExecutionState> = S extends ExecutionState ?
		& ExecutionCommonFields
		& { state: S }
		& StateSpecificFields[S]
		& { [K in Exclude<keyof StateBoundFields, keyof StateSpecificFields[S]>]?: never }
	: never;
export type Execution = ExecutionIn<ExecutionState>;

export interface ActivityEntry {
	id: string;
	actor: Actor;
	action: AuditAction;
	target: string;
	createdAt: number;
}
