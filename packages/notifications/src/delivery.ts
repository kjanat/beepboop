import { Clock, Effect } from 'effect';
import type { Vault } from '@/credentials/vault.ts';
import type { WatchedRegistry } from '@/domain/catalog.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import { NotificationDeliveries } from '@/notifications/adapters/d1/deliveries.ts';
import { NotificationDestinations } from '@/notifications/adapters/d1/destinations.ts';
import type { DestinationInput } from '@/notifications/contract.ts';
import type {
	NotificationDelivery,
	NotificationDeliveryMessage,
	NotificationDestination,
	NotificationSubscription,
	VersionChangedPayload,
} from '@/notifications/notification.ts';
import { notificationDeliveryMessage } from '@/notifications/notification.ts';
import type { Sender } from '@/notifications/send.ts';
import { send } from '@/notifications/send.ts';
import { AuditStore } from '@/persistence/d1/audit.ts';
import type { Sql, SqlDatabase } from '@/persistence/d1/database.ts';
import { sql } from '@/persistence/d1/database.ts';

// Matches max_retries of the beepboop-notifications consumer in wrangler.toml.
export const notificationQueueMaxRetries = 4;

export function notificationRetryDelaySeconds(attempts: number): number {
	return Math.min(3600, 30 * 2 ** (attempts - 1));
}

export interface NotificationQueue {
	sendBatch(messages: Iterable<MessageSendRequest<NotificationDeliveryMessage>>): Promise<unknown>;
}
export interface NotificationQueueMessage {
	readonly body: unknown;
	readonly attempts: number;
	ack(): void;
	retry(options: { delaySeconds: number }): void;
}

export class Notifications {
	private readonly audit: AuditStore;
	private readonly destinationStore: NotificationDestinations;
	private readonly deliveries: NotificationDeliveries;
	private readonly sender: Sender;
	constructor(
		db: SqlDatabase | Sql,
		vault: () => Pick<Vault, 'reveal'>,
		private readonly queue: NotificationQueue,
		request: Fetcher = platformFetch,
	) {
		const statements = sql(db);
		this.audit = new AuditStore(statements);
		this.destinationStore = new NotificationDestinations(statements);
		this.deliveries = new NotificationDeliveries(statements);
		this.sender = { vault, request, destinations: this.destinationStore };
	}
	destinations(): Effect.Effect<NotificationDestination[], DomainError> {
		return this.destinationStore.list();
	}
	subscriptions(): Effect.Effect<NotificationSubscription[], DomainError> {
		return this.destinationStore.subscriptions();
	}
	recent(): Effect.Effect<NotificationDelivery[], DomainError> {
		return this.deliveries.recent();
	}
	saveDestination(input: DestinationInput, actor: string): Effect.Effect<string, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const clock = yield* Clock.Clock;

			yield* this.destinationStore.credentialStored(input.credential).pipe(
				Effect.filterOrFail(
					saved => saved,
					() => precondition('Store the webhook URL as a secret before using it'),
				),
			);
			const id = input.id ?? crypto.randomUUID();
			yield* this.destinationStore.save(id, input, clock.currentTimeMillisUnsafe());
			yield* this.audit.record(actor, 'notification.save', id);
			return id;
		});
	}
	removeDestination(id: string, actor: string): Effect.Effect<void, DomainError> {
		return this.destinationStore.remove(id).pipe(Effect.andThen(this.audit.record(actor, 'notification.remove', id)));
	}
	setSubscription(
		subscription: NotificationSubscription,
		subscribed: boolean,
		actor: string,
	): Effect.Effect<void, DomainError> {
		return this.destinationStore.setSubscription(subscription, subscribed).pipe(Effect.andThen(this.audit.record(
			actor,
			subscribed ? 'notification.subscribe' : 'notification.unsubscribe',
			`${subscription.registry}:${subscription.name} ${subscription.destinationId}`,
		)));
	}
	subscribeNew(registry: WatchedRegistry, name: string): Effect.Effect<void, DomainError> {
		return this.destinationStore.subscribeNew(registry, name);
	}
	stage(payload: VersionChangedPayload): Effect.Effect<void, DomainError> {
		return this.deliveries.stage(payload).pipe(
			Effect.flatMap(ids =>
				ids.length
					? fromPromise(() =>
						this.queue.sendBatch(
							ids.map(deliveryId => ({ body: { deliveryId } satisfies NotificationDeliveryMessage })),
						)
					)
					: Effect.void
			),
		);
	}
	deliver(message: NotificationQueueMessage): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const parsed = safeDecode(notificationDeliveryMessage, message.body);
			if (!parsed.success) return message.ack();
			const delivery = yield* this.deliveries.find(parsed.data.deliveryId);
			if (delivery?.state !== 'pending') return message.ack();
			const destination = yield* this.destinationStore.current(delivery.destinationId);
			const outcome = yield* send(this.sender, delivery, destination);
			if (outcome.state === 'retryable' && message.attempts <= notificationQueueMaxRetries) {
				yield* this.deliveries.record(delivery.id, outcome);
				return message.retry({ delaySeconds: notificationRetryDelaySeconds(message.attempts) });
			}
			yield* this.deliveries.record(
				delivery.id,
				outcome.state === 'retryable' ? { state: 'failed', problem: outcome.problem } : outcome,
			);
			return message.ack();
		});
	}
	exhausted(message: NotificationQueueMessage): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const parsed = safeDecode(notificationDeliveryMessage, message.body);
			if (parsed.success) yield* this.deliveries.fail(parsed.data.deliveryId, { kind: 'attempts-exhausted' });
			message.ack();
		});
	}
}
