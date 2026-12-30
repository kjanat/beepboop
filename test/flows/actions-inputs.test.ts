import { expect, spyOn, test } from 'bun:test';
import { Effect, Result } from 'effect';
import { preparationMode } from '@/actions/prepare.ts';
import { executionIdFrom, failureOf, requestBody } from '@/actions/protocol.ts';
import { credentialEnvironmentInput } from '@/actions/publish.ts';
import { pullRequestGitHub } from '@/actions/pull-request.ts';

function warnings(run: () => void): string[] {
	const log = spyOn(console, 'log').mockImplementation(() => {});
	try {
		run();
		return log.mock.calls.map(call => String(call[0]));
	} finally {
		log.mockRestore();
	}
}

test('a workflow can begin without specifying an operation', () => {
	let body: unknown;
	expect(warnings(() => {
		body = Result.getOrThrow(requestBody('begin', { STREAM: 'main', VERSION: '1.2.3' }, 0));
	})).toEqual([]);
	expect(body).toEqual({ stream: 'main', version: '1.2.3' });
	expect(Result.getOrThrow(requestBody('begin', { STREAM: 'main', OPERATION: 'release' }, 0))).toEqual({
		stream: 'main',
		operation: 'release',
	});
});

test('a begin with an execution ID sends only that ID, from the input or the job environment', () => {
	expect(Result.getOrThrow(requestBody('begin', { EXECUTION_ID: 'e1', STREAM: 'main' }, 0))).toEqual({
		executionId: 'e1',
	});
	expect(executionIdFrom({ BEEPBOOP_EXECUTION_ID: 'e2' })).toBe('e2');
	expect(executionIdFrom({ EXECUTION_ID: '', BEEPBOOP_EXECUTION_ID: '' })).toBeUndefined();
});

test('credential aliases are parsed before the request', () => {
	expect(Result.isFailure(requestBody('credentials', { EXECUTION_ID: 'e1', ALIASES: '[1]' }, 0))).toBe(true);
	expect(Result.getOrThrow(requestBody('credentials', { EXECUTION_ID: 'e1', ALIASES: '["npm-token"]' }, 0)))
		.toEqual({ executionId: 'e1', aliases: ['npm-token'] });
});

test('ref publication sends only the bound execution for source releases', () => {
	expect(Result.getOrThrow(requestBody('refs-plan', {
		BEEPBOOP_EXECUTION_ID: 'e1',
		VERSION_TAG: '{"name":"v2"}',
		REF_PLAN: '{"changes":[{}]}',
	}, 0))).toEqual({ executionId: 'e1' });
});

test('artifact publication forwards the receipt without reading a checkout', () => {
	const env = {
		BEEPBOOP_EXECUTION_ID: 'e1',
		DISTRIBUTION_ARTIFACT_ID: '73',
		DISTRIBUTION_ARTIFACT_DIGEST: 'a'.repeat(64),
	};
	expect(Result.getOrThrow(requestBody('refs-plan', env, 0))).toEqual({
		executionId: 'e1',
		artifact: { id: 73, digest: env.DISTRIBUTION_ARTIFACT_DIGEST },
	});
	expect(Result.isFailure(requestBody('refs-plan', { ...env, DISTRIBUTION_PATHS: '["dist/index.js"]' }, 0))).toBe(true);
	expect(Result.isFailure(requestBody('refs-plan', { ...env, DISTRIBUTION_ARTIFACT_DIGEST: '' }, 0))).toBe(true);
});

test('registry authentication defaults to the current job and accepts an explicit execution ID', () => {
	const request = { aliases: [], auth: true };
	expect(Result.getOrThrow(requestBody('credentials', {}, 0))).toEqual(request);
	expect(Result.isFailure(requestBody('credentials', { PUBLISHER: 'GITHUB_TOKEN' }, 0))).toBe(true);
	const env = { BEEPBOOP_EXECUTION_ID: 'e1', EXECUTION_ID: 'e2' };
	expect(Result.getOrThrow(requestBody('credentials', env, 0))).toEqual({ ...request, executionId: 'e2' });
});

