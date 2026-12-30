import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { actionOutputs } from '@root/test/support/actions.ts';
import { Effect } from 'effect';
import { changelogNotes, writeChangelogNotes } from '@/actions/changelog-notes.ts';

const tag = 'v1.2.3';
let directory: string;

beforeAll(() => {
	directory = mkdtempSync(join(tmpdir(), 'beepboop-changelog-notes-'));
});
afterAll(() => rmSync(directory, { recursive: true, force: true }));

function environment(changelog: string) {
	const GITHUB_OUTPUT = join(directory, 'output');
	writeFileSync(join(directory, 'CHANGELOG.md'), changelog);
	writeFileSync(GITHUB_OUTPUT, '');
	return {
		RELEASE_CHANGELOG: 'CHANGELOG.md',
		GITHUB_OUTPUT,
		GITHUB_REF_NAME: tag,
		GITHUB_WORKSPACE: directory,
		RUNNER_TEMP: directory,
	};
}

test('writes the notes of the tag to a file for the release', async () => {
	const env = environment('## [v1.2.3]\nChange for\nthis release.\n');
	await Effect.runPromise(writeChangelogNotes(env));
	const { file = '' } = actionOutputs(env.GITHUB_OUTPUT);
	expect(readFileSync(file, 'utf8')).toBe('Change for this release.\n');
});

test('refuses a changelog without notes for the tag', () => {
	const run = Effect.runPromise(writeChangelogNotes(environment('## [v1.2.2]\nEarlier change.')));
	expect(run).rejects.toThrow('Changelog has no notes for v1.2.3.');
});

test('refuses a changelog together with a notes file', () => {
	const env = { ...environment('## [v1.2.3]\nChange.'), RELEASE_NOTES_FILE: 'notes.md' };
	expect(Effect.runPromise(writeChangelogNotes(env))).rejects.toThrow('Set changelog or notes-file, not both.');
});

test('takes only the section of the tag from a changelog with Windows line endings', () => {
	const notes = `
### Changed
Change for this release.
\`\`\`markdown
## [example]
\`\`\`
Notes after the fenced example.`;
	const changelog = `\
# Changelog

## [v1x2x3]
Do not match a similar tag.

## [v1.2.3] — 2026-11-23
${notes}

## [v1.2.2]
Earlier change.`;
	expect(changelogNotes(changelog.replaceAll('\n', '\r\n'), tag)).toBe(notes);
});

test.each([
	['tool-v1.2.3', '1.2.3'],
	['v1.2.3', '1.2.3'],
	['tool@1.2.3', '1.2.3'],
	['tool-v1.2.3-preview.1', '1.2.3-preview.1'],
])('finds the section of the version in %s', (name, version) => {
	const changelog = `\
## [11.2.3] - 2026-12-30
Another version.
## [${version}] - 2026-12-29
Change for this release.
## [1.2.2] - 2026-12-28
Earlier change.`;
	expect(changelogNotes(changelog, name)).toBe('Change for this release.');
});

test('prefers the section of the tag to that of its version', () => {
	const changelog = '## [1.2.3]\nAnother package.\n## [tool-v1.2.3]\nChange for this release.';
	expect(changelogNotes(changelog, 'tool-v1.2.3')).toBe('Change for this release.');
});

test('finds the section after indented code that starts the file', () => {
	expect(changelogNotes('    ```\n    Literal text.\n\n## [v1.2.3]\nChange.', tag)).toBe('Change.');
});

const notesOf = (notes: string) => changelogNotes(`## [v1.2.3]\n${notes}\n## [v1.2.2]\nEarlier change.`, tag);

