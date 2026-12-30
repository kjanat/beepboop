import { Clock, Context, Effect, Layer } from 'effect';
import { Automation } from '@/automation/service.ts';
import { githubReleaseId, tagRelease } from '@/automation/tag-release.ts';
import type { ManagerName } from '@/domain/catalog.ts';
import { canVerifyPublication } from '@/domain/catalog.ts';
import { selectorKey } from '@/domain/package-identity.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { verifiedPublication } from '@/publication/registries/verification.ts';
import { verifyPublication } from '@/publication/registries/verify.ts';
import {
	endedAt,
	missingOnRegistry,
	publishedAfterFailure,
	recheckable,
	rechecked,
	recheckedPublication,
	recoverable,
	unreported,
	verifiableCancellation,
	withPublications,
} from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { referenceProbe } from '@/release/domain/reference-probe.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

/** Beepboop stops asking the registries after a day. A discovery still finds a package that appears later. */
const longestWait = 86_400_000;

export function unresolved(execution: Execution, now: number): boolean {
	if (execution.state === 'succeeded' && missingOnRegistry(execution).some(recheckable)) {
		return now - endedAt(execution) <= longestWait;
	}
	return (execution.state === 'succeeded' || Boolean(execution.releaseCancelledBy) || recoverable(execution))
		&& execution.publications.some(recheckable);
}

export class PublicationRecheck extends Context.Service<PublicationRecheck, {
	readonly recheck: (execution: Execution) => Effect.Effect<boolean, DomainError>;
	/** Asks the registries. When a successful run reported nothing, a package that is not there yet counts as pending. */
	readonly probe: (
		execution: Execution,
		runSucceeded: boolean,
		tag: string | undefined,
	) => Effect.Effect<Execution, DomainError>;
	readonly packagePublished: (
		manager: ManagerName,
		name: string,
		version: string,
	) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/PublicationRecheck') {
	static readonly layer = Layer.effect(
		PublicationRecheck,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const { gateway } = automation;
			const executions = yield* Executions;
			const verify = (publication: Publication, repository: string, repositoryId: number) =>
				verifyPublication(
					publication,
					automation.dependencies.transport,
					gateway.verification(repository, repositoryId),
				);

			return PublicationRecheck.of({
				recheck: Effect.fnUntraced(function*(execution: Execution) {
					if (unresolved(execution, yield* Clock.currentTimeMillis)) {
						const context = gateway.verification(execution.repository, execution.repositoryId);
						const check = (prior: readonly Publication[]) =>
							Effect.forEach(
								prior,
								publication =>
									recheckable(publication)
										? verifyPublication(publication, automation.dependencies.transport, context).pipe(
											Effect.map(outcome => verifiedPublication(publication, outcome)),
										)
										: Effect.succeed(publication),
								{ concurrency: 'unbounded' },
							);
						const publications = yield* check(execution.publications);
						const awaited = yield* check(execution.awaited ?? []);
						const prior = [...execution.publications, ...execution.awaited ?? []];
						if ([...publications, ...awaited].some(({ outcome }, i) => outcome !== prior[i]?.outcome)) {
							const checked = { ...execution, publications, ...(awaited.length ? { awaited } : {}) };
							if (execution.releaseCancelledBy) {
								// Record evidence without scheduling continuations or waking a stopped Workflow.
								yield* executions.commit([{
									entity: 'execution',
									id: execution.id,
									repositoryId: execution.repositoryId,
									value: { ...checked, updatedAt: yield* Clock.currentTimeMillis },
								}]);
							} else yield* executions.put(publishedAfterFailure(checked) ?? checked);
							return true;
						}
					}
					const published = publishedAfterFailure(execution);
					if (published) {
						yield* executions.put(published);
						return true;
					}
					return false;
				}),
				probe: Effect.fnUntraced(function*(execution: Execution, runSucceeded: boolean, tag: string | undefined) {
					const verified = withPublications(
						execution,
						yield* Effect.forEach(
							execution.publications,
							publication =>
								recheckable(publication) || verifiableCancellation(publication)
									? verify(publication, execution.repository, execution.repositoryId).pipe(
										Effect.map(checked => recheckedPublication(publication, verifiedPublication(publication, checked))),
									)
									: Effect.succeed(publication),
						),
					);
					const reportedNothing = runSucceeded && !verified.publications.length;
					const discovered = yield* Effect.forEach(
						unreported(verified),
						(reference): Effect.Effect<Publication[], DomainError> => {
							if (tag !== undefined && selectorKey(reference) === selectorKey(githubReleaseId(execution.repository))) {
								return gateway.token(execution.repository, execution.repositoryId).pipe(
									Effect.flatMap(token => tagRelease(gateway, execution.repository, tag, token)),
									Effect.map(release => [release]),
								);
							}
							const probe = referenceProbe(reference, verified.version);
							if (!probe || !canVerifyPublication(probe.manager)) return Effect.succeed([]);
							return verify(probe, verified.repository, verified.repositoryId).pipe(
								Effect.map(checked =>
									checked._tag === 'Published' || (reportedNothing && checked._tag === 'Pending')
										? [verifiedPublication(probe, checked)]
										: []
								),
							);
						},
					);
					return withPublications(verified, [...verified.publications, ...discovered.flat()]);
				}),
				packagePublished: Effect.fnUntraced(function*(manager: ManagerName, name: string, version: string) {
					for (const execution of yield* executions.all) {
						const matches = (publication: Publication) =>
							verifiableCancellation(publication) && publication.manager === manager && publication.name === name
							&& publication.version === version;
						if (!recoverable(execution) || !execution.publications.some(matches)) continue;
						const publications = yield* Effect.forEach(
							execution.publications,
							publication =>
								matches(publication)
									? verify(publication, execution.repository, execution.repositoryId).pipe(
										Effect.map(checked => recheckedPublication(publication, verifiedPublication(publication, checked))),
									)
									: Effect.succeed(publication),
						);
						const next = rechecked({ ...execution, publications });
						if (!structurallyEqual(next, execution)) yield* executions.put(next);
					}
				}),
			});
		}),
	);
}
