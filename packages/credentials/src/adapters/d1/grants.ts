import { Clock, Effect, Schema } from 'effect';
import type { CredentialHead } from '@/credentials/adapters/d1/credentials.ts';
import { encodeGrant, parseGrant } from '@/credentials/grant.ts';
import type { Actor } from '@/domain/audit.ts';
import { formatActor } from '@/domain/audit.ts';
import type { CredentialGrant, Grant } from '@/domain/credential-grants.ts';
import { RegistryGrant, WorkflowGrant } from '@/domain/credential-grants.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { conflict } from '@/domain/problems/domain-error.ts';
import { encodeSync, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';
import type { Sql, SqlDatabase, SqlStatement } from '@/persistence/d1/database.ts';
import { parse, sql } from '@/persistence/d1/database.ts';
import { documentRow } from '@/persistence/d1/document-row.ts';

const workflowRows = mutableArray(mutableStruct({ document: Schema.fromJsonString(WorkflowGrant) }));
const registryRows = mutableArray(mutableStruct({ document: Schema.fromJsonString(RegistryGrant) }));
const grantById = 'SELECT id FROM grants WHERE id=? UNION ALL SELECT id FROM workflow_grants WHERE id=?';
const writeResult = mutableStruct({ meta: mutableStruct({ changes: Schema.Int }) });
const approved = 'EXISTS (SELECT 1 FROM audit WHERE id=?)';

export class GrantStore {
	private readonly sql: Sql;
	constructor(db: SqlDatabase | Sql) {
		this.sql = sql(db);
	}
	all(alias?: string): Effect.Effect<CredentialGrant[], DomainError> {
		return Effect.all([this.list({ alias }), this.listWorkflow({ alias })]).pipe(
			Effect.map(([release, workflow]) => [...release, ...workflow]),
		);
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
	listWorkflow(
		{ ownerId, repositoryId, alias }: { ownerId?: number; repositoryId?: number; alias?: string } = {},
	): Effect.Effect<WorkflowGrant[], DomainError> {
		const conditions = ['alias IS NOT NULL'];
		const values: (number | string)[] = [];
		if (ownerId !== undefined) {
			conditions.push('owner_id=?');
			values.push(ownerId);
		}
		if (repositoryId !== undefined) {
			// A wildcard only applies when the repository owner is known.
			conditions.push(ownerId === undefined ? 'repository_id=?' : '(repository_id=? OR repository_id IS NULL)');
			values.push(repositoryId);
		}
		if (alias !== undefined) {
			conditions.push('alias=?');
			values.push(alias);
		}
		return this.sql.all(`SELECT document FROM workflow_grants WHERE ${conditions.join(' AND ')}`, ...values).pipe(
			Effect.flatMap(rows => parse(workflowRows, rows)),
			Effect.map(rows => rows.map(row => row.document)),
		);
	}
	listRegistry(run?: { ownerId: number; repositoryId: number }): Effect.Effect<RegistryGrant[], DomainError> {
		const query = 'SELECT document FROM workflow_grants WHERE alias IS NULL';
		const rows = run
			? this.sql.all(`${query} AND owner_id=? AND repository_id=?`, run.ownerId, run.repositoryId)
			: this.sql.all(query);
		return rows.pipe(
			Effect.flatMap(rows => parse(registryRows, rows)),
			Effect.map(rows => rows.map(row => row.document)),
		);
	}
	has(id: string): Effect.Effect<boolean, DomainError> {
		return this.sql.first(grantById, id, id).pipe(Effect.map(row => row !== null));
	}
	put(grant: Grant, actor: Actor, checked?: CredentialHead): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const row = yield* fromSync(() => encodeGrant(grant));
			yield* this.save(
				row.id,
				actor,
				approval =>
					this.sql.statement(
						`INSERT INTO grants(id,alias,repository_id,document) SELECT ?,?,?,? WHERE ${approved}
					 ON CONFLICT(id) DO UPDATE SET alias=excluded.alias,repository_id=excluded.repository_id,document=excluded.document`,
						row.id,
						row.alias,
						row.repositoryId,
						JSON.stringify(row),
						approval,
					),
				checked && { alias: row.alias, ...checked },
			);
		});
	}
	putWorkflow(
		grant: WorkflowGrant | RegistryGrant,
		actor: Actor,
		checked?: CredentialHead,
	): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			const row = yield* fromSync(() =>
				'registry' in grant ? encodeSync(RegistryGrant, grant) : encodeSync(WorkflowGrant, grant)
			);
			yield* this.save(
				row.id,
				actor,
				approval =>
					this.sql.statement(
						`INSERT INTO workflow_grants(id,alias,owner_id,repository_id,document) SELECT ?,?,?,?,? WHERE ${approved}`,
						row.id,
						'alias' in row ? row.alias : null,
						row.ownerId,
						row.repositoryId,
						JSON.stringify(row),
						approval,
					),
				checked && 'alias' in grant ? { alias: grant.alias, ...checked } : undefined,
			);
		});
	}
	private save(
		id: string,
		actor: Actor,
		write: (approval: string) => SqlStatement,
		checked?: CredentialHead & { alias: string },
	): Effect.Effect<void, DomainError> {
		return Effect.gen({ self: this }, function*() {
			// A grant approved before a rename must never attach to a replacement at the old name.
			const approval = crypto.randomUUID();
			const condition = checked
				? ` FROM credentials c
				LEFT JOIN credential_alias_generations g ON g.alias=c.alias
				WHERE c.alias=? AND c.active=1 AND c.version=? AND g.generation IS ?`
				: '';
			const [audit] = yield* this.sql.batch([
				this.sql.statement(
					`INSERT INTO audit(id,actor,actor_json,action,target,created_at)
					 SELECT ?,?,?,'credential.grant',?,?${condition}`,
					approval,
					formatActor(actor),
					JSON.stringify(actor),
					id,
					yield* Clock.currentTimeMillis,
					...(checked ? [checked.alias, checked.version, checked.generation] : []),
				),
				write(approval),
			]);
			if (!(yield* parse(writeResult, audit)).meta.changes) {
				return yield* conflict('stale-version', 'Credential changed before the grant was saved');
			}
		});
	}
	revoke(id: string, actor: Actor): Effect.Effect<void, DomainError> {
		// D1 batches roll back together. A concurrent revocation finds no row to audit.
		return Effect.clockWith(clock =>
			this.sql.batch([
				this.sql.statement(
					`INSERT INTO audit(id,actor,actor_json,action,target,created_at)
					 SELECT ?,?,?,'grant.revoke',id,? FROM (${grantById})`,
					crypto.randomUUID(),
					formatActor(actor),
					JSON.stringify(actor),
					clock.currentTimeMillisUnsafe(),
					id,
					id,
				),
				this.sql.statement('DELETE FROM grants WHERE id=?', id),
				this.sql.statement('DELETE FROM workflow_grants WHERE id=?', id),
			]).pipe(Effect.asVoid)
		);
	}
}
