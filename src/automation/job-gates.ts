import { Effect } from 'effect';
import { runJobs } from '@/automation/run-jobs.ts';
import { gateState, resolvable, workflowJobs } from '@/discovery/domain/workflow-analysis/job-gate.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

const jobsPassed = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	needed: Execution,
	required: readonly string[],
	token: string,
) {
	if (!['running', 'failed'].includes(needed.state) || needed.runId === undefined || needed.releaseCancelledBy) {
		return false;
	}
	const run = yield* readWorkflowRunById(gateway, needed.repository, needed.runId, token);
	if (run.repository.id !== needed.repositoryId || run.path !== workflowPath(needed.workflow?.file)) return false;
	const source = yield* gateway.file(needed.repository, run.path, run.head_sha, token);
	const jobs = source === null ? undefined : workflowJobs(source);
	if (!jobs || !resolvable(jobs, required)) return false;
	return gateState(jobs, required, yield* runJobs(gateway, needed.repository, run, token)) === 'ready';
});

/**
 * The dependencies that still count for an execution. When the jobs that it needs of another
 * workflow have succeeded, it depends on what that workflow depended on.
 */
export const dependenciesPastJobs = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	execution: Execution,
	all: readonly Execution[],
	token: string,
): Effect.fn.Return<Execution['dependencies'], DomainError> {
	const needsJobs = execution.workflow?.needsJobs ?? {};
	const dependencies = new Set<Execution['dependencies'][number]>();
	for (const id of execution.dependencies) {
		const needed = all.find(other => other.id === id);
		const required = needed && needsJobs[needed.operation];
		if (needed && required && (yield* jobsPassed(gateway, needed, required, token))) {
			for (const earlier of needed.dependencies) dependencies.add(earlier);
		} else dependencies.add(id);
	}
	return [...dependencies];
});
