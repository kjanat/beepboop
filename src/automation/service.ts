import { Clock, Context, Effect, Layer, Result, Schema } from 'effect';
import type { AuthBindings, AuthenticationDependencies } from '@/auth/service.ts';
import { Authentication, authentication } from '@/auth/service.ts';
import { CoordinatorClient } from '@/automation/coordinator-client.ts';
import { preparationMerge } from '@/automation/preparation-pull-requests.ts';
import {
	currentOptions,
	maintainSetup,
	rebuildingStatus,
	setupEdits,
} from '@/automation/setup-proposal-maintenance.ts';
import { openSetupPull, setupMerge, setupStatus } from '@/automation/setup-proposal-pull-requests.ts';
import { Store } from '@/automation/store.ts';
import { unchangedSince } from '@/automation/unchanged-paths.ts';
import { configuredGrant } from '@/credentials/access.ts';
import { CredentialStore } from '@/credentials/adapters/d1/credentials.ts';
import { GrantStore } from '@/credentials/adapters/d1/grants.ts';
import { SecretDeliveryStore } from '@/credentials/adapters/d1/secret-deliveries.ts';
import { webCryptoCipher } from '@/credentials/adapters/webcrypto/cipher.ts';
import type { Grant } from '@/credentials/grant.ts';
import { GrantSelection, sameRuntimeGrant, secretAliases } from '@/credentials/grant.ts';
import { credentialReader, credentialReaderLayer, Vault } from '@/credentials/vault.ts';
import type { VaultKeyring } from '@/credentials/vault-keyring.ts';
import { describeVaultKeyringProblem, parseVaultKeyring } from '@/credentials/vault-keyring.ts';
import { metadataProblems } from '@/discovery/analysis/package-metadata.ts';
import { discover } from '@/discovery/discover.ts';
import { RepositoryCatalog } from '@/discovery/repositories/catalog.ts';
import { repositorySnapshot } from '@/discovery/snapshot/repository-snapshot.ts';
import { formatActor } from '@/domain/audit.ts';
import type { Package, RepositoryRecord, Snapshot } from '@/domain/inventory.ts';
import { matchesPackage, packageId, publishablePackages } from '@/domain/package-identity.ts';
import { publishable } from '@/domain/package-publication.ts';
import type { Parsed } from '@/domain/parsing/schema-result.ts';
import { countSchema, decode, record } from '@/domain/parsing/schema-result.ts';
import { fromJson, fromSync, recover } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { Diagnostic } from '@/domain/problems/diagnostics.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { decodeRequest, precondition } from '@/domain/problems/domain-error.ts';
import { logFailure } from '@/domain/problems/failure-log.ts';
import { matchesRef } from '@/domain/ref-policy.ts';
import type { RefState } from '@/domain/refs.ts';
import { prepareOperation, releaseOperation, reservedOperations } from '@/domain/release-operation.ts';
import type { Access, ReadyRepository } from '@/domain/repository.ts';
import { readiness, requireReady } from '@/domain/repository.ts';
import { compareVersions } from '@/domain/semver.ts';
import { isSetupBranch } from '@/domain/setup-branches.ts';
import { releaseTagPrefix, releaseWorkflowTagPrefix } from '@/domain/start-refusal.ts';
import { semVer } from '@/domain/version.ts';
import { latestReleaseTag, versionsInFiles } from '@/domain/version-tags.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { GitHubApp, isolateGitHubApp } from '@/github/app.ts';
import type { Credentials } from '@/github/repository-gateway.ts';
import { RepositoryGateway } from '@/github/repository-gateway.ts';
import { workflowRunsSchema } from '@/github/resources.ts';
import { GitHubTransport, gitHubTransportLayer } from '@/github/transport.ts';
import type { InboxEvent, PullRequestEdited, PullRequestMerged } from '@/github/webhooks.ts';
import { inboxEvent, verifySignature } from '@/github/webhooks.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { decodeSync, looseStruct, mutableArray, mutableStruct, safeDecode } from '@/kernel/schema/structs.ts';
import { ReleaseEvents } from '@/notifications/adapters/d1/events.ts';
import { d1NotificationStores } from '@/notifications/adapters/d1/notification-stores.ts';
import { WatchedPackageStore } from '@/notifications/adapters/d1/watched-packages.ts';
import { fetchNotificationPoster } from '@/notifications/adapters/http/notification-poster.ts';
import type { EventDelivery } from '@/notifications/event-delivery.ts';
import { deliverEvent } from '@/notifications/event-delivery.ts';
import type { NotificationQueue } from '@/notifications/notifications.ts';
import { Notifications } from '@/notifications/notifications.ts';
import { AuditStore } from '@/persistence/d1/audit.ts';
import { ChangeLog } from '@/persistence/d1/changes.ts';
import { Database, databaseLayer, sql } from '@/persistence/d1/database.ts';
import { OnboardingStore } from '@/persistence/d1/onboarding.ts';
import { ScheduleStore } from '@/persistence/d1/schedules.ts';
import { registryLayer } from '@/publication/registries/registry.ts';
import { resolvePublished } from '@/publication/registries/verify.ts';
import { setUpJsrPackages } from '@/publication/setup/jsr.ts';
import type { WinGetBindings } from '@/publication/winget/service.ts';
import { WinGetService } from '@/publication/winget/service.ts';
import { releaseRecordDecodersV1 } from '@/release/adapters/codecs/release-record-decoders-v1.ts';
import { createExecution, deriveExecution } from '@/release/domain/execution/execution.ts';
import { retiredStates } from '@/release/domain/execution/states.ts';
import type { AutomationEvent, Execution, ReleaseStarted, Stream } from '@/release/domain/execution/types.ts';
import { executionId } from '@/release/domain/identity-keys.ts';
import { planVersionFiles } from '@/release/domain/planning/editors.ts';
import { planRelease } from '@/release/domain/planning/managers.ts';
import { conflictMessage, streamModuleTagPrefixes, tagConflicts } from '@/release/domain/refs.ts';
import {
	manifestProblems,
	releasedVersion,
	releasePaths,
	unreleasedManifestVersion,
} from '@/release/domain/version.ts';
import type { AutomationCoordinator } from '@/server/durable/automation-coordinator.ts';
import { sweep } from '@/server/scheduled/sweep.ts';
import { releaseAfterMerge } from '@/setup/body.ts';
import type { SetupChoices } from '@/setup/contract.ts';
import { setupChoicesSchema } from '@/setup/contract.ts';
import type { SetupDocument } from '@/setup/document.ts';
import { setupDocumentSchema } from '@/setup/document.ts';
import { inferredConfiguration } from '@/setup/draft.ts';
import { bodyChoices } from '@/setup/options.ts';
import type { PublishingAccess } from '@/setup/publishing.ts';
import { workflowCredentials } from '@/setup/workflows/integrate.ts';
import { readBody } from '@/webhook.ts';

