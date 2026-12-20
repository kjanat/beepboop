import { Clock, Context, Effect, Layer, Schema } from 'effect';
import { Automation } from '@/automation/service.ts';
import { selectorKey } from '@/domain/package-identity.ts';
import { fromPromise, fromSync, retryable } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { logFailure } from '@/domain/problems/failure-log.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import { readReleaseById } from '@/github/release-resources.ts';
import { uploadReleaseAsset } from '@/github/releases.ts';
import type { GitHubRelease } from '@/github/resources.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { Keyspace } from '@/persistence/durable/keyspace.ts';
import { DurableStorage } from '@/persistence/durable/storage.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import {
	maxArchiveBytes,
	publicationArchive,
	registryReleaseAsset,
	verifiedArchive,
} from '@/publication/registries/release-asset.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { filesFromZip } from '@/release/distribution/zip.ts';
import { inState, withoutReason } from '@/release/domain/execution/execution.ts';
import type { ArchiveCheck, Execution } from '@/release/domain/execution/types.ts';
import { sameReleaseEvent } from '@/release/domain/identity-keys.ts';
import { releaseCommit } from '@/release/domain/refs.ts';
import { AlarmPlanner } from '@/release/services/coordinator/alarm-planner.ts';
import { CoordinatorLock } from '@/release/services/coordinator/coordinator-lock.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

const archiveWait = 10 * 60_000;
const pollInterval = 30_000;

const sources = Effect.fnUntraced(function*(execution: Execution, dependencies: Execution[]) {
	const names = new Set<string>();
	return yield* Effect.forEach(execution.workflow?.releaseAssets ?? [], id => Effect.gen(function*() {
		const key = selectorKey(id);
		const producers = dependencies.filter(source =>
			execution.dependencies.includes(source.id) && source.state === 'succeeded' && source.stream === execution.stream
			&& sameReleaseEvent(source, execution) && execution.workflow?.needs?.includes(source.operation)
			&& source.workflow?.publications?.some(ref => selectorKey(ref) === key)
		);
		const producer = producers[0];
		const matches = producer?.publications.filter(entry => selectorKey(entry.id) === key) ?? [];
		const publication = matches[0];
		if (
			!producer || producers.length !== 1 || matches.length !== 1 || !publication
			|| publication.version !== execution.version
		) {
			return yield* precondition(`Expected one matching upstream publication for ${id}`);
		}
		const { filename, digest } = yield* publicationArchive(publication);
		if (names.has(filename)) return yield* precondition(`Duplicate release asset name: ${filename}`);
		names.add(filename);
		return {
			publication,
			source: { producer: producer.id, package: key, version: publication.version, digest, name: filename },
		};
	}));
});

type ArchiveSource = Pick<ArchiveCheck, 'producer' | 'package' | 'version' | 'digest' | 'name'>;

function matchesSource(check: ArchiveCheck, source: ArchiveSource) {
	return check.producer === source.producer && check.package === source.package && check.version === source.version
		&& check.digest === source.digest && check.name === source.name;
}

function matchesReceipt(check: ArchiveCheck, release: GitHubRelease) {
	const receipt = check.receipt;
	const asset = release.assets.find(item => item.name === check.name);
	return receipt && release.id === check.releaseId && asset?.id === receipt.assetId && asset.state === 'uploaded'
		&& asset.digest === receipt.digest && asset.size === receipt.size;
}

