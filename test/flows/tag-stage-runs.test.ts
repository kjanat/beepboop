import { expect, test } from 'bun:test';
import { runAction, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import type { Repository } from '@root/test/support/github.ts';
import { bearer, field } from '@root/test/support/http.ts';
import { dispatchedPublishWorkflow } from '@root/test/support/repositories.ts';
import { tagRun } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Schema } from 'effect';
import type { ExecutionState } from '@/domain/execution-states.ts';
import { decodeSync, mutableStruct } from '@/kernel/schema/structs.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { inState, runFailedNote } from '@/release/domain/execution/execution.ts';

let world: World;
eachWorld(created => {
	world = created;
});

type TagRun = Awaited<ReturnType<typeof tagRun>>;
const tag = 'v1.2.0';

async function finish({ repository, run, coordinator, execution }: TagRun, conclusion: string, attempt = 1) {
	Object.assign(run, { status: 'completed', conclusion, attempt });
	await world.workflowRun(repository, run, conclusion, 'workflow_dispatch');
	await world.wait(2_000);
	return defined(await coordinator.execution(execution.id));
}

/** The run on tag v1.2.0 registered and failed. */
async function failedTagRun(workflows?: Record<string, object>) {
	const started = await tagRun(world, workflows);
	expect((await started.begin()).status).toBe(200);
	const failed = await finish(started, 'failure');
	expect(failed.state).toBe('failed');
	const api = bearer(world, await world.cliSession());
	const recover = (id: string = failed.id, body: object = {}) =>
		api('/api/executions/recover', { id, recovery: 'retry', ...body });
	return { ...started, started, failed, api, recover };
}

function moveOn(repository: Repository) {
	return world.github.push(repository, { 'README.md': '# widget\n' }, 'Document widget').sha;
}

test.each<[string, boolean, ExecutionState]>([
	['succeeds when the package and the GitHub release exist', true, 'succeeded'],
	['fails without its GitHub release', false, 'failed'],
])('a tag run %s', async (_, released, state) => {
	const started = await tagRun(world, {
		npm: {
			file: 'npm.yml',
			ref: 'refs/tags/v*',
			needs: ['release'],
			publications: ['pkg:npm/widget', 'pkg:github/octo/widget'],
		},
	});
	expect((await started.begin()).status).toBe(200);
	world.npm.publish('widget', '1.2.0');
	if (released) {
		started.repository.releases.push({
			id: 42,
			tag,
			target: world.github.head(started.repository),
			draft: false,
			prerelease: false,
			authorId: 1,
			body: '',
			assets: ['widget.zip'],
		});
	}
	expect((await finish(started, 'success')).state).toBe(state);
});

test('a run that fails after publishing every required package counts as succeeded', async () => {
	const started = await tagRun(world);
	expect((await started.begin()).status).toBe(200);
	world.npm.publish('widget', '1.2.0');
	expect(await finish(started, 'failure')).toMatchObject({
		state: 'succeeded',
		reason: runFailedNote,
		publications: [{ id: 'pkg:npm/widget', outcome: 'succeeded' }],
	});
});

test('a failed run counts as succeeded once every required package is on the registry', async () => {
	const { coordinator, failed } = await failedTagRun();
	world.npm.publish('widget', '1.2.0');
	await coordinator.recover(failed.id, 'reconcile', { kind: 'admin', subject: 'test' });
	await world.wait(2_000);
	expect(await coordinator.execution(failed.id)).toMatchObject({ state: 'succeeded', reason: runFailedNote });
});

test('a retry by short ID re-runs the failed jobs of the same run', async () => {
	const { begin, failed, recover, run, started } = await failedTagRun();
	const retried = await recover(failed.id.slice(0, 12));
	expect([retried.status, field(retried.body, 'id'), field(retried.body, 'state')]).toEqual([
		200,
		failed.id,
		'uncertain',
	]);
	expect(run.attempt).toBe(2);
	Object.assign(run, { status: 'in_progress', conclusion: null });
	expect((await begin(2)).status).toBe(200);
	world.npm.publish('widget', '1.2.0');
	expect(await finish(started, 'success', 2)).toMatchObject({ runAttempt: 2, state: 'succeeded' });
});

