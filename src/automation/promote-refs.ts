import { Effect, Option, Schema } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { prepareActions } from '@/automation/actions-distribution.ts';
import { RefPublication } from '@/automation/ref-publication.ts';
import { releaseAncestryProblem } from '@/automation/release-ancestry.ts';
import { runJobs } from '@/automation/run-jobs.ts';
import { Automation } from '@/automation/service.ts';
import { TagSigning } from '@/automation/tag-signing.ts';
import { gitFileModes } from '@/domain/git-file-modes.ts';
import { forbidden, precondition } from '@/domain/problems/domain-error.ts';
import { matchesRef, tagRefPrefix } from '@/domain/ref-pattern.ts';
import { createsLightweightVersionTags } from '@/domain/ref-policy.ts';
import { plannedTagOid } from '@/domain/refs.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { workflowRef } from '@/domain/workflow-path.ts';
import { readReleaseByTag } from '@/github/release-resources.ts';
import { classifyRun } from '@/github/run-state.ts';
import { TagSigner } from '@/github/signing.ts';
import { readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { DurableStorage } from '@/persistence/durable/storage.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { distributionArtifactMaximumBytes, workflowArchive } from '@/release/distribution/artifact.ts';
import type { DistributionArtifact } from '@/release/domain/distribution-files.ts';
import {
	confirmCapacityRetry,
	deriveExecution,
	inState,
	mergePublications,
	settleRun,
} from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import {
	managedReleaseForObservedTag,
	releaseTagTarget,
	resolveObservedExecution,
} from '@/release/domain/identity-keys.ts';
import { planRefs, tagPrefixes } from '@/release/domain/refs.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

const actionsArchive = Schema.fromJsonString(Schema.Struct({
	previous: Schema.NullOr(Schema.String),
	files: Schema.Array(
		Schema.Struct({ path: Schema.String, mode: Schema.Literals(gitFileModes), content: Schema.String }),
	),
}));

// A completion webhook and an owner request must select the same release, even after discovery advances.
export function promotionRelease(
	all: readonly Execution[],
	repositoryId: number,
	repository: string,
	sha: string,
	tag: string,
) {
	const releases = all.filter(e =>
		e.repositoryId === repositoryId && e.repository === repository && releaseTagTarget(e) === sha
		&& e.operation === releaseOperation && e.state === 'succeeded' && e.workflow?.refs?.phase === 'version'
		&& e.refPlan?.changes[0]?.name === tag
	);
	return releases.length === 1 ? releases[0] : undefined;
}

// Both callers supply only workflow identity and, for the Actions build, an artifact receipt.
export const promoteRefs = Effect.fn('promoteRefs')(function*(identity: RunIdentity, artifact?: DistributionArtifact) {
	const { repository, repositoryId, runId, runAttempt, sha } = identity;
	const { gateway, store } = yield* Automation;
	const storage = yield* DurableStorage;
	const signing = yield* TagSigning;
	const read = yield* gateway.token(repository, repositoryId, { contents: 'read', actions: 'read' });
	const run = yield* readWorkflowRunById(gateway, repository, runId, read);
	if (
		run.id !== runId || run.repository.id !== repositoryId || run.run_attempt !== runAttempt
		|| run.status !== 'in_progress' || run.head_sha !== sha || run.event !== identity.event
		|| identity.workflowRef !== `${repository}/${run.path}@${identity.ref}`
	) return yield* forbidden('Promotion workflow attempt changed');
	if (artifact) {
		const head = yield* gateway.defaultRevision(repository, repositoryId);
		if (head.sha !== sha && !(yield* gateway.contains(repository, repositoryId, sha, head.sha))) {
			return yield* forbidden('Promotion source is outside default branch ancestry');
		}
		const key = `actions:${runId}:${runAttempt}`;
		let frozen = yield* storage.get(Keys.promotion, key);
		if (!frozen) {
			const entries = yield* workflowArchive(
				gateway,
				identity,
				{ ...artifact, name: `actions-${runAttempt}` },
				read,
				distributionArtifactMaximumBytes,
			);
			const bytes = entries?.get('actions.json');
			if (!bytes || entries?.size !== 1) {
				return yield* precondition('Expected an Actions distribution artifact containing actions.json');
			}
			const build = yield* Schema.decodeEffect(actionsArchive)(bytes.toString('utf8')).pipe(
				Effect.mapError(error => precondition(`Invalid Actions archive: ${error.message}`)),
			);
			const signer = yield* (yield* TagSigner).current;
			if (Option.isNone(signer)) return yield* precondition('Actions distribution requires signing');
			const prepared = yield* prepareActions(gateway, identity, build.files, build.previous, signer.value);
			if (!prepared) return null;
			frozen = { plan: yield* signing.sign(prepared.plan), branch: prepared.branch, digest: artifact.digest };
			yield* storage.put(Keys.promotion, key, frozen);
		}
		if (frozen.digest !== artifact.digest || !frozen.branch) {
			return yield* precondition('Actions artifact differs from the frozen build');
		}
		yield* signing.publish(repositoryId, frozen.plan, frozen.branch);
		return frozen.plan;
	}
	const tag = identity.ref.slice(tagRefPrefix.length);
	const executions = yield* Executions;
	const release = promotionRelease(yield* executions.all, repositoryId, repository, sha, tag);
	if (!release?.version) return yield* forbidden('Expected one approved release for this tag');
	const ancestry = yield* releaseAncestryProblem(gateway, release, sha);
	if (ancestry === 'source') return yield* forbidden('Promotion source is outside default branch ancestry');
	if (ancestry === 'correction') {
		return yield* forbidden('Changelog correction is outside the approved release ancestry');
	}
	const stream = release.configuration.streams[release.stream];
	const bindings = Object.entries(stream?.workflows ?? {}).filter(([, binding]) =>
		binding.mode === 'observe' && binding.needs?.length === 1 && binding.needs[0] === releaseOperation
		&& binding.refs?.phase === 'aliases' && binding.refs.promotionJob
		&& workflowRef(repository, binding.file, identity.ref) === identity.workflowRef
		&& matchesRef(binding.ref ?? '', identity.ref)
	);
	const [selected] = bindings;
	if (!selected || bindings.length !== 1) return yield* forbidden('No approved promotion for this workflow');
	const [operation, binding] = selected;
	const policy = binding.refs;
	if (!policy?.promotionJob || policy.prefix + release.version !== tag) {
		return yield* forbidden('No approved promotion for this workflow');
	}
	if (release.releaseCancelledBy || (yield* executions.releaseStopped(release))) {
		return yield* forbidden('Release cancelled before promotion');
	}
	const trigger = { kind: 'observed', runId } as const;
	const { id, existing } = yield* resolveObservedExecution(
		executions.stored,
		repositoryId,
		release.stream,
		operation,
		trigger,
	);
	let observer = existing;
	if (!observer && identity.event === 'workflow_dispatch') {
		// Owner resumes have no tag-push registration. Use the approved release's frozen
		// configuration and the same identity the completed-run webhook will look up.
		const revision = yield* store.repositories.get(repositoryId);
		if (!revision) return yield* forbidden('Release repository is no longer enrolled');
		const created = yield* deriveExecution(release, revision, {
			stream: release.stream,
			operation,
			trigger,
			sourceSha: sha,
			version: release.version,
			observed: true,
			observedIdentity: { id, read: executions.stored },
		});
		observer = inState({
			...created,
			dependencies: [release.id],
			runId,
			runAttempt,
			workflowSha: identity.workflowSha,
			refNamespace: 'tags',
		}, 'running');
	} else if (
		observer && identity.event === 'workflow_dispatch' && observer.runAttempt !== undefined
		&& !observer.recoveryTag
		&& (runAttempt > observer.runAttempt
			|| (runAttempt === observer.runAttempt && observer.state === 'running' && observer.workflowSha === undefined))
		&& ['failed', 'blocked', 'uncertain', 'running'].includes(observer.state)
		&& (observer.workflowSha === undefined || observer.workflowSha === identity.workflowSha)
	) {
		// Polling can already have advanced the attempt before promotion registers its workflow SHA.
		// Keep the original release binding and receipts, but recheck the new attempt's jobs below.
		observer = settleRun({
			...confirmCapacityRetry(observer, runAttempt),
			runAttempt,
			workflowSha: identity.workflowSha,
			publications: observer.publications.filter(publication => publication.outcome === 'succeeded'),
		}, classifyRun(run));
	}
	if (
		!observer || observer.runId !== runId || observer.runAttempt !== runAttempt
		|| observer.workflowSha !== identity.workflowSha || observer.state !== 'running'
		|| observer.configurationSha !== release.configurationSha || observer.operation !== operation
		|| observer.dependencies.length !== 1 || observer.dependencies[0] !== release.id
		|| !managedReleaseForObservedTag(observer, release) || observer.workflow?.file !== binding.file
		|| observer.releaseCancelledBy || (yield* executions.releaseStopped(observer))
	) return yield* forbidden('Promotion requires the registered release run');
	const jobs = (yield* runJobs(gateway, repository, run, read)).filter(job => job.name === policy.promotionJob);
	if (jobs.length !== 1 || jobs[0]?.status !== 'completed' || jobs[0].conclusion !== 'success') {
		return yield* precondition(`Required promotion job ${policy.promotionJob} did not succeed`);
	}
	const published = yield* readReleaseByTag(gateway, repository, tag, read);
	if (!published?.immutable || published.draft || published.prerelease || published.tag_name !== tag) {
		return yield* precondition('Expected an immutable stable release');
	}
	const versionPlan = release.refPlan;
	const primary = versionPlan?.changes[0];
	const versionPolicy = release.workflow?.refs;
	if (
		!versionPlan || versionPlan.repository !== repository || versionPlan.executionId !== release.id
		|| versionPlan.version !== release.version || !primary || primary.commit !== sha
		|| versionPolicy?.phase !== 'version' || versionPolicy.prefix + release.version !== tag
		|| primary.annotated === createsLightweightVersionTags(versionPolicy)
		|| Boolean(versionPlan.distribution) !== Boolean(versionPolicy.distribution)
	) {
		return yield* precondition('Missing approved version tag object');
	}
	const oid = yield* plannedTagOid(primary, release.confirmedTagOid);
	if (!oid) return yield* precondition('Missing approved version tag object');
	const refs = yield* gateway.tagRefs(repository, repositoryId);
	const versionTag = refs.find(ref => ref.name === tag && ref.commit === sha && ref.oid === oid);
	if (!versionTag) return yield* precondition(`Version tag ${tag} differs from the approved release`);
	if (versionPlan.distribution) {
		const problem = yield* (yield* RefPublication).distributionProblem(release, versionPlan, refs);
		if (problem) return yield* precondition(problem);
	}
	if (primary.annotated) {
		yield* gateway.verifyTag(repository, repositoryId, oid, tag, sha, primary.signed);
	}
	const key = `aliases:${release.id}:${operation}`;
	let frozen = yield* storage.get(Keys.promotion, key);
	const prefixes = [
		...tagPrefixes(release.moduleTags ?? []),
		...Object.values(release.configuration.streams).map(entry => entry.release.workflow?.refs?.prefix ?? 'v'),
	];
	const changes = yield* planRefs(
		policy,
		release.version,
		sha,
		refs,
		prefixes,
		[],
		(path, commit) => gateway.file(repository, path, commit, read),
	);
	if (!frozen) {
		frozen = {
			plan: yield* signing.sign({ repository, executionId: release.id, version: release.version, changes, versionTag }),
		};
		yield* storage.put(Keys.promotion, key, frozen);
	}
	if (
		frozen.plan.repository !== repository || frozen.plan.executionId !== release.id
		|| frozen.plan.version !== release.version || frozen.plan.versionTag?.oid !== versionTag.oid
		|| frozen.plan.changes.length !== changes.length
		|| changes.some((change, index) => {
			const stored = frozen.plan.changes[index];
			return !stored || stored.name !== change.name || stored.commit !== change.commit
				|| stored.annotated !== change.annotated
				|| (change.signed !== undefined && stored.signed !== change.signed);
		})
	) return yield* precondition('Alias plan differs from the approved release');
	yield* signing.publish(repositoryId, frozen.plan);
	const publications = yield* mergePublications(observer.publications, [{
		id: `refs:${observer.operation}`,
		manager: 'workflow',
		name: repository,
		version: release.version,
		outcome: 'succeeded',
		required: true,
	}]);
	const refPlan = { ...frozen.plan, executionId: observer.id };
	yield* executions.put({ ...observer, refPlan, publications });
	return refPlan;
});
