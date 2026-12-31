import { Context, Effect, Layer } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { requireImmutableReleases, verifyImmutableRelease } from '@/automation/immutable-release.ts';
import { RefPublication } from '@/automation/ref-publication.ts';
import { ReleaseArchives } from '@/automation/release-archives.ts';
import { Automation } from '@/automation/service.ts';
import { stoppedStates } from '@/domain/execution-state-groups.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { createsLightweightVersionTags, tagForm } from '@/domain/ref-policy.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import { releaseNotes } from '@/github/release-notes.ts';
import {
	createRelease,
	deleteRelease,
	generateReleaseNotes,
	listReleases,
	readReleaseById,
	readReleaseByTag,
	releaseExists,
	updateRelease,
} from '@/github/release-resources.ts';
import type { GitHubRelease } from '@/github/resources.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { observedDistribution } from '@/release/distribution/observation.ts';
import {
	mergePublications,
	publishedAfterFailure,
	recoverable,
	settle,
	withoutReason,
} from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import type { ReleaseTarget } from '@/release/domain/github-release.ts';
import { githubRelease, publishesGithubRelease } from '@/release/domain/github-release.ts';
import { refsLanded, releasePublicationCommit } from '@/release/domain/refs.ts';
import { tagOfRun } from '@/release/domain/release-ref.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';
import { RunBinder } from '@/release/services/coordinator/run-binder.ts';

