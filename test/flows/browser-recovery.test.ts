import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { recoveryActions } from '@/contract/views';
import { recoveryAction } from '@/ui/browser/recovery.ts';

test('a recover form sends each recovery action it names and refuses any other', async () => {
	expect(await Promise.all(recoveryActions.map(action => Effect.runPromise(recoveryAction(action))))).toEqual([
		'retry',
		'reconcile',
		'redispatch',
	]);
	for (const value of [undefined, '', 'rerun']) {
		expect((await Effect.runPromise(Effect.flip(recoveryAction(value)))).message).toBe('Choose a recovery action.');
	}
});
