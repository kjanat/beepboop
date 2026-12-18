import { expect, test } from 'bun:test';
import { Effect, Schedule, Schema } from 'effect';
import { GraphQL } from 'effect/graphql';
import { repositoryNameParts } from '@/domain/repository-name.ts';
import { githubGraphql } from '@/github/graphql.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import { workflowRunSchema } from '@/github/resources.ts';
import { GitHubRejection, githubEndpoint } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { TransientBackoff } from '@/kernel/http/retry.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';

function answering(status: number, message: string, headers: Record<string, string> = {}) {
	const requests: { url: string; userAgent: string | null }[] = [];
	const transport: Fetcher = async (input, init) => {
		requests.push({ url: String(input), userAgent: new Headers(init?.headers).get('user-agent') });
		return Response.json({ message }, { status, headers });
	};
	return { requests, transport };
}

async function rejection(status: number, message: string, headers?: Record<string, string>) {
	const { transport } = answering(status, message, headers);
	const failure = await Effect.runPromise(
		Effect.flip(
			githubEndpoint(transport, 'token', 'POST /repos/{owner}/{repo}/issues', {
				owner: 'octo',
				repo: 'widget',
				title: 'x',
			}),
		),
	);
	if (!(failure instanceof GitHubRejection)) throw new Error('Expected a GitHub rejection');
	return failure;
}

test('GitHub rejections name the problem their status describes', async () => {
	expect((await rejection(401, 'Bad credentials')).problem).toEqual({
		code: 'forbidden',
		reason: expect.stringContaining('Bad credentials'),
	});
	expect((await rejection(403, 'Resource not accessible by integration')).problem.code).toBe('forbidden');
	const limited = await rejection(403, 'API rate limit exceeded', { 'retry-after': '30' });
	expect(limited.problem).toEqual({ code: 'upstream', service: 'github', retryable: true });
	expect(limited.retryAt).toBeNumber();
	expect((await rejection(429, 'Too many requests')).problem.code).toBe('upstream');
	const unprocessable = await rejection(422, 'Validation Failed');
	expect(unprocessable.problem.code).toBe('precondition');
	expect(unprocessable.status).toBe(422);
});

test('GitHub requests go to the API origin with the Beepboop user agent', async () => {
	const { requests, transport } = answering(200, 'ok');
	await Effect.runPromise(
		githubEndpoint(transport, 'token', 'GET /repos/{owner}/{repo}', { owner: 'octo', repo: 'widget' }),
	);
	expect(requests).toEqual([{ url: `${githubApiOrigin}/repos/octo/widget`, userAgent: githubUserAgent }]);
});

test('requests preserve manual redirects, JSON encoding and empty response behavior', async () => {
	const seen: Array<{ method?: string; redirect?: RequestRedirect; body: string }> = [];
	const transport: Fetcher = async (input, init) => {
		seen.push({ method: init?.method, redirect: init?.redirect, body: await new Response(init?.body).text() });
		const path = new URL(String(input)).pathname;
		if (path === '/users/absent') return new Response(null, { status: 404 });
		if (path === '/users/empty') return new Response(null, { status: 204 });
		if (path === '/users/redirect') return Response.redirect('https://elsewhere.test/secret');
		return new Response('{"ok":true}');
	};
	const run = Effect.runPromise;
	expect(
		await run(
			githubEndpoint(transport, 'token', 'POST /repos/{owner}/{repo}/issues', {
				owner: 'octo',
				repo: 'widget',
				title: 'x',
			}),
		),
	).toEqual({ ok: true });
	expect(await run(githubEndpoint(transport, 'token', 'GET /users/{username}', { username: 'absent' }))).toBeNull();
	expect(await run(githubEndpoint(transport, 'token', 'GET /users/{username}', { username: 'empty' }))).toBeNull();
	const redirect = await run(
		Effect.flip(githubEndpoint(transport, 'token', 'GET /users/{username}', { username: 'redirect' })),
	);
	expect(redirect.message).toContain('HTTP 302');
	expect(seen).toHaveLength(4);
	expect(seen.every(request => request.redirect === 'manual')).toBe(true);
	expect(seen[0]).toEqual({ method: 'POST', redirect: 'manual', body: '{"title":"x"}' });
});

test('GraphQL distinguishes invalid variables from a malformed GitHub response', async () => {
	const operation = GraphQL.query('Viewer', {
		document: 'query Viewer($login: String!) { user(login: $login) { id } }',
		variables: Schema.Struct({ login: Schema.NonEmptyString }),
		result: Schema.Struct({ user: Schema.Struct({ id: Schema.String }) }),
	});
	let calls = 0;
	const transport: Fetcher = async () => {
		calls++;
		return Response.json({ data: { user: {} } });
	};
	const failure = (login: string) =>
		Effect.runPromise(Effect.flip(githubGraphql(transport, 'token', operation, { login })));
	expect((await failure('')).problem.code).toBe('invalid');
	expect(calls).toBe(0);
	const response = await failure('octo');
	expect(response.problem).toMatchObject({ code: 'upstream', service: 'github' });
	expect(response.message).toContain('Viewer');
	expect(response.cause).toMatchObject({ _tag: 'GraphQLSchemaError', stage: 'response' });
	expect(calls).toBe(1);
});

test('only REST reads and explicit GraphQL queries retry server failures', async () => {
	for (
		const [operation, expected] of [
			[undefined, 3],
			[
				GraphQL.query('Read', { document: `\
# Read viewer
query Read { viewer { login } }`, result: Schema.Unknown }),
				3,
			],
			[GraphQL.mutation('Change', { document: 'mutation Change { example }', result: Schema.Unknown }), 1],
		] as const
	) {
		let calls = 0;
		const transport: Fetcher = async () => {
			calls++;
			return Response.json({ message: 'unavailable' }, { status: 503 });
		};
		const work = operation
			? githubGraphql(transport, 'token', operation, {})
			: githubEndpoint(transport, 'token', 'GET /app');
		await Effect.runPromise(Effect.flip(work).pipe(Effect.provideService(TransientBackoff, () => Schedule.forever)));
		expect(calls).toBe(expected);
	}
});

test('a repository name splits into its owner and repository only when it is a valid full name', () => {
	expect(repositoryNameParts('octo/widget')).toEqual({ owner: 'octo', repository: 'widget' });
	expect(repositoryNameParts('octo/..')).toBeUndefined();
	expect(repositoryNameParts('widget')).toBeUndefined();
	expect(repositoryNameParts('octo/widget/extra')).toBeUndefined();
});

test('a workflow run keeps a status, conclusion and event that GitHub adds later', () => {
	const run = decodeSync(workflowRunSchema, {
		id: 1,
		repository: { id: 2 },
		display_title: 'Release',
		path: '.github/workflows/release.yml',
		event: 'future_event',
		status: 'future_status',
		conclusion: 'future_conclusion',
		head_sha: 'a'.repeat(40),
		head_branch: null,
		run_attempt: 1,
	});
	expect([run.event, run.status, run.conclusion].map(value => String(value))).toEqual([
		'future_event',
		'future_status',
		'future_conclusion',
	]);
	expect(decodeSync(workflowRunSchema, { ...run, status: 'completed', conclusion: 'success' }).conclusion).toBe(
		'success',
	);
});
