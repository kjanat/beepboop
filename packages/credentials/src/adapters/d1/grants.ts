import { Clock, Effect } from 'effect';
import { encodeGrant, parseGrant } from '@/credentials/grant.ts';
import type { Actor } from '@/domain/audit.ts';
import { formatActor } from '@/domain/audit.ts';
import type { Grant } from '@/domain/credential-grants.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { mutableArray } from '@/kernel/schema/structs.ts';
import type { Sql, SqlDatabase } from '@/persistence/d1/database.ts';
import { parse, sql } from '@/persistence/d1/database.ts';
import { documentRow } from '@/persistence/d1/document-row.ts';

export class GrantStore {
	private readonly sql: Sql;
	constructor(db: SqlDatabase | Sql) {
		this.sql = sql(db);
	}
	list(filter: { alias?: string; repositoryId?: number } = {}): Effect.Effect<Grant[], DomainError> {
		const rows = filter.alias === undefined
			? filter.repositoryId === undefined
				? this.sql.all('SELECT document FROM grants')
				: this.sql.all('SELECT document FROM grants WHERE repository_id=?', filter.repositoryId)
			: filter.repositoryId === undefined
			? this.sql.all('SELECT document FROM grants WHERE alias=?', filter.alias)
			: this.sql.all(
				'SELECT document FROM grants WHERE alias=? AND repository_id=?',
				filter.alias,
				filter.repositoryId,
			);
		return rows.pipe(
			Effect.flatMap(rows => parse(mutableArray(documentRow), rows)),
			Effect.flatMap(rows => fromSync(() => rows.map((row): unknown => JSON.parse(row.document)))),
			Effect.flatMap(documents => Effect.forEach(documents, parseGrant)),
		);
	}
	has(id: string): Effect.Effect<boolean, DomainError> {
		return this.sql.first('SELECT id FROM grants WHERE id=?', id).pipe(Effect.map(row => row !== null));
	}
	put(grant: Grant, actor: Actor): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const row = yield* fromSync(() => encodeGrant(grant));
			const now = yield* Clock.currentTimeMillis;
			yield* this.sql.batch([
				this.sql.statement(
					`INSERT INTO grants(id,alias,repository_id,document) VALUES(?,?,?,?)
					 ON CONFLICT(id) DO UPDATE SET alias=excluded.alias,repository_id=excluded.repository_id,document=excluded.document`,
					row.id,
					row.alias,
					row.repositoryId,
					JSON.stringify(row),
				),
				this.sql.statement(
					`INSERT INTO audit(id,actor,actor_json,action,target,created_at)
					 VALUES(?,?,?,'credential.grant',?,?)`,
					crypto.randomUUID(),
					formatActor(actor),
					JSON.stringify(actor),
					row.id,
					now,
				),
			]);
		});
	}
	revoke(id: string, actor: Actor): Effect.Effect<void, DomainError> {
		// D1 batches roll back together. A concurrent revocation finds no row to audit.
		return Effect.clockWith(clock =>
			this.sql.batch([
				this.sql.statement(
					`INSERT INTO audit(id,actor,actor_json,action,target,created_at)
					 SELECT ?,?,?,'grant.revoke',id,? FROM grants WHERE id=?`,
					crypto.randomUUID(),
					formatActor(actor),
					JSON.stringify(actor),
					clock.currentTimeMillisUnsafe(),
					id,
				),
				this.sql.statement('DELETE FROM grants WHERE id=?', id),
			]).pipe(Effect.asVoid)
		);
	}
}
