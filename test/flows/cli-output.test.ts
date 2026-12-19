import { expect, test } from 'bun:test';
import { createOutput } from '@kjanat/dreamcli';
import { changes, notice, table } from '@/cli/render/look.ts';

function terminal(columns: number, isTTY = true) {
	const chunks: string[] = [];
	const out = createOutput({
		isTTY,
		color: isTTY,
		terminalSize: { columns, rows: 24 },
		stdout: chunk => {
			chunks.push(chunk);
		},
	});
	return { out, read: () => chunks.join('') };
}

test('wide tables switch to labelled rows when the terminal cannot fit all columns', () => {
	const narrow = terminal(24);
	const wide = terminal(80);
	const rows = [{ package: narrow.out.color.bold('工具'), manifest: 'packages/widget/Cargo.toml' }];
	table(narrow.out, rows);
	table(wide.out, rows);
	notice(narrow.out, 'attention', 'Review the moving workflow references before merging.');
	const text = Bun.stripANSI(narrow.read());
	expect(text.split('\n').every(row => Bun.stringWidth(row) <= 24)).toBe(true);
	expect(text.replaceAll(/\s/g, '')).toContain('package工具manifestpackages/widget/Cargo.toml');
	expect(Bun.stripANSI(wide.read())).toContain('package  manifest');
});

test('piped previews keep paths intact and only show file contents on request', () => {
	const { out, read } = terminal(12, false);
	const edits = [
		{ path: 'package.json', before: 'old', after: 'updated' },
		{ path: 'new.yml', before: '', after: 'added' },
	];
	changes(out, edits, false);
	expect(read()).toBe('\nChanges\n~ package.json\n+ new.yml\n');
	changes(out, edits, true);
	expect(read()).toContain('Current:\nold\nProposed:\nupdated');
});
