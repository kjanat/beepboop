import { expect, spyOn, test } from 'bun:test';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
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

test.each(
	[
		['Network connection lost.', 3, {}],
		['Transient RPC failure', 3, { retryable: true }],
		['Overloaded coordinator', 1, { retryable: true, overloaded: true }],
		['Execution data is invalid', 1, {}],
	] as const,
)('execution read failure %s stops after %i attempts', async (message, attempts, flags) => {
	const failure = Object.assign(new Error(message), flags);
	const read = spyOn(world.coordinators.instance('7').object, 'execution').mockRejectedValue(failure);

	const error = await world.run(withAutomation(service => Effect.flip(service.coordinators.execution(7, id))));

	expect(error.cause).toBe(failure);
	expect(read).toHaveBeenCalledTimes(attempts);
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
