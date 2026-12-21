import { Effect } from 'effect';
import {
	commitVersion,
	enableAutoMerge,
	pullRequest,
	refreshPullRequest,
} from '@/automation/preparation-pull-requests.ts';
import type { AutomationService } from '@/automation/service.ts';
import { addTaggedDispatch, observedRecoveryTarget, supportsTaggedRecovery } from '@/automation/workflow-recovery.ts';
import { routes } from '@/contract/routes.ts';
import { backfillRefusal, backfillRefusalMessage } from '@/domain/configuration/backfill.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { notFound, precondition } from '@/domain/problems/domain-error.ts';
import { requireReady } from '@/domain/repository.ts';
import { compareCommits } from '@/github/commit-resources.ts';
import { readExistingGitRef, readGitRef } from '@/github/git-ref-resources.ts';
import { readExistingReleaseById } from '@/github/release-resources.ts';
import { repositorySchema } from '@/github/resources.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { approvalModeOfPublishRequest } from '@/release/domain/execution/approval-mode.ts';
import {
	createExecution,
	currentWorkflowRedispatchable,
	observedReleaseRecovery,
} from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { backfillSource } from '@/release/domain/execution-facts.ts';
import { admin } from '@/server/handlers/kit.ts';
import { executionViewOf, executionViewsOf } from '@/server/handlers/release/execution-view.ts';

const shortId = re2(/^[0-9a-f]{8,63}$/);

function execution(
	service: AutomationService,
	id: string,
	repositoryId?: number,
): Effect.Effect<Execution, DomainError> {
	return Effect.gen(function*() {
		const matches = shortId.test(id) ? yield* service.store.executionsStarting(id) : [];
		if (matches.length > 1) return yield* precondition(`Several executions start with ${id}; give more of the ID`);
		const known = matches[0]
			?? (repositoryId === undefined && !shortId.test(id) ? yield* service.store.execution(id) : undefined);
		const owner = repositoryId ?? known?.repositoryId;
		const full = known?.id ?? executionIdentifier.make(id);
		const found = owner === undefined
			? undefined
			: yield* service.coordinators.execution(owner, full);
		if (!found) return yield* notFound('execution', 'Unknown execution', id);
		return found;
	});
}

const recoverySetup = Effect.fnUntraced(function*(service: AutomationService, id: string, repositoryId?: number) {
	const found = yield* execution(service, id, repositoryId);
	if (!currentWorkflowRedispatchable(found) || !observedReleaseRecovery(found)) {
		return yield* precondition('There is no failed tag workflow to configure');
	}
	const enrolled = yield* service.store.repositories.get(found.repositoryId);
	if (!enrolled) return yield* precondition('Repository is no longer enrolled');
	const repository = yield* requireReady(enrolled);
	const target = yield* observedRecoveryTarget(service.gateway, found, repository.defaultBranch);
	const ready = supportsTaggedRecovery(target.source);
	const after = ready ? undefined : addTaggedDispatch(target.source);
	if (!ready && after === undefined) {
		return yield* precondition(
			`Add release-aware workflow_dispatch inputs to ${target.path}; this workflow needs a manual edit`,
		);
	}
	return { found, target, ready, after };
});

