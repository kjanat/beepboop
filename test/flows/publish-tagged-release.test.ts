import { afterEach, beforeEach, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(
	new URL('../../packages/actions/actions/publish-tagged-release/publish.sh', import.meta.url),
);
const create = ['test/demo', 'test-app-token', 'release', 'create', '--verify-tag', '--title'];
const tag = 'v1.2.3';
const notesFromStdin = ['--notes-file', '-', '--'];
let directory: string;

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'beepboop-tagged-release-'));
	writeFileSync(
		join(directory, 'gh'),
		`\
#!/usr/bin/env bash
if [[ -n $REJECT_CREATE ]]; then exec >>gh-calls; fi
printf "%s\\n" "$GH_REPO" "$GH_TOKEN" "$@"
if [[ -n $REJECT_CREATE && $1 == release && $2 == create ]]; then
  echo "$REJECT_CREATE" >&2
  exit 1
fi
for arg in "$@"; do
  if [[ $arg == --notes-file ]]; then cat; break; fi
done
`,
		{ mode: 0o700 },
	);
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

function publish(env: Record<string, string> = {}) {
	return Bun.spawnSync(['bash', script], {
		cwd: directory,
		env: {
			PATH: `${directory}:${process.env.PATH}`,
			GH_REPO: 'test/demo',
			GH_TOKEN: 'test-app-token',
			GITHUB_REF_TYPE: 'tag',
			GITHUB_REF_NAME: tag,
			...env,
		},
	});
}

function expectCreated(env: Record<string, string>, ...args: string[]) {
	const result = publish(env);
	expect(result.exitCode, result.stderr.toString()).toBe(0);
	expect(result.stderr.toString()).toBe('');
	expect(result.stdout.toString()).toBe([...create, ...args, ''].join('\n'));
}

test('publishes only the exact changelog section and passes each downloaded asset as one argument', () => {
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
	writeFileSync(join(directory, 'CHANGELOG.md'), changelog.replaceAll('\n', '\r\n'));
	mkdirSync(join(directory, 'build'));
	const assets = ['build/first binary.tgz', 'build/sha256sum.txt'];
	for (const file of assets) writeFileSync(join(directory, file), '');
	const env = { RELEASE_CHANGELOG: 'CHANGELOG.md', RELEASE_ASSET_DIRECTORY: 'build' };
	expectCreated(env, tag, ...notesFromStdin, tag, ...assets, notes);
});

test.each([
	['tool-v1.2.3', '1.2.3'],
	['v1.2.3', '1.2.3'],
	['tool@1.2.3', '1.2.3'],
	['tool-v1.2.3-preview.1', '1.2.3-preview.1'],
])('publishes the changelog section of the version in %s', (GITHUB_REF_NAME, version) => {
	writeFileSync(
		join(directory, 'CHANGELOG.md'),
		`\
## [11.2.3] - 2026-12-30
Another version.
## [${version}] - 2026-12-29
Change for this release.
## [1.2.2] - 2026-12-28
Earlier change.`,
	);
	const env = { GITHUB_REF_NAME, RELEASE_CHANGELOG: 'CHANGELOG.md' };
	expectCreated(env, GITHUB_REF_NAME, ...notesFromStdin, GITHUB_REF_NAME, 'Change for this release.');
});

test('prefers the changelog section of the tag to that of its version', () => {
	writeFileSync(
		join(directory, 'CHANGELOG.md'),
		`\
## [1.2.3]
Another package.
## [tool-v1.2.3]
Change for this release.`,
	);
	const env = { GITHUB_REF_NAME: 'tool-v1.2.3', RELEASE_CHANGELOG: 'CHANGELOG.md' };
	expectCreated(env, 'tool-v1.2.3', ...notesFromStdin, 'tool-v1.2.3', 'Change for this release.');
});

test('joins the lines of wrapped changelog notes and leaves other blocks alone', () => {
	writeFileSync(
		join(directory, 'CHANGELOG.md'),
		`\
## [v1.2.3]
A paragraph over
two lines.

- An item over
  two lines.
  - A nested item over
    two lines.
    \`\`\`sh
    first
    second
    \`\`\`
- A line that ends with a break\\
  before this one.

| Name | Value |
| ---- | ----- |

    first
    second`,
	);
	expectCreated(
		{ RELEASE_CHANGELOG: 'CHANGELOG.md' },
		tag,
		...notesFromStdin,
		tag,
		`\
A paragraph over two lines.

- An item over two lines.
  - A nested item over two lines.
    \`\`\`sh
    first
    second
    \`\`\`
- A line that ends with a break\\
  before this one.

| Name | Value |
| ---- | ----- |

    first
    second`,
	);
});

