import { Effect, Schema } from 'effect';
import type { DispatchedExecution } from '@/auth/workflow-token.ts';
import { issueWorkflowToken } from '@/auth/workflow-token.ts';
import { routes } from '@/contract/routes.ts';
import { deliverCredentials } from '@/credentials/http/credentials.ts';
import { repositorySnapshot } from '@/discovery/snapshot/repository-snapshot.ts';
import type { Actor } from '@/domain/audit.ts';
import { parseActor, runAttemptActor } from '@/domain/audit.ts';
import { reportableManagerNames } from '@/domain/catalog.ts';
import type { Edit } from '@/domain/inventory.ts';
import { messages } from '@/domain/problems/diagnostics.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict, decodeRequest, forbidden, precondition } from '@/domain/problems/domain-error.ts';
import { logRecovered } from '@/domain/problems/failure-log.ts';
import { outcomes } from '@/domain/publication-outcomes.ts';
import { matchesRef } from '@/domain/ref-pattern.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import type { ReadyRepository } from '@/domain/repository.ts';
import { requireReady } from '@/domain/repository.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { semanticVersionIncrements } from '@/domain/version-request.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';
import { timestamp } from '@/kernel/schema/timestamp.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { createExecution, expectedRunTitle } from '@/release/domain/execution/execution.ts';
import type { Artifact, Execution } from '@/release/domain/execution/types.ts';
import {
	preparedFilesMatchingPlan,
	workflowRunReleaseStartRefusal,
} from '@/release/domain/planning/workflow-run-release-rules.ts';
import { plannedPublicationUrls } from '@/release/domain/publication-urls.ts';
import type { EnrolledContext } from '@/server/handlers/kit.ts';
import { deprecatedField, workflow, workflowToken } from '@/server/handlers/kit.ts';
import { executionViewOf } from '@/server/handlers/release/execution-view.ts';
import { beginRelease, releasePlan } from '@/server/handlers/release/releases.ts';

const reportedOutcomes = [...outcomes, 'rate-limited'] as const;

export function dispatchedExecution(execution: Execution): DispatchedExecution {
	return {
		repositoryId: execution.repositoryId,
		state: execution.state,
		...(execution.runId === undefined ? {} : { runId: execution.runId }),
		...(execution.workflow ? { workflow: { file: execution.workflow.file, ref: execution.workflow.ref } } : {}),
		runTitle: expectedRunTitle(execution),
	};
}
const reportedFields = mutableStruct({
	id: Schema.String.check(Schema.isMinLength(1)),
	manager: Schema.Literals(reportableManagerNames).annotate({ message: 'Invalid publication' }),
	name: Schema.String.check(Schema.isMinLength(1)),
	version: Schema.String.check(Schema.isMinLength(1)),
	required: Schema.optional(Schema.Unknown),
	digest: Schema.optional(Schema.String.check(Schema.isMinLength(1))),
	url: Schema.optional(Schema.String.check(Schema.isMinLength(1))),
	distTag: Schema.optional(Schema.String.check(Schema.isMinLength(1))),
	channel: Schema.optional(Schema.String.check(Schema.isMinLength(1))),
	outcome: Schema.Literals(reportedOutcomes).annotate({ message: 'Invalid publication' }),
	retryAfter: Schema.optional(Schema.Unknown),
});
function publication(raw: unknown): Effect.Effect<Publication, DomainError> {
	return Effect.gen(function*() {
		const { required, outcome, retryAfter, channel, ...reported } = yield* decodeRequest(reportedFields, raw);
		const distTag = reported.distTag ?? channel;
		const common = { ...reported, ...(distTag === undefined ? {} : { distTag }), required: required !== false };
		if (outcome !== 'rate-limited') return { ...common, outcome };
		return {
			...common,
			outcome,
			retryAfter: yield* decodeRequest(
				timestamp,
				retryAfter,
			),
		};
	});
}
const artifact: Schema.Codec<Artifact, unknown> = mutableStruct({
	id: Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThan(0)),
	runId: Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThan(0)),
	name: Schema.String.check(Schema.isMinLength(1)),
	digest: Schema.String.check(Schema.isMinLength(1)),
	expiresAt: Schema.String.check(Schema.isMinLength(1)),
});

function owned(context: EnrolledContext, id: string): Effect.Effect<Execution, DomainError> {
	return Effect.gen(function*() {
		const execution = yield* context.service.coordinators.execution(context.identity.repositoryId, id);
		if (!execution || execution.repositoryId !== context.identity.repositoryId) {
			return yield* forbidden('Execution repository mismatch');
		}
		return execution;
	});
}

function bound(context: EnrolledContext, id: string): Effect.Effect<Execution, DomainError> {
	return Effect.gen(function*() {
		const execution = yield* owned(context, id);
		const { identity } = context;
		if (
			execution.runId !== identity.runId
			|| execution.runAttempt !== identity.runAttempt
			|| execution.workflowSha !== identity.workflowSha
		) {
			return yield* forbidden('Execution run mismatch');
		}
		return execution;
	});
}

