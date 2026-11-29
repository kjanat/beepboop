import type { AutomationService } from '@/automation/service.ts';
import { routes } from '@/contract/routes.ts';
import {
	listNotifications,
	removeDestination,
	saveDestination,
	setSubscription,
} from '@/notifications/http/notifications.ts';
import type { WatchEndpoints } from '@/notifications/http/packages.ts';
import { clearManualPackageWatch, watchPackage } from '@/notifications/http/packages.ts';
import { AuditStore } from '@/persistence/d1/audit.ts';
import { admin } from '@/server/handlers/kit.ts';

function watchEndpoints(service: AutomationService): WatchEndpoints {
	return {
		watches: service.watchedPackages(),
		audit: new AuditStore(service.store.db),
		notifications: service.notifications(),
	};
}

export const notificationEndpoints = {
	notificationsList: admin(routes.notificationsList, (_, { service }) => listNotifications(service.notifications())),
	notificationsSave: admin(
		routes.notificationsSave,
		(input, { service, actor }) => saveDestination(service.notifications(), input.destination, actor),
	),
	notificationsRemove: admin(
		routes.notificationsRemove,
		(input, { service, actor }) => removeDestination(service.notifications(), input.id, actor),
	),
	watchAdd: admin(
		routes.watchAdd,
		(input, { service, actor }) => watchPackage(watchEndpoints(service), input, actor),
	),
	watchRemove: admin(
		routes.watchRemove,
		(input, { service, actor }) => clearManualPackageWatch(watchEndpoints(service), input, actor),
	),
	notificationSubscription: admin(
		routes.notificationSubscription,
		(input, { service, actor }) => setSubscription(service.notifications(), input, actor),
	),
} as const;
