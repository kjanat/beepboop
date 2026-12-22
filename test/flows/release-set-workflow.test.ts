import { expect, test } from 'bun:test';
import { call } from '@root/test/support/client.ts';
import {
	buildThenRelease,
	finish,
	lastRun,
	loaded,
	prepareReleaseSet,
	publish,
	releaseSet,
} from '@root/test/support/release-sets.ts';
import { dispatchedPublishWorkflow, npmManifest, passChecks } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { roundName, untilSlotHeld } from '@/automation/release-set-workflow-driver.ts';
import { routes } from '@/contract/routes.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { releaseSetWorkflowId } from '@/release/domain/release-set.ts';

let world: World;
eachWorld(created => {
	world = created;
	world.runReleaseWorkflows();
});

for (const merge of [false, true]) {
	test(`release a prepared PR ${merge ? 'from its merge commit' : 'without merging it'}`, async () => {
		const { repository, transport, preparation, pull } = await prepareReleaseSet(world);
		const preparationId = preparation.id;
		const start = (sourceSha: string) => call(routes.releasesStartSet, { preparationId, sourceSha }, transport);
		const expected = merge ? world.github.merge(repository, pull.number).sha : pull.head.sha;
		passChecks(repository, expected);
		const targets = await call(routes.releasesSetTargets, { preparationId }, transport);
		expect(targets.head).toBe(pull.head.sha);
		expect(targets.merged).toBe(merge ? expected : undefined);
		const newer = world.github.push(repository, { 'NOTES.md': 'new work' }, 'Later change');
		await expect(start(newer.sha)).rejects.toThrow(
			'Choose the prepared PR commit or its merge commit.',
		);
		const runs = await start(expected);
		expect(runs.map(run => run.sourceSha)).toEqual([expected, expected]);
		expect((await start(expected)).map(run => run.id)).toEqual(runs.map(run => run.id));
		await world.wait(1000);
		await world.releaseWorkflow.idle(releaseSetWorkflowId(preparationId));
		const build = lastRun(repository, 'build.yml');
		expect(build.headSha).toBe(merge ? newer.sha : expected);
		expect(build.inputs.beepboop_execution_id).toBe(runs.find(run => run.operation === 'build')?.id);
		if (!merge) {
			const idle = () => world.releaseWorkflow.idle(releaseSetWorkflowId(preparationId));
			await finish(world, repository, build, 'success');
			await idle();
			const release = runs.find(run => run.operation === 'release');
			if (!release) throw new Error('Missing release');
			await call(routes.executionsPublish, { id: release.id, sourceSha: expected }, transport);
			await world.wait(1000);
			await idle();
			world.npm.publish('widget', '1.1.0');
			const run = await publish(world, repository, release.id, { outcome: 'succeeded' });
			expect(run.headSha).toBe(expected);
			await finish(world, repository, run, 'success');
			await idle();
			expect((await world.coordinator(repository).execution(release.id))?.state).toBe('succeeded');
		}
		expect(pull.merged).toBe(merge);
	});
}

test('a release workflow advances each operation after its dependencies and completes the release', async () => {
	const { repository, workflowId, idle, operation, stored, approve } = await releaseSet(world);
	await world.wait(1_000);
	await idle();
	await finish(world, repository, lastRun(repository, 'build.yml'), 'success');
	await idle();
	expect((await stored('build')).state).toBe('succeeded');
	expect((await approve('release')).state).toBe('ready');
	await world.wait(1_000);
	await idle();
	world.npm.publish('widget', '1.1.0');
	await finish(
		world,
		repository,
		await publish(world, repository, operation('release').id, { outcome: 'succeeded' }),
		'success',
	);

	expect(await idle()).toEqual([
		loaded(),
		'do build: reconcile 0 "dispatching"',
		'do build: delay 0 0',
		'wait build: wait 0 ["<build>","1 hour"]',
		'do build: reconcile 1 "running"',
		'do build: delay 1 0',
		'wait build: wait 1 ["<build>","1 hour"]',
		'do build: reconcile 2 "succeeded"',
		'do release: reconcile 0 "awaiting-approval"',
		'do release: delay 0 0',
		'wait release: wait 0 ["<release>","1 hour"]',
		'do release: reconcile 1 "awaiting-approval"',
		'do release: delay 1 0',
		'wait release: wait 1 ["<release>","1 hour"]',
		'do release: reconcile 2 "awaiting-approval"',
		'do release: delay 2 0',
		'wait release: wait 2 ["<release>","1 hour"]',
		'do release: reconcile 3 "dispatching"',
		'do release: delay 3 0',
		'wait release: wait 3 ["<release>","1 hour"]',
		'do release: reconcile 4 "succeeded"',
		'do Complete release',
	]);
	expect(world.releaseWorkflow.instances.get(workflowId)?.status).toBe('complete');
	expect((await stored('release')).state).toBe('succeeded');
});