function observed(context: EnrolledContext, stream: StreamName, operation: string, version?: string) {
	const { identity, service } = context;
	return Effect.gen(function*() {
		const enrollment = yield* requireReady(context.enrollment);
		const execution = yield* (
			createExecution(enrollment, {
				stream,
				operation,
				trigger: { kind: 'observed', runId: identity.runId },
				sourceSha: identity.sha,
				version,
				observed: true,
			})
		);
		if (execution.operation === releaseOperation) {
			return yield* precondition('The release must be published in Beepboop before registration');
		}
		if (!execution.workflow) return yield* precondition('Execution has no workflow binding');
		if (!matchesRef(execution.workflow.ref, identity.ref)) {
			return yield* precondition('Observed run does not match configured ref');
		}
		if (identity.ref.startsWith('refs/tags/')) execution.refNamespace = 'tags';
		else if (identity.ref.startsWith('refs/heads/')) execution.refNamespace = 'heads';
		yield* service.coordinators.enqueue(identity.repositoryId, execution);
		return execution.id;
	});
}

export const workflowEndpoints = {
	workflowToken: workflowToken(
		routes.workflowToken,
		(input, { env, identity, service }) =>
			(input.identity === undefined
				? Effect.void
				: deprecatedField(routes.workflowToken, 'identity', 'includeBotIdentity')).pipe(
					Effect.andThen(issueWorkflowToken(
						identity,
						{
							permissions: input.permissions,
							purpose: input.purpose,
							includeBotIdentity: input.includeBotIdentity ?? input.identity ?? false,
							executionId: input.executionId,
						},
						env.ownerId,
						service.gateway,
						{
							audit: (actor, action, target) => service.store.audit(parseActor(actor), action, target),
							execution: id =>
								service.coordinators.execution(identity.repositoryId, id).pipe(
									Effect.map(execution => execution && dispatchedExecution(execution)),
								),
						},
					)),
				),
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
			const id = 'executionId' in input
				? input.executionId
				: yield* observed(context, input.stream, input.operation, input.version);
			const execution = yield* owned(context, id);
			if (execution.operation === releaseOperation) yield* context.service.prepareJsr(execution);
			const registered = yield* context.service.coordinators.register(
				context.identity.repositoryId,
				id,
				context.identity,
			);
			const repository = yield* context.service.store.repositories.get(context.identity.repositoryId);
			return {
				...executionViewOf(registered),
				...plannedPublicationUrls(registered),
				configurationWarnings: messages(
					(repository?.diagnostics ?? []).filter(entry => entry.code === 'deprecated-key'),
				),
				plan: registered.preparation?.plan,
				resolvedInputs: registered.resolvedInputs,
				package: registered.package,
				draftRelease: registered.draftRelease,
				upstreamRelease: registered.upstreamRelease,
				force: registered.started?.force === true,
			};
		})),
	workflowRefsPlan: workflow(
		routes.workflowRefsPlan,
		(input, { identity, service }) =>
			service.coordinators.refs(
				identity.repositoryId,
				input.executionId,
				identity,
				false,
				input.files ?? [],
				input.artifact,
			),
	),
	workflowRefsComplete: workflow(
		routes.workflowRefsComplete,
		(input, { identity, service }) =>
			service.coordinators.refs(
				identity.repositoryId,
				input.executionId,
				identity,
				true,
				[],
				undefined,
				input.versionTag,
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
			const execution = yield* bound(context, input.executionId);
			const { gateway, store } = context.service;
			const plan = execution.preparation?._tag === 'Delegated' ? execution.preparation.plan : undefined;
			if (execution.operation !== prepareOperation || !plan) {
				return yield* precondition('Execution has no preparation plan');
			}
			const source = yield* repositorySnapshot(
				gateway,
				execution.repository,
				execution.repositoryId,
				execution.sourceSha,
				plan.edits.map(edit => edit.path),
			);
			const prepared = yield* preparedFilesMatchingPlan(
				plan,
				input.files.map(file => ({ path: file.path, after: file.content })),
				Object.keys(source.files),
			);
			if (!prepared.length) return { unchanged: true };
			const token = yield* gateway.token(execution.repository, execution.repositoryId);
			const edits: Edit[] = [];
			for (const file of prepared) {
				const before = (yield* gateway.file(execution.repository, file.path, execution.sourceSha, token)) ?? '';
				edits.push({ path: file.path, before, after: file.after });
			}
			const result = yield* context.service.coordinators.prepared(
				execution.repositoryId,
				execution.id,
				context.identity,
				edits,
			);
			const audit = store.audit(runAttemptActor(context.identity), 'execution.prepared', result.url)
				.pipe(logRecovered('execution.prepared-audit-failed', { executionId: execution.id }));
			if (context.service.defer) context.service.defer(Effect.runPromiseWith(yield* Effect.context())(audit));
			else yield* audit;
			return result;
		})),
	workflowReport: workflow(routes.workflowReport, (input, context) =>
		Effect.gen(function*() {
			yield* bound(context, input.executionId);
			const publications = yield* Effect.forEach(input.publications ?? [], publication);
			const artifacts = yield* Effect.forEach(input.artifacts ?? [], raw => decodeRequest(artifact, raw));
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
	workflowCredentials: workflow(routes.workflowCredentials, (input, context) =>
		Effect.gen(function*() {
			const execution = yield* bound(context, input.executionId);
			return yield* deliverCredentials(context.service.vault(), {
				allowed: execution.configuration.streams[execution.stream]?.credentials ?? [],
				aliases: input.aliases,
				operation: execution.operation,
				run: context.identity,
			});
		})),
} as const;
