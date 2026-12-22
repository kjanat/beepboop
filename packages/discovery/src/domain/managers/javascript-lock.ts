import type { ParseError } from 'jsonc-parser';
import { applyEdits, findNodeAtLocation, getNodeValue, parseTree } from 'jsonc-parser';
import satisfies from 'semver/functions/satisfies.js';
import { isMap, isScalar, parseDocument } from 'yaml';
import { inWorkspace, object } from '@/discovery/domain/managers/manifest-editing.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { jsonSource, parseJsonFile } from '@/domain/parsing/json.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';

const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
type Pin = { section: string; name: string; old: string; next: string; target: string };
type Change = { name?: string; old?: string; next?: string; pins: Pin[] };
function changesFor(edits: readonly Edit[]) {
	const changes = new Map<string, Change>();
	const names = new Map<string, string[]>();
	const manifests = edits.filter(edit => re2(/(?:^|\/)package\.json$/).test(edit.path)).map(edit => {
		const before = object(parseJsonFile(edit.before)), after = object(parseJsonFile(edit.after));
		const directory = parentDirectory(edit.path);
		const name = typeof before.name === 'string' ? before.name : undefined;
		if (before.name !== after.name) throw new Error('Package identity changed');
		if (name && before.version !== after.version) names.set(name, [...(names.get(name) ?? []), directory]);
		changes.set(directory, {
			name,
			old: typeof before.version === 'string' ? before.version : undefined,
			next: typeof after.version === 'string' ? after.version : undefined,
			pins: [],
		});
		return { before, after, directory };
	});
	for (const { before, after, directory } of manifests) {
		const change = changes.get(directory);
		if (!change) return;
		for (const section of sections) {
			const prior = object(before[section]), current = object(after[section]);
			for (const name of new Set([...Object.keys(prior), ...Object.keys(current)])) {
				const old = prior[name], next = current[name];
				if (old === next) continue;
				const targets = names.get(name);
				const target = targets?.[0];
				if (typeof old !== 'string' || typeof next !== 'string' || target === undefined || targets?.length !== 1) {
					return;
				}
				const local = changes.get(target);
				if (!local?.next || next.replace(re2(/^[~^]/), '') !== local.next) return;
				change.pins.push({ section, name, old, next, target });
				current[name] = old;
				after[section] = current;
			}
		}
		if (!structurallyEqual({ ...before, version: after.version }, after)) return;
	}
	return changes;
}

function resolve(root: string, path: string) {
	const target = walkRelative(root, path);
	return target.escaped ? undefined : target.path;
}

export function resolveJavascriptDirectory(base: string, ref: string): string | undefined {
	try {
		const path = decodeURIComponent(ref);
		if (!path || re2(/^(?:[\\/~]|[a-z]:)|[\\\0]|\.t(?:ar\.gz|gz)$/i).test(path)) return;
		return resolve(base, path);
	} catch {
		return undefined;
	}
}

// Dependency editors change simple pins only. An unchanged range can
// still gain or lose a workspace binding when its target changes version.
function rangeChanged(change: Change, specifier: unknown) {
	if (typeof specifier !== 'string' || !change.old || !change.next || change.old === change.next) return false;
	const spec = specifier.replace(re2(/^(?:npm|workspace):/), '');
	if (specifier.startsWith('workspace:') && ['*', '~', '^'].includes(spec)) return false;
	return satisfies(change.old, spec) !== satisfies(change.next, spec);
}

function staleRanges(
	entry: Record<string, unknown>,
	consumer: Change | undefined,
	changes: Map<string, Change>,
	includes: (path: string) => boolean,
) {
	for (const [path, change] of changes) {
		if (!change.name || !includes(path)) continue;
		for (const section of sections) {
			const name = change.name;
			if (consumer?.pins.some(pin => pin.name === name && pin.section === section)) continue;
			if (rangeChanged(change, object(entry[section])[name])) return true;
		}
	}
	return false;
}

