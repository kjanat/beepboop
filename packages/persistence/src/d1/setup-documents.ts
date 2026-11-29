import { Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { Sql, SqlDatabase } from '@/persistence/d1/database.ts';
import { optionalColumn, sql, upsertDocument } from '@/persistence/d1/database.ts';
import { documentRow } from '@/persistence/d1/document-row.ts';

export class SetupDocumentStore {
	private readonly sql: Sql;
	constructor(db: SqlDatabase | Sql) {
		this.sql = sql(db);
	}
	document(repositoryId: number): Effect.Effect<string | undefined, DomainError> {
		return this.sql.first('SELECT document FROM setup_documents WHERE repository_id=?', repositoryId).pipe(
			Effect.flatMap(optionalColumn(documentRow, row => row.document)),
		);
	}
	save(repositoryId: number, document: unknown): Effect.Effect<void, DomainError> {
		return upsertDocument(this.sql, 'setup_documents', { repository_id: repositoryId }, document);
	}
	delete(repositoryId: number): Effect.Effect<void, DomainError> {
		return this.sql.run('DELETE FROM setup_documents WHERE repository_id=?', repositoryId).pipe(Effect.asVoid);
	}
}
