import { Effect } from 'effect';
import type { AutomationService } from '@/automation/service.ts';
import { routes } from '@/contract/routes.ts';
import { githubSecretWriter } from '@/credentials/adapters/github/secret-writer.ts';
import type { CredentialEndpoints } from '@/credentials/http/credentials.ts';
import {
	deliverCredentialSecrets,
	deliverCredentials,
	grantCredential,
	grantWorkflow,
	listCredentials,
	replaceCredential,
	revealCredential,
	revokeGrant,
} from '@/credentials/http/credentials.ts';
import { triageCredentialAlias, triageEvents, triageOperation, triageRefusal } from '@/credentials/triage.ts';
import { forbidden, invalid, precondition } from '@/domain/problems/domain-error.ts';
import { requireReady } from '@/domain/repository.ts';
import { checkUnpublishedPackage, unpublishedPackage } from '@/publication/registries/trusted-publisher.ts';
import {
	admin,
	checkSuspension,
	elevated,
	enrolledWorkflow,
	readyRepository,
	verifiedWorkflow,
} from '@/server/handlers/kit.ts';
import { boundExecution } from '@/server/handlers/release/workflow.ts';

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
	};
}

export const credentialEndpoints = {
	credentialsList: admin(routes.credentialsList, (_, { service }) => listCredentials(endpoints(service))),
	credentialsReplace: elevated(
		routes.credentialsReplace,
		(input, { service, adminActor }) => replaceCredential(endpoints(service), input, adminActor),
	),
	credentialsReveal: elevated(
		routes.credentialsReveal,
		(input, { service, adminActor }) => revealCredential(endpoints(service), input.alias, adminActor),
	),
	credentialsDeliverSecrets: elevated(
		routes.credentialsDeliverSecrets,
		(input, { service, adminActor }) => deliverCredentialSecrets(endpoints(service), input.alias, adminActor),
	),
	credentialsGrantWorkflow: elevated(
		routes.credentialsGrantWorkflow,
		(input, { service, adminActor }) => grantWorkflow(endpoints(service), input.target, adminActor),
	),
	credentialsGrant: elevated(
		routes.credentialsGrant,
		(input, { service, adminActor }) => grantCredential(endpoints(service), input.selection, adminActor),
	),
	grantsRevoke: elevated(
		routes.grantsRevoke,
		(input, { service, adminActor }) => revokeGrant(endpoints(service), input.grantId, adminActor),
	),
	workflowCredentials: verifiedWorkflow(routes.workflowCredentials, (input, context) =>
		Effect.gen(function*() {
			const { service, identity } = context;
			if (input.registry && (input.executionId !== undefined || input.aliases.length || input.purl !== undefined)) {
				return yield* invalid('Request registry access separately from aliases and release credentials');
			}
			if (input.executionId === undefined) {
				if (input.purl !== undefined) return yield* invalid('Package bootstrap requires an execution');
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
					const token = yield* service.vault().bootstrap(
						pkg.manager,
						pkg.id,
						execution.stream,
						execution.operation,
						identity,
						unpublishedPackage(pkg.manager, pkg.name, service.dependencies.transport),
					);
					if (token) values.bootstrap = token;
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
