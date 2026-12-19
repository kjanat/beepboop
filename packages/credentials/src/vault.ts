import { Clock, Context, Effect, Layer } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import type { CredentialStore } from '@/credentials/adapters/d1/credentials.ts';
import type { GrantStore } from '@/credentials/adapters/d1/grants.ts';
import type { SecretDeliveryStore } from '@/credentials/adapters/d1/secret-deliveries.ts';
import type { Cipher } from '@/credentials/cipher.ts';
import {
	allowsRun,
	isRuntimeGrant,
	legacyRegistryAlias,
	matchesRun,
	workflowGrantAllows,
} from '@/credentials/grant.ts';
import type { Actor } from '@/domain/audit.ts';
import { runAttemptActor } from '@/domain/audit.ts';
import type {
	Grant,
	RegistryManager,
	SecretDeliveryState,
	SecretGrant,
	WorkflowRuntimeGrant,
	WorkflowSecretGrant,
} from '@/domain/credential-grants.ts';
import { credentialAliasPattern } from '@/domain/credential-names.ts';
import type { CredentialPolicy, CredentialRequest } from '@/domain/credential-policy.ts';
import { credentialExpired, eligible, selectCredential } from '@/domain/credential-policy.ts';
import { identityPackageName, releaseIdentity } from '@/domain/package-identity.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict, forbidden, invalid, notFound } from '@/domain/problems/domain-error.ts';
import type { AuditStore } from '@/persistence/d1/audit.ts';

export interface CredentialStores {
	readonly credentials: CredentialStore;
	readonly grants: GrantStore;
	readonly deliveries: SecretDeliveryStore;
}

export interface SecretWriter {
	write(grant: SecretGrant | WorkflowSecretGrant, value: string): Effect.Effect<void, DomainError>;
}
export interface SecretDeliveryOutcome {
	readonly id: string;
	readonly state: SecretDeliveryState;
}

export const maximumCredentialValueLength = 48_000;