/** Rewrites the run as a Beepboop stored it that let GitHub start tag workflows. */
async function storedByOlderBeepboop({ failed, repository }: Awaited<ReturnType<typeof failedTagRun>>) {
	const { workflow, ...execution } = failed;
	await world.coordinators.instance(String(repository.id)).storage.put(Keys.execution.prefix + failed.id, {
		...execution,
		trigger: { kind: 'observed', runId: failed.runId },
		refNamespace: 'tags',
		workflow: { ...workflow, mode: 'observe', ref: 'refs/tags/v*' },
	});
}

test('a retry continues a run that GitHub started for an older Beepboop', async () => {
	const failedRun = await failedTagRun();
	const { begin, recover, run, started } = failedRun;
	await storedByOlderBeepboop(failedRun);
	expect((await recover()).status).toBe(200);
	Object.assign(run, { status: 'in_progress', conclusion: null });
	expect((await begin(2)).status).toBe(200);
	world.npm.publish('widget', '1.2.0');
	expect(await finish(started, 'success', 2)).toMatchObject({ runAttempt: 2, state: 'succeeded' });
});

test('a retried workflow of an older Beepboop continues without an execution ID', async () => {
	const failedRun = await failedTagRun();
	const { failed, identity, recover, run, started } = failedRun;
	await storedByOlderBeepboop(failedRun);
	expect((await recover()).status).toBe(200);
	Object.assign(run, { event: 'push', status: 'in_progress', conclusion: null });
	const again = await runAction(
		world,
		'begin',
		{ ...identity, event: 'push', attempt: 2 },
		{ STREAM: 'main', OPERATION: 'npm' },
	);
	expect(again.outputs['execution-id']).toBe(failed.id);
	world.npm.publish('widget', '1.2.0');
	expect(await finish(started, 'success', 2)).toMatchObject({ runAttempt: 2, state: 'succeeded' });
});

test('a retried workflow of an older Beepboop gets a token to publish its GitHub release', async () => {
	const publications = ['pkg:npm/widget', 'github-release:octo/widget'];
	const failedRun = await failedTagRun({
		npm: { file: 'npm.yml', ref: 'refs/tags/v*', needs: ['release'], publications },
	});
	const { failed, identity, ready, recover, repository, run } = failedRun;
	world.github.recordTag(repository, tag, 'b'.repeat(40), ready.sha, true);
	await storedByOlderBeepboop(failedRun);
	expect((await recover()).status).toBe(200);
	Object.assign(run, { event: 'push', status: 'in_progress', conclusion: null });
	const again = { ...identity, event: 'push', attempt: 2 };
	const grant = async (body: object = {}, overrides: object = {}) => {
		const api = bearer(world, await world.runToken({ ...again, ...overrides }));
		return (await api('/api/workflow/token', {
			purpose: 'publish-tagged-release',
			permissions: { contents: 'write' },
			...body,
		})).status;
	};
	expect(await grant()).toBe(403);
	await runAction(world, 'begin', again, { STREAM: 'main', OPERATION: 'npm' });
	expect(await grant()).toBe(200);
	expect(await grant({ executionId: failed.id })).toBe(200);
	expect(await grant({}, { runId: run.id + 1 })).toBe(403);
	expect(await grant({}, { attempt: 1 })).toBe(403);
});

