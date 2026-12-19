import { Effect } from 'effect';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { slackMessage } from '@/notifications/adapters/http/slack-message.ts';
import type { NotificationPoster, PostResult } from '@/notifications/send.ts';

export const notificationUserAgent = 'beepboop notifications';
const notificationTimeout = 10_000;
const maxPostRedirects = 20;

export function fetchNotificationPoster(request: Fetcher): NotificationPoster {
	async function requestHeaders(target: URL, init: RequestInit) {
		const { status, headers, body } = await request(target, init);
		void body?.cancel().catch(() => undefined);
		return { status, headers };
	}

	return {
		post: (kind, url, payload, remainingLease = notificationTimeout) =>
			fromPromise<PostResult>(async interrupted => {
				const signal = AbortSignal.any([
					interrupted,
					AbortSignal.timeout(Math.min(notificationTimeout, remainingLease)),
				]);
				const event: RequestInit = {
					method: 'POST',
					redirect: 'manual',
					signal,
					headers: {
						'Content-Type': 'application/json',
						'Idempotency-Key': payload.id,
						'User-Agent': notificationUserAgent,
					},
					body: JSON.stringify(kind === 'slack' ? slackMessage(payload) : payload),
				};
				let target = url;
				for (let redirects = 0; redirects <= maxPostRedirects; redirects++) {
					signal.throwIfAborted();
					const { status, headers } = await requestHeaders(target, event);
					const location = headers.get('Location');
					const next = location === null ? null : URL.parse(location, target);
					if (next && (status === 307 || status === 308)) {
						target = next;
						continue;
					}
					// Only the POST can confirm delivery. A failed receipt GET must never retry the event.
					if (next && (status === 301 || status === 302 || status === 303) && !signal.aborted) {
						await requestHeaders(next, {
							method: 'GET',
							signal,
							headers: { 'User-Agent': notificationUserAgent },
						}).catch(() => undefined);
					}
					return { kind: 'responded', status };
				}
				return { kind: 'unreachable' };
			}).pipe(Effect.orElseSucceed((): PostResult => ({ kind: 'unreachable' }))),
	};
}
