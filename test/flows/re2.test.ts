import { expect, test } from 'bun:test';
import { findAll, re2 } from '@/kernel/text/re2.ts';

test('interleaved scans of one compiled expression keep independent cursors', () => {
	const pattern = re2(/(\w+)/g);
	const outer = findAll('one two', pattern);
	expect(outer.next().value?.[1]).toBe('one');
	expect([...findAll('three four', pattern)].map(match => match[1])).toEqual(['three', 'four']);
	expect([...outer].map(match => match[1])).toEqual(['two']);
	expect(pattern.lastIndex).toBe(0);
});

test('empty matches advance over a whole Unicode character and stop at end of input', () => {
	expect([...findAll('a🌍b', re2(/(?:)/g))].map(match => match.index)).toEqual([0, 1, 3, 4]);
});
