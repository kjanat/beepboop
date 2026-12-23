import { Effect } from 'effect';
import { isLockfile } from '@/domain/catalog.ts';
import { compactEdit, digestText } from '@/domain/compact-edit.ts';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import type { Edit } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { startsFrom } from '@/domain/release-start.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { workflowDirectory, workflowRef } from '@/domain/workflow-path.ts';
import type { Stream } from '@/release/domain/execution/types.ts';

export interface ReleaseStartingWorkflowRun {
	readonly event: string;
	readonly ref: string;
	readonly repository: string;
	readonly workflowRef: string;
}

export function startingWorkflowFile(run: ReleaseStartingWorkflowRun, defaultBranch: string): string | undefined {
	const directory = `${run.repository}/${workflowDirectory}`;
	return run.workflowRef.startsWith(directory)
		? run.workflowRef.slice(directory.length, -`@refs/heads/${defaultBranch}`.length)
		: undefined;
}

export function workflowRunReleaseStartRefusal(
	run: ReleaseStartingWorkflowRun,
	defaultBranch: string,
	streamName: StreamName,
	stream: Stream | undefined,
): string | undefined {
	if (run.event !== 'workflow_dispatch') return 'A release starts only from a workflow_dispatch run';
	const branch = `refs/heads/${defaultBranch}`;
	if (run.ref !== branch) return `Start the release from ${defaultBranch}`;
	const file = startingWorkflowFile(run, defaultBranch);
	const start = startsFrom(stream?.startFrom, 'action');
	const permitted = start?.via === 'action' && start.workflow === file
		&& run.workflowRef === workflowRef(run.repository, start.workflow, branch);
	return permitted ? undefined : `${file ?? run.workflowRef} cannot start releases of ${streamName}`;
}

export interface PreparedFile {
	path: string;
	after: string;
}

type LockReplacement = { path: string; splice: NonNullable<Edit['splice']> } | { path: string; artifact: ArtifactRef };

// Release start verifies all submitted outputs. Only changes belong in Git.
export function isSubmissionEdit(edit: Edit): boolean {
	return !isLockfile(edit.path)
		|| (edit.splice ? edit.splice.beforeOid !== edit.splice.afterOid : edit.before !== edit.after);
}

export function preparedFilesMatchingPlan(
	plan: { readonly edits: readonly Edit[]; readonly lockfiles?: readonly string[] },
	proposed: readonly (PreparedFile | LockReplacement | { path: string; oid: string })[],
	sourcePaths: readonly string[],
	legacySources?: ReadonlyMap<string, string | undefined>,
): Effect.Effect<(Edit | PreparedFile | LockReplacement)[], DomainError> {
	return Effect.gen(function*() {
		if (new Set(proposed.map(file => file.path)).size !== proposed.length) {
			return yield* precondition('Duplicate prepared path');
		}
		// Older plans either froze every lockfile or predate the field.
		const sourceLocks = new Set(sourcePaths.filter(isLockfile));
		const allowedLocks = new Set(plan.lockfiles ?? sourceLocks);
		if ([...allowedLocks].some(path => !sourceLocks.has(path))) {
			return yield* precondition('Planned lockfile is missing from the source revision');
		}
		if ([...allowedLocks].some(path => !proposed.some(file => file.path === path))) {
			return yield* precondition('Prepared release is missing a lockfile');
		}
		const reviewed = new Map(plan.edits.map(edit => [edit.path, edit]));
		const prepared: (Edit | PreparedFile | LockReplacement)[] = [];
		for (const file of proposed) {
			const planned = reviewed.get(file.path);
			if (!planned) {
				if (!allowedLocks.has(file.path)) return yield* precondition('Prepared file is outside the release plan');
				if ('oid' in file) return yield* precondition('Prepared lockfile requires content');
				prepared.push(file);
				continue;
			}
			// A runner that began before deployment can still submit the frozen inline bytes.
			const compact = compactEdit(planned);
			const matches = 'oid' in file
				? compact.splice && file.oid === compact.splice.afterOid
				: !planned.splice && 'after' in file && file.after === planned.after;
			if (!matches) return yield* precondition('Prepared manifest differs from the reviewed plan');
			// A legacy plan could lose a BOM while decoding the source. Restore
			// only the proven input bytes, keeping the reviewed output intact.
			if (legacySources && !planned.splice) {
				const before = `\uFEFF${planned.before}`;
				if (digestText(before) === legacySources.get(planned.path)) {
					prepared.push(compactEdit({ ...planned, before }));
					continue;
				}
			}
			prepared.push(compact);
		}
		if (plan.edits.some(edit => !proposed.some(file => file.path === edit.path))) {
			return yield* precondition('Prepared release is missing a planned edit');
		}
		return prepared;
	});
}