test('registry requests select one package or npm organization without a release or aliases', () => {
	const registry = { ecosystem: 'npm', access: 'read', organization: 'octo' };
	const REGISTRY = JSON.stringify(registry);
	expect(Result.getOrThrow(requestBody('credentials', { REGISTRY }, 0))).toEqual({ aliases: [], registry });
	expect(Result.getOrThrow(requestBody('credentials', { REGISTRY, BEEPBOOP_EXECUTION_ID: 'e1' }, 0)))
		.toEqual({ aliases: [], registry });
	for (const PUBLISHER of ['cargo', 'GITHUB_TOKEN']) {
		expect(Result.isFailure(requestBody('credentials', { REGISTRY, PUBLISHER }, 0))).toBe(true);
	}
	for (const conflict of [
		{ ALIASES: '["npm-token"]' },
		{ EXECUTION_ID: 'e1' },
		{ PURL: 'pkg:npm/widget' },
	]) {
		const result = requestBody('credentials', { REGISTRY, ...conflict }, 0);
		expect(Result.isFailure(result) && result.failure.message).toContain('Use registry without');
	}
	for (const invalid of [
		{ ...registry, package: 'widget' },
		{ ...registry, ecosystem: 'cargo' },
		{ ...registry, access: 'stage' },
		{ ecosystem: 'cargo', access: 'stage', package: 'widget' },
		{ ecosystem: 'npm', access: 'write' },
	]) {
		expect(Result.isFailure(requestBody('credentials', { REGISTRY: JSON.stringify(invalid) }, 0))).toBe(true);
	}
});

test('a failure body that is no error envelope reports only the HTTP status', async () => {
	const failure = await Effect.runPromise(failureOf(Response.json(['unexpected'], { status: 500 })));
	expect(failure).toEqual({ message: 'Beepboop request failed: HTTP 500', retryable: false });
	const upstream = await Effect.runPromise(
		failureOf(Response.json({ error: 'GitHub is down', problem: { code: 'upstream' } }, { status: 502 })),
	);
	expect(upstream).toEqual({ message: 'Beepboop request failed: HTTP 502 upstream: GitHub is down', retryable: true });
});

test('the deprecated credentials input of the publish action still maps credentials and warns', () => {
	expect(warnings(() => {
		expect(credentialEnvironmentInput({ CREDENTIAL_ENV: '{"NPM_TOKEN":"npm-token"}' })).toBe(
			'{"NPM_TOKEN":"npm-token"}',
		);
		expect(credentialEnvironmentInput({})).toBe('{}');
	})).toEqual([]);
	let mapped = '';
	expect(warnings(() => {
		mapped = credentialEnvironmentInput({ CREDENTIAL_ENV: '{}', DEPRECATED_CREDENTIALS: '{"NPM_TOKEN":"old"}' });
	})).toEqual(['::warning::The credentials input of actions/publish is deprecated; use credential-env']);
	expect(mapped).toBe('{"NPM_TOKEN":"old"}');
});

test('preparation accepts either phase or both together', () => {
	for (const mode of ['apply', 'submit', 'combined'] as const) {
		expect(Result.getOrThrow(preparationMode(mode))).toBe(mode);
	}
	const refused = preparationMode('merge');
	expect(Result.isFailure(refused) && refused.failure.message).toBe(
		'Preparation mode must be apply, submit or combined',
	);
});

test('the pull request action refuses GitHub requests after its budget ends', async () => {
	let requested = false;
	const github = pullRequestGitHub('token', () => {
		requested = true;
		return Promise.resolve(Response.json({}));
	}, Date.now() - 1);
	const failure = await Effect.runPromise(
		Effect.flip(github.endpoint('GET /repos/{owner}/{repo}', { owner: 'octo', repo: 'widget' })),
	);
	expect(failure.message).toBe('The pull request action exceeded its 5-minute budget; inspect the branch and rerun');
	expect(requested).toBe(false);
});
