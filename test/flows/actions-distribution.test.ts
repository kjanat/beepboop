import { expect, test } from 'bun:test';
import { chmodSync, cpSync, mkdirSync, mkdtempDisposableSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitAll, gitOutput, materialize } from '@root/test/support/actions.ts';
import { Effect, Exit } from 'effect';
import { git } from '@/host/git.ts';
import { publishDistribution } from '@/tooling/actions/distribute.ts';
import { releaseLevel } from '@/tooling/actions/release.ts';

const begin = `\
name: Begin
description: Example $/packages/actions/actions/token
# $/packages/actions/actions/token
inputs:
  stream:
    default: main
runs:
  using: composite
  steps:
    - uses: $/actions/deps/bun
    - uses: $/actions/token
    - shell: bash
      run: echo $/packages/actions/actions/token
`;
const token = `\
runs:
  using: composite
  steps:
    - uses: $/actions/deps/bun
`;
const manifests = {
	'actions/begin/action.yml': begin,
	'actions/token/action.yaml': token,
	'actions/deps/bun/action.yml': `\
runs:
  using: composite
  steps: []
`,
	'actions/publish-refs/README.md': 'The source tree names $/packages/actions/actions/token.\n',
	'actions/token/my-action.yml': 'uses: $/packages/actions/actions/deps/bun\n',
};
const moving = (text: string) => text.replaceAll('$/actions/', '$/packages/actions/actions/');
const branch = 'refs/heads/actions';

function checkout(origin: string, files: Record<string, string>) {
	const { dir, sha } = materialize({ 'README.md': 'one\n', ...files });
	gitOutput(dir, ['init', '--bare', '-q', origin]);
	gitOutput(dir, ['remote', 'add', 'origin', origin]);
	return {
		dir,
		sha,
		published: () => gitOutput(origin, ['rev-parse', branch]),
		[Symbol.dispose]() {
			rmSync(dir, { recursive: true, force: true });
		},
	};
}

test('distribution reproduces the published actions tree from packages/actions and moves it on change', async () => {
	using work = mkdtempDisposableSync(join(tmpdir(), 'beepboop-actions-'));
	using repo = checkout(join(work.path, 'origin'), manifests);
	const { dir } = repo;
	const bundles = join(work.path, 'bundles');
	mkdirSync(join(bundles, 'shared'), { recursive: true });
	writeFileSync(join(bundles, 'client.ts'), 'import "./shared/client.js";\n');
	writeFileSync(join(bundles, 'shared/client.js'), 'console.log("client");\n');
	writeFileSync(join(bundles, 'shared/data.json'), '{"value":1}\n');
	writeFileSync(join(bundles, 'generate-winget.ts'), '#!/usr/bin/env bun\nconsole.log(1);\n', { mode: 0o755 });

	chmodSync(join(dir, 'actions/token/action.yaml'), 0o755);
	const source = commitAll(dir, 'Make the token manifest executable');
	cpSync(bundles, join(dir, 'actions/runtime'), { recursive: true });
	const legacy = commitAll(dir, 'Publish Actions');
	gitOutput(dir, ['push', '-q', 'origin', `${legacy}:${branch}`]);
	gitOutput(dir, ['checkout', '--detach', source]);

	mkdirSync(join(dir, 'packages/actions'), { recursive: true });
	gitOutput(dir, ['mv', 'actions', 'packages/actions/actions']);
	const manifest = join(dir, 'packages/actions/actions/begin/action.yml');
	writeFileSync(manifest, moving(begin));
	writeFileSync(join(dir, 'packages/actions/actions/token/action.yaml'), moving(token));
	const moved = commitAll(dir, 'Move actions into packages/actions');
	const publish = (sha: string) => publishDistribution(dir, sha, bundles);
	expect(await Effect.runPromise(publish(moved))).toEqual({ _tag: 'Unchanged', commit: legacy });
	expect(repo.published()).toBe(legacy);

	const versioned = begin.replace('inputs:\n', 'inputs:\n  version:\n    default: ""\n');
	writeFileSync(manifest, moving(versioned));
	const changed = commitAll(dir, 'Add a version input');
	const published = await Effect.runPromise(publish(changed));
	const commit = repo.published();
	expect(published).toEqual({ _tag: 'Published', commit });
	expect(gitOutput(dir, ['show', '-s', '--format=%P', commit])).toBe(`${changed} ${legacy}`);
	expect(await Effect.runPromise(releaseLevel(dir, legacy, commit))).toBe('minor');
	const stale = await Effect.runPromiseExit(publish(moved));
	expect(Exit.isFailure(stale) && String(stale.cause)).toContain(`which is not an ancestor of ${moved}`);
	expect(repo.published()).toBe(commit);

	// Everything outside actions/ matches the new source. Inside it, only the input changed.
	expect(gitOutput(dir, ['diff', '--name-only', changed, commit, '--', ':(exclude)actions/'])).toBe('');
	gitOutput(dir, ['checkout', '--detach', legacy]);
	writeFileSync(join(dir, 'actions/begin/action.yml'), versioned);
	gitOutput(dir, ['add', 'actions/begin/action.yml']);
	expect(gitOutput(dir, ['diff', '--cached', '--name-status', commit, '--', 'actions/'])).toBe('');
});

