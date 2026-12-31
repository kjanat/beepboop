import { Context, Effect, Layer, Option, Semaphore } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { requireImmutableReleases } from '@/automation/immutable-release.ts';
import { releaseAncestryProblem } from '@/automation/release-ancestry.ts';
import { repositoryConfiguration } from '@/automation/repository-configuration.ts';
import { Automation } from '@/automation/service.ts';
import { containsAncestry, TagSigning } from '@/automation/tag-signing.ts';
import type { PackageTagPage } from '@/contract/views.ts';
import type { Actor } from '@/domain/audit.ts';
import { canVerifyPublication } from '@/domain/catalog.ts';
import { configurationPath } from '@/domain/configuration/path.ts';
import { retiredStates, statesAfterDispatch } from '@/domain/execution-state-groups.ts';
import type { Package } from '@/domain/inventory.ts';
import { packageId, publicationIdentity, publishablePackages } from '@/domain/package-identity.ts';
import type { PackageTagView } from '@/domain/package-tag-page.ts';
import { fromJson, fromPromise } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { domainError, precondition } from '@/domain/problems/domain-error.ts';
import { logFailure, logRecovered } from '@/domain/problems/failure-log.ts';
import type { RecoveryAction } from '@/domain/recovery-actions.ts';
import { matchesRef } from '@/domain/ref-pattern.ts';
import { signingUnclear, tagForm } from '@/domain/ref-policy.ts';
import type { PlannedRef, RefPlan, RefPolicy, RefState } from '@/domain/refs.ts';
import { plannedTagOid, tagObjectId } from '@/domain/refs.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { semVer, tagFor } from '@/domain/version.ts';
import { workflowRef } from '@/domain/workflow-path.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import { readReleaseByTag } from '@/github/release-resources.ts';
import { TagSigner } from '@/github/signing.ts';
import { listWorkflowRunsForCommit, readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import { DurableStorage } from '@/persistence/durable/storage.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { verifiedPublication } from '@/publication/registries/verification.ts';
import { verifyPublication, verifySecondaryPublications } from '@/publication/registries/verify.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { readDistributionArtifact } from '@/release/distribution/artifact.ts';
import {
	createDistribution,
	distributionCommitsMatch,
	readDistributionFile,
	readDistributionMode,
} from '@/release/distribution/validation.ts';
import { dependenciesReady, mergePublications, withPublications } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { sameRelease } from '@/release/domain/identity-keys.ts';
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
	versionTags,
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
	/** Undefined when every tag of the release is in place. Otherwise the tags to replace, and the plan of a distribution, whose tags come back on the same commit. */
	readonly tagsToRestore: (
		execution: Execution,
		policy: RefPolicy | undefined,
		reason: 'start' | 'retry',
	) => Effect.Effect<{ tagMoves: RefState[]; destinations: string[]; refPlan?: RefPlan } | undefined, DomainError>;
	/** Whether every tag of a release is on GitHub at its commit, also when someone made it again by hand. */
	readonly tagged: (release: Execution) => Effect.Effect<boolean, DomainError>;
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
	/** Moves the aliases of an operation that has no workflow. */
	readonly moveAliases: (execution: Execution) => Effect.Effect<void, DomainError>;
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
			const storage = yield* DurableStorage;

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
				&& sameRelease(execution, dependency);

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
				if (!evidence) {
					for (const [index, change] of plan.changes.entries()) {
						const confirmed = index === 0 && execution.workflow?.refs?.phase === 'version'
							? execution.confirmedTagOid
							: undefined;
						const oid = yield* plannedTagOid(change, confirmed);
						if (
							!oid || !refs.some(ref => ref.name === change.name && ref.oid === oid && ref.commit === change.commit)
						) {
							return `Tag ${change.name} differs from the frozen plan`;
						}
					}
					return undefined;
				}
				const release = yield* completedRelease(execution);
				const correctionBranch = release?.changelogCorrection?.pullRequestBranch;
				if (
					evidence.sourceSha !== release?.sourceSha
					|| (correctionBranch !== undefined && evidence.branch !== correctionBranch)
					|| plan.changes.some(change => change.commit !== evidence.commit)
				) return 'Distribution refs differ from the authorized source and target';
				for (const change of plan.changes) {
					const expected = yield* plannedTagOid(change);
					const ref = refs.find(ref => ref.name === change.name);
					if (!expected || ref?.oid !== expected) return 'Distribution tag object differs from the signed plan';
					if (!ref || ref.commit !== change.commit || change.annotated !== (ref.oid !== ref.commit)) {
						return 'Distribution refs did not land';
					}
				}
				const gateway = automation.gateway;
				const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
				if (!(yield* distributionCommitsMatch(gateway, execution.repository, token, evidence))) {
					return 'Distribution commit signatures, trees or parents differ from the frozen plan';
				}
				const branch = yield* readGitRef(gateway, execution.repository, 'heads', evidence.branch, token);
				if (
					branch?.object.type !== 'commit'
					|| !(yield* containsAncestry(
						gateway,
						execution.repository,
						token,
						evidence.ancestryCommit,
						branch.object.sha,
					))
				) return 'Distribution ancestry did not land';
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

			const destinations = (execution: Execution): string[] => {
				const stream = execution.configuration.streams[execution.stream];
				return [
					...(stream?.packages ?? []),
					...(stream?.companionModules ?? []),
					...(stream?.mustPublish ?? []),
					...(execution.workflow?.publications ?? []),
				];
			};
			const registriesUnpublished = Effect.fnUntraced(function*(
				release: ReclaimingRelease,
				version: string,
				packages: Package[],
				releases: Execution[],
				earlier: readonly string[] = [],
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
				for (const reference of new Set([...earlier, ...releases.flatMap(destinations)])) {
					const probe = referenceProbe(reference, version);
					if (probe) addProbe(probe);
				}
				for (const execution of releases) {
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

			// Scheduled package tags and backfill requests share storage but run outside CoordinatorLock.
			const packagePlans = yield* Semaphore.make(1);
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
				const freeze = Effect.fnUntraced(function*(row: PackageTagRow) {
					const key = `package:${row.tag}`;
					const frozen = yield* storage.get(Keys.promotion, key);
					if (frozen) return frozen.plan;
					if (Option.isNone(yield* signers.current)) return yield* precondition('Package tags need the tag signer');
					const plan = yield* signing.sign({
						repository,
						executionId: key,
						version: row.version,
						changes: [{ name: row.tag, commit: row.commit, expected: null, signed: true, annotated: true }],
					}, row.tag);
					yield* storage.put(Keys.promotion, key, { plan });
					return plan;
				});
				const create = Effect.fnUntraced(function*(row: PackageTagRow) {
					const plan = yield* Semaphore.withPermit(packagePlans, freeze(row));
					if (plan.repository !== repository || plan.changes[0]?.commit !== row.commit) {
						return yield* precondition(`Package tag ${row.tag} differs from its frozen target`);
					}
					yield* signing.publish(repositoryId, plan);
				});
				const verifyExisting = Effect.fnUntraced(function*(row: PackageTagRow & { state: 'exists' }) {
					const frozen = yield* storage.get(Keys.promotion, `package:${row.tag}`);
					if (!frozen) return true;
					const { plan } = frozen;
					const change = plan.changes[0];
					if (
						plan.repository !== repository || change?.name !== row.tag || change.commit !== row.commit
						|| !change.object || (yield* tagObjectId(change.object)) !== row.oid
					) return false;
					yield* gateway.verifyTag(repository, repositoryId, row.oid, row.tag, row.commit, true);
					return true;
				});
				const check = (row: PackageTagRow): Effect.Effect<PackageTagView> =>
					Effect.gen(function*() {
						const base = { tag: row.tag, version: row.version, commit: row.commit };
						if (row.state === 'exists') {
							const verified = yield* Effect.result(verifyExisting(row));
							if (verified._tag === 'Failure') {
								return { ...base, outcome: 'failed', reason: decodeError(verified.failure) };
							}
							return verified.success
								? { ...base, outcome: 'exists' }
								: { ...base, outcome: 'conflict', reason: `${row.tag} differs from its frozen tag object` };
						}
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
				const releases = (yield* executions.all).filter(other =>
					other.stream === execution.stream && other.version === version
				);
				const unpublished = yield* registriesUnpublished(
					execution,
					version,
					packages,
					releases,
					execution.earlierDestinations,
				);
				if (!unpublished) return yield* blocked;
			});
			const recordPublished = Effect.fnUntraced(function*(
				execution: Execution,
				plan: RefPlan,
				oid: string | null | undefined,
			) {
				const confirmed: Execution = {
					...execution,
					refPlan: plan,
					tagMoves: undefined,
					...(oid ? { confirmedTagOid: oid } : {}),
				};
				yield* executions.put(withPublications(
					confirmed,
					yield* mergePublications(confirmed.publications, [{
						id: `refs:${confirmed.operation}`,
						manager: 'workflow',
						name: confirmed.repository,
						version: plan.version,
						outcome: 'succeeded',
						required: true,
					}]),
				));
			});

			const publishedRefs = (execution: Execution) =>
				execution.publications.some(p => p.id === `refs:${execution.operation}` && p.outcome === 'succeeded');

			// Old Actions post a receipt after their Git step. It can contradict the plan, never supply missing evidence.
			const confirmLanded = Effect.fnUntraced(function*(
				execution: Execution,
				plan: RefPlan,
				required: readonly PlannedRef[],
				refs: RefState[],
				versionTag: RefState | undefined,
				receipt: RefState | undefined,
			) {
				const versionPhase = execution.workflow?.refs?.phase === 'version';
				if (
					plan.changes.length !== required.length || (!versionPhase && !versionTag)
					|| (plan.versionTag && (plan.versionTag.name !== versionTag?.name
						|| plan.versionTag.oid !== versionTag.oid || plan.versionTag.commit !== versionTag.commit))
				) return yield* precondition('Frozen refs differ from the approved release');
				let primary: RefState | undefined;
				for (const [index, target] of required.entries()) {
					const change = plan.changes[index];
					if (
						!change || change.name !== target.name || change.commit !== target.commit
						|| change.annotated !== target.annotated || (target.signed && !change.signed)
					) return yield* precondition(`Tag ${target.name} differs from the authorized ref plan`);
					const isPrimary = versionPhase && index === 0;
					const confirmed = isPrimary ? execution.confirmedTagOid : undefined;
					const oid = yield* plannedTagOid(change, confirmed);
					const current = refs.find(ref => ref.name === change.name);
					if (!oid || current?.oid !== oid || current.commit !== change.commit) {
						return yield* precondition(`Tag ${change.name} differs from the frozen plan or lacks a pinned object`);
					}
					if (change.annotated) {
						yield* automation.gateway.verifyTag(
							execution.repository,
							execution.repositoryId,
							oid,
							change.name,
							change.commit,
							change.signed,
						);
					}
					if (isPrimary) primary = current;
				}
				if (
					receipt
					&& (receipt.name !== primary?.name || receipt.commit !== primary.commit || receipt.oid !== primary.oid)
				) {
					return yield* precondition('Version tag receipt differs from the authorized ref plan');
				}
				if (plan.distribution) {
					const problem = yield* distributionProblem(execution, plan, refs);
					if (problem) return yield* precondition(problem);
				}
				// Pin the verified dependency for later release reconciliation, even with an old receipt.
				const landed = !versionPhase && !plan.versionTag && versionTag ? { ...plan, versionTag } : plan;
				if (landed !== plan || !publishedRefs(execution)) {
					yield* recordPublished(execution, landed, primary?.oid);
				}
				return landed;
			});
			const publishRefs = Effect.fnUntraced(function*(id: string, identity: RunIdentity, request: RefsRequest) {
				const { execution, workflow } = yield* binder.bind(id, identity, {
					_tag: 'SameRunAndName',
					mismatch: 'Ref operation identity mismatch',
				});
				const policy = workflow.refs;
				const version = execution.version;
				if (!policy || !version) return yield* precondition('No configured ref operation');
				if (
					identity.workflowRef !== workflowRef(execution.repository, workflow.file, identity.ref)
					|| !matchesRef(workflow.ref, identity.ref)
				) {
					return yield* precondition('Ref operation workflow mismatch');
				}
				return yield* landRefs(execution, policy, version, request, identity);
			});
			/** Older executions do not say whether the repository asked for unsigned tags. Its configuration does. */
			const policyAsWritten = Effect.fnUntraced(function*(
				execution: Execution,
				policy: RefPolicy,
			): Effect.fn.Return<RefPolicy, DomainError> {
				if (policy.distribution || !signingUnclear(policy)) return policy;
				const { gateway } = automation;
				const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
				const document = yield* gateway.file(
					execution.repository,
					configurationPath,
					execution.configurationSha,
					token,
				);
				if (document === null) return policy;
				const { configuration } = yield* repositoryConfiguration(
					gateway,
					yield* fromJson(document),
					execution.presetShas,
				);
				const stream = configuration.streams[execution.stream];
				const written = execution.operation === releaseOperation
					? stream?.release.workflow?.refs
					: stream?.workflows[execution.operation]?.refs;
				return written?.signed === false ? { ...policy, kind: written.kind } : policy;
			});
			const landRefs = Effect.fnUntraced(function*(
				execution: Execution,
				stored: RefPolicy,
				version: string,
				request: RefsRequest,
				identity?: RunIdentity,
			) {
				const { id } = execution;
				const policy = yield* policyAsWritten(execution, stored);
				const release = yield* completedRelease(execution);
				if (!release) {
					return yield* precondition('Ref operation requires a completed release');
				}
				const gateway = automation.gateway;
				const ancestry = yield* releaseAncestryProblem(gateway, release);
				if (ancestry === 'source') return yield* precondition('Release source is outside default branch ancestry');
				if (ancestry === 'correction') {
					return yield* precondition('Changelog correction is outside the approved release ancestry');
				}
				const files = yield* Effect.gen(function*() {
					if (request._tag === 'ConfirmRefs') return [];
					if (request._tag === 'PlanRefs') return request.files;

					if (!policy.distribution || !identity) return yield* precondition('Unexpected distribution artifact');
					return yield* readDistributionArtifact(gateway, {
						artifact: request.artifact,
						identity,
						sourceSha: release.sourceSha,
						paths: policy.distribution.files,
					});
				});
				const refs = yield* gateway.tagRefs(execution.repository, execution.repositoryId);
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
				const targets = new Set<string>();
				const versionName = `${policy.prefix}${version}`;
				const versionTag = refs.find(ref => ref.name === versionName);
				let approved = false;
				if (policy.phase === 'aliases') {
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
							const dependencyPlan = dependency.refPlan;
							if (dependencyPlan?.distribution) {
								const problem = yield* distributionProblem(dependency, dependencyPlan, refs);
								if (problem) return yield* precondition(problem);
								targets.add(dependencyPlan.distribution.commit);
							}
							const versionChange = dependencyPlan?.changes.find(change => change.name === versionName);
							if (versionChange && dependency.workflow?.refs?.phase === 'version') {
								const confirmed = versionChange === dependencyPlan?.changes[0] ? dependency.confirmedTagOid : undefined;
								const oid = yield* plannedTagOid(versionChange, confirmed);
								if (!oid || !versionTag || oid !== versionTag.oid || versionChange.commit !== versionTag.commit) {
									return yield* precondition(`Version tag ${versionName} differs from the approved release`);
								}
								if (versionChange.annotated) {
									yield* gateway.verifyTag(
										execution.repository,
										execution.repositoryId,
										oid,
										versionName,
										versionTag.commit,
										versionChange.signed,
									);
								}
								approved = true;
							}
							for (const parent of dependency.dependencies) yield* collect(dependency, parent);
						});
					for (const id of execution.dependencies) yield* collect(execution, id);
					if (targets.size > 1) {
						return yield* precondition('Alias dependencies contain different distribution targets');
					}

					if (!approved || !versionTag || versionTag.commit !== (targets.values().next().value ?? release.sourceSha)) {
						return yield* precondition(`Missing approved version tag ${versionName}`);
					}
				}
				const prefixes = yield* modulePrefixes(execution);
				if (policy.phase === 'aliases') {
					for (const entry of Object.values(execution.configuration.streams)) {
						prefixes.push(entry.release.workflow?.refs?.prefix ?? 'v');
					}
				}
				let plan = execution.refPlan;
				const read = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
				const immutable = requireImmutableReleases({
					gateway,
					repository: execution.repository,
					token: read,
					required: policy.immutable,
				});
				// Old runners created unsigned annotated tags without freezing their bytes.
				// Only a previously confirmed object can prove that such a plan landed.
				const frozen = plan?.changes[0];
				const legacyReplay = !execution.tagMoves && policy.phase === 'version' && !policy.distribution
					&& frozen?.annotated && !frozen.signed && frozen.object === undefined
					&& (frozen.expected === null || frozen.replaces);
				// A legacy alias plan has no frozen version lease. Verify landed aliases only,
				// including on subsequent retries after their dependency has been pinned.
				const aliasReplay = policy.phase === 'aliases' && plan && (!plan.versionTag || publishedRefs(execution));
				if (request._tag === 'ConfirmRefs' || legacyReplay || aliasReplay) {
					if (files.length) return yield* precondition('No distribution files are configured');
					if (
						!plan || execution.tagMoves || plan.repository !== execution.repository
						|| plan.executionId !== id || plan.version !== version || !!policy.distribution !== !!plan.distribution
					) return yield* precondition('Missing matching frozen ref plan');
					const required = yield* planRefs(
						policy,
						version,
						plan.distribution?.commit ?? targets.values().next().value ?? release.sourceSha,
						refs,
						prefixes,
						[],
						(path, sha) => gateway.file(execution.repository, path, sha, read),
					);
					const receipt = request._tag === 'ConfirmRefs' ? request.versionTag : undefined;
					return yield* confirmLanded(execution, plan, required, refs, versionTag, receipt);
				}
				if (plan && policy.phase === 'aliases') {
					// Newer versions can disqualify a pending promotion. Never refresh the stored leases.
					yield* planRefs(
						policy,
						version,
						targets.values().next().value ?? release.sourceSha,
						refs,
						prefixes,
						[],
						(path, sha) => gateway.file(execution.repository, path, sha, read),
					);
				}
				if (!plan || execution.tagMoves) {
					if (execution.tagMoves?.some(tag => !refs.some(ref => ref.name === tag.name && ref.oid === tag.oid))) {
						return yield* precondition('A version tag changed after approval. Review the tags again.');
					}

					if (execution.tagMoves?.length) {
						yield* requireUnpublished(execution, version, `${policy.prefix}${version}`);
					}
					yield* immutable;
					let target = release.sourceSha;
					let distribution: RefPlan['distribution'];
					if (plan?.distribution) {
						distribution = plan.distribution;
						target = distribution.commit;
					} else if (policy.distribution) {
						if (policy.phase !== 'version' || tagForm(policy).signed === false) {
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
						target = targets.values().next().value ?? target;
					}
					const changes = yield* planRefs(
						policy,
						version,
						target,
						refs,
						prefixes,
						execution.tagMoves ?? execution.reclaims ?? [],
						(path, sha) => gateway.file(execution.repository, path, sha, read),
					);
					plan = yield* signing.sign({
						repository: execution.repository,
						executionId: id,
						version,
						changes,
						...(distribution ? { distribution } : {}),
						...(policy.phase === 'aliases' && versionTag ? { versionTag } : {}),
					});
					yield* executions.put({ ...execution, refPlan: plan, tagMoves: undefined });
				}
				if (plan.distribution && policy.distribution) {
					if (execution.refPlan?.distribution) {
						if (!(yield* distributionCommitsMatch(gateway, execution.repository, read, plan.distribution))) {
							return yield* precondition(
								'Distribution commit signatures, trees or parents differ from the frozen plan',
							);
						}
					}
					if (
						files.length !== policy.distribution.files.length
						|| new Set(files.map(file => file.path)).size !== files.length
						|| files.some(file => !policy.distribution?.files.includes(file.path))
					) return yield* precondition('Distribution files differ from the frozen plan');
					for (const file of files) {
						if (
							(yield* readDistributionFile(
								gateway,
								execution.repository,
								file.path,
								plan.distribution.commit,
								file.encoding,
								read,
							)) !== file.after
							|| (yield* readDistributionFile(
								gateway,
								execution.repository,
								file.path,
								release.sourceSha,
								file.encoding,
								read,
							))
								!== file.before
							|| (yield* readDistributionMode(
								gateway,
								execution.repository,
								file.path,
								plan.distribution.commit,
								read,
							))
								!== (file.mode ?? '100644')
						) return yield* precondition('Distribution files differ from the frozen plan');
					}
				}
				if (
					plan.repository !== execution.repository || plan.executionId !== id || plan.version !== version
					|| plan.changes.some(change =>
						change.commit !== (plan.distribution?.commit ?? targets.values().next().value ?? release.sourceSha)
					)
				) return yield* precondition('Ref plan identity mismatch');
				if (
					execution.refPlan && policy.phase === 'version' && !execution.tagMoves
					&& plan.changes.some(change =>
						change.replaces && refs.some(ref => ref.name === change.name && ref.oid === change.expected)
						&& !pending.some(tag => tag.name === change.name)
					)
				) {
					yield* requireUnpublished(execution, version, versionName);
				}
				if (policy.phase === 'aliases' && !plan.versionTag) {
					return yield* precondition('Alias plan lacks the approved version tag');
				}
				// Revalidate mutable settings on retries that still need to write, never on a read-only replay.
				const beforeWrite = execution.refPlan && !execution.tagMoves ? immutable : undefined;
				yield* signing.publish(execution.repositoryId, plan, undefined, beforeWrite);
				if (plan.distribution) {
					const problem = yield* distributionProblem(
						execution,
						plan,
						yield* gateway.tagRefs(execution.repository, execution.repositoryId),
					);
					if (problem) return yield* precondition(problem);
				}
				const primary = plan.changes[0];
				const oid = policy.phase === 'version' && primary
					? yield* plannedTagOid(primary)
					: undefined;
				yield* recordPublished(execution, plan, oid);
				return plan;
			});

			return RefPublication.of({
				moveAliases: Effect.fnUntraced(function*(execution: Execution) {
					const { workflow, version } = execution;
					if (workflow?.refs?.phase !== 'aliases' || !version) return yield* precondition('No aliases to move');
					yield* landRefs(execution, workflow.refs, version, { _tag: 'PlanRefs', files: [] });
				}),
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
				tagged: Effect.fnUntraced(function*(release: Execution) {
					const changes = release.refPlan?.changes ?? [];
					const refs = yield* automation.gateway.tagRefs(release.repository, release.repositoryId);
					return changes.length > 0
						&& changes.every(change => refs.some(ref => ref.name === change.name && ref.commit === change.commit));
				}),
				tagProblem: Effect.fnUntraced(function*(execution: Execution, registries = false) {
					const policy = execution.workflow?.refs;
					const version = safeDecode(semVer, execution.version);
					if (execution.operation !== releaseOperation || !policy || !version.success) return undefined;
					const refs = yield* automation.gateway.tagRefs(execution.repository, execution.repositoryId);
					const conflict = tagConflict(
						policy,
						version.data,
						releaseCommit(execution),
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
				tagsToRestore: Effect.fnUntraced(function*(
					execution: Execution,
					policy: RefPolicy | undefined,
					reason: 'start' | 'retry',
				) {
					const { gateway, store } = automation;
					const version = execution.version;
					const plan = execution.refPlan;
					const tag = plan?.changes[0]?.name;
					if (!version || !plan || !tag || execution.workflow?.refs?.phase !== 'version') return undefined;
					const releases = (yield* executions.all).filter(other =>
						other.stream === execution.stream && other.version === version
					);
					const working = releases.some(other =>
						other.state !== 'succeeded' && !retiredStates.includes(other.state)
						&& !(other.state === 'ready' && !dependenciesReady(other, releases))
					);
					if (working) return undefined;
					const refs = yield* gateway.tagRefs(execution.repository, execution.repositoryId);
					const missing = plan.changes.some(change => !refs.some(ref => ref.name === change.name));
					const signs = policy !== undefined
						&& (tagForm(policy).signed ?? Option.isSome(yield* signers.current));
					const unsigned = signs && !plan.distribution
							&& releases.some(other => retiredStates.includes(other.state))
						? yield* Effect.filter(refs, ref => {
							const change = plan.changes.find(change => !change.signed && change.name === ref.name);
							if (!change || change.commit !== ref.commit) return Effect.succeed(false);
							const confirmed = change === plan.changes[0] ? execution.confirmedTagOid : undefined;
							return Effect.map(plannedTagOid(change, confirmed), oid => oid === ref.oid);
						})
						: [];
					if (!missing && !unsigned.length) return undefined;
					const record = yield* store.repositories.get(execution.repositoryId);
					const stream = record?.configuration?.streams[execution.stream];
					if (!record || !stream) return undefined;
					const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
					const published = yield* readReleaseByTag(gateway, execution.repository, tag, token);
					const unpublished = !(published && !published.draft)
						&& !releases.some(other =>
							other.publications.some(publication =>
								publication.outcome === 'succeeded' && !publication.id.startsWith('refs:')
							)
						)
						&& (yield* registriesUnpublished(
							execution,
							version,
							publishablePackages(record.inventory.packages, stream.packages),
							releases,
						));
					if (!unpublished && !(reason === 'retry' && missing)) return undefined;
					if (!plan.distribution) {
						const parsed = safeDecode(semVer, version);
						const planned = policy && parsed.success
							? versionTags(policy, parsed.data, streamModuleTagPrefixes(record.inventory.packages, stream))
							: undefined;
						const dropped = plan.changes.find(change =>
							planned && !planned.includes(change.name) && !refs.some(ref => ref.name === change.name)
						);
						if (dropped) {
							return yield* precondition(
								`Tag ${dropped.name} is gone and the configuration no longer makes it. Restore its prefix or module in .github/beepboop.json, then retry.`,
							);
						}
						return {
							tagMoves: unpublished ? unsigned : [],
							destinations: [...new Set(releases.flatMap(destinations))],
						};
					}
					const changes = yield* Effect.forEach(plan.changes, change => {
						const ref = refs.find(ref => ref.name === change.name);
						if (!ref) return Effect.succeed({ ...change, expected: null });
						return Effect.map(
							plannedTagOid(change, change === plan.changes[0] ? execution.confirmedTagOid : undefined),
							oid => ref.oid === oid ? { ...change, expected: oid } : change,
						);
					});
					return {
						tagMoves: [],
						destinations: [],
						refPlan: { ...plan, changes, distribution: { ...plan.distribution, landed: true } },
					};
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
					const release: TaggedVersion = { version, commit: releaseCommit(releaseExecution) };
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
