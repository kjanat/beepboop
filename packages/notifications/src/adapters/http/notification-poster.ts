import { Effect } from 'effect';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { slackMessage } from '@/notifications/adapters/http/slack-message.ts';
import type { NotificationPoster, PostResult } from '@/notifications/send.ts';

export const notificationUserAgent = 'beepboop notifications';
const notificationTimeout = 10_000;
const redirectStatuses = new Set([301, 302, 303, 307, 308]);
const maxRedirects = 20;

export function fetchNotificationPoster(request: Fetcher): NotificationPoster {
	return {
		post: (kind, url, payload, remainingLease = notificationTimeout) =>
			fromPromise<PostResult>(async signal => {
				// Fetch changes POST to GET on 301, 302 and 303. Each destination needs the event.
				const init = {
					method: 'POST',
					redirect: 'manual',
					signal: AbortSignal.any([signal, AbortSignal.timeout(Math.min(notificationTimeout, remainingLease))]),
					headers: {
						'Content-Type': 'application/json',
						'Idempotency-Key': payload.id,
						'User-Agent': notificationUserAgent,
					},
					body: JSON.stringify(kind === 'slack' ? slackMessage(payload) : payload),
				} satisfies RequestInit;
				let target = url;
				for (let redirects = 0;; redirects++) {
					init.signal.throwIfAborted();
					const response = await request(target, init);
					void response.body?.cancel().catch(() => undefined);
					const location = response.headers.get('Location');
					if (!redirectStatuses.has(response.status) || location === null) {
						return { kind: 'responded', status: response.status };
					}
					if (redirects === maxRedirects) return { kind: 'unreachable' };
					target = new URL(location, target);
				}
			}).pipe(Effect.orElseSucceed((): PostResult => ({ kind: 'unreachable' }))),
	};
}
