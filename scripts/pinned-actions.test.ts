import { afterAll, expect, test } from 'bun:test';
import { cpSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { actionOutputs, tokenHost, tokenRequest } from '@root/test/support/actions.ts';
import { eachDirectory } from '@root/test/support/directories.ts';
import { withConsoleLog, withEnvironment } from '@root/test/support/process.ts';
import { frozenTagRun } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';

const fixtures = process.env.PINNED_ACTIONS;
if (!fixtures) throw new Error('Use bun scripts/test-pinned-actions.ts to fetch and isolate the pinned actions');
let passed = 0;
afterAll(() => writeFileSync(join(tmpdir(), 'passed'), String(passed)));

let world: World, directory: string;
eachWorld(created => {
	world = created;
});
eachDirectory('action-', created => {
	directory = created;
});

for (const tag of readdirSync(fixtures)) {
	test.each([0, 4500])(`${tag} begins once when the release workflow succeeds after %i ms`, async delay => {
		// A fresh module path forces clients with top-level side effects to run again.
		cpSync(join(fixtures, tag), directory, { recursive: true });
		const { run, historicalId, parent, parentRun } = await frozenTagRun(world);
		const token = await world.runToken(run.identity);
		world.network.serve(tokenHost, () => Response.json({ value: token }));
		let elapsed = 0;
		function advance(ms: number) {
			world.advance(ms);
			elapsed += ms;
			if (elapsed >= delay) {
				parentRun.status = 'completed';
				parentRun.conclusion = 'success';
			}
		}
		advance(0);
		world.onRegistrationPoll = ms => advance(ms);
		const output = join(directory, 'output');
		await withEnvironment({
			...tokenRequest,
			SERVICE_ORIGIN: world.env.APPLICATION_ORIGIN,
			RUNNER_TEMP: directory,
			GITHUB_OUTPUT: output,
			GITHUB_ENV: join(directory, 'env'),
			STREAM: 'main',
			OPERATION: 'release',
			RELEASE_VERSION: 'v1.2.0',
			VERSION: 'v1.2.0',
		}, () => withConsoleLog(() => {}, async () => {
			// Older clients run on import. Later ones export their entry point.
			process.argv[2] = 'begin';
			const action: Partial<typeof import('@/actions/client.ts')> = await import(
				join(directory, 'actions/runtime/client.ts')
			);
			await action.run?.('begin', process.env);
		}));
		const begins = world.network.log.filter(entry =>
			entry.url === `${world.env.APPLICATION_ORIGIN}/api/workflow/begin`
		);
		expect(begins).toHaveLength(1);
		expect(begins[0]).toMatchObject({ method: 'POST', status: 200 });
		expect(elapsed).toBeGreaterThanOrEqual(delay);
		expect(elapsed).toBeLessThan(30_000); // The published clients abort each POST after 30 seconds.
		expect(actionOutputs(output)['execution-id']).toBe(historicalId);
		expect((await run.executions()).filter(execution => execution.trigger.kind === 'observed'))
			.toMatchObject([{ id: historicalId, state: 'running', dependencies: [parent.id] }]);
		passed++;
	});
}
