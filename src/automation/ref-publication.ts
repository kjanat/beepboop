import { Context, Effect, Layer, Option } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { requireImmutableReleases } from '@/automation/immutable-release.ts';
import { Automation } from '@/automation/service.ts';
import { TagSigning } from '@/automation/tag-signing.ts';
import type { PackageTagPage } from '@/contract/views.ts';
import type { Actor } from '@/domain/audit.ts';
import { canVerifyPublication } from '@/domain/catalog.ts';
import { retiredStates, statesAfterDispatch } from '@/domain/execution-state-groups.ts';
import type { Package } from '@/domain/inventory.ts';
import { packageId, publicationIdentity, publishablePackages } from '@/domain/package-identity.ts';
import type { PackageTagView } from '@/domain/package-tag-page.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { domainError, precondition } from '@/domain/problems/domain-error.ts';
import { logFailure, logRecovered } from '@/domain/problems/failure-log.ts';
import type { RecoveryAction } from '@/domain/recovery-actions.ts';
import type { RefPlan, RefState } from '@/domain/refs.ts';
import { tagObjectId } from '@/domain/refs.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { semVer, tagFor } from '@/domain/version.ts';
import { compareCommits } from '@/github/commit-resources.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import { readReleaseByTag } from '@/github/release-resources.ts';
import { TagSigner } from '@/github/signing.ts';
import { listWorkflowRunsForCommit, readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { verifiedPublication } from '@/publication/registries/verification.ts';
import { verifyPublication, verifySecondaryPublications } from '@/publication/registries/verify.ts';
import { readDistributionArtifact } from '@/release/distribution/artifact.ts';
import {
	createDistribution,
	readDistributionFile,
	readDistributionMode,
	restoreDistributionBranch,
} from '@/release/distribution/validation.ts';
import { mergePublications, withPublications } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { managedReleaseForObservedTag, sameReleaseEvent } from '@/release/domain/identity-keys.ts';
import type { PackageTagRow, TaggedVersion } from '@/release/domain/package-tags.ts';
import {
	checkPackageTagPage,
	checkPackageTagPages,
	frozenPackageTagRows,
	packageTagGroups,
	packageTagRows,
	taggedReleases,
} from '@/release/domain/package-tags.ts';
import { referenceProbe } from '@/release/domain/reference-probe.ts';
import {
	conflictMessage,
	planRefs,
	releaseCommit,
	streamModuleTagPrefixes,
	tagConflict,
	tagConflicts,
	tagPrefixes,
	versionTagged,
} from '@/release/domain/refs.ts';
import type { RefsRequest } from '@/release/domain/refs-request.ts';
import { Background } from '@/release/services/coordinator/background.ts';
import type { ExecutionCommitted } from '@/release/services/coordinator/executions.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';
import { RunBinder } from '@/release/services/coordinator/run-binder.ts';

type ReclaimingRelease = Pick<Execution, 'repository' | 'repositoryId' | 'stream' | 'version' | 'moduleTags'> & {
	id?: string;
};

type RedispatchTags =
	| { kind: 'preserve-plan' }
	| { kind: 'leave-tags-unchanged' }
	| { kind: 'move-tags'; tags: RefState[] };

export class RefPublication extends Context.Service<RefPublication, {
	readonly refs: (id: string, identity: RunIdentity, request: RefsRequest) => Effect.Effect<RefPlan, DomainError>;
	readonly distributionProblem: (
		execution: Execution,
		plan: RefPlan,
		refs: RefState[],
	) => Effect.Effect<string | undefined, DomainError>;
	readonly completedRelease: (execution: Execution) => Effect.Effect<Execution | undefined, DomainError>;
	readonly modulePrefixes: (execution: Execution) => Effect.Effect<string[], DomainError>;
	readonly redispatchTags: (
		execution: Execution,
		action: RecoveryAction,
		tagSnapshot?: string,
	) => Effect.Effect<RedispatchTags, DomainError>;
	readonly versionTagged: (execution: Execution) => Effect.Effect<boolean, DomainError>;
	readonly tagProblem: (execution: Execution, registries?: boolean) => Effect.Effect<string | undefined, DomainError>;
	readonly reclaimable: (
		repositoryId: number,
		stream: StreamName,
		version: string,
		primary: string,
		conflicts: RefState[],
		restartId?: string,
	) => Effect.Effect<RefState[], DomainError>;
	readonly packageTags: (
		repositoryId: number,
		stream: StreamName,
		apply: boolean,
		after: string | undefined,
		actor: Actor,
	) => Effect.Effect<PackageTagPage, DomainError>;
	readonly tagPackagesLater: (committed: ExecutionCommitted) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/RefPublication') {
	static readonly layer = Layer.effect(
		RefPublication,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const executions = yield* Executions;
			const binder = yield* RunBinder;
			const signing = yield* TagSigning;
			const signers = yield* TagSigner;
			const background = yield* Background;

			const modulePrefixes = Effect.fnUntraced(function*(execution: Execution) {
				if (execution.moduleTags) return tagPrefixes(execution.moduleTags);
				const repository = yield* automation.store.repositories.get(execution.repositoryId);
				return streamModuleTagPrefixes(
					repository?.inventory.packages ?? [],
					execution.configuration.streams[execution.stream],
				);
			});

			const completedDependency = (execution: Execution, dependency: Execution) =>
				dependency.state === 'succeeded' && dependency.stream === execution.stream
				&& dependency.version === execution.version
				&& (sameReleaseEvent(dependency, execution) || managedReleaseForObservedTag(execution, dependency));

			const completedRelease = Effect.fnUntraced(function*(execution: Execution) {
				if (execution.operation === releaseOperation) return execution;
				const visited = new Set<string>();
				const pending = execution.dependencies.map(id => ({ dependent: execution, id }));
				while (pending.length) {
					const edge = pending.pop();
					if (!edge || visited.has(edge.id)) continue;
					const dependency = yield* executions.get(edge.id);
					if (!completedDependency(edge.dependent, dependency)) continue;
					visited.add(edge.id);
					if (dependency.operation === releaseOperation) return dependency;
					for (const id of dependency.dependencies) pending.push({ dependent: dependency, id });
				}
			});

			const distributionProblem = Effect.fnUntraced(function*(
				execution: Execution,
				plan: RefPlan,
				refs: RefState[],
			) {
				const evidence = plan.distribution;
				if (!evidence) return undefined;
				const release = yield* completedRelease(execution);
				const correctionBranch = release?.changelogCorrection?.pullRequestBranch;
				if (
					evidence.sourceSha !== release?.sourceSha
					|| (correctionBranch !== undefined && evidence.branch !== correctionBranch)
					|| plan.changes.some(change => change.commit !== evidence.commit)
				) return 'Distribution refs differ from the authorized source and target';
				for (const change of plan.changes) {
					if (change.object) {
						const expected = yield* tagObjectId(change.object);
						if (!refs.some(ref => ref.name === change.name && ref.oid === expected)) {
							return 'Distribution tag object differs from the signed plan';
						}
					}
				}
				if (
					!plan.changes.every(change =>
						refs.some(ref =>
							ref.name === change.name && ref.commit === change.commit && (!change.annotated || ref.oid !== ref.commit)
						)
					)
				) return 'Distribution refs did not land';
				const gateway = automation.gateway;
				const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
				let branch = yield* readGitRef(gateway, execution.repository, 'heads', evidence.branch, token);
				if (
					!branch && correctionBranch === evidence.branch
					&& plan.changes.some(change => change.annotated && change.signed && change.object)
				) {
					// The exact signed tags landed. Restore the matching ancestry from the frozen plan.
					const write = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'write' });
					branch = yield* restoreDistributionBranch(
						gateway,
						execution.repository,
						evidence.branch,
						evidence.ancestryCommit,
						write,
					);
				}
				if (branch?.object.type !== 'commit') return 'Distribution ancestry did not land';
				if (branch.object.sha !== evidence.ancestryCommit) {
					const compared = yield* compareCommits(
						gateway,
						execution.repository,
						evidence.ancestryCommit,
						branch.object.sha,
						token,
					);
					if (compared.status !== 'ahead' || compared.merge_base_commit.sha !== evidence.ancestryCommit) {
						return 'Distribution ancestry did not land';
					}
				}
				return undefined;
			});

			const reclaimableTags = Effect.fnUntraced(function*(
				release: ReclaimingRelease,
				conflicts: readonly RefState[],
				registries: boolean,
				primary: string,
				restartId?: string,
			) {
				const version = release.version;
				if (!version || !conflicts.length || conflicts.some(tag => tag.name !== primary)) return [];
				const releases = (yield* executions.all).filter(execution =>
					execution.operation === releaseOperation && execution.stream === release.stream
					&& execution.version === version && execution.id !== release.id
				);
				const shipped = releases.some(execution =>
					statesAfterDispatch.includes(execution.state)
					|| execution.publications.some(publication =>
						publication.outcome === 'succeeded' && !publication.id.startsWith('refs:')
					)
				);
				if (shipped) return [];
				const owned: RefState[] = [];
				for (const execution of releases) {
					if (
						!retiredStates.includes(execution.state)
						|| (restartId !== undefined && restartId !== execution.id)
						|| !execution.publications.some(publication =>
							publication.id === `refs:${releaseOperation}` && publication.outcome === 'succeeded'
						)
					) continue;
					for (const change of execution.refPlan?.changes ?? []) {
						if (!change.annotated || (change.expected !== null && !change.replaces)) continue;
						const tag = conflicts.find(ref => ref.name === change.name && ref.commit === change.commit);
						if (!tag || owned.includes(tag) || tag.oid === tag.commit) continue;
						// Resuming the same execution leaves the previously confirmed tag in place.
						const oid = change.object !== undefined
							? yield* tagObjectId(change.object)
							: restartId === execution.id
							? execution.confirmedTagOid
							: undefined;
						if (tag.oid === oid) owned.push(tag);
					}
				}
				if (owned.length !== conflicts.length) return [];
				const record = yield* automation.store.repositories.get(release.repositoryId);
				const stream = record?.configuration?.streams[release.stream];
				const prefixes = [
					...streamModuleTagPrefixes(record?.inventory.packages ?? [], stream),
					...tagPrefixes(release.moduleTags ?? []),
				];
				for (const execution of releases) prefixes.push(...yield* modulePrefixes(execution));
				if (prefixes.some(prefix => `${prefix}${version}` === primary)) return [];
				const gateway = automation.gateway;
				const token = yield* gateway.token(release.repository, release.repositoryId, {
					contents: 'read',
					actions: 'read',
				});
				for (const execution of releases) {
					if (execution.runId === undefined) continue;
					const run = yield* readWorkflowRunById(gateway, release.repository, execution.runId, token);
					if (run.status !== 'completed') return [];
				}
				for (const commit of new Set(owned.map(tag => tag.commit))) {
					for (let page = 1;; page++) {
						const { workflow_runs: runs } = yield* listWorkflowRunsForCommit(
							gateway,
							release.repository,
							commit,
							token,
							page,
						);
						if (runs.some(run => run.status !== 'completed')) return [];
						if (runs.length < 100) break;
					}
				}
				for (const tag of owned) {
					const published = yield* readReleaseByTag(gateway, release.repository, tag.name, token);
					if (
						published
						&& !(published.draft
							&& releases.some(execution => execution.id === restartId && execution.draftRelease?.id === published.id))
					) return [];
				}
				if (!registries) return owned;
				if (!record || !stream) return [];
				const packages = publishablePackages(record.inventory.packages, stream.packages);
				return (yield* registriesUnpublished(release, version, packages, releases)) ? owned : [];
			});

			const registriesUnpublished = Effect.fnUntraced(function*(
				release: ReclaimingRelease,
				version: string,
				packages: Package[],
				releases: Execution[],
			) {
				const transport = automation.dependencies.transport;
				const context = automation.gateway.verification(release.repository, release.repositoryId);
				const probes = new Map<string, Publication>();
				const addProbe = (probe: Publication) => {
					const registry = probe.identity?.qualifiers?.repository_url;
					probes.set(JSON.stringify([probe.manager, probe.name, probe.version, registry]), probe);
				};
				for (const pkg of packages) {
					addProbe({
						id: packageId(pkg),
						identity: publicationIdentity(pkg, version),
						manager: pkg.manager,
						name: pkg.name,
						version,
						outcome: 'pending',
						required: true,
					});
				}
				for (const execution of releases) {
					const frozen = execution.configuration.streams[execution.stream];
					const references = [
						...(frozen?.packages ?? []),
						...(frozen?.companionModules ?? []),
						...(frozen?.mustPublish ?? []),
						...(execution.workflow?.publications ?? []),
					];
					for (const reference of references) {
						const probe = referenceProbe(reference, version);
						if (probe) addProbe(probe);
					}
					for (const publication of execution.publications) {
						if (publication.manager === 'workflow' || publication.id.startsWith('refs:')) continue;
						addProbe({
							id: publication.id,
							...(publication.identity ? { identity: publication.identity } : {}),
							manager: publication.manager,
							name: publication.name,
							version,
							outcome: 'pending',
							required: true,
						});
					}
				}
				const outcomes = yield* Effect.forEach(
					[...probes.values()].filter(publication => canVerifyPublication(publication.manager)),
					publication =>
						Effect.all([
							verifyPublication(publication, transport, context),
							verifySecondaryPublications(publication, transport),
						]).pipe(Effect.map(([primary, secondary]) => [primary, ...secondary])),
					{ concurrency: 8 },
				);
				return outcomes.flat().every(outcome => outcome._tag === 'Pending');
			});

			const packageTagWork = Effect.fnUntraced(function*(
				repository: string,
				repositoryId: number,
				rows: (refs: RefState[]) => PackageTagRow[],
				apply: boolean,
			) {
				const gateway = automation.gateway;
				const refs = yield* gateway.tagRefs(repository, repositoryId);
				const transport = automation.dependencies.transport;
				const context = gateway.verification(repository, repositoryId);
				const create = (row: PackageTagRow) =>
					signing.createTag(repository, repositoryId, { name: row.tag, commit: row.commit });
				const check = (row: PackageTagRow): Effect.Effect<PackageTagView> =>
					Effect.gen(function*() {
						const base = { tag: row.tag, version: row.version, commit: row.commit };
						if (row.state === 'exists') return { ...base, outcome: 'exists' };
						if (row.state === 'conflict') {
							return {
								...base,
								outcome: 'conflict',
								reason: `${row.tag} already targets ${row.target.slice(0, 12)}`,
							};
						}
						let published = false;
						const unanswered: string[] = [];
						for (const { reference, publication } of row.probes) {
							const verified = verifiedPublication(
								publication,
								yield* verifyPublication(publication, transport, context),
							);
							if (verified.outcome === 'succeeded') {
								published = true;
								break;
							}
							if (verified.outcome !== 'pending') unanswered.push(`${reference} is ${verified.outcome}`);
						}
						if (!published && unanswered.length) {
							return {
								...base,
								outcome: 'failed',
								reason: `The registry did not confirm ${row.version}: ${unanswered.join(', ')}`,
							};
						}
						if (!published) return { ...base, outcome: 'unpublished' };
						if (!apply) return { ...base, outcome: 'publishable' };
						const created = yield* Effect.result(create(row));
						return created._tag === 'Success'
							? { ...base, outcome: 'created' }
							: { ...base, outcome: 'failed', reason: decodeError(created.failure) };
					});
				return { rows: rows(refs), check };
			});

			const requireUnpublished = Effect.fnUntraced(function*(execution: Execution, version: string, tag: string) {
				const { gateway, store } = automation;
				const blocked = precondition(
					`Publication may have already started. Check GitHub Releases and package registries for ${version}.`,
				);
				if (
					execution.operation !== releaseOperation || execution.release || execution.confirmedTagOid
					|| execution.publications.some(p => p.outcome === 'succeeded' || p.outcome === 'uncertain')
				) {
					return yield* blocked;
				}
				const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
				const release = yield* readReleaseByTag(gateway, execution.repository, tag, token);
				if (release && !release.draft) return yield* blocked;
				const record = yield* store.repositories.get(execution.repositoryId);
				const stream = execution.configuration.streams[execution.stream];
				if (!record || !stream) return yield* precondition('Release stream is unavailable');
				const packages = publishablePackages(
					record.inventory.packages,
					stream.packages && [
						...stream.packages,
						...stream.companionModules ?? [],
					],
				);
				if (!(yield* registriesUnpublished(execution, version, packages, [execution]))) return yield* blocked;
			});
			const publishRefs = Effect.fnUntraced(function*(id: string, identity: RunIdentity, request: RefsRequest) {
				const { execution, workflow } = yield* binder.bind(id, identity, {
					_tag: 'SameRunAndName',
					mismatch: 'Ref operation identity mismatch',
				});
				const policy = workflow.refs;
				const version = execution.version;
				if (!policy || !version) return yield* precondition('No configured ref operation');
				const release = yield* completedRelease(execution);
				if (!release) {
					return yield* precondition('Ref operation requires a completed release');
				}
				const gateway = automation.gateway;
				const complete = request._tag === 'CompleteRefs';
				const files = yield* Effect.gen(function*() {
					if (request._tag === 'PlanRefs') return request.files;
					if (request._tag === 'CompleteRefs') return [];
					if (!policy.distribution) return yield* precondition('Unexpected distribution artifact');
					return yield* readDistributionArtifact(gateway, {
						artifact: request.artifact,
						identity,
						sourceSha: release.sourceSha,
						paths: policy.distribution.files,
					});
				});
				const refs = complete && !execution.refPlan?.distribution
					? []
					: yield* gateway.tagRefs(execution.repository, execution.repositoryId);
				const pending = (execution.reclaims ?? []).filter(tag =>
					refs.some(ref => ref.name === tag.name && ref.oid === tag.oid)
				);
				if (pending.length) {
					const kept = yield* reclaimableTags(execution, pending, true, `${policy.prefix}${version}`);
					if (kept.length !== pending.length) {
						return yield* precondition(
							`${
								pending.map(tag => tag.name).join(', ')
							} can no longer move: a release of ${version} published or runs`,
						);
					}
				}
				let plan = execution.refPlan;
				if (!plan || execution.tagMoves) {
					if (execution.tagMoves?.some(tag => !refs.some(ref => ref.name === tag.name && ref.oid === tag.oid))) {
						return yield* precondition('A version tag changed after approval. Review the tags again.');
					}
					if (complete) return yield* precondition('Ref plan has not been authorized');
					if (execution.tagMoves?.length) {
						yield* requireUnpublished(execution, version, `${policy.prefix}${version}`);
					}
					const read = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
					yield* requireImmutableReleases({
						gateway,
						repository: execution.repository,
						token: read,
						required: policy.immutable,
					});
					let target = release.sourceSha;
					let distribution: RefPlan['distribution'];
					if (plan?.distribution) {
						distribution = plan.distribution;
						target = distribution.commit;
					} else if (policy.distribution) {
						if (policy.phase !== 'version' || !policy.signed) {
							return yield* precondition('Distribution publication requires signed version refs');
						}
						const signer = yield* signers.current;
						if (Option.isNone(signer)) {
							return yield* precondition('Distribution publication requires the signing service');
						}
						distribution = yield* createDistribution(gateway, {
							repository: execution.repository,
							repositoryId: execution.repositoryId,
							sourceSha: release.sourceSha,
							sourceBranch: release.changelogCorrection?.pullRequestBranch,
							version,
							paths: policy.distribution.files,
							files,
							signer: signer.value,
						});
						target = distribution.commit;
					} else {
						if (files.length) return yield* precondition('No distribution files are configured');
						if (policy.phase === 'aliases') {
							const targets = new Set<string>();
							const visited = new Set<string>();
							const collect = (dependent: Execution, id: string): Effect.Effect<void, DomainError> =>
								Effect.gen(function*() {
									const dependency = yield* executions.get(id);
									if (
										!completedDependency(dependent, dependency)
										|| dependency.configurationSha !== execution.configurationSha
									) return yield* precondition('Alias dependency identity changed');
									if (visited.has(id)) return;
									visited.add(id);
									if (dependency.refPlan?.distribution) targets.add(dependency.refPlan.distribution.commit);
									for (const parent of dependency.dependencies) yield* collect(dependency, parent);
								});
							for (const id of execution.dependencies) yield* collect(execution, id);
							if (targets.size > 1) {
								return yield* precondition('Alias dependencies contain different distribution targets');
							}
							target = targets.values().next().value ?? target;
						}
					}
					const changes = yield* planRefs(
						policy,
						version,
						target,
						refs,
						yield* modulePrefixes(execution),
						execution.tagMoves ?? execution.reclaims ?? [],
					);
					plan = yield* signing.sign({
						repository: execution.repository,
						executionId: id,
						version,
						changes,
						...(distribution ? { distribution } : {}),
					});
					yield* executions.put({ ...execution, refPlan: plan, tagMoves: undefined });
				}
				if (!complete && plan.distribution && policy.distribution) {
					if (
						files.length !== policy.distribution.files.length
						|| new Set(files.map(file => file.path)).size !== files.length
						|| files.some(file => !policy.distribution?.files.includes(file.path))
					) return yield* precondition('Distribution files differ from the frozen plan');
					const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
					for (const file of files) {
						if (
							(yield* readDistributionFile(
								gateway,
								execution.repository,
								file.path,
								plan.distribution.commit,
								file.encoding,
								token,
							)) !== file.after
							|| (yield* readDistributionFile(
								gateway,
								execution.repository,
								file.path,
								release.sourceSha,
								file.encoding,
								token,
							))
								!== file.before
							|| (yield* readDistributionMode(
								gateway,
								execution.repository,
								file.path,
								plan.distribution.commit,
								token,
							))
								!== (file.mode ?? '100644')
						) return yield* precondition('Distribution files differ from the frozen plan');
					}
					const correctionBranch = release.changelogCorrection?.pullRequestBranch;
					if (
						correctionBranch === plan.distribution.branch && plan.distribution.sourceSha === release.sourceSha
						&& !(yield* readGitRef(gateway, execution.repository, 'heads', correctionBranch, token))
						&& (yield* distributionProblem(execution, plan, refs))
					) {
						const write = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'write' });
						yield* restoreDistributionBranch(gateway, execution.repository, correctionBranch, release.sourceSha, write);
					}
				}
				// GitHub requires workflow-write permission for some historical commits.
				// Keep that permission on the server and create only the frozen, signed tag.
				const change = plan.changes[0];
				if (
					!complete && policy.phase === 'version' && !plan.distribution && !policy.distribution
					&& plan.repository === execution.repository && plan.executionId === id && plan.version === version
					&& plan.changes.length === 1 && change?.name === `${policy.prefix}${version}`
					&& change.commit === release.sourceSha && change.signed && change.annotated
					&& change.expected === null && !change.replaces && change.object !== undefined
				) {
					const oid = yield* tagObjectId(change.object);
					const existing = refs.find(ref => ref.name === change.name);
					if (existing && (existing.oid !== oid || existing.commit !== change.commit)) {
						return yield* precondition(`Version tag ${change.name} differs from the frozen signed tag`);
					}
					if (!existing) {
						const head = yield* gateway.defaultRevision(execution.repository, execution.repositoryId);
						if (
							head.sha === change.commit || !(yield* gateway.contains(
								execution.repository,
								execution.repositoryId,
								change.commit,
								head.sha,
							))
						) return plan;
						yield* signing.createPlannedTag(execution.repository, execution.repositoryId, change);
					}
					// The runner verifies the published object without attempting to write it.
					return { ...plan, changes: [{ ...change, expected: oid }] };
				}
				if (complete) {
					const tag = request.versionTag;
					if (tag) {
						const primary = plan.changes[0];
						if (
							policy.phase !== 'version' || tag.name !== `${policy.prefix}${version}`
							|| primary?.name !== tag.name || !primary.annotated || primary.object !== undefined
							|| (primary.expected !== null && !primary.replaces) || tag.commit !== primary.commit
							|| tag.oid === tag.commit
						) {
							return yield* precondition('Version tag receipt differs from the authorized ref plan');
						}
						if (execution.confirmedTagOid && execution.confirmedTagOid !== tag.oid) {
							return yield* precondition('Confirmed version tag changed');
						}
					}
					const problem = yield* distributionProblem(execution, plan, refs);
					if (problem) return yield* precondition(problem);
					const confirmed: Execution = tag ? { ...execution, confirmedTagOid: tag.oid } : execution;
					yield* executions.put(withPublications(
						confirmed,
						yield* mergePublications(confirmed.publications, [{
							id: `refs:${confirmed.operation}`,
							manager: 'workflow',
							name: confirmed.repository,
							version,
							outcome: 'succeeded',
							required: true,
						}]),
					));
				}
				return plan;
			});

			return RefPublication.of({
				refs: publishRefs,
				distributionProblem,
				completedRelease,
				modulePrefixes,
				redispatchTags: Effect.fnUntraced(
					function*(execution: Execution, action: RecoveryAction, tagSnapshot?: string) {
						const policy = execution.workflow?.refs;
						const version = safeDecode(semVer, execution.version);
						if (policy?.phase !== 'version' || !version.success) {
							return yield* precondition('Expected a versioned release');
						}
						const { gateway } = automation;
						const refs = yield* gateway.tagRefs(execution.repository, execution.repositoryId);
						const prefixes = yield* modulePrefixes(execution);
						const source = (yield* completedRelease(execution))?.sourceSha ?? execution.sourceSha;
						const commit = releaseCommit(execution, source);
						const conflicts = tagConflicts(policy, version.data, commit, refs, prefixes);
						if (!conflicts.length && action === 'redispatch-retag') {
							return yield* precondition('The tag conflict changed. Check the release again.');
						}
						if (versionTagged(policy, version.data, commit, refs, prefixes)) return { kind: 'preserve-plan' } as const;

						yield* requireUnpublished(execution, version.data, tagFor(policy, version.data));
						if (!conflicts.length) return { kind: 'preserve-plan' } as const;
						if (action === 'redispatch-anyway') return { kind: 'leave-tags-unchanged' } as const;
						const snapshot = yield* fromPromise(() =>
							sha256Hex(JSON.stringify([execution.id, commit, conflicts.map(t => [t.name, t.oid, t.commit])]))
						);
						if (action === 'redispatch-retag' && tagSnapshot === snapshot) {
							return { kind: 'move-tags', tags: conflicts } as const;
						}
						const targets = conflicts.map(conflictMessage).join('. ');
						const distribution = !!policy.distribution && !execution.refPlan?.distribution;
						const destination = distribution
							? `the distribution built from ${source.slice(0, 12)}`
							: commit.slice(0, 12);
						return yield* domainError(
							{
								code: 'conflict',
								kind: 'release-tag',
								actual: snapshot,
								expected: commit,
								tagConflict: {
									tags: conflicts.map(({ name, commit }) => ({ name, commit })),
									repository: execution.repository,
									commit: distribution ? source : commit,
									distribution,
								},
							},
							`${targets}. The release target is ${destination}.`,
						);
					},
				),
				versionTagged: Effect.fnUntraced(function*(execution: Execution) {
					const policy = execution.workflow?.refs;
					const version = safeDecode(semVer, execution.version);
					if (!policy || !version.success) return false;
					const refs = yield* automation.gateway.tagRefs(execution.repository, execution.repositoryId);
					const source = (yield* completedRelease(execution))?.sourceSha ?? execution.sourceSha;
					return versionTagged(
						policy,
						version.data,
						releaseCommit(execution, source),
						refs,
						yield* modulePrefixes(execution),
					);
				}),
				tagProblem: Effect.fnUntraced(function*(execution: Execution, registries = false) {
					const policy = execution.workflow?.refs;
					const version = safeDecode(semVer, execution.version);
					if (execution.operation !== releaseOperation || !policy || !version.success) return undefined;
					const refs = yield* automation.gateway.tagRefs(execution.repository, execution.repositoryId);
					const conflict = tagConflict(
						policy,
						version.data,
						execution.sourceSha,
						refs,
						yield* modulePrefixes(execution),
						execution.reclaims ?? [],
					);
					if (conflict) return conflictMessage(conflict);
					const pending = (execution.reclaims ?? []).filter(tag =>
						refs.some(ref => ref.name === tag.name && ref.oid === tag.oid)
					);
					if (!pending.length) return undefined;
					const kept = yield* reclaimableTags(execution, pending, registries, tagFor(policy, version.data));
					const lost = pending.find(tag => !kept.some(entry => entry.name === tag.name));
					return lost && `${conflictMessage(lost)}, and that release published packages`;
				}),
				reclaimable: Effect.fnUntraced(function*(
					repositoryId: number,
					stream: StreamName,
					version: string,
					primary: string,
					conflicts: RefState[],
					restartId?: string,
				) {
					const record = yield* automation.store.repositories.get(repositoryId);
					if (!record) return [];
					const probe = { repository: record.name, repositoryId: record.id, stream, version };
					return yield* reclaimableTags(probe, conflicts, true, primary, restartId);
				}),
				packageTags: Effect.fnUntraced(function*(
					repositoryId: number,
					stream: StreamName,
					apply: boolean,
					after: string | undefined,
					actor: Actor,
				) {
					const record = yield* automation.store.repositories.get(repositoryId);
					if (!record?.configuration) return yield* precondition('Repository not configured');
					const configured = record.configuration.streams[stream];
					if (!configured) return yield* precondition(`Unknown stream ${stream}`);
					const references = configured.packageTags ?? [];
					if (!references.length) return yield* precondition(`Stream ${stream} names no packageTags`);
					const policy = configured.release.workflow?.refs;
					if (policy?.phase !== 'version') {
						return yield* precondition(`Stream ${stream} pushes no version tag, so its packages get no tags`);
					}
					const groups = packageTagGroups(references, policy.prefix, record.inventory.packages);
					const work = yield* packageTagWork(
						record.name,
						record.id,
						refs => packageTagRows(groups, taggedReleases(policy.prefix, refs), refs),
						apply,
					);
					const page = yield* checkPackageTagPage(work.rows, after, work.check);
					if (apply) {
						const created = page.results.filter(result => result.outcome === 'created').map(result => result.tag);
						yield* automation.store.audit(
							actor,
							'repository.package-tags',
							`${record.name}: ${created.length ? created.join(', ') : 'none created'}`,
						);
					}
					return page;
				}),
				tagPackagesLater: Effect.fnUntraced(function*({ execution, previous }: ExecutionCommitted) {
					if (execution.state !== 'succeeded' || previous?.state === 'succeeded') return;
					const releaseExecution = execution.operation === releaseOperation
						? execution
						: execution.version === undefined
						? undefined
						: (yield* executions.all).find(other =>
							other.operation === releaseOperation && other.state === 'succeeded' && other.stream === execution.stream
							&& other.version === execution.version
						);
					const references = releaseExecution?.configuration.streams[releaseExecution.stream]?.packageTags;
					const policy = releaseExecution?.workflow?.refs;
					const version = releaseExecution?.version;
					if (!releaseExecution || !references?.length || policy?.phase !== 'version' || !version) return;
					const release: TaggedVersion = { version, commit: releaseExecution.sourceSha };
					const frozen = releaseExecution.packageTags;
					const work = Effect.gen(function*() {
						const packages = frozen
							? []
							: (yield* automation.store.repositories.get(execution.repositoryId))?.inventory.packages ?? [];
						const work = yield* packageTagWork(
							execution.repository,
							execution.repositoryId,
							refs =>
								frozen
									? frozenPackageTagRows(frozen, release, refs)
									: packageTagRows(packageTagGroups(references, policy.prefix, packages), [release], refs),
							true,
						);
						const results = yield* checkPackageTagPages(work.rows, work.check);
						for (
							const result of results.filter(result => result.outcome === 'failed' || result.outcome === 'conflict')
						) {
							yield* logFailure(
								'package-tags.failed',
								precondition(result.reason ?? `${result.tag} was not created`),
								{ executionId: execution.id, tag: result.tag },
							);
						}
					}).pipe(logRecovered('package-tags.failed', { executionId: execution.id }));
					yield* background.fork(work);
				}),
			});
		}),
	);

	static readonly packageTagSchedule = Layer.effectDiscard(Effect.gen(function*() {
		const publication = yield* RefPublication;
		yield* (yield* Executions).onCommitted(publication.tagPackagesLater);
	}));
}
