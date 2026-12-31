import { Array as Arr, Effect, Equal } from 'effect';
import type { AutomationService } from '@/automation/service.ts';
import { routes } from '@/contract/routes.ts';
import { githubSecretWriter } from '@/credentials/adapters/github/secret-writer.ts';
import { coversWorkflow, missingRuntimeGrantPrefix } from '@/credentials/grant.ts';
import type { CredentialEndpoints } from '@/credentials/http/credentials.ts';
import {
	deliverCredentialSecrets,
	deliverCredentials,
	grantCredential,
	grantRegistry,
	grantWorkflow,
	listCredentials,
	renameCredential,
	replaceCredential,
	revealCredential,
	revokeGrant,
} from '@/credentials/http/credentials.ts';
import { triageCredentialAlias, triageEvents, triageOperation, triageRefusal } from '@/credentials/triage.ts';
import { observeMode, operations, runners } from '@/domain/configuration/schema.ts';
import type { WorkflowRuntimeGrant } from '@/domain/credential-grants.ts';
import type { CredentialRequest } from '@/domain/credential-policy.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { qualifiedRefName } from '@/domain/git-ref-names.ts';
import type { Inventory } from '@/domain/inventory.ts';
import { publishablePackages } from '@/domain/package-identity.ts';
import { forbidden, invalid, precondition } from '@/domain/problems/domain-error.ts';
import { logRecovered } from '@/domain/problems/failure-log.ts';
import { matchesRef } from '@/domain/ref-pattern.ts';
import { isLegacyReleaseWorkflow, releaseOperation } from '@/domain/release-operation.ts';
import { readiness, requireReady } from '@/domain/repository.ts';
import { streamEntries } from '@/domain/stream-name.ts';
import { workflowRef } from '@/domain/workflow-path.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import { checkUnpublishedPackage, unpublishedPackage } from '@/publication/registries/trusted-publisher.ts';
import type { WorkflowContext } from '@/server/handlers/kit.ts';
import {
	admin,
	checkSuspension,
	elevated,
	enrolledWorkflow,
	readyRepository,
	verifiedWorkflow,
} from '@/server/handlers/kit.ts';
import { boundExecution } from '@/server/handlers/release/workflow.ts';

const wakeForWorkflowGrant = Effect.fnUntraced(function*(service: AutomationService, grant: WorkflowRuntimeGrant) {
	if (grant.repositoryId !== null) {
		const repository = yield* service.store.repositories.get(grant.repositoryId);
		if (repository && readiness(repository).kind === 'ready') yield* service.coordinators.wake(grant.repositoryId);
		return;
	}
	const waiting = yield* service.store.awaitingApprovalMentioning(grant.alias);
	const candidates = waiting.flatMap(execution => {
		const stream = execution.configuration.streams[execution.stream];
		if (!stream?.credentials.includes(grant.alias)) return [];
		const prefix = missingRuntimeGrantPrefix(stream.release.workflow?.file ?? execution.workflow?.file);
		if (
			!execution.reason?.startsWith(prefix) || !execution.reason.slice(prefix.length).split(', ').includes(grant.alias)
		) return [];
		return [...runners(stream).values()].filter(binding => binding.mode !== observeMode).map(binding => ({
			repositoryId: execution.repositoryId,
			file: binding.file,
			ref: binding.ref,
		}));
	});
	const grouped = Arr.groupBy(candidates, binding => String(binding.repositoryId));
	yield* Effect.forEach(Object.values(grouped), bindings => {
		const { repositoryId } = bindings[0];
		return Effect.gen(function*() {
			const repository = yield* service.store.repositories.get(repositoryId);
			if (!repository || readiness(repository).kind !== 'ready') return;
			const matches = bindings.some(({ file, ref }) =>
				coversWorkflow(grant, repository.name, file, qualifiedRefName(ref ?? repository.defaultBranch))
			);
			if (matches) yield* service.coordinators.wake(repositoryId);
		}).pipe(logRecovered('workflow-grant.wake.failed', { repositoryId, grantId: grant.id }));
	}, { concurrency: ioConcurrency, discard: true });
});

