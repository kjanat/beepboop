import { Clock, Context, Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { upstream } from '@/domain/problems/domain-error.ts';

// Pinned clients abort a POST at 30s. Leave room for the response.
export const registrationTiming = { workMs: 24_000, responseMs: 26_000 };
export const RegistrationTiming = Context.Reference<typeof registrationTiming>(
	'beepboop/automation/RegistrationTiming',
	{
		defaultValue: () => registrationTiming,
	},
);

export function registrationTimeout() {
	return upstream('github', 'Workflow registration timed out. Retry the request.');
}

export const beforeRegistrationDeadline = Effect.fnUntraced(function*<A, R>(
	work: Effect.Effect<A, DomainError, R>,
	deadline: number,
	timeout?: DomainError,
) {
	const remaining = deadline - (yield* Clock.currentTimeMillis);
	if (remaining <= 0) return yield* (timeout ?? registrationTimeout());
	return yield* Effect.timeoutOrElse(work, {
		duration: remaining,
		orElse: () => Effect.fail(timeout ?? registrationTimeout()),
	});
});
