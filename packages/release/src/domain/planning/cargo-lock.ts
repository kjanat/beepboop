import { Predicate } from 'effect';
import { cargoDiscoverer } from '@/discovery/domain/managers/cargo.ts';
import { object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';

type VersionChange = { before: string; after: string };
const isManifest = (path: string) => /(?:^|\/)Cargo\.toml$/.test(path);

function withoutVersion(value: unknown): Record<string, unknown> {
	const { version: _, ...rest } = object(value);
	return rest;
}

function withoutVersions(manifest: Record<string, unknown>) {
	const workspace = object(manifest.workspace);
	return {
		...manifest,
		package: withoutVersion(manifest.package),
		workspace: { ...workspace, package: withoutVersion(workspace.package) },
	};
}

function dependencyTables(manifest: Record<string, unknown>) {
	return [manifest, object(manifest.workspace), ...Object.values(object(manifest.target)).map(object)].flatMap(table =>
		['dependencies', 'dev-dependencies', 'build-dependencies'].map(key => object(table[key]))
	);
}

function restoreLocalRequirements(
	manifest: Record<string, unknown>,
	before: Record<string, unknown>,
	path: string,
	byPath: ReadonlyMap<string, VersionChange>,
): boolean {
	const previous = dependencyTables(before);
	return dependencyTables(manifest).every((table, index) =>
		Object.entries(table).every(([name, value]) => {
			if (!Predicate.isObject(value)) return true;
			const next = value;
			if (typeof next.path !== 'string' || !('version' in next)) return true;
			const target = walkRelative(parentDirectory(path), next.path);
			const change = target.escaped ? undefined : byPath.get(target.path);
			if (!change) return true;
			const prior = object(previous[index]?.[name]);
			const prefix = typeof prior.version === 'string' ? prior.version.match(/^[~^=]/)?.[0] ?? '' : '';
			if (prior.version !== prefix + change.before || next.version !== prefix + change.after) return false;
			next.version = prior.version;
			return true;
		})
	);
}

/** Only rewrite version labels in an existing resolution. Never try to resolve new constraints. */
export function cargoVersionChanges(snapshot: Snapshot, edits: readonly Edit[]) {
	const changes = new Map<string, VersionChange>();
	const manifests = edits.filter(edit => isManifest(edit.path));
	if (!manifests.length) return changes;

	function versions(files: Snapshot['files']) {
		const packages = cargoDiscoverer.discover({ ...snapshot, files }).packages;
		const versions = new Map(packages.map(pkg => [pkg.manifest, [pkg.name, pkg.version] as const]));
		for (const [path, source] of Object.entries(files)) {
			if (!isManifest(path)) continue;
			const pkg = object(tomlTable(source)?.package);
			if (typeof pkg.name === 'string' && typeof pkg.version === 'string') {
				versions.set(path, [pkg.name, pkg.version]);
			}
		}
		return versions;
	}
	const before = versions(snapshot.files);
	const after = versions({ ...snapshot.files, ...Object.fromEntries(manifests.map(edit => [edit.path, edit.after])) });
	const counts = new Map<string, number>();
	const byPath = new Map<string, VersionChange>();
	for (const [path, source] of Object.entries(snapshot.files)) {
		if (!isManifest(path)) continue;
		const manifest = tomlTable(source);
		if (!manifest) return undefined;
		const { name } = object(manifest.package);
		if (typeof name === 'string') counts.set(name, (counts.get(name) ?? 0) + 1);
	}
	for (const [path, [name, old]] of before) {
		const next = after.get(path)?.[1];
		if (old === undefined || next === undefined) return undefined;
		if (old !== next) {
			const change = { before: old, after: next };
			changes.set(name, change);
			byPath.set(parentDirectory(path), change);
		}
	}
	if (!changes.size || [...changes.keys()].some(name => counts.get(name) !== 1)) return undefined;
	for (const [path, source] of Object.entries(snapshot.files)) {
		if (!isManifest(path)) continue;
		const manifest = tomlTable(source);
		const next = tomlTable(manifests.find(edit => edit.path === path)?.after ?? source);
		if (
			!manifest || !next || !restoreLocalRequirements(next, manifest, path, byPath)
			|| !structurallyEqual(withoutVersions(manifest), withoutVersions(next))
		) return undefined;
	}
	return changes;
}

export function updateCargoLock(source: string, changes: ReadonlyMap<string, VersionChange>): string | undefined {
	const lock = tomlTable(source);
	if (!lock || (lock.version !== 3 && lock.version !== 4) || !Array.isArray(lock.package) || lock.patch) {
		return undefined;
	}
	const entries = lock.package.map(object);
	const expected = entries.map(entry => {
		const change = typeof entry.name === 'string' && entry.source === undefined ? changes.get(entry.name) : undefined;
		return change ? { ...entry, version: change.after } : entry;
	});
	const matches = entries.filter(entry =>
		typeof entry.name === 'string' && entry.source === undefined && changes.has(entry.name)
	);
	if (!matches.length) return source;
	for (const { name, version } of matches) {
		if (typeof name !== 'string' || changes.get(name)?.before !== version) return undefined;
		// Other versions of the same crate can require rewriting disambiguated dependency references.
		if (entries.filter(entry => entry.name === name).length !== 1) return undefined;
		if (
			entries.some(entry =>
				Array.isArray(entry.dependencies)
				&& entry.dependencies.some(dep => typeof dep === 'string' && dep.startsWith(`${name} `))
			)
		) return undefined;
	}
	const next = source.split(/(?=^\[\[package\]\][ \t]*\r?$)/m).map(block => {
		const pkg = tomlTable(block)?.package;
		const entry = Array.isArray(pkg) ? object(pkg[0]) : {};
		const change = typeof entry.name === 'string' && entry.source === undefined ? changes.get(entry.name) : undefined;
		return change
			? block.replace(
				/^(version = ")[^"\r\n]+("[ \t]*\r?)$/m,
				(_, prefix: string, tail: string) => `${prefix}${change.after}${tail}`,
			)
			: block;
	}).join('');
	return structurallyEqual(tomlTable(next), { ...lock, package: expected }) ? next : undefined;
}
