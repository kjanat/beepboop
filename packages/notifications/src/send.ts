import { Effect } from 'effect';
import type { Vault } from '@/credentials/vault.ts';
import { formatActor } from '@/domain/audit.ts';
import type { NotificationKind } from '@/domain/catalog.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import type { NotificationDestinations, RevisedDestination } from '@/notifications/adapters/d1/destinations.ts';
import type { DeliveryOutcome, NotificationDelivery } from '@/notifications/notification.ts';
import { slackMessage } from '@/notifications/notification.ts';

export interface Sender {
	readonly vault: () => Pick<Vault, 'reveal'>;
	readonly request: Fetcher;
	readonly destinations: Pick<NotificationDestinations, 'current'>;
}

function target(kind: NotificationKind, value: string): URL | undefined {
	try {
		const url = new URL(value.trim());
		if (url.protocol !== 'https:' || url.username || url.password) return undefined;
		if (kind === 'slack' && !['hooks.slack.com', 'hooks.slack-gov.com'].includes(url.hostname)) return undefined;
		return url;
	} catch {
		return undefined;
	}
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
	const secret = yield* sender.vault().reveal(
		destination.credential,
		formatActor({ kind: 'notification', destination: destination.id }),
	).pipe(
		Effect.map(credential => credential.value),
		Effect.catch(() => Effect.undefined),
	);
	if (secret === undefined) return { state: 'retryable', problem: { kind: 'secret-unavailable' } };
	const url = target(destination.kind, secret);
	if (!url) {
		return {
			state: 'failed',
			problem: { kind: destination.kind === 'slack' ? 'secret-not-slack-webhook' : 'secret-not-https-url' },
		};
	}
	const current = yield* sender.destinations.current(destination.id);
	if (!current?.enabled || current.revision !== destination.revision) {
		return { state: 'retryable', problem: { kind: 'destination-changed' } };
	}
	const response = yield* fromPromise(signal =>
		sender.request(url, {
			method: 'POST',
			redirect: 'manual',
			signal: AbortSignal.any([signal, AbortSignal.timeout(10_000)]),
			headers: {
				'Content-Type': 'application/json',
				'Idempotency-Key': payload.id,
				'User-Agent': 'beepboop notifications',
			},
			body: JSON.stringify(destination.kind === 'slack' ? slackMessage(payload) : payload),
		})
	).pipe(Effect.catch(() => Effect.undefined));
	if (!response) return { state: 'retryable', problem: { kind: 'request-failed' } };
	yield* Effect.promise(() => response.body?.cancel().catch(() => undefined) ?? Promise.resolve());
	if (response.ok) return { state: 'delivered' };
	return {
		state: retryable(response.status) ? 'retryable' : 'failed',
		problem: { kind: 'http-status', status: response.status },
	};
});
