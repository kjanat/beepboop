import type { Workflow } from '@/discovery/domain/release-graph/workflows.ts';
import { workflowModels } from '@/discovery/domain/release-graph/workflows.ts';
import type { ActionRole } from '@/discovery/domain/workflow-analysis/beepboop-action.ts';
import type { ObservedJob } from '@/discovery/domain/workflow-analysis/job-gate.ts';
import { runJobsNamed, workflowJobs } from '@/discovery/domain/workflow-analysis/job-gate.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import { workflowPath } from '@/domain/workflow-path.ts';

const reportingRoles: readonly ActionRole[] = ['begin', 'publish', 'report'];

/**
 * Whether GitHub skipped every job that can publish for this operation. A green
 * run proves nothing: only skipped jobs do. A job named after another operation
 * of the stream publishes for that one. An unreadable workflow, a job with a
 * computed name or no recognized publisher is no proof.
 */
export function publishersSkipped(
	snapshot: Snapshot,
	{ file, operation, operations, githubRelease }: {
		file: string;
		operation: string;
		operations: readonly string[];
		githubRelease: boolean;
	},
	run: readonly ObservedJob[],
): boolean {
	const source = snapshot.files[workflowPath(file)];
	const names = source === undefined ? undefined : workflowJobs(source);
	const models = workflowModels(snapshot);
	const publishes = (workflow: Workflow | undefined, trail: readonly string[]): Workflow['jobs'] | undefined =>
		workflow && !trail.includes(workflow.file)
			? workflow.jobs.filter(job =>
				job.roles.some(role => reportingRoles.includes(role) || (githubRelease && role === 'release'))
				|| job.effects.some(effect => effect.kind === 'publish' || (githubRelease && effect.kind === 'release'))
				|| (job.calls !== undefined
					&& (publishes(models.find(model => model.file === job.calls), [...trail, workflow.file])?.length ?? 1) > 0)
			)
			: undefined;
	const publishing = publishes(models.find(model => model.file === file), [])?.filter(job =>
		job.id === operation || !operations.includes(job.id)
	);
	return !!names && !!publishing?.length && publishing.every(job => {
		const display = names.get(job.id)?.display;
		const jobs = display === undefined ? [] : runJobsNamed(run, display);
		return jobs.length > 0 && jobs.every(entry => entry.status === 'completed' && entry.conclusion === 'skipped');
	});
}
