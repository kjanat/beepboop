import { Context, Effect, Layer, Result } from 'effect';
import { commitVersion, preparationMerge, resumePreparation } from '@/automation/preparation-pull-requests.ts';
import { Automation } from '@/automation/service.ts';
import { unchangedSince } from '@/automation/unchanged-paths.ts';
import { discover } from '@/discovery/domain/discover.ts';
import { reconcilePreparedChangelog } from '@/discovery/domain/editing/keep-a-changelog.ts';
import { repositorySnapshot } from '@/discovery/snapshot/repository-snapshot.ts';
import type { Edit } from '@/domain/inventory.ts';
import { packageId, publishablePackages, selectorKey } from '@/domain/package-identity.ts';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import { matchesRef } from '@/domain/ref-pattern.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { tagPrefix } from '@/domain/version-tags.ts';
import { isWorkflowPath, workflowPath } from '@/domain/workflow-path.ts';
import { compareCommits, readCommitAtRef } from '@/github/commit-resources.ts';
import { gitRefNamespaces, readGitRef } from '@/github/git-ref-resources.ts';
import type { GitHubWorkflowRun } from '@/github/resources.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { completedReleaseOf } from '@/release/domain/completed-release.ts';
import { dependencyReady, unapprovedRelease } from '@/release/domain/execution/execution.ts';
import type { Execution, Stream } from '@/release/domain/execution/types.ts';
import { releaseTagTarget, sameReleaseEvent } from '@/release/domain/identity-keys.ts';
import { runsOnTag } from '@/release/domain/release-ref.ts';
import { releasePaths } from '@/release/domain/version.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

export class WorkflowRefMissing extends DomainError {
	constructor(ref: string) {
		const missing = precondition(`Workflow ref ${ref} no longer exists`);
		super({ problem: missing.problem, message: missing.message });
	}
}

function releaseGroupPackages(execution: Execution, all: readonly Execution[]): readonly string[] | undefined {
	const set = execution.releaseSet;
	if (!set) return undefined;
	const plan = all.find(other => other.id === set.preparationId)?.preparation?.plan;
	return plan?._tag === 'ReleaseSet' ? plan.groups.find(group => group.id === set.group)?.packages : undefined;
}

function releasesSharePackages(left: Execution, right: Execution, all: readonly Execution[]): boolean {
	const leftPackages = releaseGroupPackages(left, all);
	const rightPackages = releaseGroupPackages(right, all);
	if (!leftPackages || !rightPackages) return true;
	const keys = new Set(leftPackages.map(reference => selectorKey(reference)));
	return rightPackages.some(reference => keys.has(selectorKey(reference)));
}

export interface RefHead {
	readonly ref: string;
	readonly sha: string;
	readonly tag: boolean;
}

interface ChangelogRepair {
	edits: Edit[];
	validated: Set<string>;
	reason?: string;
}

export function managedChangelogRelease(execution: Execution): boolean {
	return execution.trigger.kind === 'release' && execution.operation === releaseOperation && !execution.releaseSet
		&& execution.version !== undefined && !execution.recoveryTag
		&& execution.configuration.streams[execution.stream]?.versionFiles?.some(rule => rule.format === 'keep-a-changelog')
			=== true;
}

export function canReconcileChangelog(execution: Execution): boolean {
	return managedChangelogRelease(execution) && !execution.supersededRuns?.length && !execution.workflowSha
		&& !execution.artifacts.length && !execution.publications.some(publication => publication.outcome === 'succeeded');
}

