import { Effect } from 'effect';
import { applyVersionFiles } from '@/discovery/domain/editing/version-files.ts';
import { discoveryRegistry } from '@/discovery/domain/managers/builtins.ts';
import type { DiscoveryRegistry } from '@/discovery/domain/managers/registry.ts';
import { isLockfile } from '@/domain/catalog.ts';
import type { Inventory, Package, Snapshot } from '@/domain/inventory.ts';
import { matchesPackage, packageId, publishablePackages } from '@/domain/package-identity.ts';
import { publishable } from '@/domain/package-publication.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { VersionFile } from '@/domain/version-files.ts';
import { parseVersionRequest } from '@/domain/version-request.ts';
import { tagPrefix, versionSourceText } from '@/domain/version-tags.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { ReleasePlan } from '@/release/domain/execution/types.ts';
import { snapshotBudget } from '@/release/domain/freeze-edits.ts';
import { alreadyPrepared, fileEdits } from '@/release/domain/planning/editors.ts';
import { planLocks } from '@/release/domain/planning/lockfiles.ts';
import { resolvePackageVersion } from '@/release/domain/version.ts';

export function selectedReleasePackages(
	inventory: Inventory,
	selected?: string[],
): Effect.Effect<Package[], DomainError> {
	return Effect.gen(function*() {
		const unknown = selected?.find(name =>
			!inventory.packages.some(pkg => publishable(pkg) && matchesPackage(name, pkg))
		);
		if (unknown !== undefined) {
			return yield* precondition(`Unknown publishable package: ${unknown}`);
		}
		const packages = publishablePackages(inventory.packages, selected);
		if (!packages.length) return yield* precondition('No selected publishable packages');
		if (new Set(packages.map(packageId)).size !== packages.length) {
			return yield* precondition('Duplicate selected package identity');
		}
		return packages;
	});
}

/** Packages outside the release whose version is made from a text that the release changes, such as `$(Base)-beta`. */
function alsoChanged(
	registry: DiscoveryRegistry,
	snapshot: Snapshot,
	packages: Package[],
	changed: ReadonlyMap<string, string>,
): string[] {
	const managers = [...new Set(packages.map(pkg => pkg.manager))];
	const chosen = new Set(packages.map(packageId));
	const versions = (files: Snapshot['files']) =>
		new Map(
			publishablePackages(registry.discover({ ...snapshot, files }, managers).packages).map(pkg => [
				packageId(pkg),
				pkg.version,
			]),
		);
	const after = versions({ ...snapshot.files, ...Object.fromEntries(changed) });
	return [...versions(snapshot.files)].flatMap(([id, version]) =>
		!chosen.has(id) && after.has(id) && after.get(id) !== version ? [id] : []
	);
}

/** Plans version-bearing edits without invoking a package manager. */
export function planRelease(
	snapshot: Snapshot,
	inventory: Inventory,
	target: unknown,
	selected?: string[],
	registry: DiscoveryRegistry = discoveryRegistry,
	versionFiles: VersionFile[] = [],
): Effect.Effect<ReleasePlan, DomainError> {
	return Effect.gen(function*() {
		const request = yield* parseVersionRequest(target);
		const packages = yield* selectedReleasePackages(inventory, selected);
		const version = yield* resolvePackageVersion(packages, request);
		return yield* planReleaseFiles(
			snapshot,
			inventory,
			packages,
			version,
			selected !== undefined,
			registry,
			versionFiles,
		);
	});
}

export const planReleaseFiles = Effect.fnUntraced(function*(
	snapshot: Snapshot,
	inventory: Inventory,
	packages: Package[],
	version: string,
	selected: boolean,
	registry: DiscoveryRegistry = discoveryRegistry,
	versionFiles: VersionFile[] = [],
	deferLocks = false,
): Effect.fn.Return<ReleasePlan, DomainError> {
	const diagnostics: string[] = [],
		changed = new Map<string, string>();
	const sources = new Map(packages.map((p) => [versionSourceText(p.versionSource), p.versionSource]));
	if (
		selected
		&& inventory.packages.some(
			(p) =>
				publishable(p)
				&& sources.has(versionSourceText(p.versionSource))
				&& !packages.some((chosen) => chosen.manager === p.manager && chosen.name === p.name),
		)
	) {
		return yield* precondition('Selected packages share a version source with packages outside the selection');
	}
	for (const source of sources.values()) {
		if (source.kind !== 'file') continue;
		const path = source.file;
		if (!path) return yield* precondition('Invalid version source');
		const before = changed.get(path) ?? snapshot.files[path];
		if (before === undefined) return yield* precondition('Missing manifest');
		changed.set(path, yield* registry.editVersion({ source, before, version, packages }));
	}
	const others = selected && changed.size ? alsoChanged(registry, snapshot, packages, changed) : [];
	if (others.length) {
		return yield* precondition(
			`The new version would also change packages outside the selection: ${others.join(', ')}`,
		);
	}
	// Unpublished crates can inherit the same workspace version. Update
	// their consumers without adding those crates to the publication set.
	const inherited = inventory.packages.filter(pkg =>
		pkg.manager === 'cargo' && !publishable(pkg)
		&& pkg.versionSource.kind === 'file' && pkg.versionSource.key === 'workspace.package.version'
		&& sources.has(versionSourceText(pkg.versionSource))
	);
	yield* registry.updateDependencies({ snapshot, packages: [...packages, ...inherited], version, changed });
	const files = { ...snapshot.files, ...Object.fromEntries(changed) };
	const streamed = yield* applyVersionFiles(snapshot, files, versionFiles, { release: version });
	for (const [path, after] of Object.entries(files)) if (after !== snapshot.files[path]) changed.set(path, after);

	const edits = yield* fileEdits(snapshot.files, changed);
	edits.push(...streamed);
	const candidates = Object.keys(snapshot.files).filter(isLockfile);
	const { lockfiles, lockfilePreparation } = deferLocks
		? { lockfiles: [], lockfilePreparation: undefined }
		: yield* planLocks(snapshot, edits, candidates, message => diagnostics.push(message));
	if (lockfilePreparation) {
		diagnostics.push(
			'Preparation workflow must regenerate lockfiles and generated version carriers before the release',
		);
	}
	if (!edits.length) diagnostics.push(alreadyPrepared(version, snapshot.sha));
	return {
		_tag: 'Release',
		lockfiles,
		version,
		...(deferLocks ? {} : yield* snapshotBudget(snapshot.files, edits, snapshot.versionBlobs)),
		sourceSha: snapshot.sha,
		packages,
		edits,
		diagnostics,
		...(lockfilePreparation ? { lockfilePreparation } : {}),
		requiresPreparation: !!lockfilePreparation,
	};
});

export function placeholderVersion(version: string | undefined): boolean {
	return version === '0.0.0';
}
export function observedVersion(pkg: Package, tag: string, release?: string): string | undefined {
	const prefix = tagPrefix(pkg.versionSource);
	if (prefix === undefined) return placeholderVersion(pkg.version) && release !== undefined ? release : pkg.version;
	return tag.startsWith(prefix) ? tag.slice(prefix.length).replace(re2(/^v/), '') : undefined;
}
