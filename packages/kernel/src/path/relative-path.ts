import { re2, splitFields } from '@/kernel/text/re2.ts';
export function hasPathSegment(path: string, segments: readonly string[]): boolean {
	return splitFields(path, re2(/[\\/]/)).some(part => segments.includes(part));
}

export function unsafeRelativePath(path: string, segments: readonly string[]): boolean {
	return re2(/^[\\/]|^[A-Za-z]:/).test(path) || hasPathSegment(path, segments);
}

export function repositoryRelativePath(path: string): boolean {
	return path.length > 0 && !re2(/^\/|^[A-Za-z]:|[\\\0]/).test(path)
		&& path.split('/').every(part => part !== '' && part !== '.' && part !== '..' && part.toLowerCase() !== '.git');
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
