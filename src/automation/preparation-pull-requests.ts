import { Buffer } from 'node:buffer';
import { Effect, Schema } from 'effect';
import { GraphQL } from 'effect/graphql';
import { buildPreparedSnapshot } from '@/discovery/snapshot/builder.ts';
import { blobOid, digestText, maxVersionFileBytes } from '@/domain/compact-edit.ts';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { sha } from '@/domain/parsing/schema-result.ts';
import type { AutoMerge, PreparationMerge, PreparationResult } from '@/domain/preparation-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { logRecovered } from '@/domain/problems/failure-log.ts';
import type { AutoMergeMethod } from '@/domain/setup-terms.ts';
import { isWorkflowPath } from '@/domain/workflow-path.ts';
import { coAuthorTrailer } from '@/github/co-author.ts';
import { GitHubRejection } from '@/github/execute.ts';
import { readExistingGitRef, readGitRef } from '@/github/git-ref-resources.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import {
	blobTreeSchema,
	comparisonSchema,
	createdSchema,
	gitCommitSchema,
	namedSchema,
	pullSchema,
	ruleSchema,
} from '@/github/resources.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { repositoryRelativePath } from '@/kernel/path/relative-path.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { ManagedPreparation, PackedCommit } from '@/release/domain/execution/types.ts';

const autoMergeSchema = Schema.NullOr(mutableStruct({
	enablePullRequestAutoMerge: Schema.NullOr(mutableStruct({
		pullRequest: mutableStruct({ autoMergeRequest: Schema.NullOr(mutableStruct({ mergeMethod: Schema.String })) }),
	})),
}));
const EnablePullRequestAutoMerge = GraphQL.mutation('EnablePullRequestAutoMerge', {
	document: `mutation EnablePullRequestAutoMerge($id: ID!, $method: PullRequestMergeMethod!) {
		enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: $method }) {
			pullRequest { autoMergeRequest { mergeMethod } }
		}
	}`,
	variables: { id: Schema.String, method: Schema.String },
	result: autoMergeSchema,
});

export type PullRequestSubject = 'version PR' | 'setup PR' | 'workflow recovery PR';

function pullRequestNumber(
	repository: string,
	url: string,
	subject: PullRequestSubject,
): Effect.Effect<number, DomainError> {
	return Effect.gen(function*() {
		const parsed = URL.parse(url);
		const prefix = `/${repository}/pull/`;
		if (
			parsed?.origin !== 'https://github.com' || !parsed.pathname.startsWith(prefix)
			|| !re2(/^[1-9][0-9]*$/).test(parsed.pathname.slice(prefix.length))
		) return yield* precondition(`Invalid ${subject} identity`);
		return Number(parsed.pathname.slice(prefix.length));
	});
}
export type OpenOrUpdatedPullRequest = Decoded<typeof pullSchema>;
export interface PullRequestBranchPolicy {
	readonly editsAlreadyOnBranch: Edit[];
	readonly checkExistingBranchBeforeCommit: (branchHead: string, token: string) => Effect.Effect<void, DomainError>;
	readonly commitParent: 'branch-head' | 'snapshot';
	readonly forcePush: boolean;
	readonly checkBeforeBranchUpdate: (branchHead: string, token: string) => Effect.Effect<void, DomainError>;
	readonly pullRequestBody: (
		body: string,
		existing: OpenOrUpdatedPullRequest | undefined,
		token: string,
		head: string,
	) => Effect.Effect<string, DomainError>;
	readonly kind: 'setup' | 'version' | 'correction';
}
export const versionPullRequestBranchPolicy: PullRequestBranchPolicy = {
	editsAlreadyOnBranch: [],
	checkExistingBranchBeforeCommit: () => Effect.void,
	commitParent: 'branch-head',
	forcePush: false,
	checkBeforeBranchUpdate: () => Effect.void,
	pullRequestBody: body => Effect.succeed(body),
	kind: 'version',
};
type ReadArtifact = (ref: ArtifactRef) => Effect.Effect<Uint8Array, DomainError>;