const webhookRepositoryIds = Schema.optional(Schema.NullOr(mutableArray(mutableStruct({ id: countSchema }))));
const webhookInstallationEvent = mutableStruct({
	action: Schema.String,
	installation: mutableStruct({ account: mutableStruct({ id: countSchema }) }),
	repository_selection: Schema.optional(Schema.Literals(['all', 'selected'])),
	repositories: webhookRepositoryIds,
	repositories_added: webhookRepositoryIds,
	repositories_removed: webhookRepositoryIds,
});
const webhookRepository = mutableStruct({
	id: countSchema,
	full_name: Schema.String,
	owner: mutableStruct({ id: countSchema }),
});

function inboxEventConcernsAutomation(event: InboxEvent): boolean {
	if (event.kind === 'pull_request') return isSetupBranch(event.edit.pull_request.head.ref);
	if (event.kind === 'pull_request_merged') return isSetupBranch(event.merge.pull_request.head.ref);
	return true;
}

export interface AutomationBindings extends AuthBindings, Credentials, WinGetBindings {
	AUTOMATION: DurableObjectNamespace<AutomationCoordinator>;
	OWNER_ID: string;
	GITHUB_WEBHOOK_SECRET: string;
	VAULT_KEYS: string;
	VAULT_ACTIVE_KEY: string;
	NOTIFICATION_QUEUE: NotificationQueue;
}
export interface ParsedAutomationBindings extends AutomationBindings {
	readonly vaultKeyring: VaultKeyring;
	readonly ownerId: number;
}
export const ownerIdBinding = Schema.FiniteFromString.check(Schema.isInt()).check(Schema.isGreaterThan(0));

export class AutomationService {
	constructor(
		readonly env: ParsedAutomationBindings,
		readonly dependencies: AutomationDependencies,
		readonly defer?: (work: Promise<void>) => void,
	) {}
	get authentication() {
		return this.dependencies.authentication;
	}
	get store() {
		return this.dependencies.store;
	}
	get gateway() {
		return this.dependencies.gateway;
	}
	get credentials() {
		return this.dependencies.credentials;
	}
	get grants() {
		return this.dependencies.grants;
	}
	get secretDeliveries() {
		return this.dependencies.secretDeliveries;
	}
	get schedules() {
		return this.dependencies.schedules;
	}
	get onboarding() {
		return this.dependencies.onboarding;
	}
	get changes() {
		return this.dependencies.changes;
	}
	get coordinators() {
		return this.dependencies.coordinators;
	}

	suspended(repositoryId: number): Effect.Effect<boolean, DomainError> {
		return this.store.repositories.enrollment(repositoryId).pipe(
			Effect.map(enrollment => enrollment?.access.kind !== 'active'),
		);
	}
	inventoryAt(execution: Pick<Execution, 'repository' | 'repositoryId' | 'sourceSha' | 'configuration'>) {
		return repositorySnapshot(this.gateway, execution.repository, execution.repositoryId, execution.sourceSha).pipe(
			Effect.flatMap(snapshot => fromSync(() => discover(snapshot, execution.configuration.managers))),
		);
	}

	enqueue(repository: ReadyRepository, execution: Execution): Effect.Effect<Execution, DomainError> {
		return Effect.gen({ self: this }, function*() {
			if (execution.repositoryId !== repository.id) {
				return yield* precondition('Execution belongs to another repository');
			}
			if (execution.preparation?._tag === 'Managed') return yield* this.coordinators.enqueue(repository.id, execution);
			const existing = yield* this.coordinators.execution(repository.id, execution.id);
			if (existing) return yield* this.coordinators.enqueue(repository.id, execution);
			const stream = execution.configuration.streams[execution.stream];
			if (
				execution.operation === prepareOperation
				&& !execution.preparation
				&& execution.version
				&& stream?.prepare.strategy !== 'workflow'
			) {
				const snapshot = yield* repositorySnapshot(
					this.gateway,
					repository.name,
					repository.id,
					execution.sourceSha,
					(stream?.versionFiles ?? []).map(rule => rule.path),
				);
				if (versionsInFiles(repository.inventory)) {
					const plan = yield* planRelease(
						snapshot,
						repository.inventory,
						execution.version,
						stream?.packages,
						undefined,
						stream?.versionFiles,
					);
					execution.preparation = { _tag: 'Delegated', plan };
				}
			}
			for (const operation of execution.workflow?.needs ?? []) {
				const dependency = yield* (
					deriveExecution(execution, repository, {
						stream: execution.stream,
						operation,
						trigger: execution.trigger,
						sourceSha: execution.sourceSha,
						version: execution.version,
						upstreamRelease: execution.upstreamRelease,
					})
				);
				yield* this.enqueue(repository, dependency);
			}
			if (execution.workflow?.ref?.includes('*')) {
				return yield* precondition(
					'Dispatch requires an exact workflow ref; wildcard bindings support observation only',
				);
			}
			return yield* this.coordinators.enqueue(repository.id, execution);
		}).pipe(
			Effect.withSpan('release.enqueue', { attributes: { repositoryId: repository.id, executionId: execution.id } }),
			Effect.annotateLogs({ repositoryId: repository.id, executionId: execution.id }),
		);
	}
	winget() {
		return new WinGetService(this.store.db, this.gateway, this.env);
	}
	notifications() {
		return new Notifications({
			...d1NotificationStores(this.store.db),
			credentials: credentialReader(this.vault()),
			credentialStored: alias =>
				this.credentials.activeVersion(alias).pipe(Effect.map(version => version !== undefined)),
			poster: fetchNotificationPoster(this.dependencies.transport),
			queue: this.env.NOTIFICATION_QUEUE,
		});
	}
	watchedPackages() {
		return new WatchedPackageStore(sql(this.store.db));
	}
	vault() {
		return this.dependencies.vault;
	}

