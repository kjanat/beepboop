import { Effect, Schema } from 'effect';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import type { ExecutionState } from '@/domain/execution-states.ts';
import { executionStates } from '@/domain/execution-states.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { Readable } from '@/domain/problems/decoding.ts';
import { readableValues, readEach } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { Outcome } from '@/domain/publication-outcomes.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { decodeSync, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { Sql } from '@/persistence/d1/database.ts';
import { parse } from '@/persistence/d1/database.ts';
import { rowDocument } from '@/persistence/d1/document-row.ts';
import { jsonBatches } from '@/persistence/d1/json-batches.ts';
import { readyRead } from '@/persistence/d1/ready-read.ts';
import type { RebuildScope } from '@/persistence/d1/rebuild-projection.ts';
import { drainBackfill, rebuildProjection, unprojectedRows } from '@/persistence/d1/rebuild-projection.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { executionMetadata } from '@/release/adapters/d1/completions.ts';
import { executionOrderSql, unfinishedExecutionSql, validJson } from '@/release/adapters/d1/execution-order.ts';
import { newestActiveFirst } from '@/release/domain/execution/order.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

export interface UnreadableExecution {
	kind: 'unreadable';
	id: string;
	repositoryId: number;
	error: string;
}

export type ExecutionPage = (Readable<Execution> | UnreadableExecution)[];

export interface ExecutionQueryFilter {
	readonly publication?: {
		readonly runId?: number;
		readonly outcome: Outcome;
		readonly ref: string;
		readonly workflow: string;
		readonly manager: string;
		readonly name: string;
	};
	readonly repository?: string | undefined;
	readonly stream?: string | undefined;
	readonly operation?: string | undefined;
	readonly version?: string | undefined;
	readonly runId?: number | undefined;
	readonly states?: readonly ExecutionState[] | undefined;
	readonly limit?: number | undefined;
}

const executionRowFields = {
	id: Schema.String,
	repository_id: Schema.Finite,
	document: Schema.String,
	created: Schema.NullOr(Schema.Finite).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
};
const executionRow = mutableStruct({ ...executionRowFields, state: Schema.Literals(executionStates) });
const unnormalizedExecutionRow = mutableStruct({
	...executionRowFields,
	state: Schema.String,
	revision: Schema.NullOr(Schema.Finite),
});
function knownExecutionState(state: string): ExecutionState {
	return executionStates.find(known => known === state) ?? 'uncertain';
}
type ExecutionRow = Decoded<typeof executionRow>;
const executionColumns = `id, repository_id, state, document, ${validJson('$.createdAt')} AS created`;
const executionPage = 200;
const maintenancePending =
	'Execution history maintenance is pending; run the database migration command before retrying';

const storedDocument = Schema.fromJsonString(Schema.Unknown);
function storedExecution(document: string): Execution {
	return decodeExecutionV1(decodeSync(storedDocument, document));
}

function readableExecutions(rows: ExecutionRow[]) {
	return readableValues(readEach(rows, row => storedExecution(row.document), (): { kind: 'unreadable' } => ({
		kind: 'unreadable',
	})));
}

export class ExecutionStore {
	constructor(private readonly sql: Sql) {}

