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
					// Keep held events available for Retry. Page past them without
					// reading unrelated stops or starving later notifications.
					const pending: AutomationEvent[] = [];
					const size = Math.min(limit, 128);
					let after: string | undefined;
					while (pending.length < limit) {
						const entries = yield* storage.list(Keys.releaseEventOutbox, size, after);
						if (!entries.length) break;
						const holds = yield* storage.values(entries.map(entry => Keyspace.key(Keys.releaseEventHeld, entry.id)));
						for (const entry of entries) {
							if (!holds.has(Keyspace.key(Keys.releaseEventHeld, entry.id))) pending.push(entry.value);
							if (pending.length === limit) return pending;
						}
						if (entries.length < size) break;
						after = entries.at(-1)?.id;
					}
					return pending;
				}),
				// Serialized with cancellation. A list read alone never grants delivery.
				beginDelivery: Effect.fnUntraced(function*(id: string) {
					const event = yield* storage.get(Keys.releaseEventOutbox, id);
					if (!event || (yield* storage.has(Keys.releaseEventHeld, id))) return;
					return event;
				}),
				acknowledge: id => storage.remove(Keys.releaseEventOutbox, id),
			});
		}),
	);
}