export class GitHubReleases extends Context.Service<GitHubReleases, {
	readonly publish: (id: string, identity: RunIdentity) => Effect.Effect<Execution, DomainError>;
	readonly published: (execution: Execution) => Effect.Effect<Execution, DomainError>;
	readonly releasePublished: (tag: string) => Effect.Effect<void, DomainError>;
	readonly draft: (execution: Execution) => Effect.Effect<Execution['draftRelease'], DomainError>;
}>()('beepboop/automation/GitHubReleases') {
	static readonly layer = Layer.effect(
		GitHubReleases,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const executions = yield* Executions;
			const binder = yield* RunBinder;
			const refPublication = yield* RefPublication;
			const archives = yield* ReleaseArchives;

			const released = (execution: Execution, release: GitHubRelease, tag: string, commit: string) =>
				mergePublications(execution.publications, [{
					id: `github-release:${execution.repository}`,
					manager: 'github-release',
					name: execution.repository,
					version: tag,
					outcome: 'succeeded',
					required: true,
					...(typeof release.html_url === 'string' ? { url: release.html_url } : {}),
				}]).pipe(Effect.map((publications): Execution => ({
					...execution,
					publications,
					release: {
						id: `github:${execution.repositoryId}:${release.id}`,
						repository: { id: execution.repositoryId, name: execution.repository },
						stream: execution.stream,
						commit,
						version: execution.version ?? tag.replace(re2(/^v/), ''),
						tag,
						releaseId: release.id,
						artifacts: [],
						publications: [],
					},
				})));

			const verifiedReleaseBody = Effect.fnUntraced(function*(
				execution: Execution,
				tag: string,
				commit: string,
				token: string,
				tagOid: string,
			) {
				const notes = yield* generateReleaseNotes(automation.gateway, execution.repository, token, {
					tag_name: tag,
					target_commitish: commit,
				});
				// Asset transfers and note generation can outlive the tag we validated.
				const current = yield* readGitRef(automation.gateway, execution.repository, 'tags', tag, token);
				if (!current || current.object.sha !== tagOid) {
					return yield* precondition('Release tag changed before GitHub publication');
				}
				return releaseNotes(notes);
			});

			const publishDraft = Effect.fnUntraced(function*(
				execution: Execution,
				draft: { id: number; tag: string },
				target: ReleaseTarget & { commit: string },
				token: string,
				tagOid: string,
			) {
				const gateway = automation.gateway;
				const release = yield* readReleaseById(gateway, execution.repository, draft.id, token);
				if (release === undefined) return yield* precondition('Draft GitHub release no longer exists');
				if (draft.tag !== target.tag || release.tag_name !== target.tag || release.prerelease !== target.prerelease) {
					return yield* precondition('Draft GitHub release does not match the release operation');
				}
				if (release.draft !== true) {
					yield* archives.verify(execution, release, token);
					return release;
				}
				const bot = yield* gateway.botIdentity;
				const listed = yield* listReleases(gateway, execution.repository, token);
				const siblings = listed.filter(other =>
					other.draft === true && other.tag_name === target.tag && other.id !== draft.id && other.author.id === bot.id
				);
				const names = new Set(release.assets.map(asset => asset.name));
				for (const other of siblings) {
					for (const asset of other.assets) {
						if (asset.state !== 'uploaded' || names.has(asset.name)) continue;
						yield* gateway.copyReleaseAsset(
							execution.repository,
							{ id: asset.id, name: asset.name, contentType: asset.content_type },
							draft.id,
							token,
						);
						names.add(asset.name);
					}
					yield* deleteRelease(gateway, execution.repository, other.id, token);
				}
				const current = siblings.length && execution.workflow?.releaseAssets?.length
					? yield* readReleaseById(gateway, execution.repository, draft.id, token)
					: release;
				if (!current) return yield* precondition('Draft GitHub release no longer exists');
				yield* archives.verify(execution, current, token);
				return yield* updateRelease(gateway, execution.repository, draft.id, token, {
					draft: false,
					body: yield* verifiedReleaseBody(execution, target.tag, target.commit, token, tagOid),
					...(release.target_commitish === target.commit ? {} : { target_commitish: target.commit }),
				});
			});

			const published = Effect.fnUntraced(function*(input: Execution) {
				let execution = input;
				const policy = execution.workflow?.refs;
				const version = execution.version;
				const target = yield* fromSync(() => githubRelease(execution));
				const tagged = !policy
					|| execution.publications.some(p => p.id === `refs:${execution.operation}` && p.outcome === 'succeeded');
				if (
					!stoppedStates.includes(execution.state) || execution.runId === undefined || !version
					|| !target
					|| !publishesGithubRelease(execution)
				) return execution;
				const { tag, prerelease } = target;
				const gateway = automation.gateway;
				const refs = yield* gateway.tagRefs(execution.repository, execution.repositoryId);
				const modulePrefixes = yield* refPublication.modulePrefixes(execution);
				const completed = yield* refPublication.completedRelease(execution);
				let native = false;
				if (policy?.distribution && !execution.refPlan?.distribution) {
					if (!completed) return input;
					const plan = yield* observedDistribution(
						gateway,
						execution,
						refs,
						modulePrefixes,
						completed.sourceSha,
						completed.changelogCorrection?.pullRequestBranch,
					);
					if (!plan) return input;
					execution = { ...execution, refPlan: plan };
					native = true;
				}
				if (execution.refPlan && (yield* refPublication.distributionProblem(execution, execution.refPlan, refs))) {
					return input;
				}
				const commit = releasePublicationCommit(execution, completed);
				const versionTag = refs.find(ref => ref.name === tag && ref.commit === commit);
				if (!versionTag) return input;
				if (policy?.phase === 'aliases') {
					// Alias kinds are independent of the version tag pinned during promotion.
					const approved = execution.refPlan?.versionTag;
					if (!approved || approved.name !== tag || approved.commit !== commit || approved.oid !== versionTag.oid) {
						return input;
					}
				} else if (!createsLightweightVersionTags(policy) && versionTag.oid === commit) return input;
				const read = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
				const release = yield* readReleaseByTag(gateway, execution.repository, tag, read);
				if (!release || release.tag_name !== tag || release.draft !== false || release.prerelease !== prerelease) {
					return input;
				}
				yield* verifyImmutableRelease(release, execution.workflow?.refs?.immutable);
				const fresh = yield* readGitRef(gateway, execution.repository, 'tags', tag, read);
				if (fresh?.object.sha !== versionTag.oid) return input;
				if (execution.draftRelease?.tagOid && execution.draftRelease.tagOid !== fresh.object.sha) return input;
				if (execution.confirmedTagOid && execution.confirmedTagOid !== fresh.object.sha) return input;
				const pinned = yield* gateway.peelTag(execution.repository, fresh.object, read);
				if (pinned.type !== 'commit' || pinned.sha !== commit) return input;
				yield* archives.verify(execution, release, read);
				let next = yield* released(execution, release, tag, commit);
				const landed = !policy || (yield* refsLanded(
					policy,
					version,
					commit,
					refs,
					modulePrefixes,
					(path, sha) => gateway.file(execution.repository, path, sha, read),
					(ref, signed) => Effect.gen(function*() {
						if (ref.name !== tag) {
							const current = yield* readGitRef(gateway, execution.repository, 'tags', ref.name, read);
							if (current?.object.sha !== ref.oid) {
								return yield* precondition(`Tag ${ref.name} changed during reconciliation`);
							}
						}
						if (ref.oid !== ref.commit) {
							yield* gateway.verifyTag(
								execution.repository,
								execution.repositoryId,
								ref.oid,
								ref.name,
								ref.commit,
								signed,
							);
						}
					}),
				));
				if (!landed) return native ? input : next;
				if (policy?.phase === 'version') next = { ...next, confirmedTagOid: fresh.object.sha };
				if (policy && !tagged) {
					next = {
						...next,
						publications: yield* mergePublications(next.publications, [{
							id: `refs:${next.operation}`,
							manager: 'workflow',
							name: next.repository,
							version,
							outcome: 'succeeded',
							required: true,
						}]),
					};
				}
				if (native || next.state === 'cancelled' || next.state === 'blocked') {
					const settled = settle(next, true);
					if (settled.state !== 'succeeded') return input;
					return withoutReason(settled);
				}
				return publishedAfterFailure(next) ?? next;
			});

			return GitHubReleases.of({
				publish: Effect.fnUntraced(function*(id: string, identity: RunIdentity) {
					const { execution, workflow } = yield* binder.bind(id, identity, {
						_tag: 'SameRunAndName',
						mismatch: 'Release operation identity mismatch',
					});
					if (!publishesGithubRelease(execution)) {
						return yield* precondition(`Add github-release:${execution.repository} to this operation's publications`);
					}
					const completed = yield* refPublication.completedRelease(execution);
					if (!completed) {
						return yield* precondition('Release operation requires a completed release');
					}
					if (workflow.refs?.phase === 'version') {
						const confirmed = execution.refPlan && execution.publications.some(
							publication => publication.id === `refs:${execution.operation}` && publication.outcome === 'succeeded',
						);
						if (workflow.refs.distribution && (!confirmed || !execution.refPlan?.distribution)) {
							return yield* precondition('Confirm distribution refs and ancestry before publishing the release');
						}
						if (!confirmed) return yield* precondition('Confirm version refs before publishing the release');
					}
					const target = yield* fromSync(() => githubRelease(execution));
					if (!target) return yield* precondition('Release operation has no version');
					const { tag, prerelease } = target;
					const commit = releasePublicationCommit(execution, completed);
					const gateway = automation.gateway;
					if (execution.refPlan) {
						const refs = yield* gateway.tagRefs(execution.repository, execution.repositoryId);
						const problem = yield* refPublication.distributionProblem(execution, execution.refPlan, refs);
						if (problem) return yield* precondition(problem);
					}
					const read = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
					yield* requireImmutableReleases({
						gateway,
						repository: execution.repository,
						token: read,
						required: workflow.refs?.immutable,
					});
					const ref = yield* readGitRef(gateway, execution.repository, 'tags', tag, read);
					if (ref === undefined) return yield* precondition('Publish the release tag before the release');
					const object = ref.object;
					if (
						(execution.confirmedTagOid && execution.confirmedTagOid !== object.sha)
						|| (execution.draftRelease?.tagOid && execution.draftRelease.tagOid !== object.sha)
					) {
						return yield* precondition('Release tag changed before GitHub publication');
					}
					if (object.type !== 'tag' && !createsLightweightVersionTags(workflow.refs)) {
						return yield* precondition('Release tag must be annotated');
					}
					if (workflow.refs?.phase === 'version' && object.type === 'tag') {
						yield* gateway.verifyTag(
							execution.repository,
							execution.repositoryId,
							object.sha,
							tag,
							commit,
							tagForm(workflow.refs).signed === true,
						);
					}
					const pinned = yield* gateway.peelTag(execution.repository, object, read);
					if (pinned.type !== 'commit' || pinned.sha !== commit) {
						return yield* precondition('Release tag points to another commit');
					}
					const write = yield* gateway.token(execution.repository, execution.repositoryId, {
						contents: 'write',
						workflows: 'write',
					});
					if (workflow.releaseAssets?.length && !execution.draftRelease) {
						return yield* precondition('Release assets require a planned draft');
					}
					const release = execution.draftRelease
						? yield* publishDraft(execution, execution.draftRelease, { ...target, commit }, write, object.sha)
						: (yield* readReleaseByTag(gateway, execution.repository, tag, read))
							?? (yield* createRelease(gateway, execution.repository, write, {
								tag_name: tag,
								target_commitish: commit,
								name: tag,
								body: yield* verifiedReleaseBody(execution, tag, commit, write, object.sha),
								prerelease,
							}));
					if (release.tag_name !== tag || release.draft !== false || release.prerelease !== prerelease) {
						return yield* precondition('Existing GitHub release does not match the release operation');
					}
					yield* verifyImmutableRelease(release, workflow.refs?.immutable);
					const next = yield* released(execution, release, tag, commit);
					yield* executions.put(next);
					return next;
				}),
				published,
				releasePublished: Effect.fnUntraced(function*(tag: string) {
					for (const execution of yield* executions.all) {
						if (!recoverable(execution) || !execution.version) continue;
						if ((yield* fromSync(() => githubRelease(execution)))?.tag !== tag) continue;
						const next = yield* published(execution);
						if (next !== execution) yield* executions.put(next);
					}
				}),
				draft: Effect.fnUntraced(function*(execution: Execution) {
					const target = yield* fromSync(() => githubRelease(execution));
					if (!target || !publishesGithubRelease(execution)) return execution.draftRelease;
					// A workflow on the release tag makes its own release. A draft next to it would stay behind.
					if (tagOfRun(execution) && !execution.workflow?.releaseAssets?.length) return execution.draftRelease;
					if (execution.workflow?.refs?.distribution && !execution.refPlan?.distribution) return undefined;
					const commit = releasePublicationCommit(execution, yield* refPublication.completedRelease(execution));
					const gateway = automation.gateway;
					const write = yield* gateway.token(execution.repository, execution.repositoryId, {
						contents: 'write',
						workflows: 'write',
					});
					if (execution.draftRelease) {
						if (yield* releaseExists(gateway, execution.repository, execution.draftRelease.id, write)) {
							return execution.draftRelease;
						}
					}
					const bot = yield* gateway.botIdentity;
					const drafts = (yield* listReleases(gateway, execution.repository, write)).filter(release =>
						release.draft === true && release.tag_name === target.tag
					);
					const matches = (release: GitHubRelease) =>
						release.target_commitish === commit && release.prerelease === target.prerelease;
					for (const stale of drafts.filter(release => !matches(release) && release.author.id === bot.id)) {
						yield* deleteRelease(gateway, execution.repository, stale.id, write);
					}
					const existing = drafts.find(matches);
					const release = existing ?? (yield* createRelease(gateway, execution.repository, write, {
						tag_name: target.tag,
						target_commitish: commit,
						name: target.tag,
						prerelease: target.prerelease,
						draft: true,
					}));
					return { id: release.id, tag: target.tag };
				}),
			});
		}),
	);
}
