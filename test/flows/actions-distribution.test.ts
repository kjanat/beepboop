import { expect, test } from 'bun:test';
import { cpSync, mkdirSync, mkdtempDisposableSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gitOutput, materialize } from '@root/test/support/actions.ts';
import { Effect } from 'effect';
import { actionManifest } from '@/automation/actions-manifest.ts';
import { git } from '@/host/git.ts';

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

test('the server rewrites only local composite uses in approved Actions manifests', async () => {
	const { content } = await Effect.runPromise(actionManifest('actions/begin/action.yml', moving(begin)));
	expect(content).toBe(begin);
});

test('the publish step bundles the runtime, builds an upload without writing refs', async () => {
	using work = mkdtempDisposableSync(join(tmpdir(), 'beepboop-actions-'));
	using repo = checkout(join(work.path, 'origin'), {
		'packages/actions/actions/begin/action.yml': begin,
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
		ACTIONS_ARCHIVE: output,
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
	expect(await distribute('main')).toEqual({ code: 1, output: expect.stringContaining('GITHUB_SHA') });
	writeFileSync(readme, 'edited\n');
	expect(await distribute()).toEqual({ code: 1, output: `The checkout differs from ${sha}\n` });
	writeFileSync(readme, 'one\n');

	const published = await distribute();
	expect(published.code, published.output).toBe(0);
	const archive = await Bun.file(output).json() as { files: { path: string; mode: string }[]; previous: string | null };
	expect(archive.previous).toBeNull();
	expect(archive.files.every(file => file.path.startsWith('actions/runtime/'))).toBe(true);
	expect(archive).not.toHaveProperty('level');
	expect(archive.files.some(f => f.path === 'actions/runtime/client.ts')).toBe(true);
	expect(archive.files.some(f => f.path === 'actions/runtime/refs.ts')).toBe(false);
	expect(gitOutput(dir, ['ls-remote', 'origin', branch])).toBe('');
}, 120000);
