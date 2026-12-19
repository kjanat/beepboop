import { expect, test } from 'bun:test';
import { executionIdOf, operationOf } from '@root/test/support/execution-ids.ts';
import type { CheckRun, Repository, Run } from '@root/test/support/github.ts';
import type { Api } from '@root/test/support/http.ts';
import { bearer } from '@root/test/support/http.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { only, releaseExecutions } from '@root/test/support/releases.ts';
import { npmManifest, passChecks, runWorkflow, widget } from '@root/test/support/repositories.ts';
import { streamName } from '@root/test/support/streams.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Schema } from 'effect';
import { streamGates } from '@/contract/views.ts';
import type { ReleaseGate } from '@/domain/release-gates.ts';
import { gatedRelease } from '@/domain/release-gates.ts';
import type { PublishWhen } from '@/domain/setup-terms.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import { inState } from '@/release/domain/execution/execution.ts';
import { releaseSummaries } from '@/release/domain/summaries.ts';
import { dashboardRuns } from '@/server/views/executions.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const auditRows = mutableArray(mutableStruct({ actor: Schema.String, action: Schema.String, target: Schema.String }));

function configuration(publishWhen: PublishWhen) {
	return JSON.stringify({
		managers: ['npm', 'workflow'],
		streams: {
			main: {
				packages: ['pkg:npm/widget'],
				mustPublish: ['pkg:npm/widget'],
				prepare: { strategy: 'managed' },
				release: { publishWhen, workflow: { file: 'publish.yml', publications: ['pkg:npm/widget'] } },
			},
		},
	});
}

async function enrolled(
	publishWhen: PublishWhen = 'version-commit-pushed',
): Promise<{ repository: Repository; api: Api }> {
	const repository = widget(world.github, { configured: false });
	world.github.push(repository, { '.github/beepboop.json': configuration(publishWhen) }, 'Configure releases');
	passChecks(repository, world.github.head(repository));
	world.npm.publish('widget', '1.0.0');
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	return { repository, api };
}

function failStatus(sha: string) {
	world.network.serve('api.github.com', request =>
		new URL(request.url).pathname.endsWith(`/commits/${sha}/status`)
			? Response.json({ state: 'failure', total_count: 1, statuses: [] })
			: world.github.handle(request));
}

async function audit(action: string) {
	const rows = await world.db.prepare('SELECT actor, action, target FROM audit WHERE action=? ORDER BY created_at')
		.bind(action).all();
	return decodeSync(auditRows, rows.results);
}

async function deployingSite(publishWhen: PublishWhen, name?: string) {
	const { repository, api } = await enrolled(publishWhen);
	const path = '.github/workflows/deploy-site.yml';
	const title = 'Release widget 1.1.0';
	const { sha: sourceSha } = world.github.push(repository, {
		'package.json': npmManifest('widget', '1.1.0'),
		[path]: (name ? `name: ${name}\n` : '') + runWorkflow('push', 'npm run deploy-site'),
	}, title);
	const run: Run = {
		id: 77,
		workflowId: 42,
		...(name ? { name } : {}),
		path,
		event: 'push',
		headSha: sourceSha,
		headBranch: repository.defaultBranch,
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title,
		inputs: {},
	};
	repository.runs.push(run);
	const publish: CheckRun = { name: 'publish', status: 'in_progress', conclusion: null, runId: run.id };
	const checks = [publish];
	repository.checks.set(sourceSha, checks);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	const { id } = await only(api, 'release');
	function finish(conclusion: 'success' | 'failure') {
		for (const entry of [run, publish]) {
			entry.status = 'completed';
			entry.conclusion = conclusion;
		}
	}
	return { api, repository, run, checks, id, sourceSha, finish };
}

