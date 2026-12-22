import { expect, test } from 'bun:test';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { materialize, runRuntime } from '@root/test/support/actions.ts';
import { Result } from 'effect';
import { parse } from 'yaml';
import { requestBody } from '@/actions/protocol.ts';
import { compactEdit, digestText } from '@/domain/compact-edit.ts';

const edit = { path: 'CHANGELOG.md', before: 'Unreleased\n', after: '1.0.0\n' };

function combined(dir: string, sourceSha: string) {
	return runRuntime('prepare', {
		PREPARATION_MODE: 'combined',
		EXECUTION_CONTEXT: JSON.stringify({
			id: 'e1',
			operation: 'prepare',
			sourceSha,
			plan: { edits: [edit], lockfiles: ['bun.lock'] },
		}),
		GITHUB_WORKSPACE: dir,
		GITHUB_ENV: join(dir, 'env'),
		RUNNER_TEMP: dir,
	});
}

test('combined preparation applies the plan and hands the updated files to the client once', async () => {
	const { dir, sha } = materialize({ [edit.path]: edit.before, 'bun.lock': 'locked\n' });
	try {
		await combined(dir, sha);
		expect(readFileSync(join(dir, edit.path), 'utf8')).toBe(edit.after);
		const environment = readFileSync(join(dir, 'env'), 'utf8');
		const file = /^PREPARED_FILE=(.+)\n$/.exec(environment)?.[1];
		if (!file) throw new Error('Expected one PREPARED_FILE');
		expect(Result.getOrThrow(requestBody('prepared', { PREPARED_FILE: file }, 0))).toEqual({
			executionId: 'e1',
			files: [{ path: edit.path, content: edit.after }, { path: 'bun.lock', content: 'locked\n' }],
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('combined preparation refuses a stale plan before handing files to the client', async () => {
	const { dir, sha } = materialize({ [edit.path]: 'updated\n', 'bun.lock': 'locked\n' });
	try {
		await expect(combined(dir, sha)).rejects.toThrow('CHANGELOG.md changed since planning');
		expect(readFileSync(join(dir, edit.path), 'utf8')).toBe('updated\n');
		expect(existsSync(join(dir, 'env'))).toBe(false);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the prepare composite submits once for submit and combined modes', () => {
	const path = new URL('../../packages/actions/actions/prepare/action.yml', import.meta.url);
	const action: { runs: { steps: { if?: string; run?: string }[] } } = parse(readFileSync(path, 'utf8'));
	const submissions = action.runs.steps.filter(step => step.run?.includes('client.ts" prepared'));
	expect(submissions.map(step => step.if)).toEqual(["inputs.mode == 'submit' || inputs.mode == 'combined'"]);
});

test('preparation checks large edits before writing, applies locally and submits only the verified blob id', async () => {
	const path = 'src/parser.c';
	const body = '/* table */\n'.repeat(100_000);
	const before = `\uFEFF#define VERSION 1\n${body}`;
	const after = before.replace('VERSION 1', 'VERSION 22');
	const large = compactEdit({ path, before, after });
	const { dir, sha } = materialize({ [edit.path]: edit.before, [path]: before });
	try {
		const target = join(dir, path);
		const prepare = (mode: string) => runRuntime('prepare', {
			PREPARATION_MODE: mode,
			EXECUTION_CONTEXT: JSON.stringify({
				id: 'e1',
				operation: 'prepare',
				sourceSha: sha,
				plan: { edits: [edit, large], lockfiles: [] },
			}),
			GITHUB_WORKSPACE: dir,
			GITHUB_ENV: join(dir, 'env'),
			RUNNER_TEMP: dir,
		});
		writeFileSync(target, before + 'stale');
		await expect(prepare('apply')).rejects.toThrow(path);
		expect(readFileSync(join(dir, edit.path), 'utf8')).toBe(edit.before);
		writeFileSync(target, before);
		await prepare('apply');
		expect(readFileSync(target, 'utf8')).toBe(after);
		writeFileSync(target, after + 'tampered');
		await expect(prepare('submit')).rejects.toThrow('differs from the reviewed plan');
		expect(existsSync(join(dir, 'env'))).toBe(false);
		writeFileSync(target, after);
		await prepare('submit');
		const file = join(dir, 'prepared-files-e1.json');
		expect(Result.getOrThrow(requestBody('prepared', { PREPARED_FILE: file }, 0))).toEqual({
			executionId: 'e1',
			files: [{ path: edit.path, content: edit.after }, { path, oid: digestText(after) }],
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});

test('the runner submits only the changed range of a large regenerated lockfile', async () => {
	const before = ' '.repeat(1_100_000) + 'lock 1\n';
	const after = before.replace('lock 1', 'lock 2');
	const { dir, sha } = materialize({ [edit.path]: edit.before, 'bun.lock': before });
	try {
		writeFileSync(join(dir, 'bun.lock'), after);
		await combined(dir, sha);
		const body = readFileSync(join(dir, 'prepared-files-e1.json'), 'utf8');
		expect(body.length).toBeLessThan(1024);
		expect(JSON.parse(body).files[1]).toEqual({
			path: 'bun.lock',
			splice: compactEdit({ path: 'bun.lock', before, after }).splice,
		});
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
