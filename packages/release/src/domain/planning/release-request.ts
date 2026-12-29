import { Effect, Result } from 'effect';
import { object } from '@/discovery/domain/managers/manifest-editing.ts';
import { taggedCompanions } from '@/domain/companion-modules.ts';
import type { Inventory, Snapshot } from '@/domain/inventory.ts';
import { matchesPackage, publishablePackages } from '@/domain/package-identity.ts';
import { githubActionsYaml } from '@/domain/parsing/yaml.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { RefState } from '@/domain/refs.ts';
import { parseSemVer } from '@/domain/version.ts';
import type { VersionRequest } from '@/domain/version-request.ts';
import { nextVersion } from '@/domain/version-request.ts';
import { latestReleaseTag, tagPrefix, versionsInFiles } from '@/domain/version-tags.ts';
import { operationInput } from '@/domain/workflow-inputs.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import type { Execution, ReleasePlan, ReleaseStarted, Stream } from '@/release/domain/execution/types.ts';
import { planVersionFiles } from '@/release/domain/planning/editors.ts';
import { planRelease, selectedReleasePackages } from '@/release/domain/planning/managers.ts';
import { withModuleMoves } from '@/release/domain/planning/module-moves.ts';
import { releaseCommit } from '@/release/domain/refs.ts';
import { matchingModulePaths, resolvePackageVersion } from '@/release/domain/version.ts';

export function selectedPackagesForReleaseStream(
	stream: Stream,
	inventory: Inventory,
	requestedPackages: string[] | undefined,
): Effect.Effect<string[] | undefined, DomainError> {
	return Effect.gen(function*() {
		if (stream.versionScope === 'per-package' && !stream.packages && requestedPackages === undefined) {
			return yield* precondition('Select packages for an independent release');
		}
		const selected = requestedPackages ?? stream.packages;
		const outsideStream = stream.packages !== undefined
			&& selected?.some(name =>
				!inventory.packages.some(pkg =>
					matchesPackage(name, pkg) && stream.packages?.some(reference => matchesPackage(reference, pkg))
				)
			);
		if (outsideStream) return yield* precondition('Package is outside this release stream');
		return selected;
	});
}

export type TaggedReleaseTarget =
	| { kind: 'restart-tagged-release'; version: string; tag: RefState }
	| { kind: 'release-version'; version: string | undefined };

export function taggedReleaseTarget(
	tags: readonly RefState[],
	prefix: string,
	request: VersionRequest,
	force: boolean,
): Effect.Effect<TaggedReleaseTarget, DomainError> {
	return Effect.gen(function*() {
		const latest = latestReleaseTag(tags.map(tag => tag.name), prefix);
		if (force && 'version' in request && request.version === latest) {
			const tag = tags.find(ref => ref.name === `${prefix}${request.version}`);
			if (tag) return { kind: 'restart-tagged-release', version: request.version, tag };
		}
		if (!latest && !('version' in request)) {
			return yield* precondition('Select an explicit version for the first release');
		}
		const version = latest ? yield* nextVersion(latest, request) : 'version' in request ? request.version : undefined;
		return { kind: 'release-version', version };
	});
}

export function restartIncludesWholeReleaseStream(
	stream: Stream,
	inventory: Inventory,
	selected: string[] | undefined,
): boolean {
	return publishablePackages(inventory.packages, selected).length
		=== publishablePackages(inventory.packages, stream.packages).length;
}

export function stoppedReleaseOwningTag(
	releaseExecutions: readonly Execution[],
	version: string,
	tag: RefState,
): Execution | undefined {
	const stopped = releaseExecutions.filter(execution =>
		(execution.state === 'failed' || execution.state === 'cancelled')
		&& execution.trigger.kind === 'release' && execution.trigger.version === version
		&& (execution.trigger.sourceSha === execution.sourceSha
			|| execution.changelogCorrection?.head === execution.sourceSha)
		&& releaseCommit(execution) === tag.commit
	);
	return stopped.length === 1 ? stopped[0] : undefined;
}

export function taggedRestartPlan(
	restart: Execution,
	version: string,
	inventory: Inventory,
	selected: string[] | undefined,
): ReleasePlan {
	return {
		_tag: 'Release',
		version,
		sourceSha: restart.sourceSha,
		edits: [],
		packages: publishablePackages(inventory.packages, selected),
		requiresPreparation: false,
		diagnostics: [`Restart stopped release ${restart.id} on its original commit`],
	};
}

function onlyGeneratedPreparation(snapshot: Snapshot, workflow: NonNullable<Stream['prepare']['workflow']>): boolean {
	const name = workflow.setup?.job;
	const source = snapshot.files[workflowPath(workflow.file)];
	if (!name || !source || (workflow.ref && workflow.ref !== snapshot.repository.defaultBranch)) return false;
	const document = githubActionsYaml(source);
	if (Result.isFailure(document)) return false;
	const jobs = object(document.success.jobs);
	const releaseOnly = `\${{ inputs.${operationInput} == 'release' }}`;
	if (Object.entries(jobs).some(([id, other]) => id !== name && object(other).if !== releaseOnly)) return false;
	const job = object(jobs[name]);
	if (job.needs || job.environment || job.strategy || job.uses || !Array.isArray(job.steps)) return false;
	const steps = job.steps.map(object);
	const combined = object(steps[3]?.with).mode === 'combined';
	const actions = [
		'actions/checkout',
		'kjanat/beepboop/actions/begin',
		'actions/checkout',
		'kjanat/beepboop/actions/prepare',
	];
	if (!combined) actions.push('kjanat/beepboop/actions/prepare');
	return steps.length === actions.length
		&& steps.every((step, index) =>
			!step.run && typeof step.uses === 'string' && step.uses.startsWith(`${actions[index]}@`)
		)
		&& (combined || object(steps[3]?.with).mode === 'apply' && object(steps[4]?.with).mode === 'submit');
}

