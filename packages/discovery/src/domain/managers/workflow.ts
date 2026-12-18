import { Result } from 'effect';
import { object } from '@/discovery/domain/managers/manifest-editing.ts';
import type { DiscovererOf } from '@/discovery/domain/managers/registry.ts';
import { emptyInventory } from '@/discovery/domain/managers/registry.ts';
import { workflowEvents } from '@/discovery/domain/release-graph/calls.ts';
import { executed, lines } from '@/discovery/domain/release-graph/shell.ts';
import { actionRole } from '@/discovery/domain/workflow-analysis/beepboop-action.ts';
import { workflowEvidence } from '@/discovery/domain/workflow-analysis/workflow-evidence.ts';
import type { ManagerName } from '@/domain/catalog.ts';
import { githubActionsYaml } from '@/domain/parsing/yaml.ts';
import { fileProblem } from '@/domain/problems/diagnostics.ts';
import { taggedRecoveryInputs } from '@/domain/workflow-inputs.ts';
import { workflowDirectory } from '@/domain/workflow-path.ts';
import { re2 } from '@/kernel/text/re2.ts';
export const workflowDiscoverer: DiscovererOf<'workflow'> = {
	name: 'workflow',
	discover(snapshot) {
		const inventory = emptyInventory();
		const detected = new Set<ManagerName>();
		for (const [path, source] of Object.entries(snapshot.files).sort(([a], [b]) => a.localeCompare(b))) {
			if (!re2(/^\.github\/workflows\/[^/]+\.ya?ml$/).test(path)) continue;
			const parsed = Result.all({
				evidence: workflowEvidence(path.slice(workflowDirectory.length), source),
				workflow: githubActionsYaml(source),
			});
			if (Result.isFailure(parsed)) {
				inventory.diagnostics.push(fileProblem(path, 'invalid-manifest', parsed.failure.message));
				continue;
			}
			const { evidence, workflow } = parsed.success;
			const trigger = workflow.on;
			const events = workflowEvents(workflow);
			const jobs = object(workflow.jobs);
			const inputs = object(object(object(trigger).workflow_dispatch).inputs);
			const push = object(object(trigger).push);
			const steps = Object.values(jobs).flatMap(job => {
				const record = object(job);
				return Array.isArray(record.steps) ? record.steps.map(object) : [record];
			});
			const actions = steps.flatMap(({ uses }) => typeof uses === 'string' ? [uses] : []);
			const scripts = steps.flatMap(({ run }) => typeof run === 'string' ? lines(run).flatMap(executed) : []);
			const createsRelease = actions.some(uses =>
				re2(
					/^(?:softprops\/action-gh-release|ncipollo\/release-action|kjanat\/beepboop\/actions\/publish-tagged-release)@/,
				).test(uses)
			) || scripts.some(run => re2(/\bgh release create\b/).test(run));
			const ledger = actions.some(uses => actionRole(uses) === 'publish');
			const localActions = actions.filter(uses => uses.startsWith('./') || uses.startsWith('$/'));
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
				publication: !evidence.prepares
					&& (evidence.publishes || evidence.reports || re2(/\b(?:publish|release|deploy|promotion|promote)\b/i).test(
						String(workflow.name ?? path),
					)),
			});
			detected.add('workflow');
			if (
				events.includes('release') || createsRelease || actions.some(uses => uses.includes('release-action'))
				|| scripts.some(run => re2(/gh release|releases\//).test(run))
			) {
				detected.add('github-release');
			}
			if (
				actions.some(uses => re2(/^docker\/(?:build-push|metadata)-action@/).test(uses))
				|| scripts.some(run => run.includes('skopeo copy'))
			) detected.add('oci');
		}

		inventory.managers = [...detected];
		return inventory;
	},
};
