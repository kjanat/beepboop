import { releaseOperation } from '@/domain/release-operation.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { neverDispatched } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

/**
 * The version that Beepboop releases from a commit. Undefined when it releases
 * nothing from it, or several versions at once, as a stream with a version per
 * package can.
 */
export function versionBeingReleased(
	executions: readonly Execution[],
	repositoryId: number,
	stream: StreamName,
	commit: string,
): string | undefined {
	const versions = new Set(
		executions.flatMap(run =>
			run.repositoryId === repositoryId && run.stream === stream && run.sourceSha === commit
				&& run.operation === releaseOperation && run.version !== undefined && !run.releaseCancelledBy
				&& run.state !== 'cancelled' && (run.state === 'succeeded' || !neverDispatched(run))
				? [run.version]
				: []
		),
	);
	const [version] = versions;
	return versions.size === 1 ? version : undefined;
}
