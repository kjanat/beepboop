import { Clock, Context, Effect, Layer } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import type { CredentialHead, CredentialStore } from '@/credentials/adapters/d1/credentials.ts';
import type { GrantStore } from '@/credentials/adapters/d1/grants.ts';
import type { SecretDeliveryStore } from '@/credentials/adapters/d1/secret-deliveries.ts';
import type { Cipher } from '@/credentials/cipher.ts';
import {
	allowsRun,
	isRuntimeGrant,
	legacyRegistryAlias,
	matchesRun,
	secretGrants,
	workflowGrantAllows,
} from '@/credentials/grant.ts';
import type { Actor } from '@/domain/audit.ts';
import { runAttemptActor } from '@/domain/audit.ts';
import type {
	Grant,
	RegistryGrant,
	RegistryManager,
	SecretDeliveryState,
	SecretGrant,
	WorkflowRuntimeGrant,
	WorkflowSecretGrant,
} from '@/domain/credential-grants.ts';
import { credentialAliasPattern } from '@/domain/credential-names.ts';
import type { CredentialPolicy, CredentialRequest, RegistryPermission } from '@/domain/credential-policy.ts';
import {
	credentialExpired,
	eligible,
	permits,
	selectCredential,
	withinPermissions,
} from '@/domain/credential-policy.ts';
import { identityPackageName, releaseIdentity } from '@/domain/package-identity.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { forbidden, invalid, notFound } from '@/domain/problems/domain-error.ts';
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
type RegistryUse = {
	readonly requests: readonly RegistryPermission[];
	readonly permissions: readonly RegistryPermission[];
};
type RegistrySelection = {
	readonly requests: readonly RegistryPermission[];
	readonly grants: readonly RegistryGrant[];
};
interface BootstrapContext {
	readonly stream: string;
	readonly operation: string;
}

function coversRequest(policy: CredentialPolicy | undefined, use: RegistryUse, now: number): boolean {
	return !!policy && use.requests.every(request => eligible(policy, request, now))
		&& withinPermissions(policy, use.permissions);
}

