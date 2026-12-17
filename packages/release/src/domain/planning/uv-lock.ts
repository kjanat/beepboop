import { object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import type { Edit } from '@/domain/inventory.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';

const normalized = (name: string) => name.toLowerCase().replace(/[-_.]+/g, '-');
export function updateUvLock(path: string, source: string, edits: readonly Edit[]) {
	const changes = new Map<string, { name: string; old: string; next: string }>();
	for (const edit of edits) {
		if (!/(?:^|\/)pyproject\.toml$/.test(edit.path)) continue;
		const before = tomlTable(edit.before), after = tomlTable(edit.after);
		const project = object(before?.project), next = object(after?.project).version;
		if (
			typeof project.name !== 'string' || typeof project.version !== 'string' || typeof next !== 'string'
			|| !structurallyEqual({ ...before, project: { ...project, version: next } }, after)
		) return;
		changes.set(parentDirectory(edit.path), { name: normalized(project.name), old: project.version, next });
	}
	const lock = tomlTable(source);
	if (!lock || !Array.isArray(lock.package)) return;
	const root = parentDirectory(path);
	function changeFor(entry: Record<string, unknown>) {
		const origin = object(entry.source);
		const local = origin.editable ?? origin.virtual ?? origin.directory;
		if (typeof local !== 'string' || typeof entry.name !== 'string') return;
		const resolved = walkRelative(root, local);
		const change = changes.get(resolved.path);
		return !resolved.escaped && change?.name === normalized(entry.name) ? change : undefined;
	}
	const versions = new Map<string, string>();
	for (const value of lock.package) {
		const entry = object(value), change = changeFor(entry);
		if (!change) continue;
		if (entry.version !== change.old) return;
		versions.set(change.name, change.next);
	}
	// uv disambiguates a dependency with both a version and a source when several resolutions coexist.
	function update(value: unknown) {
		const entry = object(value), change = changeFor(entry);
		if (change && versions.has(change.name) && entry.version === change.old) entry.version = change.next;
		return entry;
	}
	for (const [i, value] of lock.package.entries()) {
		const entry = update(value);
		lock.package[i] = entry;
		for (const deps of [
			entry.dependencies,
			...Object.values(object(entry['optional-dependencies'])),
			...Object.values(object(entry['dev-dependencies'])),
		]) {
			if (Array.isArray(deps)) { for (const [j, dep] of deps.entries()) deps[j] = update(dep); }
		}
	}
	const versionsList = lock.package;
	let index = 0;
	const next = source.split(/(?=^\[\[package\]\][ \t]*\r?$)/m).map(block => {
		if (!block.startsWith('[[package]]')) return block;
		const entry = object(versionsList[index++]);
		const change = changeFor(entry);
		const updated = change
			? block.replace(/^(version\s*=\s*["'])[^"'\r\n]+(["'])/m, (_, start, end) => start + change.next + end)
			: block;
		return updated.replace(/\{[^{}\n]*source\s*=\s*\{[^{}\n]*\}[^{}\n]*\}/g, inline => {
			if (!inline.includes('version')) return inline;
			const dependency = object(tomlTable(`dep = ${inline}`)?.dep);
			const target = changeFor(dependency);
			return target && dependency.version === target.old
				? inline.replace(/(\bversion\s*=\s*["'])[^"']+(["'])/, (_, start, end) => start + target.next + end)
				: inline;
		});
	}).join('');
	return structurallyEqual(tomlTable(next), lock) ? next : undefined;
}