export interface PullRequestDraft<R = never> {
	readonly readArtifact?: ReadArtifact;
	readonly snapshot: Pick<Snapshot, 'repository' | 'sha'>;
	readonly branch: string;
	readonly title: string;
	readonly body: string;
	readonly edits: Edit[];
	readonly expectedHead?: string | undefined;
	readonly createdAt?: number;
	readonly packed?: PackedCommit | undefined;
	readonly packedHead?: string | undefined;
	readonly checkpoint?: ((head: string, packed?: PackedCommit) => Effect.Effect<void, DomainError, R>) | undefined;
	readonly coAuthored?: boolean;
	readonly branchPolicy?: PullRequestBranchPolicy;
}
export function pullRequest<R = never>(
	gateway: RepositoryGateway,
	draft: PullRequestDraft<R>,
): Effect.Effect<{ url: string; head: string }, DomainError, R> {
	const {
		snapshot,
		branch,
		title,
		body,
		edits,
		expectedHead,
		checkpoint,
		coAuthored = false,
		branchPolicy = versionPullRequestBranchPolicy,
	} = draft;
	return Effect.gen(function*() {
		const { name, id } = snapshot.repository;
		const token = yield* gateway.token(name, id, {
			contents: 'write',
			pull_requests: 'write',
			...(edits.some(edit => isWorkflowPath(edit.path))
					|| branchPolicy.editsAlreadyOnBranch.some(edit => isWorkflowPath(edit.path))
				? { workflows: 'write' as const }
				: {}),
		});
		const existing = yield* readGitRef(gateway, name, 'heads', branch, token);
		const base = existing ? existing.object.sha : snapshot.sha;
		if (existing && draft.packedHead === base) {
			return yield* resumePreparation(gateway, snapshot, branch, title, body, base);
		}
		if (existing && (!expectedHead || expectedHead !== base)) {
			return yield* precondition('Branch changed; preserve user edits and review the conflict');
		}
		if (existing) yield* branchPolicy.checkExistingBranchBeforeCommit(base, token);
		const message = draft.packed?.message ?? (coAuthored
			? `${title}\n\n${coAuthorTrailer({ login: yield* gateway.ownerLogin(), id: gateway.ownerId })}`
			: title);
		const parent = branchPolicy.commitParent === 'snapshot' ? snapshot.sha : base;
		const pack = branchPolicy.kind === 'version' && draft.createdAt !== undefined && edits.some(edit => edit.splice);
		const inlineHead = pack
			? undefined
			: yield* editCommit(gateway, name, token, parent, edits, message, draft.readArtifact);
		const rules = yield* readEndpoint(
			gateway,
			Schema.NullOr(mutableArray(ruleSchema)),
			token,
			'GET /repos/{owner}/{repo}/rules/branches/{branch}',
			{ ...restRepository(name), branch: branch },
		);
		if (rules === null) {
			return yield* precondition('Branch rules unavailable; publication of the preparation branch stopped');
		}
		const signed = rules.some(rule => rule.type === 'required_signatures');
		// Only an unpublished checkpoint may switch to a verified GitHub
		// commit. A matching remote head was reconciled above.
		if (draft.packedHead && (!pack || (signed && existing))) {
			return yield* precondition('Cannot replay the checkpointed Git push under current branch rules');
		}
		if (pack && !signed && draft.createdAt !== undefined) {
			const timestamp = Math.floor(draft.createdAt / 1000);
			const author = draft.packed?.author ?? (yield* gateway.botIdentity.pipe(
				Effect.map(bot => `${bot.login} <${bot.email}> ${timestamp} +0000`),
			));
			const prepared = yield* gateway.preparePack(name, token, parent, edits, message, author, draft.readArtifact);
			const { head } = prepared;
			if (draft.packedHead && draft.packedHead !== head) {
				return yield* precondition('Rebuilt commit differs from the preparation checkpoint');
			}
			yield* branchPolicy.checkBeforeBranchUpdate(base, token);
			if (checkpoint) yield* checkpoint(head, { author, message });
			// A lost receive-pack response may already have published this exact commit.
			yield* prepared.push(`refs/heads/${branch}`, existing ? base : '0'.repeat(40)).pipe(
				Effect.catch(error => Effect.gen(function*() {
					const actual = yield* readGitRef(gateway, name, 'heads', branch, token);
					if (actual?.object.sha !== head) return yield* error;
				})),
			);
			return yield* finishPullRequest(gateway, snapshot, branch, title, body, head, token, branchPolicy);
		}
		const head = inlineHead ?? (yield* editCommit(gateway, name, token, parent, edits, message, draft.readArtifact));
		if (signed) {
			const { verification } = yield* readEndpoint(
				gateway,
				gitCommitSchema,
				token,
				'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
				{ ...restRepository(name), commit_sha: head },
			);
			if (verification.verified !== true) {
				return yield* precondition('Preparation commit does not satisfy the branch signature requirement');
			}
		}
		yield* branchPolicy.checkBeforeBranchUpdate(base, token);
		if (checkpoint) yield* checkpoint(head);
		if (existing) {
			yield* gateway.endpoint(token, 'PATCH /repos/{owner}/{repo}/git/refs/{ref}', {
				...restRepository(name),
				ref: `heads/${branch}`,
				...({ sha: head, force: branchPolicy.forcePush }),
			});
		} else {
			yield* gateway.endpoint(token, 'POST /repos/{owner}/{repo}/git/refs', {
				...restRepository(name),
				...({
					ref: `refs/heads/${branch}`,
					sha: head,
				}),
			});
		}
		return yield* finishPullRequest(gateway, snapshot, branch, title, body, head, token, branchPolicy);
	});
}
// Read only the directories on edited paths. GitHub may truncate a recursive
// tree even when each of these directory listings fits in a single response.
function editSource(gateway: RepositoryGateway, name: string, token: string, root: string) {
	type Entry = Decoded<typeof blobTreeSchema>['tree'][number];
	const directories = new Map<string, Map<string, Entry>>();
	return Effect.fnUntraced(function*(path: string) {
		if (!repositoryRelativePath(path)) return yield* precondition('Unsafe edit path');
		let tree = root;
		const parts = path.split('/');
		for (const [index, part] of parts.entries()) {
			let entries = directories.get(tree);
			if (!entries) {
				const listing = yield* readEndpoint(
					gateway,
					blobTreeSchema,
					token,
					'GET /repos/{owner}/{repo}/git/trees/{tree_sha}',
					{
						...restRepository(name),
						tree_sha: tree,
					},
				);
				if (listing.truncated) return yield* precondition(`Cannot validate ${path} against a truncated Git tree`);
				entries = new Map(listing.tree.map(entry => [entry.path, entry]));
				directories.set(tree, entries);
			}
			const entry = entries.get(part);
			if (!entry || index === parts.length - 1) return entry;
			if (entry.type !== 'tree' || entry.mode !== '040000') return yield* precondition(`Invalid parent of ${path}`);
			tree = entry.sha;
		}
		return undefined;
	});
}