test('a retried workflow of an older Beepboop still moves the aliases it asks for', async () => {
	const failedRun = await failedTagRun({
		npm: { file: 'npm.yml', ref: 'refs/tags/v*', needs: ['release'], refs: { phase: 'aliases', aliases: ['major'] } },
	});
	const { identity, ready, recover, release, repository, run, store } = failedRun;
	const tagObject = 'b'.repeat(40);
	world.github.recordTag(repository, tag, tagObject, ready.sha, true);
	await store({
		...inState(release, 'succeeded'),
		workflow: { ...defined(release.workflow), refs: { phase: 'version', prefix: 'v', aliases: [] } },
		confirmedTagOid: tagObject,
		refPlan: {
			repository: repository.name,
			executionId: release.id,
			version: '1.2.0',
			changes: [{ name: tag, commit: ready.sha, expected: null, annotated: true, signed: true }],
		},
	});
	const again = { ...identity, event: 'push', attempt: 2 };
	const promote = async () =>
		bearer(world, await world.runToken(again))('/api/workflow/promote-refs', { kind: 'aliases' });
	expect((await promote()).status).toBe(403);
	await storedByOlderBeepboop(failedRun);
	expect((await recover()).status).toBe(200);
	Object.assign(run, { event: 'push', status: 'in_progress', conclusion: null });
	await runAction(world, 'begin', again, { STREAM: 'main', OPERATION: 'npm' });
	expect(await promote()).toMatchObject({ status: 200, body: { changes: [{ name: 'v1', commit: ready.sha }] } });
	expect(repository.refs.get('tags/v1')).toBe(ready.sha);
});

test('a run that Beepboop started has to pass its execution ID', async () => {
	const { identity, run } = await failedTagRun();
	Object.assign(run, { status: 'in_progress', conclusion: null, attempt: 2 });
	await expect(runAction(world, 'begin', { ...identity, attempt: 2 }, { STREAM: 'main', OPERATION: 'npm' }))
		.rejects.toThrow('Beepboop starts this workflow');
});

test('the next workflow starts after a run that GitHub started for an older Beepboop', async () => {
	const failedRun = await failedTagRun({
		docs: { file: 'docs.yml', needs: ['npm', 'release'], publications: [] },
	});
	const { begin, executions, recover, repository, run, started } = failedRun;
	const docsRuns = () => repository.runs.filter(entry => entry.path === '.github/workflows/docs.yml');
	await storedByOlderBeepboop(failedRun);
	const docs = defined((await executions()).find(({ operation }) => operation === 'docs'));
	await world.coordinators.instance(String(repository.id)).storage.delete(Keys.execution.prefix + docs.id);
	expect((await recover()).status).toBe(200);
	Object.assign(run, { status: 'in_progress', conclusion: null });
	expect((await begin(2)).status).toBe(200);
	world.npm.publish('widget', '1.2.0');
	expect((await finish(started, 'success', 2)).state).toBe('succeeded');
	await world.wait(30_000);
	expect(docsRuns()).toHaveLength(1);
});

test('failed jobs that someone runs again on GitHub continue a tag workflow without publications', async () => {
	const { begin, run, started } = await failedTagRun({
		npm: { file: 'npm.yml', ref: 'refs/tags/v*', needs: ['release'], publications: [] },
	});
	Object.assign(run, { status: 'in_progress', conclusion: null, attempt: 2 });
	expect((await begin(2)).status).toBe(200);
	expect(await finish(started, 'success', 2)).toMatchObject({ runAttempt: 2, state: 'succeeded' });
});

test('a new run of the current workflow replaces one that GitHub started for an older Beepboop', async () => {
	const failedRun = await failedTagRun();
	const { recover, repository, run } = failedRun;
	await storedByOlderBeepboop(failedRun);
	world.github.push(repository, {
		'.github/workflows/npm.yml': dispatchedPublishWorkflow('npm', 'main', 'npm', '')
			.replace('inputs:', 'inputs:\n      beepboop_release_tag: { type: string }'),
	}, 'Fix the workflow');
	expect((await recover(undefined, { recovery: 'redispatch' })).status).toBe(200);
	await world.wait(16_000);
	const latest = defined(repository.runs.findLast(({ path }) => path === run.path));
	expect(latest.id).not.toBe(run.id);
});

test('a retry refuses a tag that moved to a later commit', async () => {
	const { failed, recover, repository, run } = await failedTagRun();
	const later = moveOn(repository);
	repository.refs.set(`tags/${tag}`, later);
	const refused = await recover();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		`Tag ${tag} moved to ${later.slice(0, 12)}; this release builds ${failed.sourceSha.slice(0, 12)}`,
	]);
	expect(run.attempt).toBe(1);
});

