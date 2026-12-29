import { Effect } from 'effect';
import { splitModulePath } from '@/discovery/domain/managers/go.ts';
import { operations } from '@/domain/configuration/schema.ts';
import type { Inventory, Package } from '@/domain/inventory.ts';
import { matchesPackage, packageId } from '@/domain/package-identity.ts';
import { blocking } from '@/domain/problems/diagnostics.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { compareVersions } from '@/domain/semver.ts';
import type { VersionRequest } from '@/domain/version-request.ts';
import { nextVersion } from '@/domain/version-request.ts';
import { tagPrefix } from '@/domain/version-tags.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { distinct } from '@/kernel/collections/distinct.ts';
import type { Stream } from '@/release/domain/execution/types.ts';

export function releasedVersion(pkg: Package): string | undefined {
	if (pkg.publicationStatus === 'published') return pkg.published;
	if (pkg.publicationStatus === 'missing') return undefined;
	return pkg.version;
}

/** The version a bump starts from. A Go module on a new major path continues from the path before it. */
function bumpBase(pkg: Package): string | undefined {
	return releasedVersion(pkg) ?? (pkg.publicationStatus === 'missing' ? pkg.previousModule?.version : undefined);
}

/** Go refuses a version whose major is not the one in the module path. */
export function fitsModulePath(pkg: Package, version: string): boolean {
	const major = Number(version.split('.')[0]);
	return pkg.manager !== 'go' || splitModulePath(pkg.name)?.majors.includes(major) !== false;
}

function matchingModulePaths(packages: Package[], version: string): Effect.Effect<string, DomainError> {
	const mismatch = packages.find(pkg => !fitsModulePath(pkg, version));
	return mismatch
		? precondition(`${version} does not match the major version in the module path ${mismatch.name}`)
		: Effect.succeed(version);
}

function unique(values: (string | undefined)[]): string[] {
	return distinct(values.flatMap(value => value === undefined ? [] : [value]));
}

/** The one version that every package of a bump continues from. */
function sharedBumpBase(packages: Package[]): Effect.Effect<string, DomainError> {
	const baseless = packages.filter(pkg => bumpBase(pkg) === undefined);
	const unanswered = baseless.filter(pkg => pkg.publicationStatus === 'failed');
	if (unanswered.length) {
		return precondition(
			`The registry did not answer for ${
				unanswered.map(packageId).join(', ')
			}. Try again, or select an explicit version`,
		);
	}
	if (baseless.length) return precondition('Select an explicit version for the first release');
	const [base, ...others] = unique(packages.map(bumpBase));
	return base === undefined || others.length
		? precondition('Select a synchronized version group or supply an explicit version')
		: Effect.succeed(base);
}

/** Resolve the shared release target from publication state, independently of file editing. */
export function resolvePackageVersion(
	packages: Package[],
	request: VersionRequest,
): Effect.Effect<string, DomainError> {
	return Effect.gen(function*() {
		const version = 'version' in request
			? request.version
			: yield* nextVersion(yield* sharedBumpBase(packages), request);
		yield* matchingModulePaths(packages, version);
		const answered = packages.filter(pkg => pkg.publicationStatus !== 'failed');
		const completing = answered.length < packages.length || answered.some(pkg => releasedVersion(pkg) !== version);
		if (packages.every(pkg => pkg.publicationStatus === 'published' && pkg.published === version)) {
			return yield* precondition(`${version} is already released`);
		}
		for (const previous of unique(answered.map(releasedVersion))) {
			if (!completing || previous !== version) yield* nextVersion(previous, { version });
		}
		return version;
	});
}

/** The version a bump gives, or nothing where {@link resolvePackageVersion} refuses the bump. */
export function bumpedVersion(packages: Package[], request: VersionRequest): Effect.Effect<string | undefined> {
	return sharedBumpBase(packages).pipe(
		Effect.flatMap(base => nextVersion(base, request)),
		Effect.flatMap(version => matchingModulePaths(packages, version)),
		Effect.orElseSucceed(() => undefined),
	);
}

/** An explicit version to propose. A package without a release joins the version of the others. */
export function recommendedVersion(packages: Package[]): Effect.Effect<string | undefined> {
	const bumped = bumpedVersion(packages.filter(pkg => bumpBase(pkg) !== undefined), { bump: 'patch' }).pipe(
		Effect.map(version =>
			version !== undefined && packages.every(pkg => fitsModulePath(pkg, version)) ? version : undefined
		),
	);
	const manifests = unique(packages.map(pkg => pkg.version));
	const [manifest] = manifests;
	const released = unique(packages.map(releasedVersion));
	if (
		manifests.length === 1 && manifest !== undefined
		&& released.every(version => compareVersions(manifest, version) > 0)
	) {
		return matchingModulePaths(packages, manifest).pipe(Effect.catch(() => bumped));
	}
	return bumped;
}

export function unreleasedManifestVersion(packages: Package[]): string | undefined {
	// Tags record releases already made; they cannot carry the version being
	// prepared in manifests. In a mixed stream those tags land during the release.
	const manifests = unique(packages.filter(pkg => tagPrefix(pkg.versionSource) === undefined).map(pkg => pkg.version));
	const [manifest] = manifests;
	if (manifests.length !== 1 || manifest === undefined || !packages.length) return undefined;
	if (packages.some(pkg => pkg.publicationStatus !== 'published' && pkg.publicationStatus !== 'missing')) {
		return undefined;
	}
	const released = packages.map(releasedVersion);
	if (released.some(version => version !== undefined && compareVersions(manifest, version) < 0)) return undefined;
	return released.some(version => version === undefined || compareVersions(manifest, version) > 0)
		? manifest
		: undefined;
}

export function releasePaths(packages: Package[], stream: Stream): ReadonlySet<string> {
	return new Set([
		...packages.filter(pkg => !stream.packages || stream.packages.some(reference => matchesPackage(reference, pkg)))
			.flatMap(pkg => [
				pkg.manifest,
				...(pkg.versionSource.kind === 'file' ? [pkg.versionSource.file] : []),
			]),
		...(stream.versionFiles ?? []).map(rule => rule.path),
		...[...operations(stream).values()].map(binding => workflowPath(binding.file)),
	]);
}

export function manifestProblems(inventory: Inventory, packages: Package[]): string[] {
	return blocking(inventory.diagnostics).flatMap(({ subject, message }) =>
		subject?.kind === 'file' && packages.some(pkg => pkg.manifest === subject.path) ? [message] : []
	);
}
