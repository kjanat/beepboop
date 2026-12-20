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
import type {
	GrantApproval,
	RegistryGrantTarget,
	RegistryManager,
	WorkflowGrantTarget,
} from '@/domain/credential-grants.ts';
import { RegistryGrant, WorkflowGrant } from '@/domain/credential-grants.ts';
import type { CredentialPolicy } from '@/domain/credential-policy.ts';
import { credentialExpired } from '@/domain/credential-policy.ts';
import { packageId } from '@/domain/package-identity.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict, decodeRequest, forbidden, invalid, notFound, precondition } from '@/domain/problems/domain-error.ts';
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
	readonly wakeIfReady: (repositoryId: number) => Effect.Effect<void, DomainError>;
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
		registryGrants: endpoints.grants.listRegistry(),
		deliveries: endpoints.deliveries.list(),
	});
}

export const replaceCredential = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	input: {
		readonly alias: string;
		readonly value: string;
		readonly expectedVersion?: number | null | undefined;
		readonly expectedGeneration?: string | undefined;
		readonly policy?: CredentialPolicy;
	},
	actor: Actor,
) {
	yield* validCredential(input.alias, input.value);
	const current = yield* endpoints.credentials.head(input.alias);
	if (
		(input.expectedVersion !== undefined && current.version !== input.expectedVersion)
		|| (current.version !== null && current.generation !== (input.expectedGeneration ?? null))
	) {
		return yield* conflict('stale-version', `${input.alias} changed since you checked it; review it again`);
	}
	return {
		commit: endpoints.vault.replace(input.alias, input.value, actor, input.policy, current).pipe(
			Effect.map(version => ({ version })),
		),
	};
});

interface ReviewedCredential {
	readonly expectedVersion: number;
	readonly expectedGeneration?: string | undefined;
}

export const renameCredential = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	input: ReviewedCredential & { alias: string; newAlias: string },
	actor: Actor,
) {
	const { alias, newAlias, expectedVersion } = input;
	if (alias === newAlias) return yield* invalid('Choose a different credential name');
	if (legacyRegistryAlias(newAlias)) return yield* invalid('Choose a name that is not a registry alias');
	const current = yield* endpoints.credentials.head(alias);
	if (!current.version) return yield* notFound('credential', 'No stored value under this credential alias', alias);
	if (current.version !== expectedVersion || current.generation !== (input.expectedGeneration ?? null)) {
		return yield* conflict('stale-version', `${alias} changed since you checked it; review it again`);
	}
	if (yield* endpoints.credentials.activeVersion(newAlias)) {
		return yield* conflict('stale-version', `${newAlias} is already in use`);
	}
	return {
		commit: endpoints.credentials.rename(alias, newAlias, expectedVersion, actor, current.generation).pipe(
			Effect.as({ renamed: true }),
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

const checkedCredential = Effect.fnUntraced(function*(
	credentials: CredentialStore,
	alias: string,
	reviewed: ReviewedCredential,
) {
	const current = yield* credentials.head(alias);
	if (current.version === null) {
		return yield* precondition('Store a value under this credential alias before granting access');
	}
	if (current.version !== reviewed.expectedVersion || current.generation !== (reviewed.expectedGeneration ?? null)) {
		return yield* conflict('stale-version', `${alias} changed since you checked it; review it again`);
	}
	if (credentialExpired(current.policy ?? undefined, yield* Clock.currentTimeMillis)) {
		return yield* forbidden('Replace the expired credential before granting access');
	}
	return current;
});

const grantRepository = Effect.fnUntraced(function*(gateway: CredentialEndpoints['gateway'], name: string) {
	const owner = yield* gateway.ownerLogin();
	if (!name.toLowerCase().startsWith(`${owner.toLowerCase()}/`)) {
		return yield* forbidden('Choose a repository belonging to this owner');
	}
	const repository = owner + name.slice(owner.length);
	return {
		id: crypto.randomUUID(),
		ownerId: gateway.ownerId,
		repository,
		repositoryId: repository.endsWith('/*') ? null : yield* gateway.identify(repository),
	};
});

export const grantRegistry = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	target: RegistryGrantTarget,
	actor: Actor,
) {
	const repository = yield* grantRepository(endpoints.gateway, target.repository);
	const grant = yield* decodeRequest(RegistryGrant, { ...target, ...repository, delivery: 'runtime' });
	return { commit: endpoints.grants.putWorkflow(grant, actor).pipe(Effect.as({ granted: true })) };
});

export const grantWorkflow = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	input: ReviewedCredential & { readonly target: WorkflowGrantTarget },
	actor: Actor,
) {
	const { target } = input;
	const checked = yield* checkedCredential(endpoints.credentials, target.alias, input);
	if (
		checked.policy?.ecosystem || legacyRegistryAlias(target.alias)
		|| (yield* endpoints.credentials.wasRegistryAlias(target.alias))
		|| (yield* endpoints.grants.list({ alias: target.alias })).some(grant =>
			grant.delivery === 'runtime' && grant.bootstrap
		)
	) {
		return yield* forbidden('Grant registry access by ecosystem, package and permission instead of naming a token');
	}
	const repository = yield* grantRepository(endpoints.gateway, target.repository);
	const grant = yield* decodeRequest(WorkflowGrant, {
		...target,
		...repository,
		delivery: target.delivery ?? 'runtime',
	});
	const wake = grant.delivery === 'runtime' && grant.repositoryId !== null
		? endpoints.wakeIfReady(grant.repositoryId)
		: Effect.void;
	return {
		commit: endpoints.grants.putWorkflow(grant, actor, checked).pipe(
			Effect.andThen(wake),
			Effect.as({ granted: true }),
		),
	};
});

export const grantCredential = Effect.fnUntraced(function*(
	endpoints: CredentialEndpoints,
	input: ReviewedCredential & { readonly selection: GrantApproval & { readonly repositoryId: number } },
	actor: Actor,
) {
	const { selection } = input;
	const ready = yield* endpoints.readyRepository(selection.repositoryId);
	let grant = yield* configuredGrant(ready, selection);
	if (grant.workflow !== selection.workflow || grant.ref !== selection.ref) {
		return yield* conflict(
			'stale-revision',
			'Workflow changed. Review the workflow file and ref before granting access.',
		);
	}
	const checked = yield* checkedCredential(endpoints.credentials, grant.alias, input);
	if (checked.policy?.ecosystem) {
		return yield* forbidden('Grant registry access by ecosystem, package and permission instead of naming a token');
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
		commit: endpoints.vault.grant(grant, actor, checked).pipe(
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