test('a retry refuses a deleted tag while a branch has its name', async () => {
	const { recover, repository, run } = await failedTagRun();
	repository.refs.set(`heads/${tag}`, world.github.head(repository));
	repository.refs.delete(`tags/${tag}`);
	const refused = await recover();
	expect([refused.status, field(refused.body, 'error')]).toEqual([422, `Workflow ref ${tag} no longer exists`]);
	expect(run.attempt).toBe(1);
});

test('a retry reads the tag while a branch with its name sits at another commit', async () => {
	const { recover, repository, run } = await failedTagRun();
	repository.refs.set(`heads/${tag}`, moveOn(repository));
	expect((await recover()).status).toBe(200);
	expect(run.attempt).toBe(2);
});

test('a workflow that waits for jobs of a tag run starts when those jobs pass', async () => {
	const started = await tagRun(world, {
		mirror: { file: 'publish.yml', needs: ['npm'], needsJobs: { npm: ['publish'] }, publications: [] },
	});
	const { begin, executions, repository, run } = started;
	expect((await begin()).status).toBe(200);
	const mirrors = async () =>
		(await executions()).filter(execution => execution.operation === 'mirror' && execution.runId);
	run.jobs = [{ name: 'publish', status: 'in_progress', conclusion: null }];
	await world.workflowRun(repository, run, null, 'workflow_dispatch', 'in_progress');
	await world.wait(30_000);
	expect(await mirrors()).toEqual([]);

	run.jobs = [{ name: 'publish', status: 'completed', conclusion: 'success' }];
	await world.wait(60_000);
	expect(await mirrors()).toMatchObject([{ version: '1.2.0', sourceSha: run.headSha }]);
});

test('a workflow that waits for jobs still starts when their run failed on another job', async () => {
	const started = await tagRun(world, {
		docs: { file: 'docs.yml', needs: ['release'], publications: [] },
		mirror: { file: 'publish.yml', needs: ['npm', 'docs'], needsJobs: { npm: ['publish'] }, publications: [] },
	});
	const { begin, repository, run } = started;
	const runsOf = (file: string) => repository.runs.filter(entry => entry.path === `.github/workflows/${file}`);
	expect((await begin()).status).toBe(200);
	run.jobs = [
		{ name: 'publish', status: 'completed', conclusion: 'success' },
		{ name: 'announce', status: 'completed', conclusion: 'failure' },
	];
	expect((await finish(started, 'failure')).state).toBe('failed');
	await world.wait(30_000);
	const docs = defined(runsOf('docs.yml')[0]);
	expect(runsOf('publish.yml')).toEqual([]);

	Object.assign(docs, { status: 'completed', conclusion: 'success' });
	await world.workflowRun(repository, docs, 'success', 'workflow_dispatch');
	await world.wait(30_000);
	expect(runsOf('publish.yml')).toHaveLength(1);
});

const publishesOnTag = { file: 'publish.yml', ref: 'refs/tags/v*', publications: ['github-release:octo/widget'] };

/** Asks for the token to publish the GitHub release from the publish.yml run of an operation. */
async function publicationToken({ executions, repository }: TagRun, operation: string) {
	const execution = defined((await executions()).find(entry => entry.operation === operation && entry.runId));
	const run = defined(repository.runs.find(entry => entry.id === execution.runId));
	run.status = 'in_progress';
	const api = bearer(world, await world.runToken(runIdentity(repository, run, 'publish.yml')));
	expect((await api('/api/workflow/begin', { executionId: execution.id })).status).toBe(200);
	return api('/api/workflow/token', {
		purpose: 'publish-tagged-release',
		permissions: { contents: 'write' },
		executionId: execution.id,
	});
}