test('the publish step bundles the runtime, pushes the first distribution and reports it', async () => {
	using work = mkdtempDisposableSync(join(tmpdir(), 'beepboop-actions-'));
	using repo = checkout(join(work.path, 'origin'), {
		'packages/actions/actions/begin/action.yml': begin,
		'packages/actions/actions/publish/action.yml': await Bun.file(
			join(import.meta.dir, '../../packages/actions/actions/publish/action.yml'),
		).text(),
		'package.json': await Bun.file(join(import.meta.dir, '../../package.json')).text(),
	});
	const { dir, sha } = repo;
	const output = join(work.path, 'output'), summary = join(work.path, 'summary');
	const scratch = join(work.path, 'scratch'), index = join(work.path, 'caller-index');
	const environment = {
		PATH: process.env.PATH ?? '',
		HOME: process.env.HOME ?? dir,
		TMPDIR: scratch,
		GIT_INDEX_FILE: index,
		GITHUB_OUTPUT: output,
		GITHUB_STEP_SUMMARY: summary,
		GITHUB_SERVER_URL: 'https://github.com',
		GITHUB_REPOSITORY: 'octo/widget',
	};
	for (const file of [output, summary]) writeFileSync(file, '');
	const other = 'beepboop-actions-runtime-other';
	mkdirSync(join(scratch, other), { recursive: true });
	const live = join(scratch, other, 'client.ts');
	writeFileSync(live, 'other release');

	const readme = join(dir, 'README.md');
	writeFileSync(readme, 'staged only in the caller index\n');
	gitOutput(dir, ['add', 'README.md']);
	const staged = gitOutput(dir, ['write-tree']);
	cpSync(join(dir, '.git/index'), index);
	gitOutput(dir, ['read-tree', 'HEAD']);

	const distribute = async (ref = sha) => {
		const child = Bun.spawn(['bun', join(import.meta.dir, '../../src/tooling/actions/distribute.ts')], {
			cwd: dir,
			env: { ...environment, GITHUB_SHA: ref },
			stdout: 'pipe',
			stderr: 'pipe',
		});
		const [stdout, stderr, code] = await Promise.all([
			new Response(child.stdout).text(),
			new Response(child.stderr).text(),
			child.exited,
		]);
		expect(readdirSync(scratch)).toEqual([other]);
		expect(await Bun.file(live).text()).toBe('other release');
		const changes = git(['diff', '--cached', '--name-status', staged], { cwd: dir, env: environment });
		expect(changes).toMatchObject({ ok: true, stdout: '' });
		return { code, output: stdout + stderr };
	};
	const link = (commit: string) => `[\`${commit}\`](https://github.com/octo/widget/commit/${commit})`;

	expect(await distribute('main')).toEqual({ code: 1, output: expect.stringContaining('GITHUB_SHA') });
	writeFileSync(readme, 'edited\n');
	expect(await distribute()).toEqual({ code: 1, output: `The checkout differs from ${sha}\n` });
	writeFileSync(readme, 'one\n');

	const published = await distribute();
	expect(published.code, published.output).toBe(0);
	const commit = repo.published();
	expect(gitOutput(dir, ['show', '-s', '--format=%P', commit])).toBe(sha);
	expect(gitOutput(dir, ['show', `${commit}:README.md`])).toBe('one');
	const tree = gitOutput(dir, ['ls-tree', '-r', '--format=%(objectmode) %(path)', `${commit}:actions`]).split('\n');
	expect(tree).toContain('100644 begin/action.yml');
	expect(tree).toContain('100644 publish/action.yml');
	expect(tree).not.toContain('100644 publish-npm/action.yml');
	const scripts = ['client', 'prepare', 'publish', 'pull-request', 'refs', 'upload-release-assets'];
	for (const name of [...scripts, 'generate-homebrew', 'generate-scoop', 'generate-winget']) {
		const mode = name.startsWith('generate-') ? '100755' : '100644';
		expect(tree).toContain(`${mode} runtime/${name}.ts`);
		expect(tree).toContain(`100644 runtime/${name}.ts.map`);
	}
	expect(await Bun.file(output).text()).toMatch(new RegExp(`^commit<<(value_[0-9a-f-]+)\\n${commit}\\n\\1\\n$`));
	expect(await Bun.file(summary).text()).toBe(
		`Source commit: ${link(sha)}\nPublished Actions commit: ${link(commit)}\n`,
	);

	writeFileSync(summary, '');
	const unchanged = await distribute();
	expect(unchanged.code, unchanged.output).toBe(0);
	expect(await Bun.file(summary).text()).toBe(`Actions are unchanged since ${link(commit)}.\n`);
	expect(repo.published()).toBe(commit);

	gitOutput(dir, ['checkout', '--detach', commit]);
	const probe = Bun.spawnSync([
		'bun',
		'-e',
		'import { run } from "./actions/runtime/client.ts"; await run("invalid", {});',
	], { cwd: dir });
	expect(probe.exitCode).toBe(1);
	expect(probe.stderr.toString()).toContain(join(dir, 'packages/actions/src/protocol.ts:'));
}, 30_000);
