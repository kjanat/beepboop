import { walkRelative } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';

export function within(directory: string, change: string): string {
	if (change.startsWith('/') || change.includes('$')) return directory;
	return walkRelative(directory, change).path;
}

export function escapeRegExp(value: string): string {
	return value.replace(re2(/[.*+?^${}()|[\]\\]/g), '\\$&');
}
