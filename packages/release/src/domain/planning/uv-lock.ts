import { object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import type { Edit } from '@/domain/inventory.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { parentDirectory, walkRelative } from '@/kernel/path/relative-path.ts';
import { re2, splitFields } from '@/kernel/text/re2.ts';

const normalized = (name: string) => name.toLowerCase().replace(re2(/[-_.]+/g), '-');

// uv serializes PEP 440 versions canonically, including SemVer spellings such as 1.0.0-rc.1.
const pep440 = re2(
	String.raw`^v?(?:(\d+)!)?(\d+(?:\.\d+)*)`
		+ String.raw`(?:[-_.]?(a|alpha|b|beta|c|rc|pre|preview)[-_.]?(\d*))?`
		+ String.raw`(?:-(\d+)|[-_.]?(?:post|rev|r)[-_.]?(\d*))?`
		+ String.raw`(?:[-_.]?dev[-_.]?(\d*))?(?:\+([a-z0-9]+(?:[-_.][a-z0-9]+)*))?$`,
);
function uvVersion(value: unknown, compare = false) {
	if (typeof value !== 'string') return;
	const match = pep440.exec(value.trim().toLowerCase());
	if (!match) return;
	const [, epoch, release, pre, serial, implicitPost, post, dev, local] = match;
	if (!release) return;
	const number = (part = '') => part.replace(re2(/^0+/), '') || '0';
	const parts = release.split('.').map(number);
	// PEP 440 pads the shorter release tuple with zeros for comparison only.
	if (compare) { while (parts.length > 1 && parts.at(-1) === '0') parts.pop(); }
	let result = (number(epoch) === '0' ? '' : `${number(epoch)}!`) + parts.join('.');
	if (pre) result += (pre.startsWith('a') ? 'a' : pre.startsWith('b') ? 'b' : 'rc') + number(serial);
	if (implicitPost !== undefined || post !== undefined) result += `.post${number(implicitPost ?? post)}`;
	if (dev !== undefined) result += `.dev${number(dev)}`;
	if (local) {
		result += `+${
			splitFields(local, re2(/[-_.]/)).map(part => re2(/^\d+$/).test(part) ? number(part) : part).join('.')
		}`;
	}
	return result;
}

export function updateUvLock(path: string, source: string, edits: readonly Edit[]) {
	const changes = new Map<string, { name: string; old: string; next: string }>();
	for (const edit of edits) {
		if (!re2(/(?:^|\/)pyproject\.toml$/).test(edit.path)) continue;
		const before = tomlTable(edit.before), after = tomlTable(edit.after);
		const project = object(before?.project), version = object(after?.project).version;
		const old = uvVersion(project.version, true), next = uvVersion(version);
		if (
			typeof project.name !== 'string' || !old || !next
			|| !structurallyEqual({ ...before, project: { ...project, version } }, after)
		) return;
		changes.set(parentDirectory(edit.path), { name: normalized(project.name), old, next });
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
		if (uvVersion(entry.version, true) !== change.old) return;
		versions.set(change.name, change.next);
	}
	// uv disambiguates a dependency with both a version and a source when several resolutions coexist.
	function update(value: unknown) {
		const entry = object(value), change = changeFor(entry);
		if (change && versions.has(change.name) && uvVersion(entry.version, true) === change.old) {
			entry.version = change.next;
		}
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
			? block.replace(re2(/^(version\s*=\s*["'])[^"'\r\n]+(["'])/m), (_, start, end) => start + change.next + end)
			: block;
		return updated.replace(re2(/\{[^{}\n]*source\s*=\s*\{[^{}\n]*\}[^{}\n]*\}/g), inline => {
			if (!inline.includes('version')) return inline;
			const dependency = object(tomlTable(`dep = ${inline}`)?.dep);
			const target = changeFor(dependency);
			return target && uvVersion(dependency.version, true) === target.old
				? inline.replace(re2(/(\bversion\s*=\s*["'])[^"']+(["'])/), (_, start, end) => start + target.next + end)
				: inline;
		});
	}).join('');
	return structurallyEqual(tomlTable(next), lock) ? next : undefined;
}