function endpoints(service: AutomationService): CredentialEndpoints {
	return {
		gateway: service.gateway,
		credentials: service.credentials,
		checkUnpublished: (manager, name) => checkUnpublishedPackage(manager, name, service.dependencies.transport),
		grants: service.grants,
		deliveries: service.secretDeliveries,
		vault: service.vault(),
		writer: githubSecretWriter(service.gateway),
		readyRepository: id => readyRepository(service, id, 'Repository is not enrolled'),
		wake: repositoryId => service.coordinators.wake(repositoryId),
		wakeForWorkflowGrant: grant => wakeForWorkflowGrant(service, grant),
	};
}

function publishingAccess(inventory: Inventory, selected: readonly string[] | undefined): CredentialRequest[] {
	const requests: CredentialRequest[] = [];
	for (const pkg of publishablePackages(inventory.packages, selected)) {
		if (pkg.manager === 'npm' || pkg.manager === 'cargo') {
			requests.push({ ecosystem: pkg.manager, access: 'write', package: pkg.name });
		}
	}
	return requests;
}

// An execution freezes the package selection. Without one, use the signed workflow
// and ref to identify a publishing operation, or let standalone grants define access.
const publicationAccess = Effect.fnUntraced(function*(context: WorkflowContext, executionId?: ExecutionId) {
	const { service, identity } = context;
	if (executionId !== undefined) {
		const enrolled = yield* enrolledWorkflow(context);
		const execution = yield* boundExecution(enrolled, executionId);
		const { configuration, stream, workflow, operation } = execution;
		const selected = execution.package ? [execution.package.id] : workflow?.publications;
		// Only unbound requests may fall back to standalone registry grants.
		if (!selected && operation !== releaseOperation && !isLegacyReleaseWorkflow(operation)) return [];
		const { enrollment } = enrolled;
		// Presets can change the enabled managers without changing the repository commit.
		const canReuseInventory = enrollment.sha === execution.sourceSha
			&& Equal.equals(enrollment.configuration?.managers, configuration.managers);
		const inventory = canReuseInventory ? enrollment.inventory : yield* service.inventoryAt(execution);
		return publishingAccess(
			inventory,
			selected ?? configuration.streams[stream]?.packages ?? execution.discoveredPublicationIds,
		);
	}
	const record = yield* service.store.repositories.get(identity.repositoryId);
	if (!record) return;
	const state = readiness(record);
	if (state.kind === 'suspended') return yield* forbidden('Repository has been suspended');
	if (state.kind !== 'ready') return;
	const { configuration, defaultBranch } = state.repository;
	const matches = [];
	for (const [, stream] of streamEntries(configuration.streams)) {
		for (const [operation, binding] of operations(stream)) {
			const ref = binding.ref ?? defaultBranch;
			if (
				identity.workflowRef !== workflowRef(identity.repository, binding.file, identity.ref)
				|| !matchesRef(binding.mode === observeMode ? ref : qualifiedRefName(ref), identity.ref)
			) continue;
			if (binding.publications || operation === releaseOperation || isLegacyReleaseWorkflow(operation)) {
				matches.push(binding.publications ?? stream.packages);
			}
		}
	}
	if (!matches.length) return;
	if (matches.length > 1) {
		return yield* precondition(
			'Multiple publishing operations match this workflow. Run actions/begin first to select the execution.',
		);
	}
	const inventory = record.sha === identity.sha ? record.inventory : yield* service.inventoryAt({
		repository: identity.repository,
		repositoryId: identity.repositoryId,
		sourceSha: identity.sha,
		configuration,
	});
	return publishingAccess(inventory, matches[0]);
});

