import { Effect } from 'effect';
import type { ExecutionId } from '@/domain/execution-id.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { dependencyReady } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { sameRelease } from '@/release/domain/identity-keys.ts';

export function completedDependency(execution: Execution, dependency: Execution): boolean {
	return dependencyReady(execution, dependency) && dependency.stream === execution.stream
		&& dependency.version === execution.version
		&& sameRelease(execution, dependency);
}

/** The release that an execution follows, directly or after other workflows. */
export const completedReleaseOf = Effect.fnUntraced(function*(
	execution: Execution,
	read: (id: ExecutionId) => Effect.Effect<Execution | undefined, DomainError>,
) {
	if (execution.operation === releaseOperation) return execution;
	const visited = new Set<string>();
	const pending = execution.dependencies.map(id => ({ dependent: execution, id }));
	while (pending.length) {
		const edge = pending.pop();
		if (!edge || visited.has(edge.id)) continue;
		const dependency = yield* read(edge.id);
		if (!dependency || !completedDependency(edge.dependent, dependency)) continue;
		visited.add(edge.id);
		if (dependency.operation === releaseOperation) {
			if (dependency.state === 'succeeded') return dependency;
			continue;
		}
		for (const id of dependency.dependencies) pending.push({ dependent: dependency, id });
	}
});
