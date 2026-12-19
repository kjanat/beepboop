import { unfinishedStates } from '@/domain/execution-state-groups.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

export interface Listed {
	unfinished: boolean;
	createdAt: number;
	id: string;
}

export function listed(execution: Execution): Listed {
	return { unfinished: unfinishedStates.includes(execution.state), createdAt: execution.createdAt, id: execution.id };
}

export function listOrder(a: Listed, b: Listed): number {
	return Number(b.unfinished) - Number(a.unfinished) || b.createdAt - a.createdAt
		|| (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function newestActiveFirst(a: Execution, b: Execution): number {
	return listOrder(listed(a), listed(b));
}

const observedId = (run: Execution) => run.trigger.kind === 'observed' ? run.trigger.runId : 0;

/** Use GitHub chronology for observations, local creation for managed attempts. */
export function orderAttempts(runs: Execution[]) {
	if (runs.length < 2) return;
	const starts = new Map<Execution, number>();
	// A legacy observation has no GitHub timestamp. It started no later than
	// its own delivery or the start of the next GitHub run by ID.
	let next = Infinity;
	for (const run of runs.filter(observedId).sort((a, b) => observedId(b) - observedId(a))) {
		next = run.runCreatedAt ?? Math.min(next, run.createdAt);
		starts.set(run, next);
	}
	const started = (run: Execution) => starts.get(run) ?? run.createdAt;
	runs.sort((a, b) =>
		started(a) - started(b) || observedId(a) - observedId(b) || a.createdAt - b.createdAt
		|| (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	);
}