test('changes outside a release group keep a dependent operation of a group whose version differs from another package', async () => {
	const { repository, idle, operation, stored, approve } = await releaseSet(world, [
		{ id: 'release', group: 'widget' },
		{ id: 'build', group: 'widget', needs: ['release'] },
	], { name: 'gadget', version: '2.0.0' });
	await world.wait(1_000);
	await idle();
	await approve('release');
	await world.wait(1_000);
	await idle();
	world.npm.publish('widget', '1.1.0');
	const run = await publish(world, repository, operation('release').id, { outcome: 'succeeded' });
	world.github.push(repository, {
		'package.json': npmManifest('widget', '1.1.0', { dependencies: { 'left-pad': '1.3.0' } }),
		'.github/workflows/audit.yml': dispatchedPublishWorkflow('Audit', 'main', 'audit', '      - run: make audit\n'),
	}, 'Update dependencies and the audit workflow');
	await finish(world, repository, run, 'success');
	await idle();
	expect((await stored('release')).state).toBe('succeeded');
	expect(lastRun(repository, 'build.yml').inputs.beepboop_execution_id).toBe(operation('build').id);
});

for (
	const { packages, dispatched } of [
		{ packages: 'pkg:npm/gadget', dispatched: true },
		{ packages: 'pkg:npm/widget', dispatched: false },
	]
) {
	test(`a newer release set of ${packages} ${dispatched ? 'keeps' : 'stops'} a dependent operation of widget`, async () => {
		const { repository, preparation, idle, operation, stored, approve } = await releaseSet(world, [
			{ id: 'release', group: 'widget' },
			{ id: 'build', group: 'widget', needs: ['release'] },
		], { name: 'gadget', version: '1.1.0' });
		await world.wait(1_000);
		await idle();
		await approve('release');
		await world.wait(1_000);
		await idle();
		world.npm.publish('widget', '1.1.0');
		const run = await publish(world, repository, operation('release').id, { outcome: 'succeeded' });
		const updated = world.github.push(repository, {
			'package.json': npmManifest('widget', '1.1.0', { dependencies: { 'left-pad': '1.3.0' } }),
		}, 'Update dependencies');
		const storage = world.coordinators.instance(String(repository.id)).storage;
		const prepared = await world.coordinator(repository).execution(preparation.id);
		if (prepared?.preparation?.plan._tag !== 'ReleaseSet') throw new Error('Expected a release set preparation');
		const preparationId = executionIdentifier.make('a'.repeat(64));
		const release = await stored('release');
		await storage.put(`execution:${preparationId}`, {
			...prepared,
			id: preparationId,
			preparation: {
				...prepared.preparation,
				plan: { ...prepared.preparation.plan, groups: [{ id: 'other', packages: [packages], version: '1.1.0' }] },
			},
		});
		const newerId = executionIdentifier.make('b'.repeat(64));
		await storage.put(`execution:${newerId}`, {
			...release,
			id: newerId,
			state: 'succeeded',
			sourceSha: updated.sha,
			createdAt: release.createdAt + 1,
			releaseSet: { preparationId, group: 'other', mustPublish: [] },
		});
		await finish(world, repository, run, 'success');
		await idle();
		expect((await stored('release')).state).toBe('succeeded');
		expect(repository.runs.some(entry => entry.path.endsWith('build.yml'))).toBe(dispatched);
	});
}

