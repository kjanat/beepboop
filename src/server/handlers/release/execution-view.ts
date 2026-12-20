import { destinationsOf } from '@/domain/catalog.ts';
import { versionLandingOfPreparationResult } from '@/domain/preparation-result.ts';
import { githubHref, publicationRegistryHref } from '@/publication/domain/links.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { pendingAutoMerge, releaseTag, requiredPublications } from '@/release/domain/execution-facts.ts';

export function executionViewOf(execution: Execution) {
	const tag = execution.release?.tag
		?? execution.publications.find(publication =>
			publication.manager === 'github-release' && publication.outcome === 'succeeded'
		)?.version ?? (execution.state === 'succeeded' ? execution.draftRelease?.tag : undefined);
	const result = execution.preparation?.result;
	return {
		id: execution.id,
		repositoryId: execution.repositoryId,
		repository: execution.repository,
		stream: execution.stream,
		operation: execution.operation,
		state: execution.state,
		...(execution.stopProgress && { stopProgress: execution.stopProgress }),
		version: execution.version,
		sourceSha: execution.sourceSha,
		updatedAt: execution.updatedAt,
		reason: execution.reason,
		approvalRequest: execution.approvalRequest,
		approvedBy: execution.approvedBy,
		started: execution.started && {
			via: execution.started.via,
			force: execution.started.force,
			preparationId: execution.started.preparationId,
		},
		gateFindings: execution.gateFindings,
		runId: execution.runId,
		runUrl: execution.runId === undefined
			? undefined
			: githubHref(execution.repository, 'actions', 'runs', String(execution.runId)),
		confirmedTag: execution.confirmedTagOid === undefined ? undefined : releaseTag(execution),
		hasBinaryPlan: execution.workflow?.setup?.binaries !== undefined,
		releaseUrl: tag === undefined ? undefined : githubHref(execution.repository, 'releases', 'tag', tag),
		workflowFile: execution.workflow?.file,
		changelogPreparationId: execution.changelogPreparationId,
		preparationResult: result && {
			kind: versionLandingOfPreparationResult[result.kind],
			url: result.url,
			head: result.head,
			autoMerge: result.kind === 'pull-request'
				? result.autoMerge ?? (pendingAutoMerge(execution, result) ? { state: 'pending' as const } : undefined)
				: undefined,
		},
		publications: execution.publications.map(({ id, name, manager, version, outcome }) => ({
			id,
			name,
			manager,
			version,
			outcome,
			url: manager === 'workflow' && execution.runId !== undefined
				? githubHref(execution.repository, 'actions', 'runs', String(execution.runId))
				: destinationsOf(manager).flatMap(destination =>
					publicationRegistryHref(
						destination,
						name,
						outcome === 'succeeded' ? version : undefined,
						execution.repository,
					) ?? []
				)[0],
		})),
		requiredPackageIds: [...requiredPublications(execution)],
		requiredPublications: requiredPublications(execution).length,
	};
}

export function executionViewsOf(executions: readonly Execution[]) {
	return executions.map(executionViewOf);
}
