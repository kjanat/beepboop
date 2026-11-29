import { operations } from '@/domain/configuration/schema.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { readiness } from '@/domain/repository.ts';

export function workflowChoices(stored: RepositoryRecord) {
	const state = readiness(stored);
	if (state.kind !== 'ready') return [];
	const repository = state.repository;
	return Object.entries(repository.configuration.streams).flatMap(([stream, configuration]) => {
		return [...operations(configuration)].map(([operation, workflow]) => ({
			stream,
			operation,
			file: workflow.file,
			ref: workflow.ref ?? repository.defaultBranch,
			credentials: configuration.credentials,
			mode: workflow.mode ?? 'dispatch',
		}));
	});
}