// A legacy managed plan has no byteExact marker. Only repair the precise
// decoding difference that the immutable source object proves. Save both
// corrected strings so later release-set verification uses the same bytes.
export const restoreManagedSources = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	name: string,
	token: string,
	preparation: ManagedPreparation,
): Effect.fn.Return<ManagedPreparation, DomainError> {
	if (preparation.byteExact || preparation.head || preparation.result) return preparation;
	const { plan } = preparation;
	const commit = yield* readEndpoint(
		gateway,
		gitCommitSchema,
		token,
		'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
		{ ...restRepository(name), commit_sha: plan.sourceSha },
	);
	const source = editSource(gateway, name, token, commit.tree.sha);
	const edits = [];
	for (const edit of plan.edits) {
		const entry = yield* source(edit.path);
		if (edit.splice || !entry || entry.sha === digestText(edit.before)) {
			edits.push(edit);
			continue;
		}
		const before = `\uFEFF${edit.before}`;
		if (entry.sha !== digestText(before)) return yield* precondition(`File changed: ${edit.path}`);
		edits.push({ ...edit, before, after: `\uFEFF${edit.after}` });
	}
	return { ...preparation, byteExact: true, plan: { ...plan, edits } };
});

// GitHub's signing path accepts JSON. Upload one verified blob at a time
// and give the tree endpoint only its ID.
const publishBlob = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	name: string,
	token: string,
	s: NonNullable<Edit['splice']>,
	read?: ReadArtifact,
) {
	if (s.artifact && !read) return yield* precondition('Preparation artifact storage unavailable');
	const insert = s.artifact && read ? yield* read(s.artifact) : Buffer.from(s.insert);
	const size = s.size - s.remove + insert.byteLength;
	if (size < 0 || size > maxVersionFileBytes) return yield* precondition('Invalid prepared blob size');
	const bytes = s.remove === s.size ? insert : new Uint8Array(size);
	if (s.remove !== s.size) {
		bytes.set(insert, s.offset);
		let cursor = 0;
		const end = s.offset + s.remove;
		yield* gateway.scanBlob(token, name, s.beforeOid, s.size, chunk => Effect.sync(() => {
			if (cursor < s.offset) bytes.set(chunk.subarray(0, s.offset - cursor), cursor);
			const start = Math.max(cursor, end);
			if (start < cursor + chunk.length) {
				bytes.set(chunk.subarray(start - cursor), start - s.remove + insert.length);
			}
			cursor += chunk.length;
		}));
	}
	if (blobOid(bytes) !== s.afterOid) return yield* precondition('Planned blob mismatch before upload');
	const blob = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/blobs', {
		...restRepository(name),
		...({ encoding: 'base64', content: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length).toString('base64') }),
	});
	if (blob.sha !== s.afterOid) return yield* precondition('Uploaded blob differs from the reviewed plan');
	return blob.sha;
});

