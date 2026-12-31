import { Effect, Schema } from 'effect';
import type { ResolvedConfiguration } from '@/domain/configuration/presets.ts';
import { resolveConfiguration } from '@/domain/configuration/presets.ts';
import type { PresetRevisions } from '@/domain/preset-revision.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';

export function repositoryConfiguration(
	gateway: RepositoryGateway,
	raw: unknown,
	revisions?: PresetRevisions,
): Effect.Effect<ResolvedConfiguration, DomainError> {
	return resolveConfiguration(raw, file => gateway.publicJsonFile(file), revisions).pipe(
		Effect.mapError(error => error instanceof Schema.SchemaError ? toDomainError(error) : error),
	);
}