	publishingAccess(repository: { name: string; id: number }): PublishingAccess {
		return {
			request: this.dependencies.transport,
			github: this.gateway.verification(repository.name, repository.id, {
				contents: 'read',
				actions: 'read',
				secrets: 'read',
				actions_variables: 'read',
				environments: 'read',
			}).github,
			cargoToken: (file, secrets) => Effect.gen({ self: this }, function*() {
				const grants = yield* this.grants.list({ repositoryId: repository.id });
				const aliases = [...new Set([
					...secretAliases(grants, file, secrets),
					'crates-io',
				])];
				for (const alias of aliases) {
					if (yield* this.credentials.activeVersion(alias)) {
						return (yield* this.vault().reveal(alias, formatActor({ kind: 'setup-publishing' }))).value;
					}
				}
				return undefined;
			}),
		};
	}

	get catalog(): RepositoryCatalog {
		return new RepositoryCatalog({
			store: this.store.repositories,
			installation: name => this.gateway.installation(name),
			identify: name => this.gateway.identify(name),
			snapshot: (name, id) => repositorySnapshot(this.gateway, name, id),
			preset: reference => this.gateway.preset(reference),
			inferConfiguration: inferredConfiguration,
			setupPullOpen: (name, id) => openSetupPull(this.gateway, name, id).pipe(Effect.map(Boolean)),
			resolvePublished: (inventory, name, id) =>
				resolvePublished(inventory, this.dependencies.transport, this.gateway.verification(name, id)),
			wake: id => this.coordinators.wake(id),
			refreshed: (name, repository, saved, snapshot) =>
				Effect.gen({ self: this }, function*() {
					yield* this.releaseFromManifest(repository, saved).pipe(
						this.store.auditFailure('beepboop', 'release.push.failed', name),
					);
					yield* maintainSetup(this.store, this.gateway, snapshot, this.publishingAccess(snapshot.repository)).pipe(
						this.store.auditFailure('beepboop', 'repository.setup.failed', name),
					);
					yield* this.winget().watch(repository);
				}),
		});
	}
	private startedPreparation(
		repository: RepositoryRecord,
		stream: string,
		version: string,
		target: string,
	): Effect.Effect<{ sha: string; started: ReleaseStarted } | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const results = yield* this.coordinators.preparationResults(repository.id, stream, version);
			for (const { started, result } of results) {
				if (!started) continue;
				const merge = result.kind === 'commit'
					? (yield* this.gateway.contains(repository.name, repository.id, result.head, target))
						? { sha: result.head, extended: false }
						: undefined
					: yield* preparationMerge(this.gateway, repository.name, repository.id, result, target);
				if (merge && !merge.extended) return { sha: merge.sha, started };
			}
			return undefined;
		}).pipe(
			recover(error =>
				logFailure('started-preparation.failed', error, { repository: repository.name, stream }).pipe(
					Effect.as(undefined),
				)
			),
		);
	}
	private mergedPreparation(
		repository: RepositoryRecord,
		stream: string,
		version: string,
		target: string,
	): Effect.Effect<string | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const results = yield* this.coordinators.preparationResults(repository.id, stream, version);
			for (const { result } of results) {
				if (result.kind === 'commit') continue;
				const merge = yield* preparationMerge(this.gateway, repository.name, repository.id, result, target).pipe(
					recover(error =>
						logFailure('preparation-merge.failed', error, { repository: repository.name, pull: result.url }).pipe(
							Effect.as(undefined),
						)
					),
				);
				if (merge) return merge.sha;
			}
			return undefined;
		});
	}
	private landedCommit(
		repository: RepositoryRecord,
		stream: string,
		version: string,
		target: string,
	): Effect.Effect<string | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const results = yield* this.coordinators.preparationResults(repository.id, stream, version);
			for (const { result } of results) {
				if (result.kind !== 'commit') continue;
				if (yield* this.gateway.contains(repository.name, repository.id, result.head, target)) return result.head;
			}
			return undefined;
		}).pipe(
			recover(error =>
				logFailure('landed-commit.failed', error, { repository: repository.name, stream }).pipe(
					Effect.as(undefined),
				)
			),
		);
	}
	private releaseHeld(
		repository: ReadyRepository,
		stream: Stream,
		packages: Package[],
		commit: string,
	): Effect.Effect<Snapshot | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const paths = releasePaths(repository.inventory.packages, stream);
			if (!(yield* unchangedSince(this.gateway, repository.name, repository.id, commit, repository.sha, paths))) {
				return undefined;
			}
			const snapshot = yield* repositorySnapshot(
				this.gateway,
				repository.name,
				repository.id,
				commit,
				(stream.versionFiles ?? []).map(rule => rule.path),
			);
			if (commit === repository.sha) return snapshot;
			const metadata = metadataProblems(discover(snapshot, repository.configuration.managers), packages);
			return metadata.join('\n') === metadataProblems(repository.inventory, packages).join('\n')
				? snapshot
				: undefined;
		});
	}
	private versionCommit(
		repository: ReadyRepository,
		streamName: string,
		stream: Stream,
		releaseExecutions: Execution[],
		packages: Package[],
	): Effect.Effect<Snapshot | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			for (const releaseExecution of releaseExecutions) {
				if (retiredStates.includes(releaseExecution.state)) continue;
				if (!structurallyEqual(releaseExecution.configuration.streams[streamName], stream)) continue;
				const held = yield* this.releaseHeld(repository, stream, packages, releaseExecution.sourceSha).pipe(
					recover(error =>
						logFailure('version-commit.failed', error, {
							repository: repository.name,
							stream: streamName,
							releaseExecution: releaseExecution.id,
						}).pipe(Effect.as(undefined))
					),
				);
				if (held) return held;
			}
			return undefined;
		});
	}
	prepareJsr(execution: Execution): Effect.Effect<void, DomainError> {
		const ids = [
			...(execution.workflow?.publications ?? []),
			...(execution.releaseSet?.required ?? execution.configuration.streams[execution.stream]?.required ?? []),
		];
		return setUpJsrPackages(ids, execution.repository, `setup:${execution.id}`).pipe(
			Effect.provide(Layer.mergeAll(registryLayer(this.dependencies.transport), credentialReaderLayer(this.vault()))),
		);
	}
	private releaseFromManifest(stored: RepositoryRecord, saved: string): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const state = readiness(stored);
			if (state.kind !== 'ready') return;
			const tagged: Diagnostic[] = [];
			const exit = yield* Effect.exit(this.releaseStreams(state.repository, tagged));
			if (tagged.length) {
				stored.diagnostics.push(...tagged);
				yield* this.store.repositories.replaceDiscovery(saved, stored);
			}
			return yield* exit;
		});
	}
	private releaseStreams(repository: ReadyRepository, tagged: Diagnostic[]): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			let tags: RefState[] | undefined;
			let setupMerge: { sha: string; body: string } | null | undefined;
			for (const [name, stream] of Object.entries(repository.configuration.streams)) {
				if (!stream.release.workflow) continue;
				const prefix = releaseTagPrefix(stream, repository.inventory);
				if (prefix !== undefined) {
					yield* this.releasePreparedTags(repository, name, stream, prefix);
					continue;
				}
				const packages = publishablePackages(repository.inventory.packages, stream.packages);
				const unread = packages.filter(pkg => pkg.publicationStatus === 'failed');
				if (unread.length) {
					tagged.push({
						code: 'release-unchecked',
						severity: 'warning',
						subject: { kind: 'stream', name },
						message: `Beepboop starts no release of stream ${name} until its registries answer for ${
							unread.map(packageId).join(', ')
						}. The next push or discovery asks again.`,
					});
					continue;
				}
				const version = unreleasedManifestVersion(packages);
				if (!version || manifestProblems(repository.inventory, packages).length) continue;
				const { started, merge, held, snapshot } = yield* this.releaseSource(
					repository,
					name,
					stream,
					version,
					packages,
				);
				const plan = yield* planRelease(
					snapshot,
					repository.inventory,
					version,
					stream.packages,
					undefined,
					stream.versionFiles,
				);
				if (plan.edits.length || plan.requiresPreparation) continue;
				let reclaims: RefState[] = [];
				if (stream.release.workflow.refs) {
					tags ??= yield* this.gateway.tagRefs(repository.name, repository.id);
					const claim = yield* this.tagClaims(repository, name, stream, version, plan.sourceSha, tags);
					reclaims = claim.reclaims;
					const { conflict } = claim;
					if (conflict) {
						const missing = packages.filter(pkg => releasedVersion(pkg) !== version);
						const backfill = yield* this.backfill(repository, name, conflict, version, missing);
						const stranded = missing.filter(pkg => !backfill?.covered.includes(pkg)).map(packageId);
						const message = [
							...(backfill
								? [
									`${
										backfill.covered.map(packageId).join(', ')
									} ${version} publish from ${conflict.name} after ${backfill.file} run ${backfill.run}.`,
								]
								: []),
							...(stranded.length
								? [
									`${conflictMessage(conflict)}, so ${
										stranded.join(', ')
									} cannot publish ${version}. Release a new version.`,
								]
								: []),
						].join(' ');
						tagged.push({
							code: 'version-tagged',
							severity: 'warning',
							subject: { kind: 'stream', name },
							message,
						});
						continue;
					}
				}
				const releaseExecution = yield* (
					createExecution(repository, {
						stream: name,
						operation: releaseOperation,
						trigger: { kind: 'release', version, sourceSha: plan.sourceSha },
						sourceSha: plan.sourceSha,
						version,
					})
				);
				if (reclaims.length) releaseExecution.reclaims = reclaims;
				if (yield* this.coordinators.execution(repository.id, releaseExecution.id)) continue;
				setupMerge ??= (yield* this.setupMerge(repository)) ?? null;
				if (setupMerge?.sha === plan.sourceSha && !releaseAfterMerge(setupMerge.body)) continue;
				if (started && held) {
					releaseExecution.approvedBy = 'start';
					releaseExecution.started = started.started;
				} else if (merge && held && stream.release.approval === 'merge') releaseExecution.approvedBy = 'merge';
				yield* this.store.audit('beepboop', 'release.push', releaseExecution.id);
				yield* this.enqueue(repository, releaseExecution);
			}
		});
	}
	private releasePreparedTags(
		repository: ReadyRepository,
		name: string,
		stream: Stream,
		prefix: string,
	): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			if (releaseWorkflowTagPrefix(stream) !== prefix) return;
			const versions = yield* this.coordinators.preparationVersions(repository.id, name);
			if (!versions.length) return;
			const tags = yield* this.gateway.tagRefs(repository.name, repository.id);
			const latest = latestReleaseTag(tags.map(ref => ref.name), prefix);
			const packages = publishablePackages(repository.inventory.packages, stream.packages);
			for (const version of versions.sort(compareVersions)) {
				if (latest && compareVersions(version, latest) <= 0) continue;
				const started = yield* this.startedPreparation(repository, name, version, repository.sha);
				const merged = started ? undefined : yield* this.mergedPreparation(repository, name, version, repository.sha);
				const prepared = started?.sha ?? merged
					?? (yield* this.landedCommit(repository, name, version, repository.sha));
				if (!prepared) continue;
				const snapshot = yield* this.releaseHeld(repository, stream, packages, prepared);
				if (!snapshot) continue;
				const plan = stream.packages?.length !== 0 && versionsInFiles(repository.inventory)
					? yield* planRelease(snapshot, repository.inventory, version, stream.packages, undefined, stream.versionFiles)
					: stream.versionFiles?.length
					? yield* planVersionFiles(snapshot, version, stream.versionFiles)
					: undefined;
				if (plan?.edits.length || plan?.requiresPreparation) continue;
				const releaseExecution = yield* createExecution(repository, {
					stream: name,
					operation: releaseOperation,
					trigger: { kind: 'release', version, sourceSha: snapshot.sha },
					sourceSha: snapshot.sha,
					version,
				});
				if (yield* this.coordinators.execution(repository.id, releaseExecution.id)) continue;
				const claim = yield* this.tagClaims(repository, name, stream, version, snapshot.sha, tags);
				if (claim.conflict) continue;
				releaseExecution.reclaims = claim.reclaims;
				if (started) {
					releaseExecution.approvedBy = 'start';
					releaseExecution.started = started.started;
					releaseExecution.initiatedBy = started.started.actor;
				} else if (merged && stream.release.approval === 'merge') releaseExecution.approvedBy = 'merge';
				yield* this.store.audit('beepboop', 'release.push', releaseExecution.id);
				yield* this.enqueue(repository, releaseExecution);
			}
		});
	}
	releaseSource(
		repository: ReadyRepository,
		name: string,
		stream: Stream,
		version: string,
		packages: Package[],
	): Effect.Effect<
		{
			snapshot: Snapshot;
			started: { sha: string; started: ReleaseStarted } | undefined;
			merge: string | undefined;
			held: Snapshot | undefined;
		},
		DomainError
	> {
		return Effect.gen({ self: this }, function*() {
			const started = yield* this.startedPreparation(repository, name, version, repository.sha);
			const merge = started ? undefined : yield* this.mergedPreparation(repository, name, version, repository.sha);
			const releaseExecutions = yield* this.coordinators.releaseExecutions(repository.id, name, version);
			const prepared = started?.sha ?? merge;
			const retired = releaseExecutions.some(releaseExecution =>
				releaseExecution.sourceSha === prepared && retiredStates.includes(releaseExecution.state)
			);
			const held = prepared === undefined || retired
				? undefined
				: yield* this.releaseHeld(repository, stream, packages, prepared);
			const snapshot = held ?? (yield* this.versionCommit(repository, name, stream, releaseExecutions, packages))
				?? (yield* repositorySnapshot(
					this.gateway,
					repository.name,
					repository.id,
					repository.sha,
					(stream.versionFiles ?? []).map(rule => rule.path),
				));
			return { snapshot, started, merge, held };
		});
	}
	tagClaims(
		repository: ReadyRepository,
		name: string,
		stream: Stream,
		version: string,
		sourceSha: string,
		known?: RefState[],
	): Effect.Effect<{ reclaims: RefState[]; conflict?: RefState }, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const policy = stream.release.workflow?.refs;
			const parsed = safeDecode(semVer, version);
			if (!policy || !parsed.success) return { reclaims: [] };
			const tags = known ?? (yield* this.gateway.tagRefs(repository.name, repository.id));
			const conflicts = tagConflicts(
				policy,
				parsed.data,
				sourceSha,
				tags,
				streamModuleTagPrefixes(repository.inventory.packages, stream),
			);
			const [conflict] = conflicts;
			if (!conflict) return { reclaims: [] };
			const owned = yield* this.coordinators.reclaimable(
				repository.id,
				name,
				version,
				`${policy.prefix}${version}`,
				conflicts,
			);
			return owned.length === conflicts.length ? { reclaims: owned } : { reclaims: [], conflict };
		});
	}
	private setupMerge(
		repository: ReadyRepository,
	): Effect.Effect<{ sha: string; body: string } | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const saved = yield* this.setupDocument(repository.id);
			if (saved?.url === undefined) return undefined;
			return yield* setupMerge(this.gateway, repository.name, repository.id, saved.url);
		});
	}
	setupDocument(repositoryId: number): Effect.Effect<SetupDocument | undefined, DomainError> {
		return this.onboarding.document(repositoryId).pipe(
			Effect.flatMap(document =>
				document === undefined
					? Effect.undefined
					: fromJson(document).pipe(Effect.flatMap(value => Effect.fromResult(decode(setupDocumentSchema, value))))
			),
		);
	}
	private proposedSetup(
		repository: RepositoryRecord,
		pull: number,
	): Effect.Effect<{ saved: SetupDocument; choices: SetupChoices } | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const saved = yield* this.setupDocument(repository.id);
			if (saved?.url !== `https://github.com/${repository.name}/pull/${pull}`) return undefined;
			const choices = yield* fromSync(() => decodeSync(Schema.optional(setupChoicesSchema), saved.choices));
			return choices && { saved, choices };
		});
	}
	private backfill(
		repository: ReadyRepository,
		streamName: string,
		tag: RefState,
		version: string,
		missing: Package[],
	): Effect.Effect<{ run: number; file: string; covered: Package[] } | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const workflows = repository.configuration.streams[streamName]?.workflows ?? {};
			let tagged: Package[] | undefined;
			for (const [operation, binding] of Object.entries(workflows)) {
				if (
					binding.mode !== 'observe'
					|| !matchesRef(binding.ref ?? repository.defaultBranch, `refs/tags/${tag.name}`)
				) continue;
				const dependents = Object.values(workflows).filter(next =>
					next.needs?.includes(operation)
					&& next.publications?.some(reference => missing.some(pkg => matchesPackage(reference, pkg)))
				);
				if (!dependents.length) continue;
				tagged ??= discover(
					yield* repositorySnapshot(this.gateway, repository.name, repository.id, tag.commit),
					repository.configuration.managers,
				).packages;
				const released = tagged.filter(pkg => publishable(pkg) && pkg.version === version);
				if (
					!dependents.every(next =>
						next.publications?.every(reference => released.some(pkg => matchesPackage(reference, pkg)))
					)
				) continue;
				const covered = missing.filter(pkg =>
					dependents.some(next => next.publications?.some(reference => matchesPackage(reference, pkg)))
				);
				const token = yield* this.gateway.token(repository.name, repository.id);
				const { workflow_runs: runs } = yield* this.gateway.read(
					workflowRunsSchema,
					`/repos/${repository.name}/actions/runs?head_sha=${tag.commit}&per_page=100`,
					token,
				);
				const run = runs
					.filter(run =>
						run.path === workflowPath(binding.file) && run.head_branch === tag.name
						&& run.status === 'completed'
					)
					.sort((left, right) => right.id - left.id)[0];
				if (!run) continue;
				const observed = yield* executionId(repository.id, streamName, operation, { kind: 'observed', runId: run.id });
				if (!(yield* this.coordinators.execution(repository.id, observed))) {
					yield* this.coordinators.observeRun(repository.id, run.id);
					yield* this.store.audit('beepboop', 'release.backfill', `${repository.name}:${tag.name}:${run.id}`);
				}
				return { run: run.id, file: binding.file, covered };
			}
			return undefined;
		});
	}
	webhook(request: Request): Effect.Effect<Response, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const clock = yield* Clock.Clock;

			const bytes = yield* readBody(request);
			const verified = yield* verifySignature(
				bytes,
				request.headers.get('x-hub-signature-256'),
				this.env.GITHUB_WEBHOOK_SECRET,
			);
			if (!verified) return new Response('Invalid signature', { status: 401 });
			const event = request.headers.get('x-github-event');
			if (
				!['push', 'release', 'workflow_run', 'pull_request', 'installation', 'installation_repositories']
					.includes(event ?? '')
			) {
				return new Response(null, { status: 204 });
			}
			const payload = yield* Effect.fromResult(record(yield* fromJson(new TextDecoder().decode(bytes))));
			if (event === 'installation' || event === 'installation_repositories') {
				const installation = yield* Effect.fromResult(decode(webhookInstallationEvent, payload));
				if (installation.installation.account.id !== this.env.ownerId) {
					return new Response(null, { status: 204 });
				}
				// Enrollment is explicit. Lifecycle events reconcile only repositories already enrolled.
				const ids = (rows: readonly { readonly id: number }[] | null | undefined) =>
					new Set((rows ?? []).map(row => row.id));
				const removed = ids(installation.repositories_removed);
				const added = ids(
					installation.action === 'created' ? installation.repositories : installation.repositories_added,
				);
				const all = installation.action === 'created' && installation.repository_selection === 'all';
				for (const repository of yield* this.store.repositories.enrollments) {
					const access: Access | undefined =
						installation.action === 'deleted' || installation.action === 'suspend' || removed.has(repository.id)
							? { kind: 'suspended', since: clock.currentTimeMillisUnsafe() }
							: all || added.has(repository.id)
							? { kind: 'active' }
							: installation.action === 'unsuspend' && repository.access.kind === 'suspended'
							? yield* this.catalog.access(repository.name)
							: undefined;
					if (access) yield* this.catalog.setAccess(repository.id, access);
					else yield* this.coordinators.wake(repository.id);
				}
				return new Response(null, { status: 202 });
			}
			const source = yield* Effect.fromResult(decode(webhookRepository, payload.repository));
			if (source.owner.id !== this.env.ownerId) {
				return new Response(null, { status: 204 });
			}
			const repository = yield* this.store.repositories.get(source.id);
			if (!repository || repository.name !== source.full_name) {
				return new Response(null, { status: 204 });
			}
			const delivery = request.headers.get('x-github-delivery');
			if (!delivery) return new Response('Missing delivery', { status: 400 });
			const received = safeDecode(inboxEvent, yield* Effect.fromResult(this.inbound(event, payload)));
			if (received.success && inboxEventConcernsAutomation(received.data)) {
				const data = received.data;
				yield* this.coordinators.receive(repository.id, delivery, data);
			}
			return new Response(null, { status: 202 });
		}).pipe(
			Effect.withSpan('webhook.receive', {
				attributes: { deliveryId: request.headers.get('x-github-delivery') ?? '' },
			}),
			Effect.annotateLogs({ deliveryId: request.headers.get('x-github-delivery') ?? '' }),
		);
	}
	private inbound(event: string | null, payload: Record<string, unknown>): Parsed<unknown> {
		if (event === 'pull_request') {
			return Result.succeed(
				payload.action === 'closed' ? { kind: 'pull_request_merged', merge: payload } : { kind: event, edit: payload },
			);
		}
		if (event === 'push') return Result.succeed({ kind: event, ref: payload.ref });
		if (event === 'release') {
			const release = safeDecode(looseStruct({ tag_name: Schema.String }), payload.release);
			return Result.succeed({
				kind: event,
				action: payload.action,
				...(release.success ? { tag: release.data.tag_name } : {}),
			});
		}
		return Result.gen(function*() {
			const run = yield* record(payload.workflow_run);
			const headRepository = yield* record(run.head_repository ?? {});
			return {
				kind: event,
				action: payload.action,
				run: {
					id: run.id,
					conclusion: run.conclusion ?? null,
					event: run.event,
					path: run.path,
					headRepositoryId: headRepository.id ?? null,
				},
			};
		});
	}
	receive(delivery: string, repositoryId: number, event: InboxEvent): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const repository = yield* this.store.repositories.get(repositoryId);
			if (!repository) return;
			if (event.kind === 'pull_request') return yield* this.setupEdited(repository, event.edit);
			if (event.kind === 'pull_request_merged') return yield* this.setupMerged(repository, event.merge);
			if (event.kind === 'release') {
				if (event.action !== 'published') return;
				const tag = event.tag;
				if (tag) yield* this.coordinators.releasePublished(repository.id, tag);
				yield* this.winget().automatic(repository);
				return;
			}
			if (event.kind === 'push') {
				if (event.ref === `refs/heads/${repository.defaultBranch}`) {
					yield* this.catalog.refresh(repository.name, repository.id);
				}
				return;
			}
			const { action, run } = event;
			if (action !== 'completed') return yield* this.coordinators.trackRun(repository.id, run.id);
			yield* this.coordinators.observeRun(repository.id, run.id);
			if (
				run.conclusion === 'success' && ['push', 'release', 'workflow_dispatch', 'schedule'].includes(run.event)
				&& run.headRepositoryId === repository.id
			) {
				yield* this.event({
					id: delivery,
					source: repository.name,
					event: 'workflow_run',
					workflow: run.path.replace(/^\.github\/workflows\//, ''),
				});
			}
		});
	}
	private setupMerged(repository: RepositoryRecord, merge: PullRequestMerged): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const { pull_request: pull } = merge;
			if (pull.head.repo.id !== repository.id || pull.base.repo.id !== repository.id) return;
			const bot = yield* this.gateway.botIdentity;
			if (pull.user.id !== bot.id || pull.merged_by.login !== (yield* this.gateway.ownerLogin())) return;
			const proposed = yield* this.proposedSetup(repository, pull.number);
			if (!proposed) return;
			const { saved, choices } = proposed;
			const generated = setupEdits(saved);
			const workflowPaths = (file: string | undefined) => file === undefined ? [] : [workflowPath(file)];
			const workflows = choices.streams.flatMap(stream => [
				...workflowPaths(stream.prepare?.file),
				...workflowPaths(stream.release?.file),
				...(stream.operations ?? []).flatMap(entry => workflowPaths(entry.file)),
			]);
			const merged = yield* repositorySnapshot(this.gateway, repository.name, repository.id, pull.merge_commit_sha, [
				...new Set([...generated.map(edit => edit.path), ...workflows]),
			]);
			if (!generated.length || generated.some(edit => merged.files[edit.path] !== edit.after)) return;
			yield* this.catalog.refresh(repository.name, repository.id);
			const current = yield* this.store.repositories.get(repository.id);
			if (!current) return;
			const ready = yield* requireReady(current);
			const existing = yield* this.grants.list({ repositoryId: repository.id });
			const granted: Grant[] = [];
			for (const stream of choices.streams) {
				const requested: { operation: string; alias: string; environment?: string }[] = [
					...reservedOperations.flatMap(operation =>
						Object.values(stream[operation]?.credentials ?? {}).map(alias => ({ operation, alias }))
					),
					...reservedOperations.flatMap(operation =>
						workflowPaths(stream[operation]?.file).flatMap(path =>
							workflowCredentials(merged.files[path], operation).credentials.map(credential => ({
								operation,
								...credential,
							}))
						)
					),
					...(stream.operations ?? []).flatMap(entry =>
						Object.values(entry.credentials ?? {}).map(alias => ({ operation: entry.name, alias }))
					),
					...(stream.operations ?? []).flatMap(entry =>
						workflowPaths(entry.file).flatMap(path =>
							workflowCredentials(merged.files[path], entry.name).credentials.map(credential => ({
								operation: entry.name,
								...credential,
							}))
						)
					),
				];
				const approved = ready.configuration.streams[stream.name]?.credentials ?? [];
				for (const { operation, alias, environment } of requested) {
					if (!approved.includes(alias) || environment?.includes('${{')) {
						yield* Effect.logWarning('setup.grant.skipped').pipe(
							Effect.annotateLogs({ repository: repository.name, stream: stream.name, operation, alias, environment }),
						);
						continue;
					}
					if ((yield* this.credentials.activeVersion(alias)) === undefined) continue;
					const selection = yield* decodeRequest(GrantSelection, {
						stream: stream.name,
						operation,
						alias,
						delivery: 'runtime',
						...(environment === undefined ? {} : { environment }),
					});
					const grant = yield* configuredGrant(ready, selection);
					if ([...existing, ...granted].some(other => sameRuntimeGrant(other, grant))) continue;
					yield* this.vault().grant(grant, formatActor({ kind: 'merge', login: pull.merged_by.login }));
					granted.push(grant);
				}
			}
			yield* this.coordinators.wake(repository.id);
		});
	}
	private setupEdited(repository: RepositoryRecord, edit: PullRequestEdited): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const { pull_request: pull, sender } = edit;
			if (pull.head.repo.id !== repository.id || pull.base.repo.id !== repository.id) return;
			const bot = yield* this.gateway.botIdentity;
			if (sender.id === bot.id || pull.user.id !== bot.id) return;
			const proposed = yield* this.proposedSetup(repository, pull.number);
			if (!proposed) return;
			const base = proposed.choices;
			const options = yield* currentOptions(
				this.store,
				this.gateway,
				repository,
				base,
				this.publishingAccess(repository),
			);
			const body = pull.body ?? '';
			const choices = yield* fromSync(() => decodeSync(setupChoicesSchema, bodyChoices(body, options, base))).pipe(
				Effect.tapError(error =>
					setupStatus(
						this.gateway,
						repository.name,
						repository.id,
						pull.number,
						`Beepboop kept the earlier proposal. This edit is invalid: ${decodeError(error)}`,
					)
				),
			);
			const scheduled = yield* this.coordinators.setupEdited(
				repository.id,
				{ repositoryId: repository.id, number: pull.number, head: pull.head.sha, body, choices },
				!structurallyEqual(choices, base),
			);
			if (scheduled) {
				yield* setupStatus(this.gateway, repository.name, repository.id, pull.number, rebuildingStatus(body));
			}
		});
	}
	releaseEvents() {
		return new ReleaseEvents(sql(this.store.db), releaseRecordDecodersV1);
	}
	eventDelivery(): EventDelivery {
		return {
			events: this.releaseEvents(),
			repositories: this.store.repositories.readable(),
			repository: id => this.store.repositories.get(id),
			packagePublished: (repositoryId, reference, version) =>
				this.coordinators.packagePublished(repositoryId, reference.registry, reference.name, version),
			openIssue: (ready, deliveryId, issue) =>
				this.coordinators.openSubscriptionIssue(ready.id, ready.name, deliveryId, issue),
			enqueue: (ready, execution) => this.enqueue(ready, execution),
		};
	}
	event(event: AutomationEvent): Effect.Effect<void, DomainError> {
		return deliverEvent(this.eventDelivery(), event).pipe(
			Effect.withSpan('release.event', { attributes: { eventId: event.id } }),
			Effect.annotateLogs({ eventId: event.id }),
		);
	}
	get scheduled(): Effect.Effect<void, DomainError> {
		return sweep(this);
	}
}

