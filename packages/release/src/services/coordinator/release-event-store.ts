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
	readonly acknowledge: (id: string) => Effect.Effect<void, DomainError>;
}>()('beepboopbot/release/ReleaseEventStore') {
	static readonly layer = Layer.effect(
		ReleaseEventStore,
		Effect.gen(function*() {
			const storage = yield* DurableStorage;
			const executions = yield* Executions;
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
					const stops = yield* storage.list(Keys.releaseStopped);
					const held = new Set(stops.flatMap(stop => stop.value.flatMap(hold => hold.events)));
					if (entries.length === limit && entries.some(entry => held.has(entry.id))) {
						entries = yield* storage.list(Keys.releaseEventOutbox, limit + held.size);
					}
					return entries.filter(entry => !held.has(entry.id)).slice(0, limit).map(entry => entry.value);
				}),
				acknowledge: id => storage.remove(Keys.releaseEventOutbox, id),
			});
		}),
	);
}
