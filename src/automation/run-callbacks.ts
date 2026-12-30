import { Clock, Context, Effect, Layer } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { GitHubReleases } from '@/automation/github-releases.ts';
import { PreparationWriter } from '@/automation/preparation-writer.ts';
import { Reconciler } from '@/automation/reconciler.ts';
import { RefPublication } from '@/automation/ref-publication.ts';
import { registrationTimeout } from '@/automation/registration.ts';
import {
	canReconcileChangelog,
	changelogRunMatches,
	managedChangelogRelease,
	ReleaseCommits,
} from '@/automation/release-commits.ts';
import { Automation } from '@/automation/service.ts';
import { isLockfile } from '@/domain/catalog.ts';
import { compactEdit, digestText } from '@/domain/compact-edit.ts';
import type { ArtifactUpload } from '@/domain/edit-splice.ts';
import { statesThatCanRegisterAWorkflowRun, stoppedStates } from '@/domain/execution-state-groups.ts';
import type { Edit } from '@/domain/inventory.ts';
import { parseIdentity } from '@/domain/package-identity.ts';
import type { PreparationResult } from '@/domain/preparation-result.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { domainError, precondition } from '@/domain/problems/domain-error.ts';
import { matchesRef, refNamespace, tagRefPrefix } from '@/domain/ref-pattern.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { readDefaultBranch } from '@/github/repositories.ts';
import { classifyRun } from '@/github/run-state.ts';
import { readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { sha256DigestPattern } from '@/kernel/schema/ids.ts';
import { expiresAfter } from '@/kernel/schema/timestamp.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import {
	confirmCapacityRetry,
	dependenciesReady,
	expectedRunTitle,
	inState,
	mergePublications,
	preparationFinished,
	settleRun,
	validatePublicationIdentity,
} from '@/release/domain/execution/execution.ts';
import { mergeArtifacts, resolveInputs } from '@/release/domain/execution/outputs.ts';
import type { Artifact, Execution } from '@/release/domain/execution/types.ts';
import { checkArtifactBudget, freezeEdits } from '@/release/domain/freeze-edits.ts';
import {
	executionId,
	managedReleaseForObservedTag,
	observedTagNeedsRelease,
	releaseEventSource,
	resolveObservedExecution,
} from '@/release/domain/identity-keys.ts';
import { preparationBody } from '@/release/domain/managed.ts';
import { taggedVersion } from '@/release/domain/observation/classify.ts';
import { isSubmissionEdit } from '@/release/domain/planning/workflow-run-release-rules.ts';
import { preparationRequest } from '@/release/domain/preparation-request.ts';
import { releasePublicationCommit } from '@/release/domain/refs.ts';
import { CoordinatorLock } from '@/release/services/coordinator/coordinator-lock.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';
import { RunBinder } from '@/release/services/coordinator/run-binder.ts';

function orderedSubmission(edits: readonly Edit[]) {
	return edits.map(compactEdit).sort((a, b) => a.path.localeCompare(b.path));
}

function outputOid(edit: Edit) {
	return edit.splice?.afterOid ?? digestText(edit.after);
}

function matchSubmission(stored: Edit[], incoming: readonly Edit[], planned: readonly Edit[]): Edit[] | undefined {
	const previous = orderedSubmission(stored);
	if (structurallyEqual(previous, incoming)) return stored;
	const repairs = new Map<string, Edit>();
	// Only regenerated locks can change transport. Both IDs come from the
	// pinned tree and the verified output, independently of the wire format.
	const repaired = stored.map(edit => {
		const retry = incoming.find(file => file.path === edit.path);
		if (!retry) return edit;
		if (
			isLockfile(edit.path) && !planned.some(file => file.path === edit.path) && outputOid(edit) === outputOid(retry)
		) {
			const before = retry.splice?.beforeOid ?? digestText(retry.before);
			if (
				before === (edit.splice?.beforeOid ?? digestText(edit.before))
			) return retry;
			if (!edit.splice && before === digestText(`\uFEFF${edit.before}`)) {
				repairs.set(edit.path, { ...edit, before: `\uFEFF${edit.before}` });
				return retry;
			}
		}
		if (edit.splice) return edit;
		// Older Contents reads stripped a BOM from inline sources.
		const candidate = { ...edit, before: `\uFEFF${edit.before}` };
		if (!structurallyEqual(compactEdit(candidate), retry)) return edit;
		repairs.set(edit.path, candidate);
		return candidate;
	});
	if (!structurallyEqual(orderedSubmission(repaired), incoming)) return undefined;
	return repairs.size ? stored.map(edit => repairs.get(edit.path) ?? edit) : stored;
}

