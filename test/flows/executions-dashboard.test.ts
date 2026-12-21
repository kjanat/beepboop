import { expect, mock, spyOn, test } from 'bun:test';
import { loggedErrors } from '@root/test/support/process.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, epoch, issuer, origin } from '@root/test/support/world.ts';
import { experimental_AstroContainer } from 'astro/container';
import { createContext } from 'astro/middleware';
import { Effect, Fiber, Layer } from 'effect';
import { TestClock } from 'effect/testing';
import { Store } from '@/automation/store.ts';
import { upstream } from '@/domain/problems/domain-error.ts';
import { jsonLogging } from '@/kernel/logging/json-logging.ts';
import { onRequest } from '@/middleware.ts';
import Section from '@/pages/[section].astro';
import { executionsDashboard } from '@/server/dashboard.ts';
import { githubOutage } from '@/server/github-status.ts';

let world: World;
eachWorld(created => {
	world = created;
});

async function context(ray?: string) {
	const request = new Request(`${origin}/executions?repository=octo%2Fwidget&execution=selected`, {
		headers: { cookie: await world.adminCookie(), ...(ray ? { 'cf-ray': ray } : {}) },
	});
	return createContext({ request, params: { section: 'executions' }, locals: {}, defaultLocale: 'en' });
}

test('anonymous requests go to login before loading or rendering any runs', async () => {
	const ctx = await context();
	ctx.request.headers.delete('cookie');
	const reads = spyOn(Store.prototype, 'readExecutions');
	const response = await onRequest(ctx, async () => new Response('Should not render'));
	expect(response?.status).toBe(302);
	expect(response?.headers.get('Location')).toContain('/auth/login?return=%2Fexecutions');
	expect(reads).not.toHaveBeenCalled();
});

const operational = {
	status: { indicator: 'none', description: 'All Systems Operational' },
	components: [],
	incidents: [],
};
const outage = { ...operational, components: [{ name: 'Actions', status: 'major_outage', group: false }] };

async function renderRuns(status = 200, next?: () => Promise<Response>) {
	const ray = '8e3b2f3ac04c2eba-AMS';
	const ctx = await context(ray);
	const logs = loggedErrors();
	const response = await onRequest(
		ctx,
		next ?? (async () => {
			const container = await experimental_AstroContainer.create();
			const { request, params, locals } = ctx;
			return container.renderToResponse(Section, { partial: false, request, params, locals });
		}),
	);
	const [event] = logs.events();
	if (!response) throw new Error('Expected the Executions page');
	const html = await response.text();
	expect(response.status).toBe(status);
	expect(response.headers.get('Cache-Control')).toBe('no-store');
	expect(html).toMatch(/<!doctype html>/i);
	const trace = response.headers.get('X-Beepboop-Request-Id');
	expect(trace).toBeString();
	expect(event).toMatchObject({ event: 'dashboard.executions', trace, ray, status });
	return { html, event };
}

test('GitHub Status failure keeps polling active and correlates all dashboard reads', async () => {
	world.network.serve('www.githubstatus.com', () => new Response(null, { status: 503 }));
	const { html, event } = await renderRuns();
	expect(html).toContain('No runs yet');
	expect(html).toContain('HTTP 503');
	expect(html).toContain('data-executions-latest');
	expect(html).toContain('Open GitHub Status');
	const ok = { ms: expect.any(Number), outcome: 'ok' };
	expect(event).toMatchObject({
		steps: {
			authentication: ok,
			repositories: ok,
			executions: ok,
			'completion-evidence': ok,
			'attempt-evidence': ok,
			'github-status': { outcome: 'failed', error: expect.stringContaining('HTTP 503') },
			render: ok,
		},
	});
});

test('GitHub Status reports distinct failures and later shows a recovered outage check', async () => {
	const reset = Object.assign(new Error('socket closed'), { code: 'ECONNRESET' });
	const responses = [
		() => {
			throw new TypeError('fetch failed', { cause: reset });
		},
		() => new Response(new ReadableStream({ start: controller => controller.error(new Error('body read failed')) })),
		() => new Response('invalid JSON'),
		() => Response.json({ ...operational, components: 'invalid field' }),
		() => Response.json({ ...operational, components: [{ name: 'Actions', status: 'major_outage' }] }),
		() => Response.json(outage),
	];
	spyOn(globalThis, 'fetch').mockImplementation(Object.assign(
		async (input: string | URL | Request, init?: RequestInit) =>
			new URL(input instanceof Request ? input.url : input).hostname === 'www.githubstatus.com'
				? responses.shift()?.() ?? new Response(null, { status: 500 })
				: world.network.fetch(input, init),
		{ preconnect: fetch.preconnect },
	));
	for (
		const [message, cause] of [
			['socket closed (ECONNRESET)', 'socket closed'],
			['Could not read the GitHub Status summary (HTTP 200): body read failed', 'body read failed'],
			['GitHub Status returned malformed JSON (HTTP 200).', 'SyntaxError'],
			['string for components', 'Expected array'],
			['omitted components.0.group', 'Missing key'],
		] as const
	) {
		const { html, event } = await renderRuns();
		expect(html).toContain(message);
		expect(event).toMatchObject({ steps: { 'github-status': { cause: expect.stringContaining(cause) } } });
	}
	expect((await renderRuns()).html).toContain('GitHub reports problems with Actions');
	expect(responses).toHaveLength(0);
});