function localBinding(
	root: string,
	entries: Record<string, unknown>,
	key: string,
	pin: Pin,
	bun: boolean,
	consumer?: string,
) {
	const peer = pin.section === 'peerDependencies';
	if (bun) {
		// Bun keys nested bindings by the package name, not the workspace directory.
		if (key && !consumer) return false;
		const nested = key ? `${consumer}/${pin.name}` : pin.name;
		const resolution = entries[Object.hasOwn(entries, nested) ? nested : pin.name];
		if (resolution === undefined) return peer;
		const locator = Array.isArray(resolution) ? resolution[0] : undefined;
		const prefix = `${pin.name}@workspace:`;
		return typeof locator === 'string' && locator.startsWith(prefix)
			&& resolve(root, locator.slice(prefix.length)) === pin.target;
	}
	for (let dir = key;; dir = parentDirectory(dir)) {
		const name = `${dir ? `${dir}/` : ''}node_modules/${pin.name}`;
		if (Object.hasOwn(entries, name)) {
			const link = object(entries[name]);
			return link.link === true && typeof link.resolved === 'string' && resolve(root, link.resolved) === pin.target;
		}
		// npm can omit uninstalled peers, but an installed peer must match the local target.
		if (!dir) return peer;
	}
}

function jsonLock(
	source: string,
	root: string,
	changes: Map<string, Change>,
	bun: boolean,
	needsResolver?: () => void,
) {
	const errors: ParseError[] = [];
	const tree = parseTree(jsonSource(source), errors, { allowTrailingComma: bun, disallowComments: !bun });
	if (!tree || errors.length || tree.type !== 'object') return;
	const data = object(getNodeValue(tree));
	const replacements: { offset: number; length: number; content: string }[] = [];
	const set = (path: string[], old: string | undefined, next: string | undefined) => {
		const node = findNodeAtLocation(tree, path);
		if (!node || old === next || node.value === next) return;
		if (!next || node.type !== 'string' || node.value !== old) throw new Error('Inconsistent lock entry');
		replacements.push({ offset: node.offset, length: node.length, content: JSON.stringify(next) });
	};
	const table = bun ? 'workspaces' : 'packages';
	const entries = object(data[table]);
	const bindings = bun ? object(data.packages) : entries;
	if (bun) {
		const table = (value: unknown) => typeof value === 'object' && value !== null && !Array.isArray(value);
		if (
			typeof data.lockfileVersion !== 'number' || ![0, 1, 2].includes(data.lockfileVersion)
			|| !table(data.workspaces) || !table(data.packages) || !table(entries[''])
			|| !Object.values(entries).every(table)
			|| !Object.values(bindings).every(value => Array.isArray(value) && typeof value[0] === 'string')
		) return;
	}
	if (!bun) {
		const base = changes.get(root);
		if (base) {
			if (base.name && data.name && base.name !== data.name) return;
			set(['version'], base.old, base.next);
			if (base.pins.length && !data.packages) return;
		}
	}
	for (const [key, value] of Object.entries(entries)) {
		const entry = object(value);
		if (entry.link === true) continue;
		const { resolved } = entry;
		const packed = !bun && typeof resolved === 'string' && resolved.startsWith('file:');
		const path = packed ? resolveJavascriptDirectory(root, resolved.slice('file:'.length)) : resolve(root, key);
		const change = path === undefined ? undefined : changes.get(path);
		if (
			!packed && !key.split('/').includes('node_modules')
			&& staleRanges(
				entry,
				change,
				changes,
				target =>
					target === root
					|| (target.startsWith(root ? `${root}/` : '')
						&& Object.hasOwn(entries, target.slice(root ? root.length + 1 : 0))),
			)
		) {
			needsResolver?.();
			return;
		}
		if (!change) continue;
		if (entry.name && change.name && entry.name !== change.name) return;
		if (packed) {
			if (entry.integrity || typeof entry.version !== 'string') return;
			// npm v2 duplicates installed packages under the legacy dependency tree.
			if (data.dependencies) {
				if (!key.startsWith('node_modules/') || change.pins.length) return;
				const legacy = key.slice('node_modules/'.length).split('/node_modules/').flatMap(
					name => ['dependencies', name],
				);
				set([...legacy, 'version'], change.old, change.next);
			}
		}
		set([table, key, 'version'], change.old, change.next);
		for (const pin of change.pins) {
			if (
				!localBinding(
					root,
					bindings,
					key,
					pin,
					bun,
					change.name ?? (typeof entry.name === 'string' ? entry.name : undefined),
				)
			) return;
			set([table, key, pin.section, pin.name], pin.old, pin.next);
		}
	}
	return applyEdits(source, replacements);
}

