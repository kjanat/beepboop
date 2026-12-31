import { Effect, Result } from 'effect';
import { object } from '@/discovery/domain/managers/manifest-editing.ts';
import { githubActionsYaml } from '@/domain/parsing/yaml.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { taggedRecoveryInputs } from '@/domain/workflow-inputs.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { compareCommits } from '@/github/commit-resources.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { tagOfRun } from '@/release/domain/release-ref.ts';

function dispatchInputs(source: string) {
	const parsed = githubActionsYaml(source);
	return Result.isSuccess(parsed)
		? object(object(object(parsed.success.on).workflow_dispatch).inputs)
		: {};
}

export function supportsTaggedRecovery(source: string): boolean {
	return taggedRecoveryInputs(dispatchInputs(source));
}

/** The default branch can run a workflow again for the tag of a release, when that tag still has its commit. */
export const taggedRecoveryTarget = Effect.fnUntraced(function*(
	gateway: RepositoryGateway,
	execution: Execution,
	branch: string,
) {
	const workflow = execution.workflow;
	const tag = tagOfRun(execution);
	if (!workflow?.file || !tag) return yield* precondition('This workflow does not run on a release tag');
	const token = yield* gateway.token(execution.repository, execution.repositoryId, { contents: 'read' });
	const tagRef = yield* readGitRef(gateway, execution.repository, 'tags', tag, token);
	const target = tagRef && (yield* gateway.peelTag(execution.repository, tagRef.object, token));
	if (target?.type !== 'commit' || target.sha !== (execution.runHeadSha ?? execution.sourceSha)) {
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
	const source = yield* gateway.file(execution.repository, workflowPath(workflow.file), ref.object.sha, token);
	if (source == null) return yield* precondition(`${workflow.file} is missing on ${branch}`);
	return { branch, tag, source };
});
