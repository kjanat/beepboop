import { Effect } from 'effect';
import { fromPromise, toDomainError } from '@/domain/problems/classify.ts';
import { DomainError } from '@/domain/problems/domain-error.ts';
import { retryTransient } from '@/kernel/http/retry.ts';

export type RpcMode = 'idempotent' | 'once';

function transient(cause: unknown): boolean {
	if (!(cause instanceof Error) || cause.name === 'AbortError' || '_tag' in cause) return false;
	if ('overloaded' in cause && cause.overloaded === true) return false;
	if ('retryable' in cause) return cause.retryable === true;
	// A disconnected Workers RPC channel can surface as an unflagged Error.
	return cause.message === 'Network connection lost.';
}

/** Resolve the binding inside run. A rejected Durable Object stub may stay broken. */
export function fromRpc<A>(
	mode: RpcMode,
	run: (signal: AbortSignal) => Promise<A>,
): Effect.Effect<A, DomainError> {
	if (mode === 'once') return fromPromise(run);
	return Effect.tryPromise({
		try: run,
		catch: cause => ({ cause, retryable: transient(cause) }),
	}).pipe(
		retryTransient({ attempts: 3, delay: 250, while: failure => failure.retryable }),
		Effect.mapError(({ cause, retryable }) =>
			retryable
				? new DomainError({
					problem: { code: 'upstream', service: 'rpc', retryable: true },
					message: 'Beepboop RPC is temporarily unavailable. Try again.',
					cause,
				})
				: toDomainError(cause)
		),
	);
}
