import { Effect, Result, Schema } from 'effect';
import type { DeliveryProblem, VersionChangedPayload } from '@/domain/notification-delivery-payloads.ts';
import { deliveryProblem, versionChangedPayload } from '@/domain/notification-delivery-payloads.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { DeliveryFields, DeliveryRecord, NotificationDelivery } from '@/notifications/notification.ts';
import { deliveryStates } from '@/notifications/notification.ts';
import type { Sql } from '@/persistence/d1/database.ts';
import { optionalColumn, parse } from '@/persistence/d1/database.ts';

const storedProblem = Schema.fromJsonString(deliveryProblem);
const fields = {
	id: Schema.String,
	event_id: Schema.String,
	destination_id: Schema.String,
	document: Schema.String,
	attempts: Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)),
	updated_at: Schema.Finite,
};
const [pending, delivered, failed] = deliveryStates;
const delivery = Schema.Union([
	mutableStruct({ ...fields, state: Schema.Literal(pending), problem: Schema.NullOr(storedProblem) }),
	mutableStruct({ ...fields, state: Schema.Literal(delivered), problem: Schema.Null }),
	mutableStruct({ ...fields, state: Schema.Literal(failed), problem: storedProblem }),
]);
type DeliveryRow = Decoded<typeof delivery>;
const pendingDelivery = mutableStruct({ id: Schema.String });

function notificationDelivery(row: DeliveryRow): NotificationDelivery {
	const decoded = Result.try((): unknown => JSON.parse(row.document)).pipe(
		Result.flatMap(Schema.decodeUnknownResult(versionChangedPayload)),
	);
	const fields: DeliveryFields = {
		id: row.id,
		eventId: row.event_id,
		destinationId: row.destination_id,
		payload: Result.getOrNull(decoded),
		...(Result.isFailure(decoded) ? { payloadError: 'Invalid notification payload' } : {}),
		attempts: row.attempts,
		updatedAt: row.updated_at,
	};
	if (row.state === 'delivered') return { ...fields, state: row.state };
	if (row.state === 'failed') return { ...fields, state: row.state, problem: row.problem };
	return { ...fields, state: row.state, ...(row.problem === null ? {} : { problem: row.problem }) };
}

function encodedProblem(problem: DeliveryProblem): string {
	return Schema.encodeSync(storedProblem)(problem);
}

export class NotificationDeliveryStore {
	constructor(private readonly sql: Sql) {}

	recent(): Effect.Effect<NotificationDelivery[], DomainError> {
		return this.sql.all('SELECT * FROM notification_deliveries ORDER BY updated_at DESC LIMIT 50').pipe(
			Effect.flatMap(rows => parse(mutableArray(delivery), rows)),
			Effect.map(rows => rows.map(notificationDelivery)),
		);
	}

	find(id: string): Effect.Effect<NotificationDelivery | undefined, DomainError> {
		return this.sql.first('SELECT * FROM notification_deliveries WHERE id=?', id).pipe(
			Effect.flatMap(optionalColumn(delivery, notificationDelivery)),
		);
	}

	stage(payload: VersionChangedPayload): Effect.Effect<string[], DomainError> {
		return Effect.clockWith(clock =>
			this.sql.run(
				"INSERT OR IGNORE INTO notification_deliveries (id, event_id, destination_id, document, state, attempts, updated_at) SELECT ? || ':' || d.id, ?, d.id, ?, 'pending', 0, ? FROM notification_destinations d JOIN notification_subscriptions s ON s.destination_id = d.id WHERE d.enabled=1 AND s.registry=? AND s.name=?",
				payload.id,
				payload.id,
				JSON.stringify(payload),
				clock.currentTimeMillisUnsafe(),
				payload.package.registry,
				payload.package.name,
			).pipe(
				Effect.andThen(
					this.sql.all(
						"SELECT id FROM notification_deliveries WHERE event_id=? AND state='pending' ORDER BY id",
						payload.id,
					),
				),
				Effect.flatMap(rows => parse(mutableArray(pendingDelivery), rows)),
				Effect.map(rows => rows.map(row => row.id)),
			)
		);
	}

	record(id: string, record: DeliveryRecord): Effect.Effect<void, DomainError> {
		return Effect.clockWith(clock =>
			this.sql.run(
				"UPDATE notification_deliveries SET state=?, problem=?, attempts=attempts+1, updated_at=? WHERE id=? AND state='pending'",
				record.state,
				record.state === 'delivered' ? null : encodedProblem(record.problem),
				clock.currentTimeMillisUnsafe(),
				id,
			).pipe(Effect.asVoid)
		);
	}

	settle(id: string, record: Extract<DeliveryRecord, { state: 'failed' }>): Effect.Effect<void, DomainError> {
		return Effect.clockWith(clock =>
			this.sql.run(
				"UPDATE notification_deliveries SET state=?, problem=?, updated_at=? WHERE id=? AND state='pending'",
				record.state,
				encodedProblem(record.problem),
				clock.currentTimeMillisUnsafe(),
				id,
			).pipe(Effect.asVoid)
		);
	}
}
