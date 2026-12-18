import { re2 } from '@/kernel/text/re2.ts';
export function slug(value: string): string {
	return value.toLowerCase().replace(re2(/[^a-z0-9]+/g), '-').replace(re2(/^-+|-+$/g), '');
}
export function unusedName(first: string, next: (index: number) => string, taken: (name: string) => boolean): string {
	let name = first;
	for (let index = 2; taken(name); index++) name = next(index);
	return name;
}
