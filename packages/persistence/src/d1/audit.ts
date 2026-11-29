import { Effect, Schema } from 'effect';
import type { Actor, AuditAction } from '@/domain/audit.ts';
import { formatActor } from '@/domain/audit.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { actorSchema, actorText } from '@/domain/stored-actor.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { Sql, SqlDatabase } from '@/persistence/d1/database.ts';
import { parse, sql } from '@/persistence/d1/database.ts';

const activityRow = mutableStruct({
	id: Schema.String,
	actor: actorText,
	actor_json: Schema.NullOr(Schema.fromJsonString(actorSchema)),
	action: Schema.String,
	target: Schema.String,
	created_at: Schema.Finite,
});
export interface AuditRow {
	id: string;
	actor: Actor;
	action: string;
	target: string;
	createdAt: number;
}

export class AuditStore {
	private readonly sql: Sql;
	constructor(db: SqlDatabase | Sql) {
		this.sql = sql(db);
	}
	record(actor: Actor, action: AuditAction, target: string): Effect.Effect<void, DomainError> {
		return Effect.clockWith(clock => {
			return this.sql.run(
				'INSERT INTO audit(id,actor,actor_json,action,target,created_at) VALUES(?,?,?,?,?,?)',
				crypto.randomUUID(),
				formatActor(actor),
				JSON.stringify(actor),
				action,
				target,
				clock.currentTimeMillisUnsafe(),
			).pipe(Effect.asVoid);
		});
	}
	recent(): Effect.Effect<AuditRow[], DomainError> {
		return this.sql.all(
			'SELECT id, actor, actor_json, action, target, created_at FROM audit ORDER BY created_at DESC LIMIT 200',
		).pipe(
			Effect.flatMap(rows => parse(mutableArray(activityRow), rows)),
			Effect.map(rows =>
				rows.map(row => ({
					id: row.id,
					actor: row.actor_json ?? row.actor,
					action: row.action,
					target: row.target,
					createdAt: row.created_at,
				}))
			),
		);
	}
}
