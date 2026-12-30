import { re2, splitFields } from '@/kernel/text/re2.ts';
export function hasPathSegment(path: string, segments: readonly string[]): boolean {
	return splitFields(path, re2(/[\\/]/)).some(part => segments.includes(part));
}

export function unsafeRelativePath(path: string, segments: readonly string[]): boolean {
	return re2(/^[\\/]|^[A-Za-z]:/).test(path) || hasPathSegment(path, segments);
}

// Reject absolute paths, backslashes, NUL and empty, dot, parent or .git segments.
// An explicit character class also works in JSON Schema, which has no regex flags.
export const invalidRepositoryPathPattern = /^[A-Za-z]:|[\\\0]|(?:^|\/)(?:\.{0,2}|\.[gG][iI][tT])(?:\/|$)/;

export function repositoryRelativePath(path: string): boolean {
	return !re2(invalidRepositoryPathPattern).test(path);
}

export function parentDirectory(path: string): string {
	return path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '';
}

export function walkRelative(base: string, relative: string): { path: string; escaped: boolean } {
	const parts = base ? base.split('/') : [];
	let escaped = false;
	for (const part of relative.split('/')) {
		if (!part || part === '.') continue;
		if (part !== '..') parts.push(part);
		else if (!parts.pop()) escaped = true;
	}
	return { path: parts.join('/'), escaped };
}
