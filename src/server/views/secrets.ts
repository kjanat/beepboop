import type { RepositoryWorkflowChoices } from '@/contract/workflow-choices.ts';
import { legacyRegistryAlias } from '@/credentials/grant.ts';
import { credentialExpired } from '@/domain/credential-policy.ts';
import type { ViewOf } from '@/server/loaders.ts';
import { workflowChoices } from '@/server/views/workflows.ts';

export function secretsPage(data: ViewOf<'secrets'>, now = Date.now()) {
	const configured = data.repositories.flatMap((repository): RepositoryWorkflowChoices[] => {
		const workflows = workflowChoices(repository);
		return workflows.length ? [{ id: repository.id, name: repository.name, workflows }] : [];
	});
	const grantsByAlias = new Map<string, typeof data.grants>();
	for (const grant of data.grants) {
		const group = grantsByAlias.get(grant.alias);
		if (group) group.push(grant);
		else grantsByAlias.set(grant.alias, [grant]);
	}
	const copyStateByGrantIdAndVersion = new Map<string, Map<number, (typeof data.deliveries)[number]['state']>>();
	for (const delivery of data.deliveries) {
		const copyStateByVersion = copyStateByGrantIdAndVersion.get(delivery.grantId) ?? new Map();
		if (!copyStateByVersion.has(delivery.version)) copyStateByVersion.set(delivery.version, delivery.state);
		copyStateByGrantIdAndVersion.set(delivery.grantId, copyStateByVersion);
	}
	return {
		configured,
		versions: JSON.stringify(Object.fromEntries(data.secrets.map(secret => [secret.alias, secret.version]))),
		secrets: data.secrets.map(secret => {
			const grants = (grantsByAlias.get(secret.alias) ?? []).map(grant => {
				const release = !('ownerId' in grant);
				const runtime = grant.delivery === 'runtime';
				const bootstrap = release && runtime && grant.bootstrap;
				const scoped = !release && runtime ? grant.bootstrapOnly : undefined;
				const registry = !release && runtime ? grant.ecosystem : undefined;
				const incompatible = bootstrap || scoped
					? !!secret.policy?.ecosystem && (bootstrap || scoped)?.manager !== secret.policy.ecosystem
					: registry !== secret.policy?.ecosystem;
				const operation = release ? grant.operation : scoped?.operation;
				const workflow = release || runtime ? grant.workflow ?? 'Any workflow' : undefined;
				const ref = release || runtime ? grant.ref ?? 'Any branch or tag' : undefined;
				const environment = ('environment' in grant ? grant.environment : undefined)
					?? (!release && runtime ? 'Any environment' : undefined);
				const target = [
					grant.repository,
					registry,
					scoped?.stream,
					operation,
					workflow,
					ref,
					environment,
					runtime ? undefined : grant.secretName,
				];
				return {
					...grant,
					registry,
					incompatible,
					operation,
					workflow,
					ref,
					environment,
					revokeLabel: `Revoke the grant of ${secret.alias} to ${target.filter(Boolean).join(' ')}`,
					runtimeHint: bootstrap
						? `${bootstrap.manager} bootstrap only on ${bootstrap.stream}. First publication of ${
							bootstrap.packages.join(', ')
						}. Beepboop retires this grant after verifying trusted publishing for every listed package.`
						: scoped
						? `Bootstrap only on ${scoped.stream}. Only unpublished packages claimed by this operation qualify. Revoke this grant when no longer needed.`
						: 'Workflow fetches the value during its run',
					copy: copyStateByGrantIdAndVersion.get(grant.id)?.get(secret.version),
				};
			});
			const needsRegistry = !secret.policy?.ecosystem
				&& (legacyRegistryAlias(secret.alias) || grants.some(grant => 'bootstrap' in grant && grant.bootstrap));
			return {
				...secret,
				expired: credentialExpired(secret.policy, now),
				grants,
				needsRegistry,
				synchronized: !secret.policy?.ecosystem && grants.some(grant => grant.delivery !== 'runtime'),
			};
		}),
	};
}