export function changelogRunMatches(execution: Execution, run: GitHubWorkflowRun): boolean {
	return execution.workflow !== undefined && run.repository.id === execution.repositoryId
		&& run.path === workflowPath(execution.workflow.file) && run.event === 'workflow_dispatch'
		&& run.head_branch !== null
		&& matchesRef(execution.workflow.ref, `refs/heads/${run.head_branch}`)
		&& (execution.runHeadSha === undefined || execution.runHeadSha === run.head_sha);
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
	) => Effect.Effect<RefHead | undefined, DomainError>;
	/** The commit that the tag of its release points to. */
	readonly releaseTagCommit: (execution: Execution) => Effect.Effect<string, DomainError>;
	readonly recoveryTagProblem: (execution: Execution, token: string) => Effect.Effect<string | undefined, DomainError>;
	readonly changelogRepair: (execution: Execution, token: string) => Effect.Effect<ChangelogRepair, DomainError>;
	readonly retryChangelog: (
		execution: Execution,
		run: GitHubWorkflowRun,
		token: string,
	) => Effect.Effect<boolean, DomainError>;
	readonly reconcileChangelog: (
		execution: Execution,
		runHead: string,
		token: string,
		checkDeadline: Effect.Effect<void, DomainError>,
	) => Effect.Effect<Execution | undefined, DomainError>;
	readonly moved: (
		execution: Execution,
		token: string,
		options?: { allowChangelogCorrection?: true },
	) => Effect.Effect<string | undefined, DomainError>;
}>()('beepboop/automation/ReleaseCommits') {
	static readonly layer = Layer.effect(
		ReleaseCommits,
		Effect.gen(function*() {
			const { gateway, store } = yield* Automation;
			const executions = yield* Executions;
			const packagesAt = (release: Execution, commit: string) =>
				repositorySnapshot(gateway, release.repository, release.repositoryId, commit).pipe(
					Effect.map(snapshot => discover(snapshot, release.configuration.managers).packages),
				);
			const packagesCarryReleasedVersion = Effect.fnUntraced(function*(
				released: Execution,
				stream: Stream,
				sha: string,
			) {
				const releasedPackages = released.releaseSet
					? releaseGroupPackages(released, yield* executions.all) ?? []
					: stream.packages;
				const packages = publishablePackages(yield* packagesAt(released, released.sourceSha), releasedPackages)
					.filter(pkg => tagPrefix(pkg.versionSource) === undefined);
				if (!packages.length) return false;
				const current = new Map((yield* packagesAt(released, sha)).map(pkg => [packageId(pkg), pkg.version]));
				return packages.every(pkg => current.get(packageId(pkg)) === released.version);
			});
			const versionKept = Effect.fnUntraced(function*(
				execution: Execution,
				sha: string,
				required: 'unchanged-release-files' | 'released-version' = 'unchanged-release-files',
				operation: Execution = execution,
			) {
				const stream = execution.configuration.streams[execution.stream];
				const record = yield* store.repositories.get(execution.repositoryId);
				if (!stream || !record) return false;
				if (!structurallyEqual(record.configuration?.streams[execution.stream], stream)) return false;
				const all = yield* executions.all;
				const watchedPaths = (packages: Parameters<typeof releasePaths>[0]): ReadonlySet<string> => {
					const every = releasePaths(packages, stream);
					const set = execution.releaseSet;
					if (!set) return every;
					const groupWorkflows = new Set(
						[operation, ...all].flatMap(member =>
							member.workflow && (member === operation
									|| (member.releaseSet?.preparationId === set.preparationId && member.releaseSet.group === set.group))
								? [workflowPath(member.workflow.file)]
								: []
						),
					);
					return new Set([...every].filter(path => !isWorkflowPath(path) || groupWorkflows.has(path)));
				};
				const paths = watchedPaths(record.inventory.packages);
				const kept = (commit: string, watched: ReadonlySet<string> = paths) =>
					unchangedSince(gateway, execution.repository, execution.repositoryId, commit, sha, watched);
				const newer = all.filter(other =>
					other.id !== execution.id && other.operation === releaseOperation && other.stream === execution.stream
					&& other.version === execution.version && other.createdAt > execution.createdAt
					&& other.state !== 'cancelled' && other.state !== 'failed'
					&& !(execution.state === 'succeeded' && unapprovedRelease(other))
					&& releasesSharePackages(execution, other, all)
				);
				for (const other of newer) if (yield* kept(other.sourceSha)) return false;
				if (yield* kept(execution.sourceSha)) {
					const releasedPaths = watchedPaths(publishablePackages(yield* packagesAt(execution, execution.sourceSha)));
					if ([...releasedPaths].every(path => paths.has(path))) return true;
					if (yield* kept(execution.sourceSha, releasedPaths)) return true;
				}
				return required === 'released-version' && !newer.length
					&& (yield* kept(execution.sourceSha, new Set([...paths].filter(isWorkflowPath))))
					&& (yield* packagesCarryReleasedVersion(execution, stream, sha));
			});
			// A changelog correction or a distribution puts the tag on another commit than the one that was prepared.
			const releaseTagged = (execution: Execution, sha: string) =>
				executions.all.pipe(
					Effect.map(all =>
						all.some(release =>
							release.operation === releaseOperation && release.state === 'succeeded'
							&& release.stream === execution.stream && release.version === execution.version
							&& sameReleaseEvent(release, execution) && releaseTagTarget(release) === sha
						)
					),
				);
			const contains = Effect.fnUntraced(function*(execution: Execution, sha: string, token: string) {
				if (execution.trigger.kind === 'backfill') return sha === execution.configurationSha;
				if (sha === execution.sourceSha) return true;
				if (runsOnTag(execution.workflow)) return yield* releaseTagged(execution, sha);
				const saved = execution.changelogCorrection;
				if (
					execution.currentWorkflow && saved?.pullRequestBranch && saved.head === execution.sourceSha
					&& (yield* versionKept({ ...execution, sourceSha: saved.base }, sha))
				) return true;
				if (!execution.currentWorkflow) {
					const all = yield* executions.all;
					const sameRelease = (other: Execution) =>
						other.stream === execution.stream && other.version === execution.version
						&& sameReleaseEvent(other, execution);
					let releaseExecution = execution.operation === releaseOperation
						? execution
						: all.find(other =>
							other.operation === releaseOperation && other.dependencies.includes(execution.id) && sameRelease(other)
						);
					const pending = execution.dependencies.map(id => ({ dependent: execution, id }));
					const visited = new Set<string>();
					let dependenciesSucceeded = true;
					while (!releaseExecution && pending.length) {
						const edge = pending.pop();
						if (!edge || visited.has(edge.id)) continue;
						const { dependent, id } = edge;
						visited.add(id);
						const dependency = all.find(other => other.id === id);
						if (!dependency || !dependencyReady(dependent, dependency) || !sameRelease(dependency)) {
							dependenciesSucceeded = false;
							continue;
						}
						if (dependency.operation === releaseOperation) releaseExecution = dependency;
						else pending.push(...dependency.dependencies.map(id => ({ dependent: dependency, id })));
					}
					if (!releaseExecution && dependenciesSucceeded) {
						releaseExecution = all.find(other =>
							other.operation === releaseOperation && sameRelease(other)
							&& other.releaseSet?.group === execution.releaseSet?.group
						);
					}
					if (!releaseExecution) return false;
					const correction = releaseExecution.changelogCorrection;
					const required = execution.operation !== releaseOperation && releaseExecution.state === 'succeeded'
						? 'released-version'
						: 'unchanged-release-files';
					if (yield* versionKept(releaseExecution, sha, required, execution)) return true;
					return Boolean(
						correction?.pullRequestBranch && correction.head === releaseExecution.sourceSha
							&& (yield* versionKept({ ...releaseExecution, sourceSha: correction.base }, sha, required, execution)),
					);
				}
				const comparison = yield* compareCommits(gateway, execution.repository, execution.sourceSha, sha, token);
				return comparison.status === 'ahead';
			});
			const head = Effect.fnUntraced(function*(execution: Execution, token: string) {
				const configured = execution.workflow?.ref;
				if (configured === undefined) return undefined;
				const prefix = re2(/^refs\/(heads|tags)\//).exec(configured)?.[1];
				const namespace = gitRefNamespaces.find(candidate => candidate === prefix);
				const ref = configured.replace(re2(/^refs\/(heads|tags)\//), '');
				if (namespace !== undefined) {
					const found = yield* readGitRef(gateway, execution.repository, namespace, ref, token);
					if (found === undefined) return yield* new WorkflowRefMissing(ref);
					const target = yield* gateway.peelTag(execution.repository, found.object, token);
					return { ref, sha: target.sha, tag: namespace === 'tags' } satisfies RefHead;
				}
				const commit = yield* readCommitAtRef(gateway, execution.repository, ref, token);
				if (commit === undefined) return yield* new WorkflowRefMissing(ref);
				return { ref, sha: commit.sha, tag: false } satisfies RefHead;
			});
			const releaseTagCommit = (execution: Execution) =>
				completedReleaseOf(execution, executions.get).pipe(
					Effect.map(release => release ? releaseTagTarget(release) : execution.runHeadSha ?? execution.sourceSha),
				);
			const recoveryTagProblem = Effect.fnUntraced(function*(execution: Execution, token: string) {
				if (!execution.recoveryTag) return undefined;
				const ref = yield* readGitRef(gateway, execution.repository, 'tags', execution.recoveryTag, token);
				if (!ref) return `Release tag ${execution.recoveryTag} no longer exists`;
				const target = yield* gateway.peelTag(execution.repository, ref.object, token);
				if (target.type !== 'commit' || target.sha !== (yield* releaseTagCommit(execution))) {
					return `Release tag ${execution.recoveryTag} no longer points at the original commit`;
				}
				return undefined;
			});
			const changelogRepair = Effect.fnUntraced(function*(
				execution: Execution,
				token: string,
				changed?: ReadonlySet<string>,
			): Effect.fn.Return<ChangelogRepair, DomainError> {
				const repair: ChangelogRepair = { edits: [], validated: new Set<string>() };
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
					if (!preparedHead || (preparedHead === sourceSha && !changed?.has(path))) continue;
					const before = yield* gateway.file(repository, path, preparedHead, token);
					const selected = preparedHead === sourceSha
						? before
						: yield* gateway.file(repository, path, sourceSha, token);
					const context = `${path} for ${version}: prepared commit ${preparedHead}, selected source ${sourceSha}`;
					if (before === null || selected === null) {
						return {
							...repair,
							reason: `${context}. The changelog is missing at one of these commits.`,
						};
					}
					const result = reconcilePreparedChangelog(before, selected, version);
					if (Result.isFailure(result)) {
						return { ...repair, reason: `${context}. ${result.failure.message}.` };
					}
					repair.validated.add(path);
					if (result.success === selected) continue;
					repair.edits.push({ path, before: selected, after: result.success });
				}
				return repair;
			});
			const planChangelogCorrection = Effect.fnUntraced(function*(
				execution: Execution,
				runHead: string,
				token: string,
				knownBranch?: RefHead,
			) {
				const { changelogCorrection, repository, repositoryId, sourceSha, stream } = execution;
				if (!canReconcileChangelog(execution)) return undefined;
				if (changelogCorrection && execution.runHeadSha !== runHead) return undefined;
				const current = yield* store.repositories.get(repositoryId);
				const branch = knownBranch ?? (yield* head(execution, token));
				if (
					current?.access.kind !== 'active' || !branch || branch.tag || branch.ref !== current.defaultBranch
				) {
					return undefined;
				}
				const checkpoint = changelogCorrection && (branch.sha === changelogCorrection.base
						|| (yield* versionKept({ ...execution, sourceSha: changelogCorrection.head }, branch.sha)))
					? changelogCorrection
					: undefined;
				const base = checkpoint?.base ?? branch.sha;
				let edits: Edit[] = [];
				if (!checkpoint) {
					const rules = execution.configuration.streams[stream]?.versionFiles ?? [];
					const changed = new Set<string>();
					for (const [from, to] of [[sourceSha, runHead], [runHead, base]] as const) {
						if (from === to) continue;
						const comparison = yield* compareCommits(gateway, repository, from, to, token);
						if (
							comparison.status !== 'ahead' || !comparison.files.length || comparison.files.length >= 300
							|| comparison.files.some(file =>
								file.previous_filename !== undefined
								|| !rules.some(rule => rule.format === 'keep-a-changelog' && rule.path === file.filename)
							)
						) {
							if (runHead === sourceSha) {
								const approved = yield* changelogRepair(execution, token);
								if (approved.reason) return yield* precondition(approved.reason);
								if (approved.edits.length) return yield* precondition(moved(execution, branch));
							}
							return undefined;
						}
						for (const file of comparison.files) changed.add(file.filename);
					}
					const repair = yield* changelogRepair({ ...execution, sourceSha: base }, token, changed);
					if (repair.reason) return yield* precondition(repair.reason);
					if (
						(!changed.size && !repair.edits.length) || [...changed].some(path => !repair.validated.has(path))
					) {
						return undefined;
					}
					edits = repair.edits;
				}
				return {
					repository: { id: repositoryId, name: repository, defaultBranch: current.defaultBranch },
					branchSha: branch.sha,
					base,
					edits,
					correction: checkpoint,
				};
			});
			const reconcileChangelog = Effect.fnUntraced(function*(
				execution: Execution,
				runHead: string,
				token: string,
				checkDeadline: Effect.Effect<void, DomainError>,
			) {
				const plan = yield* planChangelogCorrection(execution, runHead, token);
				if (!plan) return undefined;
				let recorded = execution.changelogCorrection;
				const apply = Effect.fnUntraced(function*({ repository, branchSha, base, edits, correction }: typeof plan) {
					if (yield* executions.releaseStopped(execution)) return yield* precondition('The release was cancelled');
					yield* checkDeadline;
					const checkpoint = Effect.fnUntraced(function*(head: string, pullRequestBranch?: string) {
						const saved = { base, head, pullRequestBranch };
						yield* executions.put(
							{ ...execution, runHeadSha: runHead, changelogCorrection: saved },
							[],
							checkDeadline,
						);
						recorded = saved;
					});
					const snapshot = { repository, sha: base };
					const title = `chore(release): reconcile changelog for ${execution.version}`;
					const openCorrection = Effect.fnUntraced(function*(
						headSha: string,
						branch = `release/${execution.stream}/changelog-${execution.id}-${headSha.slice(0, 12)}`,
					) {
						yield* checkpoint(headSha, branch);
						const pull = yield* resumePreparation(
							gateway,
							snapshot,
							branch,
							title,
							`Changelog correction for release execution ${execution.id}.\n\nRelease commit: ${headSha}`,
							headSha,
							'correction',
						);
						const latest = yield* head(execution, token);
						if (!latest || latest.tag || latest.ref !== repository.defaultBranch) {
							return yield* precondition('The default branch changed while opening the changelog correction PR');
						}
						if (latest.sha !== base && !(yield* versionKept({ ...execution, sourceSha: headSha }, latest.sha))) {
							return yield* precondition(moved(execution, latest));
						}
						return { ...pull, kind: 'pull-request' as const };
					});
					let corrected = base;
					if (correction?.pullRequestBranch) {
						corrected = branchSha === base
							? (yield* openCorrection(correction.head, correction.pullRequestBranch)).head
							: correction.head;
					} else if (edits.length || correction) {
						corrected = (yield* commitVersion(
							gateway,
							snapshot,
							title,
							edits,
							correction?.head,
							checkpoint,
							head => openCorrection(head),
						)).head;
					} else yield* checkpoint(base);
					return {
						...execution,
						sourceSha: corrected,
						runHeadSha: runHead,
						changelogCorrection: { base, head: corrected, pullRequestBranch: recorded?.pullRequestBranch },
						draftRelease: undefined,
					};
				});
				let current = plan;
				for (;;) {
					const result = yield* Effect.result(apply(current));
					if (Result.isSuccess(result)) return result.success;
					if (!recorded || Result.isFailure(yield* Effect.result(checkDeadline))) return yield* result.failure;
					// Only replan if the branch actually moved while applying the correction.
					const latest = yield* head(execution, token).pipe(Effect.catch(() => Effect.undefined));
					if (!latest || latest.sha === current.branchSha) return yield* result.failure;
					const retry = yield* planChangelogCorrection(
						{ ...execution, runHeadSha: runHead, changelogCorrection: recorded },
						runHead,
						token,
						latest,
					);
					if (!retry) return yield* result.failure;
					current = retry;
				}
			});
			return ReleaseCommits.of({
				changelogRepair,
				retryChangelog: Effect.fnUntraced(function*(execution, run, token) {
					if (
						!canReconcileChangelog(execution) || execution.runId !== run.id || !changelogRunMatches(execution, run)
						|| run.actor?.id !== (yield* gateway.botIdentity).id
					) return false;
					return (yield* planChangelogCorrection(execution, run.head_sha, token)) !== undefined;
				}),
				reconcileChangelog,
				recoveryTagProblem,
				releaseTagCommit,
				contains,
				head,
				moved: Effect.fnUntraced(function*(execution, token, options) {
					const tagProblem = yield* recoveryTagProblem(execution, token);
					if (tagProblem) return tagProblem;
					const current = yield* head(execution, token);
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
						if (yield* contains(execution, current.sha, token)) return undefined;
						return `Tag ${current.ref} moved to ${current.sha.slice(0, 12)}; this release builds ${
							execution.sourceSha.slice(0, 12)
						}`;
					}
					if (yield* contains(execution, current.sha, token)) return undefined;
					if (
						options?.allowChangelogCorrection
						&& (yield* planChangelogCorrection(execution, current.sha, token, current))
					) {
						return undefined;
					}
					return moved(execution, current);
				}),
			});
		}),
	);
}
