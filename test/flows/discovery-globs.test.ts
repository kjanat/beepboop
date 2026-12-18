import { expect, test } from 'bun:test';
import { matchesPackageGlob, matchesPathGlob } from '@/discovery/domain/globs.ts';

test('workspace paths require a double star to cross directories, package selectors span scopes', () => {
	expect(matchesPathGlob('packages/*', 'packages/@org/widget')).toBe(false);
	expect(matchesPathGlob('packages/**', 'packages/@org/widget')).toBe(true);
	expect(matchesPackageGlob('*', '@org/widget')).toBe(true);
	expect(matchesPackageGlob('@org/widget-[a-c]?', '@org/widget-b2')).toBe(true);
	expect(matchesPackageGlob('@org/widget-[a-c]?', '@org/widget-d2')).toBe(false);
});

test('literal punctuation and malformed selector classes only match their literal text', () => {
	expect(matchesPathGlob('pkg.+/*', 'pkgX/README')).toBe(false);
	expect(matchesPathGlob('pkg.+/*', 'pkg.+/README')).toBe(true);
	expect(matchesPackageGlob('x[:a]', 'xa')).toBe(true);
	expect(matchesPackageGlob('[[:alpha:]]', 'a')).toBe(false);
	expect(matchesPackageGlob('[[:alpha:]]', '[[:alpha:]]')).toBe(true);
	expect(matchesPackageGlob('lib[]]', 'lib]')).toBe(false);
	expect(matchesPackageGlob('lib[]]', 'lib[]]')).toBe(true);
	expect(matchesPackageGlob('lib[', 'lib[')).toBe(true);
	expect(matchesPackageGlob('lib[', 'lib')).toBe(false);
});
