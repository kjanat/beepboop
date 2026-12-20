import { Context, Effect, Layer, Result } from 'effect';
import { commitVersion, preparationMerge } from '@/automation/preparation-pull-requests.ts';
import { Automation } from '@/automation/service.ts';
import { unchangedSince } from '@/automation/unchanged-paths.ts';
import { reconcilePreparedChangelog } from '@/discovery/domain/editing/keep-a-changelog.ts';
import type { Edit } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { compareCommits, readCommitAtRef } from '@/github/commit-resources.ts';
import { gitRefNamespaces, readGitRef } from '@/github/git-ref-resources.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { releasePaths } from '@/release/domain/version.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

export interface RefHead {
	readonly ref: string;
	readonly sha: string;
	readonly tag: boolean;
}

interface ChangelogRepair {
	edits: Edit[];
	reason?: string;
	invalid?: true;
}

function moved(execution: Execution, head: RefHead): string {
	const release = execution.operation === prepareOperation || execution.operation === releaseOperation
		|| execution.releaseSet;
	return `${head.ref} is at ${head.sha.slice(0, 12)} but this execution builds ${execution.sourceSha.slice(0, 12)}; ${
		release ? 'prepare the release again' : 'trigger the operation again'
	}`;
}

export class ReleaseCommits extends Context.Service<ReleaseCommits, {
	readonly contains: (execution: Execution, sha: string, token: string) => Effect.Effect<boolean, DomainError>;
	readonly head: (
		execution: Execution,
		token: string,
		observedRef?: string,
	) => Effect.Effect<RefHead | undefined, DomainError>;
	readonly recoveryTagProblem: (execution: Execution, token: string) => Effect.Effect<string | undefined, DomainError>;
	readonly changelogRepair: (execution: Execution, token: string) => Effect.Effect<ChangelogRepair, DomainError>;
	readonly reconcileChangelog: (
		execution: Execution,
		runHead: string,
		token: string,
		checkDeadline: Effect.Effect<void, DomainError>,
	) => Effect.Effect<Execution | undefined, DomainError>;
	readonly moved: (
		execution: Execution,
		token: string,
		observedRef?: string,
	) => Effect.Effect<string | undefined, DomainError>;
}>()('beepboop/automation/ReleaseCommits') {
	static readonly layer = Layer.effect(
		ReleaseCommits,
		Effect.gen(function*() {
			const { gateway, store } = yield* Automation;
			const executions = yield* Executions;
			const versionKept = Effect.fnUntraced(function*(execution: Execution, sha: string) {
				const stream = execution.configuration.streams[execution.stream];
				const record = yield* store.repositories.get(execution.repositoryId);
				if (!stream || !record) return false;
				if (!structurallyEqual(record.configuration?.streams[execution.stream], stream)) return false;
				const paths = releasePaths(record.inventory.packages, stream);
				const kept = (commit: string) =>
					unchangedSince(gateway, execution.repository, execution.repositoryId, commit, sha, paths);
				const newer = (yield* executions.all).filter(other =>
					other.id !== execution.id && other.operation === releaseOperation && other.stream === execution.stream
					&& other.version === execution.version && other.createdAt > execution.createdAt
					&& other.state !== 'cancelled' && other.state !== 'failed'
				);
				for (const other of newer) if (yield* kept(other.sourceSha)) return false;
				return yield* kept(execution.sourceSha);
			});
			const contains = Effect.fnUntraced(function*(execution: Execution, sha: string, token: string) {
				if (execution.trigger.kind === 'backfill') return sha === execution.configurationSha;
				if (sha === execution.sourceSha) return true;
				if (execution.trigger.kind !== 'observed' && !execution.currentWorkflow) {
					const all = yield* executions.all;
					let releaseExecution = execution.operation === releaseOperation
						? execution
						: all.find(other => other.operation === releaseOperation && other.dependencies.includes(execution.id));
					const pending = [...execution.dependencies];
					const visited = new Set<string>();
					while (!releaseExecution && pending.length) {
						const id = pending.pop();
						if (id === undefined || visited.has(id)) continue;
						visited.add(id);
						const dependency = all.find(other => other.id === id);
						if (
							dependency?.state !== 'succeeded' || dependency.sourceSha !== execution.sourceSha
							|| dependency.configurationSha !== execution.configurationSha
							|| dependency.stream !== execution.stream || dependency.version !== execution.version
						) continue;
						if (dependency.operation === releaseOperation) releaseExecution = dependency;
						else pending.push(...dependency.dependencies);
					}
					return releaseExecution !== undefined && (yield* versionKept(releaseExecution, sha));
				}
				const comparison = yield* compareCommits(gateway, execution.repository, execution.sourceSha, sha, token);
				return comparison.status === 'ahead';
			});
			const head = Effect.fnUntraced(function*(execution: Execution, token: string, observedRef?: string) {
				const configured = execution.workflow?.ref;
				if (configured === undefined) return undefined;
				const prefix = re2(/^refs\/(heads|tags)\//).exec(configured)?.[1];
				const namespace = gitRefNamespaces.find(candidate => candidate === prefix) ?? execution.refNamespace;
				const pattern = configured.replace(re2(/^refs\/(heads|tags)\//), '');
				const patterned = re2(/[*?[]/).test(pattern);
				const ref = patterned ? observedRef : pattern;
				if (!ref) return undefined;
				if (patterned || namespace !== undefined) {
					for (const candidate of namespace === undefined ? gitRefNamespaces : [namespace]) {
						const found = yield* readGitRef(gateway, execution.repository, candidate, ref, token);
						if (found === undefined) continue;
						const target = yield* gateway.peelTag(execution.repository, found.object, token);
						return { ref, sha: target.sha, tag: candidate === 'tags' } satisfies RefHead;
					}
					return yield* precondition(`Workflow ref ${ref} no longer exists`);
				}
				const commit = yield* readCommitAtRef(gateway, execution.repository, ref, token);
				if (commit === undefined) return yield* precondition(`Workflow ref ${ref} no longer exists`);
				return { ref, sha: commit.sha, tag: false } satisfies RefHead;
			});
			const recoveryTagProblem = Effect.fnUntraced(function*(execution: Execution, token: string) {
				if (!execution.recoveryTag) return undefined;
				const ref = yield* readGitRef(gateway, execution.repository, 'tags', execution.recoveryTag, token);
				if (!ref) return `Release tag ${execution.recoveryTag} no longer exists`;
				const target = yield* gateway.peelTag(execution.repository, ref.object, token);
				if (target.type !== 'commit' || target.sha !== execution.sourceSha) {
					return `Release tag ${execution.recoveryTag} no longer points at the original commit`;
				}
				return undefined;
			});
			const changelogRepair = Effect.fnUntraced(function*(
				execution: Execution,
				token: string,
			): Effect.fn.Return<ChangelogRepair, DomainError> {
				const repair: ChangelogRepair = { edits: [] };
				const { operation, releaseSet, sourceSha, repository, stream, version } = execution;
				if (
					!version || (operation !== releaseOperation && !releaseSet) || operation === prepareOperation
					|| execution.trigger.kind === 'backfill' || execution.recoveryTag
				) return repair;
				const group = releaseSet?.group ?? 'release';
				const rules = execution.configuration.streams[stream]?.versionFiles?.filter(rule =>
					rule.format === 'keep-a-changelog'
				);
				if (!rules?.length) return repair;
				const preparationId = releaseSet?.preparationId ?? execution.started?.preparationId;
				const preparations = (yield* executions.all).filter(candidate =>
					candidate.stream === stream && candidate.state === 'succeeded' && candidate.preparation?.result
					&& (preparationId ? candidate.id === preparationId : candidate.version === version)
				).sort((a, b) => b.createdAt - a.createdAt);
				for (const { path, group: ruleGroup } of rules) {
					let preparedHead: string | undefined;
					for (const candidate of preparations) {
						const plan = candidate.preparation?.plan;
						const result = candidate.preparation?.result;
						if (!plan || !result) continue;
						const implicitGroup = plan._tag === 'Release'
							? 'release'
							: plan.groups.length === 1
							? plan.groups[0]?.id
							: undefined;
						const configured = (ruleGroup ?? implicitGroup) === group
							&& candidate.configuration.streams[stream]?.versionFiles?.some(rule =>
								rule.format === 'keep-a-changelog' && rule.path === path && (rule.group ?? implicitGroup) === group
							);
						if (!configured) continue;
						if (preparationId) {
							preparedHead = execution.started?.ownerMerge?.mergeSha ?? result.head;
							break;
						}
						if (result.kind === 'commit') {
							const comparison = result.head === sourceSha
								? undefined
								: yield* compareCommits(gateway, repository, result.head, sourceSha, token);
							if (comparison && comparison.status !== 'ahead') continue;
						} else {
							const merge = yield* preparationMerge(
								gateway,
								repository,
								execution.repositoryId,
								result,
								sourceSha,
								'lineage',
							).pipe(
								Effect.catchIf(error => error.problem.code === 'precondition', () => Effect.undefined),
							);
							if (!merge) continue;
						}
						preparedHead = result.head;
						break;
					}
					if (!preparedHead || preparedHead === sourceSha) continue;
					const before = yield* gateway.file(repository, path, preparedHead, token);
					const selected = yield* gateway.file(repository, path, sourceSha, token);
					const context = `${path} for ${version}: prepared commit ${preparedHead}, selected source ${sourceSha}`;
					if (before === null || selected === null) {
						return {
							...repair,
							reason: `${context}. The changelog is missing at one of these commits.`,
							invalid: true,
						};
					}
					const result = reconcilePreparedChangelog(before, selected, version);
					if (Result.isFailure(result)) {
						return { ...repair, reason: `${context}. ${result.failure.message}.`, invalid: true };
					}
					if (result.success === selected) continue;
					repair.edits.push({ path, before: selected, after: result.success });
					repair.reason ??= `${context}. Start a new release execution to apply the changelog correction.`;
				}
				return repair;
			});
			const reconcileChangelog = Effect.fnUntraced(function*(
				execution: Execution,
				runHead: string,
				token: string,
				checkDeadline: Effect.Effect<void, DomainError>,
			) {
				const { changelogCorrection, operation, releaseSet, repository, repositoryId, sourceSha, stream, version } =
					execution;
				if (
					execution.trigger.kind !== 'release' || operation !== releaseOperation || releaseSet || !version
					|| execution.recoveryTag || execution.supersededRuns?.length || execution.workflowSha
					|| execution.artifacts.length || execution.resolvedInputs?.length
					|| execution.publications.some(publication => publication.outcome === 'succeeded')
				) {
					return undefined;
				}
				const rules = execution.configuration.streams[stream]?.versionFiles;
				if (!rules?.some(rule => rule.format === 'keep-a-changelog')) return undefined;
				if (changelogCorrection && execution.runHeadSha !== runHead) return undefined;
				if (changelogCorrection?.head === sourceSha) return execution;
				const base = changelogCorrection?.base ?? runHead;
				const current = yield* store.repositories.get(repositoryId);
				const branch = yield* head(execution, token);
				if (
					current?.access.kind !== 'active' || !branch || branch.tag || branch.ref !== current.defaultBranch
				) {
					return undefined;
				}
				let edits: Edit[] = [];
				if (!changelogCorrection) {
					if (base !== sourceSha && branch.sha !== base) return undefined;
					const comparison = base === sourceSha
						? undefined
						: yield* compareCommits(gateway, repository, sourceSha, base, token);
					if (
						comparison && (
							comparison.status !== 'ahead' || !comparison.files.length || comparison.files.length >= 300
							|| comparison.files.some(file =>
								file.previous_filename !== undefined
								|| !rules.some(rule => rule.format === 'keep-a-changelog' && rule.path === file.filename)
							)
						)
					) return undefined;
					const repair = yield* changelogRepair({ ...execution, sourceSha: base }, token);
					if (repair.invalid) {
						return yield* precondition(repair.reason ?? 'The release changelog could not be corrected');
					}
					if (
						!repair.edits.length
						|| comparison?.files.some(file => !repair.edits.some(edit => edit.path === file.filename))
					) {
						return undefined;
					}
					edits = repair.edits;
				}
				if (yield* executions.releaseStopped(execution)) return yield* precondition('The release was cancelled');
				yield* checkDeadline;
				const corrected = yield* commitVersion(
					gateway,
					{ repository: { id: repositoryId, name: repository, defaultBranch: current.defaultBranch }, sha: base },
					`chore(release): reconcile changelog for ${version}`,
					edits,
					changelogCorrection?.head,
					head =>
						executions.put(
							{ ...execution, runHeadSha: runHead, changelogCorrection: { base, head } },
							[],
							checkDeadline,
						),
				);
				return {
					...execution,
					sourceSha: corrected.head,
					runHeadSha: runHead,
					changelogCorrection: { base, head: corrected.head },
					draftRelease: undefined,
				};
			});
			return ReleaseCommits.of({
				changelogRepair,
				reconcileChangelog,
				recoveryTagProblem,
				contains,
				head,
				moved: Effect.fnUntraced(function*(execution: Execution, token: string, observedRef?: string) {
					const tagProblem = yield* recoveryTagProblem(execution, token);
					if (tagProblem) return tagProblem;
					const current = yield* head(execution, token, observedRef);
					if (!current) return undefined;
					if (execution.trigger.kind === 'backfill') {
						if (current.sha !== execution.configurationSha) {
							return 'Backfill workflow changed; start the backfill again';
						}
						const tag = execution.upstreamRelease?.tag;
						if (!tag) return 'Backfill has no release tag';
						const ref = yield* readGitRef(gateway, execution.repository, 'tags', tag, token);
						if (!ref) return `Release tag ${tag} no longer exists`;
						const target = yield* gateway.peelTag(execution.repository, ref.object, token);
						if (target.type !== 'commit' || target.sha !== execution.sourceSha) {
							return `Release tag ${tag} no longer points to the backfill commit`;
						}
						return undefined;
					}
					if (current.tag) {
						if (current.sha === execution.sourceSha) return undefined;
						return `Tag ${current.ref} moved to ${current.sha.slice(0, 12)}; this release builds ${
							execution.sourceSha.slice(0, 12)
						}`;
					}
					if (yield* contains(execution, current.sha, token)) return undefined;
					if (execution.trigger.kind !== 'observed') return moved(execution, current);
					return `${current.ref} at ${current.sha.slice(0, 12)} no longer contains ${execution.sourceSha.slice(0, 12)}`;
				}),
			});
		}),
	);
}