function editCommit(
	gateway: RepositoryGateway,
	name: string,
	token: string,
	base: string,
	edits: Edit[],
	message: string,
	read?: ReadArtifact,
): Effect.Effect<string, DomainError> {
	return Effect.gen(function*() {
		const commit = yield* readEndpoint(
			gateway,
			gitCommitSchema,
			token,
			'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
			{ ...restRepository(name), commit_sha: base },
		);
		// Direct commits and signature-protected branches need GitHub's signed commit API.
		const sourceEntry = editSource(gateway, name, token, commit.tree.sha);
		const files = [];
		for (const edit of edits) {
			const entry = yield* sourceEntry(edit.path);
			if (entry && (entry.type !== 'blob' || (entry.mode !== '100644' && entry.mode !== '100755'))) {
				return yield* precondition(`Unsupported Git mode for ${edit.path}`);
			}
			const expected = edit.splice?.beforeOid ?? digestText(edit.before);
			if (entry ? entry.sha !== expected : edit.splice || edit.before) {
				return yield* precondition(`File changed: ${edit.path}`);
			}
			const file = {
				path: edit.path,
				mode: entry?.mode === '100755' ? '100755' as const : '100644' as const,
				type: 'blob' as const,
			};
			files.push(
				edit.splice
					? { ...file, sha: yield* publishBlob(gateway, name, token, edit.splice, read) }
					: { ...file, content: edit.after },
			);
		}
		const tree = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/trees', {
			...restRepository(name),
			base_tree: commit.tree.sha,
			tree: files,
		});
		const { sha: head } = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/commits', {
			...restRepository(name),
			...({
				message,
				tree: tree.sha,
				parents: [base],
			}),
		});
		return head;
	});
}
/** Fast-forward the default branch to a signed bot commit that applies the version bump. */
export function commitVersion<R = never>(
	gateway: RepositoryGateway,
	snapshot: Pick<Snapshot, 'repository' | 'sha'>,
	message: string,
	edits: Edit[],
	head: string | undefined,
	checkpoint: (head: string) => Effect.Effect<void, DomainError, R>,
	onPushBlocked?: (head: string) => Effect.Effect<PreparationResult, DomainError, R>,
	read?: ReadArtifact,
): Effect.Effect<PreparationResult, DomainError, R> {
	return Effect.gen(function*() {
		const { name, id, defaultBranch } = snapshot.repository;
		const token = yield* gateway.token(name, id, {
			contents: 'write',
			...(edits.some(edit => isWorkflowPath(edit.path)) ? { workflows: 'write' as const } : {}),
		});
		let commit = head;
		if (!commit) {
			commit = yield* editCommit(gateway, name, token, snapshot.sha, edits, message, read);
			yield* checkpoint(commit);
		}
		const current = yield* readExistingGitRef(gateway, name, 'heads', defaultBranch, token);
		const landed = current.object.sha === commit
			|| (current.object.sha !== snapshot.sha
				&& (yield* readEndpoint(gateway, comparisonSchema, token, 'GET /repos/{owner}/{repo}/compare/{basehead}', {
					...restRepository(name),
					basehead: `${commit}...${current.object.sha}`,
				}))
					.status === 'ahead');
		if (!landed) {
			if (current.object.sha !== snapshot.sha) {
				return yield* precondition(
					`${defaultBranch} moved to ${
						current.object.sha.slice(0, 12)
					} before the version commit landed. Start the release again.`,
				);
			}
			const update = gateway.endpoint(token, 'PATCH /repos/{owner}/{repo}/git/refs/{ref}', {
				...restRepository(name),
				ref: `heads/${defaultBranch}`,
				...({ sha: commit, force: false }),
			});
			if (onPushBlocked) {
				const corrected = commit;
				const fallback = yield* update.pipe(
					Effect.as(undefined),
					Effect.catchIf(
						error =>
							error instanceof GitHubRejection && error.retryAt === undefined
							&& (error.status === 403 || error.status === 422
									&& re2(
										/GH006|GH013|protected branch|repository rule violations|changes must be made through a pull request/i,
									)
										.test(error.message)),
						error => Effect.gen(function*() {
							const latest = yield* readExistingGitRef(gateway, name, 'heads', defaultBranch, token);
							if (latest.object.sha === corrected) return undefined;
							if (latest.object.sha !== snapshot.sha) return yield* error;
							return yield* onPushBlocked(corrected);
						}),
					),
				);
				if (fallback) return fallback;
			} else {
				yield* update.pipe(
					Effect.catchIf(
						error => error.problem.code === 'precondition',
						error =>
							precondition(
								`GitHub refused the version commit on ${defaultBranch}: ${error.message}. Let the Beepboop app push to ${defaultBranch}, or set prepare.versionLands to "via-version-pr".`,
							),
					),
				);
			}
		}
		return { url: `https://github.com/${name}/commit/${commit}`, head: commit, kind: 'commit' as const };
	});
}
function versionPull(
	gateway: RepositoryGateway,
	repository: string,
	repositoryId: number,
	result: { url: string },
	token: string,
) {
	return Effect.gen(function*() {
		const number = yield* pullRequestNumber(repository, result.url, 'version PR');
		const pull = yield* readEndpoint(gateway, pullSchema, token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}', {
			...restRepository(repository),
			pull_number: number,
		});
		if (pull.base.repo.id !== repositoryId) {
			return yield* precondition('The version PR belongs to a different repository.');
		}
		return pull;
	});
}

