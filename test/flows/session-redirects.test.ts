import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { postJson } from '@/actions/session.ts';
import { cliToken } from '@/auth/session-secrets.ts';
import { Client } from '@/cli/client/api.ts';
import { temporaryDirectory } from '@/tooling/runtime.ts';

test('the CLI signs in and reads the saved session through redirected endpoints', async () => {
	const token = cliToken();
	using server = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		routes: {
			'/auth/cli/token': request => Response.redirect(new URL('/token', request.url), 307),
			'/token': { POST: () => Response.json({ token }) },
			'/auth/cli/status': request => Response.redirect(new URL('/status', request.url), 302),
			'/status': request =>
				request.headers.get('authorization') === `Bearer ${token}`
					? Response.json({ subject: 'octo' })
					: new Response(null, { status: 401 }),
		},
	});
	const session = await Effect.runPromise(Effect.scoped(Effect.gen(function*() {
		const client = yield* Client.at(server.url.origin, yield* temporaryDirectory('beepboop-login-'));
		yield* client.login(() => Effect.void);
		return yield* client.status();
	})));
	expect(session).toEqual({ subject: 'octo' });
});

test('the Actions client posts the workflow payload to a moved endpoint', async () => {
	using server = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		routes: {
			'/api/workflow/report': request => Response.redirect(new URL('/report', request.url), 308),
			'/report': { POST: async request => Response.json(await request.json()) },
		},
	});
	const response = await Effect.runPromise(postJson(server.url, '/api/workflow/report', 'synthetic', '{"runId":7}'));
	expect(await response.json()).toEqual({ runId: 7 });
});
