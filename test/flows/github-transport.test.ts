import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { repositoryNameParts } from '@/domain/repository-name.ts';
import { githubApiOrigin, githubUserAgent } from '@/github/origins.ts';
import { GitHubRejection, gitHubRequest } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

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
	const failure = await Effect.runPromise(Effect.flip(gitHubRequest(transport, '/repos/octo/widget', 'token', 'POST')));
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
	await Effect.runPromise(gitHubRequest(transport, '/repos/octo/widget', 'token'));
	expect(requests).toEqual([{ url: `${githubApiOrigin}/repos/octo/widget`, userAgent: githubUserAgent }]);
});

test('a repository name splits into its owner and repository only when it is a valid full name', () => {
	expect(repositoryNameParts('octo/widget')).toEqual({ owner: 'octo', repository: 'widget' });
	expect(repositoryNameParts('octo/..')).toBeUndefined();
	expect(repositoryNameParts('widget')).toBeUndefined();
	expect(repositoryNameParts('octo/widget/extra')).toBeUndefined();
});