export interface AutomationDependencies {
	readonly authentication: AuthenticationDependencies;
	readonly store: Store;
	readonly vault: Vault;
	readonly gateway: RepositoryGateway;
	readonly credentials: CredentialStore;
	readonly grants: GrantStore;
	readonly secretDeliveries: SecretDeliveryStore;
	readonly schedules: ScheduleStore;
	readonly onboarding: OnboardingStore;
	readonly changes: ChangeLog;
	readonly transport: Fetcher;
	readonly coordinators: CoordinatorClient['Service'];
}

export class ApplicationConfiguration extends Context.Service<ApplicationConfiguration, {
	readonly env: ParsedAutomationBindings;
	readonly defer?: (work: Promise<void>) => void;
}>()('beepboop/ApplicationConfiguration') {}

export class HttpTransport
	extends Context.Service<HttpTransport, { readonly fetch: Fetcher }>()('beepboop/HttpTransport')
{}
export class ApplicationVault extends Context.Service<ApplicationVault, Vault>()('beepboop/ApplicationVault') {}
export class Automation extends Context.Service<Automation, AutomationService>()('beepboop/Automation') {}

export const makeAutomation = Effect.gen(function*() {
	const { env, defer } = yield* ApplicationConfiguration;
	const db = yield* Database;
	const vault = yield* ApplicationVault;
	const auth = yield* Authentication;
	const github = yield* GitHubTransport;
	const app = yield* GitHubApp;
	const { fetch: transport } = yield* HttpTransport;
	const coordinators = yield* CoordinatorClient;
	return new AutomationService(env, {
		authentication: auth,
		store: new Store(db),
		vault,
		gateway: new RepositoryGateway(env, env.ownerId, transport, defer, github, app),
		credentials: new CredentialStore(db),
		grants: new GrantStore(db),
		secretDeliveries: new SecretDeliveryStore(db),
		schedules: new ScheduleStore(db),
		onboarding: new OnboardingStore(db),
		changes: new ChangeLog(db),
		transport,
		coordinators,
	}, defer);
});

