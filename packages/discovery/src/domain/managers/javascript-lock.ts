import type { ParseError } from 'jsonc-parser';
import { applyEdits, findNodeAtLocation, getNodeValue, parseTree } from 'jsonc-parser';
import { isMap, isScalar, parseDocument } from 'yaml';
import { inWorkspace, object } from '@/discovery/domain/managers/manifest-editing.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';

const sections = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];
type Pin = { section: string; name: string; old: string; next: string; target: string };
type Change = { name?: string; old?: string; next?: string; pins: Pin[] };
function changesFor(edits: readonly Edit[]) {
	const changes = new Map<string, Change>();
	const names = new Map<string, string[]>();
	const manifests = edits.filter(edit => /(?:^|\/)package\.json$/.test(edit.path)).map(edit => {
		const before = object(JSON.parse(edit.before)), after = object(JSON.parse(edit.after));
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
				if (!local?.next || next.replace(/^[~^]/, '') !== local.next) return;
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
function jsonLock(source: string, root: string, changes: Map<string, Change>, bun: boolean) {
	const errors: ParseError[] = [];
	const tree = parseTree(source, errors, { allowTrailingComma: bun, disallowComments: !bun });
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
		const path = resolve(root, key);
		const change = path === undefined ? undefined : changes.get(path);
		if (!change) continue;
		if (entry.name && change.name && entry.name !== change.name) return;
		set([table, key, 'version'], change.old, change.next);
		for (const pin of change.pins) {
			if (pin.section !== 'peerDependencies') {
				if (bun) {
					const resolution = object(data.packages)[pin.name];
					const locator = Array.isArray(resolution) ? resolution[0] : undefined;
					const prefix = `${pin.name}@workspace:`;
					if (
						typeof locator !== 'string' || !locator.startsWith(prefix)
						|| resolve(root, locator.slice(prefix.length)) !== pin.target
					) return;
				} else {
					let dir = key;
					for (;;) {
						const name = `${dir ? `${dir}/` : ''}node_modules/${pin.name}`;
						if (Object.hasOwn(entries, name)) {
							const link = object(entries[name]);
							if (!link.link || typeof link.resolved !== 'string' || resolve(root, link.resolved) !== pin.target) {
								return;
							}
							break;
						}
						if (!dir) return;
						dir = parentDirectory(dir);
					}
				}
			}
			set([table, key, pin.section, pin.name], pin.old, pin.next);
		}
	}
	return applyEdits(source, replacements);
}

// Yarn Classic omits workspace links from its lock. Both ends must be
// workspace members and the old descriptor must not resolve externally.
function classicWorkspace(source: string, root: string, changes: Map<string, Change>, files: Snapshot['files']) {
	const prefix = root ? `${root}/` : '';
	const manifest = object(JSON.parse(files[`${prefix}package.json`] ?? '{}'));
	const patterns = Array.isArray(manifest.workspaces) ? manifest.workspaces : object(manifest.workspaces).packages;
	const globs: string[] = Array.isArray(patterns) ? patterns.filter(item => typeof item === 'string') : [];
	const members = globs.filter(glob => !glob.startsWith('!')).map(glob => glob.replace(/^\.\//, ''));
	const excluded = globs.filter(glob => glob.startsWith('!')).map(glob => glob.slice(1));
	const includes = (path: string) =>
		path === root || path.startsWith(prefix) && inWorkspace(path.slice(prefix.length), members, excluded);
	for (const [directory, change] of changes) {
		if (!includes(directory)) continue;
		for (const pin of change.pins) {
			if (!includes(pin.target) || changes.get(pin.target)?.old !== pin.old.replace(/^[~^]/, '')) return;
			if (source.includes(`${pin.name}@${pin.old}`)) return;
		}
	}
	return source;
}

// pnpm importers and Yarn workspace locators normally carry no project version.
// Only rewrite specifiers that still resolve to the same local workspace.
function workspaceLock(source: string, root: string, changes: Map<string, Change>, yarn: boolean) {
	if (![...changes.values()].some(change => change.pins.length)) return source;
	const doc = parseDocument(source);
	if (doc.errors.length) return;
	const data = object(doc.toJS({ maxAliasCount: 0 }));
	const edits: { offset: number; length: number; content: string }[] = [];
	const descriptors = new Map<string, string>();
	const entries = yarn ? data : data.importers ? object(data.importers) : { '.': data };
	for (const [key, value] of Object.entries(entries)) {
		const entry = object(value);
		const locator = String(entry.resolution ?? '');
		if (yarn && !locator.includes('@workspace:')) continue;
		const directory = resolve(root, yarn ? locator.split('@workspace:')[1] ?? '' : key);
		if (directory === undefined) continue;
		const change = changes.get(directory);
		if (!change) continue;
		for (const pin of change.pins) {
			const section = yarn && pin.section === 'devDependencies' ? 'dependencies' : pin.section;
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
	if (descriptors.size) {
		if (!isMap(doc.contents)) return;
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
): string | undefined {
	try {
		const changes = changesFor(edits);
		if (!changes || !source.trim()) return;
		const root = parentDirectory(path);
		if (path.endsWith('yarn.lock') && /^# yarn lockfile v1\s*$/m.test(source)) {
			return classicWorkspace(source, root, changes, files);
		}
		if (path.endsWith('pnpm-lock.yaml') || path.endsWith('yarn.lock')) {
			return workspaceLock(source, root, changes, path.endsWith('yarn.lock'));
		}
		return jsonLock(source, root, changes, path.endsWith('bun.lock'));
	} catch {
		return undefined;
	}
}