export function delegatedPlan(
	snapshot: Snapshot,
	inventory: Inventory,
	stream: Stream,
	target: unknown,
	selected: string[] | undefined,
): Effect.Effect<ReleasePlan, DomainError> {
	return Effect.gen(function*() {
		const version = yield* Effect.fromResult(parseSemVer(target));
		const packages = publishablePackages(inventory.packages, selected);
		const carried = packages.length > 0
			&& packages.every(pkg => tagPrefix(pkg.versionSource) === undefined && pkg.version === version);
		if (carried) {
			yield* resolvePackageVersion(yield* selectedReleasePackages(inventory, selected), { version });
			const prepared = yield* planRelease(snapshot, inventory, version, selected, undefined, stream.versionFiles).pipe(
				Effect.orElseSucceed(() => undefined),
			);
			if (prepared && !prepared.edits.length && !prepared.requiresPreparation) return prepared;
		}
		const preparation = stream.prepare.workflow;
		// A managed tag-only release has no files for apply/submit to change.
		const tagsOnly = stream.prepare.strategy === 'managed' && preparation?.setup?.commands === ''
			&& stream.versionSource?.kind === 'tags' && !stream.versionFiles?.length
			&& packages.length > 0 && packages.every(pkg => pkg.manager === 'go')
			&& onlyGeneratedPreparation(snapshot, preparation);
		const requiresPreparation = preparation !== undefined && !tagsOnly;
		return {
			_tag: 'Release',
			version,
			sourceSha: snapshot.sha,
			packages,
			edits: [],
			diagnostics: requiresPreparation ? ['Preparation is delegated to the configured repository workflow'] : [],
			requiresPreparation,
		};
	});
}

export function releasePlannerAtRevision(
	stream: Stream,
	inventory: Inventory,
	target: unknown,
	selected: string[] | undefined,
	releaseTagPrefix: string | undefined,
): (revision: Snapshot) => Effect.Effect<ReleasePlan, DomainError> {
	const delegated = stream.prepare.strategy === 'workflow';
	const manifests = versionsInFiles(inventory) && (releaseTagPrefix === undefined || stream.packages?.length !== 0);
	const packages = publishablePackages(inventory.packages, selected);
	if (delegated) {
		return revision =>
			delegatedPlan(revision, inventory, stream, target, selected).pipe(
				Effect.tap(({ version }) => matchingModulePaths(packages, version)),
			);
	}
	return revision =>
		(manifests
			? planRelease(revision, inventory, target, selected, undefined, stream.versionFiles)
			: stream.versionFiles?.length
			? planVersionFiles(revision, target, stream.versionFiles)
			: delegatedPlan(revision, inventory, stream, target, selected)).pipe(
				Effect.flatMap(plan =>
					withModuleMoves(revision, [{
						packages: [...packages, ...taggedCompanions(inventory.packages, stream)],
						version: plan.version,
					}], plan)
				),
			);
}

export function releasePlanNeedsEdits(plan: ReleasePlan): boolean {
	return plan.edits.length > 0 || plan.requiresPreparation;
}

export function mayCarryReleaseFromEarlierRevision(stream: Stream, head: ReleasePlan): boolean {
	return stream.versionSource?.kind !== 'tags' && !releasePlanNeedsEdits(head);
}

export function carriedReleasePlan(head: ReleasePlan, earlier: ReleasePlan): ReleasePlan {
	return releasePlanNeedsEdits(earlier) ? head : earlier;
}

export function releaseOpensVersionPullRequest(stream: Stream, plan: ReleasePlan): boolean {
	return releasePlanNeedsEdits(plan)
		&& stream.prepare.versionLands !== 'via-direct-commit'
		&& !(stream.prepare.workflow && stream.prepare.strategy === 'workflow');
}

export type ReleaseBeginning =
	| { kind: 'restart-stopped-release'; restart: Execution; started: ReleaseStarted }
	| { kind: 'release-without-preparation' }
	| { kind: 'delegated-preparation' }
	| { kind: 'managed-preparation' };

export function releaseBeginning(
	stream: Stream,
	plan: ReleasePlan,
	restart: Execution | undefined,
	started: ReleaseStarted | undefined,
): ReleaseBeginning {
	if (restart && started?.force) return { kind: 'restart-stopped-release', restart, started };
	if (!releasePlanNeedsEdits(plan)) return { kind: 'release-without-preparation' };
	return stream.prepare.workflow && stream.prepare.strategy === 'workflow'
		? { kind: 'delegated-preparation' }
		: { kind: 'managed-preparation' };
}
