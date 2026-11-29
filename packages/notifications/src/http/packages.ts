import { Effect } from 'effect';
import type { WatchedPackageStore } from '@/notifications/adapters/d1/watched-packages.ts';
import type { WatchedPackageReference } from '@/notifications/domain/watched-registries.ts';
import { formatWatchedPackage } from '@/notifications/domain/watched-registries.ts';
import type { NotificationAudit, Notifications } from '@/notifications/notifications.ts';
import { addWatch, clearManualWatch } from '@/notifications/package-watch.ts';

export interface WatchEndpoints {
	readonly watches: WatchedPackageStore;
	readonly audit: NotificationAudit;
	readonly notifications: Pick<Notifications, 'subscribeNew'>;
}

export const watchPackage = Effect.fnUntraced(function*(
	endpoints: WatchEndpoints,
	reference: WatchedPackageReference,
	actor: string,
) {
	yield* addWatch(endpoints.watches, endpoints.notifications, reference, true);
	yield* endpoints.audit.record(actor, 'package.watch', formatWatchedPackage(reference));
	return { ok: true };
});

export const clearManualPackageWatch = Effect.fnUntraced(function*(
	endpoints: WatchEndpoints,
	reference: WatchedPackageReference,
	actor: string,
) {
	yield* clearManualWatch(endpoints.watches, reference);
	yield* endpoints.audit.record(actor, 'package.unwatch', formatWatchedPackage(reference));
	return { ok: true };
});
