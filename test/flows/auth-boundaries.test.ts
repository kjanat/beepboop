import { expect, test } from 'bun:test';
import { loggedErrors } from '@root/test/support/process.ts';
import { widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { Effect, Exit, Layer, Result, Schema } from 'effect';
import { requestBody } from '@/actions/protocol.ts';
import { requestCookies } from '@/auth/cookies.ts';
import { applicationLayerFromUnparsedBindings } from '@/automation/service.ts';

let world: World;
eachWorld(created => {
	world = created;
});

async function workflowToken(body: Record<string, unknown>): Promise<{ status: number; bot: unknown }> {
	const repository = widget(world.github);
	const { sha } = world.github.push(repository, { 'README.md': 'widget\n' }, 'Touch the readme');
	const bearer = await world.runToken({ repository, runId: 7, sha, file: 'release.yml' });
	const response = await world.handle(
		new Request(`${origin}/api/workflow/token`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ permissions: { contents: 'read' }, ...body }),
		}),
	);
	const decoded = Schema.decodeUnknownSync(Schema.Struct({ bot: Schema.optional(Schema.Unknown) }))(
		await response.json(),
	);
	return { status: response.status, bot: decoded.bot };
}

test('a token request names the bot identity by includeBotIdentity or by the deprecated identity field', async () => {
	expect(await workflowToken({})).toEqual({ status: 200, bot: undefined });
	for (const [body, warned] of [[{ includeBotIdentity: true }, false], [{ identity: true }, true]] as const) {
		const logs = loggedErrors();
		const issued = await workflowToken(body);
		expect(issued.status).toBe(200);
		expect(issued.bot).toMatchObject({ login: expect.stringMatching(/\[bot\]$/) });
		const deprecation = expect.objectContaining({
			event: 'route.deprecated',
			path: '/api/workflow/token',
			field: 'identity',
			replacement: 'includeBotIdentity',
		});
		if (warned) expect(logs.events()).toContainEqual(deprecation);
		else expect(logs.events()).not.toContainEqual(deprecation);
	}
});

test('an issued workflow token is audited under the run attempt actor', async () => {
	expect((await workflowToken({})).status).toBe(200);
	const row = await world.db.prepare("SELECT actor_json FROM audit WHERE action='token.issued'").first();
	const stored = Schema.decodeUnknownSync(Schema.Struct({ actor_json: Schema.fromJsonString(Schema.Unknown) }))(row);
	expect(stored.actor_json).toEqual({ kind: 'run', runId: 7, repositoryId: expect.any(Number), runAttempt: 1 });
});

test('the token action always asks for the bot identity and parses its purpose', () => {
	expect(Result.getOrThrow(requestBody('token', { TOKEN_PURPOSE: 'publish-actions' }, 0))).toMatchObject({
		purpose: 'publish-actions',
		includeBotIdentity: true,
	});
	const refused = requestBody('token', { TOKEN_PURPOSE: 'publish-everything' }, 0);
	expect(Result.isFailure(refused) && refused.failure.message).toBe('Unknown token purpose publish-everything');
});

test('request cookies keep the first value of each name and skip pairs without a value', () => {
	const cookies = requestCookies(
		new Request(origin, { headers: { Cookie: 'first=1; second = 2 ; first=3; flag' } }),
	);
	expect([...cookies]).toEqual([['first', '1'], ['second', '2']]);
});

test('the application layer refuses an OWNER_ID that is not a positive integer', async () => {
	const exit = await Effect.runPromiseExit(
		Layer.build(applicationLayerFromUnparsedBindings({ ...world.env, OWNER_ID: 'octo' })).pipe(Effect.scoped),
	);
	expect(Exit.isFailure(exit) && String(exit.cause)).toContain('OWNER_ID must be a positive integer');
});

test('a login keeps only a well-formed CLI challenge', async () => {
	const challenge = 'c'.repeat(64);
	for (const [query, stored] of [[challenge, challenge], ['not-a-challenge', null]] as const) {
		world.db.sqlite.run("DELETE FROM ephemeral_documents WHERE kind='login-flow'");
		const login = await world.handle(new Request(`${origin}/auth/login?cli=${query}`));
		expect(login.status).toBe(302);
		const row = world.db.sqlite.query<{ document: string }, []>(
			"SELECT document FROM ephemeral_documents WHERE kind='login-flow'",
		).get();
		expect(
			Schema.decodeUnknownSync(Schema.fromJsonString(Schema.Struct({ cli: Schema.NullOr(Schema.String) })))(
				row?.document,
			),
		).toEqual({ cli: stored });
	}
});
