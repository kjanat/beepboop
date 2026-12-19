import { Effect, Equal } from 'effect';
import type { AutomationService } from '@/automation/service.ts';
import { routes } from '@/contract/routes.ts';
import { grantRepository } from '@/credentials/access.ts';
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
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { presetRevisionTexts } from '@/domain/preset-revision.ts';
import { conflict, forbidden, precondition } from '@/domain/problems/domain-error.ts';
import { requireReady } from '@/domain/repository.ts';
import { streamEntries } from '@/domain/stream-name.ts';
import { checkUnpublishedPackage } from '@/publication/registries/trusted-publisher.ts';
import { admin, elevated, storedRepository, workflow } from '@/server/handlers/kit.ts';

const currentRepository = Effect.fnUntraced(function*(service: AutomationService, stored: RepositoryRecord) {
	if (stored.access.kind === 'suspended') return stored;
	const { name, id } = stored;
	// A referenced GitHub preset can change independently of the repository's HEAD.
	const external = Object.values(stored.presetShas).some(revision => revision.kind === 'commit');
	if (stored.configuration && !external) {
		const head = yield* service.gateway.defaultRevision(name, id);
		if (head.sha === stored.sha && head.ref === `refs/heads/${stored.defaultBranch}`) return stored;
	}
	const { discovered } = yield* service.catalog.inspect(name, id);
	return { ...discovered, access: stored.access };
});

function grantSource({ defaultBranch, sha, presetShas }: RepositoryRecord) {
	return { defaultBranch, sha, presets: presetRevisionTexts(presetShas) };
}

function endpoints(service: AutomationService): CredentialEndpoints {
	return {
		credentials: service.credentials,
		checkUnpublished: (manager, name) => checkUnpublishedPackage(manager, name, service.dependencies.transport),
		grants: service.grants,
		deliveries: service.secretDeliveries,
		vault: service.vault(),
		writer: githubSecretWriter(service.gateway),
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
	credentialsGrantTarget: admin(routes.credentialsGrantTarget, (input, { service }) =>
		Effect.gen(function*() {
			const stored = yield* service.catalog.resolve(input.repository);
			const ready = yield* grantRepository(yield* currentRepository(service, stored), input.bootstrap);
			const streams = streamEntries(ready.configuration.streams).map(([name]) => name);
			const stream = input.stream ?? (streams.length === 1 ? streams[0] : undefined);
			if (!stream || !streams.includes(stream)) {
				const message = stream ? `Unknown stream ${stream}` : 'Choose a stream';
				const choices = streams.map(name => `--stream ${name}`);
				return yield* precondition(`${message} for ${ready.name}. Use ${choices.join(' or ')}.`);
			}
			return { id: ready.id, name: ready.name, stream, source: grantSource(ready) };
		})),
	credentialsGrant: elevated(
		routes.credentialsGrant,
		(input, { service, adminActor }) => Effect.gen(function*() {
			const stored = yield* storedRepository(service, input.selection.repositoryId, 'Repository is not enrolled');
			const current = yield* currentRepository(service, stored);
			if (input.expectedSource && !Equal.equals(input.expectedSource, grantSource(current))) {
				return yield* conflict(
					'stale-revision',
					`The default branch or release presets for ${stored.name} changed. Review the grant again.`,
				);
			}
			const ready = yield* grantRepository(current, input.selection.bootstrap);
			return yield* grantCredential(endpoints(service), ready, input.selection, adminActor);
		}),
	),
	grantsRevoke: elevated(
		routes.grantsRevoke,
		(input, { service, adminActor }) => revokeGrant(endpoints(service), input.grantId, adminActor),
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
