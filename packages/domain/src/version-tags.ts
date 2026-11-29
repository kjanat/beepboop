import { Result } from 'effect';
import { goreleaserConfig, npmTargets } from '@/domain/catalog.ts';
import type { Inventory } from '@/domain/inventory.ts';
import { publishable } from '@/domain/package-publication.ts';
import { compareVersions } from '@/domain/semver.ts';
import { parseSemVer } from '@/domain/version.ts';
import { parentDirectory } from '@/kernel/path/relative-path.ts';

export const majorSuffix = /^v(?:[2-9]|[1-9][0-9]+)$/;

export function tagSource(prefix: string): string {
	return `tags:${prefix}`;
}
export function tagPrefix(source: string): string | undefined {
	return source.startsWith('tags:') ? source.slice('tags:'.length) : undefined;
}
export type VersionSource =
	| { readonly kind: 'tags'; readonly prefix: string }
	| { readonly kind: 'file'; readonly file: string; readonly key: string | undefined };
export function parseVersionSource(source: string): VersionSource {
	const prefix = tagPrefix(source);
	if (prefix !== undefined) return { kind: 'tags', prefix };
	const [file = '', key] = source.split('#');
	return { kind: 'file', file, key };
}
export function latestTag(
	tags: readonly string[],
	prefix: string,
	accept: (version: string) => boolean = () => true,
): string | undefined {
	return tags.flatMap(tag => {
		if (!tag.startsWith(prefix)) return [];
		const version = tag.slice(prefix.length);
		const parsed = parseSemVer(version);
		return Result.isSuccess(parsed) && accept(version) ? [parsed.success] : [];
	}).sort(compareVersions).at(-1);
}
export function latestReleaseTag(tags: readonly string[], prefix: string): string | undefined {
	// The release writes the configured prefix followed by a bare version.
	return latestTag(tags, prefix, version => !version.startsWith('v'));
}
export function tagQueries(paths: readonly string[]): string[] {
	const prefixes = new Set<string>();
	for (const path of paths) {
		if (goreleaserConfig.test(path) || npmTargets.test(path)) prefixes.add('');
		if (path !== 'go.mod' && !path.endsWith('/go.mod')) continue;
		const dir = parentDirectory(path);
		prefixes.add(dir ? `${dir}/` : '');
		if (majorSuffix.test(dir.slice(dir.lastIndexOf('/') + 1))) {
			const parent = parentDirectory(dir);
			prefixes.add(parent ? `${parent}/` : '');
		}
	}
	return [...prefixes]
		.filter(prefix => ![...prefixes].some(other => other !== prefix && prefix.startsWith(other)))
		.sort();
}
export function versionsInFiles(inventory: Inventory): boolean {
	return inventory.packages.some(p => publishable(p) && tagPrefix(p.versionSource) === undefined);
}
