import { expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';

test('npm recovery checks the signed statement, resumes interrupted uploads and verifies the observation', () => {
	const result = Bun.spawnSync(['bash', 'test/fixtures/npm-release-recovery.sh'], {
		cwd: fileURLToPath(new URL('../../', import.meta.url)),
	});
	expect(result.exitCode, result.stderr.toString()).toBe(0);
});
