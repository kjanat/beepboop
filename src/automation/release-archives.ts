import { Clock, Context, Effect, Layer } from 'effect';
import { RefPublication } from '@/automation/ref-publication.ts';
import { Automation } from '@/automation/service.ts';
import { selectorKey } from '@/domain/package-identity.ts';
import { retryable } from '@/domain/problems/classify.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { logFailure } from '@/domain/problems/failure-log.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import { readReleaseById } from '@/github/release-resources.ts';
import { uploadReleaseAsset } from '@/github/releases.ts';
import type { GitHubRelease } from '@/github/resources.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { Keyspace } from '@/persistence/durable/keyspace.ts';
import { DurableStorage } from '@/persistence/durable/storage.ts';
import {
	maxArchiveBytes,
	publicationArchive,
	registryReleaseAsset,
	verifiedArchive,
} from '@/publication/registries/release-asset.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { workflowArchive } from '@/release/distribution/artifact.ts';
import { inState, withoutReason } from '@/release/domain/execution/execution.ts';
import type { ArchiveCheck, Execution } from '@/release/domain/execution/types.ts';
import { managedReleaseForObservedTag, sameReleaseEvent } from '@/release/domain/identity-keys.ts';
import { releasePublicationCommit } from '@/release/domain/refs.ts';
import { AlarmPlanner } from '@/release/services/coordinator/alarm-planner.ts';
import { CoordinatorLock } from '@/release/services/coordinator/coordinator-lock.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

const pollInterval = 30_000;
const slowPollInterval = 10 * 60_000;

const sources = Effect.fnUntraced(function*(execution: Execution, dependencies: Execution[]) {
	const ready = dependencies.filter(source =>
		execution.dependencies.includes(source.id) && source.state === 'succeeded' && source.stream === execution.stream
		&& sameReleaseEvent(source, execution) && execution.workflow?.needs?.includes(source.operation)
	);
	const names = new Set<string>();
	return yield* Effect.forEach(execution.workflow?.releaseAssets ?? [], id => Effect.gen(function*() {
		const key = selectorKey(id);
		const [producer, other] = ready.filter(source =>
			source.workflow?.publications?.some(ref => selectorKey(ref) === key)
		);
		const [publication, duplicate] = producer?.publications.filter(entry => selectorKey(entry.id) === key) ?? [];
		if (!producer || other || !publication || duplicate || publication.version !== execution.version) {
			return yield* precondition(`Expected one matching upstream publication for ${id}`);
		}
		const archive = yield* publicationArchive(publication);
		const { filename: name, digest } = archive;
		if (names.has(name)) return yield* precondition(`Duplicate release asset name: ${name}`);
		names.add(name);
		const { version } = publication;
		const source = { producer: producer.id, package: key, version, digest, name };
		const prior = execution.archives?.find(check => check.package === key);
		if (
			prior
			&& (prior.producer !== producer.id || prior.version !== version || prior.digest !== digest || prior.name !== name)
		) {
			return yield* precondition(`Publication changed for ${name}`);
		}
		return { publication, source, prior, archive };
	}));
});

function matchesReceipt(check: ArchiveCheck, release: GitHubRelease) {
	const receipt = check.receipt;
	const asset = release.assets.find(item => item.name === check.name);
	return receipt && release.id === check.releaseId && asset?.id === receipt.assetId && asset.state === 'uploaded'
		&& asset.digest === receipt.digest && asset.size === receipt.size;
}

