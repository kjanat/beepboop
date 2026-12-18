import { RE2 } from '@kjanat/re2-wasm';
import { escapeRegExp } from '@/kernel/text/patterns.ts';

const compiled = new Map<string, RE2>();

function matches(source: string, value: string): boolean {
	let pattern = compiled.get(source);
	if (!pattern) {
		pattern = new RE2(`^${source}$`, 'u');
		if (compiled.size >= 128) compiled.clear();
		compiled.set(source, pattern);
	}
	return pattern.test(value);
}

export function matchesPathGlob(pattern: string, path: string): boolean {
	if (!pattern.includes('*')) return pattern === path;
	const expression = pattern.split('**').map(part => part.split('*').map(escapeRegExp).join('[^/]*')).join('.*');
	return matches(expression, path);
}

export function matchesPackageGlob(pattern: string, name: string): boolean {
	if (!/[*?[\]]/.test(pattern)) return pattern === name;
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
		return matches(source, name);
	} catch (error) {
		if (!(error instanceof SyntaxError)) throw error;
		return pattern === name;
	}
}
