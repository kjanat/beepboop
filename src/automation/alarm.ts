import { Clock, Context, Effect, Layer } from 'effect';
import { Inbox } from '@/automation/inbox.ts';
import { Reconciler } from '@/automation/reconciler.ts';
import { ReleaseArchives } from '@/automation/release-archives.ts';
import { ReleaseSets } from '@/automation/release-sets.ts';
import { SetupEdits } from '@/automation/setup-edits.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { AlarmPlanner } from '@/release/services/coordinator/alarm-planner.ts';
import { CoordinatorLock } from '@/release/services/coordinator/coordinator-lock.ts';

export class Alarm extends Context.Service<Alarm, {
	readonly fire: Effect.Effect<void, DomainError>;
}>()('beepboop/automation/Alarm') {
	static readonly layer = Layer.effect(
		Alarm,
		Effect.gen(function*() {
			const lock = yield* CoordinatorLock;
			const inbox = yield* Inbox;
			const sets = yield* ReleaseSets;
			const archives = yield* ReleaseArchives;
			const planner = yield* AlarmPlanner;
			const reconciler = yield* Reconciler;
			const setupEdits = yield* SetupEdits;
			return Alarm.of({
				fire: Effect.gen(function*() {
					const now = (yield* Clock.Clock).currentTimeMillisUnsafe();
					yield* inbox.drain(now);
					yield* archives.drain(now);
					yield* Effect.all([
						lock.serialized(Effect.gen(function*() {
							yield* sets.deliver(now);
							if (yield* planner.reconcileDue(now)) yield* reconciler.reconcile();
						})),
						lock.serialized(setupEdits.rebuildDue),
					], { concurrency: 'unbounded' });
					yield* planner.reschedule;
				}),
			});
		}),
	);
}
