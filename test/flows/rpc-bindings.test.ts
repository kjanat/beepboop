import { expect, mock, test } from 'bun:test';
import { Effect, Schedule } from 'effect';
import { bindingSigner } from '@/github/signing.ts';
import { TransientBackoff } from '@/kernel/http/retry.ts';
import { PublishPacing } from '@/publication/publish-pace.ts';

const immediate = Effect.provideService(TransientBackoff, () => Schedule.forever);

test('a budget reservation retries with the same key on a new stub', async () => {
	const reserve = mock(async (_kind: string, _key: string) => 1234)
		.mockRejectedValueOnce(new Error('Network connection lost.'));
	const budget = mock(() => ({ reserve, defer: async () => {} }));

	const slot = await Effect.runPromise(
		PublishPacing.use(pacing => pacing.reserve('cargo', 'update', 'release-1'))
			.pipe(Effect.provide(PublishPacing.layer(budget)), immediate),
	);

	expect(slot).toBe(1234);
	expect(budget).toHaveBeenCalledTimes(2);
	expect(reserve.mock.calls).toEqual([['update', 'release-1'], ['update', 'release-1']]);
});

test('the signer retries identity lookup but never repeats a signature request after losing its response', async () => {
	const key = { userId: 'Release Bot', publicKey: 'public key' };
	const disconnect = new Error('Network connection lost.');
	const identity = mock(async () => key).mockRejectedValueOnce(disconnect);
	const sign = mock(async () => 'signature').mockRejectedValueOnce(disconnect);
	const signer = bindingSigner({ identity, sign });

	expect(await Effect.runPromise(signer.identity.pipe(immediate))).toEqual(key);
	const failure = await Effect.runPromise(signer.sign('payload', 'caller').pipe(Effect.flip, immediate));

	expect(identity).toHaveBeenCalledTimes(2);
	expect(failure.cause).toBe(disconnect);
	expect(sign).toHaveBeenCalledTimes(1);
});
