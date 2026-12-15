import { Effect } from 'effect';
import type { AutomationService } from '@/automation/service.ts';
import { isRuntimeGrant } from '@/credentials/grant.ts';
import { beepboopActor } from '@/domain/audit.ts';
import { operationNamed, operations } from '@/domain/configuration/schema.ts';
import type { RuntimeGrant } from '@/domain/credential-grants.ts';
import { registryAliases } from '@/domain/credential-grants.ts';
import { qualifiedRefName } from '@/domain/git-ref-names.ts';
import { matchesPublication, packageId, publishablePackages } from '@/domain/package-identity.ts';
import { matchesRef } from '@/domain/ref-pattern.ts';
import type { ReadyRepository } from '@/domain/repository.ts';
import { streamEntries } from '@/domain/stream-name.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { trustedPublisherRun } from '@/publication/registries/trusted-publisher.ts';

function registry(grant: RuntimeGrant) {
	return grant.bootstrap?.manager
		?? (['npm', 'cargo'] as const).find(manager => registryAliases[manager] === grant.alias);
}

function configured(grant: RuntimeGrant, repository: ReadyRepository) {
	return grant.repository === repository.name && streamEntries(repository.configuration.streams).some(([, stream]) => {
		const binding = operationNamed(operations(stream), grant.operation);
		return stream.credentials.includes(grant.alias) && binding?.file === grant.workflow
			&& qualifiedRefName(binding.ref ?? repository.defaultBranch) === grant.ref;
	});
}

const verifiedGrant = Effect.fnUntraced(function*(
	grant: RuntimeGrant,
	repository: ReadyRepository,
	store: AutomationService['store'],
	request: Fetcher,
) {
	const manager = registry(grant);
	if (!manager || grant.repositoryId !== repository.id || grant.repository !== repository.name) return false;
	let checked = false;
	for (const [stream, configuration] of streamEntries(repository.configuration.streams)) {
		if (grant.bootstrap && stream !== grant.bootstrap.stream) continue;
		const binding = operationNamed(operations(configuration), grant.operation);
		if (
			!binding || binding.file !== grant.workflow
			|| qualifiedRefName(binding.ref ?? repository.defaultBranch) !== grant.ref
		) continue;
		const current = publishablePackages(
			repository.inventory.packages,
			binding.publications ?? configuration.packages ?? [],
		)
			.filter(pkg => pkg.manager === manager);
		const ids = grant.bootstrap?.packages ?? current.map(packageId);
		if (!ids.length) return false;
		// Different packages can ship on different runs. Only consider the newest success for each.
		for (const id of ids) {
			const pkg = current.find(pkg => packageId(pkg) === id);
			if (!pkg) return false;
			const lookup = (runId?: number) =>
				store.filteredExecutions({
					repository: repository.name,
					stream,
					operation: grant.operation,
					states: ['succeeded'],
					limit: 1,
					publication: {
						outcome: 'succeeded',
						ref: grant.ref,
						workflow: grant.workflow,
						manager,
						name: pkg.name,
						...(runId ? { runId } : {}),
					},
				}).pipe(Effect.map(([run]) => {
					if (
						!run || run.repositoryId !== repository.id || run.repository !== repository.name
						|| !run.workflow || !matchesRef(grant.ref, qualifiedRefName(run.workflow.ref))
					) return undefined;
					const publication = run.publications.find(pub =>
						pub.outcome === 'succeeded' && pub.manager === manager && matchesPublication(id, pub)
					);
					return publication ? { publication, runId: run.runId } : undefined;
				}));
			const latest = yield* lookup();
			if (!latest) return false;
			const publisher = yield* trustedPublisherRun(latest.publication, repository.name, grant.workflow, request);
			if (!publisher) return false;
			// A later release may reuse the same version. Attribute it to the registry's original publishing run.
			if (publisher !== latest.runId) {
				const original = yield* lookup(publisher);
				if (!original || original.runId !== publisher || original.publication.version !== latest.publication.version) {
					return false;
				}
				if (original.publication.digest && original.publication.digest !== latest.publication.digest) return false;
			}
			checked = true;
		}
	}
	return checked;
});

const day = 24 * 60 * 60 * 1000;
export const reviewGrants = Effect.fnUntraced(
	function*(automation: AutomationService, repository: ReadyRepository, now: number) {
		const candidates = (yield* automation.grants.list({ repositoryId: repository.id })).filter(isRuntimeGrant)
			.filter(grant => registry(grant) || !configured(grant, repository));
		if (!candidates.length) return;
		const key = `grants:${repository.id}`;
		const previous = yield* automation.schedules.cursor(key);
		if (previous !== undefined && now - previous < day) return;
		for (const grant of candidates) {
			const notice = `grant-review:${grant.id}`;
			if (!grant.bootstrap && (yield* automation.schedules.cursor(notice)) !== undefined) continue;
			const verified = yield* verifiedGrant(grant, repository, automation.store, automation.dependencies.transport);
			if (!verified && (grant.bootstrap || configured(grant, repository))) continue;
			if (grant.bootstrap) {
				yield* automation.vault().revoke(grant.id, beepboopActor);
			} else {
				yield* automation.store.audit(
					beepboopActor,
					'grant.review',
					`${repository.name} ${grant.operation} ${grant.alias} (${grant.id}) — ${
						verified ? 'trusted publishing verified' : 'no matching credential binding in the current configuration'
					}`,
				);
				yield* automation.schedules.start(notice, now);
			}
		}
		if (previous === undefined) yield* automation.schedules.start(key, now);
		else yield* automation.schedules.advance(key, now);
	},
);
