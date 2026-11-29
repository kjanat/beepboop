import { Clock, Effect } from 'effect';
import type { CredentialReader } from '@/credentials/vault.ts';
import type { Actor, AuditAction } from '@/domain/audit.ts';
import type { DeliveryProblem, VersionChangedPayload } from '@/domain/notification-delivery-payloads.ts';
import type { DestinationInput } from '@/domain/notification-request-and-view-schemas.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict, precondition } from '@/domain/problems/domain-error.ts';
import type { WatchedPackageReference } from '@/domain/watched-registries.ts';
import { formatWatchedPackage } from '@/domain/watched-registries.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type {
	DeliveryRecord,
	NotificationDelivery,
	NotificationDeliveryMessage,
	NotificationDestination,
	NotificationSubscription,
	RevisedDestination,
} from '@/notifications/notification.ts';
import { changesDeliveryTarget, deliveryDecision, notificationDeliveryMessage } from '@/notifications/notification.ts';
import type { NotificationPoster } from '@/notifications/send.ts';
import { send } from '@/notifications/send.ts';

export interface NotificationQueue {
	sendBatch(messages: Iterable<MessageSendRequest<NotificationDeliveryMessage>>): Promise<unknown>;
}
export interface NotificationQueueMessage {
	readonly body: unknown;
	readonly attempts: number;
	ack(): void;
	retry(options: { delaySeconds: number }): void;
}

export interface DestinationStore {
	readonly list: Effect.Effect<NotificationDestination[], DomainError>;
	current(id: string): Effect.Effect<RevisedDestination | undefined, DomainError>;
	readonly subscriptions: Effect.Effect<NotificationSubscription[], DomainError>;
	save(
		id: string,
		input: DestinationInput,
		createdAt: number,
		revision: { readonly expected: number | null; readonly next: number },
	): Effect.Effect<boolean, DomainError>;
	remove(id: string): Effect.Effect<void, DomainError>;
	setSubscription(subscription: NotificationSubscription, subscribed: boolean): Effect.Effect<void, DomainError>;
	subscribeNew(reference: WatchedPackageReference): Effect.Effect<void, DomainError>;
}

export interface DeliveryStore {
	readonly recent: Effect.Effect<NotificationDelivery[], DomainError>;
	find(id: string): Effect.Effect<NotificationDelivery | undefined, DomainError>;
	stage(payload: VersionChangedPayload): Effect.Effect<string[], DomainError>;
	record(id: string, record: DeliveryRecord): Effect.Effect<void, DomainError>;
	settle(id: string, record: { readonly state: 'failed'; readonly problem: DeliveryProblem }): Effect.Effect<
		void,
		DomainError
	>;
}

export interface NotificationAudit {
	record(actor: Actor, action: AuditAction, target: string): Effect.Effect<void, DomainError>;
}

export interface NotificationPorts {
	readonly audit: NotificationAudit;
	readonly destinations: DestinationStore;
	readonly deliveries: DeliveryStore;
	readonly credentials: CredentialReader['Service'];
	readonly credentialStored: (alias: string) => Effect.Effect<boolean, DomainError>;
	readonly poster: NotificationPoster;
	readonly queue: NotificationQueue;
}

export class Notifications {
	constructor(private readonly ports: NotificationPorts) {}
	destinations(): Effect.Effect<NotificationDestination[], DomainError> {
		return this.ports.destinations.list;
	}
	subscriptions(): Effect.Effect<NotificationSubscription[], DomainError> {
		return this.ports.destinations.subscriptions;
	}
	recent(): Effect.Effect<NotificationDelivery[], DomainError> {
		return this.ports.deliveries.recent;
	}
	saveDestination(input: DestinationInput, actor: Actor): Effect.Effect<string, DomainError> {
		return Effect.gen({ self: this }, function*() {
			if (!(yield* this.ports.credentialStored(input.credential))) {
				return yield* precondition('Store the webhook URL under this credential alias before using it');
			}
			const id = input.id ?? crypto.randomUUID();
			const current = yield* this.ports.destinations.current(id);
			const revision = current === undefined
				? { expected: null, next: 0 }
				: { expected: current.revision, next: current.revision + Number(changesDeliveryTarget(current, input)) };
			const saved = yield* this.ports.destinations.save(id, input, yield* Clock.currentTimeMillis, revision);
			if (!saved) return yield* conflict('stale-revision', 'The destination changed while saving; save it again');
			yield* this.ports.audit.record(actor, 'notification.save', id);
			return id;
		});
	}
	removeDestination(id: string, actor: Actor): Effect.Effect<void, DomainError> {
		return this.ports.destinations.remove(id).pipe(
			Effect.andThen(this.ports.audit.record(actor, 'notification.remove', id)),
		);
	}
	setSubscription(
		subscription: NotificationSubscription,
		subscribed: boolean,
		actor: Actor,
	): Effect.Effect<void, DomainError> {
		return this.ports.destinations.setSubscription(subscription, subscribed).pipe(Effect.andThen(
			this.ports.audit.record(
				actor,
				subscribed ? 'notification.subscribe' : 'notification.unsubscribe',
				`${formatWatchedPackage(subscription)} ${subscription.destinationId}`,
			),
		));
	}
	subscribeNew(reference: WatchedPackageReference): Effect.Effect<void, DomainError> {
		return this.ports.destinations.subscribeNew(reference);
	}
	stage(payload: VersionChangedPayload): Effect.Effect<void, DomainError> {
		return this.ports.deliveries.stage(payload).pipe(
			Effect.flatMap(ids =>
				ids.length
					? fromPromise(() =>
						this.ports.queue.sendBatch(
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
			const delivery = yield* this.ports.deliveries.find(parsed.data.deliveryId);
			if (delivery?.state !== 'pending') return message.ack();
			const destination = yield* this.ports.destinations.current(delivery.destinationId);
			const outcome = yield* send(
				{
					credentials: this.ports.credentials,
					poster: this.ports.poster,
					current: id => this.ports.destinations.current(id),
				},
				delivery,
				destination,
			);
			const decision = deliveryDecision(outcome, message.attempts);
			yield* this.ports.deliveries.record(delivery.id, decision.record);
			return decision.kind === 'retry' ? message.retry({ delaySeconds: decision.delaySeconds }) : message.ack();
		});
	}
	exhausted(message: NotificationQueueMessage): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const parsed = safeDecode(notificationDeliveryMessage, message.body);
			if (parsed.success) {
				yield* this.ports.deliveries.settle(parsed.data.deliveryId, {
					state: 'failed',
					problem: { kind: 'attempts-exhausted' },
				});
			}
			message.ack();
		});
	}
}