test('a cancelled retry on a newer commit stays in history without claiming an earlier publication', async () => {
	const { api } = await deployingSite('version-commit-pushed');
	const finished = await only(api, 'release');
	const actor = { kind: 'admin' as const, subject: 'admin' };
	const original = {
		releaseCancelledBy: actor,
		...inState(finished, 'succeeded'),
		publications: [{
			id: 'pkg:npm/widget',
			manager: 'npm' as const,
			name: 'widget',
			version: '1.1.0',
			required: true,
			outcome: 'succeeded' as const,
		}],
	};
	const retry = {
		...inState(finished, 'cancelled'),
		id: executionIdOf('retry'),
		sourceSha: 'b'.repeat(40),
		createdAt: original.updatedAt + 1,
		cancelledBy: actor,
		publications: [],
	};
	const runs = dashboardRuns([retry, original]);
	expect(original.releaseCancelledBy).toBe(actor);
	expect([...runs.history]).toEqual([retry]);
	const summary = releaseSummaries(runs.current)[0];
	expect(summary).toMatchObject({ attention: false, commit: original.sourceSha, verified: 1 });
	expect(dashboardRuns([retry, finished]).history.size).toBe(0);
	const other = { ...original, id: executionIdOf('other'), operation: operationOf('npm'), sourceSha: 'c'.repeat(40) };
	expect(dashboardRuns([retry, other, { ...original, publications: [] }]).history.size).toBe(0);
	expect(dashboardRuns([{ ...retry, publications: original.publications }, original]).history.size).toBe(0);
});

test('a push waits for Deploy Site / publish and dispatches the release once that check passes', async () => {
	const { api, id, finish } = await deployingSite('version-commit-pushed', 'Deploy Site');
	const waiting = await api('/api/executions/get', { id });
	expect(waiting.body).toMatchObject({ state: 'awaiting-approval', workflowFile: 'publish.yml' });
	expect(waiting.body).not.toHaveProperty('runId');
	expect((await api('/api/executions/approval-readiness', { id })).body).toEqual({
		pending: [{
			message: 'Waiting for check Deploy Site / publish',
			runId: 77,
			checkName: 'publish',
			checkSource: 'workflow:42',
		}],
		failed: [],
		blocked: [],
	});
	expect(world.github.dispatches).toEqual([]);
	finish('success');
	await world.wait(60_000);
	expect((await api('/api/executions/approval-readiness', { id })).body).toEqual({
		stale: true,
		pending: [],
		failed: [],
		blocked: ['This release is not waiting for you to publish it'],
	});
	const history = (await releaseExecutions(api)).find(execution => execution.id === id)?.waitedChecks;
	expect(history).toEqual([{
		message: 'Waiting for check Deploy Site / publish',
		runId: 77,
		checkName: 'publish',
		checkSource: 'workflow:42',
	}]);
	expect(world.github.dispatches.map(({ file, inputs }) => [file, inputs.beepboop_execution_id]))
		.toEqual([['publish.yml', id]]);
}, 60_000);

test('a manual release shows the workflow file and still needs approval after checks pass', async () => {
	const { api, id, sourceSha, finish } = await deployingSite('approved-in-beepboop');
	expect((await api('/api/executions/approval-readiness', { id })).body).toEqual({
		pending: [{
			message: 'Waiting for check deploy-site.yml / publish',
			runId: 77,
			checkName: 'publish',
			checkSource: 'workflow:42',
		}],
		failed: [],
		blocked: [],
	});
	expect((await api('/api/executions/publish', { id, sourceSha })).status).toBe(422);
	finish('success');
	await world.wait(60_000);
	expect(world.github.dispatches).toEqual([]);
	expect((await api('/api/executions/approval-readiness', { id })).body).toEqual({
		pending: [],
		failed: [],
		blocked: [],
	});
	expect((await api('/api/executions/publish', { id, sourceSha })).body).toMatchObject({ state: 'ready' });
}, 60_000);

