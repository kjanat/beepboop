import { Effect } from 'effect';
import type { CredentialReader } from '@/credentials/vault.ts';
import { formatActor } from '@/domain/audit.ts';
import type { VersionChangedPayload } from '@/domain/notification-delivery-payloads.ts';
import type { NotificationKind } from '@/domain/notification-kinds.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { DeliveryOutcome, NotificationDelivery, RevisedDestination } from '@/notifications/notification.ts';

export type PostResult = { readonly kind: 'responded'; readonly status: number } | { readonly kind: 'unreachable' };

export interface NotificationPoster {
	post(kind: NotificationKind, url: URL, payload: VersionChangedPayload): Effect.Effect<PostResult>;
}

export interface Sender {
	readonly credentials: CredentialReader['Service'];
	readonly poster: NotificationPoster;
	readonly current: (id: string) => Effect.Effect<RevisedDestination | undefined, DomainError>;
}

const slackWebhookHosts: ReadonlySet<string> = new Set(['hooks.slack.com', 'hooks.slack-gov.com']);

function target(kind: NotificationKind, value: string): URL | undefined {
	if (!URL.canParse(value.trim())) return undefined;
	const url = new URL(value.trim());
	if (url.protocol !== 'https:' || url.username || url.password) return undefined;
	if (kind === 'slack' && !slackWebhookHosts.has(url.hostname)) return undefined;
	return url;
}

function retryable(status: number): boolean {
	return status === 408 || status === 425 || status === 429 || status >= 500;
}

export const send = Effect.fnUntraced(function*(
	sender: Sender,
	delivery: NotificationDelivery,
	destination: RevisedDestination | undefined,
): Effect.fn.Return<DeliveryOutcome, DomainError> {
	const payload = delivery.payload;
	if (!payload) return { state: 'failed', problem: { kind: 'invalid-payload' } };
	if (!destination?.enabled) return { state: 'failed', problem: { kind: 'destination-unavailable' } };
	const credential = yield* sender.credentials.reveal(
		destination.credential,
		formatActor({ kind: 'notification', destination: destination.id }),
	).pipe(Effect.catch(() => Effect.undefined));
	if (credential === undefined) return { state: 'retryable', problem: { kind: 'credential-unavailable' } };
	const url = target(destination.kind, credential);
	if (!url) {
		return {
			state: 'failed',
			problem: { kind: destination.kind === 'slack' ? 'credential-not-slack-webhook' : 'credential-not-https-url' },
		};
	}
	const current = yield* sender.current(destination.id);
	if (!current?.enabled || current.revision !== destination.revision) {
		return { state: 'retryable', problem: { kind: 'destination-changed' } };
	}
	const result = yield* sender.poster.post(destination.kind, url, payload);
	if (result.kind === 'unreachable') return { state: 'retryable', problem: { kind: 'request-failed' } };
	if (result.status >= 200 && result.status < 300) return { state: 'delivered' };
	return {
		state: retryable(result.status) ? 'retryable' : 'failed',
		problem: { kind: 'http-status', status: result.status },
	};
});
