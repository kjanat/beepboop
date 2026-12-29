import { activeStates } from '@/domain/execution-state-groups.ts';
import { readiness } from '@/domain/repository.ts';
import { newestActiveFirst } from '@/release/domain/execution/order.ts';
import { isReleaseExecution } from '@/release/domain/summaries.ts';
import type { ViewOf } from '@/server/loaders.ts';
import { dashboard } from '@/server/views/executions.ts';

export function overview(data: ViewOf<'overview'>, now = Date.now()) {
	const { readable: runs, unreadable: errors } = data.executions;
	const { readable: repos, unreadable: invalid } = data.repositories;
	const weekAgo = now - 7 * 86_400_000;
	const { releases, waiting } = dashboard(runs, repos, data.completed, {
		failureCutoff: weekAgo,
		replacements: data.executions.replacements,
	});
	const connected = repos.length + invalid.length;
	const ready = repos.filter(repo => readiness(repo).kind === 'ready').length;
	return {
		unconnected: connected === 0,
		setup: connected - ready,
		active: runs.filter(run => activeStates.includes(run.state)).length
			+ releases.flatMap(release => release.awaited.filter(publisher => publisher.onGitHub)).length,
		unreadable: errors.length,
		attention: errors.length + waiting.length,
		waiting: waiting.sort(newestActiveFirst),
		releases: releases.filter(item => item.executions.some(isReleaseExecution)).slice(0, 10),
	};
}
