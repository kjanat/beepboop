import { expect, test } from 'bun:test';
import { discoveredWidget } from '@root/test/support/client.ts';
import { defined } from '@root/test/support/defined.ts';
import { ownerId } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { only, releaseExecutions } from '@root/test/support/releases.ts';
import { npmManifest, widget } from '@root/test/support/repositories.ts';
import { tagRun } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { adminSubject, eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { Store } from '@/automation/store.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { createExecution, expectedRunTitle, inState } from '@/release/domain/execution/execution.ts';
import { executionTriggerKey, parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import { releaseEventId } from '@/release/domain/identity-keys.ts';
import { releaseSummaries } from '@/release/domain/summaries.ts';
import { executionCard, pipeline } from '@/server/views/executions.ts';

let world: World;
eachWorld(created => {
	world = created;
});

async function fixture(
	state: 'running' | 'blocked' | 'verifying' | 'failed' | 'cancelled' = 'running',
	publications: Publication[] = [],
) {
	const repository = widget(world.github);
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const record = await Effect.runPromise(new Store(world.db).repositories.get(repository.id));
	if (!record) throw new Error('Repository missing');
	const ready = await world.run(requireReady(record));
	const source = world.github.head(repository);
	const execution = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'release',
		trigger: parseExecutionTrigger('cancel'),
		sourceSha: source,
		version: '1.0.0',
	}));
	const coordinator = world.coordinator(repository);
	repository.runs.push({
		id: 123,
		path: '.github/workflows/publish.yml',
		event: 'workflow_dispatch',
		headSha: source,
		headBranch: repository.defaultBranch,
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: expectedRunTitle(execution),
		inputs: { beepboop_execution_id: execution.id },
	});
	const run = repository.runs.find(run => run.id === 123);
	if (!run) throw new Error('Workflow run missing');
	await coordinator.enqueue({
		...inState(execution, state),
		attempts: 1,
		runId: run.id,
		runAttempt: 1,
		workflowSha: source,
		publications,
	});
	const cancellations: string[] = [];
	world.network.serve('api.github.com', request => {
		if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/cancel')) cancellations.push(request.url);
		return world.github.handle(request);
	});
	return { repository, coordinator, execution, run, cancellations };
}

for (const state of ['running', 'blocked', 'failed'] as const) {
	test(`cancellation refuses an already successful workflow while the operation is ${state}`, async () => {
		const { coordinator, execution, run, cancellations } = await fixture(state);
		run.status = 'completed';
		run.conclusion = 'success';
		await expect(coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) })).rejects.toThrow(
			'already completed successfully',
		);
		expect((await coordinator.execution(execution.id))?.state).toBe(state);
		expect(cancellations).toEqual([]);
		expect(run.conclusion).toBe('success');
	});
}

const publishedReceipt: Publication = {
	id: 'pkg:npm/widget',
	manager: 'npm',
	name: 'widget',
	version: '1.0.0',
	outcome: 'succeeded',
	required: true,
	url: 'https://www.npmjs.com/package/widget/v/1.0.0',
};
const unverifiedPublication: Publication = {
	id: 'pkg:npm/widget-extra',
	manager: 'npm',
	name: 'widget-extra',
	version: '1.0.0',
	outcome: 'pending',
	required: true,
};

test('cancelling a verifying operation after its workflow succeeded keeps its publications and stops verification', async () => {
	const { coordinator, execution, run, cancellations } = await fixture('verifying', [
		publishedReceipt,
		unverifiedPublication,
	]);
	run.status = 'completed';
	run.conclusion = 'success';
	const stored = await coordinator.execution(execution.id);
	if (!stored) throw new Error('Execution missing');
	const cancelled = await coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) });
	expect([cancelled.state, cancelled.cancelledBy]).toEqual(['cancelled', { kind: 'admin', subject: String(ownerId) }]);
	expect(cancellations).toEqual([]);
	expect(run.conclusion).toBe('success');
	const calls = world.network.mark();
	await world.wait(61_000);
	const settled = await coordinator.execution(execution.id);
	expect(settled?.state).toBe('cancelled');
	expect(settled?.publications).toEqual(stored.publications);
	expect(defined(releaseSummaries([cancelled])[0]).attention).toBe(true);
	expect(world.network.since(calls).filter(call => call.host === 'registry.npmjs.org')).toEqual([]);
	await expect(coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) })).rejects.toThrow(
		'Execution has already finished',
	);
});

