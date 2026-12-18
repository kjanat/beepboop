import { Effect, Result } from 'effect';
import { visit } from 'yaml';
import { object } from '@/discovery/domain/managers/manifest-editing.ts';
import { githubActionsYaml, githubActionsYamlDocument } from '@/domain/parsing/yaml.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { matchesRef } from '@/domain/ref-pattern.ts';
import { executionIdInput, releaseTagInput, taggedRecoveryInputs, titleInput } from '@/domain/workflow-inputs.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { compareCommits } from '@/github/commit-resources.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

function dispatchInputs(source: string) {
	const parsed = githubActionsYaml(source);
	return Result.isSuccess(parsed)
		? object(object(object(parsed.success.on).workflow_dispatch).inputs)
		: {};
}

export function supportsTaggedRecovery(source: string): boolean {
	return taggedRecoveryInputs(dispatchInputs(source));
}

export const observedRecoveryTarget = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	execution: Execution,
	branch: string,
) {
	const workflow = execution.workflow;
	if (!workflow || execution.trigger.kind !== 'observed') return yield* precondition('No observed workflow to recover');
	const token = yield* gateway.token(execution.repository, execution.repositoryId, {
		contents: 'read',
		actions: 'read',
	});
	const original = yield* readWorkflowRunById(gateway, execution.repository, execution.trigger.runId, token);
	const tag = original.head_branch;
	const originalRef = execution.configuration.streams[execution.stream]?.workflows[execution.operation]?.ref
		?? workflow.ref;
	const path = workflowPath(workflow.file);
	if (
		!tag || original.status !== 'completed' || original.path !== path
		|| original.repository.id !== execution.repositoryId || original.head_sha !== execution.sourceSha
		|| !matchesRef(originalRef, `refs/tags/${tag}`)
	) return yield* precondition('The original run does not match this release tag and commit');
	const tagRef = yield* readGitRef(gateway, execution.repository, 'tags', tag, token);
	const target = tagRef && (yield* gateway.peelTag(execution.repository, tagRef.object, token));
	if (target?.type !== 'commit' || target.sha !== execution.sourceSha) {
		return yield* precondition(`Tag ${tag} no longer points at the original commit`);
	}
	const ref = yield* readGitRef(gateway, execution.repository, 'heads', branch, token);
	if (!ref) return yield* precondition(`Branch ${branch} no longer exists`);
	if (
		ref.object.sha !== execution.sourceSha && (
			(yield* compareCommits(gateway, execution.repository, execution.sourceSha, ref.object.sha, token)).status
			!== 'ahead'
		)
	) return yield* precondition(`${branch} no longer contains the original release commit`);
	const source = yield* gateway.file(execution.repository, path, ref.object.sha, token);
	if (source === null) return yield* precondition(`${workflow.file} is missing on ${branch}`);
	return { branch, tag, path, source, head: ref.object.sha };
});

const expression = (value: string) => `\${{ ${value} }}`;
const originalTag = expression(`inputs.${releaseTagInput} || github.ref_name`);
const dispatchId = expression(`inputs.${executionIdInput}`);
const tagInputEnvironment = 'BEEPBOOP_RELEASE_TAG';
const originalShellTag = '$' + '{GITHUB_REF_NAME}';
const tagRefExpression = re2(/\$\{\{\s*github\.ref\s*\}\}/g);
const recoveredRef = expression(
	`inputs.${releaseTagInput} && format('refs/tags/{0}', inputs.${releaseTagInput}) || github.ref`,
);
const tagNameExpression = re2(/\$\{\{\s*github\.ref_name\s*\}\}/g);

