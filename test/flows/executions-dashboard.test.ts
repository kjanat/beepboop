import { expect, spyOn, test } from 'bun:test';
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

async function renderRuns(ray?: string) {
	const ctx = await context(ray);
	const container = await experimental_AstroContainer.create();
	const response = await onRequest(
		ctx,
		() =>
			container.renderToResponse(Section, {
				partial: false,
				request: ctx.request,
				params: ctx.params,
				locals: ctx.locals,
			}),
	);
	if (!response) throw new Error('Expected the Executions page');
	return response;
}

test('the signed-in Executions page still renders when GitHub status fails and correlates all reads with the Ray ID', async () => {
	world.network.serve('www.githubstatus.com', () => Response.json({ error: 'unavailable' }, { status: 503 }));
	const logs = loggedErrors();
	const ray = '8e3b2f3ac04c2eba-AMS';
	const response = await renderRuns(ray);
	const html = await response.text();
	expect(response.status).toBe(200);
	expect(response.headers.get('Cache-Control')).toBe('no-store');
	expect(html).toMatch(/<!doctype html>/i);
	expect(html).toContain('No runs yet');
	expect(html).toContain('HTTP 503');
	expect(html).toContain('data-executions-latest');
	expect(html).toContain('Open GitHub Status');
	const trace = response.headers.get('X-Beepboop-Request-Id');
	expect(trace).toBeString();
	const ok = { ms: expect.any(Number), outcome: 'ok' };
	expect(logs.events()).toContainEqual(expect.objectContaining({
		event: 'dashboard.executions',
		trace,
		ray,
		status: 200,
		steps: {
			authentication: ok,
			repositories: ok,
			executions: ok,
			'completion-evidence': ok,
			'attempt-evidence': ok,
			'github-status': expect.objectContaining({ outcome: 'failed', error: expect.stringContaining('HTTP 503') }),
			render: ok,
		},
	}));
});

test('a later status check can show a real outage after connection and schema failures', async () => {
	let attempts = 0;
	world.network.serve('www.githubstatus.com', () => {
		if (++attempts === 1) {
			throw new TypeError('fetch failed', { cause: Object.assign(new Error('test socket closed'), { code: 'ECONNRESET' }) });
		}
		if (attempts === 2) return Response.json({ components: 'private upstream detail', incidents: [] });
		return Response.json({ components: [{ name: 'Actions', status: 'major_outage', group: false }], incidents: [] });
	});
	const logs = loggedErrors();
	const disconnected = await renderRuns();
	const malformed = await renderRuns();
	const recovered = await renderRuns();
	const events = logs.events();
	const html = await disconnected.text();
	expect(html).toContain('No runs yet');
	expect(html).toContain('test socket closed (ECONNRESET)');
	const invalid = await malformed.text();
	expect(invalid).toContain('string for components');
	expect(invalid).not.toContain('private upstream detail');
	for (const [response, diagnostic] of [[disconnected, 'test socket closed'], [malformed, 'Expected array']] as const) {
		expect(events).toContainEqual(expect.objectContaining({
			trace: response.headers.get('X-Beepboop-Request-Id'),
			steps: expect.objectContaining({
				'github-status': expect.objectContaining({ cause: expect.stringContaining(diagnostic) }),
			}),
		}));
	}
	expect(await recovered.text()).toContain('GitHub reports problems with Actions');
	expect(attempts).toBe(3);
});

test('a response read error retains its cause and malformed JSON is identified separately', async () => {
	let attempts = 0;
	spyOn(globalThis, 'fetch').mockImplementation(Object.assign(
		async (input: string | URL | Request, init?: RequestInit) => {
			const url = new URL(input instanceof Request ? input.url : input);
			if (url.hostname !== 'www.githubstatus.com') return world.network.fetch(input, init);
			if (++attempts === 1) {
				return new Response(new ReadableStream({
					start(controller) {
						controller.error(new Error('connection reset while reading response'));
					},
				}));
			}
			return new Response('invalid JSON', { headers: { 'content-type': 'application/json' } });
		},
		{ preconnect: fetch.preconnect },
	));
	const disconnected = await renderRuns();
	expect(await disconnected.text()).toContain('Could not read the GitHub Status summary (HTTP 200): connection reset');
	const malformed = await renderRuns();
	expect(await malformed.text()).toContain('GitHub Status returned malformed JSON (HTTP 200).');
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
		return Response.json({ components: [{ name: 'Actions', status: 'major_outage', group: false }], incidents: [] });
	});
	const pending = world.run(githubOutage);
	await started.promise;
	try {
		const outage = await world.run(githubOutage);
		expect(outage?.components).toEqual([{ name: 'Actions', status: 'major outage' }]);
	} finally {
		first.resolve(Response.json({ components: [], incidents: [] }));
		await pending;
	}
	expect((await world.run(githubOutage))?.components).toEqual([{ name: 'Actions', status: 'major outage' }]);
	expect(checks).toBe(2);
});

