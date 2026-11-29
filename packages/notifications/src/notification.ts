import { Schema } from 'effect';
import { packageVersionChangedEvent } from '@/domain/automation-events.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';
import type { NotificationKind } from '@/notifications/domain/notification-kinds.ts';
import type { WatchedPackageReference } from '@/notifications/domain/watched-registries.ts';
import { watchedRegistries } from '@/notifications/domain/watched-registries.ts';
import { packagePageHref } from '@/publication/domain/links.ts';

export const deliveryStates = ['pending', 'delivered', 'failed'] as const;
export type DeliveryState = (typeof deliveryStates)[number];

// Matches max_retries of the beepboop-notifications consumer in wrangler.toml.
export const notificationQueueMaxRetries = 4;

export function notificationRetryDelaySeconds(attempts: number): number {
	return Math.min(3600, 30 * 2 ** (attempts - 1));
}

export const fixedDeliveryProblems = [
	'invalid-payload',
	'destination-unavailable',
	'destination-removed',
	'destination-changed',
	'credential-unavailable',
	'credential-not-https-url',
	'credential-not-slack-webhook',
	'request-failed',
	'attempts-exhausted',
	'staged-before-queued-delivery',
] as const;
export type DeliveryProblem =
	| { kind: (typeof fixedDeliveryProblems)[number] }
	| { kind: 'http-status'; status: number };
export const deliveryProblem: Schema.Codec<DeliveryProblem, unknown> = Schema.Union([
	mutableStruct({ kind: Schema.Literals(fixedDeliveryProblems) }),
	mutableStruct({ kind: Schema.Literal('http-status'), status: Schema.Int }),
]);
const deliveryProblemLabels = {
	'invalid-payload': 'Invalid notification payload',
	'destination-unavailable': 'Destination unavailable',
	'destination-removed': 'Destination removed',
	'destination-changed': 'Destination changed before sending',
	'credential-unavailable': 'Webhook credential unavailable',
	'credential-not-https-url': 'Credential is not an HTTPS URL',
	'credential-not-slack-webhook': 'Credential is not a Slack webhook URL',
	'request-failed': 'Request failed',
	'attempts-exhausted': 'Delivery attempts exhausted',
	'staged-before-queued-delivery': 'Staged before queued delivery and never sent',
} as const satisfies Record<(typeof fixedDeliveryProblems)[number], string>;
export function deliveryProblemLabel(problem: DeliveryProblem): string {
	return problem.kind === 'http-status' ? `HTTP ${problem.status}` : deliveryProblemLabels[problem.kind];
}

export type DeliveryOutcome =
	| { state: 'delivered' }
	| { state: 'failed'; problem: DeliveryProblem }
	| { state: 'retryable'; problem: DeliveryProblem };

export type DeliveryRecord =
	| { readonly state: 'delivered' }
	| { readonly state: 'pending'; readonly problem: DeliveryProblem }
	| { readonly state: 'failed'; readonly problem: DeliveryProblem };

export type DeliveryDecision =
	| { readonly kind: 'retry'; readonly record: DeliveryRecord; readonly delaySeconds: number }
	| { readonly kind: 'settle'; readonly record: DeliveryRecord };

export function deliveryDecision(outcome: DeliveryOutcome, attempts: number): DeliveryDecision {
	if (outcome.state !== 'retryable') return { kind: 'settle', record: outcome };
	if (attempts <= notificationQueueMaxRetries) {
		return {
			kind: 'retry',
			record: { state: 'pending', problem: outcome.problem },
			delaySeconds: notificationRetryDelaySeconds(attempts),
		};
	}
	return { kind: 'settle', record: { state: 'failed', problem: outcome.problem } };
}

export interface NotificationDeliveryMessage {
	deliveryId: string;
}
export const notificationDeliveryMessage: Schema.Codec<NotificationDeliveryMessage, unknown> = mutableStruct({
	deliveryId: Schema.String.check(Schema.isMinLength(1)),
});

export interface NotificationDestination {
	id: string;
	name: string;
	kind: NotificationKind;
	credential: string;
	subscribeNew: boolean;
	enabled: boolean;
	createdAt: number;
}
export type RevisedDestination = NotificationDestination & { revision: number };
export type DestinationSettings = Pick<NotificationDestination, 'kind' | 'credential' | 'enabled'>;
export function changesDeliveryTarget(previous: DestinationSettings, next: DestinationSettings): boolean {
	return previous.kind !== next.kind || previous.credential !== next.credential || previous.enabled !== next.enabled;
}
export interface NotificationSubscription extends WatchedPackageReference {
	destinationId: string;
}
export interface VersionChangedPayload {
	id: string;
	type: typeof packageVersionChangedEvent;
	package: WatchedPackageReference;
	version: { previous: string | null; current: string };
	url: string;
}
export interface DeliveryFields {
	id: string;
	eventId: string;
	destinationId: string;
	payload: VersionChangedPayload | null;
	payloadError?: string;
	attempts: number;
	updatedAt: number;
}

export type NotificationDelivery =
	& DeliveryFields
	& (
		| { state: 'pending'; problem?: DeliveryProblem }
		| { state: 'delivered'; problem?: never }
		| { state: 'failed'; problem: DeliveryProblem }
	);

export const versionChangedPayload: Schema.Codec<VersionChangedPayload, unknown> = mutableStruct({
	id: Schema.String,
	type: Schema.Literal(packageVersionChangedEvent),
	package: mutableStruct({ registry: Schema.Literals(watchedRegistries), name: Schema.String }),
	version: mutableStruct({ previous: Schema.NullOr(Schema.String), current: Schema.String }),
	url: Schema.String,
});

export function versionChanged(
	id: string,
	reference: WatchedPackageReference,
	previous: string | null,
	current: string,
): VersionChangedPayload {
	return {
		id,
		type: packageVersionChangedEvent,
		package: { registry: reference.registry, name: reference.name },
		version: { previous, current },
		url: packagePageHref(reference.registry, reference.name),
	};
}