export function releaseSetTargets(
	gateway: RepositoryGateway,
	repository: string,
	repositoryId: number,
	result: { url: string; head: string },
) {
	return Effect.gen(function*() {
		const token = yield* gateway.token(repository, repositoryId, { contents: 'read', pull_requests: 'read' });
		const pull = yield* versionPull(gateway, repository, repositoryId, result, token);
		if (pull.head.sha !== result.head) return yield* precondition('The version PR changed. Prepare the release again.');
		const merged = pull.merged && pull.base.ref === pull.base.repo.default_branch
			? yield* gateway.mergeCommit(repository, pull.number, token)
			: undefined;
		const branch = pull.head.repo.id === repositoryId
			? yield* readGitRef(gateway, repository, 'heads', pull.head.ref, token)
			: undefined;
		const head = branch?.object.sha === result.head ? result.head : undefined;
		if (!head && !merged) return yield* precondition('The prepared branch is unavailable. Prepare a new version PR.');
		return { repository, number: pull.number, head, merged, branch: pull.head.ref };
	});
}

export function preparedSnapshot(
	gateway: RepositoryGateway,
	repository: string,
	repositoryId: number,
	result: { url: string; head: string },
	target: string,
	edits: readonly Edit[],
) {
	return Effect.gen(function*() {
		const { head, merged, branch } = yield* releaseSetTargets(gateway, repository, repositoryId, result);
		if (target !== head && target !== merged) {
			return yield* precondition('Choose the prepared PR commit or its merge commit.');
		}
		const source = yield* gateway.snapshotSource(repository, repositoryId, target);
		const snapshot = yield* buildPreparedSnapshot(source, edits);
		return { snapshot, workflowBranch: target === merged ? undefined : branch };
	});
}
const PreparationMergeTimeline = GraphQL.query('PreparationMergeTimeline', {
	document: `query PreparationMergeTimeline($id: ID!) {
		node(id: $id) {
			... on PullRequest {
				timelineItems(last: 2, itemTypes: [AUTO_MERGE_ENABLED_EVENT, AUTO_MERGE_DISABLED_EVENT, ADDED_TO_MERGE_QUEUE_EVENT, REMOVED_FROM_MERGE_QUEUE_EVENT, MERGED_EVENT]) {
					nodes { __typename ... on RemovedFromMergeQueueEvent { reason } ... on MergedEvent { commit { oid } } }
				}
			}
		}
	}`,
	variables: { id: Schema.String },
	result: mutableStruct({
		node: mutableStruct({
			timelineItems: mutableStruct({
				nodes: mutableArray(mutableStruct({
					__typename: Schema.String,
					reason: Schema.optional(Schema.NullOr(Schema.String)),
					commit: Schema.optional(Schema.NullOr(mutableStruct({ oid: Schema.String }))),
				})),
			}),
		}),
	}),
});

// A completed automatic merge can have an empty live auto_merge field.
// Match the actual merge commit and its most recent automation event.
const manualMerge = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	token: string,
	id: string,
	mergeSha: string,
	prior?: AutoMerge,
) {
	const timeline = yield* gateway.graphql(token, PreparationMergeTimeline, { id });
	const events = timeline.node.timelineItems.nodes;
	const merged = events.at(-1);
	if (merged?.__typename !== 'MergedEvent' || merged.commit?.oid !== mergeSha) return false;
	const previous = events.at(-2);
	// A queue removal with reason "merged" can appear on either side of the
	// merge event. Never infer a manual decision from an unknown removal.
	if (previous?.__typename === 'RemovedFromMergeQueueEvent') {
		return previous.reason === 'failed_checks' && prior?.state !== 'enabled';
	}
	return previous ? previous.__typename === 'AutoMergeDisabledEvent' : prior?.state !== 'enabled';
});

