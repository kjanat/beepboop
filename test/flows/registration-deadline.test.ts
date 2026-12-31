import { expect, setSystemTime, spyOn, test } from 'bun:test';
import { tagRun } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { registrationTiming } from '@/automation/registration.ts';
import { Keys } from '@/release/adapters/do/keys.ts';

let world: World;
eachWorld(created => {
	world = created;
});

test('identity verification consumes the response budget before registration starts', async () => {
	const { begin } = await tagRun(world);
	setSystemTime();
	const release = Promise.withResolvers<void>();
	world.registrationTiming = { workMs: 100, responseMs: 200 };
	world.network.serve('token.actions.githubusercontent.com', async () => {
		await release.promise;
		return Response.json({ keys: [] });
	});
	const response = await begin();
	release.resolve();
	expect(response.status).toBe(502);
	expect(world.coordinators.calls.some(call => call.method === 'register')).toBe(false);
});

test('a run whose deadline passes while Beepboop reads it is not bound', async () => {
	const { begin, coordinator, execution, repository, run } = await tagRun(world);
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const get = storage.data.get.bind(storage.data);
	let verified = false;
	let crossed = false;
	world.network.serve('api.github.com', request => {
		if (new URL(request.url).pathname.endsWith(`/actions/runs/${run.id}`)) verified = true;
		return world.github.handle(request);
	});
	spyOn(storage.data, 'get').mockImplementation(key => {
		if (verified && !crossed && key === Keys.execution.prefix + execution.id) {
			world.advance(registrationTiming.workMs + 1);
			crossed = true;
		}
		return get(key);
	});
	const before = await coordinator.execution(execution.id);
	const reply = await begin();
	expect(crossed).toBe(true);
	expect(reply.status).toBe(502);
	expect(await coordinator.execution(execution.id)).toEqual(before);
});
