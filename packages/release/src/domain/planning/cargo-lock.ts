import { Predicate } from 'effect';
import { cargoDiscoverer } from '@/discovery/domain/managers/cargo.ts';
import { object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import { cargoMembers } from '@/discovery/domain/managers/workspaces.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';

type VersionChange = { before: string; after: string };
type PackageChange = VersionChange & { manifest: string };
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

function dependencyTables(manifest: Record<string, unknown>, includeWorkspace = true) {
	const workspace = includeWorkspace ? [object(manifest.workspace)] : [];
	return [manifest, ...workspace, ...Object.values(object(manifest.target)).map(object)].flatMap(table =>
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
	const changes = new Map<string, PackageChange>();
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
			const change = { before: old, after: next, manifest: path };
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

const manifestPath = (directory: string) => directory ? `${directory}/Cargo.toml` : 'Cargo.toml';

function localCargoGraph(snapshot: Snapshot, lockfile: string) {
	const reached = new Set<string>();
	const directory = parentDirectory(lockfile);
	const workspaceRoot = manifestPath(directory);
	const shared = object(object(tomlTable(snapshot.files[workspaceRoot])?.workspace).dependencies);
	const files = Object.keys(snapshot.files);
	const prefix = directory ? `${directory}/` : '';
	const members = cargoMembers(
		path => snapshot.files[prefix + path],
		files.filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length)),
	);
	const queue = [
		workspaceRoot,
		...files.filter(path =>
			isManifest(path) && path.startsWith(prefix) && members(parentDirectory(path.slice(prefix.length)))
		),
	];
	let complete = true;
	for (const path of queue) {
		if (reached.has(path)) continue;
		const manifest = tomlTable(snapshot.files[path]);
		if (!manifest || manifest.patch || manifest.replace) {
			complete = false;
			continue;
		}
		reached.add(path);
		const base = parentDirectory(path);
		const explicit = object(manifest.package).workspace;
		const lookup = typeof explicit === 'string' ? walkRelative(base, explicit) : undefined;
		const inheritsHere = lookup
			? !lookup.escaped && lookup.path === directory
			: path === workspaceRoot || (base.startsWith(prefix) && members(base.slice(prefix.length)));
		for (const table of dependencyTables(manifest, false)) {
			for (const [name, value] of Object.entries(table)) {
				const dependency = object(value);
				const inherited = dependency.workspace === true;
				if (inherited && !inheritsHere) {
					complete = false;
					continue;
				}
				const location = inherited ? object(shared[name]).path : dependency.path;
				if (inherited && !Object.hasOwn(shared, name)) complete = false;
				if (typeof location !== 'string') continue;
				const target = walkRelative(inherited ? directory : base, location);
				if (target.escaped || /^(?:[/\\]|[A-Za-z]:)/.test(location)) complete = false;
				else if (!reached.has(manifestPath(target.path))) queue.push(manifestPath(target.path));
			}
		}
	}
	return { reached, complete };
}

export function updateCargoLock(
	source: string,
	changes: ReadonlyMap<string, PackageChange>,
	snapshot: Snapshot,
	lockfile: string,
): string | undefined {
	const lock = tomlTable(source);
	if (!lock || (lock.version !== 3 && lock.version !== 4) || !Array.isArray(lock.package) || lock.patch) {
		return undefined;
	}
	const entries = lock.package.map(object);
	const hasCandidate = entries.some(entry =>
		typeof entry.name === 'string' && entry.source === undefined && changes.has(entry.name)
	);
	if (!hasCandidate) return source;
	const { reached, complete } = localCargoGraph(snapshot, lockfile);
	if (!complete) return undefined;
	const applicable = new Map([...changes].filter(([, change]) => reached.has(change.manifest)));
	const expected = entries.map(entry => {
		const change = typeof entry.name === 'string' && entry.source === undefined
			? applicable.get(entry.name)
			: undefined;
		return change ? { ...entry, version: change.after } : entry;
	});
	const matches = entries.filter(entry =>
		typeof entry.name === 'string' && entry.source === undefined && applicable.has(entry.name)
	);
	if (!matches.length) return source;
	for (const { name, version } of matches) {
		if (typeof name !== 'string' || applicable.get(name)?.before !== version) return undefined;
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
		const change = typeof entry.name === 'string' && entry.source === undefined
			? applicable.get(entry.name)
			: undefined;
		return change
			? block.replace(
				/^(version = ")[^"\r\n]+("[ \t]*\r?)$/m,
				(_, prefix: string, tail: string) => `${prefix}${change.after}${tail}`,
			)
			: block;
	}).join('');
	return structurallyEqual(tomlTable(next), { ...lock, package: expected }) ? next : undefined;
}
