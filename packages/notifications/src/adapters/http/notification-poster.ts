import { Effect } from 'effect';
import { fromPromise } from '@/domain/problems/classify.ts';
import { scopedResponse } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { slackMessage } from '@/notifications/adapters/http/slack-message.ts';
import type { NotificationPoster, PostResult } from '@/notifications/send.ts';

export const notificationUserAgent = 'beepboop notifications';
const notificationTimeout = 10_000;

export function fetchNotificationPoster(request: Fetcher): NotificationPoster {
	return {
		post: (kind, url, payload, remainingLease = notificationTimeout) =>
			scopedResponse(fromPromise(signal =>
				request(url, {
					method: 'POST',
					headers: {
						'Content-Type': 'application/json',
						'Idempotency-Key': payload.id,
						'User-Agent': notificationUserAgent,
					},
					body: JSON.stringify(kind === 'slack' ? slackMessage(payload) : payload),
					signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(notificationTimeout, remainingLease))]),
				})
			)).pipe(
				Effect.map(({ status }): PostResult => ({ kind: 'responded', status })),
				Effect.orElseSucceed((): PostResult => ({ kind: 'unreachable' })),
				Effect.scoped,
			),
	};
}
