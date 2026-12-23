import { Effect } from 'effect';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { VersionFile } from '@/domain/version-files.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';

export function repositorySnapshot(
	gateway: RepositoryGateway,
	name: string,
	id: number,
	revision?: string,
	extraPaths: readonly string[] | readonly VersionFile[] = [],
	readLocks = false,
): Effect.Effect<Snapshot, DomainError> {
	return gateway.snapshotSource(name, id, revision).pipe(
		Effect.flatMap(source => buildSnapshot(source, extraPaths, readLocks)),
	);
}
