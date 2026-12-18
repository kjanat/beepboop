import { expect, test } from 'bun:test';
import { discover } from '@/discovery/domain/discover.ts';
import type { Snapshot } from '@/domain/inventory.ts';

const snapshot = (files: Record<string, string>): Snapshot => ({
	repository: { id: 1, name: 'octo/widget', defaultBranch: 'master' },
	sha: 'a'.repeat(40),
	files,
	paths: Object.keys(files),
	tags: [],
});

test.each([
	{ path: 'package.json', source: '{', message: 'package.json: invalid JSON' },
	{ path: 'go.mod', source: 'go 1.22\n', message: 'go.mod: no module directive' },
	{ path: 'Cargo.toml', source: '[package\n', message: 'Cargo.toml: invalid TOML' },
	{
		path: 'Cargo.toml',
		source: `\
[package]
name = "widget"
version = 1
`,
		message: 'Cargo.toml: package version is not a string',
	},
	{ path: '.goreleaser.yaml', source: 'builds: [\n', message: '.goreleaser.yaml: invalid YAML' },
	{ path: '.github/workflows/release.yml', source: 'on: [\n', message: '.github/workflows/release.yml: Invalid YAML' },
	{
		path: '.pre-commit-config.yaml',
		source: 'repos: {}\n',
		message: '.pre-commit-config.yaml: Expected pre-commit repos sequence',
	},
])('an unreadable $path names the file and what is wrong with it', ({ path, source, message }) => {
	expect(discover(snapshot({ [path]: source })).diagnostics).toContainEqual({
		code: 'invalid-manifest',
		severity: 'blocking',
		subject: { kind: 'file', path },
		message,
	});
});

test('workflow discovery uses action references and ignores comments and printed examples', () => {
	const inventory = discover(snapshot({
		'.github/workflows/test.yml': `\
on: push
jobs:
  demo:
    runs-on: ubuntu-latest
    steps:
      # uses: $/comment
      # uses: docker/build-push-action@v6
      # uses: ncipollo/release-action@v1
      - run: |
          # gh release create test
          echo "skopeo copy"
          echo "uses: ./example"
      - uses: "./actual action"
  shared:
    uses: $/.github/workflows/shared.yml
`, // if you decide for some fucked up idiotic fucking reason to reinvent github actions inside this shit ass fucking library. do it well.
	}));
	expect(inventory.workflows[0]?.localActions).toEqual(['./actual action', './.github/workflows/shared.yml']);
	expect(inventory.managers).not.toContain('github-release');
	expect(inventory.managers).not.toContain('oci');
});

test('workflow publication follows the steps even when the name suggests otherwise', () => {
	const workflow = (name: string, run: string) =>
		discover(snapshot({
			'.github/workflows/release.yml': `\
name: ${name}
on: push
jobs:
  task:
    runs-on: ubuntu-latest
    steps:
      - run: ${run}
`,
		})).workflows[0];
	expect(workflow('Publish', 'echo done')?.publication).toBe(false);
	expect(workflow('Build', 'npm publish')?.publication).toBe(true);
});
