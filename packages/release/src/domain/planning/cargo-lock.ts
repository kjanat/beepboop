import { Predicate } from 'effect';
import { cargoDiscoverer, cargoRequirementAllows } from '@/discovery/domain/managers/cargo.ts';
import { object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import { cargoMembers } from '@/discovery/domain/managers/workspaces.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';

type VersionChange = { before: string; after: string };
type PackageChange = VersionChange & { name: string };
const isManifest = (path: string) => re2(/(?:^|\/)Cargo\.toml$/).test(path);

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

function dependencyTables(manifest: Record<string, unknown>, includeWorkspace = true, includeDev = true) {
	const sections = ['dependencies', 'build-dependencies'];
	if (includeDev) sections.push('dev-dependencies');
	const workspace = includeWorkspace ? [object(manifest.workspace)] : [];
	return [manifest, ...workspace, ...Object.values(object(manifest.target)).map(object)].flatMap(table =>
		sections.map(key => object(table[key]))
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
			const prefix = typeof prior.version === 'string' ? re2(/^[~^=]/).exec(prior.version)?.[0] ?? '' : '';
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
		// Treat every edited Cargo manifest as a potential workspace root. Discovery
		// resolves inherited versions and implicit members relative to that root.
		const versions = new Map<string, readonly [string, string | undefined]>();
		const cargoFiles = Object.entries(files).filter(([path]) => isManifest(path));
		for (const { path } of manifests) {
			const prefix = path.slice(0, -'Cargo.toml'.length);
			const relative = Object.fromEntries(
				cargoFiles
					.filter(([file]) => file.startsWith(prefix))
					.map(([file, source]) => [file.slice(prefix.length), source]),
			);
			const packages =
				cargoDiscoverer.discover({ ...snapshot, files: relative, paths: Object.keys(relative) }).packages;
			for (const pkg of packages) versions.set(prefix + pkg.manifest, [pkg.name, pkg.version]);
		}
		return versions;
	}
	const before = versions(snapshot.files);
	const after = versions({ ...snapshot.files, ...Object.fromEntries(manifests.map(edit => [edit.path, edit.after])) });
	const byPath = new Map<string, VersionChange>();
	for (const [path, [name, old]] of before) {
		const next = after.get(path)?.[1];
		if (old === undefined || next === undefined) return undefined;
		if (old !== next) {
			const change = { before: old, after: next, name };
			changes.set(path, change);
			byPath.set(parentDirectory(path), change);
		}
	}
	if (!changes.size) return undefined;
	for (const edit of manifests) {
		const { path } = edit;
		const manifest = tomlTable(edit.before);
		const next = tomlTable(edit.after);
		if (
			!manifest || !next || !restoreLocalRequirements(next, manifest, path, byPath)
			|| !structurallyEqual(withoutVersions(manifest), withoutVersions(next))
		) return undefined;
	}
	return changes;
}

const manifestPath = (directory: string) => directory ? `${directory}/Cargo.toml` : 'Cargo.toml';

// A path dependency can belong to a different workspace than the lock
// owner. Cargo resolves its inherited fields relative to that workspace.
function cargoWorkspace(snapshot: Snapshot, path: string, manifest: Record<string, unknown>) {
	const base = parentDirectory(path);
	const explicit = object(manifest.package).workspace;
	if (typeof explicit === 'string') {
		const target = walkRelative(base, explicit);
		if (target.escaped || re2(/^(?:[/\\]|[A-Za-z]:)/).test(explicit)) return;
		const root = tomlTable(snapshot.files[manifestPath(target.path)]);
		if (root?.workspace) return { directory: target.path, workspace: object(root.workspace) };
		return;
	}
	let directory = base;
	while (true) {
		const root = directory === base ? manifest : tomlTable(snapshot.files[manifestPath(directory)]);
		if (root?.workspace) return { directory, workspace: object(root.workspace) };
		if (!directory) return;
		directory = parentDirectory(directory);
	}
}

function patchIdentity(snapshot: Snapshot, path: string) {
	const manifest = tomlTable(snapshot.files[path]);
	if (!manifest) return;
	const pkg = object(manifest.package);
	const version = object(pkg.version).workspace === true
		? object(cargoWorkspace(snapshot, path, manifest)?.workspace.package).version
		: pkg.version;
	if (typeof pkg.name === 'string' && typeof version === 'string') return `${pkg.name} ${version}`;
}

function overrideTables(root: Record<string, unknown> | undefined) {
	return [object(root?.replace), ...Object.values(object(root?.patch)).map(object)];
}

export function localCargoGraph(
	snapshot: Snapshot,
	lockfile: string,
	changes: ReadonlyMap<string, PackageChange> | undefined,
	unused = new Set<string>(),
) {
	const reached = new Set<string>();
	const directory = parentDirectory(lockfile);
	const workspaceRoot = manifestPath(directory);
	const workspace = object(tomlTable(snapshot.files[workspaceRoot])?.workspace);
	const files = snapshot.paths.filter(isManifest);
	const prefix = directory ? `${directory}/` : '';
	const members = cargoMembers(
		path => snapshot.files[prefix + path],
		files.filter(path => path.startsWith(prefix)).map(path => path.slice(prefix.length)),
	);
	const queue = [
		workspaceRoot,
		...files.filter(path => path.startsWith(prefix) && members(parentDirectory(path.slice(prefix.length)))),
	];
	let complete = true;
	let unresolvedInheritance = false;
	for (const path of queue) {
		if (reached.has(path)) continue;
		reached.add(path);
		const manifest = tomlTable(snapshot.files[path]);
		if (!manifest || (!manifest.package && !manifest.workspace)) {
			complete = false;
			continue;
		}
		const base = parentDirectory(path);
		const explicit = object(manifest.package).workspace;
		const lookup = typeof explicit === 'string' ? walkRelative(base, explicit) : undefined;
		const inheritsHere = lookup
			? !lookup.escaped && lookup.path === directory
			: path === workspaceRoot || (base.startsWith(prefix) && members(base.slice(prefix.length)));
		// A dependency's own tests are not part of this workspace's resolution.
		const tables = dependencyTables(manifest, false, inheritsHere);
		const owner = inheritsHere ? { directory, workspace } : cargoWorkspace(snapshot, path, manifest);
		const shared = object(owner?.workspace.dependencies);
		// Cargo only honors overrides at the workspace root. Their targets
		// can themselves depend on changed crates by unversioned paths.
		const patches = path === workspaceRoot ? Object.values(object(manifest.patch)).map(object) : [];
		if (path === workspaceRoot) tables.push(object(manifest.replace), ...patches);
		for (const table of tables) {
			for (const [name, value] of Object.entries(table)) {
				const dependency = object(value);
				const inherited = dependency.workspace === true;
				if (inherited && (!owner || !Object.hasOwn(shared, name))) {
					if (!inheritsHere) unresolvedInheritance = true;
					complete = false;
					continue;
				}
				const resolved = inherited ? object(shared[name]) : dependency;
				const location = resolved.path;
				if (typeof location !== 'string') continue;
				const target = walkRelative(inherited && owner ? owner.directory : base, location);
				if (target.escaped || re2(/^(?:[/\\]|[A-Za-z]:)/).test(location)) complete = false;
				else {
					const manifest = manifestPath(target.path);
					// An unused patch removes only this edge. The same crate may
					// still be reachable via an ordinary path dependency.
					if (unused.size && patches.includes(table)) {
						const identity = patchIdentity(snapshot, manifest);
						if (identity && unused.has(identity)) continue;
					}
					const change = changes?.get(manifest);
					if (
						change && typeof resolved.version === 'string' && !cargoRequirementAllows(resolved.version, change.after)
					) complete = false;
					if (!reached.has(manifest)) queue.push(manifest);
				}
			}
		}
	}
	return { reached, complete, unresolvedInheritance };
}

// A path override participates in Cargo's source selection. A new version
// of that target can invalidate a replacement or change the selected source.
export function changesCargoOverride(
	snapshot: Snapshot,
	lockfile: string,
	changes: ReadonlySet<string>,
) {
	const directory = parentDirectory(lockfile);
	const root = tomlTable(snapshot.files[manifestPath(directory)]);
	return overrideTables(root).some(table => Object.values(table).some(value => {
		const location = object(value).path;
		if (typeof location !== 'string') return false;
		const target = walkRelative(directory, location);
		return !target.escaped && changes.has(manifestPath(target.path));
	}));
}

export function updateCargoLock(
	source: string,
	changes: ReadonlyMap<string, PackageChange>,
	scope: {
		graph: ReturnType<typeof localCargoGraph>;
		updated: Snapshot;
		path: string;
		changed: ReadonlySet<string>;
	},
	needsResolver?: () => void,
): string | undefined {
	const lock = tomlTable(source);
	if (
		!lock || (lock.version !== undefined && ![1, 2, 3, 4].includes(Number(lock.version)))
		|| (!Array.isArray(lock.package) && !lock.root)
	) {
		return undefined;
	}
	const entries = [
		...(lock.root ? [object(lock.root)] : []),
		...(Array.isArray(lock.package) ? lock.package.map(object) : []),
	];
	// Candidate selection precedes lazy lockfile loading. Now Cargo's own
	// resolution can exclude patches which contributed no dependencies.
	const patches = object(lock.patch).unused;
	const unused = new Set<string>();
	if (Array.isArray(patches)) {
		for (const { name, version, source } of patches.map(object)) {
			if (source === undefined && typeof name === 'string' && typeof version === 'string') {
				unused.add(`${name} ${version}`);
			}
		}
	}
	// Separate local patches can share the same name and version.
	for (const { name, version, source } of entries) {
		if (source === undefined && typeof name === 'string' && typeof version === 'string') {
			unused.delete(`${name} ${version}`);
		}
	}
	const { reached, complete, unresolvedInheritance } = unused.size
		? localCargoGraph(scope.updated, scope.path, changes, unused)
		: scope.graph;
	const required = [...scope.changed].some(manifest => reached.has(manifest));
	if (!required && complete) return source;
	const names = new Set([...changes.values()].map(change => change.name));
	if (!entries.some(entry => typeof entry.name === 'string' && entry.source === undefined && names.has(entry.name))) {
		return required ? undefined : source;
	}
	if (!complete) {
		if (unresolvedInheritance) needsResolver?.();
		return;
	}
	const applicable = new Map<string, PackageChange>();
	for (const [manifest, change] of changes) {
		if (!reached.has(manifest)) continue;
		if (applicable.has(change.name)) return;
		applicable.set(change.name, change);
	}
	if (required && !applicable.size) return;
	const refs = new Map<string, string>();
	for (const [name, change] of applicable) {
		const local = entries.filter(entry =>
			entry.name === name && entry.source === undefined && entry.version === change.before
		);
		const entry = local[0];
		if (local.length !== 1 || !entry) return;
		// Cargo must add source qualifiers to every newly ambiguous reference.
		if (entries.some(other => other !== entry && other.name === name && other.version === change.after)) {
			needsResolver?.();
			return;
		}
		entry.version = change.after;
		refs.set(`${name} ${change.before}`, `${name} ${change.after}`);
	}
	for (const entry of entries) {
		if (Array.isArray(entry.dependencies)) {
			entry.dependencies = entry.dependencies.map(value =>
				typeof value === 'string' ? refs.get(value) ?? value : value
			);
		}
	}
	if (lock.root) lock.root = entries[0];
	if (Array.isArray(lock.package)) lock.package = entries.slice(lock.root ? 1 : 0);
	const next = source.split(/(?=^(?:\[\[package\]\]|\[root\])[ \t]*\r?$)/m).map(block => {
		const table = tomlTable(block);
		const entry = object(Array.isArray(table?.package) ? table.package[0] : table?.root);
		const change = typeof entry.name === 'string' && entry.source === undefined
				&& applicable.get(entry.name)?.before === entry.version
			? applicable.get(entry.name)
			: undefined;
		return change
			? block.replace(
				re2(/^(version[ \t]*=[ \t]*["'])[^"'\r\n]+(["'])/m),
				(_, prefix, tail) => prefix + change.after + tail,
			)
			: block;
	}).join('').replace(
		/(["'])([\w-]+ [^"'\r\n ]+)\1/g,
		(match, quote, ref) => refs.has(ref) ? quote + refs.get(ref) + quote : match,
	);
	return structurallyEqual(tomlTable(next), lock) ? next : undefined;
}
