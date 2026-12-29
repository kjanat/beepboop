import type { Package } from '@/domain/inventory.ts';

type Release = Pick<Package, 'version' | 'published' | 'previousModule'> & { publicationStatus?: string | undefined };

export function releasedVersion(pkg: Release): string | undefined {
	if (pkg.publicationStatus === 'published') return pkg.published;
	if (pkg.publicationStatus === 'missing') return undefined;
	return pkg.version;
}

/** The Go module of the major version before, while the new path, such as `/v3`, has no release of its own. */
export function earlierModule(pkg: Release): Package['previousModule'] {
	return pkg.publicationStatus === 'missing' ? pkg.previousModule : undefined;
}

/** The version that the next release continues from. For Go, `/v3` continues from `/v2`. */
export function continuedVersion(pkg: Release): string | undefined {
	return releasedVersion(pkg) ?? earlierModule(pkg)?.version;
}
