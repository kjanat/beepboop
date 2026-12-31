import { expect, spyOn, test } from 'bun:test';
import { beginTagRun, frozenTagRun, tagObserver } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { failureOf } from '@/actions/protocol.ts';
import { withAutomation } from '@/automation/service.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';

let world: World;
eachWorld(created => {
	world = created;
});

test('a coordinator result that does not match its schema fails as an internal error', async () => {
	const coordinator = world.coordinators.instance('7').object;
	Object.defineProperty(coordinator, 'preparationVersions', { value: async () => ['1.0.0', 2] });
	Object.defineProperty(coordinator, 'wake', { value: async () => 'ignored' });

	const versions = await world.run(
		withAutomation(service => Effect.flip(service.coordinators.preparationVersions(7, defaultStreamName))),
	);
	expect(versions.problem.code).toBe('internal');
	const woken = await world.run(withAutomation(service => Effect.flip(service.coordinators.wake(7))));
	expect(woken.problem.code).toBe('internal');
	expect(
		await world.run(withAutomation(service => service.coordinators.releaseExecutions(7, defaultStreamName, '1.0.0'))),
	)
		.toEqual([]);
});

const id = executionIdentifier.make('release');

test('a disconnected execution read retries with a fresh coordinator stub', async () => {
	const coordinator = world.coordinators.instance('7').object;
	const get = spyOn(world.coordinators, 'getByName');
	const read = spyOn(coordinator, 'execution')
		.mockRejectedValueOnce(new Error('Network connection lost.'))
		.mockResolvedValue(undefined);

	const execution = await world.run(withAutomation(service => service.coordinators.execution(7, id)));

	expect(execution).toBeUndefined();
	expect(read.mock.calls).toEqual([[id], [id]]);
	expect(get.mock.calls).toEqual([['7'], ['7']]);
});

test('a preparation version lookup can recover from a transient coordinator failure', async () => {
	const versions = spyOn(world.coordinators.instance('7').object, 'preparationVersions')
		.mockRejectedValueOnce(Object.assign(new Error('Transient RPC failure'), { retryable: true }))
		.mockResolvedValue(['1.0.0']);

	const result = await world.run(
		withAutomation(service => service.coordinators.preparationVersions(7, defaultStreamName)),
	);

	expect(result).toEqual(['1.0.0']);
	expect(versions.mock.calls).toEqual([[defaultStreamName], [defaultStreamName]]);
});

test('retrying a lost enqueue response creates one execution for the observed run', async () => {
	const run = await beginTagRun(world, { publish: tagObserver });
	const coordinator = world.coordinator(run.repository);
	const enqueue = coordinator.enqueue.bind(coordinator);
	const calls = spyOn(coordinator, 'enqueue').mockImplementationOnce(async (...args) => {
		await enqueue(...args);
		throw new Error('Network connection lost.');
	});

	const response = await run.begin('publish');

	expect(response.status).toBe(200);
	expect(calls).toHaveBeenCalledTimes(2);
	const observed = (await run.executions()).filter(execution => execution.trigger.kind === 'observed');
	expect(observed).toMatchObject([{ state: 'running', runId: run.identity.runId }]);
});

test('begin can repeat a registration whose response was lost after the run was bound', async () => {
	const { run, historicalId, parentRun, repository, trigger } = await frozenTagRun(world);
	parentRun.status = 'completed';
	parentRun.conclusion = 'success';
	const coordinator = world.coordinator(repository);
	const register = coordinator.register.bind(coordinator);
	const registrations = spyOn(coordinator, 'register').mockImplementationOnce(async (...args) => {
		await register(...args);
		throw new Error('Network connection lost.');
	});

	const response = await run.begin('release', 'v1.2.0');

	expect(response.status).toBe(200);
	expect(registrations).toHaveBeenCalledTimes(2);
	expect(registrations.mock.calls[1]?.slice(0, 3)).toEqual(registrations.mock.calls[0]?.slice(0, 3));
	expect(await coordinator.execution(historicalId)).toMatchObject({ state: 'running', runId: trigger.runId });
});

test('exhausted registration retries let the Action retry begin as an upstream failure', async () => {
	const { run, parentRun, repository } = await frozenTagRun(world);
	parentRun.status = 'completed';
	parentRun.conclusion = 'success';
	const register = spyOn(world.coordinator(repository), 'register')
		.mockRejectedValue(Object.assign(new Error('private transport detail'), { retryable: true }));

	const response = await run.begin('release', 'v1.2.0');

	expect(register).toHaveBeenCalledTimes(3);
	expect(response.status).toBe(502);
	expect(response.body).toMatchObject({ problem: { code: 'upstream', service: 'rpc', retryable: true } });
	const failure = await Effect.runPromise(failureOf(Response.json(response.body, { status: response.status })));
	expect(failure.retryable).toBe(true);
	expect(failure.message).not.toContain('private transport detail');
});

test.each(
	[
		['Network connection lost.', 3, {}],
		['Transient RPC failure', 3, { retryable: true }],
		['Network connection lost.', 1, { retryable: false }],
		['Aborted request', 1, { name: 'AbortError', retryable: true }],
		['Overloaded coordinator', 1, { retryable: true, overloaded: true }],
		['Execution data is invalid', 1, {}],
	] as const,
)('execution read failure %s stops after %i attempts', async (message, attempts, flags) => {
	const failure = Object.assign(new Error(message), flags);
	const read = spyOn(world.coordinators.instance('7').object, 'execution').mockRejectedValue(failure);

	const error = await world.run(withAutomation(service => Effect.flip(service.coordinators.execution(7, id))));

	expect(error.cause).toBe(failure);
	expect(read).toHaveBeenCalledTimes(attempts);
	if (attempts === 3) expect(error.problem).toMatchObject({ code: 'upstream', service: 'rpc', retryable: true });
});

test('a lost connection does not replay a cancellation that may already have taken effect', async () => {
	const failure = new Error('Network connection lost.');
	const cancel = spyOn(world.coordinators.instance('7').object, 'cancel').mockRejectedValue(failure);

	const error = await world.run(
		withAutomation(service =>
			Effect.flip(service.coordinators.cancel(7, id, { kind: 'system', component: 'beepboop' }))
		),
	);

	expect(error.cause).toBe(failure);
	expect(cancel).toHaveBeenCalledTimes(1);
});