test('a failed check stops queued approval even when another check with the same name is running', async () => {
	const { api, checks, id, sourceSha, finish } = await deployingSite('approved-in-beepboop', 'Deploy Site');
	const request = { id, sourceSha, queue: true };
	const queued = await api('/api/executions/publish', request);
	expect(queued.body).toMatchObject({ state: 'awaiting-approval', approvalRequest: { sourceSha } });
	finish('failure');
	checks.push(
		{ name: 'publish', status: 'in_progress', conclusion: null, runId: 78 },
		{ name: 'External CI', status: 'in_progress', conclusion: null, id: 55 },
	);
	await world.wait(60_000);
	const stopped = await api('/api/executions/get', { id });
	expect(stopped.body).toMatchObject({ state: 'awaiting-approval' });
	expect(stopped.body).not.toHaveProperty('approvalRequest');
	expect((await api('/api/executions/approval-readiness', { id })).body).toEqual({
		pending: [
			{ message: 'Waiting for check publish' },
			{ message: 'Waiting for check External CI', checkName: 'External CI', checkSource: 'check:55' },
		],
		failed: [{ message: 'Check failed: Deploy Site / publish', runId: 77 }],
		blocked: [],
	});
	expect((await api('/api/executions/publish', request)).status).toBe(422);
	expect(world.github.dispatches).toEqual([]);
	const forced = await api('/api/executions/publish', { id, sourceSha, force: true });
	expect(forced.body).toMatchObject({ state: 'ready' });
	expect((await audit('execution.publish')).map(row => row.target)).toEqual([
		`${id}:${sourceSha} overriding: checks failed: publish; publish, External CI running`,
	]);
}, 60_000);

test('a release card can only change a unique check from the workflow it displayed', async () => {
	const { api, repository, run, sourceSha, checks } = await deployingSite('approved-in-beepboop', 'Deploy Site');
	const stream = { repositoryId: repository.id, stream: 'main' };
	const view = async () => decodeSync(streamGates, (await api('/api/repositories/gates', stream)).body);
	const gate = { kind: 'check', name: 'publish' };
	const expectedCheck = { commit: sourceSha, source: 'workflow:42' };
	const action = { ...stream, gate, expectedCheck };
	const skip = '/api/repositories/gates/skip';
	const restore = '/api/repositories/gates/restore';
	expect((await view()).gates.find(entry => entry.gate.kind === 'check')?.checkSource).toBe(expectedCheck.source);

	// The page is already open when the checks change. The server must
	// recheck the source even if a same-name gate is still listed.
	expect((await api(skip, { ...action, expectedCheck: { ...expectedCheck, commit: 'a'.repeat(40) } })).status).toBe(
		409,
	);
	run.workflowId = 43;
	expect((await api(skip, action)).status).toBe(409);
	run.workflowId = 42;
	checks.push({ name: 'publish', status: 'completed', conclusion: 'success', runId: 78 });
	const merged = (await view()).gates.filter(entry => entry.gate.kind === 'check');
	expect(merged).toHaveLength(1);
	expect(merged[0]).not.toHaveProperty('checkSource');
	expect((await api(skip, action)).status).toBe(409);
	expect(await audit('stream.gate.skip')).toEqual([]);

	checks.pop();
	expect((await api(skip, action)).status).toBe(200);
	run.workflowId = 43;
	expect((await api(restore, action)).status).toBe(409);
	expect(await audit('stream.gate.restore')).toEqual([]);
	run.workflowId = 42;
	expect((await api(restore, action)).status).toBe(200);
	expect(await audit('stream.gate.skip')).toHaveLength(1);
	expect(await audit('stream.gate.restore')).toHaveLength(1);
});

test.each(
	[
		['check', { kind: 'check', name: 'test' }, 'checks failed: test', 'check test failure'],
		['signature', { kind: 'signature' }, 'signature unverified', 'commit signature unverified'],
		['status', { kind: 'status' }, 'commit status failure', 'commit status failure'],
		[
			'metadata',
			{ kind: 'metadata' },
			'metadata incomplete: widget (package.json) lacks license',
			'package metadata incomplete',
		],
	] as const satisfies readonly (readonly [string, ReleaseGate, string, string])[],
)(
	'a release stopped by the %s gate publishes once the stream switches the gate off',
	async (kind, gate, reason, note) => {
		const { repository, api } = await enrolled();
		const raised = world.github.push(
			repository,
			{ 'package.json': npmManifest('widget', '1.1.0', kind === 'metadata' ? { license: undefined } : {}) },
			'Release widget 1.1.0',
		);
		passChecks(repository, raised.sha);
		if (kind === 'check') {
			repository.checks.set(raised.sha, [{ name: 'test', status: 'completed', conclusion: 'failure', runId: 1 }]);
		}
		const commit = repository.commits.get(raised.sha);
		if (kind === 'signature' && commit) commit.verified = false;
		if (kind === 'status') failStatus(raised.sha);
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(16_000);
		const [stopped] = await releaseExecutions(api);
		expect([stopped?.state, stopped?.reason]).toEqual(['awaiting-approval', reason]);
		expect(world.github.dispatches).toEqual([]);

		const skipped = await api('/api/repositories/gates/skip', {
			repositoryId: repository.id,
			stream: 'main',
			gate,
			skip: true,
		});
		expect(skipped.status).toBe(200);
		const [skip] = await audit('stream.gate.skip');
		expect(decodeSync(streamGates, skipped.body).gates.find(entry => entry.gate.kind === kind)?.skipped).toEqual({
			actor: { kind: 'admin', subject: skip?.actor ?? '' },
			at: expect.any(Number),
		});
		await world.wait(16_000);
		const [released] = await releaseExecutions(api);
		expect(released?.reason).toBeUndefined();
		expect(world.github.dispatches.map(dispatch => dispatch.inputs.beepboop_execution_id)).toEqual([released?.id]);
		expect((await audit('execution.publish')).map(row => row.target)).toEqual([
			`${released?.id}:${raised.sha}:push skipping: ${note}, skipped by ${skip?.actor}`,
		]);
	},
	60_000,
);