export function preparationMerge(
	gateway: RepositoryGateway,
	repository: string,
	repositoryId: number,
	result: Extract<PreparationResult, { kind: 'pull-request' }>,
	target: string,
	purpose: 'start' | 'lineage',
): Effect.Effect<PreparationMerge | undefined, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(repository, repositoryId, { contents: 'read', pull_requests: 'read' });
		const pull = yield* versionPull(gateway, repository, repositoryId, result, token);
		if (pull.base.ref !== pull.base.repo.default_branch) return undefined;
		const mergeSha = pull.merged ? yield* gateway.mergeCommit(repository, pull.number, token) : undefined;
		if (!mergeSha) return yield* precondition('The version PR is not merged');
		const comparison = yield* readEndpoint(
			gateway,
			comparisonSchema,
			token,
			'GET /repos/{owner}/{repo}/compare/{basehead}',
			{ ...restRepository(repository), basehead: `${mergeSha}...${yield* Effect.fromResult(sha(target))}` },
		);
		if (comparison.status !== 'identical' && comparison.status !== 'ahead') return undefined;
		const edited = pull.head.sha !== result.head;
		if (
			edited && purpose === 'lineage'
			&& !(yield* gateway.contains(repository, repositoryId, result.head, pull.head.sha))
		) return undefined;
		const evidence = { sha: mergeSha, head: pull.head.sha };
		if (
			edited && purpose === 'start' && !pull.auto_merge && pull.merged_by?.id === gateway.ownerId
			&& (yield* manualMerge(gateway, token, pull.node_id, mergeSha, result.autoMerge))
		) {
			return { ...evidence, ownerMerge: { pullRequest: pull.number, mergerId: pull.merged_by.id, mergeSha } };
		}
		return evidence;
	});
}
/** Resume only the exact commit checkpointed before branch publication. */
export function resumePreparation(
	gateway: RepositoryGateway,
	snapshot: Pick<Snapshot, 'repository' | 'sha'>,
	branch: string,
	title: string,
	body: string,
	head: string,
	kind: 'version' | 'correction' = 'version',
): Effect.Effect<{ url: string; head: string }, DomainError> {
	return Effect.gen(function*() {
		const { name, id } = snapshot.repository;
		const token = yield* gateway.token(name, id, { contents: 'write', pull_requests: 'write' });
		const commit = yield* readEndpoint(
			gateway,
			gitCommitSchema,
			token,
			'GET /repos/{owner}/{repo}/git/commits/{commit_sha}',
			{ ...restRepository(name), commit_sha: yield* Effect.fromResult(sha(head)) },
		);
		const parents = commit.parents;
		if (parents.length !== 1 || parents[0]?.sha !== snapshot.sha) {
			return yield* precondition('Preparation commit ancestry changed');
		}
		const rules = yield* readEndpoint(
			gateway,
			Schema.NullOr(mutableArray(ruleSchema)),
			token,
			'GET /repos/{owner}/{repo}/rules/branches/{branch}',
			{ ...restRepository(name), branch: branch },
		);
		if (rules === null) return yield* precondition('Branch rules unavailable');
		if (rules.some(rule => rule.type === 'required_signatures') && commit.verification.verified !== true) {
			return yield* precondition('Preparation commit signature is not verified');
		}
		const existing = yield* readGitRef(gateway, name, 'heads', branch, token);
		if (existing && existing.object.sha !== head) {
			return yield* precondition('Preparation branch changed');
		}
		if (!existing) {
			yield* gateway.endpoint(token, 'POST /repos/{owner}/{repo}/git/refs', {
				...restRepository(name),
				...({ ref: `refs/heads/${branch}`, sha: head }),
			});
		}
		return yield* finishPullRequest(
			gateway,
			snapshot,
			branch,
			title,
			body,
			head,
			token,
			{ ...versionPullRequestBranchPolicy, kind },
		);
	});
}
/** Refresh the pull request text without creating an empty commit or overwriting branch edits. */
export function refreshPullRequest(
	gateway: RepositoryGateway,
	snapshot: Pick<Snapshot, 'repository' | 'sha'>,
	branch: string,
	title: string,
	body: string,
	expectedHead: string,
	branchPolicy: PullRequestBranchPolicy = versionPullRequestBranchPolicy,
): Effect.Effect<{ url: string; head: string }, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(snapshot.repository.name, snapshot.repository.id, {
			contents: 'read',
			pull_requests: 'write',
		});
		const current = yield* readGitRef(gateway, snapshot.repository.name, 'heads', branch, token);
		if (!current || current.object.sha !== expectedHead) {
			return yield* precondition('Branch changed; preserve user edits and review the conflict');
		}
		return yield* finishPullRequest(gateway, snapshot, branch, title, body, expectedHead, token, branchPolicy);
	});
}
export function prepareAutoMerge(
	gateway: RepositoryGateway,
	repository: string,
	repositoryId: number,
	url: string,
	method: AutoMergeMethod,
	subject: PullRequestSubject,
): Effect.Effect<{ submit: Effect.Effect<AutoMerge, DomainError> }, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(repository, repositoryId, { contents: 'write', pull_requests: 'write' });
		const number = yield* pullRequestNumber(repository, url, subject);
		const pull = yield* readEndpoint(gateway, pullSchema, token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}', {
			...restRepository(repository),
			pull_number: number,
		});
		const submit = Effect.gen(function*() {
			const response = yield* Effect.result(
				gateway.graphql(
					token,
					EnablePullRequestAutoMerge,
					{ id: pull.node_id, method: method.toUpperCase() },
				),
			);
			if (response._tag === 'Success' && response.success?.enablePullRequestAutoMerge?.pullRequest.autoMergeRequest) {
				return { method, state: 'enabled' as const };
			}
			if (
				response._tag === 'Failure' && response.failure.problem.code !== 'precondition'
				&& response.failure.problem.code !== 'forbidden'
			) {
				return yield* response.failure;
			}
			const reason = response._tag === 'Failure' ? response.failure.message : 'GitHub returned no auto-merge request';
			const note =
				`Beepboop could not turn on ${method} auto-merge for this ${subject}. GitHub said: ${reason}. The PR stays open until you merge it.`;
			yield* gateway.endpoint(token, 'POST /repos/{owner}/{repo}/issues/{issue_number}/comments', {
				...restRepository(repository),
				issue_number: number,
				...({ body: note }),
			}).pipe(
				Effect.asVoid,
				logRecovered('pull-request.auto-merge-note-failed', { repository, number }),
			);
			return { method, state: 'refused' as const, note };
		});
		return { submit };
	});
}

