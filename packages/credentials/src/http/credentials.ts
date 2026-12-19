import { Clock, Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { configuredGrant } from '@/credentials/access.ts';
import type { CredentialStore } from '@/credentials/adapters/d1/credentials.ts';
import type { GrantStore } from '@/credentials/adapters/d1/grants.ts';
import type { SecretDeliveryStore } from '@/credentials/adapters/d1/secret-deliveries.ts';
import { legacyRegistryAlias } from '@/credentials/grant.ts';
import type { SecretWriter, Vault } from '@/credentials/vault.ts';
import { validCredential } from '@/credentials/vault.ts';
import type { Actor } from '@/domain/audit.ts';
import type { GrantSelection, RegistryManager, WorkflowGrantTarget } from '@/domain/credential-grants.ts';
import { registryAliases, WorkflowGrant } from '@/domain/credential-grants.ts';
import type { CredentialPolicy } from '@/domain/credential-policy.ts';
import { credentialExpired } from '@/domain/credential-policy.ts';
import { packageId } from '@/domain/package-identity.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict, decodeRequest, forbidden, notFound, precondition } from '@/domain/problems/domain-error.ts';
import type { ReadyRepository } from '@/domain/repository.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';

export interface CredentialEndpoints {
	readonly gateway: Pick<RepositoryGateway, 'ownerId' | 'ownerLogin' | 'identify'>;
	readonly checkUnpublished: (manager: RegistryManager, name: string) => Effect.Effect<boolean, DomainError>;
	readonly credentials: CredentialStore;
	readonly grants: GrantStore;
	readonly deliveries: SecretDeliveryStore;
	readonly vault: Vault;
	readonly writer: SecretWriter;
	readonly readyRepository: (id: number) => Effect.Effect<ReadyRepository, DomainError>;
	readonly wake: (repositoryId: number) => Effect.Effect<void, DomainError>;
}

function stored(credentials: CredentialStore, alias: string): Effect.Effect<void, DomainError> {
	return credentials.activeVersion(alias).pipe(
		Effect.filterOrFail(
			version => version !== undefined,
			() => notFound('credential', 'No stored value under this credential alias', alias),
		),
		Effect.asVoid,
	);
}

export function listCredentials(endpoints: CredentialEndpoints) {
	return Effect.all({
		credentials: endpoints.credentials.list(),
		grants: endpoints.grants.all(),
		deliveries: endpoints.deliveries.list(),
	});
}

export const replaceCredential = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	input: {
		readonly alias: string;
		readonly value: string;
		readonly expectedVersion?: number | null | undefined;
		readonly policy?: CredentialPolicy;
	},
	actor: Actor,
) {
	yield* validCredential(input.alias, input.value);
	if (input.expectedVersion !== undefined) {
		const current = (yield* endpoints.credentials.activeVersion(input.alias)) ?? null;
		if (current !== input.expectedVersion) {
			return yield* conflict('stale-version', `${input.alias} changed since you checked it; review it again`);
		}
	}
	return {
		commit: endpoints.vault.replace(input.alias, input.value, actor, input.policy, input.expectedVersion).pipe(
			Effect.map(version => ({ version })),
		),
	};
});

export function revealCredential(endpoints: CredentialEndpoints, alias: string, actor: Actor) {
	return stored(endpoints.credentials, alias).pipe(Effect.as({ commit: endpoints.vault.reveal(alias, actor) }));
}

export function deliverCredentialSecrets(endpoints: CredentialEndpoints, alias: string, actor: Actor) {
	return stored(endpoints.credentials, alias).pipe(
		Effect.as({ commit: endpoints.vault.deliverSecrets(alias, endpoints.writer, actor) }),
	);
}

const grantPolicy = Effect.fnUntraced(function*(credentials: CredentialStore, alias: string) {
	if ((yield* credentials.activeVersion(alias)) === undefined) {
		return yield* precondition('Store a value under this credential alias before granting access');
	}
	const policy = yield* credentials.policy(alias);
	if (credentialExpired(policy, yield* Clock.currentTimeMillis)) {
		return yield* forbidden('Replace the expired credential before granting access');
	}
	return policy;
});