for (const status of [202, 409]) {
	test(`a verifying operation whose workflow rerun succeeds during a ${status} cancellation response ends cancelled`, async () => {
		const { coordinator, execution, run } = await fixture('verifying', [publishedReceipt, unverifiedPublication]);
		world.network.serve('api.github.com', request => {
			if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/cancel')) {
				run.status = 'completed';
				run.conclusion = 'success';
				return Response.json({ message: 'Workflow completed' }, { status });
			}
			return world.github.handle(request);
		});
		const stored = await coordinator.execution(execution.id);
		if (!stored) throw new Error('Execution missing');
		const cancelled = await coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) });
		expect([cancelled.state, cancelled.cancelledBy]).toEqual(['cancelled', {
			kind: 'admin',
			subject: String(ownerId),
		}]);
		expect(cancelled.publications).toEqual(stored.publications);
		expect(run.conclusion).toBe('success');
	});
}

test('explicit cancellation stops the workflow and clears attention while keeping Retry available', async () => {
	const { coordinator, execution, run, cancellations } = await fixture();
	const actor = { kind: 'admin' as const, subject: String(ownerId) };
	const cancelled = await coordinator.cancel(execution.id, actor);
	expect(cancelled.state).toBe('cancelled');
	expect(run.conclusion).toBe('cancelled');
	expect(cancellations).toHaveLength(1);
	const release = defined(releaseSummaries([cancelled])[0]);
	expect(pipeline(release, Date.now())?.status.label).toBe('Cancelled');
	expect(release.attention).toBe(false);
	expect(executionCard(cancelled, Date.now()).retryable).toBe(true);
	const retry = await coordinator.recover(execution.id, 'retry', actor);
	expect(retry.cancelledBy).toBeUndefined();
	expect([run.status, run.attempt]).toEqual(['queued', 2]);
});

test('cancelling the release stops its queued workflows and refuses a late run of the same version until Retry', async () => {
	const { begin, coordinator, execution, executions, ready, release } = await tagRun(world, {
		mirror: { file: 'publish.yml', ref: 'main', needs: ['npm'], publications: [] },
	});
	const api = bearer(world, await world.cliSession());
	const mirror = defined((await executions()).find(entry => entry.operation === 'mirror'));
	const other = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream: defaultStreamName,
			version: '1.3.0',
			sourceSha: ready.sha,
			operation: 'release',
			trigger: { kind: 'release', version: '1.3.0', sourceSha: ready.sha },
		})),
	);
	expect((await api('/api/executions/cancel', { id: release.id, scope: 'release' })).status).toBe(200);
	for (const { id } of [execution, mirror]) {
		expect(await coordinator.execution(id)).toMatchObject({
			state: 'cancelled',
			releaseCancelledBy: { kind: 'admin', subject: adminSubject },
		});
	}
	expect((await coordinator.execution(other.id))?.state).toBe(other.state);
	expect((await begin()).status).toBe(422);

	expect((await api('/api/executions/recover', { id: release.id, recovery: 'retry' })).status).toBe(200);
	for (const { id } of [release, mirror]) {
		expect(defined(await coordinator.execution(id)).releaseCancelledBy).toBeUndefined();
	}
});

test('later pushes cannot recreate a stopped release, but another version can still start', async () => {
	const session = await world.cliSession();
	const api = bearer(world, session);
	const repository = await discoveredWidget(world, session);
	const push = async (version: string, note: string) => {
		world.github.push(repository, { 'package.json': npmManifest('widget', version), 'NOTES.md': note }, note);
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(1000);
	};
	await push('1.1.0', 'Prepare 1.1.0');
	const release = await only(api, 'release');
	expect((await api('/api/executions/cancel', { id: release.id, scope: 'release' })).status).toBe(200);
	await push('1.1.0', 'Document the change');
	expect(await only(api, 'release')).toMatchObject({ id: release.id, state: 'cancelled' });
	await push('1.2.0', 'Prepare 1.2.0');
	expect((await releaseExecutions(api)).map(run => [run.version, run.state])).toEqual([
		['1.2.0', 'awaiting-approval'],
		['1.1.0', 'cancelled'],
	]);
});