export function enableAutoMerge(...args: Parameters<typeof prepareAutoMerge>): Effect.Effect<AutoMerge, DomainError> {
	return Effect.flatMap(prepareAutoMerge(...args), request => request.submit);
}
export function restatePreparation(
	gateway: RepositoryGateway,
	repository: string,
	repositoryId: number,
	url: string,
	previous: string,
	next: string,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const token = yield* gateway.token(repository, repositoryId, { pull_requests: 'write' });
		const number = yield* pullRequestNumber(repository, url, 'version PR');
		const pull = yield* readEndpoint(gateway, pullSchema, token, 'GET /repos/{owner}/{repo}/pulls/{pull_number}', {
			...restRepository(repository),
			pull_number: number,
		});
		const body = typeof pull.body === 'string' ? pull.body : '';
		if (pull.state !== 'open' || !body.includes(previous)) return;
		yield* gateway.endpoint(token, 'PATCH /repos/{owner}/{repo}/pulls/{pull_number}', {
			...restRepository(repository),
			pull_number: number,
			...({ body: body.replace(previous, next) }),
		});
	});
}
// GitHub can accept a body edit even when a merge raced the request.
export function publishedPullRequest(
	pull: OpenOrUpdatedPullRequest,
	expected: {
		repositoryId: number;
		branch: string;
		head: string;
		base: string;
		body: string;
		number?: number | undefined;
	},
): boolean {
	return pull.state === 'open' && !pull.merged && pull.merged_at === null
		&& (expected.number === undefined || pull.number === expected.number)
		&& pull.head.repo.id === expected.repositoryId && pull.base.repo.id === expected.repositoryId
		&& pull.head.ref === expected.branch && pull.head.sha === expected.head && pull.base.ref === expected.base
		&& (pull.body ?? '').replaceAll('\r\n', '\n') === expected.body.replaceAll('\r\n', '\n');
}

