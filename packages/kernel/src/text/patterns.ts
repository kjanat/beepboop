import { walkRelative } from '@/kernel/path/relative-path.ts';

export function within(directory: string, change: string): string {
	if (change.startsWith('/') || change.includes('$')) return directory;
	return walkRelative(directory, change).path;
}

export function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
