import type { Effect } from 'effect';
import type { ManagerName } from '@/domain/catalog.ts';
import type { Configuration } from '@/domain/configuration/schema.ts';
import type {
	DownstreamManifest,
	DownstreamManifestOutcome,
	RegistryOutcome,
	RegistryState,
} from '@/domain/destinations.ts';
import type { spliceSchema } from '@/domain/edit-splice.ts';
import type { PackagePublication } from '@/domain/package-publication.ts';
import type { PresetRevisions } from '@/domain/preset-revision.ts';
import type { Diagnostic } from '@/domain/problems/diagnostics.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { PackageIdentity } from '@/domain/purl/index.ts';
import type { Access } from '@/domain/repository.ts';
import type { VersionSource } from '@/domain/version-tags.ts';

export interface HookReference {
	repository: string;
	path: string;
	ref: string;
}
/** A version-only path whose bytes can be verified without retaining the whole source. */
export interface VersionBlob {
	readonly oid: string;
	readonly size: number;
	scan(consume: (chunk: Uint8Array) => Effect.Effect<void, DomainError>): Effect.Effect<void, DomainError>;
	readonly read: Effect.Effect<string, DomainError>;
}
export interface Snapshot {
	versionBlobs?: ReadonlyMap<string, VersionBlob>;
	repository: { id: number; name: string; defaultBranch: string };
	sha: string;
	files: Record<string, string>;
	/** Marker paths are distinct from successfully read, empty lockfiles. */
	unreadLockfiles?: string[];
	/** Read only locks selected by planning within the remaining discovery budget. */
	readLockfiles?: (paths: readonly string[]) => Effect.Effect<Record<string, string>, DomainError>;
	/** Read the files at the accepted paths and return the ones whose text matches. */
	search?: (
		accepts: (path: string) => boolean,
		matches: (text: string) => boolean,
	) => Effect.Effect<Record<string, string>, DomainError>;
	goSources?: Record<string, string>;
	paths: string[];
	links?: string[];
	tags?: string[];
}
export interface Package {
	/** Absent only on legacy records; normalized at discovery and persistence boundaries. */
	identity?: PackageIdentity;
	previousModule?: { name: string; version: string };
	publicationStatus?: RegistryState['state'];
	destinations?: RegistryOutcome[];
	downstreamManifests?: DownstreamManifest[];
	generated?: boolean;
	optional?: boolean;
	manager: ManagerName;
	name: string;
	version?: string;
	published?: string;
	manifest: string;
	versionSource: VersionSource;
	publication: PackagePublication;
	dependencies: string[];
}
export interface DiscoveredWorkflow {
	tagPatterns?: string[];
	branchPatterns?: string[];
	createsRelease?: boolean;
	ledger?: boolean;
	file: string;
	name: string;
	events: string[];
	jobs: string[];
	localActions: string[];
	dispatchInputs: string[];
	taggedRecovery?: boolean;
	publication: boolean;
}
export interface Inventory {
	references?: HookReference[];
	downstreamManifests?: DownstreamManifest[];
	destinations?: DownstreamManifestOutcome[];
	packages: Package[];
	workflows: DiscoveredWorkflow[];
	managers: ManagerName[];
	diagnostics: Diagnostic[];
	publicationOrder: string[];
}
export interface Edit {
	splice?: typeof spliceSchema.Type;
	path: string;
	before: string;
	after: string;
}
export interface RepositoryRecord {
	access: Access;
	id: number;
	name: string;
	defaultBranch: string;
	sha: string;
	configuration?: Configuration;
	presetShas: PresetRevisions;
	inventory: Inventory;
	diagnostics: Diagnostic[];
	updatedAt: number;
}