test('a succeeded release of one group vouches for no operation of another group', async () => {
	const { repository, preparation, stored } = await releaseSet(world, buildThenRelease, {
		name: 'gadget',
		version: '1.1.0',
	});
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const coordinator = world.coordinator(repository);
	const release = await stored('release');
	const build = await stored('build');
	await storage.put(`execution:${release.id}`, { ...release, state: 'succeeded' });
	const other = executionIdentifier.make('c'.repeat(64));
	const publications = ['pkg:npm/gadget'];
	await storage.put(`execution:${other}`, {
		...build,
		id: other,
		state: 'failed',
		workflow: { ...build.workflow, publications },
		releaseSet: { preparationId: preparation.id, group: 'other', mustPublish: [] },
	});
	expect(await coordinator.dependentPublications(preparation.stream, '1.1.0')).toEqual({
		kind: 'finishable',
		publications: [],
	});
	world.github.push(repository, {
		'package.json': npmManifest('widget', '1.1.0', { dependencies: { 'left-pad': '1.3.0' } }),
	}, 'Update dependencies');
	await expect(coordinator.recover(other, 'retry', { kind: 'admin', subject: 'admin' })).rejects.toThrow(
		'prepare the release again',
	);
});

test('an operation that depends on the release of another group stops when its own workflow changes', async () => {
	const { repository, preparation, stored } = await releaseSet(world, buildThenRelease, {
		name: 'gadget',
		version: '1.1.0',
	});
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const release = await stored('release');
	const build = await stored('build');
	await storage.put(`execution:${release.id}`, { ...release, state: 'succeeded' });
	const other = executionIdentifier.make('e'.repeat(64));
	await storage.put(`execution:${other}`, {
		...build,
		id: other,
		state: 'failed',
		dependencies: [release.id],
		workflow: { ...build.workflow, file: 'audit.yml' },
		releaseSet: { preparationId: preparation.id, group: 'other', mustPublish: [] },
	});
	const retry = () => world.coordinator(repository).recover(other, 'retry', { kind: 'admin', subject: 'admin' });
	const audit = (command: string) =>
		world.github.push(repository, {
			'.github/workflows/audit.yml': dispatchedPublishWorkflow('Audit', 'main', 'audit', `      - run: ${command}\n`),
		}, 'Change the audit workflow');
	audit('make audit');
	await expect(retry()).rejects.toThrow('prepare the release again');
	audit('make');
	expect((await retry()).state).toBe('ready');
});

test('a cancelled preparation cannot launch a release set when the version PR merges later', async () => {
	const { repository, preparation, pull, transport } = await prepareReleaseSet(world);
	await call(routes.executionsCancel, { id: preparation.id, scope: 'release' }, transport);
	const stopped = (version: string) =>
		world.coordinator(repository).releaseStopped(repository.id, preparation.stream, version);
	expect(await stopped('1.1.0')).toBe(true);
	expect(await stopped('1.2.0')).toBe(false);
	const sourceSha = world.github.merge(repository, pull.number).sha;
	const start = () => call(routes.releasesStartSet, { preparationId: preparation.id, sourceSha }, transport);
	await expect(start()).rejects.toThrow('This release was cancelled');
	await call(routes.executionsRecover, { id: preparation.id, recovery: 'retry' }, transport);
	expect(await stopped('1.1.0')).toBe(false);
	expect(await start()).toHaveLength(2);
});

test('cancelling a queued release set prevents a stale alarm or paced step from starting it', async () => {
	const { repository, preparation, merged, workflowId, operation, stored, transport, idle } = await releaseSet(world, [
		{ id: 'release', group: 'widget' },
	]);
	const id = operation('release').id;
	const coordinator = world.coordinator(repository);
	const storage = world.coordinators.instance(String(repository.id)).storage;
	await storage.put(`execution:${id}`, {
		...await stored('release'),
		package: { id: 'pkg:npm/widget', manager: 'cargo' },
	});
	await call(routes.executionsCancel, { id, scope: 'release' }, transport);
	const wake = `release-wake:${preparation.id}`;
	await coordinator.wake();
	expect(await storage.get(wake)).toBeUndefined();
	await storage.put(wake, true);
	await world.wait(1000);
	expect(await storage.get(wake)).toBeUndefined();
	expect(world.releaseWorkflow.instances.has(workflowId)).toBe(false);
	await expect(coordinator.startReleaseSet(preparation.id, merged.sha)).rejects.toThrow('This release was cancelled');
	await expect(coordinator.reservePublishSlot(preparation.id, workflowId, id)).rejects.toThrow(
		'This release was cancelled',
	);
	expect(world.budgets.calls).toHaveLength(0);
	expect(world.github.dispatches).toHaveLength(0);
	await call(routes.executionsRecover, { id, recovery: 'retry' }, transport);
	await world.wait(1000);
	await idle();
	expect((await stored('release')).state).toBe('awaiting-approval');
});

