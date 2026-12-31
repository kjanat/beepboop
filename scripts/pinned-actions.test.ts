import { afterAll, expect, setSystemTime, spyOn, test } from 'bun:test';
import { cpSync, existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { actionOutputs, tokenHost, tokenRequest } from '@root/test/support/actions.ts';
import { eachDirectory } from '@root/test/support/directories.ts';
import { withConsoleLog, withEnvironment } from '@root/test/support/process.ts';
import { tagRun } from '@root/test/support/tag-run.ts';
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
	test(`${tag} begins once on a run that Beepboop started`, async () => {
		// A fresh module path forces clients with top-level side effects to run again.
		cpSync(join(fixtures, tag), directory, { recursive: true });
		const { identity, execution, executions, run } = await tagRun(world);
		const token = await world.runToken(identity);
		world.network.serve(tokenHost, () => Response.json({ value: token }));
		const output = join(directory, 'output');
		await withEnvironment({
			...tokenRequest,
			SERVICE_ORIGIN: world.env.APPLICATION_ORIGIN,
			RUNNER_TEMP: directory,
			GITHUB_OUTPUT: output,
			GITHUB_ENV: join(directory, 'env'),
			STREAM: 'main',
			OPERATION: 'npm',
			EXECUTION_ID: execution.id,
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
		expect(actionOutputs(output)['execution-id']).toBe(execution.id);
		expect((await executions()).filter(entry => entry.operation === 'npm'))
			.toMatchObject([{ id: execution.id, state: 'running', runId: run.id }]);
		passed++;
	});
}

// Exercise v1.16's actual `bun actions/runtime/client.ts begin` entry point,
// including its original request deadlines, retry delays and process exit.
test.each(['slow first registration', 'client disconnect'])('v1.16 over HTTP: %s', async scenario => {
	const { coordinator, execution, identity, run } = await tagRun(world);
	setSystemTime();
	world.registrationTiming = { workMs: 1100, responseMs: 1500 };
	const token = await world.runToken(identity);
	const register = spyOn(coordinator, 'register');
	const release = Promise.withResolvers<void>();
	let stalled = false;
	world.network.serve('api.github.com', async request => {
		if (
			!stalled && new URL(request.url).pathname.endsWith(`/actions/runs/${run.id}`)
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
			OPERATION: 'npm',
			EXECUTION_ID: execution.id,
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
	} else {
		expect(code, stderr).toBe(0);
		expect(stalled).toBe(true);
		expect(statuses).toEqual([502, 200]);
		expect(firstLatency).toBeGreaterThanOrEqual(world.registrationTiming.workMs - 10);
		expect(actionOutputs(output)['execution-id']).toBe(execution.id);
	}
	const outcomes = await Promise.allSettled(register.mock.results.map(call => call.value));
	expect(outcomes[0]?.status).toBe('rejected');
	if (scenario === 'slow first registration') {
		expect(await coordinator.execution(execution.id)).toMatchObject({ state: 'running', runId: run.id });
	} else {
		expect(existsSync(output)).toBe(false);
		expect(await coordinator.execution(execution.id)).toEqual(execution);
	}
	passed++;
}, 15000);
