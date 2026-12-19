import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testActionRef } from '@root/test/support/action-refs.ts';
import { streamName } from '@root/test/support/streams.ts';
import { Result } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import { integrateWorkflow } from '@/setup/workflows/integrate.ts';

for (const job of ['prepare', 'publish'] as const) {
	test(`setup recognizes the sharded CLI ${job} workflow`, () => {
		const file = `${job}-cli.yml`;
		const paths = [`.github/workflows/${file}`, 'packages/cli/package.json', 'packages/cli/jsr.json'];
		const files = Object.fromEntries(
			paths.map(path => [path, readFileSync(join(import.meta.dir, '../..', path), 'utf8')]),
		);
		const snapshot = {
			repository: { id: 1, name: 'kjanat/beepboop', defaultBranch: 'master' },
			sha: 'a'.repeat(40),
			paths,
			files,
		};
		const result = integrateWorkflow(
			testActionRef,
			snapshot,
			streamName('cli'),
			job === 'prepare' ? 'prepare' : 'release',
			{ file, job, existingTriggers: 'keep-and-report', commands: '', publicationSteps: {} },
			job === 'prepare' ? [] : discover(snapshot).packages,
		);
		if (Result.isFailure(result)) throw result.failure;
		expect(result.success.blockers).toEqual([]);
	});
}
