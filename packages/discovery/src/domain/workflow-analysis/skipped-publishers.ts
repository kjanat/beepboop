import type { Workflow } from '@/discovery/domain/release-graph/workflows.ts';
import { workflowModels } from '@/discovery/domain/release-graph/workflows.ts';
import type { ActionRole } from '@/discovery/domain/workflow-analysis/beepboop-action.ts';
import type { ObservedJob } from '@/discovery/domain/workflow-analysis/job-gate.ts';
import { runJobsNamed, workflowJobs } from '@/discovery/domain/workflow-analysis/job-gate.ts';
import type { WorkflowBinding } from '@/domain/configuration/schema.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import { selectorKey } from '@/domain/package-identity.ts';
import { workflowPath } from '@/domain/workflow-path.ts';

const reportingRoles: readonly ActionRole[] = ['begin', 'publish', 'report'];

/**
 * Whether GitHub skipped every job that can publish for this operation. A green
 * run proves nothing: only skipped jobs do. False when a publishing job did run,
 * undefined when the jobs do not tell. A job that calls a workflow of another
 * repository or at another version may publish. A job named after another operation of the same
 * workflow publishes for that one. An unreadable workflow, a job with a
 * computed name or no recognized publisher is no proof.
 */
export function publishersSkipped(
	snapshot: Snapshot,
	{ operation, binding: { file, publications = [] }, workflows }: {
		operation: string;
		binding: Pick<WorkflowBinding, 'file' | 'publications'>;
		workflows: Readonly<Record<string, Pick<WorkflowBinding, 'file'>>>;
	},
	run: readonly ObservedJob[],
): boolean | undefined {
	const releaseId = selectorKey(`github-release:${snapshot.repository.name}`);
	const githubRelease = publications.some(id => selectorKey(id) === releaseId);
	const source = snapshot.files[workflowPath(file)];
	const names = source === undefined ? undefined : workflowJobs(source);
	const models = workflowModels(snapshot);
	const publishes = (workflow: Workflow | undefined, trail: readonly string[]): Workflow['jobs'] | undefined =>
		workflow && !trail.includes(workflow.file)
			? workflow.jobs.filter(job =>
				job.callsElsewhere || job.callRef !== undefined
				|| job.roles.some(role => reportingRoles.includes(role) || (githubRelease && role === 'release'))
				|| job.effects.some(effect => effect.kind === 'publish' || (githubRelease && effect.kind === 'release'))
				|| (job.calls !== undefined
					&& (publishes(models.find(model => model.file === job.calls), [...trail, workflow.file])?.length ?? 1) > 0)
			)
			: undefined;
	const publishing = publishes(models.find(model => model.file === file), [])?.filter(job =>
		job.id === operation || workflows[job.id]?.file !== file
	);
	if (!names || !publishing?.length) return undefined;
	const skipped = publishing.flatMap(job => {
		const display = names.get(job.id)?.display;
		const jobs = display === undefined ? [] : runJobsNamed(run, display);
		return jobs.length
			? jobs.map(entry => entry.status === 'completed' && entry.conclusion === 'skipped')
			: [undefined];
	});
	return skipped.includes(false) ? false : skipped.includes(undefined) ? undefined : true;
}
