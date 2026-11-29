import { Effect } from 'effect';
import type { AutomationService } from '@/automation/service.ts';
import { routes } from '@/contract/routes.ts';
import { githubSecretWriter } from '@/credentials/adapters/github/secret-writer.ts';
import type { CredentialEndpoints } from '@/credentials/http/credentials.ts';
import {
	deliverCredentialSecrets,
	grantCredential,
	listCredentials,
	replaceCredential,
	revealCredential,
	revokeGrant,
} from '@/credentials/http/credentials.ts';
import { triageCredentialAlias, triageOperation, triageRefusal } from '@/credentials/triage.ts';
import { forbidden } from '@/domain/problems/domain-error.ts';
import { requireReady } from '@/domain/repository.ts';
import { admin, elevated, readyRepository, workflow } from '@/server/handlers/kit.ts';

function endpoints(service: AutomationService): CredentialEndpoints {
	return {
		credentials: service.credentials,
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
		(input, { service, actor }) => replaceCredential(endpoints(service), input, actor),
	),
	credentialsReveal: elevated(
		routes.credentialsReveal,
		(input, { service, actor }) => revealCredential(endpoints(service), input.alias, actor),
	),
	credentialsDeliverSecrets: elevated(
		routes.credentialsDeliverSecrets,
		(input, { service, actor }) => deliverCredentialSecrets(endpoints(service), input.alias, actor),
	),
	credentialsSync: elevated(
		routes.credentialsSync,
		(input, { service, actor }) => deliverCredentialSecrets(endpoints(service), input.alias, actor),
	),
	credentialsGrant: elevated(
		routes.credentialsGrant,
		(input, { service, actor }) => grantCredential(endpoints(service), input.selection, actor),
	),
	credentialsRevoke: elevated(
		routes.credentialsRevoke,
		(input, { service, actor }) => revokeGrant(endpoints(service), input.grantId, actor),
	),
	workflowTriage: workflow(routes.workflowTriage, (_, { service, enrollment, identity }) =>
		Effect.gen(function*() {
			const repository = yield* requireReady(enrollment);
			const refusal = triageRefusal(repository, identity);
			if (refusal === 'ineligible-run') {
				return yield* forbidden('Triage requires an issue, target pull request or manual run from the default branch');
			}
			if (refusal === 'unconfigured-workflow') {
				return yield* forbidden('Workflow is not configured for triage credentials');
			}
			const key = yield* service.vault().runtime(triageCredentialAlias, triageOperation, identity);
			return { key };
		}), { allowPullRequestTarget: true }),
} as const;
