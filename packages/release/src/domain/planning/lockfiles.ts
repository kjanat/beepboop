import { inWorkspace, object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import { managerNames, managerSpec } from '@/domain/catalog.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';
import { cargoVersionChanges, updateCargoLock } from '@/release/domain/planning/cargo-lock.ts';

const lockfileManagers = managerNames.map(managerSpec).filter(spec => spec.lockfiles.length > 0);

/** Keep ancestor locks for workspace members, but leave unrelated project locks out of the directory heuristic. */
export function affectedLockfiles(lockfiles: readonly string[], edits: readonly Edit[]): string[] {
	return lockfiles.filter(lockfile => {
		const separator = lockfile.lastIndexOf('/') + 1;
		const directory = lockfile.slice(0, separator);
		const owner = lockfileManagers.find(spec => spec.lockfiles.includes(lockfile.slice(separator)));
		return edits.some(({ path }) => {
			if (!path.startsWith(directory) || path.endsWith('.md')) return false;
			const manifest = lockfileManagers.find(spec => spec.manifests.some(pattern => pattern.test(path)));
			return manifest === undefined || manifest === owner;
		});
	});
}

const pyproject = (directory: string) => directory ? `${directory}/pyproject.toml` : 'pyproject.toml';
const strings = (value: unknown): string[] =>
	Array.isArray(value)
		? value.filter((entry): entry is string => typeof entry === 'string')
		: [];
const normalizePythonName = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-');

function uvWorkspaceTarget(snapshot: Snapshot, directory: string, name: string): string | undefined {
	for (let root = directory;; root = parentDirectory(root)) {
		const workspace = object(object(object(tomlTable(snapshot.files[pyproject(root)])?.tool).uv).workspace);
		const members = strings(workspace.members);
		const excludes = strings(workspace.exclude);
		const prefix = root ? `${root}/` : '';
		if (members.length && (root === directory || inWorkspace(directory.slice(prefix.length), members, excludes))) {
			for (const [path, contents] of Object.entries(snapshot.files)) {
				const candidate = parentDirectory(path);
				if (path !== pyproject(candidate)) continue;
				if (
					candidate !== root && (
						!candidate.startsWith(prefix) || !inWorkspace(candidate.slice(prefix.length), members, excludes)
					)
				) continue;
				const project = object(tomlTable(contents)?.project);
				if (typeof project.name === 'string' && normalizePythonName(project.name) === normalizePythonName(name)) {
					return candidate;
				}
			}
			return undefined;
		}
		if (!root) return undefined;
	}
}

function uvPathConsumers(snapshot: Snapshot, edits: readonly Edit[], locks: readonly string[]): string[] {
	const changed = new Set(edits.filter(edit => /(?:^|\/)pyproject\.toml$/.test(edit.path)).map(edit => edit.path));
	if (!changed.size) return [];
	const links = new Map<string, (string | undefined)[]>();
	const visit = (directory: string, seen: Set<string>): boolean => {
		if (seen.has(directory)) return false;
		seen.add(directory);
		const path = pyproject(directory);
		if (changed.has(path)) return true;
		let targets = links.get(directory);
		if (!targets) {
			const sources = object(object(object(tomlTable(snapshot.files[path])?.tool).uv).sources);
			targets = Object.entries(sources).flatMap(([name, source]) =>
				(Array.isArray(source) ? source : [source]).flatMap(source => {
					const { path, workspace } = object(source);
					if (workspace === true) return [uvWorkspaceTarget(snapshot, directory, name)];
					if (typeof path !== 'string' || path.startsWith('/')) return [];
					const target = walkRelative(directory, path);
					return target.escaped ? [] : [target.path];
				})
			);
			links.set(directory, targets);
		}
		return targets.some(target => target === undefined || visit(target, seen));
	};
	return locks.filter(path => /(?:^|\/)uv\.lock$/.test(path) && visit(parentDirectory(path), new Set()));
}

export function planLockfileEdits(snapshot: Snapshot, edits: Edit[], lockfiles: readonly string[]): string[] {
	const affected = new Set([...affectedLockfiles(lockfiles, edits), ...uvPathConsumers(snapshot, edits, lockfiles)]);
	const cargoLocks = lockfiles.filter(path => /(?:^|\/)Cargo\.lock$/.test(path));
	if (!cargoLocks.length || !edits.some(edit => /(?:^|\/)Cargo\.toml$/.test(edit.path))) return [...affected];

	const cargoOnly = edits.filter(edit => !/(?:^|\/)Cargo\.toml$/.test(edit.path));
	const otherEdits = new Set(affectedLockfiles(cargoLocks, cargoOnly));
	const versions = cargoVersionChanges(snapshot, edits);
	const extra: Edit[] = [];
	for (const path of cargoLocks) {
		const before = snapshot.files[path];
		const after = versions && before !== undefined ? updateCargoLock(before, versions, snapshot, path) : undefined;
		if (after === undefined || before === undefined) {
			// A lock rooted elsewhere can still record a local package via a path dependency.
			affected.add(path);
		} else if (after !== before && !otherEdits.has(path)) {
			affected.delete(path);
			extra.push({ path, before, after });
		}
	}
	// If a project needs a resolver, let the delegated workflow own lockfile edits as before.
	if (!affected.size) edits.push(...extra);
	return [...affected];
}
