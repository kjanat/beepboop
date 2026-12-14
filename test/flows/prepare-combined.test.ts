import { expect, test } from 'bun:test';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { materialize, runRuntime } from '@root/test/support/actions.ts';
import { Result } from 'effect';
import { parse } from 'yaml';
import { requestBody } from '@/actions/protocol.ts';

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
