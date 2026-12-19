import { Effect } from 'effect';
import { requestGrant } from '@/credentials/grant.ts';
import { registryLabel } from '@/domain/catalog.ts';
import { configurationPath } from '@/domain/configuration/path.ts';
import { operations } from '@/domain/configuration/schema.ts';
import { configuredStream } from '@/domain/configuration/stream-lookup.ts';
import type { Grant, GrantSelection, RegistryManager } from '@/domain/credential-grants.ts';
import { qualifiedRefName } from '@/domain/git-ref-names.ts';
import type { Package, RepositoryRecord } from '@/domain/inventory.ts';
import { matchesPackage, packageId } from '@/domain/package-identity.ts';
import { exclusionLabel, publishable } from '@/domain/package-publication.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import type { ReadyRepository } from '@/domain/repository.ts';
import { readiness, requireReady } from '@/domain/repository.ts';

function exclusions(packages: readonly Package[]): string {
	const reasons = packages.flatMap(pkg => {
		const reason = exclusionLabel(pkg.publication);
		return reason ? [`${pkg.name} (${pkg.manifest}, ${reason})`] : [];
	});
	if (!reasons.length) return '';
	const shown = reasons.slice(0, 8);
	if (reasons.length > shown.length) shown.push(`and ${reasons.length - shown.length} more`);
	return `\n${shown.join('\n')}`;
}

export function grantRepository(
	repository: RepositoryRecord,
	manager: RegistryManager | undefined,
): Effect.Effect<ReadyRepository, DomainError> {
	const state = readiness(repository);
	if (state.kind === 'suspended' || state.kind === 'invalid') return requireReady(repository);
	if (state.kind === 'ready' && Object.keys(state.repository.configuration.streams).length) {
		return Effect.succeed(state.repository);
	}
	const source = `${repository.name} on ${repository.defaultBranch} (${repository.sha.slice(0, 12)})`;
	const packages = repository.inventory.packages.filter(pkg => pkg.manager === manager);
	const detail = manager && packages.length && !packages.some(publishable)
		? `\nNo packages are eligible for ${registryLabel(manager)}.${exclusions(packages)}`
		: '';
	return Effect.fail(precondition(
		`No release streams found for ${source}. Beepboop reads ${configurationPath} and release workflows from the default branch. Unmerged changes cannot authorize a grant.${detail}`,
	));
}

/** Resolve permissions against repository configuration, never browser-supplied scope. */
export function configuredGrant(
	repository: ReadyRepository,
	selection: GrantSelection,
	unpublishedIds?: readonly string[],
): Effect.Effect<Grant, DomainError> {
	return Effect.gen(function*() {
		const stream = yield* configuredStream(repository.configuration, selection.stream);
		const workflows = operations(stream);
		const workflow = workflows.get(selection.operation);
		const target = `${repository.name} ${selection.stream}/${selection.operation}`;
		if (!workflow) {
			const choices = [...workflows.keys()].map(name => `--operation ${name}`);
			const hint = choices.length ? ` Try ${choices.join(' or ')}.` : '';
			return yield* precondition(`${target} has no workflow on ${repository.defaultBranch}.${hint}`);
		}
		const manager = selection.bootstrap;
		let packages: string[] = [];
		if (manager) {
			if (selection.delivery !== 'runtime' || selection.operation === prepareOperation) {
				return yield* precondition('Choose a runtime grant for a workflow publishing packages to this registry');
			}
			const references = workflow.publications ?? stream.packages ?? [];
			const selected = repository.inventory.packages.filter(pkg =>
				pkg.manager === manager && references.some(reference => matchesPackage(reference, pkg))
			);
			packages = selected.filter(publishable).map(packageId).filter(id =>
				!unpublishedIds || unpublishedIds.includes(id)
			).sort();
			if (!packages.length) {
				return yield* precondition(
					`${target} has no packages eligible for ${registryLabel(manager)} on ${repository.defaultBranch}.${
						exclusions(selected)
					}`,
				);
			}
		}
		if (!manager && selection.delivery === 'runtime' && !stream.credentials.includes(selection.alias)) {
			return yield* precondition(
				'Add this credential alias to the selected stream’s credentials list in .github/beepboop.json first',
			);
		}
		return yield* requestGrant({
			id: crypto.randomUUID(),
			alias: selection.alias,
			repositoryId: repository.id,
			repository: repository.name,
			operation: selection.operation,
			workflow: workflow.file,
			ref: qualifiedRefName(workflow.ref ?? repository.defaultBranch),
			delivery: selection.delivery,
			...(manager ? { bootstrap: { manager, stream: selection.stream, packages } } : {}),
			...(selection.environment ? { environment: selection.environment } : {}),
			...(selection.delivery !== 'runtime' && selection.secretName ? { secretName: selection.secretName } : {}),
		});
	});
}
