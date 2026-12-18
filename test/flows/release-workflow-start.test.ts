import { expect, spyOn, test } from 'bun:test';
import { call } from '@root/test/support/client.ts';
import { finish, lastRun, loaded, releaseSet } from '@root/test/support/release-sets.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { routes } from '@/contract/routes.ts';

let world: World;
eachWorld(created => {
	world = created;
	world.runReleaseWorkflows();
});

test('a release workflow that fails to start is started again, once even when Cloudflare drops the reply', async () => {
	const { repository, preparation, workflowId, idle } = await releaseSet(world);
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const create = world.releaseWorkflow.create.bind(world.releaseWorkflow);
	const creating = spyOn(world.releaseWorkflow, 'create')
		.mockImplementationOnce(async () => {
			throw new Error('Workflows is unavailable');
		})
		.mockImplementationOnce(async options => {
			await create(options);
			throw new Error('Connection reset');
		});
	await world.wait(1_000);
	expect(world.releaseWorkflow.instances.has(workflowId)).toBe(false);
	const wake = await storage.get(`release-wake:${preparation.id}`);
	expect(wake).toEqual({ due: Date.now() + 59_000 });

	await world.wait(60_000);
	expect(creating).toHaveBeenCalledTimes(2);
	expect(await storage.get(`release-wake:${preparation.id}`)).toBeUndefined();
	expect(await storage.get(`release-set:${preparation.id}`)).toMatchObject({ started: true });
	expect((await idle()).slice(0, 4)).toEqual([
		loaded(),
		'do build: reconcile 0 "dispatching"',
		'do build: delay 0 0',
		'wait build: wait 0 ["<build>","1 hour"]',
	]);
});

test('Retry of a completed member retains the hold until the Workflow accepts its restart', async () => {
	const { repository, preparation, workflowId, operation, stored, transport, idle } = await releaseSet(world);
	await world.wait(1_000);
	await idle();
	await finish(world, repository, lastRun(repository, 'build.yml'), 'success');
	await idle();
	const id = operation('build').id;
	await call(routes.executionsCancel, { id, scope: 'release' }, transport);
	const retry = () => call(routes.executionsRecover, { id, recovery: 'retry' }, transport);
	const instance = await world.releaseWorkflow.get(workflowId);
	spyOn(instance, 'restart').mockRejectedValueOnce(new Error('Workflows unavailable'));
	spyOn(world.releaseWorkflow, 'get').mockResolvedValueOnce(instance);
	await expect(retry()).rejects.toThrow();
	const stopped = () => world.coordinator(repository).releaseStopped(repository.id, preparation.stream, '1.1.0');
	expect(await stopped()).toBe(true);
	expect((await stored('build')).releaseCancelledBy).toBeDefined();
	expect((await stored('release')).releaseCancelledBy).toBeDefined();

	await retry();
	await idle();
	expect(await stopped()).toBe(false);
	expect(world.releaseWorkflow.instances.get(workflowId)?.restarts).toBe(1);
	expect((await stored('build')).state).toBe('succeeded');
	expect(world.github.dispatches).toHaveLength(1);
});

