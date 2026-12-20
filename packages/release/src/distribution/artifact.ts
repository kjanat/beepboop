import { Effect, Schema } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { validDistributionArtifact } from '@/domain/distribution-validation.ts';
import { gitFileModes } from '@/domain/git-file-modes.ts';
import { fromPromise, fromSync } from '@/domain/problems/classify.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { readDistributionFile } from '@/release/distribution/validation.ts';
import { filesFromZip, maxDirectoryEntries, maxDistributionFiles } from '@/release/distribution/zip.ts';
import type { DistributionArtifact, DistributionFile } from '@/release/domain/distribution-files.ts';

const manifestPath = 'beepboop-distribution.json';
export const distributionArtifactMaximumBytes = 8 * 1024 * 1024;
const manifestSchema = Schema.Struct({
	version: Schema.Literal(1),
	files: Schema.Array(Schema.Struct({ path: Schema.String, mode: Schema.Literals(gitFileModes) })),
});

type ProducerRun = Pick<RunIdentity, 'repository' | 'repositoryId' | 'runId'>;

export const workflowArchive = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	identity: RunIdentity | ProducerRun,
	artifact: { id: number; digest: string; name?: string },
	token: string,
	limit: number,
) {
	const { repository, repositoryId, runId } = identity;
	const metadata = yield* readEndpoint(
		gateway,
		Schema.NullOr(Schema.Struct({
			id: Schema.Finite,
			name: Schema.optional(Schema.String),
			digest: Schema.String,
			created_at: Schema.String,
			expired: Schema.Boolean,
			size_in_bytes: Schema.Finite,
			workflow_run: Schema.Struct({ id: Schema.Finite, repository_id: Schema.Finite, head_sha: Schema.String }),
		})),
		token,
		'GET /repos/{owner}/{repo}/actions/artifacts/{artifact_id}',
		{ ...restRepository(repository), artifact_id: artifact.id },
	);
	if (!metadata || metadata.expired) return;
	const label = artifact.name ? `Release artifact ${artifact.name}` : 'Distribution artifact';
	if (metadata.size_in_bytes > limit) {
		return yield* precondition(`${label} is ${metadata.size_in_bytes} bytes, exceeding the ${limit} byte limit`);
	}
	if (
		metadata.id !== artifact.id || metadata.digest !== artifact.digest
		|| (artifact.name !== undefined && metadata.name !== artifact.name) || metadata.workflow_run.id !== runId
		|| metadata.workflow_run.repository_id !== repositoryId
		|| ('runAttempt' in identity && metadata.workflow_run.head_sha !== identity.sha)
	) return yield* precondition(`${label} does not belong to this workflow run and digest`);
	if ('runAttempt' in identity) {
		const attempt = yield* readEndpoint(
			gateway,
			Schema.Struct({ run_started_at: Schema.String }),
			token,
			'GET /repos/{owner}/{repo}/actions/runs/{run_id}/attempts/{attempt_number}',
			{ ...restRepository(repository), run_id: runId, attempt_number: identity.runAttempt },
		);
		const createdAt = Date.parse(metadata.created_at), startedAt = Date.parse(attempt.run_started_at);
		if (!Number.isFinite(createdAt) || !Number.isFinite(startedAt) || createdAt < startedAt) {
			return yield* precondition('Distribution artifact predates this workflow attempt');
		}
		const currentRun = yield* readEndpoint(
			gateway,
			Schema.Struct({ run_attempt: Schema.Finite }),
			token,
			'GET /repos/{owner}/{repo}/actions/runs/{run_id}',
			{ ...restRepository(repository), run_id: runId },
		);
		if (currentRun.run_attempt !== identity.runAttempt) {
			return yield* precondition('Distribution artifact belongs to a different workflow attempt');
		}
	} else {
		// The producer may run a newer workflow while checking out the original release source.
		const run = yield* readWorkflowRunById(gateway, repository, runId, token);
		if (run.id !== runId || run.repository.id !== repositoryId || run.head_sha !== metadata.workflow_run.head_sha) {
			return yield* precondition(`${label} does not match its producer run`);
		}
	}
	const bytes = yield* gateway.downloadWorkflowArtifact(repository, artifact.id, token, limit);
	const hash = yield* fromPromise(() => sha256Hex(new Uint8Array(bytes)));
	if (`sha256:${hash}` !== artifact.digest) return yield* precondition(`${label} digest mismatch`);
	return yield* fromSync(() => filesFromZip(bytes));
});

export function readDistributionArtifact(
	gateway: RepositoryGateway,
	input: {
		artifact: DistributionArtifact;
		identity: RunIdentity;
		sourceSha: string;
		paths: readonly string[];
	},
) {
	return Effect.gen(function*() {
		const { artifact, identity, sourceSha, paths } = input;
		if (paths.some(path => path === manifestPath || path.startsWith(`${manifestPath}/`))) {
			return yield* precondition(
				'beepboop-distribution.json is reserved for artifact transport metadata; use direct-file transport to publish that path',
			);
		}
		if (!paths.length || paths.length > maxDistributionFiles || new Set(paths).size !== paths.length) {
			return yield* precondition('Distribution artifacts require 1 to 64 distinct configured files');
		}
		const directories = new Set(paths.flatMap(path => {
			const parts = path.split('/');
			return parts.slice(0, -1).map((_, index) => parts.slice(0, index + 1).join('/'));
		}));
		if (directories.size > maxDirectoryEntries) {
			return yield* precondition('Distribution artifact paths require more than 128 directories');
		}
		if (!validDistributionArtifact(artifact.id, artifact.digest)) {
			return yield* precondition('Invalid distribution artifact ID or digest');
		}
		const token = yield* gateway.token(identity.repository, identity.repositoryId, {
			actions: 'read',
			contents: 'read',
		});
		const entries = yield* workflowArchive(
			gateway,
			identity,
			{ id: artifact.id, digest: `sha256:${artifact.digest}` },
			token,
			distributionArtifactMaximumBytes,
		);
		if (!entries) return yield* precondition('Distribution artifact does not belong to this workflow run and digest');
		const manifest = entries.get(manifestPath);
		if (!manifest?.byteLength || manifest.byteLength > 65_536) {
			return yield* precondition(
				'Distribution artifact requires a root beepboop-distribution.json manifest (at most 64 KiB)',
			);
		}
		const declared = yield* Schema.decodeEffect(Schema.fromJsonString(manifestSchema))(manifest.toString('utf8'))
			.pipe(
				Effect.mapError(() => precondition('Invalid distribution artifact manifest')),
			);
		const modes = new Map(declared.files.map(file => [file.path, file.mode]));
		if (modes.size !== declared.files.length || modes.size !== paths.length || paths.some(path => !modes.has(path))) {
			return yield* precondition('Distribution manifest must declare every configured path exactly once');
		}
		if (
			[...entries.keys()].some(path => path !== manifestPath && path !== 'attestation.json' && !paths.includes(path))
		) {
			return yield* precondition('Distribution artifact contains unconfigured files');
		}
		return yield* Effect.forEach(paths, path => Effect.gen(function*() {
			const file = entries.get(path);
			if (!file?.byteLength) return yield* precondition(`Distribution artifact is missing ${path}`);
			const mode = modes.get(path);
			if (!mode) return yield* precondition(`Distribution manifest is missing ${path}`);
			return {
				path,
				before: yield* readDistributionFile(gateway, identity.repository, path, sourceSha, 'base64', token),
				after: file.toString('base64'),
				encoding: 'base64',
				mode,
			} satisfies DistributionFile;
		}));
	});
}
