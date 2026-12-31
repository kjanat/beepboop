import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { Clock, Effect, Result } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { authorizeActionsPublication, issueCrossRepositoryToken, issueWorkflowToken } from '@/auth/workflow-token.ts';
import { beforeRegistrationDeadline, RegistrationTiming } from '@/automation/registration.ts';
import type { AutomationService } from '@/automation/service.ts';
import { routes } from '@/contract/routes.ts';
import { spliceOid } from '@/discovery/domain/editing/text-edits.ts';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import type { Actor, AuditAction } from '@/domain/audit.ts';
import { runAttemptActor } from '@/domain/audit.ts';
import { compactEdit, digestText, expandEdit, maxVersionFileBytes } from '@/domain/compact-edit.ts';
import { configurationPath } from '@/domain/configuration/path.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import type { Edit } from '@/domain/inventory.ts';
import { retryable } from '@/domain/problems/classify.ts';
import { configurationWarningCodes } from '@/domain/problems/diagnostics.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict, forbidden, precondition } from '@/domain/problems/domain-error.ts';
import { logRecovered } from '@/domain/problems/failure-log.ts';
import { matchesRef, refNamespace, tagRefPrefix } from '@/domain/ref-pattern.ts';
import { createsLightweightVersionTags } from '@/domain/ref-policy.ts';
import type { RefPlan } from '@/domain/refs.ts';
import { isLegacyReleaseWorkflow, prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import type { ReadyRepository } from '@/domain/repository.ts';
import { readiness, requireReady } from '@/domain/repository.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { streamEntries } from '@/domain/stream-name.ts';
import { semanticVersionIncrements } from '@/domain/version-request.ts';
import { workflowRef } from '@/domain/workflow-path.ts';
import type { ReportedPublication } from '@/domain/workflow-report.ts';
import type { SnapshotSource } from '@/github/contents.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { declaredManifestTargets } from '@/release/domain/cancellation.ts';
import { dispatchedExecution } from '@/release/domain/execution/dispatched-execution.ts';
import { createExecution } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { checkArtifactBudget, stageEdits } from '@/release/domain/freeze-edits.ts';
import { githubRelease, publishesGithubRelease } from '@/release/domain/github-release.ts';
import { managedReleaseForObservedTag, resolveObservedExecution } from '@/release/domain/identity-keys.ts';
import { taggedVersion } from '@/release/domain/observation/classify.ts';
import {
	isSubmissionEdit,
	preparedFilesMatchingPlan,
	workflowRunReleaseStartRefusal,
} from '@/release/domain/planning/workflow-run-release-rules.ts';
import { plannedPublicationUrls } from '@/release/domain/publication-urls.ts';
import type { EnrolledContext } from '@/server/handlers/kit.ts';
import { deprecatedField, verifiedWorkflow, workflow } from '@/server/handlers/kit.ts';
import { executionViewOf } from '@/server/handlers/release/execution-view.ts';
import { beginRelease, releasePlan } from '@/server/handlers/release/releases.ts';

// Artifact submissions describe the whole regenerated file. On replay
// the journal may instead contain text or only the changed range.
const savedLockfileRef = Effect.fnUntraced(function*(
	saved: Edit,
	source: SnapshotSource,
	artifacts: ReturnType<AutomationService['artifacts']>,
) {
	const splice = saved.splice;
	const hash = createHash('sha256');
	if (!splice) return { size: Buffer.byteLength(saved.after), digest: hash.update(saved.after).digest('hex') };
	if (splice.artifact && splice.size === splice.remove) return splice.artifact;
	const blob = source.versionBlob?.(saved.path);
	if (!blob || blob.oid !== splice.beforeOid || blob.size !== splice.size) {
		return yield* precondition('Cannot verify saved lockfile source');
	}
	const insert = splice.artifact ? yield* artifacts.text(splice.artifact) : splice.insert;
	const oid = yield* spliceOid(blob, { ...splice, insert }, hash);
	if (oid !== splice.afterOid) return yield* precondition('Cannot verify saved lockfile output');
	return { size: splice.size - splice.remove + Buffer.byteLength(insert), digest: hash.digest('hex') };
});

function publication({ required, channel, ...reported }: ReportedPublication): Publication {
	const distTag = reported.distTag ?? channel;
	return { ...reported, ...(distTag === undefined ? {} : { distTag }), required: required !== false };
}

function owned(context: EnrolledContext, id: ExecutionId): Effect.Effect<Execution, DomainError> {
	return Effect.gen(function*() {
		const execution = yield* context.service.coordinators.execution(context.identity.repositoryId, id);
		if (!execution || execution.repositoryId !== context.identity.repositoryId) {
			return yield* forbidden('Execution repository mismatch');
		}
		return execution;
	});
}

export function boundExecution(context: EnrolledContext, id: ExecutionId): Effect.Effect<Execution, DomainError> {
	return Effect.gen(function*() {
		const execution = yield* owned(context, id);
		const { identity } = context;
		if (
			execution.runId !== identity.runId
			|| execution.runAttempt !== identity.runAttempt
			|| execution.workflowSha !== identity.workflowSha
			|| (execution.runHeadSha !== undefined && execution.runHeadSha !== identity.sha)
		) {
			return yield* forbidden('Execution run mismatch');
		}
		return execution;
	});
}

function observed(context: EnrolledContext, stream: StreamName, operation?: string, version?: string) {
	const { identity, service } = context;
	return Effect.gen(function*() {
		const enrollment = yield* requireReady(context.enrollment);
		const configured = enrollment.configuration.streams[stream];
		let registeredOperation: string;
		if (!configured) return yield* precondition('Unknown stream');
		if (operation === undefined || operation === releaseOperation) {
			const [match, ...others] = Object.entries(configured.workflows).filter(([name, binding]) =>
				(operation === undefined || isLegacyReleaseWorkflow(name))
				&& binding.mode === 'observe'
				&& workflowRef(identity.repository, binding.file, identity.ref) === identity.workflowRef
				&& matchesRef(binding.ref ?? enrollment.defaultBranch, identity.ref)
			);
			if (!match) {
				return yield* precondition(
					operation === releaseOperation
						? 'The release must be published in Beepboop before registration'
						: 'No configured workflow matches this file and ref in the selected stream',
				);
			}
			if (others.length) {
				return yield* precondition(
					'Several operations match this workflow file and ref. Set the operation input of actions/begin.',
				);
			}
			registeredOperation = match[0];
		} else registeredOperation = operation;
		const trigger = { kind: 'observed' as const, runId: identity.runId };
		const read = (id: ExecutionId) => service.coordinators.execution(identity.repositoryId, id);
		const { id, existing } = yield* resolveObservedExecution(
			read,
			identity.repositoryId,
			stream,
			registeredOperation,
			trigger,
		);
		const binding = configured.workflows[registeredOperation];
		const tag = identity.ref.startsWith(tagRefPrefix) ? identity.ref.slice(tagRefPrefix.length) : undefined;
		const execution = yield* createExecution(enrollment, {
			stream,
			operation: registeredOperation,
			trigger,
			sourceSha: identity.sha,
			version: binding?.mode === 'observe' && tag !== undefined && (version === undefined || tag === version)
				? taggedVersion(configured, binding.ref ?? enrollment.defaultBranch, tag)
				: version,
			observed: true,
			observedIdentity: { id, read },
		});
		if (!execution.workflow) return yield* precondition('Execution has no workflow binding');
		if (!matchesRef(execution.workflow.ref, identity.ref)) {
			return yield* precondition('Observed run does not match configured ref');
		}
		execution.refNamespace = refNamespace(identity.ref);
		if (
			execution.refNamespace === 'heads'
			&& (identity.event === 'workflow_dispatch' || execution.workflow.publications?.length)
		) {
			// Freeze the same targets as a webhook observation before entering the coordinator lock.
			const frozen = existing?.sourceSha === identity.sha ? existing.manifestTargets : undefined;
			if (frozen) execution.manifestTargets = frozen;
			else {
				const inventory = enrollment.sha === identity.sha
					? enrollment.inventory
					: yield* service.inventoryAt(execution).pipe(Effect.retry({ times: 2, while: retryable }));
				execution.manifestTargets = declaredManifestTargets(execution, inventory.packages);
			}
		}
		yield* service.coordinators.enqueue(
			identity.repositoryId,
			execution,
			operation === undefined || operation === releaseOperation ? identity.ref : undefined,
		);
		return execution.id;
	});
}

const requireTaggedReleaseRun = Effect.fnUntraced(function*(
	service: AutomationService,
	identity: RunIdentity,
	purpose: 'token' | 'promotion',
	id?: ExecutionId,
) {
	const mismatch = 'Tagged release publication requires a registered run for the approved release';
	const enrollment = yield* service.store.repositories.get(identity.repositoryId);
	const ready = enrollment && readiness(enrollment);
	if (ready?.kind !== 'ready') return yield* forbidden(mismatch);
	const read = (executionId: ExecutionId) => service.coordinators.execution(identity.repositoryId, executionId);
	const trigger = { kind: 'observed' as const, runId: identity.runId };
	const matches = yield* Effect.forEach(
		streamEntries(ready.repository.configuration.streams).flatMap(([stream, entry]) =>
			Object.entries(entry.workflows).flatMap(([operation, binding]) =>
				binding.mode === 'observe'
					&& workflowRef(identity.repository, binding.file, identity.ref) === identity.workflowRef
					&& matchesRef(binding.ref ?? ready.repository.defaultBranch, identity.ref)
					? [{ stream, operation }]
					: []
			)
		),
		({ stream, operation }) => resolveObservedExecution(read, identity.repositoryId, stream, operation, trigger),
	);
	const registered = matches.flatMap(candidate => {
		const execution = candidate.existing;
		return execution?.state === 'running'
				&& (id === undefined || execution.id === id)
				&& execution.repository === identity.repository && execution.runId === identity.runId
				&& execution.runAttempt === identity.runAttempt && execution.workflowSha === identity.workflowSha
				&& execution.sourceSha === identity.sha
				&& (purpose === 'token' ? publishesGithubRelease(execution) : execution.workflow?.refs?.promotionJob)
				&& execution.workflow?.mode === 'observe'
				&& workflowRef(identity.repository, execution.workflow.file, identity.ref) === identity.workflowRef
				&& matchesRef(execution.workflow.ref, identity.ref)
			? [execution]
			: [];
	});
	const [execution] = registered;
	if (!execution || registered.length !== 1) return yield* forbidden(mismatch);
	const tag = identity.ref.slice(tagRefPrefix.length);
	const parents = (yield* Effect.forEach(execution.dependencies, read)).filter(parent =>
		parent?.state === 'succeeded' && managedReleaseForObservedTag(execution, parent)
		&& (purpose === 'promotion' || parent.sourceSha === identity.sha)
		&& githubRelease(parent)?.tag === tag
	);
	if (parents.length !== 1) return yield* forbidden(mismatch);
	const { gateway } = service;
	const token = yield* gateway.token(identity.repository, identity.repositoryId, { contents: 'read' });
	const ref = yield* readGitRef(gateway, identity.repository, 'tags', tag, token);
	const policy = parents[0]?.workflow?.refs;
	const lightweight = purpose === 'promotion' && createsLightweightVersionTags(policy);
	if (ref?.object.type !== (lightweight ? 'commit' : 'tag')) {
		return yield* forbidden(
			lightweight ? 'Expected a lightweight release tag' : 'Release tag must exist and be annotated',
		);
	}
	const target = yield* gateway.peelTag(identity.repository, ref.object, token);
	if (target.type !== 'commit' || target.sha !== identity.sha) {
		return yield* forbidden('Release tag points to another commit');
	}
});

export const registerWhileParentRuns = Effect.fnUntraced(
	function*<A>(register: Effect.Effect<A, DomainError>, deadline: number, observeUntil = deadline) {
		const { pollMs, observationMs } = yield* RegistrationTiming;
		const clock = yield* Clock.Clock;
		let result = yield* Effect.result(beforeRegistrationDeadline(register, deadline));
		let probes = 0;
		while (Result.isFailure(result)) {
			const last = result.failure;
			const { problem } = last;
			const remaining = observeUntil - clock.currentTimeMillisUnsafe();
			if (
				problem.code !== 'upstream' || problem.service !== 'github' || problem.reason !== 'release-workflow-running'
				|| remaining <= 0 || probes >= Math.ceil(observationMs / pollMs)
			) return yield* last;
			// A final probe at the end of the observation window still has time to read and bind.
			yield* Effect.sleep(Math.min(pollMs, remaining));
			probes++;
			result = yield* beforeRegistrationDeadline(Effect.result(register), deadline, last);
			// The coordinator can reach the same deadline before the local timer fires.
			if (
				Result.isFailure(result) && result.failure.problem.code === 'upstream'
				&& clock.currentTimeMillisUnsafe() >= deadline
			) return yield* last;
		}
		return result.success;
	},
);

// Pinned Actions interpret the response as pending Git work. Their decoder cannot represent
// an absent branch lease and their verification step requires a public key. After the server
// has verified the frozen plan, report no remaining work in these cases.
function legacyRefResult(plan: RefPlan): RefPlan {
	const { distribution, publicKey, repository, executionId, version } = plan;
	if (
		(distribution && distribution.expected !== distribution.sourceSha)
		|| (!publicKey && (distribution || plan.changes.some(change => change.signed)))
	) return { repository, executionId, version, changes: [] };
	return plan;
}

export const workflowEndpoints = {
	workflowToken: verifiedWorkflow(
		routes.workflowToken,
		(input, { env, identity, service }) =>
			Effect.gen(function*() {
				if (input.identity !== undefined) {
					yield* deprecatedField(routes.workflowToken, 'identity', 'includeBotIdentity');
				}
				const body = {
					permissions: input.permissions,
					purpose: input.purpose,
					includeBotIdentity: input.includeBotIdentity ?? input.identity ?? false,
					executionId: input.executionId,
				};
				const log = {
					audit: (actor: Actor, action: AuditAction, target: string) => service.store.audit(actor, action, target),
					execution: (id: ExecutionId) =>
						service.coordinators.execution(identity.repositoryId, id).pipe(
							Effect.map(execution => execution && dispatchedExecution(execution)),
						),
				};
				const target = input.repository;
				if (target !== undefined && target.toLowerCase() !== identity.repository.toLowerCase()) {
					return yield* issueCrossRepositoryToken(identity, target, body, env.ownerId, service.gateway, log);
				}
				return yield* issueWorkflowToken(
					identity,
					body,
					env.ownerId,
					service.gateway,
					log,
					() => requireTaggedReleaseRun(service, identity, 'token', body.executionId),
				);
			}),
	),
	workflowStart: workflow(routes.workflowStart, (input, context) =>
		Effect.gen(function*() {
			const { identity, service } = context;
			const startRefusal = (candidate: ReadyRepository) =>
				workflowRunReleaseStartRefusal(
					identity,
					candidate.defaultBranch,
					input.stream,
					candidate.configuration.streams[input.stream],
				);
			const enrolled = yield* requireReady(context.enrollment);
			const enrolledRefusal = startRefusal(enrolled);
			if (enrolledRefusal) return yield* forbidden(enrolledRefusal);
			const repository = yield* requireReady(yield* service.catalog.refresh(enrolled.name, enrolled.id));
			if (repository.sha !== identity.sha) {
				return yield* conflict(
					'stale-revision',
					`${repository.defaultBranch} moved after this run started. Run the workflow again.`,
				);
			}
			const refreshedRefusal = startRefusal(repository);
			if (refreshedRefusal) return yield* forbidden(refreshedRefusal);
			const bump = semanticVersionIncrements.find(kind => kind === input.version);
			const planned = yield* releasePlan({
				repositoryId: repository.id,
				stream: input.stream,
				version: bump ? { bump } : input.version,
			}, context);
			const actor: Actor = { kind: 'action-start', repository: identity.repository, runId: identity.runId };
			return executionViewOf(
				yield* beginRelease(service, planned, input.stream, actor, { via: 'action', actor }),
			);
		})),
	workflowBegin: workflow(routes.workflowBegin, (input, context) =>
		Effect.gen(function*() {
			const timing = yield* RegistrationTiming;
			const deadline = context.startedAt + timing.workMs;
			const id = 'executionId' in input
				? input.executionId
				: yield* observed(context, input.stream, input.operation, input.version);
			yield* owned(context, id);
			const repository = yield* context.service.store.repositories.get(context.identity.repositoryId);
			// Wait outside the coordinator lock so the parent can report and finish. Only
			// repeat registration, which revalidates the run and reconciles the dependency.
			const registered = yield* registerWhileParentRuns(
				context.service.coordinators.register(
					context.identity.repositoryId,
					id,
					context.identity,
					deadline,
				),
				deadline,
				context.startedAt + timing.observationMs,
			);
			const plan = registered.preparation?.plan;
			if (registered.operation === releaseOperation) yield* context.service.prepareJsr(registered);
			const warnings = (repository?.diagnostics ?? []).filter(entry => configurationWarningCodes.includes(entry.code));
			const annotations = warnings.map(entry => ({
				file: entry.code === 'deprecated-begin-operation' && entry.subject?.kind === 'file'
					? entry.subject.path
					: configurationPath,
				message: entry.message,
			}));
			return {
				...executionViewOf(registered),
				sourceSha: registered.checkoutSha ?? registered.sourceSha,
				...plannedPublicationUrls(registered),
				configurationWarnings: [...new Set(annotations.map(entry => entry.message))],
				configurationWarningAnnotations: annotations,
				plan: plan && { ...plan, edits: plan.edits.map(compactEdit) },
				resolvedInputs: registered.resolvedInputs,
				package: registered.package,
				draftRelease: registered.draftRelease,
				upstreamRelease: registered.upstreamRelease,
				force: registered.started?.force === true,
			};
		})),
	workflowPromoteRefs: workflow(
		routes.workflowPromoteRefs,
		(input, { identity, service, env }) => Effect.gen(function*() {
			if (input.kind === 'actions') {
				if (identity.repository !== 'kjanat/beepboop' || identity.deploymentEnvironment !== 'tag') {
					return yield* forbidden('Expected the Beepboop Actions publication environment');
				}
				yield* authorizeActionsPublication(identity, env.ownerId, service.gateway);
				return yield* service.coordinators.promote(identity, input.artifact);
			}
			if (
				!identity.ref.startsWith(tagRefPrefix) || identity.reusableWorkflowSha !== null
				|| identity.workflowSha !== identity.sha
			) return yield* forbidden('Promotion requires the release tag workflow');
			if (identity.event === 'push') yield* requireTaggedReleaseRun(service, identity, 'promotion');
			else if (identity.event !== 'workflow_dispatch' || identity.actorId !== env.ownerId) {
				return yield* forbidden('Only the owner can resume promotion');
			}
			return yield* service.coordinators.promote(identity);
		}),
	),
	workflowRefsPlan: workflow(
		routes.workflowRefsPlan,
		(input, { identity, service, request }) =>
			service.coordinators.refs(
				identity.repositoryId,
				input.executionId,
				identity,
				input.files ?? [],
				input.artifact,
			).pipe(
				Effect.map(plan => request.headers.get('Prefer') === 'return=representation' ? plan : legacyRefResult(plan)),
			),
	),
	workflowRefsComplete: workflow(
		routes.workflowRefsComplete,
		(input, { identity, service }) =>
			service.coordinators.confirmRefs(identity.repositoryId, input.executionId, identity, input.versionTag).pipe(
				Effect.map(legacyRefResult),
			),
	),
	workflowPublishRelease: workflow(
		routes.workflowPublishRelease,
		(input, { identity, service }) =>
			service.coordinators.publishRelease(identity.repositoryId, input.executionId, identity).pipe(
				Effect.map(executionViewOf),
			),
	),
	workflowPrepared: workflow(routes.workflowPrepared, (input, context) =>
		Effect.gen(function*() {
			const execution = yield* boundExecution(context, input.executionId);
			const { gateway, store } = context.service;
			const preparation = execution.preparation;
			if (execution.operation !== prepareOperation || preparation?._tag !== 'Delegated') {
				return yield* precondition('Execution has no preparation plan');
			}
			const { plan } = preparation;
			const source = yield* gateway.snapshotSource(execution.repository, execution.repositoryId, execution.sourceSha);
			const paths = source.entries.filter(entry => entry.type === 'blob' && entry.mode !== '120000').map(entry =>
				entry.path
			);
			if (plan.edits.some(edit => !paths.includes(edit.path))) {
				return yield* precondition('Version file missing or not a regular file');
			}
			// Plans predating frozen lockfiles need discovery to determine which lockfiles were in scope.
			const prepared = yield* preparedFilesMatchingPlan(
				plan,
				input.files.map(file => 'content' in file ? { path: file.path, after: file.content } : file),
				plan.lockfiles ? paths : Object.keys((yield* buildSnapshot(source, plan.edits.map(edit => edit.path))).files),
				// Reconstruct the same proven input on initial submit, checkpoint retry and result replay.
				preparation.byteExact
					? undefined
					: new Map(source.entries.map(item => [item.path, item.sha])),
			);
			yield* checkArtifactBudget(prepared);
			const artifacts = context.service.artifacts(execution.repositoryId, execution.id);
			const edits: Edit[] = [];
			for (const proposal of prepared) {
				let file = proposal;
				// If a full upload is already reserved, reuse it for the same
				// output instead of staging a second object for part of its bytes.
				if ('after' in proposal && !('before' in proposal)) {
					const prior = preparation.uploads?.find(u =>
						u.path === proposal.path && !u.afterOid
						&& u.runId === context.identity.runId && u.runAttempt === context.identity.runAttempt
					);
					if (
						prior && prior.artifact.size === Buffer.byteLength(proposal.after)
						&& prior.artifact.digest === createHash('sha256').update(proposal.after).digest('hex')
					) {
						file = { path: proposal.path, artifact: prior.artifact };
					}
				}
				if ('before' in file) {
					edits.push(file);
					continue;
				}
				if ('artifact' in file) {
					// The pinned tree already identifies the entire input to this replacement.
					const entry = source.entries.find(item => item.path === file.path);
					if (
						!entry?.sha || entry.type !== 'blob' || !['100644', '100755'].includes(entry.mode)
						|| entry.size === undefined || entry.size > maxVersionFileBytes
					) {
						return yield* precondition('Missing or unsupported lockfile source');
					}
					if (preparation.edits) {
						const saved = preparation.edits.find(edit => edit.path === file.path);
						if (!saved) return yield* precondition('Missing saved lockfile');
						const expected = yield* savedLockfileRef(saved, source, artifacts);
						if (expected.size !== file.artifact.size || expected.digest !== file.artifact.digest) {
							return yield* precondition('Replay differs from the saved lockfile');
						}
						if (!saved.splice && digestText(saved.before) !== entry.sha) {
							// Recover a BOM stripped by old Contents reads only when the pinned blob proves it.
							const before = `\uFEFF${saved.before}`;
							if (digestText(before) !== entry.sha) {
								return yield* precondition('Cannot verify saved lockfile source');
							}
							edits.push({ ...saved, before });
						} else edits.push(saved);
						continue;
					}
					const { oid } = yield* artifacts.inspect(file.artifact);
					edits.push({
						path: file.path,
						before: '',
						after: '',
						splice: {
							beforeOid: entry.sha,
							afterOid: oid,
							size: entry.size,
							offset: 0,
							remove: entry.size,
							insert: '',
							artifact: file.artifact,
						},
					});
					continue;
				}
				const blob = source.versionBlob?.(file.path);
				if ('splice' in file && blob && (preparation.byteExact || !preparation.edits)) {
					const { splice } = file;
					if (
						splice.artifact || splice.size !== blob.size || splice.beforeOid !== blob.oid
						|| (yield* spliceOid(blob, splice)) !== splice.afterOid
					) {
						return yield* precondition('Prepared lockfile differs from the pinned source or claimed result');
					}
					edits.push({ path: file.path, before: '', after: '', splice });
					continue;
				}
				const before = yield* source.read(file.path);
				if (before === null) return yield* precondition('Planned lockfile is missing from the source revision');
				// Only a lockfile the plan left for the runner can supply its own replacement.
				const after = 'splice' in file
					? yield* Effect.try({
						try: () => expandEdit({ ...file, before: '', after: '' }, before).after,
						catch: error => precondition(String(error)),
					})
					: file.after;
				edits.push(compactEdit({ path: file.path, before, after }));
			}
			// An empty retry must still match a previous submission and return its saved result.
			if (!edits.some(isSubmissionEdit) && !preparation.result && !preparation.edits?.some(isSubmissionEdit)) {
				return { unchanged: true };
			}
			// Historical checkpoints can predate artifact storage and today's limits.
			const staged = preparation.edits ? undefined : yield* stageEdits(edits, plan.largeFiles);
			if (staged?.uploads.length) {
				yield* context.service.coordinators.reserveUploads(
					execution.repositoryId,
					execution.id,
					context.identity,
					staged.uploads,
				);
				yield* staged.persist(artifacts.put);
			}
			const submission = staged?.edits ?? edits;
			const result = yield* context.service.coordinators.prepared(
				execution.repositoryId,
				execution.id,
				context.identity,
				submission,
			);
			const audit = store.audit(runAttemptActor(context.identity), 'execution.prepared', result.url)
				.pipe(logRecovered('execution.prepared-audit-failed', { executionId: execution.id }));
			if (context.service.defer) context.service.defer(Effect.runPromiseWith(yield* Effect.context())(audit));
			else yield* audit;
			return result;
		})),
	workflowReport: workflow(routes.workflowReport, (input, context) =>
		Effect.gen(function*() {
			yield* boundExecution(context, input.executionId);
			const reported = input.publications ?? [];
			if (reported.some(entry => entry.channel !== undefined)) {
				yield* deprecatedField(routes.workflowReport, 'publications[].channel', 'publications[].distTag');
			}
			const publications = reported.map(publication);
			const artifacts = input.artifacts ?? [];
			return executionViewOf(
				yield* context.service.coordinators.report(
					context.identity.repositoryId,
					input.executionId,
					context.identity,
					publications,
					artifacts,
				),
			);
		})),
	workflowPublishNext: workflow(
		routes.workflowPublishNext,
		(input, { identity, service }) =>
			service.coordinators.publishNext(identity.repositoryId, input.executionId, identity),
	),
	workflowPublishClaim: workflow(
		routes.workflowPublishClaim,
		(input, { identity, service }) =>
			service.coordinators.publishClaim(identity.repositoryId, input.executionId, identity, input.purl, input.digest),
	),
	workflowPublishReport: workflow(
		routes.workflowPublishReport,
		(input, { identity, service }) =>
			service.coordinators.publishReport(identity.repositoryId, input.executionId, identity, input),
	),
} as const;