test(
	'the gate list shows each gate of the waiting release once, and a release approval names each ignored gate once',
	async () => {
		const { repository, api } = await enrolled('approved-in-beepboop');
		const raised = world.github.push(repository, { 'package.json': npmManifest('widget', '1.1.0') }, 'Release 1.1.0');
		repository.checks.set(raised.sha, [
			{ name: 'test', status: 'completed', conclusion: 'success', runId: 1 },
			{ name: 'lint', status: 'completed', conclusion: 'cancelled', runId: 1 },
			{ name: 'lint', status: 'completed', conclusion: 'failure', runId: 2 },
		]);
		failStatus(raised.sha);
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(16_000);
		const [waiting] = await releaseExecutions(api);
		if (!waiting) throw new Error('Expected a release');

		const listed = await api('/api/repositories/gates', { repositoryId: repository.id, stream: 'main' });
		expect(listed.status).toBe(200);
		expect(decodeSync(streamGates, listed.body)).toEqual({
			stream: defaultStreamName,
			commit: raised.sha,
			version: '1.1.0',
			gates: [
				{ gate: { kind: 'signature' }, state: 'passed', fact: 'verified' },
				{ gate: { kind: 'check', name: 'test' }, state: 'passed', fact: 'success' },
				{ gate: { kind: 'check', name: 'lint' }, state: 'failed', fact: 'cancelled' },
				{ gate: { kind: 'status' }, state: 'failed', fact: 'failure' },
				{ gate: { kind: 'metadata' }, state: 'passed', fact: 'complete' },
			],
		});

		for (const gate of [{ kind: 'check', name: 'lint' }, { kind: 'status' }, { kind: 'check', name: 'deploy' }]) {
			const reply = await api('/api/repositories/gates/skip', {
				repositoryId: repository.id,
				stream: 'main',
				gate,
				skip: true,
			});
			expect(reply.status).toBe(200);
		}
		const switched = decodeSync(
			streamGates,
			(await api('/api/repositories/gates', { repositoryId: repository.id, stream: 'main' })).body,
		);
		expect(switched.gates.map(entry => [entry.gate, entry.state, entry.skipped !== undefined])).toEqual([
			[{ kind: 'signature' }, 'passed', false],
			[{ kind: 'check', name: 'test' }, 'passed', false],
			[{ kind: 'check', name: 'lint' }, 'failed', true],
			[{ kind: 'status' }, 'failed', true],
			[{ kind: 'metadata' }, 'passed', false],
			[{ kind: 'check', name: 'deploy' }, 'absent', true],
		]);
		expect(switched.gates.at(-1)?.fact).toBe('not on this commit');
		expect(switched.gates.at(-1)?.skipped?.actor).toEqual({ kind: 'admin', subject: world.env.ADMIN_SUBJECT });
		expect((await api('/api/executions/approval-readiness', { id: waiting.id })).body).toEqual({
			pending: [],
			failed: [],
			blocked: [],
		});
		const [skip] = await audit('stream.gate.skip');
		const approved = await api('/api/executions/publish', { id: waiting.id, sourceSha: raised.sha });
		expect(approved.status).toBe(200);
		expect((await audit('execution.publish')).map(row => row.target)).toEqual([
			`${waiting.id}:${raised.sha} skipping: check lint cancelled, skipped by ${skip?.actor}; commit status failure, skipped by ${skip?.actor}`,
		]);

		const restored = await api('/api/repositories/gates/restore', {
			repositoryId: repository.id,
			stream: 'main',
			gate: { kind: 'check', name: 'lint' },
		});
		expect(
			decodeSync(streamGates, restored.body).gates.find(entry =>
				entry.gate.kind === 'check' && entry.gate.name === 'lint'
			),
		)
			.toEqual({ gate: { kind: 'check', name: 'lint' }, state: 'failed', fact: 'cancelled' });
		expect((await audit('stream.gate.restore')).map(row => row.target)).toEqual(['octo/widget:main:check lint']);
		expect((await audit('stream.gate.skip')).map(row => row.target)).toEqual([
			'octo/widget:main:check lint',
			'octo/widget:main:commit status',
			'octo/widget:main:check deploy',
		]);
		const logs = loggedErrors();
		const deprecated = await api('/api/repositories/gates/skip', {
			repositoryId: repository.id,
			stream: 'main',
			gate: { kind: 'status' },
			skip: false,
		});
		expect(deprecated.status).toBe(200);
		expect(logs.events()).toContainEqual(expect.objectContaining({
			event: 'route.deprecated',
			path: '/api/repositories/gates/skip',
			field: 'skip',
			replacement: '/api/repositories/gates/restore',
		}));
		expect((await audit('stream.gate.restore')).map(row => row.target)).toEqual([
			'octo/widget:main:check lint',
			'octo/widget:main:commit status',
		]);
	},
	60_000,
);

