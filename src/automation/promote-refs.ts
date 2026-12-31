import { Effect, Option, Schema } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { prepareActions } from '@/automation/actions-distribution.ts';
import { Automation } from '@/automation/service.ts';
import { TagSigning } from '@/automation/tag-signing.ts';
import { gitFileModes } from '@/domain/git-file-modes.ts';
import { forbidden, precondition } from '@/domain/problems/domain-error.ts';
import { TagSigner } from '@/github/signing.ts';
import { readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { DurableStorage } from '@/persistence/durable/storage.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { distributionArtifactMaximumBytes, workflowArchive } from '@/release/distribution/artifact.ts';
import type { DistributionArtifact } from '@/release/domain/distribution-files.ts';

const actionsArchive = Schema.fromJsonString(Schema.Struct({
	previous: Schema.NullOr(Schema.String),
	files: Schema.Array(
		Schema.Struct({ path: Schema.String, mode: Schema.Literals(gitFileModes), content: Schema.String }),
	),
}));

export const promoteRefs = Effect.fn('promoteRefs')(function*(identity: RunIdentity, artifact: DistributionArtifact) {
	const { repository, repositoryId, runId, runAttempt, sha } = identity;
	const { gateway } = yield* Automation;
	const storage = yield* DurableStorage;
	const signing = yield* TagSigning;
	const read = yield* gateway.token(repository, repositoryId, { contents: 'read', actions: 'read' });
	const run = yield* readWorkflowRunById(gateway, repository, runId, read);
	if (
		run.id !== runId || run.repository.id !== repositoryId || run.run_attempt !== runAttempt
		|| run.status !== 'in_progress' || run.head_sha !== sha || run.event !== identity.event
		|| identity.workflowRef !== `${repository}/${run.path}@${identity.ref}`
	) return yield* forbidden('Promotion workflow attempt changed');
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
});
