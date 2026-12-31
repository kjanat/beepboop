import { Effect } from 'effect';
import { runJobs } from '@/automation/run-jobs.ts';
import { gateState, resolvable, workflowJobs } from '@/discovery/domain/workflow-analysis/job-gate.ts';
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

/** The dependencies whose jobs, as far as an execution needs them, have passed. */
export const dependenciesWithPassedJobs = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	execution: Execution,
	all: readonly Execution[],
	token: string,
) {
	const needsJobs = execution.workflow?.needsJobs ?? {};
	return yield* Effect.filter(execution.dependencies, id => {
		const needed = all.find(other => other.id === id);
		const required = needed && needsJobs[needed.operation];
		return needed && required ? jobsPassed(gateway, needed, required, token) : Effect.succeed(false);
	});
});
