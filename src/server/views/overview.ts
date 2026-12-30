import { activeStates } from '@/domain/execution-state-groups.ts';
import { readiness } from '@/domain/repository.ts';
import { isBranchRun } from '@/release/domain/execution/execution.ts';
import { newestActiveFirst } from '@/release/domain/execution/order.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { isReleaseExecution, publishesAutomatically } from '@/release/domain/summaries.ts';
import type { ViewOf } from '@/server/loaders.ts';
import { dashboard } from '@/server/views/executions.ts';

/** Branch and CI runs come after the releases, so that they cannot push a release down the list. */
function releasesFirst(a: Execution, b: Execution) {
	const routine = (run: Execution) => Number(isBranchRun(run) || !isReleaseExecution(run));
	return routine(a) - routine(b) || newestActiveFirst(a, b);
}

export function overview(data: ViewOf<'overview'>, now = Date.now()) {
	const { readable: runs, unreadable: errors } = data.executions;
	const { readable: repos, unreadable: invalid } = data.repositories;
	const weekAgo = now - 7 * 86_400_000;
	const { releases, waiting } = dashboard(runs, repos, data.completed, {
		failureCutoff: weekAgo,
		now,
		replacements: data.executions.replacements,
	});
	const connected = repos.length + invalid.length;
	const ready = repos.filter(repo => readiness(repo).kind === 'ready').length;
	return {
		unconnected: connected === 0,
		setup: connected - ready,
		active: runs.filter(run => activeStates.includes(run.state) && !waiting.some(({ id }) => id === run.id)).length
			+ releases.flatMap(release => [
				...release.executions.filter(run => publishesAutomatically(run) && !release.needing.includes(run.id)),
				...(release.attention ? [] : release.awaited.filter(publisher => publisher.onGitHub)),
			]).length,
		unreadable: errors.length,
		attention: errors.length + waiting.length,
		waiting: waiting.sort(releasesFirst),
		releases: releases.filter(item => item.executions.some(isReleaseExecution)).slice(0, 10),
	};
}
