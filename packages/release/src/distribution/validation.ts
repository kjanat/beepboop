import { Clock, Effect, Schema } from 'effect';
import { distributionPathProblem } from '@/domain/distribution-validation.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { DistributionEvidence } from '@/domain/refs.ts';
import { repositoryNamePattern } from '@/domain/repository-name.ts';
import { semVer } from '@/domain/version.ts';
import { GitHubRejection } from '@/github/execute.ts';
import { readExistingGitRef, readGitRef } from '@/github/git-ref-resources.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { createdSchema, gitCommitSchema, repositorySchema } from '@/github/resources.ts';
import type { Signer } from '@/github/signing.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { DistributionFile } from '@/release/domain/distribution-files.ts';

interface DistributionRequest {
	repository: string;
	repositoryId: number;
	sourceSha: string;
	sourceBranch?: string | undefined;
	version: string;
	paths: readonly string[];
	files: readonly DistributionFile[];
	signer: Signer;
}

type Gateway = Pick<RepositoryGateway, 'token' | 'endpoint' | 'file'>;

export function restoreDistributionBranch(
	gateway: Gateway,
	repository: string,
	branch: string,
	commit: string,
	token: string,
) {
	return gateway.endpoint(token, 'POST /repos/{owner}/{repo}/git/refs', {
		...restRepository(repository),
		...({ ref: `refs/heads/${branch}`, sha: commit }),
	}).pipe(
		Effect.flatMap(() => readExistingGitRef(gateway, repository, 'heads', branch, token)),
		Effect.catchIf(
			error => error instanceof GitHubRejection && error.status === 422,
			error =>
				readGitRef(gateway, repository, 'heads', branch, token).pipe(
					Effect.filterOrFail(ref => ref !== undefined, () => error),
				),
		),
	);
}

export function readDistributionMode(
	gateway: Gateway,
	repository: string,
	path: string,
	ref: string,
	token: string,
): Effect.Effect<DistributionFile['mode'], DomainError> {
	return Effect.gen(function*() {
		let tree = ref;
		const parts = path.split('/');
		for (const [index, part] of parts.entries()) {
			const entries = yield* readEndpoint(
				gateway,
				Schema.Struct({
					tree: Schema.Array(Schema.Struct({ path: Schema.String, mode: Schema.String, sha: Schema.String })),
				}),
				token,
				'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
				{ ...restRepository(repository), tree_sha: tree },
			);
			const entry = entries.tree.find(entry => entry.path === part);
			if (!entry) return undefined;
			if (index === parts.length - 1) {
				if (entry.mode === '100644' || entry.mode === '100755') return entry.mode;
				return yield* precondition(`Unsupported distribution file mode: ${path}`);
			}
			if (entry.mode !== '040000' || !shaPattern.test(entry.sha)) {
				return yield* precondition(`Unsupported distribution directory: ${path}`);
			}
			tree = entry.sha;
		}
		return undefined;
	});
}

function canonicalBase64(value: string): boolean {
	try {
		return btoa(atob(value)) === value;
	} catch {
		return false;
	}
}

/** Read bytes through Git blobs, including files omitted by the Contents API's size limit. */
export function readDistributionFile(
	gateway: Gateway,
	repository: string,
	path: string,
	ref: string,
	encoding: DistributionFile['encoding'],
	token: string,
): Effect.Effect<string, DomainError> {
	if (encoding !== 'base64') return gateway.file(repository, path, ref, token).pipe(Effect.map(value => value ?? ''));
	return Effect.gen(function*() {
		const metadata = yield* readEndpoint(
			gateway,
			Schema.NullOr(Schema.Struct({ sha: Schema.String, type: Schema.String })),
			token,
			'GET /repos/{owner}/{repo}/contents/{path}',
			{ ...restRepository(repository), path, ref },
		);
		if (metadata === null) return '';
		if (metadata.type !== 'file' || !shaPattern.test(metadata.sha)) {
			return yield* precondition(`Unsupported distribution source file: ${path}`);
		}
		const blob = yield* readEndpoint(
			gateway,
			Schema.Struct({ encoding: Schema.String, content: Schema.String }),
			token,
			'GET /repos/{owner}/{repo}/git/blobs/{file_sha}',
			{ ...restRepository(repository), file_sha: metadata.sha },
		);
		const content = blob.content.replace(re2(/\s/g), '');
		if (blob.encoding !== 'base64' || !canonicalBase64(content)) {
			return yield* precondition(`Unsupported distribution source encoding: ${path}`);
		}
		return content;
	});
}

function validateFiles(paths: readonly string[], files: readonly DistributionFile[]): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const permitted = new Set(paths);
		const problem = distributionPathProblem(paths);
		if (problem) return yield* precondition(problem);
		const incoming = new Set(files.map(file => file.path));
		if (
			incoming.size !== files.length || incoming.size !== permitted.size
			|| files.some(file => !permitted.has(file.path))
		) {
			return yield* precondition('Distribution files must match every configured path exactly once');
		}
		if (files.some(file => file.after.length === 0)) {
			return yield* precondition('Distribution files cannot be deleted or empty');
		}
		if (files.some(file => file.mode !== undefined && file.mode !== '100644' && file.mode !== '100755')) {
			return yield* precondition('Distribution file mode must be a regular file mode');
		}
		if (
			files.some(file => file.encoding === 'base64' && (!canonicalBase64(file.before) || !canonicalBase64(file.after)))
		) {
			return yield* precondition('Distribution file bytes must use canonical base64 encoding');
		}
	});
}

