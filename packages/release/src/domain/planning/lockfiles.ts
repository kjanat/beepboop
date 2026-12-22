import { Effect, Result } from 'effect';
import { resolveJavascriptDirectory, updateJavascriptLock } from '@/discovery/domain/managers/javascript-lock.ts';
import { inWorkspace, object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import { packageManifests } from '@/discovery/domain/managers/package-json.ts';
import { managerNames, managerSpec } from '@/domain/catalog.ts';
import { maxVersionFileBytes } from '@/domain/compact-edit.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { parseJsonFile } from '@/domain/parsing/json.ts';
import { yaml } from '@/domain/parsing/yaml.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';
import {
	cargoVersionChanges,
	changesCargoOverride,
	localCargoGraph,
	updateCargoLock,
} from '@/release/domain/planning/cargo-lock.ts';
import { updateUvLock } from '@/release/domain/planning/uv-lock.ts';

const lockfileManagers = managerNames.map(managerSpec).filter(spec => spec.lockfiles.length > 0);

/** Keep ancestor locks for workspace members, but leave unrelated project locks out of the directory heuristic. */
function affectedLockfiles(lockfiles: readonly string[], edits: readonly Edit[]): string[] {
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
const normalizePythonName = (name: string) => name.toLowerCase().replace(re2(/[-_.]+/g), '-');

const uvSettings = (project: Record<string, unknown> | undefined) => object(object(project?.tool).uv);

function uvWorkspace(snapshot: Snapshot, directory: string) {
	for (let root = directory;; root = parentDirectory(root)) {
		const uv = uvSettings(tomlTable(snapshot.files[pyproject(root)]));
		const workspace = object(uv.workspace);
		const prefix = root ? `${root}/` : '';
		const members = strings(workspace.members);
		const excludes = strings(workspace.exclude);
		const includes = (candidate: string) =>
			candidate === root
			|| (candidate.startsWith(prefix) && inWorkspace(candidate.slice(prefix.length), members, excludes));
		if (Array.isArray(workspace.members) && includes(directory)) return { root, includes, uv };
		if (!root) return undefined;
	}
}

function uvWorkspaceTarget(snapshot: Snapshot, directory: string, name: string, external = false): string | undefined {
	const workspace = uvWorkspace(snapshot, directory);
	if (!workspace || (external && workspace.root !== directory)) return undefined;
	for (const [path, contents] of Object.entries(snapshot.files)) {
		const candidate = parentDirectory(path);
		if (path !== pyproject(candidate) || !workspace.includes(candidate)) continue;
		const project = object(tomlTable(contents)?.project);
		if (typeof project.name === 'string' && normalizePythonName(project.name) === name) return candidate;
	}
	return undefined;
}

function uvRequirements(manifest: Record<string, unknown> | undefined): string[] {
	const project = object(manifest?.project);
	return [
		...strings(project.dependencies),
		...strings(uvSettings(manifest)['dev-dependencies']),
		...Object.values(object(project['optional-dependencies'])).flatMap(strings),
		...Object.values(object(manifest?.['dependency-groups'])).flatMap(strings),
	];
}

function uvDirectPaths(manifest: Record<string, unknown> | undefined, directory: string): (string | undefined)[] {
	return uvRequirements(manifest).flatMap(requirement => {
		const ref = re2(/^[a-z0-9_.-]+(?:\s*\[[^\]]+\])?\s*@\s*(file:[^\s;]+)/i).exec(requirement.trim())?.[1];
		if (!ref) return [];
		const local = re2(/^file:\/\/\$\{PROJECT_ROOT\}(?:\/(.*))?$/i).exec(ref);
		// Unresolvable local references are not evidence that the lock is independent.
		if (!local) return [undefined];
		try {
			const relative = decodeURIComponent(local[1] ?? '');
			const target = walkRelative(directory, relative);
			return [target.escaped || re2(/[\\\0]/).test(relative) ? undefined : target.path];
		} catch {
			return [undefined];
		}
	});
}

function uvSources(snapshot: Snapshot, directory: string) {
	const manifest = tomlTable(snapshot.files[pyproject(directory)]);
	const uv = uvSettings(manifest);
	const workspace = uvWorkspace(snapshot, directory);
	const sources = new Map<string, { base: string; source: unknown }>();
	if (workspace && workspace.root !== directory) {
		const names = new Set(
			uvRequirements(manifest).map(requirement =>
				normalizePythonName(re2(/^[a-z0-9_.-]+/i).exec(requirement.trim())?.[0] ?? '')
			),
		);
		for (const [name, source] of Object.entries(object(workspace.uv.sources))) {
			const normalized = normalizePythonName(name);
			if (names.has(normalized)) sources.set(normalized, { base: workspace.root, source });
		}
	}
	for (const [name, source] of Object.entries(object(uv.sources))) {
		sources.set(normalizePythonName(name), { base: directory, source });
	}
	return sources;
}

function uvPathConsumers(snapshot: Snapshot, edits: readonly Edit[], locks: readonly string[]): string[] {
	const changed = new Set(edits.filter(edit => re2(/(?:^|\/)pyproject\.toml$/).test(edit.path)).map(edit => edit.path));
	if (!changed.size) return [];
	const links = new Map<string, (string | undefined)[]>();
	const visit = (directory: string, seen: Set<string>, referenced = false): boolean => {
		if (seen.has(directory)) return false;
		seen.add(directory);
		const path = pyproject(directory);
		if (changed.has(path)) return true;
		if (referenced && !tomlTable(snapshot.files[path])) return true;
		let targets = links.get(directory);
		if (!targets) {
			targets = [...uvSources(snapshot, directory)].flatMap(([name, { base, source }]) =>
				(Array.isArray(source) ? source : [source]).flatMap(source => {
					const { path, workspace } = object(source);
					if (workspace === true) return [uvWorkspaceTarget(snapshot, base, name)];
					if (typeof workspace === 'string') {
						const root = walkRelative(base, workspace);
						return [
							root.escaped || workspace.startsWith('/')
								? undefined
								: uvWorkspaceTarget(snapshot, root.path, name, true),
						];
					}
					if (typeof path !== 'string') return [];
					if (path.startsWith('/')) return [undefined];
					const target = walkRelative(base, path);
					return [target.escaped ? undefined : target.path];
				})
			);
			targets.push(...uvDirectPaths(tomlTable(snapshot.files[path]), directory));
			links.set(directory, targets);
		}
		return targets.some(target => target === undefined || visit(target, seen, true));
	};
	return locks.filter(path => {
		if (!re2(/(?:^|\/)uv\.lock$/).test(path)) return false;
		const directory = parentDirectory(path);
		const seen = new Set<string>();
		if (visit(directory, seen, snapshot.paths.includes(pyproject(directory)))) return true;
		const workspace = uvWorkspace(snapshot, directory);
		return workspace?.root === directory && snapshot.paths.some(path => {
			const member = parentDirectory(path);
			return path === pyproject(member) && workspace.includes(member) && visit(member, seen, true);
		});
	});
}

const packageJson = re2(/(?:^|\/)package\.json$/);
function npmPathConsumers(snapshot: Snapshot, edits: readonly Edit[], locks: readonly string[]): string[] {
	const changed = new Set(edits.filter(edit => packageJson.test(edit.path)).map(edit => parentDirectory(edit.path)));
	if (!changed.size) return [];
	const names = managerSpec('npm').lockfiles;
	const manifests = new Map(
		[...packageManifests(snapshot, [])].map(({ path, manifest }) => [parentDirectory(path), manifest]),
	);
	const targets = new Map<string, string[]>();
	for (const [directory, manifest] of manifests) {
		const links = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'].flatMap(section =>
			Object.values(object(manifest[section])).flatMap(value => {
				if (typeof value !== 'string') return [];
				const spec = value.trim();
				const ref = re2(/^(?:file|link|portal):(.+)$/).exec(spec)?.[1]
					?? (re2(/^\.{1,2}(?:\/|$)/).test(spec) ? spec : undefined);
				const target = ref ? resolveJavascriptDirectory(directory, ref) : undefined;
				return target === undefined ? [] : [target];
			})
		);
		if (links.length) targets.set(directory, links);
	}
	const paths = snapshot.paths.filter(path => packageJson.test(path));
	return locks.filter(lock => {
		const slash = lock.lastIndexOf('/');
		if (!names.includes(lock.slice(slash + 1))) return false;
		const root = parentDirectory(lock), prefix = root ? `${root}/` : '';
		const { workspaces } = manifests.get(root) ?? {};
		const pnpm = yaml(
			snapshot.files[`${prefix}pnpm-workspace.yaml`] ?? snapshot.files[`${prefix}pnpm-workspace.yml`] ?? '{}',
		);
		const globs = [
			...strings(Array.isArray(workspaces) ? workspaces : object(workspaces).packages),
			...strings(Result.isSuccess(pnpm) ? pnpm.success.packages : undefined),
		];
		const includes = globs.filter(glob => !glob.startsWith('!')).map(glob => glob.replace(re2(/^\.\//), ''));
		const excludes = globs.filter(glob => glob.startsWith('!')).map(glob => glob.slice(1).replace(re2(/^\.\//), ''));
		const queue = [
			root,
			...paths.flatMap(path => {
				const directory = parentDirectory(path);
				if (directory === root || !directory.startsWith(prefix)) return [];
				return inWorkspace(directory.slice(prefix.length), includes, excludes) ? [directory] : [];
			}),
		];
		const seen = new Set<string>();
		for (const directory of queue) {
			if (seen.has(directory)) continue;
			seen.add(directory);
			if (changed.has(directory)) return true;
			// A linked local source may have been excluded from the snapshot.
			if (directory !== root && !manifests.has(directory)) return true;
			queue.push(...(targets.get(directory) ?? []));
		}
		return false;
	});
}

// An explicit rule may select only some inherited versions. Accept its edits
// only where they agree with the complete workspace update.
function missedCargoVersions(explicit: Edit, after: string): string[] | undefined {
	const original = explicit.before.split('\n'), planned = after.split('\n'), selected = explicit.after.split('\n');
	if (
		selected.length !== original.length || planned.length !== original.length
		|| selected.some((line, index) => line !== original[index] && line !== planned[index])
	) return;
	const partial = tomlTable(explicit.after)?.package;
	const complete = tomlTable(after)?.package;
	if (!Array.isArray(partial) || !Array.isArray(complete)) return [];
	return complete.flatMap((entry, index) => {
		const { name, version } = object(entry);
		return typeof name === 'string' && version !== object(partial[index]).version ? [name] : [];
	});
}

// A pnpm hook can derive arbitrary dependencies from the new version.
// Never execute repository hooks in managed preparation.
function pnpmNeedsResolver(snapshot: Snapshot, lockfile: string) {
	const root = parentDirectory(lockfile);
	const paths = new Set([...snapshot.paths, ...Object.keys(snapshot.files), ...(snapshot.links ?? [])]);
	for (const path of paths) {
		const directory = parentDirectory(path);
		if (directory && directory !== root && !root.startsWith(`${directory}/`)) continue;
		if (re2(/(?:^|\/)(?:\.?pnpmfile(?:\.|$)|\.npmrc$)/i).test(path)) return true;
		if (!re2(/(?:^|\/)pnpm-workspace\.ya?ml$/i).test(path)) continue;
		const source = snapshot.files[path];
		if (source === undefined) return true;
		const settings = yaml(source);
		if (
			Result.isFailure(settings) || Object.keys(settings.success).some(key => re2(/^(?:global-?)?pnpmfile$/i).test(key))
		) {
			return true;
		}
	}
	return false;
}

function lockScope(snapshot: Snapshot, edits: readonly Edit[], lockfiles: readonly string[]) {
	const affected = new Set([
		...affectedLockfiles(lockfiles, edits).filter(path => !path.endsWith('Cargo.lock')),
		...uvPathConsumers(snapshot, edits, lockfiles),
		...npmPathConsumers(snapshot, edits, lockfiles),
	]);
	const manifests = edits.filter(edit => re2(/(?:^|\/)Cargo\.toml$/).test(edit.path)).map(edit => edit.path);
	const cargoLocks = manifests.length ? lockfiles.filter(path => re2(/(?:^|\/)Cargo\.lock$/).test(path)) : [];
	const versions = cargoLocks.length ? cargoVersionChanges(snapshot, edits) : undefined;
	const changed = new Set([...manifests, ...(versions?.keys() ?? [])]);
	const graphs = new Map<string, ReturnType<typeof localCargoGraph>>();
	const needsResolver = new Set(
		[...affected].filter(path => re2(/(?:^|\/)pnpm-lock\.yaml$/).test(path) && pnpmNeedsResolver(snapshot, path)),
	);
	const updated = {
		...snapshot,
		files: { ...snapshot.files, ...Object.fromEntries(edits.map(edit => [edit.path, edit.after])) },
	};
	for (const path of cargoLocks) {
		const graph = localCargoGraph(updated, path, versions);
		if (changesCargoOverride(snapshot, path, changed)) needsResolver.add(path);
		else if (graph.complete && ![...changed].some(manifest => graph.reached.has(manifest))) continue;
		graphs.set(path, graph);
		affected.add(path);
	}
	return { affected, versions, graphs, updated, changed, needsResolver };
}

export function planLockfileEdits(snapshot: Snapshot, edits: Edit[], lockfiles: readonly string[]): string[] {
	return inspectLocks(snapshot, edits, lockScope(snapshot, edits, lockfiles)).unresolved;
}

function inspectLocks(
	snapshot: Snapshot,
	edits: Edit[],
	{ affected, versions, graphs, updated, changed, needsResolver }: ReturnType<typeof lockScope>,
	notify?: (message: string) => void,
) {
	const unread = new Set<string>();
	const extra: Edit[] = [];
	for (const path of affected) {
		const before = snapshot.files[path];
		if (before === undefined || snapshot.unreadLockfiles?.includes(path)) {
			unread.add(path);
			continue;
		}
		if (needsResolver.has(path)) continue;
		const defer = () => needsResolver.add(path);
		const graph = graphs.get(path);
		const after = graph
			? versions && updateCargoLock(before, versions, { graph, updated, changed, path }, defer)
			: path.endsWith('uv.lock')
			? updateUvLock(path, before, edits)
			: updateJavascriptLock(path, before, edits, snapshot.files, defer);
		if (after === undefined) continue;
		// Recovery must also be able to read the resulting blob.
		if (after !== before && new TextEncoder().encode(after).length > maxVersionFileBytes) {
			unread.add(path);
			continue;
		}
		affected.delete(path);
		if (after !== before) extra.push({ path, before, after });
	}
	if (!affected.size && extra.length) {
		const notices: string[] = [];
		const merged = new Map(edits.map(edit => [edit.path, edit]));
		for (const edit of extra) {
			const explicit = merged.get(edit.path);
			if (explicit && explicit.after !== edit.after) {
				const missed = edit.path.endsWith('Cargo.lock') ? missedCargoVersions(explicit, edit.after) : undefined;
				if (!missed) return { unresolved: [edit.path], unread };
				if (missed.length) {
					notices.push(
						`Updated ${missed.join(', ')} in ${edit.path}. The explicit version rule missed ${
							missed.length === 1 ? 'this crate' : 'these crates'
						}.`,
					);
				}
			}
			merged.set(edit.path, edit);
		}
		edits.splice(0, edits.length, ...merged.values());
		for (const notice of notices) notify?.(notice);
	}
	return { unresolved: [...affected], unread };
}

// A changed constraint may need a new dependency resolution.
function constraintsChanged(edit: Edit) {
	const manifest = lockfileManagers.find(spec => spec.manifests.some(pattern => pattern.test(edit.path)));
	if (!manifest) return false;
	function constraints(text: string) {
		const parsed = packageJson.test(edit.path) ? object(parseJsonFile(text)) : tomlTable(text);
		if (!parsed) return;
		const data = object(parsed);
		const project = object(data.project);
		const workspace = object(data.workspace);
		return [
			data.dependencies,
			data.devDependencies,
			data.optionalDependencies,
			data.peerDependencies,
			data.overrides,
			data.resolutions,
			data.workspaces,
			data['dev-dependencies'],
			data['build-dependencies'],
			data.target,
			data.patch,
			data.replace,
			workspace.dependencies,
			workspace.members,
			project.dependencies,
			project['optional-dependencies'],
			project['requires-python'],
			data['dependency-groups'],
			object(data.tool).uv,
		];
	}
	return !structurallyEqual(constraints(edit.before), constraints(edit.after));
}
export interface LockfilePreparation {
	resolutions: string[];
	unread: string[];
}

export const planLocks = Effect.fn('planLocks')(
	function*(snapshot: Snapshot, edits: Edit[], lockfiles: readonly string[], notify: (message: string) => void) {
		const scope = lockScope(snapshot, edits, lockfiles);
		// Freeze the write set before inspection discards handled locks. An
		// explicitly selected version file always belongs to the reviewed plan.
		const selected = lockfiles.filter(path => scope.affected.has(path) || edits.some(edit => edit.path === path));
		if (snapshot.readLockfiles) {
			const loaded = yield* snapshot.readLockfiles([...scope.affected]);
			snapshot = {
				...snapshot,
				files: { ...snapshot.files, ...loaded },
				unreadLockfiles: snapshot.unreadLockfiles?.filter(path => !Object.hasOwn(loaded, path)),
			};
		}
		const { unresolved, unread } = inspectLocks(snapshot, edits, scope, notify);
		if (!unresolved.length) return { lockfiles: selected, lockfilePreparation: undefined };
		const resolutions = unresolved.filter(path => !unread.has(path));
		const invalid = resolutions.filter(path => !scope.needsResolver.has(path));
		if (invalid.length) {
			const changed = Result.try(() => edits.some(constraintsChanged));
			if (!Result.isSuccess(changed) || !changed.success) {
				return yield* precondition(
					`Cannot update ${invalid.join(', ')}. Check that the lockfiles are readable and match the manifests.`,
				);
			}
		}
		return { lockfiles: selected, lockfilePreparation: { resolutions, unread: [...unread] } };
	},
);
