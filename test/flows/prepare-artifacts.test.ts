import { expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import { chmodSync, mkdtempDisposableSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	actionOutputs,
	gitOutput,
	materialize,
	runRuntime,
	tokenHost,
	tokenRequest,
} from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { withConsoleLog } from '@root/test/support/process.ts';
import { run } from '@/actions/client.ts';
import { applyEdits } from '@/actions/preparation-files.ts';
import { compactEdit, digestText } from '@/domain/compact-edit.ts';

const reference = (text: string) => ({
	size: Buffer.byteLength(text),
	digest: createHash('sha256').update(text).digest('hex'),
});

test('begin streams verified inserts and submit streams regenerated locks under the workflow identity', async () => {
	using directory = mkdtempDisposableSync(join(tmpdir(), 'beepboop-artifacts-'));
	const path = 'versions/a + b.txt';
	const lock = 'cargo/Cargo.lock';
	const prefix = '\uFEFFπ'.repeat(23_000);
	const suffix = '\n' + 'end'.repeat(55_000);
	const insert = 'new✓'.repeat(201_000);
	const before = prefix + 'old' + suffix, after = prefix + insert + suffix;
	const regenerated = 'new lock\n'.repeat(130_000);
	const { dir, sha } = materialize({ [path]: before, [lock]: 'old lock\n' });
	const edit = compactEdit({ path, before, after });
	const artifact = reference(insert);
	const splice = { ...defined(edit.splice), insert: '', artifact };
	const result = reference(regenerated);
	const id = 'prepare-1';
	const begun = {
		id,
		repositoryId: 1,
		repository: 'octo/widget',
		stream: 'main',
		operation: 'prepare',
		state: 'running',
		sourceSha: sha,
		updatedAt: 1,
		publications: [],
		requiredPublications: 0,
		configurationWarnings: [],
		publicationUrls: {},
		force: false,
		plan: {
			_tag: 'Release',
			version: '1.1.0',
			sourceSha: sha,
			edits: [{ ...edit, splice }],
			lockfiles: [lock],
			packages: [],
			diagnostics: [],
			requiresPreparation: true,
		},
	};
	const environment = {
		...tokenRequest,
		EXECUTION_ID: id,
		GITHUB_WORKSPACE: dir,
		RUNNER_TEMP: directory.path,
		GITHUB_ENV: join(directory.path, 'env'),
		GITHUB_OUTPUT: join(directory.path, 'outputs'),
	};
	let corrupt = true;
	let wrongReceipt = true;
	let submitted = 0;
	async function server(input: RequestInfo | URL, init?: RequestInit) {
		const request = new Request(input, init);
		const url = new URL(request.url);
		if (url.host === tokenHost) return Response.json({ value: 'identity' });
		expect(request.headers.get('authorization')).toBe('Bearer identity');
		if (url.pathname === '/api/workflow/begin') return Response.json(begun);
		if (url.pathname === '/api/workflow/prepared') {
			submitted++;
			expect(await request.json()).toEqual({
				executionId: id,
				files: [{ path, oid: digestText(after) }, { path: lock, artifact: result }],
			});
			return Response.json({ unchanged: true });
		}
		expect(url.pathname).toBe('/api/workflow/preparation-artifact');
		expect(url.searchParams.get('executionId')).toBe(id);
		if (request.method === 'GET') {
			expect(url.searchParams.get('path')).toBe(path);
			expect(url.searchParams.get('digest')).toBe(artifact.digest);
			return new Response(new Blob([corrupt ? insert.replace('new', 'old') : insert]).stream());
		}
		expect(request.method).toBe('PUT');
		expect(url.searchParams.get('path')).toBe(lock);
		expect(url.searchParams.get('digest')).toBe(result.digest);
		expect(request.headers.get('content-length')).toBe(String(result.size));
		expect((await request.text()) === regenerated).toBe(true);
		return Response.json({ artifact: wrongReceipt ? artifact : result });
	}
	const mock = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(server, { preconnect: fetch.preconnect }));
	const invoke = (mode: string) => withConsoleLog(() => {}, () => run(mode, environment));
	try {
		chmodSync(join(dir, path), 0o755);
		await expect(invoke('begin')).rejects.toThrow('SHA-256 mismatch');
		corrupt = false;
		await invoke('begin');
		const context = defined(actionOutputs(environment.GITHUB_OUTPUT).context);
		const { contextFile } = JSON.parse(context);
		expect(statSync(contextFile).size).toBeLessThan(2048);
		const apply = () =>
			runRuntime('prepare', { ...environment, EXECUTION_CONTEXT: context, PREPARATION_MODE: 'apply' });
		const downloaded = `${contextFile}.${artifact.digest}`;
		writeFileSync(downloaded, insert.replace('new', 'bad'));
		await expect(apply()).rejects.toThrow('Planned output mismatch');
		expect(readFileSync(join(dir, path), 'utf8') === before).toBe(true);
		writeFileSync(downloaded, insert);
		await apply();
		expect(readFileSync(join(dir, path), 'utf8') === after).toBe(true);
		expect(statSync(join(dir, path)).mode & 0o777).toBe(0o755);
		writeFileSync(join(dir, lock), regenerated);
		await runRuntime('prepare', { ...environment, EXECUTION_CONTEXT: context, PREPARATION_MODE: 'submit' });
		const file = join(directory.path, `prepared-files-${id}.json`);
		expect(statSync(file).size).toBeLessThan(1024);
		const submit = () => withConsoleLog(() => {}, () => run('prepared', { ...environment, PREPARED_FILE: file }));
		writeFileSync(join(dir, lock), regenerated.replace('new', 'old'));
		await expect(submit()).rejects.toThrow('Lockfile changed');
		writeFileSync(join(dir, lock), regenerated);
		await expect(submit()).rejects.toThrow('Incorrect artifact receipt');
		expect(submitted).toBe(0);
		wrongReceipt = false;
		await submit();
		expect(submitted).toBe(1);
	} finally {
		mock.mockRestore();
		rmSync(dir, { recursive: true, force: true });
	}
});

test('a failed second rename requires a fresh checkout of the planned source', () => {
	const files = { VERSION: '1', 'nested/VERSION': '1' };
	const edits = Object.entries(files).map(([path, before]) => ({ path, before, after: '2' }));
	const { dir, sha } = materialize(files);
	using temp = mkdtempDisposableSync(join(tmpdir(), 'beepboop-retry-'));
	const fresh = join(temp.path, 'checkout');
	try {
		const rename = fs.renameSync;
		const fault = spyOn(fs, 'renameSync').mockImplementation((from, to) => {
			if (to === join(dir, 'nested/VERSION')) throw new Error('rename failed');
			rename(from, to);
		});
		try {
			expect(() => applyEdits(dir, edits)).toThrow('Retry from a fresh checkout of sourceSha. rename failed');
		} finally {
			fault.mockRestore();
		}
		expect(readFileSync(join(dir, 'VERSION'), 'utf8')).toBe('2');
		expect(readFileSync(join(dir, 'nested/VERSION'), 'utf8')).toBe('1');
		expect(() => applyEdits(dir, edits)).toThrow('VERSION changed since planning');
		gitOutput(dir, ['worktree', 'add', '--detach', fresh, sha]);
		applyEdits(fresh, edits);
		for (const { path, after } of edits) expect(readFileSync(join(fresh, path), 'utf8')).toBe(after);
	} finally {
		rmSync(dir, { recursive: true, force: true });
	}
});