test('a stream without a waiting release lists the gates of the inspected commit', async () => {
	const { repository, api } = await enrolled();
	repository.checks.set(world.github.head(repository), [
		{ name: 'test', status: 'completed', conclusion: 'success', runId: 1 },
		{ name: 'test', status: 'completed', conclusion: 'failure', runId: 2 },
	]);
	const listed = await api('/api/repositories/gates', { repositoryId: repository.id, stream: 'main' });
	expect(decodeSync(streamGates, listed.body)).toEqual({
		stream: defaultStreamName,
		commit: world.github.head(repository),
		gates: [
			{ gate: { kind: 'signature' }, state: 'passed', fact: 'verified' },
			{ gate: { kind: 'check', name: 'test' }, state: 'failed', fact: 'failure' },
			{ gate: { kind: 'metadata' }, state: 'passed', fact: 'complete' },
		],
	});
	for (const path of ['/api/repositories/gates', '/api/repositories/gates/skip', '/api/repositories/gates/restore']) {
		const unknown = await api(path, {
			repositoryId: repository.id,
			stream: 'nightly',
			gate: { kind: 'signature' },
			skip: true,
		});
		expect(unknown.status).toBe(404);
		const invalid = await api(path, {
			repositoryId: repository.id,
			stream: 'Not a stream',
			gate: { kind: 'signature' },
			skip: true,
		});
		expect(invalid.status).toBe(400);
	}
	expect(await audit('stream.gate.skip')).toEqual([]);
}, 60_000);

test.each(
	[
		['the newest waiting release over a newer finished one', ['awaiting-approval', 'succeeded'], 'r0'],
		['a failed release while it is the newest', ['succeeded', 'failed'], 'r1'],
		['nothing when a later release finished after a failed one', ['failed', 'succeeded'], undefined],
		['nothing when a later release was cancelled', ['failed', 'cancelled'], undefined],
	] as const,
)('the gate list follows %s', (_case, states, expected) => {
	const executions = states.map((state, index) => ({
		id: `r${index}`,
		operation: 'release',
		stream: defaultStreamName,
		state,
		createdAt: index,
	}));
	expect(
		gatedRelease(
			[...executions, { id: 'other', operation: 'release', stream: streamName('cli'), state: 'blocked', createdAt: 9 }],
			defaultStreamName,
		)?.id,
	)
		.toBe(expected);
});
