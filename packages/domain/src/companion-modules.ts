import type { Package } from '@/domain/inventory.ts';
import { matchesPackage } from '@/domain/package-identity.ts';

interface TaggingStream {
	readonly packages?: readonly string[] | undefined;
	readonly companionModules?: readonly string[] | undefined;
	readonly release: {
		readonly workflow?: { readonly refs?: { readonly phase?: string | undefined } | undefined } | undefined;
	};
}

/** The Go modules outside the stream that its release tags on the same commit. */
export function taggedCompanions<P extends Pick<Package, 'manager' | 'name'>>(
	packages: readonly P[],
	stream: TaggingStream,
): P[] {
	if (stream.release.workflow?.refs?.phase !== 'version') return [];
	return packages.filter(pkg =>
		pkg.manager === 'go'
		&& stream.companionModules?.some(reference => matchesPackage(reference, pkg))
		&& !stream.packages?.some(reference => matchesPackage(reference, pkg))
	);
}
