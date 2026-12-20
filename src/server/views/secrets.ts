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
		registryGrants: data.registryGrants.map(grant => {
			const { registry, bootstrapOnly } = grant;
			const resource = registry.organization
				? `organization ${registry.organization}`
				: registry.scope
				? `scope ${registry.scope}`
				: `package ${registry.package}`;
			const permission = `${registry.ecosystem} ${registry.access} access to ${resource}`;
			const restrictions = [
				grant.workflow ?? 'Any workflow',
				grant.ref ?? 'Any branch or tag',
				grant.environment ?? 'Any environment',
				bootstrapOnly && `Bootstrap only on ${bootstrapOnly.stream} / ${bootstrapOnly.operation}`,
			].filter(Boolean).join(' · ');
			return { ...grant, permission, restrictions };
		}),
		revisions: JSON.stringify(
			Object.fromEntries(data.secrets.map(({ alias, version, generation }) => [alias, { version, generation }])),
		),
		secrets: data.secrets.map(secret => {
			const grants = (grantsByAlias.get(secret.alias) ?? []).map(grant => {
				const release = !('ownerId' in grant);
				const runtime = grant.delivery === 'runtime';
				const bootstrap = release && runtime && grant.bootstrap;
				const incompatible = !!secret.policy?.ecosystem
					&& (!bootstrap || bootstrap.manager !== secret.policy.ecosystem);
				const operation = release ? grant.operation : undefined;
				const workflow = release || runtime ? grant.workflow ?? 'Any workflow' : undefined;
				const ref = release || runtime ? grant.ref ?? 'Any branch or tag' : undefined;
				const environment = ('environment' in grant ? grant.environment : undefined)
					?? (!release && runtime ? 'Any environment' : undefined);
				const target = [
					grant.repository,
					operation,
					workflow,
					ref,
					environment,
					runtime ? undefined : grant.secretName,
				];
				return {
					...grant,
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
						: 'Workflow fetches the value during its run',
					copy: copyStateByGrantIdAndVersion.get(grant.id)?.get(secret.version),
				};
			});
			const needsRegistry = !secret.policy?.ecosystem
				&& (legacyRegistryAlias(secret.alias) || !!secret.wasRegistryAlias
					|| grants.some(grant => 'bootstrap' in grant && grant.bootstrap));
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