test.each(['running', 'errored'])(
	'cancellation finds a %s Workflow even after both creation replies are lost',
	async status => {
		const { repository, preparation, workflowId, operation, stored, transport, idle } = await releaseSet(world);
		const storage = world.coordinators.instance(String(repository.id)).storage;
		const create = world.releaseWorkflow.create.bind(world.releaseWorkflow);
		const creating = spyOn(world.releaseWorkflow, 'create').mockImplementationOnce(async options => {
			await create(options);
			throw new Error('Connection reset');
		});
		spyOn(world.releaseWorkflow, 'get').mockRejectedValueOnce(new Error('Unavailable'));
		await world.wait(1_000);
		await idle();
		const instance = world.releaseWorkflow.instances.get(workflowId);
		if (!instance) throw new Error('Expected Workflow creation to succeed');
		if (status === 'errored') {
			instance.status = 'errored';
			await world.coordinator(repository).releaseWorkflowInterrupted(preparation.id, workflowId);
			expect((await stored('release')).releaseSet?.workflowError).toBeDefined();
		}
		const key = `release-set:${preparation.id}`;
		expect(await storage.get(key)).not.toHaveProperty('started');
		const id = operation('build').id;
		await call(routes.executionsCancel, { id, scope: 'release' }, transport);
		if (status === 'running') expect(instance.status).toBe('terminated');
		const retry = () => call(routes.executionsRecover, { id, recovery: 'retry' }, transport);
		spyOn(world.releaseWorkflow, 'get').mockRejectedValueOnce(new Error('Unavailable'));
		await expect(retry()).rejects.toThrow();
		expect((await stored('build')).releaseCancelledBy).toBeDefined();
		await retry();
		await world.wait(1_000);
		await idle();
		expect(instance.restarts).toBe(1);
		expect(world.releaseWorkflow.instances.get(workflowId)?.status).toBe('running');
		expect(creating).toHaveBeenCalledTimes(1);
		expect(await storage.get(key)).toMatchObject({ started: true });
		expect((await stored('release')).releaseSet?.workflowError).toBeUndefined();
	},
);

test.each(['restart reply', 'GitHub rerun', 'commit', 'commit reply'])(
	'when the %s fails after restart, the Workflow only runs if Retry committed',
	async failure => {
		const { repository, preparation, workflowId, operation, stored, transport, idle } = await releaseSet(world);
		await world.wait(1_000);
		await idle();
		const id = operation('build').id;
		const build = lastRun(repository, 'build.yml');
		await call(routes.executionsCancel, { id, scope: 'release' }, transport);
		const retry = () => call(routes.executionsRecover, { id, recovery: 'retry' }, transport);
		const instance = world.releaseWorkflow.instances.get(workflowId);
		if (!instance) throw new Error('Missing release Workflow');
		if (failure === 'restart reply') {
			const handle = await world.releaseWorkflow.get(workflowId);
			const restart = handle.restart.bind(handle);
			spyOn(handle, 'restart').mockImplementationOnce(async () => {
				await restart();
				throw new Error('Restart reply lost');
			});
			spyOn(world.releaseWorkflow, 'get').mockResolvedValueOnce(handle);
		} else if (failure === 'GitHub rerun') {
			world.network.serve('api.github.com', request =>
				new URL(request.url).pathname.endsWith('/rerun-failed-jobs')
					? new Response(null, { status: 422 })
					: world.github.handle(request));
		} else {
			const storage = world.coordinators.instance(String(repository.id)).storage;
			const transaction = storage.transaction.bind(storage);
			spyOn(storage, 'transaction').mockImplementationOnce(async closure => {
				// Recovery removes the last version hold in the same transaction.
				// Losing the response after commit must not simulate a rollback.
				if (failure === 'commit reply') await transaction(closure);
				throw new Error('Recovery write interrupted');
			});
		}
		await expect(retry()).rejects.toThrow();
		expect(instance.restarts).toBe(1);
		const reran = failure === 'commit' || failure === 'commit reply';
		expect(build.attempt).toBe(reran ? 2 : 1);
		const committed = failure === 'commit reply';
		if (committed) await idle();
		expect(await world.coordinator(repository).releaseStopped(repository.id, preparation.stream, '1.1.0')).toBe(
			!committed,
		);
		expect(instance.status).toBe(committed ? 'running' : 'terminated');
		if (!reran) {
			world.network.serve('api.github.com', request => world.github.handle(request));
			await retry();
			await idle();
			expect(instance.restarts).toBe(2);
			expect(instance.status).toBe('running');
			expect((await stored('build')).releaseCancelledBy).toBeUndefined();
			expect(build.attempt).toBe(2);
		}
	},
);