export const automationLayer = Layer.effect(Automation, makeAutomation);

export const authenticationLayer = Layer.effect(
	Authentication,
	Effect.gen(function*() {
		const { env } = yield* ApplicationConfiguration;
		const db = yield* Database;
		const { fetch: transport } = yield* HttpTransport;
		return yield* authentication(env, db, transport);
	}),
);

export function applicationLayer(
	env: ParsedAutomationBindings,
	defer?: (work: Promise<void>) => void,
	transport: Fetcher = platformFetch,
) {
	const base = Layer.mergeAll(
		Layer.succeed(ApplicationConfiguration, { env, defer }),
		Layer.succeed(HttpTransport, { fetch: transport }),
		databaseLayer(env.DB),
		gitHubTransportLayer(transport),
		Layer.sync(GitHubApp, () => isolateGitHubApp(transport, env, env.ownerId)),
		CoordinatorClient.layer(id => env.AUTOMATION.getByName(String(id))),
	);
	const secrets = Layer.effect(
		ApplicationVault,
		Effect.gen(function*() {
			const db = yield* Database;
			return new Vault(
				new AuditStore(db),
				{ credentials: new CredentialStore(db), grants: new GrantStore(db), deliveries: new SecretDeliveryStore(db) },
				webCryptoCipher(env.vaultKeyring),
			);
		}),
	);

	return automationLayer.pipe(
		Layer.provide(Layer.mergeAll(secrets, authenticationLayer).pipe(Layer.provideMerge(base))),
	);
}

export function applicationLayerFromUnparsedBindings(
	env: AutomationBindings,
	defer?: (work: Promise<void>) => void,
	transport: Fetcher = platformFetch,
) {
	return Layer.unwrap(Effect.gen(function*() {
		const vaultKeyring = yield* Effect.fromResult(parseVaultKeyring(env)).pipe(
			Effect.mapError(problem => precondition(describeVaultKeyringProblem(problem))),
		);
		const ownerId = yield* Schema.decodeEffect(ownerIdBinding)(env.OWNER_ID).pipe(
			Effect.mapError(() => precondition('OWNER_ID must be a positive integer')),
		);
		return applicationLayer({ ...env, vaultKeyring, ownerId }, defer, transport);
	}));
}

export function withAutomation<A, E, R>(
	use: (service: AutomationService) => Effect.Effect<A, E, R>,
): Effect.Effect<A, E, R | Automation> {
	return Effect.flatMap(Automation, use);
}