function finishPullRequest(
	gateway: RepositoryGateway,
	snapshot: Pick<Snapshot, 'repository'>,
	branch: string,
	title: string,
	body: string,
	head: string,
	token: string,
	branchPolicy: PullRequestBranchPolicy,
): Effect.Effect<{ url: string; head: string }, DomainError> {
	return Effect.gen(function*() {
		const { name } = snapshot.repository;
		const owner = name.split('/')[0];
		const unmerged = (yield* readEndpoint(gateway, mutableArray(pullSchema), token, 'GET /repos/{owner}/{repo}/pulls', {
			...restRepository(name),
			state: 'all',
			head: `${owner}:${branch}`,
		})).filter(pull => pull.merged !== true && typeof pull.merged_at !== 'string');
		const pulls = branchPolicy.kind === 'setup' ? unmerged.filter(pull => pull.state === 'open') : unmerged;
		if (pulls.length > 1) {
			return yield* precondition(`Several unmerged pull requests use ${branch}; keep one of them`);
		}
		if (pulls[0] && pulls[0].state !== 'open') {
			return yield* precondition(
				`The version PR #${pulls[0].number} was closed without merging. Reopen it to continue this release.`,
			);
		}
		const existing = pulls[0];
		const validBase = (pull: OpenOrUpdatedPullRequest) =>
			pull.base.ref === snapshot.repository.defaultBranch ? Effect.void : precondition(
				`The version PR #${pull.number} targets ${pull.base.ref}; retarget it to ${snapshot.repository.defaultBranch} to continue this release.`,
			);
		if (existing) yield* validBase(existing);
		const placedBody = yield* branchPolicy.pullRequestBody(body, existing, token, head);
		const pull = existing
			? yield* readEndpoint(gateway, pullSchema, token, 'PATCH /repos/{owner}/{repo}/pulls/{pull_number}', {
				...restRepository(name),
				pull_number: existing.number,
				...({
					title,
					body: placedBody,
				}),
			})
			: yield* readEndpoint(gateway, pullSchema, token, 'POST /repos/{owner}/{repo}/pulls', {
				...restRepository(name),
				...({
					title,
					body: placedBody,
					head: branch,
					base: snapshot.repository.defaultBranch,
				}),
			});
		yield* validBase(pull);
		if (
			branchPolicy.kind !== 'version' && !publishedPullRequest(pull, {
				repositoryId: snapshot.repository.id,
				branch,
				head,
				base: snapshot.repository.defaultBranch,
				body: placedBody,
				number: existing?.number,
			})
		) {
			return yield* precondition(
				`Pull request #${pull.number} changed or closed during the update. Review it before trying again.`,
			);
		}
		const metadata = Effect.gen(function*() {
			const available = yield* readEndpoint(
				gateway,
				mutableArray(namedSchema),
				token,
				'GET /repos/{owner}/{repo}/labels',
				{ ...restRepository(name), per_page: 100 },
			);
			let labels = available
				.map((label) => label.name)
				.filter((name) =>
					['maintenance', 'type:maintenance', 'area:release', 'release', 'dependencies'].includes(
						name,
					)
				);
			labels = labels.filter((name) => name !== 'dependencies');
			if (!labels.length) {
				yield* gateway.endpoint(token, 'POST /repos/{owner}/{repo}/labels', {
					...restRepository(name),
					...({
						name: 'maintenance',
						color: '527a67',
						description: 'Repository maintenance and release automation',
					}),
				});
				labels = ['maintenance'];
			}
			yield* readEndpoint(
				gateway,
				mutableArray(namedSchema),
				token,
				'POST /repos/{owner}/{repo}/issues/{issue_number}/labels',
				{ ...restRepository(name), issue_number: pull.number, body: { labels } },
			);
			const maintainer = yield* gateway.ownerLogin();
			if (!pull.assignees?.some(assignee => assignee.login === maintainer)) {
				yield* gateway.endpoint(token, 'POST /repos/{owner}/{repo}/issues/{issue_number}/assignees', {
					...restRepository(name),
					issue_number: pull.number,
					...({
						assignees: [maintainer],
					}),
				});
			}
			if (!pull.requested_reviewers?.some(reviewer => reviewer.login === maintainer)) {
				yield* gateway.endpoint(token, 'POST /repos/{owner}/{repo}/pulls/{pull_number}/requested_reviewers', {
					...restRepository(name),
					pull_number: pull.number,
					...({
						reviewers: [maintainer],
					}),
				});
			}
		}).pipe(logRecovered('pull-request.metadata-failed', { repository: name, number: pull.number }));
		if (gateway.defer) gateway.defer(Effect.runPromiseWith(yield* Effect.context())(metadata));
		else yield* metadata;
		return { url: pull.html_url, head };
	});
}