test.each([
	['a table without outer pipes', 'Name | Value\n---- | -----\nfoo | bar'],
	['a thematic break', 'First paragraph.\n***\nSecond paragraph.'],
	['indented code right under the heading', '    first\n    second'],
	['indented code right under a subheading', '### Example\n    first\n    second'],
	['a fence inside indented code', 'Example:\n\n    ```\n\nMore text.'],
	['a link title on its own line', '[guide]: https://example.org\n  "Guide title"\nRead the [guide].'],
	['a pre element', '<pre>\nfirst\nsecond\n\n## third\nfourth\n</pre>'],
	['a pre element in indented code', '### Example\n    <pre>\n    first'],
	['a pre element in capitals', '<PRE>\n### Example\nfirst\nsecond\n</PRE>'],
])('publishes %s as written', (_name, notes) => {
	writeFileSync(join(directory, 'CHANGELOG.md'), `## [v1.2.3]\n${notes}\n## [v1.2.2]\nEarlier change.`);
	expectCreated({ RELEASE_CHANGELOG: 'CHANGELOG.md' }, tag, ...notesFromStdin, tag, notes);
});

test('joins wrapped lines again under a subheading that follows a table', () => {
	const table = 'Name | Value\n---- | -----\nfoo | bar\n### Fixed';
	writeFileSync(join(directory, 'CHANGELOG.md'), `## [v1.2.3]\n${table}\nA wrapped\nline.`);
	expectCreated({ RELEASE_CHANGELOG: 'CHANGELOG.md' }, tag, ...notesFromStdin, tag, `${table}\nA wrapped line.`);
});

test('joins wrapped lines under a subheading in a list item', () => {
	const item = '- Item\n  ### Example\n    A wrapped';
	writeFileSync(join(directory, 'CHANGELOG.md'), `## [v1.2.3]\n${item}\n    line.`);
	expectCreated({ RELEASE_CHANGELOG: 'CHANGELOG.md' }, tag, ...notesFromStdin, tag, `${item} line.`);
});

test('finds the section after indented code that starts the file', () => {
	writeFileSync(join(directory, 'CHANGELOG.md'), '    ```\n    Literal text.\n\n## [v1.2.3]\nChange.');
	expectCreated({ RELEASE_CHANGELOG: 'CHANGELOG.md' }, tag, ...notesFromStdin, tag, 'Change.');
});

test('can publish a prerelease with its own title and notes', () => {
	const notes = 'WASI Preview 1 guest.';
	writeFileSync(join(directory, 'release notes.md'), notes + '\n');
	const preview = 'v1.2.3-pre.1';
	const env = {
		GITHUB_REF_NAME: preview,
		RELEASE_TITLE: 'Demo preview',
		RELEASE_PRERELEASE: 'true',
		RELEASE_NOTES_FILE: 'release notes.md',
	};
	expectCreated(env, 'Demo preview', '--prerelease', '--latest=false', ...notesFromStdin, preview, notes);
});

test('can generate GitHub notes without publishing assets', () => {
	expectCreated({}, tag, '--generate-notes', '--', tag);
});

const notesAndAssets = [...notesFromStdin, tag, 'dist/sha256sums.txt', 'dist/tool.tar.gz'];
function releaseFiles(draft: boolean) {
	writeFileSync(join(directory, 'release-notes.txt'), 'Release notes for review.\n');
	mkdirSync(join(directory, 'dist'));
	writeFileSync(join(directory, 'dist/tool.tar.gz'), 'archive bytes');
	writeFileSync(join(directory, 'dist/sha256sums.txt'), 'checksums');
	return {
		RELEASE_DRAFT: String(draft),
		RELEASE_NOTES_FILE: 'release-notes.txt',
		RELEASE_ASSET_DIRECTORY: 'dist',
	};
}

test.each([true, false])('creates a release with notes and assets, draft=%s', draft => {
	const flags = draft ? ['--draft'] : [];
	expectCreated(releaseFiles(draft), tag, ...flags, ...notesAndAssets, 'Release notes for review.');
});

test('an existing release stops the action after one draft create', () => {
	const error = 'a release with the same tag name already exists';
	const result = publish({ ...releaseFiles(true), REJECT_CREATE: error });
	expect(result.exitCode).not.toBe(0);
	expect(result.stderr.toString()).toContain(error);
	const calls = readFileSync(join(directory, 'gh-calls'), 'utf8');
	expect(calls).toBe([...create, tag, '--draft', ...notesAndAssets, ''].join('\n'));
});

test('rejects invalid release inputs before calling GitHub CLI', () => {
	writeFileSync(
		join(directory, 'CHANGELOG.md'),
		`\
## [v1.2.2]
Earlier release.`,
	);
	for (
		const [env, message] of [
			[{ RELEASE_CHANGELOG: 'CHANGELOG.md' }, 'Changelog has no notes'],
			[{ GITHUB_REF_TYPE: 'branch' }, 'requires a tag ref'],
			[{ RELEASE_ASSET_DIRECTORY: 'build' }, 'Expected a release asset directory'],
			[{ GH_TOKEN: '' }, 'Missing Beepboop App token'],
			[{ RELEASE_DRAFT: 'yes' }, 'draft must be true or false'],
			[{ RELEASE_PRERELEASE: 'true', RELEASE_LATEST: 'true' }, 'A prerelease cannot be marked Latest'],
		] as const
	) {
		const result = publish(env);
		expect(result.exitCode).not.toBe(0);
		expect(result.stdout.toString()).toBe('');
		expect(result.stderr.toString()).toContain(message);
	}
});