export const executionEndpoints = {
	executionsList: admin(
		routes.executionsList,
		(input, { service }) =>
			(Object.values(input).some(value => value !== undefined)
				? service.store.filteredExecutions(input)
				: service.store.executions()).pipe(Effect.map(executionViewsOf)),
	),
	executionsGet: admin(
		routes.executionsGet,
		(input, { service }) => execution(service, input.id, input.repositoryId).pipe(Effect.map(executionViewOf)),
	),
	executionsBinaries: admin(
		routes.executionsBinaries,
		(input, { service }) =>
			execution(service, input.id, input.repositoryId).pipe(
				Effect.flatMap(found => service.coordinators.binaryProgress(found.repositoryId, found.id)),
			),
	),
	executionsProgress: admin(
		routes.executionsProgress,
		(input, { service }) =>
			execution(service, input.id, input.repositoryId).pipe(
				Effect.flatMap(found => service.coordinators.executionProgress(found.repositoryId, found.id)),
			),
	),
	executionsApprovalReadiness: admin(
		routes.executionsApprovalReadiness,
		(input, { service }) =>
			execution(service, input.id, input.repositoryId).pipe(
				Effect.flatMap(found => service.coordinators.approvalReadiness(found.repositoryId, found.id)),
			),
	),
	executionsCancel: admin(
		routes.executionsCancel,
		(input, { service, actor }) =>
			execution(service, input.id, input.repositoryId).pipe(
				Effect.flatMap(found =>
					service.coordinators.cancel(found.repositoryId, found.id, { kind: 'admin', subject: actor }, input.scope)
				),
				Effect.map(executionViewOf),
			),
	),
	executionsPublish: admin(
		routes.executionsPublish,
		(input, { service, actor }) =>
			execution(service, input.id, input.repositoryId).pipe(
				Effect.flatMap(found =>
					service.coordinators.approve(
						found.repositoryId,
						found.id,
						input.sourceSha,
						{ kind: 'admin', subject: actor },
						approvalModeOfPublishRequest(input),
					)
				),
				Effect.map(executionViewOf),
			),
	),
	executionsChecks: admin(
		routes.executionsChecks,
		(input, { service, actor }) =>
			execution(service, input.id, input.repositoryId).pipe(
				Effect.flatMap(found => service.coordinators.resolveChecks(found.repositoryId, found.id, input.choice, {
					kind: 'admin',
					subject: actor,
				})),
				Effect.map(executionViewOf),
			),
	),
	executionsBackfill: admin(routes.executionsBackfill, (input, { service, adminActor }) =>
		Effect.gen(function*() {
			const parent = yield* execution(service, input.id, input.repositoryId);
			const release = backfillSource(parent);
			if (!release) return yield* precondition('Backfill requires a release with a published GitHub release');
			const repository = yield* requireReady(yield* service.catalog.refresh(parent.repository, parent.repositoryId));
			const binding = repository.configuration.streams[parent.stream]?.workflows[input.operation];
			const refusal = backfillRefusal(input.operation, binding, repository.defaultBranch);
			if (refusal) return yield* precondition(backfillRefusalMessage(refusal));
			const gateway = service.gateway;
			const token = yield* gateway.token(parent.repository, parent.repositoryId, { contents: 'read' });
			const published = yield* readExistingReleaseById(gateway, parent.repository, release.releaseId, token);
			const ref = yield* readExistingGitRef(gateway, parent.repository, 'tags', release.tag, token);
			const target = yield* gateway.peelTag(parent.repository, ref.object, token);
			if (
				published.draft !== false || published.tag_name !== release.tag
				|| target.type !== 'commit' || target.sha !== release.commit
			) {
				return yield* precondition('Published release no longer matches the recorded tag and commit');
			}
			const backfill = yield* createExecution(repository, {
				stream: parent.stream,
				operation: input.operation,
				trigger: { kind: 'backfill', parentId: parent.id, sourceSha: repository.sha },
				sourceSha: release.commit,
				version: release.version,
				upstreamRelease: release,
			});
			backfill.initiatedBy = adminActor;
			return executionViewOf(yield* service.enqueue(repository, backfill));
		})),
	executionsRecoverySetupPreview: admin(
		routes.executionsRecoverySetupPreview,
		(input, { service }) =>
			Effect.gen(function*() {
				const { target, ready } = yield* recoverySetup(service, input.id, input.repositoryId);
				return { branch: target.branch, file: target.path, head: target.head, ready };
			}),
	),
	executionsRecoverySetupApply: admin(
		routes.executionsRecoverySetupApply,
		(input, { service }) =>
			Effect.gen(function*() {
				const { found, target, after } = yield* recoverySetup(service, input.id, input.repositoryId);
				if (target.head !== input.head || after === undefined) {
					return yield* precondition('The workflow changed. Open the setup again to review the new revision.');
				}
				const gateway = service.gateway;
				const snapshot = {
					repository: { id: found.repositoryId, name: found.repository, defaultBranch: target.branch },
					sha: target.head,
					files: { [target.path]: target.source },
					paths: [target.path],
				};
				const edits = [{ path: target.path, before: target.source, after }];
				const title = 'Enable retry of tagged releases';
				if (input.delivery === 'direct') {
					const result = yield* Effect.result(
						commitVersion(gateway, snapshot, title, edits, undefined, () => Effect.void),
					);
					if (result._tag === 'Success') {
						return { url: result.success.url, delivery: 'direct' as const, autoMerge: false };
					}
					// A rejected branch rule is explicit. An ambiguous write or stale head must not create a second change.
					if (!re2(/GH006|GH013|protected branch|repository rule violations/i).test(result.failure.message)) {
						return yield* result.failure;
					}
				}
				const branch = `beepboop/retry/${found.id.slice(0, 12)}-${target.head.slice(0, 8)}`;
				const body = 'Allow Beepboop to retry the existing release from the default branch. Tag pushes still work. '
					+ 'This change does not start a release or change a tag.';
				const token = yield* gateway.token(found.repository, found.repositoryId, { contents: 'read' });
				const existing = yield* readGitRef(gateway, found.repository, 'heads', branch, token);
				let result: { url: string; head: string };
				if (existing) {
					const head = existing.object.sha;
					const compared = yield* compareCommits(gateway, found.repository, target.head, head, token);
					const bot = yield* gateway.botIdentity;
					if (
						compared.status !== 'ahead' || compared.ahead_by !== 1 || compared.merge_base_commit.sha !== target.head
						|| compared.commits[0]?.sha !== head || compared.commits[0].author?.id !== bot.id
						|| compared.files.length !== 1 || compared.files[0]?.filename !== target.path
						|| (yield* gateway.file(found.repository, target.path, head, token)) !== after
					) {
						return yield* precondition('Recovery branch changed; no pull request was created or updated.');
					}
					result = yield* refreshPullRequest(gateway, snapshot, branch, title, body, head);
				} else result = yield* pullRequest(gateway, { snapshot, branch, title, body, edits });
				const { url } = result;
				const settings = yield* readEndpoint(gateway, repositorySchema, token, 'GET /repos/{owner}/{repo}', {
					...restRepository(found.repository),
				}).pipe(
					Effect.option,
				);
				const repositorySettings = settings._tag === 'Some' ? settings.value : undefined;
				const method = repositorySettings?.allow_squash_merge
					? 'squash'
					: repositorySettings?.allow_merge_commit
					? 'merge'
					: repositorySettings?.allow_rebase_merge
					? 'rebase'
					: undefined;
				const merge = repositorySettings?.allow_auto_merge && method
					? yield* Effect.result(
						enableAutoMerge(gateway, found.repository, found.repositoryId, url, method, 'workflow recovery PR'),
					)
					: undefined;
				return {
					url,
					delivery: 'pull-request' as const,
					autoMerge: merge?._tag === 'Success' && merge.success.state === 'enabled',
				};
			}),
	),
	executionsRecover: admin(
		routes.executionsRecover,
		(input, { service, actor }) =>
			execution(service, input.id, input.repositoryId).pipe(
				Effect.flatMap(found =>
					service.coordinators.recover(found.repositoryId, found.id, input.recovery, {
						kind: 'admin',
						subject: actor,
					}, input.tagSnapshot)
				),
				Effect.map(executionViewOf),
			),
	),
} as const;