test.each([
	['a paragraph', 'A wrapped\nline.', 'A wrapped line.'],
	['a list item', '- A wrapped\n  item.\n- Another\nitem.', '- A wrapped item.\n- Another item.'],
	['a nested list item', '- Item\n  - A nested\n    item.', '- Item\n  - A nested item.'],
	[
		'text after a pre element that ends on its own line',
		'Example: <pre>\nfirst\n\n</pre>\n\nA wrapped\nline.',
		'Example: <pre>\nfirst\n\n</pre>\n\nA wrapped line.',
	],
	[
		'text after a quote with a pre element without an end',
		'> Example: <pre>\n> first\n\nA wrapped\nline.',
		'> Example: <pre>\n> first\n\nA wrapped line.',
	],
	[
		'text after a pre element inside another element',
		'<details>\n<pre>\nfirst\n\nsecond\nthird</pre>\n</details>\n\nA wrapped\nline.',
		'<details>\n<pre>\nfirst\n\nsecond\nthird</pre>\n</details>\n\nA wrapped line.',
	],
	[
		'text after a pre element in its own block',
		'<pre>\nfirst\n</pre>\n\nA wrapped\nline.',
		'<pre>\nfirst\n</pre>\n\nA wrapped line.',
	],
	[
		'the text around a pre element',
		'A wrapped\nline <pre>\nfirst\nsecond</pre> and\nmore.',
		'A wrapped line <pre>\nfirst\nsecond</pre> and more.',
	],
	['a quote', '> A wrapped\n> quote.', '> A wrapped quote.'],
	['an alert', '> [!NOTE]\n> A wrapped\n> alert.', '> [!NOTE]\n> A wrapped alert.'],
	[
		'a paragraph after a table',
		'A | B\n-- | --\n1 | 2\n### Fixed\nA wrapped\nline.',
		'A | B\n-- | --\n1 | 2\n### Fixed\nA wrapped line.',
	],
	[
		'a paragraph under a heading in a list item',
		'- Item\n  ### Example\n    A wrapped\n    line.',
		'- Item\n  ### Example\n    A wrapped line.',
	],
	[
		'bold text and links',
		'A **bold\nword** and [a\nlink](https://example.org)\nto it.',
		'A **bold word** and [a link](https://example.org) to it.',
	],
	[
		'a paragraph with an open bracket before a link',
		'[see https://example.org\nfor more.',
		'[see https://example.org for more.',
	],
])('puts %s on one line', (_name, notes, expected) => {
	expect(notesOf(notes)).toBe(expected);
});

test.each([
	['a line break with a backslash', 'First line\\\nsecond line.'],
	['a line break with two spaces', 'First line  \nsecond line.'],
	['a table', '| Name | Value |\n| ---- | ----- |\n| foo  | bar   |'],
	['a table without outer pipes', 'Name | Value\n---- | -----\nfoo | bar'],
	['a thematic break', 'First paragraph.\n***\nSecond paragraph.'],
	['fenced code in a list item', '- Item\n  ```sh\n  first\n  second\n  ```'],
	['indented code', '    first\n    second'],
	['indented code under a heading', '### Example\n    first\n    second'],
	['indented code under a heading in a list item', '- Item\n  ### Example\n      first\n      second'],
	['a fence inside indented code', 'Example:\n\n    ```\n\nMore text.'],
	['a link title on its own line', '[guide]: https://example.org\n  "Guide title"\nRead the [guide].'],
	['a pre element', '<pre>\nfirst\nsecond\n\n## third\nfourth\n</pre>'],
	['a pre element in capitals', '<PRE>\n### Example\nfirst\nsecond\n</PRE>'],
	['a pre element in indented code', '### Example\n    <pre>\n    first'],
	['a pre element after other text', '<b>Example:</b> <pre>\nfirst\nsecond</pre>'],
	['a pre element in a paragraph without an end', 'Example: <pre>\nfirst\nsecond'],
	['a pre element with a blank line after other text', 'Example: <pre>\nfirst\n\nsecond\nthird</pre>'],
	['a pre element that contains a tag with a similar name', 'Example: <pre>\nfirst</prefix>\nsecond</pre>'],
	['a second pre element on the same line', '<pre>first</pre> <pre>second\n\nthird\nfourth</pre>'],
	['a pre element with its end tag in an attribute', 'Example: <pre title="</pre>">\nfirst\nsecond</pre>'],
	['a self-closed pre element', 'Example: <pre/>\nfirst'],
	['a textarea element after other text', 'Example: <textarea>\nfirst\nsecond</textarea>'],
	['a textarea element', '<textarea>\n### Example\nfirst\nsecond\n</textarea>'],
])('publishes %s as written', (_name, notes) => {
	expect(notesOf(notes)).toBe(notes);
});
