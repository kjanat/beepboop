import { Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { GitHubWorkflowRun } from '@/github/resources.ts';
import {
	dispatchSchema,
	repositorySchema,
	workflowJobsSchema,
	workflowRunSchema,
	workflowRunsSchema,
} from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';

export type WorkflowRunList = Decoded<typeof workflowRunsSchema>;
export type WorkflowRunJobPage = Decoded<typeof workflowJobsSchema>;
export type WorkflowDispatchReceipt = Decoded<typeof dispatchSchema>;

export interface WorkflowDispatchRequest {
	readonly ref: string | undefined;
	readonly inputs: Record<string, string>;
}

export function readWorkflowRunById(
	github: GitHubRequests,
	repository: string,
	runId: number,
	token: string,
): Effect.Effect<GitHubWorkflowRun, DomainError> {
	return readEndpoint(github, workflowRunSchema, token, 'GET /repos/{owner}/{repo}/actions/runs/{run_id}', {
		...restRepository(repository),
		run_id: runId,
	});
}

export function listWorkflowRunsForCommit(
	github: GitHubRequests,
	repository: string,
	headSha: string,
	token: string,
	page?: number,
): Effect.Effect<WorkflowRunList, DomainError> {
	return readEndpoint(github, workflowRunsSchema, token, 'GET /repos/{owner}/{repo}/actions/runs', {
		...restRepository(repository),
		head_sha: headSha,
		per_page: 100,
		page,
	});
}

export function listWorkflowDispatchRuns(
	github: GitHubRequests,
	repository: string,
	workflowFile: string,
	token: string,
): Effect.Effect<WorkflowRunList, DomainError> {
	return readEndpoint(
		github,
		workflowRunsSchema,
		token,
		'GET /repos/{owner}/{repo}/actions/workflows/{workflow_id}/runs',
		{ ...restRepository(repository), workflow_id: workflowFile, event: 'workflow_dispatch', per_page: 100 },
	);
}

export function dispatchWorkflowRun(
	github: GitHubRequests,
	repository: string,
	workflowFile: string,
	token: string,
	request: WorkflowDispatchRequest,
): Effect.Effect<WorkflowDispatchReceipt, DomainError> {
	return Effect.gen(function*() {
		const repo = restRepository(repository);
		const ref = request.ref
			?? (yield* readEndpoint(github, repositorySchema, token, 'GET /repos/{owner}/{repo}', repo)).default_branch;
		return yield* readEndpoint(
			github,
			dispatchSchema,
			token,
			'POST /repos/{owner}/{repo}/actions/workflows/{workflow_id}/dispatches',
			{
				...repo,
				workflow_id: workflowFile,
				inputs: request.inputs,
				ref,
			},
		);
	});
}

export function cancelWorkflowRun(
	github: GitHubRequests,
	repository: string,
	runId: number,
	token: string,
): Effect.Effect<unknown, DomainError> {
	return github.endpoint(token, 'POST /repos/{owner}/{repo}/actions/runs/{run_id}/cancel', {
		...restRepository(repository),
		run_id: runId,
	});
}

export function rerunFailedWorkflowRunJobs(
	github: GitHubRequests,
	repository: string,
	runId: number,
	token: string,
): Effect.Effect<unknown, DomainError> {
	return github.endpoint(token, 'POST /repos/{owner}/{repo}/actions/runs/{run_id}/rerun-failed-jobs', {
		...restRepository(repository),
		run_id: runId,
	});
}

export function listWorkflowRunAttemptJobs(
	github: GitHubRequests,
	repository: string,
	run: { readonly id: number; readonly run_attempt: number },
	page: number,
	token: string,
): Effect.Effect<WorkflowRunJobPage, DomainError> {
	return readEndpoint(
		github,
		workflowJobsSchema,
		token,
		'GET /repos/{owner}/{repo}/actions/runs/{run_id}/attempts/{attempt_number}/jobs',
		{ ...restRepository(repository), run_id: run.id, attempt_number: run.run_attempt, per_page: 100, page },
	);
}
