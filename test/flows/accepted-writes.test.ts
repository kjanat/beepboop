import { expect, test } from 'bun:test';
import { mkdtempDisposableSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { actionOutputs, materialize, runAction, runRuntime, tokenRequest } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { bearer } from '@root/test/support/http.ts';
import { withIdentity } from '@root/test/support/ledger.ts';
import { one } from '@root/test/support/lists.ts';
import { packedRelease } from '@root/test/support/packed-release.ts';
import { withConsoleLog } from '@root/test/support/process.ts';
import { only } from '@root/test/support/releases.ts';
import { widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { Clock, Effect, Fiber, Result } from 'effect';
import { TestClock } from 'effect/testing';
import { run } from '@/actions/client.ts';
import { exchange, modeRoutes } from '@/actions/protocol.ts';
import { pullRequest, refreshPullRequest } from '@/automation/preparation-pull-requests.ts';
import { repositorySnapshot } from '@/discovery/snapshot/repository-snapshot.ts';
import { configurationSchema } from '@/domain/configuration/schema.ts';
import { RepositoryGateway } from '@/github/repository-gateway.ts';
import { pullSchema } from '@/github/resources.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';

let world: World;
eachWorld(created => {
	world = created;
});

test('PR creation succeeds with a stale response head while all later GitHub reads fail', async () => {
	const repository = widget(world.github);
	const background: Promise<void>[] = [];
	const gateway = new RepositoryGateway(world.env, Number(world.env.OWNER_ID), fetch, work => background.push(work));
	const snapshot = await Effect.runPromise(repositorySnapshot(gateway, repository.name, repository.id));
	let created = false;
	const after: string[] = [];
	world.network.serve('api.github.com', async request => {
		const path = new URL(request.url).pathname;
		if (created) {
			after.push(`${request.method} ${path}`);
			return Response.json({ message: 'Unavailable after accepted write' }, { status: 403 });
		}
		const response = await world.github.handle(request);
		if (request.method === 'POST' && path === `/repos/${repository.name}/pulls`) {
			created = true;
			const pull = decodeSync(pullSchema, await response.json());
			return Response.json({ ...pull, head: { ...pull.head, sha: snapshot.sha } }, { status: 201 });
		}
		return response;
	});
	const result = await Effect.runPromise(pullRequest(gateway, {
		snapshot,
		branch: 'release/test',
		title: 'Release',
		body: '',
		edits: [{
			path: 'package.json',
			before: snapshot.files['package.json'] ?? '',
			after: '{"name":"widget","version":"1.1.0"}\n',
		}],
	}));
	expect(result.url).toBe(`https://github.com/${repository.name}/pull/1`);
	expect(result.head).toEqual(one(repository.pulls, 'created PR').head.sha);
	await Promise.all(background);
	expect(after).toEqual([`GET /repos/${repository.name}/labels`]);
});

function begunExecution(repository: { id: number; name: string }) {
	return {
		id: 'release',
		repositoryId: repository.id,
		repository: repository.name,
		stream: 'main',
		operation: 'release',
		state: 'running',
		sourceSha: 'a'.repeat(40),
		updatedAt: 1,
		publications: [],
		requiredPublications: 0,
		configurationWarnings: [],
		publicationUrls: {},
		force: false,
	};
}

test('begin waits for the parent release to finish and stops on failure or timeout', async () => {
	const begun = begunExecution(widget(world.github));
	const pending = { code: 'upstream', service: 'github', retryable: true, reason: 'release-workflow-running' };
	const waiting = () => Response.json({ problem: pending }, { status: 502 });
	const registration = (reply: (attempt: number) => Response) => {
		const times: number[] = [];
		const send = Effect.gen(function*() {
			times.push(yield* Clock.currentTimeMillis);
			return reply(times.length);
		});
		const poll = Effect.gen(function*() {
			const fiber = yield* Effect.forkChild(Effect.result(exchange(modeRoutes.begin, send)));
			yield* TestClock.adjust('3 minutes');
			return { result: yield* Fiber.join(fiber), times };
		});
		return Effect.runPromise(Effect.provide(poll, TestClock.layer()));
	};

	const success = await registration(attempt => attempt <= 4 ? waiting() : Response.json(begun));
	expect(success.times).toEqual([0, 5000, 10000, 15000, 20000]);
	expect(success.result).toMatchObject({ _tag: 'Success', success: { response: { id: 'release' } } });
	const rejected = { error: 'Execution dependencies have not succeeded', problem: { code: 'precondition' } };
	const failed = await registration(attempt => attempt === 1 ? waiting() : Response.json(rejected, { status: 422 }));
	expect(failed.times).toEqual([0, 5000]);
	expect(Result.isFailure(failed.result) && failed.result.failure.message).toContain('dependencies have not succeeded');
	const timeout = await registration(waiting);
	expect(timeout.times).toEqual(Array.from({ length: 25 }, (_, i) => i * 5_000));
	expect(Result.isFailure(timeout.result) && timeout.result.failure.message).toContain('Re-run this job');
	const outage = await registration(() => Response.json({ problem: { code: 'upstream' } }, { status: 502 }));
	expect(outage.times).toEqual([0, 1000, 3000]);
	expect(Result.isFailure(outage.result) && outage.result.failure.message).toContain('HTTP 502 upstream');
});

test('begin uses the supplied workflow for registration, outputs and execution context', async () => {
	using outer = mkdtempDisposableSync(join(tmpdir(), 'beepboop-outer-'));
	using step = mkdtempDisposableSync(join(tmpdir(), 'beepboop-step-'));
	const files = (directory: string) => ({
		RUNNER_TEMP: directory,
		GITHUB_OUTPUT: join(directory, 'output'),
		GITHUB_ENV: join(directory, 'env'),
	});
	const ambient = files(outer.path);
	const supplied = files(step.path);
	writeFileSync(ambient.GITHUB_OUTPUT, 'prior output\n');
	writeFileSync(ambient.GITHUB_ENV, 'prior environment\n');
	const repository = widget(world.github);
	const identity = { repository, runId: 1, sha: world.github.head(repository), file: 'publish.yml' };
	const begun = begunExecution(repository);
	const registrations: unknown[] = [];
	world.network.serve(new URL(origin).host, async request => {
		registrations.push([request.method, new URL(request.url).pathname, await request.json()]);
		return Response.json(begun);
	});
	await withIdentity(
		world,
		identity,
		() => run('begin', { ...tokenRequest, ...supplied, SERVICE_ORIGIN: origin, STREAM: 'main' }),
		{ ...ambient, BEEPBOOP_EXECUTION_ID: 'outer', VERSION: '9.9.9' },
	);
	expect(registrations).toEqual([['POST', modeRoutes.begin.path, { stream: 'main' }]]);
	const outputs = actionOutputs(supplied.GITHUB_OUTPUT);
	expect(outputs['execution-id']).toBe('release');
	expect(await Bun.file(supplied.GITHUB_ENV).text()).toBe('BEEPBOOP_EXECUTION_ID=release\n');
	const { contextFile } = JSON.parse(defined(outputs.context));
	expect(dirname(contextFile)).toBe(supplied.RUNNER_TEMP);
	expect(await Bun.file(contextFile).json()).toEqual(begun);
	expect(readdirSync(outer.path).sort()).toEqual(['env', 'output']);
	expect(await Bun.file(ambient.GITHUB_OUTPUT).text()).toBe('prior output\n');
	expect(await Bun.file(ambient.GITHUB_ENV).text()).toBe('prior environment\n');
});

test('begin stops the superseded run without writing execution context when Beepboop accepts a changelog repair', async () => {
	using step = mkdtempDisposableSync(join(tmpdir(), 'beepboop-changelog-handoff-'));
	const repository = widget(world.github);
	const identity = { repository, runId: 1, sha: world.github.head(repository), file: 'publish.yml' };
	const handoff = { kind: 'changelog-repair', changelogPreparationId: 'correction' };
	world.network.serve(new URL(origin).host, () => Response.json(handoff));
	const logs: string[] = [];
	await expect(withIdentity(world, identity, () =>
		withConsoleLog(
			(...values: unknown[]) => logs.push(values.join(' ')),
			() => run('begin', {
				...tokenRequest,
				SERVICE_ORIGIN: origin,
				EXECUTION_ID: 'release',
				RUNNER_TEMP: step.path,
				GITHUB_OUTPUT: join(step.path, 'output'),
				GITHUB_ENV: join(step.path, 'env'),
			}),
		))).rejects.toThrow();
	expect(logs.filter(line => line.startsWith('::warning::'))).toEqual([
		'::warning::Beepboop is continuing this release with changelog preparation correction. This run was superseded.',
	]);
	expect(readdirSync(step.path)).toEqual([]);
});

function packedBegin(fields: Record<string, unknown>, prepareSha?: string) {
	const repository = widget(world.github);
	const sha = prepareSha ?? world.github.head(repository);
	const file = prepareSha ? 'prepare.yml' : 'publish.yml';
	const id = prepareSha ? 'large' : 'publish';
	const response = { ...begunExecution(repository), id, sourceSha: sha, ...fields };
	world.network.serve(new URL(origin).host, () => Response.json(response));
	return runAction(world, 'begin', { repository, runId: 1, sha, file }, { EXECUTION_ID: id });
}

const releaseUrl = 'https://github.com/octo/widget/releases/tag/v1.1.0';

test('the packed begin action exposes publication URLs by ID and the optional single destination', async () => {
	const npm = 'https://www.npmjs.com/package/widget/v/1.1.0';
	for (const destinations of [
		{ publicationUrl: npm, publicationUrls: { 'pkg:npm/widget': npm } },
		{ publicationUrls: { 'pkg:npm/widget': npm, 'github-release:octo/widget': releaseUrl } },
	]) {
		const { outputs } = await packedBegin(destinations);
		expect(outputs['publication-url']).toBe(destinations.publicationUrl ?? '');
		expect(JSON.parse(defined(outputs['publication-urls']))).toEqual(destinations.publicationUrls);
	}
});

const config = '.github/beepboop.json';
const workflow = '.github/workflows/mirror.yml';
const keyWarning = `${config}: streams.main.promote is deprecated. Use streams.main.release.`;
const operationWarning =
	`${workflow}: actions/begin begins the deprecated operation promote. Beepboop renames it to release once the GitHub App installation has Workflows: write permission.`;

for (const annotated of [true, false]) {
	const target = annotated ? 'each file named by the server' : 'the config file when filenames are missing';
	test(`the packed begin action annotates ${target}`, async () => {
		const { logs } = await packedBegin({
			configurationWarnings: [keyWarning, operationWarning],
			configurationWarningAnnotations: annotated
				? [
					{ file: config, message: keyWarning },
					{ file: workflow, message: operationWarning },
				]
				: undefined,
		});
		expect(logs.filter(line => line.startsWith('::warning'))).toEqual([
			`::warning file=${config}::${keyWarning}`,
			`::warning file=${annotated ? workflow : config}::${operationWarning}`,
		]);
	});
}

test('large begin contexts travel through a file and the packed prepare process can start', async () => {
	const before = `${JSON.stringify({ name: 'widget', version: '1.0.0', description: 'x'.repeat(300_000) })}\n`;
	const after = before.replace('1.0.0', '1.1.0');
	using scratch = mkdtempDisposableSync(join(tmpdir(), 'beepboop-large-context-'));
	const checkout = materialize({ 'package.json': before });
	try {
		const begun = await packedBegin({
			operation: 'prepare',
			version: '1.1.0',
			plan: {
				_tag: 'Release',
				version: '1.1.0',
				sourceSha: checkout.sha,
				edits: [{ path: 'package.json', before, after }],
				lockfiles: [],
				packages: [],
				diagnostics: [],
				requiresPreparation: true,
			},
			preparation: {
				_tag: 'Delegated',
				edits: [{ path: 'Cargo.lock', before: 'x'.repeat(300_000), after: 'y'.repeat(300_000) }],
			},
		}, checkout.sha);
		expect(begun.outputs['publication-url']).toBe('');
		expect(begun.outputs['publication-urls']).toBe('{}');
		const context = JSON.parse(defined(begun.outputs.context));
		expect(begun.outputs.context?.length).toBeLessThan(2_000);
		expect(context.plan).toBeUndefined();
		expect(context.preparation).toBeUndefined();
		expect(begun.context?.length).toBeGreaterThan(1_000_000);
		const contextFile = join(scratch.path, 'context.json');
		writeFileSync(contextFile, defined(begun.context));
		await runRuntime('prepare', {
			EXECUTION_CONTEXT: JSON.stringify({ ...context, contextFile }),
			PREPARATION_MODE: 'apply',
			GITHUB_WORKSPACE: checkout.dir,
		});
		expect(await Bun.file(join(checkout.dir, 'package.json')).text()).toBe(after);
	} finally {
		rmSync(checkout.dir, { recursive: true, force: true });
	}
});

test('publishing a GitHub release succeeds when later release and tag reads are unavailable', async () => {
	let published = false;
	const confirmations: string[] = [];
	const { releaseExecutionId, refsCompletion } = await packedRelease(
		world,
		async () => {
			world.network.serve('api.github.com', async request => {
				const path = new URL(request.url).pathname;
				if (published && request.method === 'GET' && /\/(?:releases|git\/ref\/tags|git\/tags)\//.test(path)) {
					confirmations.push(path);
					return Response.json({ message: 'Unavailable after publication' }, { status: 403 });
				}
				const response = await world.github.handle(request);
				if (request.method === 'PATCH' && /\/releases\/\d+$/.test(path) && response.ok) published = true;
				return response;
			});
		},
		undefined,
		true,
	);
	const result = await only(bearer(world, await world.cliSession()), 'release');
	expect(result.id).toBe(releaseExecutionId);
	expect(result.state).toBe('succeeded');
	expect(published).toBe(true);
	expect(confirmations).toEqual([]);
	expect(refsCompletion.filter(call => /\/(?:git\/ref|git\/tags)|graphql/.test(call.url))).toEqual([]);
}, 30_000);

for (const outcome of [429, 422, 'reset', 204] as const) {
	test(`dispatch recovery distinguishes ${outcome} from an accepted write`, async () => {
		const { discoveredWidget } = await import('@root/test/support/client.ts');
		const { prepareRelease, approveRelease } = await import('@root/test/support/releases.ts');
		const { passChecks } = await import('@root/test/support/repositories.ts');
		const session = await world.cliSession();
		const repository = await discoveredWidget(world, session);
		const api = bearer(world, session);
		await prepareRelease(api, { repositoryId: repository.id, stream: 'main', version: '1.1.0' });
		await world.wait(20_000);
		const merged = world.github.merge(repository, one(repository.pulls, 'version PR').number);
		passChecks(repository, merged.sha);
		await world.push(repository);
		await world.wait(1_000);
		let requests = 0;
		world.network.serve('api.github.com', request => {
			if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/dispatches')) {
				requests++;
				if (requests === 1) {
					if (outcome === 'reset') throw new Error('ECONNRESET');
					if (outcome === 204) return new Response(null, { status: 204 });
					return Response.json(
						{ message: 'Dispatch rejected' },
						{ status: outcome, headers: { 'Retry-After': '120' } },
					);
				}
			}
			return world.github.handle(request);
		});
		await approveRelease(api, merged.sha);
		await world.wait(16_000);
		expect(requests).toBe(1);
		const first = await only(api, 'release');
		expect(first.state).toBe(outcome === 429 ? 'ready' : outcome === 422 ? 'failed' : 'dispatching');
		await world.wait(61_000);
		expect(requests).toBe(1);
		await world.wait(121_000);
		expect(requests).toBe(outcome === 429 ? 2 : 1);
		expect((await only(api, 'release')).state).toBe(
			outcome === 429 ? 'running' : outcome === 422 ? 'failed' : 'uncertain',
		);
	});
}

test('a pending manual WinGet receipt is recovered without creating another PR', async () => {
	const { WinGetService } = await import('@/publication/winget/service.ts');
	const plan = {
		id: 'receipt',
		repositoryId: 42,
		repository: 'octo/widget',
		releaseId: 10,
		tag: 'v1.1.0',
		version: '1.1.0',
		packageIdentifier: 'Octo.Widget',
		sourceSha: 'a'.repeat(40),
		configurationSha: 'b'.repeat(40),
		files: {},
		digest: 'c'.repeat(64),
		releaseUrl: 'https://github.com/octo/widget/releases/tag/v1.1.0',
	};
	await world.db.prepare('INSERT INTO winget_submissions(id,package,version,document,updated_at) VALUES(?,?,?,?,?)')
		.bind(
			plan.id,
			plan.packageIdentifier,
			plan.version,
			JSON.stringify({ plan, state: 'pending', updatedAt: Date.now() }),
			Date.now(),
		).run();
	const calls: string[] = [];
	world.network.serve('api.github.com', request => {
		calls.push(`${request.method} ${request.url}`);
		const url = new URL(request.url);
		if (request.method === 'GET' && url.pathname === '/repos/microsoft/winget-pkgs/pulls') {
			expect(url.searchParams.get('head')).toBe('octo:winget/Octo.Widget/1.1.0/cccccccccccccccc');
			return Response.json([{
				number: 123,
				html_url: 'https://github.com/microsoft/winget-pkgs/pull/123',
				head: { sha: 'd'.repeat(40) },
				state: 'open',
				merged_at: null,
			}]);
		}
		return Response.json({ message: 'Unexpected request' }, { status: 403 });
	});
	const service = new WinGetService(world.db, new RepositoryGateway(world.env, 42), {
		WINGET_GITHUB_TOKEN: 'test-token',
		WINGET_FORK: 'octo/winget-pkgs',
	});
	await Effect.runPromise(service.reconcile());
	expect(await Effect.runPromise(service.get(plan.id))).toMatchObject({
		state: 'open',
		number: 123,
		url: 'https://github.com/microsoft/winget-pkgs/pull/123',
	});
	expect(calls).toHaveLength(1);
});

test('an automatic WinGet submission that fails to plan leaves an audit entry', async () => {
	const { WinGetService } = await import('@/publication/winget/service.ts');
	const repository = widget(world.github);
	repository.private = true;
	repository.releases.push({
		id: 7,
		tag: 'v1.2.0',
		target: world.github.head(repository),
		draft: false,
		prerelease: false,
		authorId: 1,
		body: '',
	});
	const service = new WinGetService(world.db, new RepositoryGateway(world.env, Number(world.env.OWNER_ID)), {
		WINGET_GITHUB_TOKEN: 'test-token',
		WINGET_FORK: 'octo/winget-pkgs',
	});
	await Effect.runPromise(service.automatic({
		access: { kind: 'active' },
		id: repository.id,
		name: repository.name,
		defaultBranch: repository.defaultBranch,
		sha: world.github.head(repository),
		configuration: decodeSync(configurationSchema, {
			streams: { main: { release: { workflow: { file: 'publish.yml' } } } },
			winget: { config: 'winget.json', automatic: true },
		}),
		presetShas: {},
		inventory: { packages: [], workflows: [], managers: [], diagnostics: [], publicationOrder: [] },
		diagnostics: [],
		updatedAt: 0,
	}));
	const audit = await world.db.prepare("SELECT actor, action, target FROM audit WHERE action = 'winget.failed'").all();
	expect(audit.results).toEqual([{
		actor: 'winget',
		action: 'winget.failed',
		target: `${repository.name}: WinGet installers must come from a public repository`,
	}]);
});

for (const when of ['before update', 'during update'] as const) {
	test(`a version PR retargeted ${when} is rejected without metadata updates`, async () => {
		const repository = widget(world.github);
		const gateway = new RepositoryGateway(world.env, Number(world.env.OWNER_ID));
		const snapshot = await Effect.runPromise(repositorySnapshot(gateway, repository.name, repository.id));
		const created = await Effect.runPromise(pullRequest(gateway, {
			snapshot,
			branch: 'release/base',
			title: 'Release',
			body: '',
			edits: [{
				path: 'package.json',
				before: snapshot.files['package.json'] ?? '',
				after: '{"name":"widget","version":"1.1.0"}\n',
			}],
		}));
		const stored = one(repository.pulls, 'created PR');
		if (when === 'before update') stored.base = 'maintenance';
		world.network.serve('api.github.com', request => {
			if (
				when === 'during update' && request.method === 'PATCH'
				&& new URL(request.url).pathname.endsWith(`/pulls/${stored.number}`)
			) {
				stored.base = 'maintenance';
			}
			return world.github.handle(request);
		});
		const mark = world.network.mark();
		const result = await Effect.runPromise(
			Effect.result(refreshPullRequest(gateway, snapshot, 'release/base', 'Updated', '', created.head)),
		);
		expect(result._tag === 'Failure' && result.failure.message).toBe(
			`The version PR #${stored.number} targets maintenance; retarget it to ${repository.defaultBranch} to continue this release.`,
		);
		expect(world.network.since(mark).filter(call => /\/labels|\/assignees|\/requested_reviewers/.test(call.url)))
			.toEqual([]);
		if (when === 'before update') expect(stored.title).toBe('Release');
	});
}