export const credentialEndpoints = {
	credentialsList: admin(routes.credentialsList, (_, { service }) => listCredentials(endpoints(service))),
	credentialsReplace: admin(
		routes.credentialsReplace,
		(input, { service, adminActor }) => replaceCredential(endpoints(service), input, adminActor),
	),
	credentialsRename: elevated(
		routes.credentialsRename,
		(input, { service, adminActor }) => renameCredential(endpoints(service), input, adminActor),
	),
	credentialsReveal: elevated(
		routes.credentialsReveal,
		(input, { service, adminActor }) => revealCredential(endpoints(service), input.alias, adminActor),
	),
	credentialsDeliverSecrets: elevated(
		routes.credentialsDeliverSecrets,
		(input, { service, adminActor }) => deliverCredentialSecrets(endpoints(service), input.alias, adminActor),
	),
	credentialsGrantRegistry: elevated(
		routes.credentialsGrantRegistry,
		(input, { service, adminActor }) => grantRegistry(endpoints(service), input.target, adminActor),
	),
	credentialsGrantWorkflow: elevated(
		routes.credentialsGrantWorkflow,
		(input, { service, adminActor }) => grantWorkflow(endpoints(service), input, adminActor),
	),
	credentialsGrant: elevated(
		routes.credentialsGrant,
		(input, { service, adminActor }) => grantCredential(endpoints(service), input, adminActor),
	),
	grantsRevoke: elevated(
		routes.grantsRevoke,
		(input, { service, adminActor }) => revokeGrant(endpoints(service), input.grantId, adminActor),
	),
	workflowCredentials: verifiedWorkflow(routes.workflowCredentials, (input, context) =>
		Effect.gen(function*() {
			const { service, identity } = context;
			if (input.registryToken && input.purl === undefined) {
				return yield* invalid('Request a registry token only for a claimed package');
			}
			if (input.auth) {
				if (input.aliases.length || input.registry || input.purl !== undefined) {
					return yield* invalid('Request automatic authentication separately from specific credentials');
				}
				const publications = yield* publicationAccess(context, input.executionId);
				return yield* service.vault().auth(identity, publications, input.ecosystem);
			}
			if (input.ecosystem) return yield* invalid('A publisher requires automatic authentication');
			if (input.registry && (input.executionId !== undefined || input.aliases.length || input.purl !== undefined)) {
				return yield* invalid('Request registry access separately from aliases and release credentials');
			}
			if (input.executionId === undefined) {
				if (input.purl !== undefined) return yield* invalid('Package credentials require an execution');
				yield* checkSuspension(context);
				const vault = service.vault();
				if (input.registry) {
					const token = yield* vault.registry(input.registry, identity);
					return { token };
				}
				if (!input.aliases.length) return yield* invalid('Request at least one credential');
				const values = yield* vault.workflow(input.aliases, identity);
				if (!values) return yield* forbidden('Credential grant denied');
				return values;
			}
			const execution = yield* boundExecution(yield* enrolledWorkflow(context), input.executionId);
			if (input.purl !== undefined) {
				if (input.aliases.length) return yield* precondition('Request package access separately from aliases');
				const pkg = yield* service.coordinators.claimedPackage(
					identity.repositoryId,
					input.executionId,
					identity,
					input.purl,
				);
				const values: Record<string, string> = {};
				if (pkg.manager === 'npm' || pkg.manager === 'cargo') {
					const token = yield* service.vault().publication(
						{ manager: pkg.manager, id: pkg.id, name: pkg.name },
						{ stream: execution.stream, operation: execution.operation },
						identity,
						input.registryToken === true,
						unpublishedPackage(pkg.manager, pkg.name, service.dependencies.transport),
					);
					if (token) values[token.kind] = token.value;
				}
				return values;
			}
			return yield* deliverCredentials(context.service.vault(), {
				allowed: execution.configuration.streams[execution.stream]?.credentials ?? [],
				aliases: input.aliases,
				operation: execution.operation,
				run: context.identity,
			});
		})),
	workflowTriage: verifiedWorkflow(routes.workflowTriage, (_, context) =>
		Effect.gen(function*() {
			const { service, identity } = context;
			yield* checkSuspension(context);
			const vault = service.vault();
			if (triageEvents.has(identity.event)) {
				const values = yield* vault.workflow([triageCredentialAlias], identity);
				if (values?.[triageCredentialAlias]) return { key: values[triageCredentialAlias] };
			}
			const { enrollment } = yield* enrolledWorkflow(context);
			const repository = yield* requireReady(enrollment);
			const refusal = triageRefusal(repository, identity);
			if (refusal === 'ineligible-run') {
				return yield* forbidden('Triage requires an issue, target pull request or manual run from the default branch');
			}
			if (refusal === 'unconfigured-workflow') {
				return yield* forbidden('Workflow is not configured for triage credentials');
			}
			const key = yield* vault.runtime(triageCredentialAlias, triageOperation, identity);
			return { key };
		}), { allowPullRequestTarget: true }),
} as const;
