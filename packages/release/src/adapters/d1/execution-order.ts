import { unfinishedStates } from '@/domain/execution-state-groups.ts';

export function validJson(path: string): string {
	return `CASE WHEN json_valid(document) THEN json_extract(document,'${path}') END`;
}

export const unfinishedExecutionSql = `state IN (${unfinishedStates.map(state => `'${state}'`).join(',')})`;
export const executionOrderSql = `${unfinishedExecutionSql} DESC, ${validJson('$.createdAt')} DESC, id`;
