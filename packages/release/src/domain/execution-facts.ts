import { Result } from 'effect';
import { canVerifyPublication } from '@/domain/catalog.ts';
import { retiredStates, settledStates } from '@/domain/execution-state-groups.ts';
import { matchesPublication, parseIdentityUpgradingLegacyTypes, selectorKey } from '@/domain/package-identity.ts';
import type { PreparationResult } from '@/domain/preparation-result.ts';
import { purl } from '@/domain/purl/index.ts';
import { rerunnable, stoppedByGates } from '@/domain/release-gates.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { defaultTagPolicy, semVer, tagFor } from '@/domain/version.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import {
	currentWorkflowRedispatchable,
	requiredExecutionPublicationIds,
} from '@/release/domain/execution/execution.ts';
import type { Execution, ReleaseReference } from '@/release/domain/execution/types.ts';
import { referenceProbe } from '@/release/domain/reference-probe.ts';
import { tagOfRun } from '@/release/domain/release-ref.ts';

type TaggedExecution = Pick<
	Execution,
	'release' | 'publications' | 'version' | 'workflow' | 'operation' | 'recoveryTag'
>;

export function releaseTag(execution: TaggedExecution): string | undefined {
	const parsed = safeDecode(semVer, execution.version);
	return execution.release?.tag
		?? execution.publications.find(publication =>
			publication.manager === 'github-release' && publication.outcome === 'succeeded'
		)?.version
		?? tagOfRun(execution)
		?? (parsed.success && (execution.workflow?.refs || execution.operation === releaseOperation)
			? tagFor(execution.workflow?.refs ?? defaultTagPolicy, parsed.data)
			: undefined);
}

export function requiredPublications(
	execution: Pick<Execution, 'releaseSet' | 'configuration' | 'stream'>,
): readonly string[] {
	return execution.releaseSet?.mustPublish ?? execution.configuration.streams[execution.stream]?.mustPublish ?? [];
}

/** The packages of a finished release that no workflow started by Beepboop reports. It asks their registries instead. */
export function awaitedPublications(release: Execution): Publication[] {
	const stream = release.configuration.streams[release.stream];
	if (!stream || release.operation !== releaseOperation || release.state !== 'succeeded') return [];
	const dispatched = Object.values(stream.workflows).flatMap(binding =>
		binding.backfill ? [] : binding.publications ?? []
	).map(reference => selectorKey(reference));
	const ownPackage = stream.versionScope === 'per-package' && !release.releaseSet;
	return requiredPublications(release).flatMap(reference => {
		const key = selectorKey(reference);
		if (dispatched.includes(key) || (ownPackage && (!release.package || selectorKey(release.package.id) !== key))) {
			return [];
		}
		if (release.publications.some(publication => matchesPublication(reference, publication))) return [];
		const probe = referenceProbe(reference, release.version);
		return probe && canVerifyPublication(probe.manager) ? [probe] : [];
	});
}

function publicationReferenceKey(reference: string): string {
	return reference.startsWith('pkg:')
		? Result.match(parseIdentityUpgradingLegacyTypes(reference), {
			onSuccess: identity => purl(identity),
			onFailure: () => reference,
		})
		: Result.getOrElse(Result.try(() => selectorKey(reference)), () => reference);
}

export function missingPublications(execution: Execution): readonly string[] {
	if (
		execution.state === 'awaiting-approval' || execution.state === 'verifying' || execution.state === 'cancelled'
		|| execution.operation === prepareOperation
	) return [];
	const expected = requiredExecutionPublicationIds(execution);
	const unlisted = execution.publications
		.filter(publication => publication.required && !expected.some(id => matchesPublication(id, publication)))
		.map(publication => publication.id);
	const required = new Map<string, string>();
	const published = new Set<string>();
	for (const id of [...expected, ...unlisted]) {
		const key = publicationReferenceKey(id);
		if (!required.has(key)) required.set(key, id);
		if (
			execution.publications.some(publication =>
				matchesPublication(id, publication) && publication.outcome === 'succeeded'
			)
		) published.add(key);
	}
	for (const key of published) required.delete(key);
	return [...required.values()];
}

export interface ExecutionActions {
	readonly retryable: boolean;
	readonly checksStop: boolean;
	readonly rerunnable: boolean;
	readonly redispatchable: boolean;
	readonly reconcilable: boolean;
	readonly cancellable: boolean;
}

export function pendingAutoMerge(
	execution: Execution,
	result: PreparationResult | undefined = execution.preparation?.result,
) {
	if (result?.kind !== 'pull-request' || result.autoMerge) return undefined;
	const method = execution.versionPrMerge ?? execution.configuration.streams[execution.stream]?.prepare.versionPrMerge;
	return method && method !== 'manual' ? { method, result } : undefined;
}

export function canResumeSuccessfulExecution(execution: Execution): boolean {
	return execution.state === 'succeeded' && Boolean(execution.releaseCancelledBy || pendingAutoMerge(execution));
}

export function executionActions(execution: Execution): ExecutionActions {
	return {
		retryable: execution.stopProgress?.phase !== 'unconfirmed' && (canResumeSuccessfulExecution(execution)
			|| (execution.preparation?._tag === 'Managed' && Boolean(execution.cancelledBy))
			|| (Boolean(execution.workflow) && retiredStates.includes(execution.state)
				&& !(execution.operation === prepareOperation && !execution.preparation))),
		checksStop: execution.operation === releaseOperation && stoppedByGates(execution)
			&& (execution.state === 'awaiting-approval'
				|| (execution.state === 'failed' && execution.attempts === 0 && execution.approvedAt === undefined)),
		rerunnable: rerunnable(execution),
		redispatchable: execution.stopProgress?.phase !== 'unconfirmed' && currentWorkflowRedispatchable(execution),
		reconcilable: execution.state === 'uncertain',
		cancellable: !settledStates.includes(execution.state),
	};
}

export type PublishedRelease = ReleaseReference & { readonly tag: string; readonly releaseId: number };

export function backfillSource(execution: Pick<Execution, 'operation' | 'release'>): PublishedRelease | undefined {
	const { release } = execution;
	if (execution.operation !== releaseOperation || !release?.tag || release.releaseId === undefined) return undefined;
	return { ...release, tag: release.tag, releaseId: release.releaseId };
}
