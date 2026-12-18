import { Effect, Predicate } from 'effect';
import satisfies from 'semver/functions/satisfies.js';
import { editTomlVersion, object, patchToml, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import type { DiscovererOf } from '@/discovery/domain/managers/registry.ts';
import { emptyInventory } from '@/discovery/domain/managers/registry.ts';
import { cargoMembers } from '@/discovery/domain/managers/workspaces.ts';
import type { ManagerName } from '@/domain/catalog.ts';
import { excluded, publishable, registry } from '@/domain/package-publication.ts';
import { fileProblem } from '@/domain/problems/diagnostics.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { fileSource } from '@/domain/version-tags.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';

// Cargo's unprefixed requirements use caret compatibility, and commas
// combine constraints. Unsupported syntax must never prove a local edit safe.
export function cargoRequirementAllows(requirement: string, version: string): boolean {
	const comparators = requirement.split(',').map(part => part.trim());
	if (comparators.some(part => !part || part.includes('||') || part.includes(' - '))) return false;
	const range = comparators.map(part =>
		re2(/^\d/).test(part) && !re2(/[xX*]/).test(part.split('-')[0] ?? '') ? `^${part}` : part
	)
		.join(' ');
	return satisfies(version, range);
}

export function dependencyTables(manifest: Record<string, unknown>, includeWorkspace = true, includeDev = true) {
	const sections = ['dependencies', 'build-dependencies'];
	if (includeDev) sections.push('dev-dependencies');
	const workspace = includeWorkspace ? [object(manifest.workspace)] : [];
	return [manifest, ...workspace, ...Object.values(object(manifest.target)).map(object)].flatMap(table =>
		sections.map(key => Predicate.isObject(table[key]) ? table[key] : {})
	);
}

export const cargoDiscoverer: DiscovererOf<'cargo'> = {
	name: 'cargo',
	discover(snapshot) {
		const inventory = emptyInventory();
		const detected = new Set<ManagerName>();
		const root = tomlTable(snapshot.files['Cargo.toml']);
		const workspace = object(root?.workspace);
		const patched = new Set<string>();
		for (const source of Object.values(object(root?.patch))) {
			for (const entry of Object.values(object(source))) {
				const location = object(entry).path;
				if (typeof location === 'string') patched.add(location.replace(re2(/^\.\//), '').replace(re2(/\/+$/), ''));
			}
		}
		const member = cargoMembers(path => snapshot.files[path], Object.keys(snapshot.files));
		for (const [path, source] of Object.entries(snapshot.files).sort(([a], [b]) => a.localeCompare(b))) {
			if (path !== 'Cargo.toml' && !path.endsWith('/Cargo.toml')) continue;
			if (path !== 'Cargo.toml' && !member(parentDirectory(path))) continue;
			const manifest = path === 'Cargo.toml' ? root : tomlTable(source);
			const pkg = object(manifest?.package);
			const inherited = object(pkg.version).workspace === true;
			const version = inherited ? object(workspace.package).version : pkg.version;
			if (!manifest || (typeof pkg.name === 'string' && typeof version !== 'string')) {
				inventory.diagnostics.push(
					fileProblem(path, 'invalid-manifest', manifest ? 'package version is not a string' : 'invalid TOML'),
				);
				continue;
			}
			if (typeof pkg.name !== 'string' || typeof version !== 'string') continue;
			const deps = {
				...object(manifest.dependencies),
				...object(manifest['build-dependencies']),
			};
			for (const target of Object.values(object(manifest.target))) {
				Object.assign(
					deps,
					object(object(target).dependencies),
					object(object(target)['build-dependencies']),
				);
			}
			const shared = object(workspace.dependencies);
			const publish = object(pkg.publish).workspace === true ? object(workspace.package).publish : pkg.publish;
			inventory.packages.push({
				manager: 'cargo',
				name: pkg.name,
				version,
				manifest: path,
				versionSource: inherited
					? fileSource('Cargo.toml', 'workspace.package.version')
					: fileSource(path, 'package.version'),
				publication: patched.has(parentDirectory(path))
					? excluded('upstream-patch')
					: publish === false
					? excluded('publish-disabled')
					: Array.isArray(publish) && !publish.includes('crates-io')
					? excluded('other-registry')
					: registry,
				dependencies: Object.entries(deps).map(([name, value]) => {
					const dep = object(object(value).workspace === true ? shared[name] : value);
					return typeof dep.package === 'string' ? dep.package : name;
				}),
			});
			detected.add('cargo');
		}

		inventory.managers = [...detected];
		return inventory;
	},
	ownsVersionSource(source) {
		return source.kind === 'file' && (source.file === 'Cargo.toml' || source.file.endsWith('/Cargo.toml'));
	},
	editVersion({ source, before, version }) {
		if (source.kind !== 'file' || !source.file || !source.key) {
			return Effect.fail(precondition('Invalid version source'));
		}
		return editTomlVersion(before, source.key.split('.'), version);
	},
	updateDependencies({ snapshot, packages, version, changed }) {
		return Effect.gen(function*() {
			const crates = new Map(packages.map(pkg => [pkg.name, pkg]));
			for (const [path, original] of Object.entries(snapshot.files)) {
				if (path !== 'Cargo.toml' && !path.endsWith('/Cargo.toml')) continue;
				const before = changed.get(path) ?? original;
				const manifest = tomlTable(before);
				if (!manifest) continue;
				let modified = false;
				for (const table of dependencyTables(manifest)) {
					for (const [name, value] of Object.entries(table)) {
						const dependency = Predicate.isObject(value) ? value : undefined;
						const pkg = crates.get(typeof dependency?.package === 'string' ? dependency.package : name);
						if (!pkg) continue;
						if (!publishable(pkg)) {
							if (typeof dependency?.path !== 'string') continue;
							const target = walkRelative(parentDirectory(path), dependency.path);
							if (target.escaped || target.path !== parentDirectory(pkg.manifest)) continue;
						}
						const range = dependency ? dependency.version : value;
						if (typeof range !== 'string') continue;
						if (!re2(/^[~^=]?\d+\.\d+\.\d+(?:-[\w.-]+)?$/).test(range)) {
							return yield* precondition(`Cannot safely update Cargo dependency range ${range} in ${path}`);
						}
						const next = `${re2(/^[~^=]/).exec(range)?.[0] ?? ''}${version}`;
						if (range === next) continue;
						if (dependency) dependency.version = next;
						else table[name] = next;
						modified = true;
					}
				}
				if (!modified) continue;
				const after = patchToml(before, manifest);
				if (after === undefined) return yield* precondition(`Cannot safely edit dependencies in ${path}`);
				changed.set(path, after);
			}
		});
	},
};