function awaitingParentRun(parent: Execution): boolean {
	return parent.runId !== undefined && (parent.state === 'running' || (parent.state === 'uncertain' && !parent.github));
}

export class RunCallbacks extends Context.Service<RunCallbacks, {
	readonly register: (id: string, identity: RunIdentity, deadline: number) => Effect.Effect<Execution, DomainError>;
	readonly reserveUploads: (
		id: string,
		identity: RunIdentity,
		uploads: ArtifactUpload[],
	) => Effect.Effect<void, DomainError>;
	readonly prepared: (
		id: string,
		identity: RunIdentity,
		edits: Edit[],
	) => Effect.Effect<PreparationResult, DomainError>;
	readonly report: (
		id: string,
		identity: RunIdentity,
		publications: Publication[],
		artifacts: Artifact[],
	) => Effect.Effect<Execution, DomainError>;
}>()('beepboop/automation/RunCallbacks') {
	static readonly layer = Layer.effect(
		RunCallbacks,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const { gateway } = automation;
			const executions = yield* Executions;
			const writer = yield* PreparationWriter;
			const commits = yield* ReleaseCommits;
			const releases = yield* GitHubReleases;
			const refs = yield* RefPublication;
			const { bind: bindRun } = yield* RunBinder;
			const reconciler = yield* Reconciler;
			const lock = yield* CoordinatorLock;
			// Only registrations already queued when a parent check finishes can share it.
			// Each still verifies its own run and reads the current parent from the journal.
			const queued = new Set<Set<string>>();
			const bindTagDependency = Effect.fnUntraced(function*(
				execution: Execution,
				identity: RunIdentity,
				checked: Set<string>,
			) {
				if (execution.trigger.kind !== 'observed') return execution;
				const namespace = refNamespace(identity.ref);
				if (execution.refNamespace !== undefined && namespace !== execution.refNamespace) {
					return yield* precondition('Workflow ref namespace mismatch');
				}
				const bound = { ...execution, refNamespace: namespace };
				if (!observedTagNeedsRelease(bound)) return bound;
				const stream = execution.configuration.streams[execution.stream];
				const workflow = execution.recoveryTag ? stream?.workflows[execution.operation] : execution.workflow;
				if (!stream || !workflow || (!execution.recoveryTag && !identity.ref.startsWith(tagRefPrefix))) {
					return yield* precondition('Expected an observed tag workflow');
				}
				const tag = execution.recoveryTag ?? identity.ref.slice(tagRefPrefix.length);
				const pattern = workflow.ref ?? '';
				const version = taggedVersion(stream, pattern, tag);
				if (
					!matchesRef(pattern, `${tagRefPrefix}${tag}`)
					|| !version || (!execution.recoveryTag && identity.sha !== execution.sourceSha)
					|| execution.version !== undefined && execution.version !== version
				) {
					return yield* precondition('Observed tag does not match the release version and source commit');
				}
				const tagged = { ...bound, version };
				const candidates = (yield* executions.all).filter(parent => managedReleaseForObservedTag(tagged, parent));
				const linked = candidates.filter(parent => execution.dependencies.includes(parent.id));
				const succeeded = candidates.filter(parent => parent.state === 'succeeded');
				const matches = linked.length ? linked : succeeded.length ? succeeded : candidates;
				if (matches.length !== 1 || !matches[0]) {
					return yield* precondition('Expected one matching release execution for the observed tag');
				}
				let parent = matches[0];
				const probe = `${parent.id}:${parent.runId}:${parent.runAttempt}`;
				if (awaitingParentRun(parent) && !checked.has(probe)) {
					yield* reconciler.reconcile(parent.id);
					for (const pending of queued) pending.add(probe);
					parent = yield* executions.get(parent.id);
				}
				if (awaitingParentRun(parent)) {
					return yield* domainError(
						{ code: 'upstream', service: 'github', retryable: true, reason: 'release-workflow-running' },
						'Waiting for the release workflow to finish before registering its tag workflow',
					);
				}
				if (parent.releaseCancelledBy || parent.state !== 'succeeded') {
					return yield* precondition('Execution dependencies have not succeeded');
				}
				const sameRunRelease = yield* executionId(
					execution.repositoryId,
					execution.stream,
					releaseOperation,
					execution.trigger,
				);
				const dependencies = new Set(execution.dependencies);
				dependencies.delete(sameRunRelease);
				for (const need of workflow.needs ?? []) {
					if (need === releaseOperation) dependencies.add(parent.id);
					else {
						const dependency = yield* resolveObservedExecution(
							executions.stored,
							execution.repositoryId,
							execution.stream,
							need,
							execution.trigger,
						);
						dependencies.add(dependency.id);
					}
				}
				const origin = releaseEventSource(parent);
				return {
					...tagged,
					dependencies: [...dependencies],
					releaseEventSourceSha: origin !== parent.sourceSha ? origin : undefined,
				};
			});
			const registerOnce = Effect.fnUntraced(
				function*(id: string, identity: RunIdentity, checked: Set<string>, deadline: number) {
					const checkDeadline = Clock.currentTimeMillis.pipe(
						Effect.filterOrFail(now => now < deadline, registrationTimeout),
						Effect.asVoid,
					);
					yield* checkDeadline;
					const { execution, workflow } = yield* bindRun(id, identity, { _tag: 'NewRun' });
					if (
						execution.attempts === 0
						&& !(execution.trigger.kind === 'observed' && execution.trigger.runId === identity.runId)
					) {
						return yield* precondition('Execution has not been dispatched');
					}
					const safeCorrection = canReconcileChangelog(execution);
					const resumesFailed = execution.state === 'failed' && !execution.cancelledBy && safeCorrection
						&& identity.runAttempt > (execution.runAttempt ?? 1);
					const resumesObserved = execution.trigger.kind === 'observed' && stoppedStates.includes(execution.state)
						&& !execution.cancelledBy && !execution.releaseCancelledBy
						&& identity.runAttempt > (execution.runAttempt ?? 1);
					if (
						execution.repositoryId !== identity.repositoryId
						|| execution.repository !== identity.repository
						|| (!resumesFailed && !resumesObserved && !statesThatCanRegisterAWorkflowRun.includes(execution.state))
					) {
						return yield* precondition('Execution cannot register this run');
					}
					const expected = `${identity.repository}/${workflowPath(workflow.file)}@`;
					if (!identity.workflowRef.startsWith(expected)) return yield* precondition('Workflow binding mismatch');
					if (execution.runId && execution.runId !== identity.runId) {
						return yield* precondition('Execution is already bound to a run');
					}
					if (execution.supersededRuns?.includes(identity.runId)) {
						return yield* precondition('A newer run of this execution replaced this run');
					}
					if (execution.runAttempt && identity.runAttempt < execution.runAttempt) {
						return yield* precondition('Stale run attempt');
					}
					const token = yield* gateway.token(execution.repository, execution.repositoryId);
					const run = yield* readWorkflowRunById(gateway, execution.repository, identity.runId, token);
					if (
						run.repository.id !== execution.repositoryId
						|| run.head_sha !== identity.sha
						|| run.path !== workflowPath(workflow.file)
						|| run.run_attempt !== identity.runAttempt
					) {
						return yield* precondition('Run identity mismatch');
					}
					if (
						execution.recoveryTag && (identity.event !== 'workflow_dispatch'
							|| identity.actorId !== (yield* gateway.botIdentity).id)
					) {
						return yield* precondition('Release recovery requires a Beepboop dispatch');
					}
					const tagProblem = yield* commits.recoveryTagProblem(execution, token);
					if (tagProblem) return yield* precondition(tagProblem);
					if (!matchesRef(workflow.ref, identity.ref)) return yield* precondition('Workflow ref mismatch');
					if (execution.attempts > 0 && !execution.runId && run.display_title !== expectedRunTitle(execution)) {
						return yield* precondition('Dispatch correlation mismatch');
					}
					const managesChangelog = managedChangelogRelease(execution);
					const workflowDispatch = identity.event === 'workflow_dispatch' && refNamespace(identity.ref) === 'heads';
					const botId = managesChangelog && workflowDispatch && changelogRunMatches(execution, run)
						? (yield* gateway.botIdentity).id
						: undefined;
					const correctionRun = botId !== undefined && (identity.actorId === botId
						|| (identity.runAttempt > 1 && identity.actorId === identity.ownerId && run.actor?.id === botId));
					if (resumesFailed && (!correctionRun || (yield* executions.releaseStopped(execution)))) {
						return yield* precondition('Execution cannot register this run');
					}
					const bound = yield* bindTagDependency(execution, identity, checked);
					const dependencies = yield* Effect.forEach(bound.dependencies, id => executions.get(id), {
						concurrency: 'unbounded',
					});
					if (!dependenciesReady(bound, dependencies)) {
						return yield* precondition('Execution dependencies have not succeeded');
					}
					const resolvedInputs = yield* resolveInputs(bound, dependencies);
					const continuedRun = execution.runHeadSha === run.head_sha
						&& execution.changelogCorrection?.head === execution.sourceSha;
					const pendingCorrection = execution.changelogCorrection !== undefined
						&& execution.changelogCorrection.head !== execution.sourceSha;
					const repair = !continuedRun && safeCorrection && correctionRun
						? yield* commits.reconcileChangelog(
							{ ...bound, runId: identity.runId, runAttempt: identity.runAttempt },
							run.head_sha,
							token,
							checkDeadline,
						)
						: undefined;
					if (!repair && !continuedRun && managesChangelog) {
						const changelog = yield* commits.changelogRepair(execution, token);
						if (changelog.reason) return yield* precondition(changelog.reason);
						if (changelog.edits.length) {
							const paths = changelog.edits.map(edit => edit.path).join(', ');
							return yield* precondition(
								`The release changelog at ${execution.sourceSha} still needs correction in ${paths}. This run started at ${run.head_sha}.`,
							);
						}
					}
					if (
						!repair
						&& (pendingCorrection || (!continuedRun && !(yield* commits.contains(execution, run.head_sha, token))))
					) {
						return yield* precondition(
							`The run is at ${run.head_sha.slice(0, 12)} but this execution releases ${
								execution.sourceSha.slice(0, 12)
							}`,
						);
					}
					const source = confirmCapacityRetry(repair ?? bound, identity.runAttempt);
					// The earlier attempt's failures say nothing about this one.
					const publications = resumesObserved
						? source.publications.filter(publication => publication.outcome === 'succeeded')
						: source.publications;
					const draft = repair ? yield* releases.draft(source) : source.draftRelease;
					const checkout = workflow.refs?.distribution ? yield* refs.completedRelease(source) : undefined;
					const next: Execution = inState({
						...settleRun({ ...source, publications, draftRelease: draft }, classifyRun(run)),
						resolvedInputs,
						checkoutSha: checkout && checkout.sourceSha !== source.sourceSha ? checkout.sourceSha : undefined,

						runId: identity.runId,
						runAttempt: identity.runAttempt,
						workflowSha: identity.workflowSha,
						helperShas: [
							...new Set([...(execution.helperShas ?? []), identity.reusableWorkflowSha ?? identity.workflowSha]),
						],
					}, 'running');
					yield* executions.put(next, [], checkDeadline);
					return next;
				},
			);
			return RunCallbacks.of({
				register: (id, identity, deadline) =>
					Effect.acquireUseRelease(
						Effect.sync(() => {
							const checked = new Set<string>();
							queued.add(checked);
							return checked;
						}),
						checked => lock.serialized(registerOnce(id, identity, checked, deadline)),
						checked => Effect.sync(() => queued.delete(checked)),
					),
				// Charge bytes before any R2 write. The coordinator lock makes concurrent
				// reservations atomic. A failed request can retry the same bytes.
				reserveUploads: Effect.fnUntraced(function*(id: string, identity: RunIdentity, uploads: ArtifactUpload[]) {
					const { execution } = yield* bindRun(id, identity, {
						_tag: 'SameRun',
						mismatch: 'Preparation run identity mismatch',
					});
					const preparation = execution.preparation;
					if (
						execution.operation !== prepareOperation || preparation?._tag !== 'Delegated'
						|| execution.state !== 'running' || execution.releaseCancelledBy
					) {
						return yield* precondition('Expected a running delegated preparation');
					}
					// No new writes after acceptance, even when admission races submission.
					if (preparation.edits) {
						return yield* precondition('Submission already accepted; retry to verify the saved output');
					}
					const reserved = new Map(preparation.uploads?.map(upload => [upload.path, upload]));
					const { runId, runAttempt } = identity;
					let changed = false;
					for (const { path, artifact, afterOid } of uploads) {
						const previous = reserved.get(path);
						if (previous?.runId === runId && previous.runAttempt === runAttempt) {
							if (!structurallyEqual(previous.artifact, artifact)) {
								return yield* precondition('Preparation upload changed; retry with the original bytes');
							}
							// A binary retry can fill this exact reservation but cannot change its output identity.
							if (afterOid && previous.afterOid !== afterOid) {
								return yield* precondition(
									previous.afterOid
										? 'Preparation upload changed; retry with the original bytes'
										: `Stored preparation upload for ${path} has no verified output ID. After this run fails, use Retry in the Beepboop dashboard.`,
								);
							}
							continue;
						}
						// A new bound attempt may regenerate different bytes. Keep charging
						// the previous reservation: its R2 write may still be in flight.
						let priorBytes = previous?.priorBytes ?? 0;
						if (previous && !structurallyEqual(previous.artifact, artifact)) priorBytes += previous.artifact.size;
						reserved.set(path, { path, artifact, runId, runAttempt, priorBytes, afterOid });
						changed = true;
					}
					if (!changed) return;
					const next = [...reserved.values()];
					yield* checkArtifactBudget([...preparation.plan.edits, ...next]);
					yield* executions.put({ ...execution, preparation: { ...preparation, uploads: next } });
				}),
				prepared: Effect.fnUntraced(function*(id: string, identity: RunIdentity, edits: Edit[]) {
					const { execution } = yield* bindRun(id, identity, {
						_tag: 'SameRun',
						mismatch: 'Preparation run identity mismatch',
					});
					const preparation = execution.preparation;
					if (execution.operation !== prepareOperation || preparation?._tag !== 'Delegated') {
						return yield* precondition('Preparation run identity mismatch');
					}
					const ordered = orderedSubmission(edits);
					const replay = preparation.edits && matchSubmission(preparation.edits, ordered, preparation.plan.edits);
					if (preparation.edits && !replay) {
						return yield* precondition('Submitted preparation changed; create a new preparation');
					}
					// Recheck reservations inside the same serialized operation that
					// accepts the edits. An inline or splice submission can race a PUT.
					for (const reservation of preparation.uploads ?? []) {
						if (reservation.runId !== identity.runId || reservation.runAttempt !== identity.runAttempt) continue;
						const edit = ordered.find(edit => edit.path === reservation.path);
						if (!edit) return yield* precondition('Missing reserved preparation path');
						const splice = edit.splice;
						if (
							!reservation.afterOid && splice && splice.remove === splice.size
							&& structurallyEqual(splice.artifact, reservation.artifact)
						) continue;
						// JSON staging can reserve just an insert. Binary uploads reserve the complete output.
						const oid = reservation.afterOid
							?? (yield* automation.artifacts(execution.repositoryId, execution.id).inspect(reservation.artifact)).oid;
						if (outputOid(edit) !== oid) {
							return yield* precondition('Submitted lockfile differs from the reserved upload');
						}
					}
					if (preparation.result) return preparation.result;
					// The storage budget applies when first accepting edits. A matching
					// historical submission can still need to reconcile a saved Git head.
					// Journal unchanged locks too. Release start verifies their contents
					// at the selected commit, while only changes go to the Git writer.
					const accepted = replay ?? (yield* freezeEdits(ordered, preparation.plan.largeFiles));
					// Journal verified source repairs before building a checkpoint so every push uses the same edits.
					const edited = accepted === preparation.edits
						? preparation
						: { ...preparation, uploads: replay ? preparation.uploads : undefined, edits: accepted };
					const submitting: Execution = { ...execution, preparation: edited };
					if (edited !== preparation) yield* executions.put(submitting);
					const { repository: name, repositoryId: repoId, sourceSha: sha } = execution;
					const token = yield* gateway.token(name, repoId, { contents: 'read' });
					const defaultBranch = yield* readDefaultBranch(gateway, name, token);
					const source = { repository: { name, id: repoId, defaultBranch }, sha };
					const submitted = yield* writer.submit(preparationRequest(submitting, edited, source, {
						branch: `release/${execution.stream}/${execution.id}`,
						title: `chore(release): prepare ${execution.version ?? 'release set'}`,
						body: `Source: ${execution.sourceSha}\nPreparation execution: ${execution.id}\n\n${
							preparationBody(submitting)
						}`,
						edits: accepted.filter(isSubmissionEdit),
					}));
					yield* executions.put(preparationFinished(submitted.execution, submitted.result));
					return submitted.result;
				}),
				report: Effect.fnUntraced(function*(
					id: string,
					identity: RunIdentity,
					publications: Publication[],
					artifacts: Artifact[],
				) {
					const { execution, workflow } = yield* bindRun(id, identity, {
						_tag: 'SameRun',
						mismatch: 'Report identity mismatch',
					});
					const now = yield* Clock.currentTimeMillis;
					for (const artifact of artifacts) {
						if (artifact.runId !== identity.runId) return yield* precondition('Artifact producer mismatch');
						if (!sha256DigestPattern.test(artifact.digest) || !expiresAfter(artifact.expiresAt, now)) {
							return yield* precondition('Artifact has no usable digest or has expired');
						}
					}
					const accepted: Publication[] = [];
					let release = execution.release;
					for (const reported of publications) {
						const identity = yield* Effect.fromResult(parseIdentity(reported, execution.repository)).pipe(
							Effect.mapError(toDomainError),
						);
						const publication = { ...reported, identity };
						if (publication.id.startsWith('refs:')) {
							return yield* precondition('Ref results are recorded by the server after verification');
						}
						yield* validatePublicationIdentity(execution, publication);
						if (publication.manager === 'github-release' && publication.name !== execution.repository) {
							return yield* precondition('Release repository mismatch');
						}
						if (publication.manager === 'github-release' && publication.outcome === 'succeeded') {
							if (release?.tag && release.tag !== publication.version) {
								return yield* precondition('Release identity changed');
							}
							release = {
								id: `github:${execution.repositoryId}:tag:${publication.version}`,
								repository: { id: execution.repositoryId, name: execution.repository },
								stream: execution.stream,
								commit: release?.commit ?? releasePublicationCommit(execution, yield* refs.completedRelease(execution)),
								version: execution.version ?? publication.version.replace(re2(/^v/), ''),
								artifacts: [],
								publications: [],
								...release,
								tag: publication.version,
							};
						}
						accepted.push(publication);
					}
					const merged = yield* mergeArtifacts(execution.artifacts, artifacts, workflow.outputs);
					const next = {
						...execution,
						release,
						publications: yield* mergePublications(execution.publications, accepted),
						artifacts: merged,
					};
					yield* executions.put(next);
					return next;
				}),
			});
		}),
	);
}