test('release cancellation terminates the workflow and stale callbacks cannot restart it', async () => {
	const { repository, preparation, workflowId, idle, operation, stored, transport } = await releaseSet(world);
	await world.wait(1000);
	await idle();
	const id = operation('build').id;
	const coordinator = world.coordinator(repository);
	expect(world.github.dispatches).toHaveLength(1);
	await call(routes.executionsCancel, { id, scope: 'release' }, transport);
	const instance = world.releaseWorkflow.instances.get(workflowId);
	expect(instance?.status).toBe('terminated');
	await call(routes.executionsCancel, { id, scope: 'release' }, transport);
	await coordinator.releaseWorkflowInterrupted(preparation.id, workflowId);
	await expect(coordinator.advanceReleaseOperation(preparation.id, workflowId, id)).rejects.toThrow(
		'This release was cancelled',
	);
	await coordinator.wake();
	await world.wait(60_000);
	expect(world.github.dispatches).toHaveLength(1);
	expect((await stored('build')).state).toBe('cancelled');
	const release = await stored('release');
	expect(release.state).toBe('cancelled');
	expect(release.releaseSet?.workflowError).toBeUndefined();
	await call(routes.executionsRecover, { id, recovery: 'retry' }, transport);
	await idle();
	expect(instance?.restarts).toBe(1);
	expect(instance?.status).toBe('running');
	await coordinator.releaseWorkflowInterrupted(preparation.id, workflowId);
	await world.wait(61_000);
	await idle();
	expect((await stored('build')).releaseSet?.workflowError).toBeUndefined();
	expect(instance?.restarts).toBe(1);
});

test('a release workflow reconciles again when its wait for an operation times out', async () => {
	const { workflowId, idle } = await releaseSet(world);
	await world.wait(1_000);
	await idle();
	world.releaseWorkflow.expire(workflowId);

	expect(await idle()).toEqual([
		loaded(),
		'do build: reconcile 0 "dispatching"',
		'do build: delay 0 0',
		'wait build: wait 0 ["<build>","1 hour"]',
		'do build: reconcile 1 "running"',
		'do build: delay 1 0',
		'wait build: wait 1 ["<build>","1 hour"]',
		'do build: reconcile 2 "running"',
		'do build: delay 2 0',
		'wait build: wait 2 ["<build>","1 hour"]',
	]);
});

test('a failed release workflow records the interruption and recovery restarts it', async () => {
	const { repository, transport, preparation, merged, workflowId, idle, operation, stored } = await releaseSet(world);
	await world.wait(1_000);
	await idle();
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = `release-set:${preparation.id}`;
	const release = await storage.get(key);
	await storage.put(key, { target: merged.sha, ids: [operation('release').id], workflowId, started: true });
	world.releaseWorkflow.expire(workflowId);
	await idle();
	expect(world.releaseWorkflow.instances.get(workflowId)?.status).toBe('errored');
	await world.wait(61_000);
	expect((await stored('release')).releaseSet?.workflowError).toBe(
		'Release coordination interrupted. Sync with GitHub.',
	);
	await storage.put(key, release);
	await call(routes.executionsRecover, { id: operation('build').id, recovery: 'reconcile' }, transport);

	expect(await idle()).toEqual([
		loaded(),
		'do build: reconcile 0 "dispatching"',
		'do build: delay 0 0',
		'wait build: wait 0 ["<build>","1 hour"]',
		'do build: reconcile 1 "running"',
		'do build: delay 1 0',
		'wait build: wait 1 ["<build>","1 hour"]',
		'throw build: reconcile 2 Error(Operation is not in this release)',
		'do Record coordination failure',
		loaded(),
		'do build: reconcile 0 "running"',
		'do build: delay 0 0',
		'wait build: wait 0 ["<build>","1 hour"]',
	]);
	expect(world.releaseWorkflow.instances.get(workflowId)?.restarts).toBe(1);
	expect(world.coordinators.calls.filter(entry => entry.method === 'advanceReleaseOperation')).toHaveLength(9);
	expect((await stored('release')).releaseSet?.workflowError).toBeUndefined();
});

