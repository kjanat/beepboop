import { Effect, Schema } from 'effect';
import type { ResolvedConfiguration } from '@/domain/configuration/presets.ts';
import { resolveConfiguration } from '@/domain/configuration/presets.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';

export function repositoryConfiguration(
	gateway: RepositoryGateway,
	raw: unknown,
): Effect.Effect<ResolvedConfiguration, DomainError> {
	return resolveConfiguration(raw, file => gateway.publicJsonFile(file)).pipe(
		Effect.mapError(error => error instanceof Schema.SchemaError ? toDomainError(error) : error),
	);
}