export function validCredential(alias: string, value: string): Effect.Effect<void, DomainError> {
	return !credentialAliasPattern.test(alias) || !value || value.length > maximumCredentialValueLength
		? Effect.fail(invalid('Invalid credential'))
		: Effect.void;
}
export class Vault {
	constructor(
		private audit: AuditStore,
		private stores: CredentialStores,
		private cipher: Cipher,
	) {}
	replace(
		alias: string,
		value: string,
		actor: Actor,
		policy?: CredentialPolicy,
		expectedVersion?: number | null,
	): Effect.Effect<number, DomainError> {
		return Effect.gen({ self: this }, function*() {
			yield* validCredential(alias, value);
			const version = yield* this.stores.credentials.nextVersion(alias);
			if (expectedVersion !== undefined && (expectedVersion ?? 0) + 1 !== version) {
				return yield* conflict('stale-version', `${alias} changed since you checked it; review it again`);
			}
			if (policy && !policy.ecosystem && (yield* this.stores.credentials.policy(alias))?.ecosystem) {
				return yield* invalid('Keep the ecosystem when replacing a registry token or use a new alias');
			}
			const keyId = this.cipher.activeKeyId;
			const sealed = yield* this.cipher.seal(`${alias}:${version}:${keyId}`, value);
			yield* this.stores.credentials.store(alias, { version, keyId, ...sealed, policy });
			yield* this.audit.record(actor, 'credential.replace', alias);
			return version;
		});
	}
	reveal(alias: string, actor: Actor): Effect.Effect<{ value: string; version: number }, DomainError> {
		return this.open(alias, actor, actor.kind === 'admin' ? 'admin' : 'general');
	}
	private open(alias: string, actor: Actor, use: 'admin' | 'general' | CredentialRequest) {
		return Effect.gen({ self: this }, function*() {
			const sealed = yield* this.stores.credentials.sealed(alias);
			if (!sealed) return yield* notFound('credential', 'No stored value under this credential alias', alias);
			// Check the policy on the same version we decrypt, even if a rotation raced selection.
			const now = yield* Clock.currentTimeMillis;
			const { policy } = sealed;
			if (credentialExpired(policy, now)) return yield* forbidden('Credential expired');
			if (use === 'general' && policy?.ecosystem) {
				return yield* forbidden('Request registry access for a specific target');
			}
			if (typeof use !== 'string' && (!policy || !eligible(policy, use, now))) {
				return yield* forbidden('Registry credential is no longer eligible');
			}
			const value = yield* this.cipher.open(sealed.keyId, `${alias}:${sealed.version}:${sealed.keyId}`, sealed);
			yield* this.audit.record(actor, 'credential.reveal', alias);
			return { value, version: sealed.version };
		});
	}
	grant(grant: Grant, actor: Actor): Effect.Effect<void, DomainError> {
		return this.stores.grants.put(grant, actor);
	}
	revoke(id: string, actor: Actor): Effect.Effect<void, DomainError> {
		return this.stores.grants.revoke(id, actor);
	}
	private workflowGrants(identity: RunIdentity) {
		const { ownerId, repositoryId } = identity;
		return this.stores.grants.listWorkflow({ ownerId, repositoryId }).pipe(
			Effect.map(grants =>
				grants.filter((grant): grant is WorkflowRuntimeGrant => workflowGrantAllows(grant, identity))
			),
		);
	}
	workflow(
		aliases: readonly string[],
		identity: RunIdentity,
	): Effect.Effect<Record<string, string> | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const grants = yield* this.workflowGrants(identity);
			const allowed = new Set(grants.filter(grant => !grant.ecosystem).map(grant => grant.alias));
			if (aliases.some(alias => !allowed.has(alias) || legacyRegistryAlias(alias))) return undefined;
			const entries = yield* Effect.forEach(
				new Set(aliases),
				alias =>
					this.open(alias, runAttemptActor(identity), 'general').pipe(
						Effect.map(({ value }) => [alias, value] as const),
					),
			);
			return Object.fromEntries(entries);
		});
	}
	registry(request: CredentialRequest, identity: RunIdentity): Effect.Effect<string, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const grants = (yield* this.workflowGrants(identity)).filter(grant =>
				!grant.bootstrapOnly && grant.repositoryId === identity.repositoryId && grant.ecosystem === request.ecosystem
			);
			const token = yield* this.selectRegistry(grants, request, identity);
			if (!token) return yield* forbidden('No granted registry credential covers this request');
			return token;
		});
	}
	runtime(alias: string, operation: string, identity: RunIdentity): Effect.Effect<string, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const allowed = (yield* this.stores.grants.list({ alias, repositoryId: identity.repositoryId })).some(grant =>
				allowsRun(grant, operation, identity)
			);
			if (allowed) return (yield* this.open(alias, runAttemptActor(identity), 'general')).value;
			const values = yield* this.workflow([alias], identity);
			const value = values?.[alias];
			if (!value) return yield* forbidden('Credential grant denied');
			return value;
		});
	}
	private selectRegistry(
		grants: readonly { id: string; alias: string }[],
		request: CredentialRequest,
		identity: RunIdentity,
		bootstrap?: Effect.Effect<boolean>,
	) {
		return Effect.gen({ self: this }, function*() {
			if (!grants.length) return undefined;
			const candidates = yield* this.stores.credentials.active(grants.map(grant => grant.alias));
			const now = yield* Clock.currentTimeMillis;
			let alias = selectCredential(candidates, request, now);
			let use: CredentialRequest | 'general' = request;
			if (!alias && bootstrap) {
				// Pre-policy bootstrap grants already name the registry, workflow and package IDs.
				const legacy = candidates.filter(row => !row.policy?.ecosystem && !credentialExpired(row.policy, now));
				if (legacy.length > 1) return yield* forbidden('Multiple bootstrap aliases match this package');
				alias = legacy[0]?.alias;
				use = 'general';
			}
			const grant = grants.find(candidate => candidate.alias === alias);
			if (!grant || (bootstrap && !(yield* bootstrap)) || !(yield* this.stores.grants.has(grant.id))) return undefined;
			return (yield* this.open(grant.alias, runAttemptActor(identity), use)).value;
		});
	}
	bootstrap(
		manager: RegistryManager,
		id: string,
		stream: string,
		operation: string,
		identity: RunIdentity,
		verify: Effect.Effect<boolean>,
	): Effect.Effect<string | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const grants = yield* this.stores.grants.list({ repositoryId: identity.repositoryId });
			const applicable = grants.filter(grant =>
				isRuntimeGrant(grant) && grant.bootstrap?.manager === manager && grant.bootstrap.stream === stream
				&& grant.bootstrap.packages.includes(id)
				&& matchesRun(grant, operation, identity)
			);
			const direct = (yield* this.workflowGrants(identity)).filter(grant =>
				grant.repositoryId === identity.repositoryId && grant.ecosystem === manager
				&& (!grant.bootstrapOnly
					|| (grant.bootstrapOnly.stream === stream && grant.bootstrapOnly.operation === operation))
			);
			return yield* this.selectRegistry(
				[...applicable, ...direct],
				{
					ecosystem: manager,
					access: 'write',
					package: identityPackageName(releaseIdentity(id)),
				},
				identity,
				verify,
			);
		});
	}
	deliverSecrets(
		alias: string,
		writer: SecretWriter,
		actor: Actor,
	): Effect.Effect<SecretDeliveryOutcome[], DomainError> {
		return Effect.gen({ self: this }, function*() {
			const grants = yield* this.stores.grants.all(alias);
			const credential = yield* this.open(alias, actor, 'general');
			const secretGrants = grants.filter((grant): grant is SecretGrant | WorkflowSecretGrant =>
				grant.delivery !== 'runtime'
			);
			return yield* Effect.forEach(secretGrants, grant =>
				writer.write(grant, credential.value).pipe(
					Effect.as<SecretDeliveryState>('succeeded'),
					Effect.orElseSucceed((): SecretDeliveryState => 'failed'),
					Effect.tap(state => this.stores.deliveries.record(grant.id, credential.version, state)),
					Effect.map(state => ({ id: grant.id, state })),
				));
		});
	}
}

export class CredentialReader extends Context.Service<CredentialReader, {
	readonly reveal: (alias: string, actor: Actor) => Effect.Effect<string, DomainError>;
}>()('beepboopbot/credentials/CredentialReader') {}

export function credentialReader(vault: Pick<Vault, 'reveal'>): CredentialReader['Service'] {
	return {
		reveal: (alias, actor) => vault.reveal(alias, actor).pipe(Effect.map(credential => credential.value)),
	};
}

export function credentialReaderLayer(vault: Pick<Vault, 'reveal'>): Layer.Layer<CredentialReader> {
	return Layer.succeed(CredentialReader, credentialReader(vault));
}
