import { Clock, Effect, Schema } from 'effect';
import { CredentialPolicy } from '@/domain/credential-policy.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { encodeSync, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { Sql, SqlDatabase } from '@/persistence/d1/database.ts';
import { optionalColumn, parse, sql } from '@/persistence/d1/database.ts';

const versionRow = mutableStruct({ version: Schema.NullOr(Schema.Finite) });
const storedPolicy = Schema.NullOr(Schema.fromJsonString(CredentialPolicy));
const sealedRow = mutableStruct({
	version: Schema.Finite,
	key_id: Schema.String,
	iv: Schema.String,
	ciphertext: Schema.String,
	policy: storedPolicy,
});
const activeFields = {
	alias: Schema.String,
	version: Schema.Finite,
	created_at: Schema.Finite,
	policy: storedPolicy,
};
const activeRow = mutableStruct(activeFields);
const listedRow = mutableStruct({
	...activeFields,
	key_id: Schema.String,
	active: Schema.Finite,
});

export interface SealedCredential {
	readonly version: number;
	readonly keyId: string;
	readonly iv: string;
	readonly ciphertext: string;
	readonly policy?: CredentialPolicy;
}
export interface CredentialVersion extends ActiveCredential {
	readonly keyId: string;
	readonly active: boolean;
}
export interface ActiveCredential {
	readonly alias: string;
	readonly version: number;
	readonly createdAt: number;
	readonly policy?: CredentialPolicy;
}

function activeCredential(row: Decoded<typeof activeRow>): ActiveCredential {
	return {
		alias: row.alias,
		version: row.version,
		createdAt: row.created_at,
		...(row.policy === null ? {} : { policy: row.policy }),
	};
}

export class CredentialStore {
	private readonly sql: Sql;
	constructor(db: SqlDatabase | Sql) {
		this.sql = sql(db);
	}
	list(): Effect.Effect<CredentialVersion[], DomainError> {
		return this.sql.all(
			'SELECT alias,version,key_id,active,created_at,policy FROM credentials ORDER BY alias,version DESC',
		).pipe(
			Effect.flatMap(rows => parse(mutableArray(listedRow), rows)),
			Effect.map(rows => rows.map(row => ({ ...activeCredential(row), keyId: row.key_id, active: row.active === 1 }))),
		);
	}
	active(aliases?: readonly string[]): Effect.Effect<ActiveCredential[], DomainError> {
		const query = 'SELECT alias,version,created_at,policy FROM credentials WHERE active=1';
		const rows = aliases === undefined
			? this.sql.all(`${query} ORDER BY alias`)
			: this.sql.all(`${query} AND alias IN (SELECT value FROM json_each(?)) ORDER BY alias`, JSON.stringify(aliases));
		return rows.pipe(
			Effect.flatMap(rows => parse(mutableArray(activeRow), rows)),
			Effect.map(rows => rows.map(activeCredential)),
		);
	}
	activeVersion(alias: string): Effect.Effect<number | undefined, DomainError> {
		return this.sql.first('SELECT version FROM credentials WHERE alias=? AND active=1', alias).pipe(
			Effect.flatMap(optionalColumn(mutableStruct({ version: Schema.Finite }), row => row.version)),
		);
	}
	policy(alias: string): Effect.Effect<CredentialPolicy | undefined, DomainError> {
		return this.sql.first('SELECT policy FROM credentials WHERE alias=? AND active=1', alias).pipe(
			Effect.flatMap(optionalColumn(mutableStruct({ policy: storedPolicy }), row => row.policy ?? undefined)),
		);
	}
	sealed(alias: string): Effect.Effect<SealedCredential | undefined, DomainError> {
		return this.sql.first(
			'SELECT version,key_id,iv,ciphertext,policy FROM credentials WHERE alias=? AND active=1',
			alias,
		).pipe(
			Effect.flatMap(optionalColumn(sealedRow, row => ({
				version: row.version,
				keyId: row.key_id,
				iv: row.iv,
				ciphertext: row.ciphertext,
				...(row.policy === null ? {} : { policy: row.policy }),
			}))),
		);
	}
	nextVersion(alias: string): Effect.Effect<number, DomainError> {
		return this.sql.first('SELECT MAX(version) AS version FROM credentials WHERE alias=?', alias).pipe(
			Effect.flatMap(row => parse(versionRow, row)),
			Effect.map(row => (row.version ?? 0) + 1),
		);
	}
	store(alias: string, sealed: SealedCredential): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const policy = yield* fromSync(() => encodeSync(storedPolicy, sealed.policy ?? null));
			const now = yield* Clock.currentTimeMillis;
			// A competing insert for the same (alias, version) rolls back the entire batch.
			yield* this.sql.batch([
				this.sql.statement('UPDATE credentials SET active=0 WHERE alias=? AND active=1', alias),
				this.sql.statement(
					'INSERT INTO credentials(alias,version,key_id,ciphertext,iv,active,created_at,policy) VALUES(?,?,?,?,?,1,?,?)',
					alias,
					sealed.version,
					sealed.keyId,
					sealed.ciphertext,
					sealed.iv,
					now,
					policy,
				),
			]);
		});
	}
}