test('a workflow that waited for jobs publishes the GitHub release after their run failed on another job', async () => {
	const started = await tagRun(world, {
		mirror: { ...publishesOnTag, needs: ['npm'], needsJobs: { npm: ['publish'] } },
	});
	const { begin, ready, repository, run } = started;
	world.github.recordTag(repository, tag, 'b'.repeat(40), ready.sha, true);
	expect((await begin()).status).toBe(200);
	run.jobs = [{ name: 'publish', status: 'completed', conclusion: 'success' }];
	expect((await finish(started, 'failure')).state).toBe('failed');
	await world.wait(30_000);
	expect((await publicationToken(started, 'mirror')).status).toBe(200);
});

test('a workflow publishes the GitHub release after one that waited for jobs of the release', async () => {
	const started = await tagRun(world, {
		npm: { file: 'npm.yml', needs: ['release'], needsJobs: { release: ['publish'] }, publications: [] },
		github: { ...publishesOnTag, needs: ['npm'] },
	});
	const { execution, ready, release, repository, run, store } = started;
	world.github.recordTag(repository, tag, 'b'.repeat(40), ready.sha, true);
	const releaseRun = {
		...run,
		id: run.id + 100,
		path: '.github/workflows/publish.yml',
		jobs: [{ name: 'publish', status: 'completed', conclusion: 'success' }],
	};
	repository.runs.splice(0, Infinity, releaseRun);
	const releaseIs = (state: 'running' | 'succeeded') =>
		store({ ...inState({ ...release, attempts: 1 }, state), runId: releaseRun.id, runAttempt: 1 });
	await releaseIs('running');
	await store(inState({ ...execution, runId: undefined, attempts: 0 }, 'ready'));
	await world.wait(60_000);
	const npm = defined(repository.runs.find(entry => entry.path === '.github/workflows/npm.yml'));

	await releaseIs('succeeded');
	Object.assign(releaseRun, { status: 'completed', conclusion: 'success' });
	Object.assign(npm, { status: 'completed', conclusion: 'success' });
	await world.workflowRun(repository, npm, 'success', 'workflow_dispatch');
	await world.wait(60_000);
	expect((await publicationToken(started, 'github')).status).toBe(200);
});

test('two workflows that wait for the same workflow run one after the other', async () => {
	const started = await tagRun(world, {
		docs: { file: 'docs.yml', needs: ['npm'], publications: [] },
		mirror: { file: 'publish.yml', needs: ['npm'], publications: [] },
	});
	const { begin, repository } = started;
	const later = () => repository.runs.filter(entry => /\/(?:docs|publish)\.yml$/.test(entry.path));
	expect((await begin()).status).toBe(200);
	world.npm.publish('widget', '1.2.0');
	expect((await finish(started, 'success')).state).toBe('succeeded');
	await world.wait(30_000);
	expect(later()).toHaveLength(1);

	const first = defined(later()[0]);
	Object.assign(first, { status: 'completed', conclusion: 'success' });
	await world.workflowRun(repository, first, 'success', 'workflow_dispatch');
	await world.wait(30_000);
	expect(new Set(later().map(entry => entry.path)).size).toBe(2);
});

for (const lostResponse of [false, true]) {
	test(`a tag run that got no runner is retried once after a ${lostResponse ? 'lost' : 'successful'} response`, async () => {
		if (lostResponse) {
			world.network.serve('api.github.com', async request => {
				const response = await world.github.handle(request);
				return request.url.endsWith('/rerun-failed-jobs') ? Response.json({}, { status: 502 }) : response;
			});
		}
		const started = await tagRun(world);
		expect((await started.begin()).status).toBe(200);
		started.run.jobs = [{ name: 'Build', status: 'completed', conclusion: 'cancelled', runner_id: 0, steps: [] }];
		await finish(started, 'failure');
		await world.wait(60_000);
		expect(started.run.attempt).toBe(2);
		const second = await finish(started, 'failure', 2);
		expect(second).toMatchObject({ state: 'running', capacityRetryAttempts: [1] });
		expect(second.pendingCapacityRetry).toBeUndefined();
	});
}