function currentRegistryUse(selection: RegistrySelection, ids: readonly string[] | undefined): RegistryUse | undefined {
	if (!ids?.length) return;
	const active = new Set(ids);
	const grants = selection.grants.filter(grant => active.has(grant.id));
	// A regular grant may cover the same package, but cannot replace approval for first publication.
	if (selection.grants.some(grant => grant.bootstrapOnly) && !grants.some(grant => grant.bootstrapOnly)) return;
	return { requests: selection.requests, permissions: grants.map(grant => grant.registry) };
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
		checked?: CredentialHead,
	): Effect.Effect<number, DomainError> {
		return Effect.gen({ self: this }, function*() {
			yield* validCredential(alias, value);
			const current = checked ?? (yield* this.stores.credentials.head(alias));
			const version = (current.version ?? 0) + 1;
			if (policy && !policy.ecosystem && current.policy?.ecosystem) {
				return yield* invalid('Keep the ecosystem when replacing a registry token or use a new alias');
			}
			const keyId = this.cipher.activeKeyId;
			const sealed = yield* this.cipher.seal(`${alias}:${version}:${keyId}`, value);
			yield* this.stores.credentials.store(alias, { version, keyId, ...sealed, policy }, current.generation);
			yield* this.audit.record(actor, 'credential.replace', alias);
			return version;
		});
	}
	reveal(alias: string, actor: Actor): Effect.Effect<{ value: string; version: number }, DomainError> {
		return this.open(alias, actor, actor.kind === 'admin' ? 'admin' : 'general');
	}
	private open(
		alias: string,
		actor: Actor,
		use: 'admin' | 'general' | RegistryUse | RegistrySelection,
		aliasIds?: readonly string[],
	) {
		return Effect.gen({ self: this }, function*() {
			const check = typeof use !== 'string' && 'grants' in use
				? { registryIds: use.grants.map(grant => grant.id) }
				: aliasIds && { aliasIds };
			const sealed = yield* this.stores.credentials.sealed(alias, check);
			if (!sealed && check) return yield* forbidden('Credential grant changed before delivery');
			if (!sealed) return yield* notFound('credential', 'No stored value under this credential alias', alias);
			// Check the policy on the same version we decrypt, even if a rotation raced selection.
			const now = yield* Clock.currentTimeMillis;
			const { policy } = sealed;
			if (credentialExpired(policy, now)) return yield* forbidden('Credential expired');
			if (use === 'general' && policy?.ecosystem) {
				return yield* forbidden('Request registry access for a specific target');
			}
			if (typeof use !== 'string') {
				const current = 'grants' in use ? currentRegistryUse(use, sealed.registryGrantIds) : use;
				if (!current) return yield* forbidden('Credential grant changed before delivery');
				if (!coversRequest(policy, current, now)) {
					return yield* forbidden('Registry credential is no longer eligible');
				}
			}
			const value = yield* this.cipher.open(
				sealed.keyId,
				`${sealed.bindingAlias}:${sealed.version}:${sealed.keyId}`,
				sealed,
			);
			yield* this.audit.record(actor, 'credential.reveal', alias);
			return { value, version: sealed.version };
		});
	}
	grant(grant: Grant, actor: Actor, checked?: CredentialHead): Effect.Effect<void, DomainError> {
		return this.stores.grants.put(grant, actor, checked);
	}
	setupCargoToken(
		repositoryId: number,
		file: string,
		secrets: string[],
	): Effect.Effect<string | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const grants = yield* this.stores.grants.list({ repositoryId });
			for (const { id, alias } of secretGrants(grants, file, secrets)) {
				if (yield* this.stores.credentials.activeVersion(alias)) {
					return (yield* this.open(alias, { kind: 'setup-publishing' }, 'general', [id])).value;
				}
			}
			return undefined;
		});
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
			const allowed = new Map(grants.map(grant => [grant.alias, grant.id]));
			const requested = new Map<string, string>();
			for (const alias of aliases) {
				const id = allowed.get(alias);
				if (!id || legacyRegistryAlias(alias)) return undefined;
				requested.set(alias, id);
			}
			const entries = yield* Effect.forEach(
				requested,
				([alias, id]) =>
					this.open(alias, runAttemptActor(identity), 'general', [id]).pipe(
						Effect.map(({ value }) => [alias, value] as const),
					),
			);
			return Object.fromEntries(entries);
		});
	}
	private registryGrants(identity: RunIdentity, context?: BootstrapContext) {
		return this.stores.grants.listRegistry(identity).pipe(
			Effect.map(grants => {
				const regular: RegistryGrant[] = [], bootstrap: RegistryGrant[] = [];
				for (const grant of grants) {
					if (!workflowGrantAllows(grant, identity)) continue;
					const scope = grant.bootstrapOnly;
					if (!scope) regular.push(grant);
					else if (scope.stream === context?.stream && scope.operation === context.operation) {
						bootstrap.push(grant);
					}
				}
				return { regular, bootstrap };
			}),
		);
	}
	private selectRegistry(
		requests: readonly RegistryPermission[],
		granted: readonly RegistryGrant[],
		identity: RunIdentity,
	) {
		return Effect.gen({ self: this }, function*() {
			const [first] = requests;
			if (!first) return undefined;
			const candidates = yield* this.stores.credentials.activeRegistry(first.ecosystem);
			const now = yield* Clock.currentTimeMillis;
			const grants = granted.filter(grant => grant.registry.ecosystem === first.ecosystem);
			const use = { requests, permissions: grants.map(grant => grant.registry) };
			// A registry token cannot be attenuated after it has left the Worker.
			const alias = selectCredential(candidates.filter(row => coversRequest(row.policy, use, now)), first, now);
			if (!alias) return undefined;
			return (yield* this.open(alias, runAttemptActor(identity), { requests, grants })).value;
		});
	}
	registry(request: CredentialRequest, identity: RunIdentity): Effect.Effect<string, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const { regular } = yield* this.registryGrants(identity);
			if (!regular.some(grant => permits(grant.registry, request))) {
				return yield* forbidden('Registry access is not granted for this target and permission');
			}
			const token = yield* this.selectRegistry([request], regular, identity);
			if (!token) return yield* forbidden('No unexpired registry token fits the granted permissions');
			return token;
		});
	}
	auth(
		identity: RunIdentity,
		publications?: readonly CredentialRequest[],
		ecosystem?: RegistryManager,
	): Effect.Effect<Record<string, string>, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const selected = (request: RegistryPermission) => !ecosystem || request.ecosystem === ecosystem;
			const grants = (yield* this.registryGrants(identity)).regular.filter(grant => selected(grant.registry));
			const permissions = grants.map(grant => grant.registry);
			const plan = publications?.filter(selected);
			for (const request of plan ?? []) {
				if (!permissions.some(permission => permits(permission, request))) {
					return yield* forbidden(
						`Missing ${request.ecosystem} ${request.access} access to ${request.package ?? request.organization}`,
					);
				}
			}
			const required = plan ?? permissions;
			if (!required.length) return yield* forbidden('No matching registry access for this workflow');
			const values: Record<string, string> = {};
			for (const ecosystem of new Set(required.map(request => request.ecosystem))) {
				const targets = required.filter(request => request.ecosystem === ecosystem);
				const token = yield* this.selectRegistry(targets, grants, identity);
				if (!token) {
					return yield* forbidden(
						`No single unexpired ${ecosystem} token covers the requested targets within this workflow’s grants`,
					);
				}
				values[ecosystem] = token;
			}
			return values;
		});
	}
	runtime(alias: string, operation: string, identity: RunIdentity): Effect.Effect<string, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const allowed = (yield* this.stores.grants.list({ alias, repositoryId: identity.repositoryId })).find(grant =>
				allowsRun(grant, operation, identity)
			);
			if (allowed) return (yield* this.open(alias, runAttemptActor(identity), 'general', [allowed.id])).value;
			const values = yield* this.workflow([alias], identity);
			const value = values?.[alias];
			if (!value) return yield* forbidden('Credential grant denied');
			return value;
		});
	}
	publication(
		pkg: { manager: RegistryManager; id: string; name: string },
		context: BootstrapContext,
		identity: RunIdentity,
		acceptsRegistryToken: boolean,
		verify: Effect.Effect<boolean>,
	): Effect.Effect<{ kind: 'token' | 'bootstrap'; value: string } | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const { manager, id, name } = pkg;
			const { stream, operation } = context;
			const request: CredentialRequest = { ecosystem: manager, access: 'write', package: name };
			const matches = (grant: RegistryGrant) => permits(grant.registry, request);
			const { regular, bootstrap } = yield* this.registryGrants(identity, context);
			if (acceptsRegistryToken && regular.some(matches)) {
				const value = yield* this.selectRegistry([request], regular, identity);
				if (value) return { kind: 'token' as const, value };
			}
			const grants = yield* this.stores.grants.list({ repositoryId: identity.repositoryId });
			const applicable = grants.filter(grant =>
				isRuntimeGrant(grant) && grant.bootstrap?.manager === manager && grant.bootstrap.stream === stream
				&& grant.bootstrap.packages.includes(id)
				&& matchesRun(grant, operation, identity)
			);
			if (!applicable.length && !bootstrap.some(matches)) return undefined;
			if (!(yield* verify)) return undefined;
			// The registry lookup can take time. Resolve the grants again before selecting a value.
			if (bootstrap.some(matches)) {
				const current = yield* this.registryGrants(identity, context);
				const approved = current.bootstrap.filter(matches);
				if (approved.length) {
					const value = yield* this.selectRegistry([request], [...current.regular, ...approved], identity);
					if (value) return { kind: 'bootstrap' as const, value };
				}
			}
			// Existing setup approvals name specific aliases and freeze the package IDs at approval time.
			if (!applicable.length) return undefined;
			const candidates = yield* this.stores.credentials.active(applicable.map(grant => grant.alias));
			const now = yield* Clock.currentTimeMillis;
			// A policy added to a setup credential must also fit its frozen approval.
			const approved = applicable.flatMap(grant => {
				const candidate = candidates.find(row => row.alias === grant.alias);
				if (!candidate?.policy?.ecosystem || !isRuntimeGrant(grant) || !grant.bootstrap) return [];
				const use: RegistryUse = {
					requests: [request],
					permissions: grant.bootstrap.packages.map(pkg => ({
						ecosystem: manager,
						access: 'write',
						package: identityPackageName(releaseIdentity(pkg)),
					})),
				};
				return coversRequest(candidate.policy, use, now) ? [{ ...candidate, grant, use }] : [];
			});
			const alias = selectCredential(approved, request, now);
			const selected = approved.find(row => row.alias === alias);
			const legacy = candidates.filter(row => !row.policy?.ecosystem && !credentialExpired(row.policy, now));
			if (!selected && legacy.length > 1) return yield* forbidden('Multiple bootstrap aliases match this package');
			const grant = selected?.grant ?? applicable.find(grant => grant.alias === legacy[0]?.alias);
			if (!grant || !(yield* this.stores.grants.has(grant.id))) return undefined;
			const { value } = yield* this.open(grant.alias, runAttemptActor(identity), selected?.use ?? 'general', [
				grant.id,
			]);
			return { kind: 'bootstrap' as const, value };
		});
	}
	deliverSecrets(
		alias: string,
		writer: SecretWriter,
		actor: Actor,
	): Effect.Effect<SecretDeliveryOutcome[], DomainError> {
		return Effect.gen({ self: this }, function*() {
			const grants = yield* this.stores.grants.all(alias);
			const secretGrants = grants.filter((grant): grant is SecretGrant | WorkflowSecretGrant =>
				grant.delivery !== 'runtime'
			);
			if (!secretGrants.length) return [];
			const credential = yield* this.open(alias, actor, 'general', secretGrants.map(grant => grant.id));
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
