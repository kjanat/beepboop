import { Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { workflowRunSchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';

export function workflowRun(
	github: GitHubRequests,
	repository: { name: string; id: number },
	runId: number,
	token: string,
): Effect.Effect<{ title: string; path: string }, DomainError> {
	return Effect.gen(function*() {
		const run = yield* readEndpoint(
			github,
			workflowRunSchema,
			token,
			'GET /repos/{owner}/{repo}/actions/runs/{run_id}',
			{ ...restRepository(repository.name), run_id: runId },
		);
		if (run.repository.id !== repository.id) return yield* precondition('Run identity changed');
		return { title: run.display_title, path: run.path };
	});
}
