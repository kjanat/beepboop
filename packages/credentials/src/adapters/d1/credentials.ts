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

const writeResult = mutableStruct({ meta: mutableStruct({ changes: Schema.Int }) });
const storedPolicy = Schema.NullOr(Schema.fromJsonString(CredentialPolicy));
const currentRow = mutableStruct({
	version: Schema.NullOr(Schema.Finite),
	generation: Schema.NullOr(Schema.String),
	policy: storedPolicy,
});
export type CredentialHead = Decoded<typeof currentRow>;
const generation = '(SELECT generation FROM credential_alias_generations WHERE alias=credentials.alias)';
const expectedGeneration = '(SELECT generation FROM credential_alias_generations WHERE alias=?) IS ?';
const sealedRow = mutableStruct({
	binding_alias: Schema.String,
	version: Schema.Finite,
	key_id: Schema.String,
	iv: Schema.String,
	ciphertext: Schema.String,
	policy: storedPolicy,
	registry_grant_ids: Schema.optional(Schema.fromJsonString(mutableArray(Schema.String))),
});
const activeFields = {
	alias: Schema.String,
	generation: Schema.NullOr(Schema.String),
	version: Schema.Finite,
	created_at: Schema.Finite,
	policy: storedPolicy,
};
const activeRow = mutableStruct({ ...activeFields, was_registry_alias: Schema.optional(Schema.Finite) });
const activeColumns = `alias,version,created_at,policy,${generation} AS generation`;
const activeQuery = `SELECT ${activeColumns} FROM credentials WHERE active=1`;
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
type GrantCheck = { aliasIds: readonly string[] } | { registryIds: readonly string[] };
type CheckedCredential = SealedCredential & { readonly registryGrantIds?: readonly string[] };
export interface CredentialVersion extends ActiveCredential {
	readonly keyId: string;
	readonly active: boolean;
}
export interface ActiveCredential {
	readonly wasRegistryAlias?: boolean;
	readonly generation?: string;
	readonly alias: string;
	readonly version: number;
	readonly createdAt: number;
	readonly policy?: CredentialPolicy;
}

function activeCredential(row: Decoded<typeof activeRow>): ActiveCredential {
	return {
		...(row.was_registry_alias ? { wasRegistryAlias: true } : {}),
		...(row.generation === null ? {} : { generation: row.generation }),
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
			`SELECT ${activeColumns},key_id,active FROM credentials ORDER BY alias,version DESC`,
		).pipe(
			Effect.flatMap(rows => parse(mutableArray(listedRow), rows)),
			Effect.map(rows => rows.map(row => ({ ...activeCredential(row), keyId: row.key_id, active: row.active === 1 }))),
		);
	}
	active(aliases?: readonly string[]): Effect.Effect<ActiveCredential[], DomainError> {
		const rows = aliases === undefined
			? this.sql.all(
				`SELECT ${activeColumns},EXISTS(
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
	head(alias: string): Effect.Effect<CredentialHead, DomainError> {
		// An unused name may already have a generation, even before its next first version.
		return this.sql.first(
			`SELECT c.version,c.policy,g.generation FROM (SELECT ? AS alias) AS name
			 LEFT JOIN credentials c ON c.alias=name.alias AND c.active=1
			 LEFT JOIN credential_alias_generations g ON g.alias=name.alias`,
			alias,
		).pipe(Effect.flatMap(row => parse(currentRow, row)));
	}
	sealed(alias: string, check?: GrantCheck): Effect.Effect<CheckedCredential | undefined, DomainError> {
		// Registry grants cover permissions, not aliases. Return the still-valid IDs from the ciphertext snapshot.
		const registry = check && 'registryIds' in check
			? `, (SELECT json_group_array(id) FROM workflow_grants
				WHERE alias IS NULL AND id IN (SELECT value FROM json_each(?))) AS registry_grant_ids`
			: '';
		const granted = check && 'aliasIds' in check
			? ` AND NOT EXISTS (
			SELECT 1 FROM json_each(?) AS requested
			WHERE NOT EXISTS (SELECT 1 FROM grants WHERE id=requested.value AND alias=credentials.alias)
			AND NOT EXISTS (SELECT 1 FROM workflow_grants WHERE id=requested.value AND alias=credentials.alias)
		)`
			: '';
		return this.sql.first(
			`SELECT version,key_id,iv,ciphertext,policy,COALESCE(binding_alias,alias) AS binding_alias${registry}
			 FROM credentials WHERE alias=? AND active=1${granted}`,
			...(check && 'registryIds' in check ? [JSON.stringify(check.registryIds)] : []),
			alias,
			...(check && 'aliasIds' in check ? [JSON.stringify(check.aliasIds)] : []),
		).pipe(
			Effect.flatMap(optionalColumn(sealedRow, row => ({
				bindingAlias: row.binding_alias,
				version: row.version,
				keyId: row.key_id,
				iv: row.iv,
				ciphertext: row.ciphertext,
				...(row.policy === null ? {} : { policy: row.policy }),
				...(row.registry_grant_ids ? { registryGrantIds: row.registry_grant_ids } : {}),
			}))),
		);
	}
	store(
		alias: string,
		sealed: Omit<SealedCredential, 'bindingAlias'>,
		expected: string | null = null,
	): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const policy = yield* fromSync(() => encodeSync(storedPolicy, sealed.policy ?? null));
			const now = yield* Clock.currentTimeMillis;
			// A racing rename must not let an in-flight rotation recreate the old alias.
			const [, inserted] = yield* this.sql.batch([
				this.sql.statement(
					`UPDATE credentials SET active=0 WHERE alias=? AND active=1 AND version=? AND ${expectedGeneration}`,
					alias,
					sealed.version - 1,
					alias,
					expected,
				),
				this.sql.statement(
					`INSERT INTO credentials(alias,version,key_id,ciphertext,iv,active,created_at,policy)
					 SELECT ?,?,?,?,?,1,?,? WHERE ?=(SELECT COALESCE(MAX(version),0)+1 FROM credentials WHERE alias=?)
					 AND ${expectedGeneration}`,
					alias,
					sealed.version,
					sealed.keyId,
					sealed.ciphertext,
					sealed.iv,
					now,
					policy,
					sealed.version,
					alias,
					alias,
					expected,
				),
			]);
			if (!(yield* parse(writeResult, inserted)).meta.changes) {
				return yield* conflict('stale-version', `${alias} changed during rotation`);
			}
		});
	}
	rename(
		alias: string,
		newAlias: string,
		expectedVersion: number,
		actor: Actor,
		expected: string | null = null,
	): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			// Gate every write in the D1 transaction on this rename's unique audit record.
			const id = crypto.randomUUID();
			const approved = 'EXISTS (SELECT 1 FROM audit WHERE id=?)';
			const [audit] = yield* this.sql.batch([
				this.sql.statement(
					`INSERT INTO audit(id,actor,actor_json,action,target,created_at)
					 SELECT ?,?,?,'credential.rename',?,? FROM credentials WHERE alias=? AND active=1 AND version=?
					 AND ${generation} IS ?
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
					expected,
					newAlias,
					newAlias,
					newAlias,
					newAlias,
				),
				this.sql.statement(
					`INSERT INTO credential_alias_generations(alias,generation) SELECT ?,? WHERE ${approved}
					 ON CONFLICT(alias) DO UPDATE SET generation=excluded.generation`,
					alias,
					id,
					id,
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