test('one stalled GitHub status request cannot block a second request or overwrite its completed check', async () => {
	const started = Promise.withResolvers<void>();
	const first = Promise.withResolvers<Response>();
	let checks = 0;
	world.network.serve('www.githubstatus.com', () => {
		if (++checks === 1) {
			started.resolve();
			return first.promise;
		}
		return Response.json(outage);
	});
	const pending = world.run(githubOutage);
	await started.promise;
	try {
		expect((await world.run(githubOutage))?.components).toEqual([{ name: 'Actions', status: 'major outage' }]);
	} finally {
		first.resolve(Response.json(operational));
		await pending;
	}
	expect((await world.run(githubOutage))?.components).toEqual([{ name: 'Actions', status: 'major outage' }]);
	expect(checks).toBe(2);
});

test.each(['completion-evidence', 'render'] as const)(
	'a failed %s step returns a retry page with the cause',
	async step => {
		const rendering = step === 'render';
		const cause = rendering ? 'Missing <run> template' : 'evidence read failed';
		if (!rendering) {
			spyOn(Store.prototype, 'completionEvidence').mockReturnValue(Effect.fail(upstream('d1', cause)));
		}
		const { html, event } = await renderRuns(503, async () =>
			new Response(new ReadableStream<Uint8Array>({
				start: controller => controller.enqueue(new TextEncoder().encode('<p>Partial runs</p>')),
				pull: controller => controller.error(new Error(cause)),
			})));
		expect(html).not.toContain('Partial runs');
		expect(html).toContain(rendering ? 'Missing &#60;run&#62; template' : cause);
		expect(html).toContain('href="/executions?repository=octo%2Fwidget&#38;execution=selected">Retry');
		expect(event).toMatchObject({ steps: { [step]: { outcome: 'failed', cause: expect.stringContaining(cause) } } });
	},
);

test.each(
	[
		['authentication', 5000, 503, 'session signing keys'],
		['executions', 8000, 504, 'database'],
		['render', 8000, 504, 'rendering the page'],
		['github-status', 1000, 200, 'Workflow runs'],
	] as const,
)('a stalled %s step ends within the dashboard budget', async (step, ms, status, message) => {
	const ctx = await context();
	const started = Promise.withResolvers<void>();
	const stopped = mock();
	function stall(signal: AbortSignal): Promise<never> {
		signal.addEventListener('abort', stopped);
		started.resolve();
		return new Promise(() => {});
	}
	if (step === 'executions') spyOn(Store.prototype, 'readExecutions').mockReturnValue(Effect.promise(stall));
	if (step === 'github-status' || step === 'authentication') {
		const host = step === 'authentication' ? new URL(issuer).host : 'www.githubstatus.com';
		world.network.serve(host, request => stall(request.signal));
	}
	const render = async () => {
		if (step !== 'render') return new Response('Workflow runs');
		const stream = { pull: () => started.resolve(), cancel: stopped };
		return new Response(new ReadableStream<Uint8Array>(stream, { highWaterMark: 0 }));
	};
	const logs = loggedErrors();
	const response = await Effect.runPromise(
		Effect.gen(function*() {
			yield* TestClock.setTime(epoch);
			const pending = yield* Effect.forkChild(executionsDashboard(ctx, render));
			yield* Effect.promise(() => started.promise);
			yield* TestClock.adjust(ms);
			return yield* Fiber.join(pending);
		}).pipe(Effect.provide(Layer.merge(TestClock.layer(), jsonLogging))),
	);
	const [event] = logs.events();
	expect(response.status).toBe(status);
	expect(stopped).toHaveBeenCalled();
	const html = await response.text();
	expect(html).toContain(message);
	if (status !== 200) {
		expect(html).toContain('Retry');
		expect(html).toContain(String(response.headers.get('X-Beepboop-Request-Id')));
	}
	if (status === 504) expect(html).toContain(`timed out after ${ms / 1000} seconds`);
	const outcome = step === 'authentication' ? 'failed' : 'timeout';
	expect(event).toMatchObject({ ms, steps: { [step]: { ms, outcome } } });
});