export function createDistribution(
	gateway: Gateway,
	request: DistributionRequest,
): Effect.Effect<DistributionEvidence, DomainError> {
	return Effect.gen(function*() {
		const { repository, repositoryId, sourceSha, paths, files, signer } = request;
		if (
			!repositoryNamePattern.test(repository) || !shaPattern.test(sourceSha) || !Number.isSafeInteger(repositoryId)
			|| repositoryId <= 0
		) {
			return yield* precondition('Distribution requires a repository identity and exact reviewed source commit');
		}
		const version = yield* fromSync(() => Schema.decodeSync(semVer)(request.version));
		yield* validateFiles(paths, files);
		const token = yield* gateway.token(repository, repositoryId, { contents: 'write' });

		const metadata = yield* readEndpoint(gateway, repositorySchema, token, 'GET /repos/{owner}/{repo}', {
			...restRepository(repository),
		});
		if (metadata.id !== repositoryId || metadata.full_name.toLowerCase() !== repository.toLowerCase()) {
			return yield* precondition('Distribution repository identity changed');
		}
		const defaultBranch = metadata.default_branch;
		const branch = request.sourceBranch ?? defaultBranch;
		// GitHub can delete the correction branch when the PR merges during the release.
		if (request.sourceBranch && !(yield* readGitRef(gateway, repository, 'heads', branch, token))) {
			yield* restoreDistributionBranch(gateway, repository, branch, sourceSha, token);
		}

		const assertHead = readExistingGitRef(gateway, repository, 'heads', branch, token).pipe(
			Effect.flatMap(head =>
				head.object.type === 'commit' && head.object.sha === sourceSha
					? Effect.void
					: Effect.fail(precondition(
						branch === defaultBranch
							? 'Default branch changed from the reviewed distribution source'
							: `Branch ${branch} changed from the reviewed distribution source`,
					))
			),
		);
		yield* assertHead;
		const source = yield* readEndpoint(
			gateway,
			gitCommitSchema,
			token,
			'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
			{ ...restRepository(repository), commit_sha: sourceSha },
		);
		for (const file of files) {
			if (
				(yield* readDistributionFile(gateway, repository, file.path, sourceSha, file.encoding, token)) !== file.before
			) {
				return yield* precondition(`Distribution source file changed: ${file.path}`);
			}
		}
		const identity = yield* signer.identity;
		const user = re2(/^([^<>\r\n]+) <([^<>\s]+)>$/).exec(identity.userId);
		const name = user?.[1], email = user?.[2];
		if (!name || !email) return yield* precondition('The signing key needs a user ID with a name and email');
		const clock = yield* Clock.Clock;
		const seconds = Math.floor(clock.currentTimeMillisUnsafe() / 1000);
		const author = { name, email, date: new Date(seconds * 1000).toISOString().replace('.000Z', 'Z') };
		const tagger = `${identity.userId} ${seconds} +0000`;
		const signedCommit = (tree: string, parents: string[], message: string) =>
			Effect.gen(function*() {
				const body = `${message}\n`;
				const payload = `tree ${tree}\n${
					parents.map(parent => `parent ${parent}\n`).join('')
				}author ${tagger}\ncommitter ${tagger}\n\n${body}`;
				const signature = yield* signer.sign(payload, `beepboop:${repository}`);
				const created = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/commits', {
					...restRepository(repository),
					...({
						message: body,
						tree,
						parents,
						author,
						committer: author,
						signature,
					}),
				});
				const verified = yield* readEndpoint(
					gateway,
					gitCommitSchema,
					token,
					'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
					{ ...restRepository(repository), commit_sha: created.sha },
				);
				if (verified.verification.verified !== true) {
					return yield* precondition(`GitHub did not verify distribution signature on ${created.sha}`);
				}
				if (
					verified.tree.sha !== tree || verified.parents.length !== parents.length
					|| verified.parents.some((parent, i) => parent.sha !== parents[i])
				) {
					return yield* precondition(
						`Created distribution commit differs from the signed tree or parents: ${created.sha}`,
					);
				}
				return created.sha;
			});
		const entries = yield* Effect.forEach(files, file => Effect.gen(function*() {
			const entry = { path: file.path, mode: file.mode ?? '100644', type: 'blob' as const };
			if (file.encoding !== 'base64') return { ...entry, content: file.after };
			const blob = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/blobs', {
				...restRepository(repository),
				...({
					encoding: 'base64',
					content: file.after,
				}),
			});
			return { ...entry, sha: blob.sha };
		}));
		const tree = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/trees', {
			...restRepository(repository),
			...({
				base_tree: source.tree.sha,
				tree: entries,
			}),
		});
		const commit = yield* signedCommit(tree.sha, [sourceSha], `Build ${version} distribution`);
		const ancestryCommit = yield* signedCommit(
			source.tree.sha,
			[sourceSha, commit],
			`Record ${version} distribution ancestry`,
		);
		yield* assertHead;
		return { sourceSha, commit, tree: tree.sha, ancestryCommit, branch, expected: sourceSha };
	});
}