const make = Effect.gen(function*() {
	const automation = yield* Automation;
	const { gateway, dependencies: { transport } } = automation;
	const storage = yield* DurableStorage;
	const executions = yield* Executions;
	const refs = yield* RefPublication;
	const lock = yield* CoordinatorLock;
	const planner = yield* AlarmPlanner;
	const plan = Effect.fnUntraced(function*(execution: Execution) {
		return yield* sources(execution, yield* Effect.forEach(execution.dependencies, id => executions.get(id)));
	});

	const download = Effect.fnUntraced(function*(execution: Execution, check: ArchiveCheck) {
		const entry = (yield* plan(execution)).find(({ source }) => source.package === check.package);
		if (!entry) return yield* precondition(`Source changed for ${check.name}`);
		const { publication, archive } = entry;
		const name = publication.name.slice(publication.name.lastIndexOf('/') + 1);
		const inputs = execution.resolvedInputs?.filter(input =>
			(input.kind === 'package' && input.output === name)
			|| (input.kind === 'archive' && input.output === archive.filename)
		) ?? [];
		const input = inputs[0];
		if (!input) return yield* registryReleaseAsset(publication, transport);
		const unexpected = precondition(`Unexpected source for ${archive.filename}`);
		if (inputs.length !== 1 || !execution.dependencies.some(id => id === input.executionId)) return yield* unexpected;
		const producer = yield* executions.get(input.executionId);
		if (
			producer.state !== 'succeeded' || producer.operation !== input.operation || producer.stream !== execution.stream
			|| !(sameReleaseEvent(producer, execution) || managedReleaseForObservedTag(execution, producer))
			|| input.sourceSha !== (producer.checkoutSha ?? producer.sourceSha)
			|| input.version !== producer.version || producer.version !== execution.version
			|| input.artifact.runId !== producer.runId
		) {
			return yield* unexpected;
		}
		const { repository, repositoryId } = execution;
		const token = yield* gateway.token(repository, repositoryId, { actions: 'read' });
		const run = { repository, repositoryId, runId: input.artifact.runId };
		const files = yield* workflowArchive(gateway, run, input.artifact, token, maxArchiveBytes);
		if (!files) return yield* registryReleaseAsset(publication, transport);
		const content = files.get(archive.filename);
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
		for (const { source, publication, prior } of yield* plan(execution)) {
			if (!prior) {
				// Historical executions and workflow-created drafts have no receipt.
				const asset = yield* registryReleaseAsset(publication, transport);
				if (!asset) return yield* precondition(`Archive unavailable: ${source.name} (HTTP 404)`);
				yield* attach(execution, release, token, asset);
			} else if (!matchesReceipt(prior, release)) {
				return yield* precondition(`Missing or mismatched GitHub release asset: ${source.name}`);
			}
		}
	});

	const waiting = Effect.fnUntraced(function*(execution: Execution, all: Execution[], token: string) {
		const draft = execution.draftRelease;
		if (!draft || !execution.workflow?.releaseAssets?.length) return false;
		const now = yield* Clock.currentTimeMillis;
		const archives = (yield* sources(execution, all)).map(({ source, prior }): ArchiveCheck => {
			if (prior?.receipt && prior.releaseId === draft.id) return prior;
			return { ...source, releaseId: draft.id, nextCheck: now, deadline: now + slowPollInterval };
		});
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
		const draft = execution.draftRelease;
		if (draft?.id !== check.releaseId) return yield* precondition(`Draft changed for ${check.name}`);
		const asset = yield* download(execution, check);
		if (!asset) return undefined;
		const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'write' });
		const release = yield* readReleaseById(gateway, execution.repository, draft.id, token);
		if (
			!release || release.id !== draft.id || release.tag_name !== draft.tag
			|| release.target_commitish !== releasePublicationCommit(execution, yield* refs.completedRelease(execution))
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
				if ((check.nextCheck ?? Infinity) > now) continue;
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
					check.observation = error.problem.code === 'upstream' && error.detail && !error.message.includes(error.detail)
						? `${error.message} (${error.detail})`
						: error.message;
					if (!retryable(error)) {
						failure = check.observation;
						break;
					}
				} else {
					check.observation = 'Registry returned HTTP 404';
				}
				// After the initial propagation window, keep checking on a slower alarm.
				check.nextCheck = at + (at < check.deadline ? pollInterval : slowPollInterval);
			}
			yield* lock.serialized(Effect.gen(function*() {
				if (!structurallyEqual(execution, yield* active(id))) return;
				if (failure) { for (const check of archives) delete check.nextCheck; }
				const updated = { ...execution, archives };
				const pending = archives.filter(check => check.nextCheck !== undefined);
				if (pending.length) {
					const next = Math.min(...pending.map(check => check.nextCheck ?? Infinity));
					const reason = `Waiting for ${pending.map(check => `${check.name} (${check.observation})`).join(', ')}`;
					return yield* executions.put({ ...updated, reason }, [Keyspace.write(Keys.archiveWake, id, next)]);
				}
				const done = failure ? inState({ ...updated, reason: failure }, 'failed') : withoutReason(updated);
				yield* executions.put(done, [Keyspace.remove(Keys.archiveWake, id)]);
				if (!failure) yield* planner.requestReconcile(now);
			}));
		}
	});
	return { pending: (execution: Execution) => storage.has(Keys.archiveWake, execution.id), waiting, drain, verify };
});

export class ReleaseArchives
	extends Context.Service<ReleaseArchives, Effect.Success<typeof make>>()('beepboop/automation/ReleaseArchives')
{
	static readonly layer = Layer.effect(ReleaseArchives, make);
}