	execution(id: string): Effect.Effect<Execution | undefined, DomainError> {
		return this.sql.first('SELECT document FROM executions WHERE id=?', id).pipe(
			Effect.flatMap(row =>
				row
					? rowDocument(row).pipe(Effect.flatMap(document => fromSync(() => decodeExecutionV1(document))))
					: Effect.undefined
			),
		);
	}
	executionsStarting(prefix: string): Effect.Effect<{ id: ExecutionId; repositoryId: number }[], DomainError> {
		return this.sql.all(
			'SELECT id, repository_id FROM executions WHERE id>=?1 AND id<?2 ORDER BY id LIMIT 2',
			prefix,
			`${prefix}g`,
		).pipe(
			Effect.flatMap(rows =>
				parse(mutableArray(mutableStruct({ id: executionIdentifier, repository_id: Schema.Finite })), rows)
			),
			Effect.map(rows => rows.map(row => ({ id: row.id, repositoryId: row.repository_id }))),
		);
	}
	private normalizeExecutions(
		limit = 10,
		scope: RebuildScope = 'all',
		values: (string | number)[] = [],
		projection: 'executions' | 'attempts' = 'executions',
	) {
		return Effect.gen({ self: this }, function*() {
			const pending = unprojectedRows[projection];
			const rows = yield* this.sql.all(
				rebuildProjection(projection, `${executionColumns},revision`, scope),
				...values,
				limit,
			).pipe(
				Effect.flatMap(rows => parse(mutableArray(unnormalizedExecutionRow), rows)),
			);
			if (!rows.length) return { selected: 0, changed: 0 };
			let changed = 0;
			const normalized = rows.map(row => {
				const metadata = executionMetadata(row.document, row.revision);
				return {
					id: row.id,
					state: metadata?.state ?? knownExecutionState(row.state),
					attempt: metadata?.attempt ?? '{}',
					document: row.document,
					revision: row.revision,
				};
			});
			for (const batch of jsonBatches(normalized)) {
				if ('row' in batch) {
					const row = batch.row;
					changed += (yield* this.sql.all(
						`UPDATE executions SET state=?,attempt=?,state_version=1,state_revision=? WHERE id=? AND document=? AND revision IS ? AND ${pending} RETURNING id`,
						row.state,
						row.attempt,
						row.revision,
						row.id,
						row.document,
						row.revision,
					)).length;
				} else {
					changed += (yield* this.sql.all(
						`UPDATE executions SET state=normalized.state,attempt=normalized.metadata,state_version=1,state_revision=normalized.revision
        FROM (SELECT json_extract(value,'$.id') AS id,json_extract(value,'$.attempt') AS metadata,
         json_extract(value,'$.state') AS state,json_extract(value,'$.document') AS document,json_extract(value,'$.revision') AS revision FROM json_each(?)) AS normalized
        WHERE executions.id=normalized.id AND executions.document=normalized.document AND executions.revision IS normalized.revision AND ${pending} RETURNING id`,
						batch.json,
					)).length;
				}
			}
			return { selected: rows.length, changed };
		});
	}
	backfillExecutions(): Effect.Effect<number, DomainError> {
		return drainBackfill(() => this.normalizeExecutions(100, 'all', [], 'attempts'));
	}

