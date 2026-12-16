import { Clock, Context, Effect, Layer } from 'effect';
import { Automation } from '@/automation/service.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { InboxEvent } from '@/github/webhooks.ts';
import type { InboxEntry, InboxOutcome } from '@/release/adapters/do/keys.ts';
import { AlarmPlanner } from '@/release/services/coordinator/alarm-planner.ts';
import { InboxQueue } from '@/release/services/coordinator/retry-queue.ts';

function deprecatedKindWarning({ delivery, event }: InboxEntry): Effect.Effect<void> {
	if (!('deprecatedKind' in event)) return Effect.void;
	return Effect.logWarning('inbox.deprecated').pipe(
		Effect.annotateLogs({ delivery, kind: event.deprecatedKind, replacement: event.kind }),
	);
}

export class InboxRouter extends Context.Service<InboxRouter, {
	readonly route: (entry: InboxEntry) => Effect.Effect<InboxOutcome, DomainError>;
}>()('beepboop/automation/InboxRouter') {
	static readonly layer = Layer.effect(
		InboxRouter,
		Effect.map(
			Automation,
			automation =>
				InboxRouter.of({
					route: entry =>
						deprecatedKindWarning(entry).pipe(
							Effect.andThen(automation.receive(entry.delivery, entry.repositoryId, entry.event)),
						),
				}),
		),
	);
}

export class Inbox extends Context.Service<Inbox, {
	readonly accept: (delivery: string, repositoryId: number, event: InboxEvent) => Effect.Effect<void, DomainError>;
	readonly drain: (now: number) => Effect.Effect<void, DomainError>;
}>()('beepboop/automation/Inbox') {
	static readonly layer = Layer.effect(
		Inbox,
		Effect.gen(function*() {
			const planner = yield* AlarmPlanner;
			const queue = yield* InboxQueue;
			const router = yield* InboxRouter;
			return Inbox.of({
				accept: Effect.fnUntraced(function*(delivery: string, repositoryId: number, event: InboxEvent) {
					const clock = yield* Clock.Clock;
					if (yield* queue.has(delivery)) return;
					const now = clock.currentTimeMillisUnsafe();
					yield* queue.add(delivery, { delivery, repositoryId, event, attempts: 0, due: now });
					yield* planner.arm(now);
				}),
				drain: now => queue.drain(now, entry => Effect.gen(function*() {
					const events = yield* router.route(entry);
					if (!events) return;
					if (events === 'wait-for-publish-action') {
						if (entry.event.kind !== 'activate-bootstrap') return;
						// Keep the original delivery and immutable scope. Waiting for a tag to move
						// does not consume the retry budget for transport failures.
						const checks = entry.event.actionChecks ?? 0;
						return {
							...entry,
							event: { ...entry.event, actionChecks: checks + 1 },
							due: now + Math.min(60, 2 ** checks) * 60_000,
						};
					}
					// Persist each scope before acknowledging its parent. A retried parent must not reset a child's budget.
					for (const [index, event] of events.entries()) {
						const delivery = `${entry.delivery}:bootstrap:${index}`;
						if (!(yield* queue.has(delivery))) {
							yield* queue.add(delivery, { delivery, repositoryId: entry.repositoryId, event, attempts: 0, due: now });
						}
					}
					return undefined;
				})),
			});
		}),
	);
}
