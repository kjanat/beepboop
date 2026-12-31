import { Effect, Result, Struct } from 'effect';
import type { ManagerName } from '@/domain/catalog.ts';
import { managerNames } from '@/domain/catalog.ts';
import {
	legacyStreamKey,
	previousObservedReleaseWorkflowName,
	previousReleaseStageName,
} from '@/domain/configuration/legacy-names.ts';
import {
	bindingWithRenamedReferences,
	publicationRenames,
	renamedPublicationNeeds,
	renamedReferences,
} from '@/domain/configuration/names.ts';
import type { Configuration } from '@/domain/configuration/schema.ts';
import { configurationValue } from '@/domain/configuration/schema.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { presetRevisionTexts } from '@/domain/preset-revision.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { refPolicyValue, tagForm } from '@/domain/ref-policy.ts';
import {
	observedReleaseWorkflowName,
	observedReleaseWorkflowWithSuffix,
	prepareOperation,
	releaseOperation,
} from '@/domain/release-operation.ts';
import {
	legacyApprovalOfPublishWhen,
	legacyBumpOfVersionLanding,
	legacyTriggersOfExistingTriggers,
	legacyVersioningOfVersionScope,
} from '@/domain/setup-terms.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { versionSourceText } from '@/domain/version-tags.ts';
import { dependencyOrder } from '@/kernel/collections/dependency-order.ts';
import { isRecord } from '@/kernel/collections/records.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { encodeSync, mutableStruct, safeDecode } from '@/kernel/schema/structs.ts';
import type { ExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import { executionTriggerKey, sameExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import type { Execution, ReleasePlan } from '@/release/domain/execution/types.ts';
import { stageEdits } from '@/release/domain/freeze-edits.ts';
import { alreadyPrepared } from '@/release/domain/planning/editors.ts';
import type { PlannedOperation, ReleaseSetPlan } from '@/release/domain/planning/plan.ts';

const identifiedConfiguration = mutableStruct(Struct.omit(configurationValue.fields, ['actionsRevision']));

// Stored execution and plan identities hash the release stage as promote and the adopted release.yml workflow as release.
const releaseStageIdentityName = previousReleaseStageName;
const observedReleaseWorkflowIdentityName = previousObservedReleaseWorkflowName;

function identifiedOperationName(name: string): string {
	if (name === releaseOperation) return releaseStageIdentityName;
	if (name === releaseStageIdentityName) return `workflow:${name}`;
	if (name === observedReleaseWorkflowName) return observedReleaseWorkflowIdentityName;
	return name;
}

function identifiedOperation(operation: string): string {
	const [name = operation, ...packageTarget] = operation.split('#');
	return [identifiedOperationName(name), ...packageTarget].join('#');
}

type OperationNames = Readonly<Record<string, string>>;

function historicalOperationNames(legacyReleaseWorkflow?: string): OperationNames {
	return {
		[releaseOperation]: releaseStageIdentityName,
		[releaseStageIdentityName]: `workflow:${releaseStageIdentityName}`,
		...(legacyReleaseWorkflow ? { [legacyReleaseWorkflow]: observedReleaseWorkflowIdentityName } : {}),
	};
}

function historicalName(name: string, names: OperationNames): string {
	return Object.hasOwn(names, name) ? names[name] ?? name : name;
}

function identifiedWorkflowSetup(setup: unknown): unknown {
	if (!isRecord(setup)) return setup;
	return Object.fromEntries(
		Object.entries(setup).map(([key, value]) =>
			key === 'existingTriggers'
				? ['triggers', Object.entries(legacyTriggersOfExistingTriggers).find(([name]) => name === value)?.[1] ?? value]
				: [key, value]
		),
	);
}

function identifiedBinding(binding: unknown, operations: OperationNames, publications: OperationNames): unknown {
	const renamed = bindingWithRenamedReferences(binding, operations, publications);
	if (!isRecord(renamed)) return renamed;
	return {
		...renamed,
		...('refs' in renamed ? { refs: identifiedRefs(renamed.refs) } : {}),
		...('setup' in renamed ? { setup: identifiedWorkflowSetup(renamed.setup) } : {}),
	};
}

// Stored identities hash the names from before `annotated` became a tag kind.
function identifiedRefs(refs: unknown): unknown {
	const policy = safeDecode(refPolicyValue, refs);
	if (!policy.success) return refs;
	const { annotated } = tagForm(policy.data);
	const { phase, prefix, aliases, kind: _kind, signed = false, promotionJob, ...rest } = policy.data;
	return {
		phase,
		prefix,
		aliases: aliases.map(alias => {
			if (typeof alias === 'string' || alias.kind !== 'annotated' || !alias.signed) return alias;
			const { signed: _signed, ...rest } = alias;
			return { ...rest, kind: 'signed' };
		}),
		...(!annotated && phase === 'version' ? { annotated: false } : {}),
		...(annotated && !signed && phase === 'aliases' ? { annotated: true } : {}),
		...(promotionJob === undefined ? {} : { promotionJob }),
		signed,
		...rest,
	};
}

function identifiedRole(
	key: string,
	value: unknown,
	operations: OperationNames,
	publications: OperationNames,
): unknown {
	if (!isRecord(value)) return value;
	const { workflow, ...role } = value;
	const bound = 'workflow' in value ? { workflow: identifiedBinding(workflow, operations, publications) } : {};
	if (key === releaseOperation) {
		const { publishWhen, ...rest } = role;
		const approval = Object.entries(legacyApprovalOfPublishWhen).find(([name]) => name === publishWhen)?.[1];
		return { ...(approval ? { approval } : {}), ...bound, ...rest };
	}
	const { strategy, versionLands, ...rest } = role;
	const bump = Object.entries(legacyBumpOfVersionLanding).find(([name]) => name === versionLands)?.[1];
	return {
		...(strategy === undefined ? {} : { strategy }),
		version: 'manual',
		...bound,
		...(bump ? { bump } : {}),
		...rest,
	};
}

function identifiedStream(stream: Record<string, unknown>, operations: OperationNames): unknown {
	const publications = publicationRenames(operations);
	return Object.fromEntries(
		Object.entries(stream).filter(([field]) => field !== 'legacyReleaseWorkflow').map(([field, value]) => {
			const key = legacyStreamKey(field) ?? field;
			if (key === prepareOperation || key === releaseOperation) {
				return [historicalName(key, operations), identifiedRole(key, value, operations, publications)];
			}
			if (key === 'versioning') {
				return [key, Object.entries(legacyVersioningOfVersionScope).find(([name]) => name === value)?.[1] ?? value];
			}
			if (key === 'workflows' && isRecord(value)) {
				return [
					key,
					Object.fromEntries(
						Object.entries(value).map(([name, binding]) => [
							historicalName(name, operations),
							identifiedBinding(binding, operations, publications),
						]),
					),
				];
			}
			if (key === 'required') return [key, renamedReferences(value, publications)];
			if (key === 'needs') return [key, renamedPublicationNeeds(value, publications)];
			return [key, value];
		}),
	);
}

export function executionId(
	repositoryId: number,
	stream: StreamName,
	operation: string,
	trigger: ExecutionTrigger,
): Effect.Effect<ExecutionId, DomainError> {
	return identityHash(repositoryId, stream, identifiedOperation(operation), executionTriggerKey(trigger)).pipe(
		Effect.map(id => executionIdentifier.make(id)),
	);
}

export type ReadStoredExecution = (id: ExecutionId) => Effect.Effect<Execution | undefined, DomainError>;

export function resolveObservedExecution(
	read: ReadStoredExecution,
	repositoryId: number,
	stream: StreamName,
	operation: string,
	trigger: Extract<ExecutionTrigger, { kind: 'observed' }>,
): Effect.Effect<{ id: ExecutionId; existing?: Execution }, DomainError> {
	return Effect.gen(function*() {
		const preferred = identifiedOperation(operation);
		// A migrated release workflow may have gained a suffix. Its sibling may own the literal
		// observe-release hash, even though new identities normally hash that name as release.
		const historical = operation === observedReleaseWorkflowName
			? operation
			: observedReleaseWorkflowWithSuffix.test(operation)
			? observedReleaseWorkflowIdentityName
			: undefined;
		const candidates = historical === undefined ? [preferred] : [preferred, historical];
		let available: ExecutionId | undefined;
		for (const name of candidates) {
			const hash = yield* identityHash(repositoryId, stream, name, executionTriggerKey(trigger));
			const id = executionIdentifier.make(hash);
			const existing = yield* read(id);
			if (
				existing?.repositoryId === repositoryId && existing.stream === stream
				&& existing.operation === operation && sameExecutionTrigger(existing.trigger, trigger)
			) return { id, existing };
			// Only reuse the old release hash for a suffixed binding when its record already exists.
			if (!existing && (name === preferred || operation === observedReleaseWorkflowName)) available ??= id;
		}
		if (available === undefined) {
			return yield* precondition(`Execution ID already belongs to another operation: ${operation}`);
		}
		return { id: available };
	});
}

function identityHash(repositoryId: number, scope: string, operation: string, key: string) {
	return fromPromise(() => sha256Hex(JSON.stringify([repositoryId, scope, operation, key])));
}

export function subscriptionIssueId(
	repositoryId: number,
	subscriptionId: string,
	eventId: string,
): Effect.Effect<string, DomainError> {
	return identityHash(repositoryId, subscriptionId, 'issue', `package:${eventId}`);
}

function identifiedReleaseSetOperations(
	operations: readonly PlannedOperation[],
	names: OperationNames,
): PlannedOperation[] {
	const identified = operations.map(operation => ({
		...operation,
		id: historicalName(operation.id, names),
		needs: operation.needs.map(needed => historicalName(needed, names)).sort(),
		inputs: operation.inputs.map(input => ({ ...input, operation: historicalName(input.operation, names) })),
	}));
	if (identified.every((operation, index) => operation.id === operations[index]?.id)) return identified;

	// Planning traverses sorted operation IDs and dependencies. Restore that order as well as the old names.
	const byId = new Map(identified.map(operation => [operation.id, operation]));
	const order = dependencyOrder(
		[...byId.keys()].sort(),
		id => {
			const operation = byId.get(id);
			return operation ? Result.succeed(operation.needs) : Result.fail(undefined);
		},
		() => Result.fail(undefined),
	);
	return Result.match(order, {
		onFailure: () => identified,
		onSuccess: ids => ids.flatMap(id => {
			const operation = byId.get(id);
			return operation ? [operation] : [];
		}),
	});
}

function identifiedPlanDiagnostics(plan: ReleasePlan | ReleaseSetPlan): string[] {
	const alreadyPreparedDiagnostics = new Set(
		('groups' in plan ? plan.groups.map(group => group.version) : [plan.version])
			.map(version => alreadyPrepared(version, plan.sourceSha)),
	);
	return plan.diagnostics.map(diagnostic => {
		switch (diagnostic) {
			case 'Preparation workflow must regenerate lockfiles and generated version carriers before the release':
				return 'Preparation workflow must regenerate lockfiles and generated version carriers before promotion';
			case 'Preparation workflow must regenerate lockfiles before the release':
				return 'Preparation workflow must regenerate lockfiles before promotion';
			default:
				return alreadyPreparedDiagnostics.has(diagnostic)
					? diagnostic.replace('Preparing creates its release', 'Preparing creates its promotion')
					: diagnostic;
		}
	});
}

// Stored codecs can reorder object fields. Keep historical inline identities,
// and canonicalize plans using the new compact edit format across a restart.
function orderedFields(_key: string, value: unknown): unknown {
	return isRecord(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value;
}

export function planIdentity(
	plan: ReleasePlan | ReleaseSetPlan,
	provenance?: Pick<RepositoryRecord, 'configuration' | 'presetShas'>,
	stream: StreamName = defaultStreamName,
): Effect.Effect<string, DomainError> {
	const { _tag: _kind, ...fields } = plan;
	const diagnostics = identifiedPlanDiagnostics(plan);
	const configuration = provenance?.configuration;
	const operations = historicalOperationNames(configuration?.streams[stream]?.legacyReleaseWorkflow);
	const identifiedPlan = 'packages' in fields
		? {
			...fields,
			packages: fields.packages.map(pkg => ({ ...pkg, versionSource: versionSourceText(pkg.versionSource) })),
			diagnostics,
		}
		: { ...fields, operations: identifiedReleaseSetOperations(fields.operations, operations), diagnostics };
	return stageEdits(plan.edits, plan.largeFiles).pipe(
		Effect.flatMap(({ edits }) => fromPromise(() =>
			sha256Hex(JSON.stringify({
				plan: { ...identifiedPlan, edits },
				configuration: configuration && identifiedConfigurationEncoding(configuration),
				presetShas: provenance?.presetShas && presetRevisionTexts(provenance.presetShas),
			}, edits.some(edit => edit.splice) ? orderedFields : undefined))
		)),
	);
}

// A configuration without managers enables all of them. Its stored identities hash the list from before NuGet.
function identifiedManagerList(managers: readonly ManagerName[]): readonly ManagerName[] {
	return managerNames.every((name, index) => managers[index] === name)
		? managers.filter(name => name !== 'nuget')
		: managers;
}

function identifiedConfigurationEncoding(configuration: Configuration): unknown {
	const encoded = encodeSync(identifiedConfiguration, configuration);
	const streams = Object.fromEntries(
		Object.entries(encoded.streams).map(([name, stream]) => [
			name,
			identifiedStream(stream, historicalOperationNames(stream.legacyReleaseWorkflow)),
		]),
	);
	const subscriptions = encoded.subscriptions.map(subscription =>
		'operation' in subscription
			? {
				...subscription,
				operation: historicalName(
					subscription.operation,
					historicalOperationNames(encoded.streams[subscription.stream]?.legacyReleaseWorkflow),
				),
			}
			: subscription
	);
	return Object.fromEntries(
		Object.entries(encoded).map(([key, value]) => [
			key,
			key === 'streams'
				? streams
				: key === 'subscriptions'
				? subscriptions
				: key === 'managers'
				? identifiedManagerList(encoded.managers)
				: value,
		]),
	);
}

export function releaseEventId(
	execution:
		& Pick<Execution, 'repositoryId' | 'stream' | 'configurationSha' | 'sourceSha' | 'releaseSet'>
		& Partial<Pick<Execution, 'trigger' | 'changelogCorrection' | 'releaseEventSourceSha'>>
		& {
			version: string;
		},
): string {
	return `release:${execution.repositoryId}:${execution.stream}:${execution.configurationSha}:${
		releaseEventSource(execution)
	}:${execution.version}${
		execution.releaseSet ? `:${execution.releaseSet.preparationId}:${execution.releaseSet.group}` : ''
	}`;
}

export function observedTagNeedsRelease(execution: Execution): boolean {
	return execution.trigger.kind === 'observed' && execution.workflow?.mode === 'observe'
		&& (execution.refNamespace === 'tags' || execution.recoveryTag !== undefined)
		&& execution.workflow.needs?.includes(releaseOperation) === true;
}

/** A distribution tag starts its workflow on the built commit, while approval stays bound to its source. */
export function releaseTagTarget(parent: Execution): string {
	return parent.refPlan?.distribution?.commit ?? parent.sourceSha;
}

export function managedReleaseForObservedTag(execution: Execution, parent: Execution): boolean {
	return observedTagNeedsRelease(execution) && parent.operation === releaseOperation
		&& parent.trigger.kind !== 'observed' && parent.workflow !== undefined && parent.workflow.mode !== 'observe'
		&& execution.version !== undefined && parent.repositoryId === execution.repositoryId
		&& parent.repository === execution.repository
		&& parent.stream === execution.stream && releaseTagTarget(parent) === execution.sourceSha
		&& parent.version === execution.version;
}

type ReleaseEvent = Pick<
	Execution,
	'repositoryId' | 'trigger' | 'sourceSha' | 'configurationSha' | 'changelogCorrection' | 'releaseEventSourceSha'
>;

export function releaseEventSource(
	event:
		& Pick<ReleaseEvent, 'sourceSha' | 'changelogCorrection' | 'releaseEventSourceSha'>
		& Partial<Pick<ReleaseEvent, 'trigger'>>,
): string {
	// The correction changes what the release publishes, while its declared producers keep their original SHA.
	return event.trigger?.kind === 'release' && event.changelogCorrection?.head === event.sourceSha
		? event.trigger.sourceSha
		: event.releaseEventSourceSha ?? event.sourceSha;
}

export function sameReleaseEvent(left: ReleaseEvent, right: ReleaseEvent): boolean {
	return left.repositoryId === right.repositoryId && sameExecutionTrigger(left.trigger, right.trigger)
		&& releaseEventSource(left) === releaseEventSource(right) && left.configurationSha === right.configurationSha;
}