test('a release stop holds pending notifications until Retry and never replays acknowledged events', async () => {
	const { repository, coordinator, execution } = await fixture();
	const actor = { kind: 'admin' as const, subject: String(ownerId) };
	const version = defined(execution.version);
	const id = releaseEventId({ ...execution, version });
	const event = {
		id,
		source: repository.name,
		event: 'release' as const,
		version,
		release: {
			id,
			repository: { id: repository.id, name: repository.name },
			stream: execution.stream,
			commit: execution.sourceSha,
			version,
			artifacts: [],
			publications: [publishedReceipt],
		},
	};
	const { storage } = world.coordinators.instance(String(repository.id));
	await storage.put(`release-event:${id}`, event);
	await storage.put(`release-emitted:${id}`, true);
	const unrelated = { ...event, id: 'release:other' };
	await storage.put('release-event:other', unrelated);
	// A sweep already listed this event, then cancellation won the hand-off.
	expect(await coordinator.releaseEvents()).toContainEqual(event);
	await coordinator.cancel(execution.id, actor, 'release');
	expect(await coordinator.releaseEvents()).toEqual([unrelated]);
	expect(await coordinator.beginReleaseEventDelivery(id)).toBeUndefined();
	await coordinator.recover(execution.id, 'retry', actor);
	expect(await coordinator.releaseEvents()).toContainEqual(event);
	expect(await coordinator.beginReleaseEventDelivery(id)).toEqual(event);
	await coordinator.acknowledgeReleaseEvent(id);
	expect(await coordinator.beginReleaseEventDelivery(id)).toBeUndefined();
	await coordinator.cancel(execution.id, actor, 'release');
	await coordinator.recover(execution.id, 'retry', actor);
	expect(await coordinator.releaseEvents()).toEqual([unrelated]);
});

test('GitHub cancellation failure leaves the stop in place and the request can be repeated', async () => {
	const { coordinator, execution, run } = await fixture('running', [publishedReceipt]);
	const actor = { kind: 'admin' as const, subject: String(ownerId) };
	world.network.serve(
		'api.github.com',
		request =>
			request.method === 'POST' && new URL(request.url).pathname.endsWith('/cancel')
				? Response.json({ message: 'Unavailable' }, { status: 403 })
				: world.github.handle(request),
	);
	await expect(coordinator.cancel(execution.id, actor, 'release')).rejects.toThrow('could not confirm');
	const stopped = defined(await coordinator.execution(execution.id));
	expect(stopped).toMatchObject({ state: 'cancelled', releaseCancelledBy: actor });
	expect(stopped.stopProgress).toMatchObject({ phase: 'unconfirmed', githubRuns: [run.id] });
	expect(stopped.publications[0]?.outcome).toBe('succeeded');
	expect(defined(releaseSummaries([stopped])[0]).attention).toBe(true);
	await expect(coordinator.recover(execution.id, 'reconcile', actor)).rejects.toThrow('This release was cancelled');
	world.network.serve('api.github.com', request => world.github.handle(request));
	await coordinator.cancel(execution.id, actor, 'finish');
	expect(run.conclusion).toBe('cancelled');
	expect((await coordinator.execution(execution.id))?.stopProgress).toBeUndefined();
	await coordinator.recover(execution.id, 'retry', actor);
	await coordinator.cancel(execution.id, actor, 'finish');
	expect((await coordinator.execution(execution.id))?.releaseCancelledBy).toBeUndefined();
});

test('a completed failed workflow can still be cancelled to stop release recovery', async () => {
	const { coordinator, execution, run, cancellations } = await fixture();
	run.status = 'completed';
	run.conclusion = 'failure';
	const cancelled = await coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) });
	expect(cancelled.state).toBe('cancelled');
	expect(cancellations).toEqual([]);
	expect(run.conclusion).toBe('failure');
});

test('a GitHub-cancelled run can be cancelled to stop recovery, and an operator cancellation only once', async () => {
	const { coordinator, execution, run, cancellations } = await fixture('cancelled');
	run.status = 'completed';
	run.conclusion = 'cancelled';
	const cancelled = await coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) });
	expect([cancelled.state, cancelled.cancelledBy]).toEqual(['cancelled', { kind: 'admin', subject: String(ownerId) }]);
	expect(cancellations).toEqual([]);
	await expect(coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) })).rejects.toThrow(
		'Execution has already finished',
	);
});