// Yarn Classic omits workspace links from its lock. Both ends must be
// workspace members and the old descriptor must not resolve externally.
function classicWorkspace(
	source: string,
	root: string,
	changes: Map<string, Change>,
	files: Snapshot['files'],
	needsResolver?: () => void,
) {
	const prefix = root ? `${root}/` : '';
	const manifest = object(parseJsonFile(files[`${prefix}package.json`] ?? '{}'));
	const patterns = Array.isArray(manifest.workspaces) ? manifest.workspaces : object(manifest.workspaces).packages;
	const globs: string[] = Array.isArray(patterns) ? patterns.filter(item => typeof item === 'string') : [];
	const members = globs.filter(glob => !glob.startsWith('!')).map(glob => glob.replace(re2(/^\.\//), ''));
	const excluded = globs.filter(glob => glob.startsWith('!')).map(glob => glob.slice(1));
	const includes = (path: string) =>
		path === root || path.startsWith(prefix) && inWorkspace(path.slice(prefix.length), members, excluded);
	for (const [path, source] of Object.entries(files)) {
		if (!re2(/(?:^|\/)package\.json$/).test(path) || !includes(parentDirectory(path))) continue;
		if (staleRanges(object(parseJsonFile(source)), changes.get(parentDirectory(path)), changes, includes)) {
			needsResolver?.();
			return;
		}
	}
	for (const [directory, change] of changes) {
		if (!includes(directory)) continue;
		for (const pin of change.pins) {
			if (!includes(pin.target) || changes.get(pin.target)?.old !== pin.old.replace(re2(/^[~^]/), '')) return;
			if (source.includes(`${pin.name}@${pin.old}`)) return;
		}
	}
	return source;
}

function hasFileCopy(value: string, changes: Map<string, Change>) {
	return value.includes('@file:')
		&& [...changes.values()].some(change => !change.name || value.includes(`${change.name}@file:`));
}

// pnpm importers and Yarn workspace locators normally carry no project version.
// Only rewrite specifiers that still resolve to the same local workspace.
function workspaceLock(
	source: string,
	root: string,
	changes: Map<string, Change>,
	yarn: boolean,
	needsResolver?: () => void,
) {
	const doc = parseDocument(source);
	if (doc.errors.length || !isMap(doc.contents)) return;
	const data = object(doc.toJS({ maxAliasCount: 0 }));
	const version = yarn ? object(data.__metadata).version : data.lockfileVersion;
	if (typeof version !== 'number' && typeof version !== 'string') return;
	const edits: { offset: number; length: number; content: string }[] = [];
	const descriptors = new Map<string, string>();
	const entries = yarn ? data : data.importers ? object(data.importers) : { '.': data };
	for (const [key, value] of Object.entries(entries)) {
		const entry = object(value);
		const locator = String(entry.resolution ?? '');
		if (yarn && (hasFileCopy(key, changes) || hasFileCopy(locator, changes))) {
			needsResolver?.();
			return;
		}
		if (yarn && !locator.includes('@workspace:')) continue;
		const directory = resolve(root, yarn ? locator.split('@workspace:')[1] ?? '' : key);
		if (directory === undefined) continue;
		const change = changes.get(directory);
		if (!yarn) {
			for (const section of sections) {
				for (const [name, value] of Object.entries(object(entry[section]))) {
					const binding = entry.specifiers ? value : object(value).version;
					if (typeof binding !== 'string' || !binding.startsWith('link:')) continue;
					const target = resolve(directory, binding.slice(5));
					const local = target === undefined ? undefined : changes.get(target);
					const specifier = entry.specifiers ? object(entry.specifiers)[name] : object(value).specifier;
					if (
						local && !change?.pins.some(pin =>
							pin.name === name && (pin.section === section
								|| (pin.section === 'peerDependencies' && section === 'dependencies' && pin.old === specifier))
						)
						&& rangeChanged(local, specifier)
					) {
						needsResolver?.();
						return;
					}
				}
			}
		}
		if (!change) continue;
		for (const pin of change.pins) {
			let section = yarn && pin.section === 'devDependencies' ? 'dependencies' : pin.section;
			// pnpm records auto-installed peers as ordinary importer dependencies.
			if (!yarn && section === 'peerDependencies' && object(entry.dependencies)[pin.name] !== undefined) {
				if (change.pins.some(other => other.section === 'dependencies' && other.name === pin.name)) continue;
				section = 'dependencies';
			}
			const field = object(entry[section])[pin.name];
			if (field === undefined && section === 'peerDependencies') continue;
			const prefix = yarn ? [key] : data.importers ? ['importers', key] : [];
			const path = yarn
				? [...prefix, section, pin.name]
				: entry.specifiers
				? [...prefix, 'specifiers', pin.name]
				: [...prefix, section, pin.name, 'specifier'];
			const node = doc.getIn(path, true);
			if (!isScalar(node) || !node.range) return;
			const protocol = yarn && node.value === `npm:${pin.old}` ? 'npm:' : '';
			if (node.value !== protocol + pin.old) return;
			if (yarn) {
				const descriptor = `${pin.name}@${protocol}${pin.old}`;
				const binding = Object.entries(data).find(([key]) => key.split(', ').includes(descriptor));
				if (!binding || !String(object(binding[1]).resolution).startsWith(`${pin.name}@workspace:`)) return;
				const target = String(object(binding[1]).resolution).split('@workspace:')[1];
				if (!target || resolve(root, target) !== pin.target) return;
				descriptors.set(descriptor, `${pin.name}@${protocol}${pin.next}`);
			} else {
				const link = entry.specifiers ? field : object(field).version;
				if (typeof link !== 'string' || !link.startsWith('link:') || resolve(directory, link.slice(5)) !== pin.target) {
					return;
				}
			}
			const [start, end] = node.range;
			const quote = source[start] === '"' || source[start] === "'" ? source[start] : '';
			edits.push({ offset: start, length: end - start, content: quote + protocol + pin.next + quote });
		}
	}
	// Yarn groups multiple consumers' descriptors under one resolution key.
	if (yarn) {
		for (const [key, value] of Object.entries(entries)) {
			const locator = object(value).resolution;
			if (typeof locator !== 'string') continue;
			const [name, workspace] = locator.split('@workspace:');
			if (!name || !workspace) continue;
			const target = resolve(root, workspace);
			const local = target === undefined ? undefined : changes.get(target);
			if (!local) continue;
			for (const descriptor of key.split(', ')) {
				if (descriptors.has(descriptor) || !descriptor.startsWith(`${name}@`)) continue;
				if (rangeChanged(local, descriptor.slice(name.length + 1))) {
					needsResolver?.();
					return;
				}
			}
		}
	}
	if (descriptors.size) {
		for (const { key } of doc.contents.items) {
			if (!isScalar(key) || typeof key.value !== 'string' || !key.range) return;
			const updated = key.value.split(', ').map(item => descriptors.get(item) ?? item).join(', ');
			if (updated === key.value) continue;
			const [start, end] = key.range;
			edits.push({ offset: start, length: end - start, content: JSON.stringify(updated) });
		}
	}
	const next = applyEdits(source, edits);
	return parseDocument(next).errors.length ? undefined : next;
}

export function updateJavascriptLock(
	path: string,
	source: string,
	edits: readonly Edit[],
	files: Snapshot['files'],
	needsResolver?: () => void,
): string | undefined {
	try {
		const changes = changesFor(edits);
		if (!changes || !source.trim()) return;
		const root = parentDirectory(path);
		if (path.endsWith('yarn.lock') && re2(/^# yarn lockfile v1\s*$/m).test(source)) {
			if (hasFileCopy(source, changes)) {
				needsResolver?.();
				return;
			}
			return classicWorkspace(source, root, changes, files, needsResolver);
		}
		if (path.endsWith('pnpm-lock.yaml') || path.endsWith('yarn.lock')) {
			return workspaceLock(source, root, changes, path.endsWith('yarn.lock'), needsResolver);
		}
		return jsonLock(source, root, changes, path.endsWith('bun.lock'), needsResolver);
	} catch {
		return undefined;
	}
}
