import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { eachDirectory } from '@root/test/support/directories.ts';
import { Effect } from 'effect';
import { inspectTarball } from '@/actions/publish-npm.ts';

let directory = '';
eachDirectory('beepboop-publish-npm-', created => {
	directory = created;
});

test('npm tarball inspection verifies the exact tested bytes and package identity', async () => {
	writeFileSync(
		join(directory, 'package.json'),
		JSON.stringify({ name: '@example/tool', version: '1.2.3', description: 'test package', license: 'MIT' }),
	);
	const result = Bun.spawnSync(['npm', 'pack', '--json', '--offline', '--ignore-scripts'], {
		cwd: directory,
		stdout: 'pipe',
		stderr: 'pipe',
	});
	expect(result.exitCode).toBe(0);
	const [{ filename, integrity }] = JSON.parse(result.stdout.toString()) as [{ filename: string; integrity: string }];
	const path = join(directory, filename);
	expect(integrity).toBe(`sha512-${createHash('sha512').update(readFileSync(path)).digest('base64')}`);
	expect(await Effect.runPromise(inspectTarball(path, integrity))).toMatchObject({
		name: '@example/tool',
		version: '1.2.3',
		integrity,
		path,
	});
	await expect(Effect.runPromise(inspectTarball(path, `sha512-${'A'.repeat(86)}==`))).rejects.toThrow('integrity');
	await expect(Effect.runPromise(inspectTarball(directory, integrity))).rejects.toThrow('not a regular file');
});
