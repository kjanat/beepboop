import { Clock, Effect, Schema } from 'effect';
import type { Actor } from '@/domain/audit.ts';
import { formatActor } from '@/domain/audit.ts';
import type { RegistryManager } from '@/domain/credential-grants.ts';
import { registryAliases } from '@/domain/credential-grants.ts';
import { CredentialPolicy } from '@/domain/credential-policy.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict } from '@/domain/problems/domain-error.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { encodeSync, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { Sql, SqlDatabase } from '@/persistence/d1/database.ts';
import { optionalColumn, parse, sql } from '@/persistence/d1/database.ts';

const versionRow = mutableStruct({ version: Schema.NullOr(Schema.Finite) });
const writeResult = mutableStruct({ meta: mutableStruct({ changes: Schema.Int }) });
const storedPolicy = Schema.NullOr(Schema.fromJsonString(CredentialPolicy));
const sealedRow = mutableStruct({
	binding_alias: Schema.String,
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
const activeRow = mutableStruct({ ...activeFields, was_registry_alias: Schema.optional(Schema.Finite) });
const activeQuery = 'SELECT alias,version,created_at,policy FROM credentials WHERE active=1';
const listedRow = mutableStruct({
	...activeFields,
	key_id: Schema.String,
	active: Schema.Finite,
});

export interface SealedCredential {
	readonly bindingAlias: string;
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
	readonly wasRegistryAlias?: boolean;
	readonly alias: string;
	readonly version: number;
	readonly createdAt: number;
	readonly policy?: CredentialPolicy;
}

function activeCredential(row: Decoded<typeof activeRow>): ActiveCredential {
	return {
		...(row.was_registry_alias ? { wasRegistryAlias: true } : {}),
		alias: row.alias,
		version: row.version,
		createdAt: row.created_at,
		...(row.policy === null ? {} : { policy: row.policy }),
	};
}

function activeCredentials(rows: unknown[]) {
	return parse(mutableArray(activeRow), rows).pipe(Effect.map(rows => rows.map(activeCredential)));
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
		const rows = aliases === undefined
			? this.sql.all(
				`SELECT alias,version,created_at,policy,EXISTS(
					SELECT 1 FROM credentials AS prior WHERE prior.alias=credentials.alias AND prior.binding_alias IN (?,?)
				) AS was_registry_alias FROM credentials WHERE active=1 ORDER BY alias`,
				registryAliases.npm,
				registryAliases.cargo,
			)
			: this.sql.all(
				`${activeQuery} AND alias IN (SELECT value FROM json_each(?)) ORDER BY alias`,
				JSON.stringify(aliases),
			);
		return rows.pipe(Effect.flatMap(activeCredentials));
	}
	activeRegistry(ecosystem: RegistryManager): Effect.Effect<ActiveCredential[], DomainError> {
		return this.sql.all(
			`${activeQuery} AND json_extract(policy,'$.ecosystem')=? ORDER BY alias`,
			ecosystem,
		).pipe(Effect.flatMap(activeCredentials));
	}
	wasRegistryAlias(alias: string): Effect.Effect<boolean, DomainError> {
		return this.sql.first(
			'SELECT 1 FROM credentials WHERE alias=? AND binding_alias IN (?,?) LIMIT 1',
			alias,
			registryAliases.npm,
			registryAliases.cargo,
		).pipe(Effect.map(row => row !== null));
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
			`SELECT version,key_id,iv,ciphertext,policy,COALESCE(binding_alias,alias) AS binding_alias
			 FROM credentials WHERE alias=? AND active=1`,
			alias,
		).pipe(
			Effect.flatMap(optionalColumn(sealedRow, row => ({
				bindingAlias: row.binding_alias,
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
	store(alias: string, sealed: Omit<SealedCredential, 'bindingAlias'>): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const policy = yield* fromSync(() => encodeSync(storedPolicy, sealed.policy ?? null));
			const now = yield* Clock.currentTimeMillis;
			// A racing rename must not let an in-flight rotation recreate the old alias.
			const [, inserted] = yield* this.sql.batch([
				this.sql.statement(
					'UPDATE credentials SET active=0 WHERE alias=? AND active=1 AND version=?',
					alias,
					sealed.version - 1,
				),
				this.sql.statement(
					`INSERT INTO credentials(alias,version,key_id,ciphertext,iv,active,created_at,policy)
					 SELECT ?,?,?,?,?,1,?,? WHERE ?=(SELECT COALESCE(MAX(version),0)+1 FROM credentials WHERE alias=?)`,
					alias,
					sealed.version,
					sealed.keyId,
					sealed.ciphertext,
					sealed.iv,
					now,
					policy,
					sealed.version,
					alias,
				),
			]);
			if (!(yield* parse(writeResult, inserted)).meta.changes) {
				return yield* conflict('stale-version', `${alias} changed during rotation`);
			}
		});
	}
	rename(alias: string, newAlias: string, expectedVersion: number, actor: Actor): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			// Gate every write in the D1 transaction on this rename's unique audit record.
			const id = crypto.randomUUID();
			const approved = 'EXISTS (SELECT 1 FROM audit WHERE id=?)';
			const [audit] = yield* this.sql.batch([
				this.sql.statement(
					`INSERT INTO audit(id,actor,actor_json,action,target,created_at)
					 SELECT ?,?,?,'credential.rename',?,? FROM credentials WHERE alias=? AND active=1 AND version=?
					 AND NOT EXISTS (SELECT 1 FROM credentials WHERE alias=?)
					 AND NOT EXISTS (SELECT 1 FROM grants WHERE alias=?)
					 AND NOT EXISTS (SELECT 1 FROM workflow_grants WHERE alias=?)
					 AND NOT EXISTS (SELECT 1 FROM notification_destinations WHERE credential=?)`,
					id,
					formatActor(actor),
					JSON.stringify(actor),
					`${alias} -> ${newAlias}`,
					yield* Clock.currentTimeMillis,
					alias,
					expectedVersion,
					newAlias,
					newAlias,
					newAlias,
					newAlias,
				),
				this.sql.statement(
					`UPDATE credentials SET binding_alias=COALESCE(binding_alias,alias),alias=? WHERE alias=? AND ${approved}`,
					newAlias,
					alias,
					id,
				),
				...['grants', 'workflow_grants'].map(table =>
					this.sql.statement(
						`UPDATE ${table} SET alias=?,document=json_set(document,'$.alias',?) WHERE alias=? AND ${approved}`,
						newAlias,
						newAlias,
						alias,
						id,
					)
				),
				this.sql.statement(
					`UPDATE notification_destinations SET credential=?,revision=revision+1 WHERE credential=? AND ${approved}`,
					newAlias,
					alias,
					id,
				),
			]);
			if (!(yield* parse(writeResult, audit)).meta.changes) {
				return yield* conflict('stale-version', `${alias} changed or ${newAlias} is already in use`);
			}
		});
	}
}
