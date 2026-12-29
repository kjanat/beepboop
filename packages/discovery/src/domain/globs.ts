import { escapeRegExp } from '@/kernel/text/patterns.ts';
import { re2 } from '@/kernel/text/re2.ts';

export function matchesPathGlob(pattern: string, path: string): boolean {
	if (!pattern.includes('*')) return pattern === path;
	const expression = pattern.split('**').map(part => part.split('*').map(escapeRegExp).join('[^/]*')).join('.*');
	return re2(`^${expression}$`).test(path);
}

export function matchesPackageGlob(pattern: string, name: string): boolean {
	if (!re2(/[*?[\]]/).test(pattern) || pattern.includes('[]') || re2(/\[[^\]]*\[:[a-z]+:\]/).test(pattern)) {
		return pattern === name;
	}
	const source = [...pattern].map(character =>
		character === '*'
			? '.*'
			: character === '?'
			? '.'
			: character === '[' || character === ']'
			? character
			: escapeRegExp(character)
	).join('');
	try {
		return re2(`^${source}$`).test(name);
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		return pattern === name;
	}
}
