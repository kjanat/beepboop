import { expect, spyOn, test } from 'bun:test';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { applicationLayerFromUnparsedBindings } from '@/automation/service.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { githubOutage } from '@/server/github-status.ts';

let world: World;
eachWorld(created => {
	world = created;
});
const check = () =>
	Effect.runPromise(githubOutage.pipe(Effect.provide(applicationLayerFromUnparsedBindings(world.env))));

test('both the injected network and the default transport report an operational GitHub', async () => {
	expect(await world.run(githubOutage)).toBeUndefined();
	expect(await check()).toBeUndefined();
});

test('stored and default transports preserve the Worker fetch receiver and request options', async () => {
	const url = 'https://www.githubstatus.com/api/v2/summary.json';
	const summary = {
		status: { indicator: 'major', description: 'Major outage' },
		components: [{ name: 'Actions', status: 'major_outage', group: false }],
		incidents: [],
	};
	const strict = async function(this: unknown) {
		if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
		return Response.json(summary);
	};
	const fetches = spyOn(globalThis, 'fetch').mockImplementation(
		Object.assign(strict, { preconnect: fetch.preconnect }),
	);
	const init = { signal: new AbortController().signal };
	const holder = { transport: platformFetch };
	const response = await holder.transport(url, init);
	expect(await response.json()).toEqual(summary);
	expect(fetches).toHaveBeenCalledTimes(1);
	expect(fetches.mock.calls[0]?.[1]).toBe(init);
	expect((await check())?.description).toBe('GitHub reports problems with Actions');
	expect(fetches.mock.calls.map(([input]) => String(input))).toEqual([url, url]);
});