	private executionRows(
		repositoryId?: number,
		projection: 'executions' | 'attempts' = 'executions',
	): Effect.Effect<ExecutionRow[], DomainError> {
		return Effect.gen({ self: this }, function*() {
			yield* this.normalizeExecutions(
				10,
				repositoryId === undefined ? 'all' : 'repository-id',
				repositoryId === undefined ? [] : [repositoryId],
				projection,
			);
			return yield* readyRead(
				this.sql,
				{
					query: `SELECT id FROM executions WHERE ${unprojectedRows[projection]} ${
						repositoryId === undefined ? '' : 'AND repository_id=?'
					} LIMIT 1`,
					values: repositoryId === undefined ? [] : [repositoryId],
				},
				{
					query: `SELECT ${executionColumns} FROM executions ${
						repositoryId === undefined ? '' : 'WHERE repository_id=?'
					} ORDER BY ${executionOrderSql} LIMIT ?`,
					values: [...(repositoryId === undefined ? [] : [repositoryId]), executionPage],
				},
				executionRow,
				maintenancePending,
			);
		});
	}
	executions(repositoryId?: number): Effect.Effect<Execution[], DomainError> {
		return this.executionRows(repositoryId).pipe(
			Effect.flatMap(rows => fromSync(() => rows.map(row => storedExecution(row.document)))),
			Effect.map(decoded => decoded.sort(newestActiveFirst)),
		);
	}
	filteredExecutions(filter: ExecutionQueryFilter): Effect.Effect<Execution[], DomainError> {
		const conditions: string[] = ['1=1'], values: (string | number)[] = [];
		if (filter.repository !== undefined) {
			conditions.push('repository_id IN (SELECT id FROM repositories WHERE LOWER(name)=LOWER(?))');
			values.push(filter.repository);
		}
		for (
			const [column, value] of [
				['stream', filter.stream],
				['operation', filter.operation],
				['version', filter.version],
				['runId', filter.runId],
			] as const
		) {
			if (value === undefined) continue;
			conditions.push(`${validJson(`$.${column}`)}=?`);
			values.push(value);
		}
		if (filter.publication) {
			const raw = validJson('$.workflow.ref');
			const ref = `(CASE WHEN ${raw} GLOB 'refs/*' THEN ${raw} ELSE 'refs/heads/' || ${raw} END)`;
			const pattern = filter.publication.ref;
			if (pattern.endsWith('*')) {
				conditions.push(`substr(${ref},1,length(?))=?`);
				values.push(pattern.slice(0, -1), pattern.slice(0, -1));
			} else {
				conditions.push(`${ref}=?`);
				values.push(pattern);
			}

			if (filter.publication.runId !== undefined) {
				conditions.push(`${validJson('$.runId')}=?`);
				values.push(filter.publication.runId);
			}
			conditions.push(`${validJson('$.workflow.file')}=? AND EXISTS (
				SELECT 1 FROM json_each(${validJson('$.publications')}) AS pub
				WHERE json_extract(pub.value,'$.manager')=? AND json_extract(pub.value,'$.name')=?
					AND json_extract(pub.value,'$.outcome')=?
			)`);
			const { workflow, manager, name, outcome } = filter.publication;
			values.push(workflow, manager, name, outcome);
		}
		if (filter.states !== undefined) {
			conditions.push(`state IN (${filter.states.map(() => '?').join(',')})`);
			values.push(...filter.states);
		}
		const limit = Math.min(filter.limit ?? 200, 200);
		return Effect.gen({ self: this }, function*() {
			yield* this.normalizeExecutions(
				10,
				filter.repository === undefined ? 'all' : 'repository-name',
				filter.repository === undefined ? [] : [filter.repository],
			);
			const selected = yield* readyRead(
				this.sql,
				{
					query: `SELECT id FROM executions WHERE state_version IS NULL ${
						filter.repository === undefined
							? ''
							: 'AND repository_id IN (SELECT id FROM repositories WHERE LOWER(name)=LOWER(?))'
					} LIMIT 1`,
					values: filter.repository === undefined ? [] : [filter.repository],
				},
				{
					query: `SELECT ${executionColumns} FROM executions WHERE ${
						conditions.join(' AND ')
					} ORDER BY ${executionOrderSql} LIMIT ?`,
					values: [...values, limit],
				},
				executionRow,
				maintenancePending,
			);
			const decoded = yield* fromSync(() => selected.map(row => storedExecution(row.document)));
			return decoded.sort(newestActiveFirst);
		});
	}
	awaitingApprovalMentioning(alias: string): Effect.Effect<Execution[], DomainError> {
		// Use the executions_listed index to skip settled history without limiting the number of waiting repositories.
		return this.sql.all(
			`SELECT ${executionColumns} FROM executions WHERE (${unfinishedExecutionSql})=1
			 AND state='awaiting-approval' AND instr(${validJson('$.reason')}, ?) > 0`,
			alias,
		).pipe(
			Effect.flatMap(rows => parse(mutableArray(executionRow), rows)),
			Effect.map(readableExecutions),
		);
	}
	succeededExecutions(): Effect.Effect<Execution[], DomainError> {
		return this.sql.all(
			`SELECT ${executionColumns} FROM executions WHERE state='succeeded' ORDER BY ${executionOrderSql} LIMIT ?`,
			executionPage,
		).pipe(
			Effect.flatMap(rows => parse(mutableArray(executionRow), rows)),
			Effect.map(rows => readableExecutions(rows).sort(newestActiveFirst)),
		);
	}
	// Workflows need the latest start and highest GitHub ID. The latter anchors
	// legacy observations without a start time even when a managed run started last.
	// Releases can accumulate receipts across retries and stop several operations.
	attemptEvidence(page: ExecutionPage) {
		if (page.length < executionPage) return Effect.succeed([]);
		const ids = readableValues(page).map(run => run.id);
		if (!ids.length) return Effect.succeed([]);
		const query = `WITH visible AS MATERIALIZED (
				SELECT id, json_extract(attempt,'$.target') AS target, json_extract(attempt,'$.scope') AS scope,
					json_extract(attempt,'$.workflow') AS workflow, json_extract(attempt,'$.at') AS started
				FROM executions WHERE id IN (SELECT value FROM json_each(?))
			), workflows AS (
				SELECT DISTINCT target FROM visible WHERE workflow
			), releases AS MATERIALIZED (
				-- Any untimed observation may need an earlier GitHub run to establish
				-- its place relative to managed attempts. Only trim fully dated targets.
				SELECT target, CASE WHEN NOT EXISTS (
					SELECT 1 FROM executions WHERE json_extract(attempt,'$.target')=visible.target
						AND json_extract(attempt,'$.at') IS NULL
				) THEN min(started) END AS earliest
				FROM visible WHERE NOT workflow GROUP BY target
			), scopes AS MATERIALIZED (
				SELECT scope, (SELECT json_extract(attempt,'$.wholeScope') FROM executions
					WHERE json_extract(attempt,'$.scope')=visible.scope
					ORDER BY json_extract(attempt,'$.wholeScope') DESC LIMIT 1) AS whole
				FROM visible WHERE scope IS NOT NULL GROUP BY scope
			), evidence(id) AS (
				SELECT (SELECT id FROM executions WHERE json_extract(attempt,'$.target')=workflows.target
					ORDER BY json_extract(attempt,'$.at') DESC, json_extract(attempt,'$.run') DESC,
						json_extract(attempt,'$.created') DESC, id DESC LIMIT 1) FROM workflows
				UNION ALL
				SELECT (SELECT id FROM executions WHERE json_extract(attempt,'$.target')=workflows.target
					AND json_extract(attempt,'$.workflow')=1 AND json_extract(attempt,'$.run')>0
					ORDER BY json_extract(attempt,'$.run') DESC, json_extract(attempt,'$.created') DESC, id DESC LIMIT 1)
					FROM workflows
				UNION ALL
				SELECT id FROM releases CROSS JOIN executions
				WHERE json_extract(attempt,'$.target')=releases.target AND json_extract(attempt,'$.at')>=releases.earliest
				UNION ALL
				SELECT id FROM releases CROSS JOIN executions
				WHERE releases.earliest IS NULL AND json_extract(attempt,'$.target')=releases.target
				UNION ALL
				SELECT id FROM scopes CROSS JOIN executions WHERE json_extract(attempt,'$.scope')=scopes.scope
					AND (scopes.whole OR json_extract(attempt,'$.receipt'))
			)
			SELECT DISTINCT id FROM evidence WHERE id IS NOT NULL AND id NOT IN (SELECT id FROM visible)`;
		return Effect.gen({ self: this }, function*() {
			const matches = yield* this.sql.all(query, JSON.stringify(ids)).pipe(
				Effect.flatMap(rows => parse(mutableArray(mutableStruct({ id: Schema.String })), rows)),
			);
			// A release set can exceed one page. Bound each document read without
			// dropping receipts from the tail of the set.
			const evidence: Execution[] = [];
			for (let start = 0; start < matches.length; start += executionPage) {
				const batch = matches.slice(start, start + executionPage).map(row => row.id);
				const rows = yield* this.sql.all(
					`SELECT ${executionColumns} FROM executions WHERE id IN (SELECT value FROM json_each(?))`,
					JSON.stringify(batch),
				);
				evidence.push(...readableExecutions(yield* parse(mutableArray(executionRow), rows)));
			}
			return evidence;
		});
	}
	readExecutions(repositoryId?: number, linkedId?: string): Effect.Effect<ExecutionPage, DomainError> {
		return this.executionRows(repositoryId, 'attempts').pipe(
			Effect.filterOrElse(
				rows => !linkedId || rows.some(row => row.id === linkedId),
				rows =>
					this.sql.all(
						`SELECT ${executionColumns} FROM executions WHERE id=?${
							repositoryId === undefined ? '' : ' AND repository_id=?'
						}`,
						linkedId,
						...(repositoryId === undefined ? [] : [repositoryId]),
					).pipe(
						Effect.flatMap(extra => parse(mutableArray(executionRow), extra)),
						Effect.map(extra => [...rows, ...extra]),
					),
			),
			Effect.map(rows => {
				const entries = readEach(
					rows,
					row => storedExecution(row.document),
					(row, error): UnreadableExecution => ({
						kind: 'unreadable',
						id: row.id,
						repositoryId: row.repository_id,
						error,
					}),
				);
				return [
					...readableValues(entries).sort(newestActiveFirst).map((value): Readable<Execution> => ({
						kind: 'readable',
						value,
					})),
					...entries.flatMap(entry => entry.kind === 'unreadable' ? [entry] : []),
				];
			}),
		);
	}
}
