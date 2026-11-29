import { unfinishedStates } from '@/release/domain/execution/states.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

export interface Listed {
	unfinished: boolean;
	createdAt: number;
	id: string;
}

export function listed(run: Execution): Listed {
	return { unfinished: unfinishedStates.includes(run.state), createdAt: run.createdAt, id: run.id };
}

export function listOrder(a: Listed, b: Listed): number {
	return Number(b.unfinished) - Number(a.unfinished) || b.createdAt - a.createdAt
		|| (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
}

export function newestActiveFirst(a: Execution, b: Execution): number {
	return listOrder(listed(a), listed(b));
}
