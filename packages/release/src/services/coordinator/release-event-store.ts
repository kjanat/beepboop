import { Context, Effect, Layer } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { Keyspace } from '@/persistence/durable/keyspace.ts';
import { DurableStorage } from '@/persistence/durable/storage.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import type { AutomationEvent } from '@/release/domain/execution/types.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';

export class ReleaseEventStore extends Context.Service<ReleaseEventStore, {
	readonly emitted: (id: string) => Effect.Effect<boolean, DomainError>;
	readonly record: (repositoryId: number, event: AutomationEvent) => Effect.Effect<void, DomainError>;
	readonly pending: (limit: number) => Effect.Effect<AutomationEvent[], DomainError>;
	readonly beginDelivery: (id: string) => Effect.Effect<AutomationEvent | undefined, DomainError>;
	readonly acknowledge: (id: string) => Effect.Effect<void, DomainError>;
}>()('beepboopbot/release/ReleaseEventStore') {
	static readonly layer = Layer.effect(
		ReleaseEventStore,
		Effect.gen(function*() {
			const storage = yield* DurableStorage;
			const executions = yield* Executions;
			const heldEvents = storage.list(Keys.releaseStopped).pipe(
				Effect.map(stops => new Set(stops.flatMap(stop => stop.value.flatMap(hold => hold.events)))),
			);
			return ReleaseEventStore.of({
				emitted: id => storage.has(Keys.releaseEmitted, id),
				record: (repositoryId, event) =>
					executions.commit(
						[{ entity: 'release', id: event.id, repositoryId, value: event }],
						[
							Keyspace.write(Keys.releaseEventOutbox, event.id, event),
							Keyspace.write(Keys.releaseEmitted, event.id, true),
						],
					),
				pending: Effect.fnUntraced(function*(limit: number) {
					let entries = yield* storage.list(Keys.releaseEventOutbox, limit);
					if (!entries.length) return [];
					// Leave undelivered events in the outbox until Retry lifts the stop.
					// An acknowledgement can still remove an event already in flight.
					const held = yield* heldEvents;
					if (entries.length === limit && entries.some(entry => held.has(entry.id))) {
						entries = yield* storage.list(Keys.releaseEventOutbox, limit + held.size);
					}
					return entries.filter(entry => !held.has(entry.id)).slice(0, limit).map(entry => entry.value);
				}),
				// Serialized with cancellation. A list read alone never grants delivery.
				beginDelivery: Effect.fnUntraced(function*(id: string) {
					const event = yield* storage.get(Keys.releaseEventOutbox, id);
					if (!event || (yield* heldEvents).has(id)) return;
					return event;
				}),
				acknowledge: id => storage.remove(Keys.releaseEventOutbox, id),
			});
		}),
	);
}
