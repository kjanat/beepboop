import { Effect, Schema } from 'effect';
import type { ExecutionFilter } from '@/contract/routes.ts';
import { RepositoryStore } from '@/discovery/adapters/d1/repositories.ts';
import type { AuditAction } from '@/domain/audit.ts';
import { record } from '@/domain/parsing/schema-result.ts';
import { fromJson, fromSync, recover } from '@/domain/problems/classify.ts';
import type { Readable } from '@/domain/problems/decoding.ts';
import { decodeError, isDecodingFailure, readableValues, readEach } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { decodeSync, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import { AuditStore } from '@/persistence/d1/audit.ts';
import { backfillPage, drainBackfill } from '@/persistence/d1/backfill-page.ts';
import type { Sql, SqlDatabase } from '@/persistence/d1/database.ts';
import { parse, sql } from '@/persistence/d1/database.ts';
import { rowDocument } from '@/persistence/d1/document-row.ts';
import { GateSkipStore } from '@/persistence/d1/gate-skips.ts';
import { jsonBatches } from '@/persistence/d1/json-batches.ts';
import { readyRead } from '@/persistence/d1/ready-read.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import type { CompletionCandidate } from '@/release/adapters/d1/completions.ts';
import { CompletionStore } from '@/release/adapters/d1/completions.ts';
import { executionOrderSql, validJson } from '@/release/adapters/d1/execution-order.ts';
import { newestActiveFirst } from '@/release/domain/execution/order.ts';
import type { ExecutionState } from '@/release/domain/execution/states.ts';
import { executionStates } from '@/release/domain/execution/states.ts';
import type { ActivityEntry, Execution } from '@/release/domain/execution/types.ts';

export interface UnreadableExecution {
	kind: 'unreadable';
	id: string;
	repositoryId: number;
	error: string;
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

const onboardingRow = mutableStruct({ repository_id: Schema.Finite, document: Schema.String });
const storedDocument = Schema.fromJsonString(Schema.Unknown);
function storedExecution(document: string): Execution {
	return decodeExecutionV1(decodeSync(storedDocument, document));
}

export function onboardingPulls(
	rows: { repository_id: number; document: string }[],
): Effect.Effect<Map<number, string>, DomainError> {
	return Effect.gen(function*() {
		const pulls = new Map<number, string>();
		for (const row of rows) {
			const { url } = yield* Effect.fromResult(record(yield* fromJson(row.document)));
			if (typeof url === 'string') pulls.set(row.repository_id, url);
		}
		return pulls;
	});
}

export class Store {
	private readonly auditLog: AuditStore;
	readonly gateSkips: GateSkipStore;
	readonly repositories: RepositoryStore;
	private readonly sql: Sql;
	constructor(readonly db: SqlDatabase | Sql) {
		this.auditLog = new AuditStore(db);
		this.gateSkips = new GateSkipStore(db);
		this.repositories = new RepositoryStore(db);
		this.sql = sql(db);
	}
	onboardingPulls(): Effect.Effect<Map<number, string>, DomainError> {
		return this.sql.all('SELECT repository_id, document FROM onboarding').pipe(
			Effect.flatMap(rows => fromSync(() => decodeSync(mutableArray(onboardingRow), rows))),
			Effect.flatMap(onboardingPulls),
		);
	}
	completionEvidence(visible: readonly CompletionCandidate[]) {
		return new CompletionStore(this.sql).evidence(visible);
	}

	execution(id: string): Effect.Effect<Execution | undefined, DomainError> {
		return this.document('executions', id, decodeExecutionV1);
	}
	executionsStarting(prefix: string): Effect.Effect<{ id: string; repositoryId: number }[], DomainError> {
		return this.sql.all(
			'SELECT id, repository_id FROM executions WHERE id>=?1 AND id<?2 ORDER BY id LIMIT 2',
			prefix,
			`${prefix}g`,
		).pipe(
			Effect.flatMap(rows =>
				parse(mutableArray(mutableStruct({ id: Schema.String, repository_id: Schema.Finite })), rows)
			),
			Effect.map(rows => rows.map(row => ({ id: row.id, repositoryId: row.repository_id }))),
		);
	}
	private normalizeExecutions(limit = 10, scope = '', values: (string | number)[] = []) {
		return Effect.gen({ self: this }, function*() {
			const rows = yield* this.sql.all(
				backfillPage('executions', `${executionColumns},revision`, 'state_version IS NULL', scope),
				...values,
				limit,
			).pipe(
				Effect.flatMap(rows => parse(mutableArray(unnormalizedExecutionRow), rows)),
			);
			if (!rows.length) return { selected: 0, changed: 0 };
			let changed = 0;
			const normalized = rows.map(row => {
				let state = knownExecutionState(row.state);
				try {
					state = storedExecution(row.document).state;
				} catch (error) {
					if (!isDecodingFailure(error)) throw error;
				}
				return { id: row.id, state, document: row.document, revision: row.revision };
			});
			for (const batch of jsonBatches(normalized)) {
				if ('row' in batch) {
					const row = batch.row;
					changed += (yield* this.sql.all(
						'UPDATE executions SET state=?,state_version=1,state_revision=? WHERE id=? AND document=? AND revision IS ? AND state_version IS NULL RETURNING id',
						row.state,
						row.revision,
						row.id,
						row.document,
						row.revision,
					)).length;
				} else {
					changed += (yield* this.sql.all(
						`UPDATE executions SET state=normalized.state,state_version=1,state_revision=normalized.revision
        FROM (SELECT json_extract(value,'$.id') AS id,
         json_extract(value,'$.state') AS state,json_extract(value,'$.document') AS document,json_extract(value,'$.revision') AS revision FROM json_each(?)) AS normalized
        WHERE executions.id=normalized.id AND executions.document=normalized.document AND executions.revision IS normalized.revision AND executions.state_version IS NULL RETURNING id`,
						batch.json,
					)).length;
				}
			}
			return { selected: rows.length, changed };
		});
	}
	backfillExecutions(): Effect.Effect<number, DomainError> {
		return drainBackfill(() => this.normalizeExecutions(100));
	}

	private executionRows(repositoryId?: number): Effect.Effect<ExecutionRow[], DomainError> {
		return Effect.gen({ self: this }, function*() {
			yield* this.normalizeExecutions(
				10,
				repositoryId === undefined ? '' : 'AND repository_id=?',
				repositoryId === undefined ? [] : [repositoryId],
			);
			return yield* readyRead(
				this.sql,
				{
					query: `SELECT id FROM executions WHERE state_version IS NULL ${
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
				'Execution history maintenance is pending; run the database migration command before retrying',
			).pipe(Effect.flatMap(rows => parse(mutableArray(executionRow), rows)));
		});
	}
	executions(repositoryId?: number): Effect.Effect<Execution[], DomainError> {
		return this.executionRows(repositoryId).pipe(
			Effect.flatMap(rows => fromSync(() => rows.map(row => storedExecution(row.document)))),
			Effect.map(decoded => decoded.sort(newestActiveFirst)),
		);
	}
	filteredExecutions(filter: ExecutionFilter): Effect.Effect<Execution[], DomainError> {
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
			] as const
		) {
			if (value === undefined) continue;
			conditions.push(`${validJson(`$.${column}`)}=?`);
			values.push(value);
		}
		if (filter.states !== undefined) {
			conditions.push(`state IN (${filter.states.map(() => '?').join(',')})`);
			values.push(...filter.states);
		}
		const limit = Math.min(filter.limit ?? 200, 200);
		return Effect.gen({ self: this }, function*() {
			yield* this.normalizeExecutions(
				10,
				filter.repository === undefined
					? ''
					: 'AND repository_id IN (SELECT id FROM repositories WHERE LOWER(name)=LOWER(?))',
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
				'Execution history maintenance is pending; run the database migration command before retrying',
			).pipe(Effect.flatMap(rows => parse(mutableArray(executionRow), rows)));
			const decoded = yield* fromSync(() => selected.map(row => storedExecution(row.document)));
			return decoded.sort(newestActiveFirst);
		});
	}
	succeededExecutions(): Effect.Effect<Execution[], DomainError> {
		return this.sql.all(
			`SELECT ${executionColumns} FROM executions WHERE state='succeeded' ORDER BY ${executionOrderSql} LIMIT ?`,
			executionPage,
		).pipe(
			Effect.flatMap(rows => parse(mutableArray(executionRow), rows)),
			Effect.map(rows =>
				readableValues(
					readEach(
						rows,
						row => storedExecution(row.document),
						(): { kind: 'unreadable' } => ({ kind: 'unreadable' }),
					),
				)
					.sort(newestActiveFirst)
			),
		);
	}
	readExecutions(repositoryId?: number): Effect.Effect<(Readable<Execution> | UnreadableExecution)[], DomainError> {
		return this.executionRows(repositoryId).pipe(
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
	private document<T>(
		table: 'executions',
		id: string,
		decode: (value: unknown) => T,
	): Effect.Effect<T | undefined, DomainError> {
		return this.sql.first(`SELECT document FROM ${table} WHERE id=?`, id).pipe(
			Effect.flatMap(row => row ? fromSync(() => decode(rowDocument(row))) : Effect.undefined),
		);
	}
	activity(): Effect.Effect<ActivityEntry[], DomainError> {
		return this.auditLog.recent();
	}
	audit(actor: string, action: AuditAction, target: string): Effect.Effect<void, DomainError> {
		return this.auditLog.record(actor, action, target);
	}
	auditFailure(actor: string, action: AuditAction, name: string) {
		return recover(error => this.audit(actor, action, `${name}: ${decodeError(error)}`));
	}
}
