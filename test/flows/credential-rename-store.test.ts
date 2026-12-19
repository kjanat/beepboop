import { expect, test } from 'bun:test';
import { TestD1 } from '@root/test/support/d1.ts';
import { Effect } from 'effect';
import { CredentialStore } from '@/credentials/adapters/d1/credentials.ts';
import { GrantStore } from '@/credentials/adapters/d1/grants.ts';
import { AuditStore } from '@/persistence/d1/audit.ts';

const actor = { kind: 'admin', subject: 'owner' } as const;
const sealed = { version: 1, keyId: 'v1', iv: 'iv', ciphertext: 'sealed' };
const release = {
	id: 'release',
	alias: 'original',
	repository: 'octo/widget',
	repositoryId: 7,
	delivery: 'runtime',
	operation: 'release',
	workflow: 'release.yml',
	ref: 'refs/heads/main',
} as const;
const workflow = {
	id: 'workflow',
	alias: 'original',
	delivery: 'runtime',
	ownerId: 4,
	repository: 'octo/*',
	repositoryId: null,
} as const;

function fixture() {
	const db = new TestD1();
	const credentials = new CredentialStore(db);
	const grants = new GrantStore(db);
	const audit = new AuditStore(db);
	const destination = (alias: string) =>
		db.sqlite.run(
			"INSERT INTO notification_destinations(id,name,kind,credential,created_at) VALUES('hook','Hook','http',?,0)",
			[alias],
		);
	return { db, credentials, grants, audit, destination };
}

test('renames preserve each sealed version and move grants and notification references together', async () => {
	const { db, credentials, grants, destination } = fixture();
	const policy = { description: 'Webhook' };
	destination('original');
	await Effect.runPromise(Effect.gen(function*() {
		yield* credentials.store('original', { ...sealed, policy });
		yield* grants.put(release, actor);
		yield* grants.putWorkflow(workflow, actor);
		yield* credentials.rename('original', 'second', 1, actor);
		yield* credentials.rename('second', 'third', 1, actor);
		expect(yield* credentials.sealed('third')).toEqual({ ...sealed, bindingAlias: 'original', policy });
		yield* credentials.store('third', { ...sealed, version: 2, ciphertext: 'rotated' });
		yield* credentials.rename('third', 'last', 2, actor);
		expect(yield* credentials.sealed('last')).toMatchObject({ bindingAlias: 'third', ciphertext: 'rotated', policy });
		expect((yield* credentials.list()).map(row => [row.alias, row.version, row.policy])).toEqual([
			['last', 2, policy],
			['last', 1, policy],
		]);
		expect(yield* grants.all('last')).toEqual([{ ...release, alias: 'last' }, { ...workflow, alias: 'last' }]);
	}));
	expect(db.sqlite.query('SELECT credential,revision FROM notification_destinations').get())
		.toEqual({ credential: 'last', revision: 3 });
});

test('a stale rename cannot adopt unrelated grants or destinations, and a stale rotation cannot revive the old alias', async () => {
	const { credentials, grants, audit, destination } = fixture();
	destination('hook');
	await Effect.runPromise(Effect.gen(function*() {
		yield* credentials.store('original', sealed);
		yield* credentials.store('occupied', sealed);
		yield* grants.put({ ...release, alias: 'release' }, actor);
		yield* grants.putWorkflow({ ...workflow, alias: 'workflow' }, actor);
		for (const target of ['occupied', 'release', 'workflow', 'hook']) {
			expect(yield* Effect.flip(credentials.rename('original', target, 1, actor)))
				.toMatchObject({ problem: { code: 'conflict' } });
		}
		yield* credentials.store('original', { ...sealed, version: 2 });
		yield* Effect.flip(credentials.rename('original', 'renamed', 1, actor));
		yield* credentials.rename('original', 'renamed', 2, actor);
		yield* Effect.flip(credentials.store('original', { ...sealed, version: 3 }));
		expect(yield* credentials.activeVersion('original')).toBeUndefined();
		expect(yield* credentials.activeVersion('renamed')).toBe(2);
		expect((yield* audit.recent()).filter(row => row.action === 'credential.rename'))
			.toMatchObject([{ actor, target: 'original -> renamed' }]);
	}));
});

test('a failed grant update rolls back the credential rename and its audit record', async () => {
	const { credentials, grants, audit, db } = fixture();
	db.sqlite.run("INSERT INTO workflow_grants(id,alias,owner_id,document) VALUES('broken','original',1,'invalid')");
	await Effect.runPromise(Effect.gen(function*() {
		yield* credentials.store('original', sealed);
		yield* grants.put(release, actor);
		yield* Effect.flip(credentials.rename('original', 'renamed', 1, actor));
		expect(yield* credentials.activeVersion('original')).toBe(1);
		expect(yield* grants.list({ alias: 'original' })).toEqual([release]);
		expect((yield* audit.recent()).map(row => row.action)).toEqual(['credential.grant']);
	}));
});
