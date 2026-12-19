import { afterEach, expect, spyOn, test } from 'bun:test';
import { resolve } from 'node:path';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { applicationLayerFromUnparsedBindings } from '@/automation/service.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { githubOutage } from '@/server/github-status.ts';

let world: World;
eachWorld(created => {
	world = created;
});

let restore: (() => void) | undefined;
afterEach(() => {
	restore?.();
	restore = undefined;
});

const summary = {
	components: [{ name: 'Actions', status: 'major_outage', group: false }],
	incidents: [],
};

function workerdFetch(): { input: unknown; init: unknown }[] {
	const calls: { input: unknown; init: unknown }[] = [];
	const strict = function(this: unknown, input: unknown, init: unknown) {
		if (this !== undefined && this !== globalThis) {
			throw new TypeError('Illegal invocation: function called with incorrect `this` reference.');
		}
		calls.push({ input, init });
		return Promise.resolve(Response.json(summary));
	};
	const spy = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(strict, { preconnect: fetch.preconnect }));
	restore = () => spy.mockRestore();
	return calls;
}

test('a stored platform fetch forwards its input and options when called as a method', async () => {
	const calls = workerdFetch();
	const holder: { transport: Fetcher } = { transport: platformFetch };
	const init = { signal: new AbortController().signal };
	const response = await holder.transport('https://www.githubstatus.com/api/v2/summary.json', init);
	expect(await response.json()).toEqual(summary);
	expect(calls).toHaveLength(1);
	expect(calls[0]?.input).toBe('https://www.githubstatus.com/api/v2/summary.json');
	expect(calls[0]?.init).toBe(init);
});

test('the global fetch stored on an object fails when called as a method', () => {
	workerdFetch();
	const holder: { transport: Fetcher } = { transport: globalThis.fetch };
	expect(() => holder.transport('https://www.githubstatus.com/api/v2/summary.json')).toThrow('Illegal invocation');
});

test('the deployed Worker accepts the redirect mode used by GitHub Git requests', async () => {
	const child = Bun.spawn([
		'node',
		'--experimental-strip-types',
		'--input-type=module',
		'--eval',
		`import { convertV4MiniflareOptions, Miniflare } from 'miniflare';
import cloudflare from './cloudflare.config.ts';
const runtime = new Miniflare(convertV4MiniflareOptions({
	cf: false,
	compatibilityDate: cloudflare.worker.compatibilityDate,
	compatibilityFlags: cloudflare.worker.compatibilityFlags,
	modules: true,
	script: "export default { fetch: () => fetch('data:text/plain,ok', { redirect: 'error' }) };",
}));
try {
	const response = await runtime.dispatchFetch('https://probe.test/');
	if (!response.ok) throw new Error(await response.text());
	process.stdout.write(await response.text());
} finally {
	await runtime.dispose();
}`,
	], { cwd: resolve(import.meta.dir, '../..'), stdout: 'pipe', stderr: 'pipe' });
	const [stdout, stderr, code] = await Promise.all([
		new Response(child.stdout).text(),
		new Response(child.stderr).text(),
		child.exited,
	]);
	expect(code, stderr).toBe(0);
	expect(stdout).toBe('ok');
}, 15_000);

test('a World reads GitHub status as operational through its own network', async () => {
	expect(await world.run(githubOutage)).toBeUndefined();
});

test('a World reads GitHub status as operational through the default application transport', async () => {
	expect(await Effect.runPromise(githubOutage.pipe(Effect.provide(applicationLayerFromUnparsedBindings(world.env)))))
		.toBeUndefined();
});

test('the dashboard reads GitHub status through the default application transport', async () => {
	const calls = workerdFetch();
	const outage = await Effect.runPromise(
		githubOutage.pipe(Effect.provide(applicationLayerFromUnparsedBindings(world.env))),
	);
	expect(outage?.description).toBe('GitHub reports problems with Actions');
	expect(calls.map(call => call.input)).toEqual(['https://www.githubstatus.com/api/v2/summary.json']);
});
