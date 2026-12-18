import { Result } from 'effect';
import { object } from '@/discovery/domain/managers/manifest-editing.ts';
import type { DiscovererOf } from '@/discovery/domain/managers/registry.ts';
import { emptyInventory } from '@/discovery/domain/managers/registry.ts';
import {
	liveJobs,
	localAction,
	workflowEvents,
	workflowYamlFilePattern,
} from '@/discovery/domain/release-graph/calls.ts';
import { buildJob } from '@/discovery/domain/release-graph/workflows.ts';
import { evidenceOf } from '@/discovery/domain/workflow-analysis/workflow-evidence.ts';
import type { ManagerName } from '@/domain/catalog.ts';
import { githubActionsYaml } from '@/domain/parsing/yaml.ts';
import { fileProblem } from '@/domain/problems/diagnostics.ts';
import { taggedRecoveryInputs } from '@/domain/workflow-inputs.ts';
import { workflowDirectory } from '@/domain/workflow-path.ts';

export const workflowDiscoverer: DiscovererOf<'workflow'> = {
	name: 'workflow',
	discover(snapshot) {
		const inventory = emptyInventory();
		const detected = new Set<ManagerName>();
		for (const [path, source] of Object.entries(snapshot.files).sort(([a], [b]) => a.localeCompare(b))) {
			if (!workflowYamlFilePattern.test(path)) continue;
			const parsed = githubActionsYaml(source);
			if (Result.isFailure(parsed)) {
				inventory.diagnostics.push(fileProblem(path, 'invalid-manifest', parsed.failure.message));
				continue;
			}
			const workflow = parsed.success;
			const evidence = evidenceOf(path.slice(workflowDirectory.length), workflow);
			const trigger = workflow.on;
			const events = workflowEvents(workflow);
			const jobs = object(workflow.jobs);
			const inputs = object(object(object(trigger).workflow_dispatch).inputs);
			const push = object(object(trigger).push);
			const active = liveJobs(workflow);
			const modeled = active.map(([id, job]) => buildJob(snapshot, path, workflow, id, job));
			const effects = modeled.flatMap(job => job.effects);
			const createsRelease = effects.some(effect => effect.kind === 'release' && effect.action !== 'upload');
			const ledger = modeled.some(job => job.roles.includes('publish'));
			const localActions = active.flatMap(([, job]) => {
				const entries = Array.isArray(job.steps) ? job.steps : [job];
				return entries.flatMap(entry => {
					const { uses } = object(entry);
					const path = typeof uses === 'string' ? localAction(uses) : undefined;
					return path ? [`./${path}`] : [];
				});
			});
			inventory.workflows.push({
				...(Array.isArray(push.tags) ? { tagPatterns: push.tags.map(String) } : {}),
				...(Array.isArray(push.branches) ? { branchPatterns: push.branches.map(String) } : {}),
				...(createsRelease ? { createsRelease } : {}),
				...(ledger ? { ledger } : {}),
				file: path.slice(workflowDirectory.length),
				name: String(workflow.name ?? path),
				events,
				jobs: Object.keys(jobs),
				localActions,
				dispatchInputs: Object.keys(inputs),
				...(taggedRecoveryInputs(inputs) ? { taggedRecovery: true } : {}),
				publication: !evidence.prepares && (evidence.publishes || evidence.reports
					|| effects.some(effect => effect.kind === 'publish' || effect.kind === 'release' || effect.kind === 'alias')),
			});
			detected.add('workflow');
			if (events.includes('release') || effects.some(effect => effect.kind === 'release')) {
				detected.add('github-release');
			}
			if (effects.some(effect => effect.kind === 'publish' && effect.destination === 'oci')) detected.add('oci');
		}

		inventory.managers = [...detected];
		return inventory;
	},
};