test('a paced release operation reserves its slot, sleeps, and waits out a registry rate limit', async () => {
	const { repository, workflowId, idle, operation, stored, approve } = await releaseSet(world, [
		{ id: 'release', group: 'widget' },
	]);
	const releaseExecution = operation('release');
	const storage = world.coordinators.instance(String(repository.id)).storage;
	await storage.put(`execution:${releaseExecution.id}`, {
		...await stored('release'),
		package: { id: 'pkg:npm/widget', manager: 'cargo' },
	});
	await world.budgets.instance('crates-io').storage.put('arrival:update', Date.now() + 40 * 60_000);
	await world.wait(1_000);
	await idle();
	expect((await approve('release')).state).toBe('ready');
	await world.wait(1_000);
	await idle();
	const until = new Date(Date.now() + 30 * 60_000).toISOString();
	await finish(
		world,
		repository,
		await publish(world, repository, releaseExecution.id, { outcome: 'rate-limited', retryAfter: until }),
		'failure',
	);
	await idle();
	world.npm.publish('widget', '1.1.0');
	await finish(
		world,
		repository,
		await publish(world, repository, releaseExecution.id, { outcome: 'succeeded' }),
		'success',
	);

	const label = 'release pkg:npm/widget';
	expect(await idle()).toEqual([
		'do Load release operations [{"id":"<release>","operation":"release pkg:npm/widget","paced":true,"dependencies":[]}]',
		`do ${label}: reserve 659000`,
		`sleep ${label}: paced 659000`,
		`do ${label}: reserve 2 0`,
		`do ${label}: reconcile 0 "awaiting-approval"`,
		`do ${label}: delay 0 0`,
		`wait ${label}: wait 0 ["<release>","1 hour"]`,
		`do ${label}: reconcile 1 "awaiting-approval"`,
		`do ${label}: delay 1 0`,
		`wait ${label}: wait 1 ["<release>","1 hour"]`,
		`do ${label}: reconcile 2 "dispatching"`,
		`do ${label}: delay 2 0`,
		`wait ${label}: wait 2 ["<release>","1 hour"]`,
		`do ${label}: reconcile 3 "ready"`,
		`do ${label}: delay 3 1800000`,
		`sleep ${label}: deferred 3 1800000`,
		`do ${label}: reconcile 4 "dispatching"`,
		`do ${label}: delay 4 0`,
		`wait ${label}: wait 4 ["<release>","1 hour"]`,
		`do ${label}: reconcile 5 "running"`,
		`do ${label}: delay 5 1798000`,
		`sleep ${label}: deferred 5 1798000`,
		`do ${label}: reconcile 6 "running"`,
		`do ${label}: delay 6 0`,
		`wait ${label}: wait 6 ["<release>","1 hour"]`,
		`do ${label}: reconcile 7 "running"`,
		`do ${label}: delay 7 0`,
		`wait ${label}: wait 7 ["<release>","1 hour"]`,
		`do ${label}: reconcile 8 "succeeded"`,
		'do Complete release',
	]);
	expect(world.releaseWorkflow.instances.get(workflowId)?.status).toBe('complete');
	expect(world.budgets.calls.map(entry => entry.method)).toEqual(['reserve', 'reserve', 'defer']);
});

test('a paced operation reserves again after each sleep until no wait remains', async () => {
	const waits = [60_000, 30_000, 0];
	const steps: string[] = [];
	await Effect.runPromise(untilSlotHeld(
		round =>
			Effect.sync(() => {
				steps.push(roundName('crate: reserve', round));
				return waits[round - 1] ?? 0;
			}),
		(round, wait) =>
			Effect.sync(() => {
				steps.push(`${roundName('crate: paced', round)} ${wait}`);
			}),
	));
	expect(steps).toEqual([
		'crate: reserve',
		'crate: paced 60000',
		'crate: reserve 2',
		'crate: paced 2 30000',
		'crate: reserve 3',
	]);
});

test('the first round keeps the step names of a workflow already running', () => {
	expect([roundName('crate: reserve', 1), roundName('crate: paced', 1)]).toEqual(['crate: reserve', 'crate: paced']);
});