test('a run that finishes while Beepboop reads its earlier state is settled at once', async () => {
	const { begin, coordinator, execution, repository, run } = await tagRun(world);
	expect((await begin()).status).toBe(200);
	world.npm.publish('widget', '1.2.0');
	const reached = Promise.withResolvers<void>(), gate = Promise.withResolvers<void>();
	let held = false;
	world.network.serve('api.github.com', async request => {
		const response = await world.github.handle(request);
		if (!held && new URL(request.url).pathname.includes('/actions/runs')) {
			held = true;
			reached.resolve();
			await gate.promise;
		}
		return response;
	});
	await coordinator.runReported(run.id, 1);
	const reading = world.wait(1_000);
	await reached.promise;
	Object.assign(run, { status: 'completed', conclusion: 'success' });
	const reported = coordinator.runReported(run.id, 1);
	gate.resolve();
	await Promise.all([reading, reported]);
	await world.wait(2_000);
	expect((await coordinator.execution(execution.id))?.state).toBe('succeeded');
});

test('a short ID that matches no operation is unknown', async () => {
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/executions/recover', { id: 'abcdef012345', recovery: 'retry' })).status).toBe(404);
});

test('a short ID shared by two operations is refused before either changes', async () => {
	const { api, coordinator, failed, recover, run } = await failedTagRun();
	const prefix = failed.id.slice(0, 8);
	const twin = `${prefix}${failed.id.slice(8).split('').reverse().join('')}`;
	expect(twin).not.toBe(failed.id);
	const row = decodeSync(
		mutableStruct({
			repository_id: Schema.Finite,
			state: Schema.String,
			document: Schema.String,
			updated_at: Schema.Finite,
		}),
		await world.db.prepare('SELECT repository_id,state,document,updated_at FROM executions WHERE id=?')
			.bind(failed.id).first(),
	);
	await world.db.prepare('INSERT INTO executions(id,repository_id,state,document,updated_at) VALUES(?,?,?,?,?)')
		.bind(twin, row.repository_id, row.state, row.document, row.updated_at).run();
	for (const refused of [await recover(prefix), await api('/api/executions/cancel', { id: prefix })]) {
		expect([refused.status, field(refused.body, 'error')]).toEqual([
			422,
			`Several executions start with ${prefix}; give more of the ID`,
		]);
	}
	expect((await coordinator.execution(failed.id))?.state).toBe('failed');
	expect(run.attempt).toBe(1);
	const longer = await api('/api/executions/cancel', { id: failed.id.slice(0, 63) });
	expect([longer.status, field(longer.body, 'id'), field(longer.body, 'state')]).toEqual([200, failed.id, 'cancelled']);
});

test('a short ID needs eight characters', async () => {
	const { failed, recover, run } = await failedTagRun();
	expect((await recover(failed.id.slice(0, 7))).status).toBe(404);
	expect(run.attempt).toBe(1);
	const retried = await recover(failed.id.slice(0, 8));
	expect([retried.status, field(retried.body, 'id')]).toEqual([200, failed.id]);
	expect(run.attempt).toBe(2);
});

test('cancelling by short ID cancels that operation', async () => {
	const { api, coordinator, failed } = await failedTagRun();
	const cancelled = await api('/api/executions/cancel', { id: failed.id.slice(0, 8) });
	expect([cancelled.status, field(cancelled.body, 'id'), field(cancelled.body, 'state')]).toEqual([
		200,
		failed.id,
		'cancelled',
	]);
	expect((await coordinator.execution(failed.id))?.state).toBe('cancelled');
});

test('a full ID with its repository reaches an operation the index has no row for', async () => {
	const { failed, recover, repository, run } = await failedTagRun();
	await world.db.prepare('DELETE FROM executions WHERE id=?').bind(failed.id).run();
	expect((await recover()).status).toBe(404);
	expect(run.attempt).toBe(1);
	const retried = await recover(failed.id, { repositoryId: repository.id });
	expect([retried.status, field(retried.body, 'id')]).toEqual([200, failed.id]);
	expect(run.attempt).toBe(2);
});
