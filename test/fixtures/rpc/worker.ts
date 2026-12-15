import { DurableObject } from 'cloudflare:workers';
import { Effect, Logger } from 'effect';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import { failure } from '@/server/failure.ts';

export class Probe extends DurableObject {
	async cancelled(signal: AbortSignal): Promise<boolean> {
		const stop = AbortSignal.any([signal, AbortSignal.timeout(1000)]);
		if (!stop.aborted) {
			await new Promise<void>(resolve => stop.addEventListener('abort', () => resolve(), { once: true }));
		}
		return signal.aborted;
	}

	async check(kind: string): Promise<void> {
		if (kind === 'precondition') {
			throw new DomainError({
				problem: precondition('The crate needs a license').problem,
				message: 'The crate needs a license',
				detail: 'server-only detail',
				cause: new Error('server-only cause'),
			});
		}
		if (kind === 'upstream') {
			throw new DomainError({
				problem: { code: 'upstream', service: 'registry', retryable: true },
				message: 'Registry lookup failed',
			});
		}
		if (kind === 'malformed') {
			throw Object.assign(new Error('server-only malformed detail'), {
				_tag: 'DomainError',
				problem: { code: 'unexpected' },
			});
		}
		throw new Error('server-only defect');
	}
}

export default {
	async fetch(request: Request, env: { PROBE: DurableObjectNamespace<Probe> }): Promise<Response> {
		try {
			const probe = env.PROBE.getByName('test');
			const kind = new URL(request.url).pathname.slice(1);
			if (kind === 'abort') {
				const controller = new AbortController();
				const cancelled = probe.cancelled(controller.signal);
				setTimeout(() => controller.abort(), 50);
				return Response.json({ cancelled: await cancelled });
			}
			await probe.check(kind);
			return new Response('Unexpected success');
		} catch (error) {
			return Effect.runPromise(failure(request, toDomainError(error)).pipe(Effect.provide(Logger.layer([]))));
		}
	},
};