test('a failed completion lookup returns a retry link instead of rendering runs with incomplete evidence', async () => {
	const ctx = await context();
	spyOn(Store.prototype, 'completionEvidence').mockReturnValue(Effect.fail(upstream('d1', 'evidence read failed')));
	const logs = loggedErrors();
	const response = await onRequest(ctx, async () => new Response('Should not render'));
	if (!response) throw new Error('Expected a retry page');
	expect(response.status).toBe(503);
	const html = await response.text();
	expect(html).toMatch(/<!doctype html>/i);
	expect(html).toContain('href="/executions?repository=octo%2Fwidget&#38;execution=selected">Retry');
	expect(html).toContain('evidence read failed');
	expect(logs.events()).toContainEqual(expect.objectContaining({
		steps: expect.objectContaining({
			'completion-evidence': expect.objectContaining({ outcome: 'failed', error: 'evidence read failed' }),
		}),
	}));
});

test('a failed HTML stream replaces the partial page and reports the render error', async () => {
	const logs = loggedErrors();
	const response = await onRequest(await context(), async () =>
		new Response(new ReadableStream<Uint8Array>({
			start(controller) {
				controller.enqueue(new TextEncoder().encode('<p>Partial runs</p>'));
			},
			pull(controller) {
				controller.error(new Error('Missing <run> template'));
			},
		})));
	const events = logs.events();
	if (!response) throw new Error('Expected a retry page');
	expect(response.status).toBe(503);
	const html = await response.text();
	expect(html).not.toContain('Partial runs');
	expect(html).toContain('Missing &#60;run&#62; template');
	expect(html).toContain('Retry');
	expect(events).toContainEqual(expect.objectContaining({
		trace: response.headers.get('X-Beepboop-Request-Id'),
		steps: expect.objectContaining({
			render: expect.objectContaining({ outcome: 'failed', cause: expect.stringContaining('Missing <run> template') }),
		}),
	}));
});

test.each(['authentication', 'executions', 'render', 'github-status'] as const)(
	'a stalled %s step ends within the dashboard budget',
	async step => {
		const ctx = await context();
		const started = Promise.withResolvers<void>();
		let stopped = false;
		if (step === 'executions') {
			spyOn(Store.prototype, 'readExecutions').mockReturnValue(
				Effect.sync(() => started.resolve()).pipe(
					Effect.andThen(Effect.never),
					Effect.ensuring(Effect.sync(() => {
						stopped = true;
					})),
				),
			);
		}
		if (step === 'github-status' || step === 'authentication') {
			world.network.serve(step === 'authentication' ? new URL(issuer).host : 'www.githubstatus.com', request => {
				request.signal.addEventListener('abort', () => {
					stopped = true;
				});
				started.resolve();
				return new Promise<Response>(() => {});
			});
		}
		const render = async () =>
			step !== 'render'
				? new Response('Workflow runs')
				: new Response(new ReadableStream<Uint8Array>(
					{
						pull() {
							started.resolve();
						},
						cancel() {
							stopped = true;
						},
					},
					{ highWaterMark: 0 },
				));
		const logs = loggedErrors();
		const optional = step === 'github-status';
		const ms = optional ? 1000 : step === 'authentication' ? 5000 : 8000;
		const response = await Effect.runPromise(
			Effect.gen(function*() {
				yield* TestClock.setTime(epoch);
				const pending = yield* Effect.forkChild(executionsDashboard(ctx, render));
				yield* Effect.promise(() => started.promise);
				yield* TestClock.adjust(ms);
				return yield* Fiber.join(pending);
			}).pipe(Effect.provide(Layer.merge(TestClock.layer(), jsonLogging))),
		);
		expect(response.status).toBe(optional ? 200 : step === 'authentication' ? 503 : 504);
		expect(stopped).toBe(true);
		const html = await response.text();
		if (optional) expect(html).toBe('Workflow runs');
		else {
			expect(html).toContain('Retry');
			if (step === 'authentication') expect(html).toContain('session signing keys');
			else {
				expect(html).toContain(step === 'executions' ? 'database' : 'rendering the page');
				expect(html).toContain(`timed out after ${ms / 1000} seconds`);
			}
			expect(html).toContain(String(response.headers.get('X-Beepboop-Request-Id')));
		}
		expect(logs.events()).toContainEqual(expect.objectContaining({
			ms,
			steps: expect.objectContaining({
				[step]: expect.objectContaining({ ms, outcome: step === 'authentication' ? 'failed' : 'timeout' }),
			}),
		}));
	},
);
