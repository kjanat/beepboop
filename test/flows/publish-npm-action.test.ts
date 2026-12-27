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

test.each([
	['1.2.3', '1.2.3'],
	['1.2.3-rc.1+build.7', '1.2.3-rc.1'],
])('npm tarball %s verifies against published version %s', async (version, publishedVersion) => {
	writeFileSync(
		join(directory, 'package.json'),
		JSON.stringify({ name: '@example/tool', version, description: 'test package', license: 'MIT' }),
	);
	const result = Bun.spawnSync(['npm', 'pack', '--offline', '--ignore-scripts'], {
		cwd: directory,
		stdout: 'pipe',
		stderr: 'pipe',
	});
	expect(result.exitCode).toBe(0);
	const path = join(directory, `example-tool-${version}.tgz`);
	const integrity = `sha512-${createHash('sha512').update(readFileSync(path)).digest('base64')}`;
	expect(await Effect.runPromise(inspectTarball(path, integrity))).toMatchObject({
		name: '@example/tool',
		version: publishedVersion,
		integrity,
		path,
	});
	await expect(Effect.runPromise(inspectTarball(path, `sha512-${'A'.repeat(86)}==`))).rejects.toThrow('integrity');
	await expect(Effect.runPromise(inspectTarball(directory, integrity))).rejects.toThrow('not a regular file');
});
