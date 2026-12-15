import { expect, test } from 'bun:test';
import type { PublicationRow, } from '@/server/views/publications.ts';
import { platformParents, publicationGroups } from '@/server/views/publications.ts';

function npm(npmName: string, version = '1.0.0', outcome: PublicationRow['outcome'] = 'waiting'): PublicationRow {
	return { npmName, label: npmName, href: undefined, required: true, version, outcome };
}

test('platform summaries group matching npm versions regardless of publication order', () => {
	const parent = npm('@tools/cli');
	const platform = npm('@tools/cli-linux-loong64-musl');
	const failed = npm('@tools/cli-win32-arm64', '1.0.0', 'failed');
	const unrelated = [
		npm('@other/cli'),
		npm('@tools/cli-linux-x64', '2.0.0'),
		npm('@tools/cli-utils'),
		npm('standalone-linux-arm64'),
	];
	const groups = publicationGroups([platform, parent, ...unrelated, failed]);
	expect(groups.map(group => group.row)).toEqual([parent, ...unrelated]);
	expect(groups[0]?.variants).toEqual([platform, failed]);
	expect([...(groups[0]?.counts ?? [])]).toEqual([['waiting', 1], ['failed', 1]]);
});

test('generated dependencies identify custom binary names without grouping a separate shim', () => {
	const pkg = (name: string, dependencies: string[]) => ({
		manager: 'npm' as const,
		name,
		generated: true,
		dependencies,
	});
	const parents = platformParents([
		pkg('cli', ['native-one', 'native-two']),
		pkg('native-one', []),
		pkg('native-two', []),
		pkg('shim', ['cli']),
	]);
	const rows = ['cli', 'native-one', 'native-two', 'shim'].map(name => npm(name));
	const groups = publicationGroups(rows, parents);
	expect(groups.map(group => group.row.label)).toEqual(['cli', 'shim']);
	expect(groups[0]?.variants.map(row => row.label)).toEqual(['native-one', 'native-two']);
});
