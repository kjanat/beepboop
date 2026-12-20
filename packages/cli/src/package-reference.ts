import { Result } from 'effect';
import { identityPackageName, parseIdentity } from '@/domain/package-identity.ts';
import { parsePackageIdentity, purl } from '@/domain/purl/index.ts';
import type { WatchedPackageReference } from '@/domain/watched-registries.ts';
import { formatWatchedPackage, parseWatchedPackage, watchedRegistry } from '@/domain/watched-registries.ts';

export function notificationPackage(source: string): WatchedPackageReference | undefined {
	if (!source.startsWith('pkg:')) return parseWatchedPackage(source);
	const parsed = parsePackageIdentity(source);
	if (Result.isFailure(parsed)) return;
	const identity = parsed.success;
	const registry = watchedRegistry(identity.type);
	if (!registry || identity.version || identity.qualifiers || identity.subpath) return;
	return { registry, name: identityPackageName(identity) };
}

export function notificationPackageUrl(reference: WatchedPackageReference): string {
	const identity = parseIdentity({ manager: reference.registry, name: reference.name });
	return Result.isSuccess(identity) ? purl(identity.success) : formatWatchedPackage(reference);
}