test('an accepted cancellation survives failure to reread the workflow run', async () => {
	const { coordinator, execution, run } = await fixture();
	let accepted = false;
	world.network.serve('api.github.com', request => {
		const path = new URL(request.url).pathname;
		if (request.method === 'POST' && path.endsWith('/cancel')) {
			accepted = true;
			return world.github.handle(request);
		}
		if (accepted && path.endsWith(`/actions/runs/${run.id}`)) {
			return Response.json({ message: 'Read unavailable' }, { status: 403 });
		}
		return world.github.handle(request);
	});
	const cancelled = await coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) });
	expect(cancelled.state).toBe('cancelled');
	expect(run.conclusion).toBe('cancelled');
});

for (const status of [202, 409]) {
	test(`successful workflow completion racing a ${status} cancellation response preserves the operation`, async () => {
		const { coordinator, execution, run } = await fixture();
		world.network.serve('api.github.com', request => {
			if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/cancel')) {
				run.status = 'completed';
				run.conclusion = 'success';
				return Response.json({ message: 'Workflow completed' }, { status });
			}
			return world.github.handle(request);
		});
		await expect(coordinator.cancel(execution.id, { kind: 'admin', subject: String(ownerId) })).rejects.toThrow(
			'already completed successfully',
		);
		expect((await coordinator.execution(execution.id))?.state).toBe('running');
		expect(run.conclusion).toBe('success');
	});
}

for (const published of [true, false]) {
	test(`Retry resumes a successful workflow without rerunning it (verified during stop: ${published})`, async () => {
		const { coordinator, execution: publish, repository, run: github, store } = await tagRun(world);
		const stream = defaultStreamName, version = '1.2.0';
		github.status = 'completed';
		github.conclusion = 'success';
		await store(inState({
			...publish,
			runId: github.id,
			runAttempt: 1,
			github: { kind: 'succeeded', completed: true, status: 'completed', conclusion: 'success' },
			publications: [{ ...publishedReceipt, version, outcome: 'pending' }],
		}, 'verifying'));
		const actor = { kind: 'admin' as const, subject: String(ownerId) };
		await coordinator.cancel(publish.id, actor, 'release');
		if (published) world.npm.publish('widget', version);
		await world.wait(61_000);
		const stopped = defined(await coordinator.execution(publish.id));
		expect(stopped).toMatchObject({ state: 'cancelled', releaseCancelledBy: actor });
		expect(stopped.publications[0]?.outcome).toBe(published ? 'succeeded' : 'pending');
		expect(await coordinator.releaseEvents()).toEqual([]);
		const resumed = await coordinator.recover(publish.id, 'retry', actor);
		expect(resumed.state).toBe(published ? 'succeeded' : 'verifying');
		expect(resumed.releaseCancelledBy).toBeUndefined();
		expect(resumed.cancelledBy).toBeUndefined();
		expect(await coordinator.releaseStopped(repository.id, stream, version)).toBe(false);
		expect(github.attempt).toBe(1);
	});
}

test('Retry refreshes a run that succeeded just before cancellation', async () => {
	const { coordinator, execution: publish, repository, run, store } = await tagRun(world);
	const version = '1.2.0', dispatches = world.github.dispatches.length;
	await store(inState({
		...publish,
		runId: run.id,
		runAttempt: 1,
		publications: [{ ...publishedReceipt, version, outcome: 'pending' }],
	}, 'running'));
	run.status = 'completed';
	run.conclusion = 'success';
	const actor = { kind: 'admin' as const, subject: String(ownerId) };
	await coordinator.cancel(publish.id, actor, 'release');
	const resumed = await coordinator.recover(publish.id, 'retry', actor);
	expect(resumed).toMatchObject({ state: 'verifying', github: { kind: 'succeeded' }, runId: run.id });
	expect(await coordinator.releaseStopped(repository.id, defaultStreamName, version)).toBe(false);
	world.npm.publish('widget', version);
	await world.wait(61_000);
	expect((await coordinator.execution(publish.id))?.state).toBe('succeeded');
	expect(run.attempt).toBe(1);
	expect(world.github.dispatches).toHaveLength(dispatches);
});
