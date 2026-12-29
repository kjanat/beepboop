import { Schema } from 'effect';
import { managerNames } from '@/domain/catalog.ts';
import { continuedVersion } from '@/domain/continued-version.ts';
import { registryStateNames } from '@/domain/destinations.ts';
import type { RepositoryView } from '@/domain/repository-release-view.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { looseStruct, mutableArray, mutableStruct, safeDecode } from '@/kernel/schema/structs.ts';

export const shownVersion = {
	version: Schema.optional(Schema.String),
	published: Schema.optional(Schema.String),
	publicationStatus: Schema.optional(Schema.String),
	previousModule: Schema.optional(mutableStruct({ name: Schema.String, version: Schema.String })),
};
const versioned = looseStruct(shownVersion);
const shownPackage = looseStruct({
	name: Schema.String,
	manager: Schema.Literals(managerNames),
	manifest: Schema.String,
	...shownVersion,
	publicationStatus: Schema.optional(Schema.Literals(registryStateNames)),
});
export type ShownPackage = Decoded<typeof shownPackage>;
const packageInventory = looseStruct({ inventory: looseStruct({ packages: mutableArray(shownPackage) }) });

export function repositoryPackages(repository: RepositoryView): ShownPackage[] {
	const detail = safeDecode(packageInventory, repository);
	return detail.success ? detail.data.inventory.packages : [];
}

export function currentVersion(pkg: Decoded<typeof versioned>): string {
	return pkg.version ?? continuedVersion(pkg) ?? (pkg.publicationStatus === 'missing' ? 'none' : 'unknown');
}