export class ReleaseArchives extends Context.Service<ReleaseArchives, {
	readonly pending: (execution: Execution) => Effect.Effect<boolean, DomainError>;
	readonly waiting: (
		execution: Execution,
		dependencies: Execution[],
		token: string,
	) => Effect.Effect<boolean, DomainError>;
	readonly drain: (now: number) => Effect.Effect<void, DomainError>;
	readonly verify: (execution: Execution, release: GitHubRelease, token: string) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/ReleaseArchives') {
	static readonly layer = Layer.effect(
		ReleaseArchives,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const { gateway, dependencies: { transport } } = automation;
			const storage = yield* DurableStorage;
			const executions = yield* Executions;
			const lock = yield* CoordinatorLock;
			const planner = yield* AlarmPlanner;
			const dependencies = (execution: Execution) => Effect.forEach(execution.dependencies, id => executions.get(id));

			// The package output ID is stable across versions. The ZIP entry must match the exact archive.
			const download = Effect.fnUntraced(function*(execution: Execution, publication: Publication) {
				const archive = yield* publicationArchive(publication);
				const name = publication.name.slice(publication.name.lastIndexOf('/') + 1);
				const inputs = execution.resolvedInputs?.filter(input =>
					(input.kind === 'package' && input.output === name)
					|| (input.kind === 'archive' && input.output === archive.filename)
				) ?? [];
				const input = inputs[0];
				if (!input) return yield* registryReleaseAsset(publication, transport);
				if (inputs.length !== 1 || input.sourceSha !== execution.sourceSha || input.version !== execution.version) {
					return yield* precondition(`Unexpected source for ${archive.filename}`);
				}
				const { artifact } = input;
				const token = yield* gateway.token(execution.repository, execution.repositoryId, { actions: 'read' });
				const metadata = yield* readEndpoint(
					gateway,
					Schema.NullOr(Schema.Struct({
						id: Schema.Finite,
						name: Schema.String,
						digest: Schema.String,
						expired: Schema.Boolean,
						workflow_run: Schema.Struct({ id: Schema.Finite, repository_id: Schema.Finite, head_sha: Schema.String }),
					})),
					token,
					'GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}',
					{
						...restRepository(execution.repository),
						artifact_id: artifact.id,
					},
				);
				if (!metadata || metadata.expired) return yield* registryReleaseAsset(publication, transport);
				if (
					metadata.id !== artifact.id || metadata.name !== artifact.name || metadata.digest !== artifact.digest
					|| metadata.workflow_run.id !== artifact.runId
					|| metadata.workflow_run.repository_id !== execution.repositoryId
					|| metadata.workflow_run.head_sha !== input.sourceSha
				) {
					return yield* precondition(`Unexpected artifact identity for ${archive.filename}`);
				}
				const bytes = yield* gateway.downloadWorkflowArtifact(
					execution.repository,
					artifact.id,
					token,
					maxArchiveBytes,
				);
				const hash = yield* fromPromise(() => sha256Hex(new Uint8Array(bytes)));
				if (`sha256:${hash}` !== artifact.digest) {
					return yield* precondition(`Artifact digest mismatch for ${archive.filename}`);
				}
				const content = (yield* fromSync(() => filesFromZip(bytes))).get(archive.filename);
				if (!content) return yield* precondition(`Artifact is missing ${archive.filename}`);
				return yield* verifiedArchive(archive, new Uint8Array(content));
			});

			const attach = Effect.fnUntraced(function*(
				execution: Execution,
				release: GitHubRelease,
				token: string,
				asset: Effect.Success<ReturnType<typeof verifiedArchive>>,
			) {
				let current = release.assets.find(item => item.name === asset.name);
				if (!current && release.draft) {
					yield* uploadReleaseAsset(transport, execution.repository, asset, asset.content, release.id, token);
					const updated = yield* readReleaseById(gateway, execution.repository, release.id, token);
					if (updated?.id !== release.id) return yield* precondition('Draft GitHub release no longer exists');
					current = updated.assets.find(item => item.name === asset.name);
				}
				if (
					current?.state !== 'uploaded' || current.digest !== asset.digest || current.size !== asset.content.byteLength
				) {
					return yield* precondition(`Missing or mismatched GitHub release asset: ${asset.name}`);
				}
				return { assetId: current.id, digest: asset.digest, size: asset.content.byteLength };
			});

			const verify = Effect.fnUntraced(function*(execution: Execution, release: GitHubRelease, token: string) {
				if (!execution.workflow?.releaseAssets?.length) return;
				for (const { source, publication } of yield* sources(execution, yield* dependencies(execution))) {
					const check = execution.archives?.find(entry => entry.package === source.package);
					if (check) {
						if (!matchesSource(check, source) || !matchesReceipt(check, release)) {
							return yield* precondition(`Missing or mismatched GitHub release asset: ${source.name}`);
						}
						continue;
					}
					// Historical executions and drafts planned by the workflow itself have no receipt.
					const asset = yield* registryReleaseAsset(publication, transport);
					if (!asset) return yield* precondition(`Archive unavailable: ${source.name} (HTTP 404)`);
					yield* attach(execution, release, token, asset);
				}
			});

			const waiting = Effect.fnUntraced(function*(execution: Execution, all: Execution[], token: string) {
				const draft = execution.draftRelease;
				if (!draft || !execution.workflow?.releaseAssets?.length) return false;
				const now = yield* Clock.currentTimeMillis;
				const archives: ArchiveCheck[] = [];
				for (const { source } of yield* sources(execution, all)) {
					const prior = execution.archives?.find(check => check.package === source.package);
					if (prior && !matchesSource(prior, source)) {
						return yield* precondition(`Publication changed for ${source.name}`);
					}
					archives.push(
						prior?.receipt && prior.releaseId === draft.id ? prior : {
							...source,
							releaseId: draft.id,
							nextCheck: now,
							deadline: now + archiveWait,
						},
					);
				}
				const pending = archives.filter(check => !check.receipt);
				if (!pending.length) return false;
				const tag = yield* readGitRef(gateway, execution.repository, 'tags', draft.tag, token);
				const tagOid = draft.tagOid ?? tag?.object.sha;
				yield* executions.put({
					...execution,
					draftRelease: { ...draft, tagOid },
					archives,
					reason: `Checking release archives: ${pending.map(check => check.name).join(', ')}`,
				}, [Keyspace.write(Keys.archiveWake, execution.id, now)]);
				return true;
			});

			const active = Effect.fnUntraced(function*(id: string) {
				const execution = yield* executions.get(id);
				if (
					execution.state !== 'ready' || execution.releaseCancelledBy || !execution.draftRelease
					|| (yield* executions.releaseStopped(execution)) || (yield* automation.suspended(execution.repositoryId))
				) {
					return undefined;
				}
				return execution;
			});

			const stage = Effect.fnUntraced(function*(execution: Execution, check: ArchiveCheck) {
				const plan = yield* sources(execution, yield* dependencies(execution));
				const entry = plan.find(item => matchesSource(check, item.source));
				const draft = execution.draftRelease;
				if (!entry || !draft || draft.id !== check.releaseId) {
					return yield* precondition(`Source changed for ${check.name}`);
				}
				const asset = yield* download(execution, entry.publication);
				if (!asset) return undefined;
				const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'write' });
				const release = yield* readReleaseById(gateway, execution.repository, draft.id, token);
				if (
					!release || release.id !== draft.id || release.tag_name !== draft.tag
					|| release.target_commitish !== releaseCommit(execution)
				) {
					return yield* precondition('Draft GitHub release no longer matches the release operation');
				}
				if (draft.tagOid) {
					const tag = yield* readGitRef(gateway, execution.repository, 'tags', draft.tag, token);
					if (tag?.object.sha !== draft.tagOid) {
						return yield* precondition('Release tag changed before GitHub publication');
					}
				}
				if (!structurallyEqual(execution, yield* active(execution.id))) return undefined;
				return yield* attach(execution, release, token, asset);
			});

			// The alarm owns staging. The lock protects the snapshot and commit, never the transfer.
			const drain = Effect.fnUntraced(function*(now: number) {
				for (const { id, value: due } of yield* storage.list(Keys.archiveWake)) {
					if (due > now) continue;
					const execution = yield* lock.serialized(Effect.gen(function*() {
						const current = yield* active(id);
						if (!current?.archives) yield* storage.remove(Keys.archiveWake, id);
						return current;
					}));
					if (!execution?.archives) continue;
					const archives = structuredClone(execution.archives);
					let failure: string | undefined;
					for (const check of archives) {
						if (check.nextCheck === undefined || check.nextCheck > now) continue;
						if (now >= check.deadline) {
							failure = `Timed out waiting for ${check.name} (${
								check.observation ?? 'no response'
							}). Retry the GitHub release when the archive is available.`;
							break;
						}
						const result = yield* Effect.result(stage(execution, check));
						const at = yield* Clock.currentTimeMillis;
						delete check.nextCheck;
						if (result._tag === 'Success' && result.success) {
							check.receipt = result.success;
							delete check.observation;
							continue;
						}
						if (result._tag === 'Failure') {
							const error = result.failure;
							yield* logFailure('release.archive-transfer-failed', error, { executionId: id, archive: check.name });
							check.observation =
								error.problem.code === 'upstream' && error.detail && !error.message.includes(error.detail)
									? `${error.message} (${error.detail})`
									: error.message;
							if (!retryable(error)) {
								failure = check.observation;
								break;
							}
						} else {
							check.observation = 'Registry returned HTTP 404';
						}
						check.nextCheck = Math.min(at + pollInterval, check.deadline);
					}
					yield* lock.serialized(Effect.gen(function*() {
						if (!structurallyEqual(execution, yield* active(id))) return;
						if (failure) { for (const check of archives) delete check.nextCheck; }
						const pending = archives.filter(check => check.nextCheck !== undefined);
						const next = Math.min(...pending.map(check => check.nextCheck ?? Infinity));
						const reason = failure
							?? `Waiting for ${pending.map(check => `${check.name} (${check.observation})`).join(', ')}`;
						const updated = { ...execution, archives };
						yield* executions.put(
							failure
								? inState({ ...updated, reason }, 'failed')
								: pending.length
								? { ...updated, reason }
								: withoutReason(updated),
							[
								!failure && pending.length
									? Keyspace.write(Keys.archiveWake, id, next)
									: Keyspace.remove(Keys.archiveWake, id),
							],
						);
						if (!failure && !pending.length) yield* planner.requestReconcile(now);
					}));
				}
			});
			return ReleaseArchives.of({
				pending: execution => storage.has(Keys.archiveWake, execution.id),
				waiting,
				drain,
				verify,
			});
		}),
	);
}