export const grantWorkflow = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	target: WorkflowGrantTarget,
	actor: Actor,
) {
	const owner = yield* endpoints.gateway.ownerLogin();
	if (!target.repository.toLowerCase().startsWith(`${owner.toLowerCase()}/`)) {
		return yield* forbidden('Choose a repository belonging to this owner');
	}
	const policy = yield* grantPolicy(endpoints.credentials, target.alias);
	const delivery = target.delivery ?? 'runtime';
	const wildcard = target.repository.endsWith('/*');
	const manager = target.bootstrapOnly?.manager;
	const ecosystem = policy?.ecosystem ?? (manager && registryAliases[manager] === target.alias ? manager : undefined);
	if (manager && ecosystem !== manager) {
		return yield* forbidden('Use a token for the selected registry');
	}
	if (ecosystem && (wildcard || delivery !== 'runtime')) {
		return yield* forbidden('Registry credentials require a runtime grant for one repository');
	}
	if (
		!ecosystem && (legacyRegistryAlias(target.alias)
			|| (yield* endpoints.grants.list({ alias: target.alias })).some(grant =>
				grant.delivery === 'runtime' && grant.bootstrap
			))
	) {
		return yield* forbidden('Set the registry and permissions on this credential before granting workflow access');
	}
	const repository = owner + target.repository.slice(owner.length);
	const grant = yield* decodeRequest(WorkflowGrant, {
		...target,
		id: crypto.randomUUID(),
		repository,
		ownerId: endpoints.gateway.ownerId,
		repositoryId: wildcard ? null : yield* endpoints.gateway.identify(repository),
		delivery,
		...(ecosystem ? { ecosystem } : {}),
	});
	return { commit: endpoints.grants.putWorkflow(grant, actor).pipe(Effect.as({ granted: true })) };
});

export const grantCredential = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	selection: GrantSelection & { readonly repositoryId: number },
	actor: Actor,
) {
	const ready = yield* endpoints.readyRepository(selection.repositoryId);
	let grant = yield* configuredGrant(ready, selection);
	const policy = yield* grantPolicy(endpoints.credentials, grant.alias);
	if (policy?.ecosystem && (grant.delivery !== 'runtime' || grant.bootstrap?.manager !== policy.ecosystem)) {
		return yield* forbidden('Use a matching registry bootstrap grant or a repository workflow grant');
	}
	if (grant.delivery === 'runtime' && grant.bootstrap) {
		const scope = grant.bootstrap;
		const names = new Map(ready.inventory.packages.map(pkg => [packageId(pkg), pkg.name]));
		const packages = yield* Effect.filter(scope.packages, id => {
			const name = names.get(id);
			return name ? endpoints.checkUnpublished(scope.manager, name) : Effect.succeed(false);
		}, { concurrency: ioConcurrency });
		if (!packages.length) {
			return yield* precondition('This workflow has no unpublished packages on the selected registry');
		}
		grant = { ...grant, bootstrap: { ...scope, packages } };
	}
	return {
		commit: endpoints.vault.grant(grant, actor).pipe(
			Effect.andThen(endpoints.wake(grant.repositoryId)),
			Effect.as({ granted: true }),
		),
	};
});

export const revokeGrant = Effect.fnUntraced(function*(endpoints: CredentialEndpoints, grantId: string, actor: Actor) {
	if (!(yield* endpoints.grants.has(grantId))) {
		return yield* notFound('grant', 'Unknown grant', grantId);
	}
	return { commit: endpoints.vault.revoke(grantId, actor).pipe(Effect.as({ revoked: true })) };
});

export const deliverCredentials = Effect.fnUntraced(function*(
	vault: Pick<Vault, 'runtime' | 'workflow'>,
	request: {
		readonly allowed: readonly string[];
		readonly aliases: readonly string[];
		readonly operation: string;
		readonly run: RunIdentity;
	},
) {
	const aliases = [...new Set(request.aliases)];
	const standalone = aliases.filter(alias => !request.allowed.includes(alias));
	const direct = standalone.length ? yield* vault.workflow(standalone, request.run) : {};
	if (!direct) return yield* forbidden('Credential alias not requested by the stream');
	const values = yield* Effect.forEach(
		aliases.filter(alias => request.allowed.includes(alias)),
		alias => vault.runtime(alias, request.operation, request.run).pipe(Effect.map(value => [alias, value] as const)),
	);
	return { ...direct, ...Object.fromEntries(values) };
});
