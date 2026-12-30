import { expect, setSystemTime, spyOn, test } from 'bun:test';
import { defined } from '@root/test/support/defined.ts';
import { frozenTagRun } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Keys } from '@/release/adapters/do/keys.ts';

let world: World;
eachWorld(created => {
	world = created;
});

test('the last probe observes a parent that finished after the 15 second check', async () => {
	const { run, historicalId, parent, parentRun } = await frozenTagRun(world);
	const start = Date.now();
	world.onRegistrationPoll = ms => {
		world.advance(ms);
		if (Date.now() - start >= 16_000) {
			parentRun.status = 'completed';
			parentRun.conclusion = 'success';
		}
	};
	const response = await run.begin('release', 'v1.2.0');
	expect(response.status).toBe(200);
	expect(Date.now() - start).toBe(20_000);
	expect(world.coordinators.calls.filter(call => call.method === 'register')).toHaveLength(5);
	expect(await world.coordinator(run.repository).execution(historicalId)).toMatchObject({
		state: 'running',
		dependencies: [parent.id],
	});
});

test('identity verification consumes the response budget before registration starts', async () => {
	setSystemTime();
	const { run } = await frozenTagRun(world);
	const release = Promise.withResolvers<void>();
	world.registrationTiming = { pollMs: 20, observationMs: 50, workMs: 100, responseMs: 200 };
	world.network.serve('token.actions.githubusercontent.com', async () => {
		await release.promise;
		return Response.json({ keys: [] });
	});
	const response = await run.begin('release', 'v1.2.0');
	release.resolve();
	expect(response.status).toBe(502);
	expect(world.coordinators.calls.some(call => call.method === 'register')).toBe(false);
});

test('a stalled retry cannot bind the tag after begin times out, even when the read eventually succeeds', async () => {
	const { run, historicalId, parentRun, trigger, repository } = await frozenTagRun(world);
	const coordinator = world.coordinator(repository);
	const registrations = spyOn(coordinator, 'register');
	const release = Promise.withResolvers<void>();
	// Advance the observation window by one poll. The blocked read still races the real I/O timer.
	const timing = { pollMs: 5000, observationMs: 5000, workMs: 6500, responseMs: 10_000 };
	world.registrationTiming = timing;
	world.onRegistrationPoll = ms => world.advance(ms);
	let reads = 0;
	world.network.serve('api.github.com', async request => {
		if (new URL(request.url).pathname.endsWith(`/actions/runs/${trigger.runId}`) && ++reads === 2) {
			parentRun.status = 'completed';
			parentRun.conclusion = 'success';
			world.advance(timing.workMs - timing.pollMs);
			await release.promise;
		}
		return world.github.handle(request);
	});
	const response = await run.begin('release', 'v1.2.0');
	release.resolve();
	expect(response.status).toBe(502);
	expect(response.body).toMatchObject({ problem: { reason: 'release-workflow-running' } });
	expect(reads).toBe(2);
	const results = await Promise.allSettled(registrations.mock.results.map(call => call.value));
	expect(results.map(result => result.status)).toEqual(['rejected', 'rejected']);
	const execution = defined(await coordinator.execution(historicalId));
	expect(execution.state).toBe('pending');
	expect(execution.runId).toBeUndefined();
	expect(execution.dependencies).toEqual([]);
});

test('a deadline crossed during binding preparation stops the final journal write', async () => {
	const { run, historicalId, parentRun, trigger, repository } = await frozenTagRun(world);
	parentRun.status = 'completed';
	parentRun.conclusion = 'success';
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const get = storage.data.get.bind(storage.data);
	let verified = false;
	let crossed = false;
	world.network.serve('api.github.com', request => {
		if (new URL(request.url).pathname.endsWith(`/actions/runs/${trigger.runId}`)) verified = true;
		return world.github.handle(request);
	});
	spyOn(storage.data, 'get').mockImplementation(key => {
		if (verified && !crossed && key === Keys.execution.prefix + historicalId) {
			world.advance(24_001);
			crossed = true;
		}
		return get(key);
	});
	const reply = await run.begin('release', 'v1.2.0');
	expect(crossed).toBe(true);
	expect(reply.status).toBe(502);
	expect((await world.coordinator(repository).execution(historicalId))?.state).toBe('pending');
});