/** Only adapt tag-push publishers whose Beepboop steps already pin the source checkout. */
export function addTaggedDispatch(source: string): string | undefined {
	const parsed = githubActionsYaml(source);
	if (Result.isFailure(parsed)) return undefined;
	const on = object(parsed.success.on);
	const push = object(on.push);
	if (
		Object.keys(on).some(event => event !== 'push') || !Array.isArray(push.tags) || !push.tags.length
		|| Object.hasOwn(push, 'branches') || Object.hasOwn(push, 'branches-ignore')
		|| Object.hasOwn(object(parsed.success.env), tagInputEnvironment)
	) return undefined;
	const document = githubActionsYamlDocument(source);
	const jobs = object(parsed.success.jobs);
	const registered = new Set<string>();
	for (const [jobId, rawJob] of Object.entries(jobs)) {
		const job = object(rawJob);
		const steps = job.steps;
		if (
			!Array.isArray(steps) || job.if !== undefined
			|| Object.hasOwn(object(job.env), tagInputEnvironment)
		) return undefined;
		for (const [index, stage] of steps.entries()) {
			const step = object(stage);
			if (step.if !== undefined || Object.hasOwn(object(step.env), tagInputEnvironment)) return undefined;
			if (
				typeof step.run === 'string' && (
					re2(/\$\{\{[^\n]*github\.(?:ref|event|sha)/).test(step.run)
					|| step.run.replaceAll(`"${originalShellTag}"`, '').includes('GITHUB_REF_NAME')
				)
			) return undefined;
			const uses = typeof step.uses === 'string' ? step.uses : '';
			if (
				re2(/^kjanat\/beepboop\/actions\/publish-tagged-release@/i).test(uses)
				|| (re2(/^kjanat\/beepboop\/actions\/token@/i).test(uses) && object(step.with).purpose !== undefined)
			) return undefined;
			const base = ['jobs', jobId, 'steps', index];
			if (re2(/^kjanat\/beepboop\/actions\/begin@/).test(uses)) {
				if (index !== 0 || Object.hasOwn(object(step.with), 'execution-id') || typeof step.id !== 'string') {
					return undefined;
				}
				const id = step.id;
				const checkouts = steps.slice(index + 1).map(object).filter(candidate =>
					typeof candidate.uses === 'string' && re2(/^actions\/checkout@/i).test(candidate.uses)
				);
				if (
					!checkouts.length || checkouts.some(checkout => {
						const withInputs = object(checkout.with);
						const sourceRef = typeof withInputs.ref === 'string'
							? withInputs.ref.replace(re2(/\s+/g), '').replace(re2(/^\$\{\{fromJSON\(/i), '${{fromJSON(')
							: '';
						return withInputs.repository !== undefined
							|| sourceRef !== expression(`fromJSON(steps.${id}.outputs.context).sourceSha`).replace(re2(/\s+/g), '');
					})
				) return undefined;
				document.setIn([...base, 'with', 'execution-id'], dispatchId);
				registered.add(jobId);
			}
		}
	}
	if (!registered.size) return undefined;
	for (const [id, job] of Object.entries(jobs)) {
		if (registered.has(id)) continue;
		const needs = object(job).needs;
		const upstream = Array.isArray(needs) ? needs : [needs];
		if (!upstream.some(parent => typeof parent === 'string' && registered.has(parent))) return undefined;
		if (
			(object(job).steps as unknown[]).some(step => String(object(step).uses ?? '').startsWith('actions/checkout@'))
		) return undefined;
	}
	document.setIn(['on', 'workflow_dispatch', 'inputs'], {
		[executionIdInput]: { description: 'Beepboop execution', required: true, type: 'string' },
		[releaseTagInput]: { description: 'Existing release tag', required: true, type: 'string' },
		[titleInput]: { description: 'Beepboop run title', type: 'string' },
	});
	const runName = parsed.success['run-name'];
	if (runName !== undefined) return undefined;
	document.setIn(['run-name'], expression(`inputs.${titleInput}`));
	const group = object(parsed.success.concurrency).group;
	if (typeof group === 'string') {
		document.setIn(['concurrency', 'group'], group.replace(tagRefExpression, recoveredRef));
	}
	let unsupported = false;
	visit(document, {
		Scalar(_, node) {
			if (typeof node.value !== 'string') return;
			const otherRefs = node.value.replace(tagNameExpression, '')
				.replaceAll(recoveredRef, '')
				.replaceAll(originalShellTag, '');
			if (re2(/\b(?:github\.(?:event|ref|sha)\w*|GITHUB_(?:EVENT|REF|SHA)\w*)\b/).test(otherRefs)) {
				unsupported = true;
				return visit.BREAK;
			}
			node.value = node.value.replace(tagNameExpression, originalTag)
				.replaceAll(originalShellTag, `\${${tagInputEnvironment}}`);
		},
	});
	if (unsupported) return undefined;
	document.setIn(['env', tagInputEnvironment], originalTag);
	const patched = document.toString({ lineWidth: 0 });
	return supportsTaggedRecovery(patched) ? patched : undefined;
}
