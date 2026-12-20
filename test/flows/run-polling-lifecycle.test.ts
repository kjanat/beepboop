import { expect, jest, mock, test } from 'bun:test';
import { Window } from 'happy-dom';

// The browser module uses DOM types instead of the Worker's global types.
const { pollChanges }: {
	pollChanges(options: { rendered: number; load(signal: AbortSignal): Promise<number>; changed(): void }): () => void;
} = await import(new URL('../../src/ui/browser/polling.ts', import.meta.url).href);

test('polling waits for cancelled requests to settle, ignores late snapshots and stops on a change', async () => {
	const window = new Window();
	const { document } = window;
	const originals = ['window', 'document'].map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const);
	Object.assign(globalThis, { window, document });
	jest.useFakeTimers();
	const advance = (ms: number) => jest.advanceTimersByTime(ms);
	function hide(hidden: boolean) {
		Object.defineProperty(document, 'hidden', { value: hidden, configurable: true });
		document.dispatchEvent(new window.Event('visibilitychange'));
	}
	const requests: { signal: AbortSignal; resolve(value: number): void }[] = [];
	const changed = mock();
	hide(false);
	const stop = pollChanges({
		rendered: 100,
		load(signal) {
			const { resolve, promise } = Promise.withResolvers<number>();
			requests.push({ signal, resolve });
			return promise;
		},
		changed,
	});
	try {
		for (const reason of ['hidden', 'pagehide', 'timeout', 'success']) {
			const count = requests.length;
			advance(4999);
			expect(requests).toHaveLength(count);
			advance(1);
			const request = requests[count];
			if (!request) throw new Error(`Missing request for ${reason}`);
			if (reason === 'hidden') {
				hide(true);
				expect(request.signal.aborted).toBe(true);
				hide(false);
				window.dispatchEvent(new window.Event('pagehide'));
				window.dispatchEvent(new window.Event('pageshow'));
			}
			if (reason === 'pagehide') window.dispatchEvent(new window.Event('pagehide'));
			if (reason === 'timeout') advance(20_000);
			const success = reason === 'success';
			expect(request.signal.aborted).toBe(!success);
			if (!success) advance(60_000);
			request.resolve(101);
			await Promise.resolve();
			expect(changed).toHaveBeenCalledTimes(success ? 1 : 0);
			if (success || reason === 'pagehide') advance(60_000);
			expect(requests).toHaveLength(count + 1);
			if (reason === 'pagehide') window.dispatchEvent(new window.Event('pageshow'));
		}
	} finally {
		stop();
		jest.useRealTimers();
		for (const [key, descriptor] of originals) {
			if (descriptor) Object.defineProperty(globalThis, key, descriptor);
			else Reflect.deleteProperty(globalThis, key);
		}
		await window.happyDOM.close();
	}
});
