import { afterAll, expect, setSystemTime, spyOn, test } from 'bun:test';
import { cpSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { actionOutputs, tokenHost, tokenRequest } from '@root/test/support/actions.ts';
import { eachDirectory } from '@root/test/support/directories.ts';
import { withConsoleLog, withEnvironment } from '@root/test/support/process.ts';
import { frozenTagRun } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';

const fixtures = process.cwd();
if (!process.send) throw new Error('Use bun scripts/test-pinned-actions.ts to verify and unpack the pinned actions');
let passed = 0;
afterAll(() => {
	process.send?.(passed);
});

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

// Exercise v1.16's actual `bun actions/runtime/client.ts begin` entry point,
// including its original request deadlines, retry delays and process exit.
test.each(['slow first registration', 'active parent', 'client disconnect'])('v1.16 over HTTP: %s', async scenario => {
	setSystemTime();
	world.registrationTiming = { pollMs: 200, observationMs: 600, workMs: 1100, responseMs: 1500 };
	const { run, historicalId, parent, parentRun, repository, trigger } = await frozenTagRun(world);
	const token = await world.runToken(run.identity);
	if (scenario !== 'active parent') {
		parentRun.status = 'completed';
		parentRun.conclusion = 'success';
	}
	const coordinator = world.coordinator(repository);
	const register = spyOn(coordinator, 'register');
	const release = Promise.withResolvers<void>();
	let stalled = false;
	world.network.serve('api.github.com', async request => {
		if (
			!stalled && scenario !== 'active parent'
			&& new URL(request.url).pathname.endsWith(`/actions/runs/${trigger.runId}`)
		) {
			stalled = true;
			if (scenario === 'client disconnect') child.kill('SIGKILL');
			await release.promise;
		}
		return world.github.handle(request);
	});

	const statuses: number[] = [];
	let firstLatency = 0;
	const disconnected = Promise.withResolvers<void>();
	using server = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		async fetch(request) {
			if (new URL(request.url).pathname === '/token') return Response.json({ value: token });
			try {
				const started = performance.now();
				const response = await world.handle(request);
				if (!statuses.length) firstLatency = performance.now() - started;
				statuses.push(response.status);
				return response;
			} catch (error) {
				if (!request.signal.aborted) throw error;
				disconnected.resolve();
				return new Response(null, { status: 499 });
			} finally {
				release.resolve();
			}
		},
	});
	const origin = `https://127.0.0.1:${server.port}`;
	const output = join(directory, 'output');
	const action = join(fixtures, 'v1.16/actions');
	const manifest = await Bun.file(join(action, 'begin/action.yml')).text();
	expect(manifest).toContain(`run: bun "\${GITHUB_ACTION_PATH}/../runtime/client.ts" begin`);
	const child = Bun.spawn([
		process.execPath,
		'--no-env-file',
		'--no-install',
		'--preload',
		join(import.meta.dir, '../test/support/action-loopback.ts'),
		join(action, 'runtime/client.ts'),
		'begin',
	], {
		env: {
			...tokenRequest,
			ACTIONS_ID_TOKEN_REQUEST_URL: `${origin}/token`,
			SERVICE_ORIGIN: origin,
			RUNNER_TEMP: directory,
			GITHUB_OUTPUT: output,
			GITHUB_ENV: join(directory, 'env'),
			STREAM: 'main',
			OPERATION: 'release',
			VERSION: 'v1.2.0',
		},
		stderr: 'pipe',
		stdout: 'ignore',
		timeout: 12_000,
	});
	const [code, stderr] = await Promise.all([child.exited, new Response(child.stderr).text()]);
	if (scenario === 'client disconnect') {
		expect(child.signalCode, stderr).toBe('SIGKILL');
		await disconnected.promise;
		expect(statuses).toEqual([]);
	} else if (scenario === 'active parent') {
		expect(code, stderr).toBe(1);
		expect(stderr).toContain('HTTP 502');
		expect(statuses).toEqual([502, 502, 502]);
		expect(firstLatency).toBeGreaterThanOrEqual(world.registrationTiming.observationMs - 10);
	} else {
		expect(code, stderr).toBe(0);
		expect(stalled).toBe(true);
		expect(statuses).toEqual([502, 200]);
		expect(firstLatency).toBeGreaterThanOrEqual(world.registrationTiming.workMs - 10);
		expect(actionOutputs(output)['execution-id']).toBe(historicalId);
	}
	const outcomes = await Promise.allSettled(register.mock.results.map(call => call.value));
	expect(outcomes[0]?.status).toBe('rejected');
	const execution = await coordinator.execution(historicalId);
	if (scenario === 'slow first registration') {
		expect(execution).toMatchObject({ state: 'running', dependencies: [parent.id] });
	} else {
		expect(existsSync(output)).toBe(false);
		expect(execution?.state).toBe('pending');
		expect(execution?.runId).toBeUndefined();
	}
	passed++;
}, 15000);
