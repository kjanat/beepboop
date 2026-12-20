import { expect, test } from 'bun:test';
import { TestD1 } from '@root/test/support/d1.ts';
import { Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { CredentialStore } from '@/credentials/adapters/d1/credentials.ts';
import { GrantStore } from '@/credentials/adapters/d1/grants.ts';
import { SecretDeliveryStore } from '@/credentials/adapters/d1/secret-deliveries.ts';
import { webCryptoCipher } from '@/credentials/adapters/webcrypto/cipher.ts';
import { Vault } from '@/credentials/vault.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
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
const run: RunIdentity = {
	repositoryId: release.repositoryId,
	repository: release.repository,
	ownerId: workflow.ownerId,
	actorId: 7,
	runId: 9,
	runAttempt: 1,
	sha: 'a'.repeat(40),
	workflowSha: 'a'.repeat(40),
	reusableWorkflowSha: null,
	ref: release.ref,
	workflowRef: 'octo/widget/.github/workflows/release.yml@refs/heads/main',
	deploymentEnvironment: null,
	event: 'workflow_dispatch',
};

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
	const deliveries = new SecretDeliveryStore(db);
	const vault = new Vault(
		audit,
		{ credentials, grants, deliveries },
		webCryptoCipher({ keys: new Map([['v1', new Uint8Array(32).fill(3)]]), activeKeyId: 'v1' }),
	);
	return { db, credentials, grants, audit, destination, vault, deliveries };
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
		expect(yield* credentials.head('original')).toMatchObject({ version: 1, generation: null });
		expect(yield* grants.list({ alias: 'original' })).toEqual([release]);
		expect((yield* audit.recent()).map(row => row.action)).toEqual(['credential.grant']);
	}));
});

test('a rotation or rename prepared for an earlier occupant cannot edit a recreated alias', async () => {
	const { credentials, vault, audit } = fixture();
	await Effect.runPromise(Effect.gen(function*() {
		yield* vault.replace('original', 'first', actor);
		for (const moved of ['second', 'third']) {
			const checked = yield* credentials.head('original');
			yield* credentials.rename('original', moved, 1, actor, checked.generation);
			yield* vault.replace('original', 'replacement', actor);
			expect(yield* Effect.flip(vault.replace('original', 'stale', actor, undefined, checked)))
				.toMatchObject({ problem: { code: 'conflict' } });
			expect(yield* Effect.flip(credentials.rename('original', 'stale', 1, actor, checked.generation)))
				.toMatchObject({ problem: { code: 'conflict' } });
			expect(yield* vault.reveal('original', actor)).toEqual({ version: 1, value: 'replacement' });
		}
		expect(yield* vault.reveal('second', actor)).toEqual({ version: 1, value: 'first' });
		expect((yield* audit.recent()).filter(row => row.action === 'credential.rename')).toHaveLength(2);
	}));
});

test('grants approved before alias reuse cannot attach to the replacement', async () => {
	const { credentials, grants, vault, audit } = fixture();
	await Effect.runPromise(Effect.gen(function*() {
		yield* vault.replace('original', 'first', actor);
		const checked = yield* credentials.head('original');
		yield* credentials.rename('original', 'moved', 1, actor);
		yield* vault.replace('original', 'replacement', actor);
		expect(yield* Effect.flip(grants.put(release, actor, checked))).toMatchObject({ problem: { code: 'conflict' } });
		expect(yield* Effect.flip(grants.putWorkflow(workflow, actor, checked))).toMatchObject({
			problem: { code: 'conflict' },
		});
		expect(yield* grants.all()).toEqual([]);
		expect((yield* audit.recent()).filter(row => row.action === 'credential.grant')).toEqual([]);
		yield* grants.putWorkflow(workflow, actor, yield* credentials.head('original'));
		expect(yield* vault.workflow(['original'], run)).toEqual({ original: 'replacement' });
	}));
});

test('a setup bootstrap grant follows the credential through a rename during the registry check', async () => {
	const { credentials, grants, vault } = fixture();
	const pkg = { manager: 'cargo', id: 'pkg:cargo/widget', name: 'widget' } as const;
	const context = { stream: defaultStreamName, operation: release.operation };
	await Effect.runPromise(Effect.gen(function*() {
		yield* vault.replace('original', 'approved', actor);
		yield* grants.put(
			{ ...release, bootstrap: { manager: pkg.manager, stream: context.stream, packages: [pkg.id] } },
			actor,
		);
		const verify = Effect.gen(function*() {
			yield* credentials.rename('original', 'moved', 1, actor);
			yield* vault.replace('original', 'unrelated', actor);
			return true;
		});
		expect(yield* Effect.flip(vault.publication(pkg, context, run, false, Effect.orDie(verify))))
			.toMatchObject({ problem: { code: 'forbidden' } });
		expect(yield* vault.publication(pkg, context, run, false, Effect.succeed(true)))
			.toEqual({ kind: 'bootstrap', value: 'approved' });
	}));
});

test.each(
	[
		['registry', 'widget'],
		['automatic', 'tools'],
		['publication', 'tools'],
		['bootstrap', 'bootstrap'],
		['registry', 'unrelated'],
	] as const,
)(
	'%s checks the whole token scope when the %s grant is revoked before delivery',
	async (kind, revoked) => {
		const { credentials, grants, vault, audit } = fixture();
		const target = { ecosystem: 'npm', package: 'widget', access: 'write' } as const;
		const context = { stream: defaultStreamName, operation: release.operation };
		const grant = {
			ownerId: run.ownerId,
			repositoryId: run.repositoryId,
			repository: run.repository,
			delivery: 'runtime',
			registry: target,
		} as const;
		await Effect.runPromise(Effect.gen(function*() {
			yield* vault.replace('publisher', 'fixture', actor, {
				ecosystem: 'npm',
				packageAccess: 'write',
				packages: ['widget', 'tools'],
			});
			for (const name of ['widget', 'tools', 'unrelated']) {
				yield* grants.putWorkflow({ ...grant, id: name, registry: { ...target, package: name } }, actor);
			}
			if (kind === 'bootstrap') {
				yield* grants.putWorkflow({ ...grant, id: 'bootstrap', bootstrapOnly: context }, actor);
			}
			// A workflow can lose a supporting grant between token selection and the read.
			const read = credentials.sealed.bind(credentials);
			credentials.sealed = (...args) => Effect.gen(function*() {
				credentials.sealed = read;
				yield* vault.revoke(revoked, actor);
				return yield* read(...args);
			});
			const delivery = Effect.gen(function*() {
				if (kind === 'registry') return yield* vault.registry(target, run);
				if (kind === 'automatic') return yield* vault.auth(run, [target]);
				return yield* vault.publication(
					{ manager: 'npm', name: target.package, id: 'pkg:npm/widget' },
					context,
					run,
					kind === 'publication',
					Effect.succeed(true),
				);
			});
			if (revoked === 'unrelated') {
				expect(yield* delivery).toBe('fixture');
				return;
			}
			expect(yield* Effect.flip(delivery)).toMatchObject({ problem: { code: 'forbidden' } });
			expect((yield* audit.recent()).filter(row => row.action === 'credential.reveal')).toEqual([]);
		}));
	},
);

test.each(['workflow', 'release', 'copy', 'setup'] as const)(
	'a %s grant cannot deliver a replacement stored under a vacated name',
	async kind => {
		const { credentials, grants, vault, audit, deliveries } = fixture();
		const writes: string[] = [];
		const writer = {
			write: (_grant: unknown, value: string) =>
				Effect.sync(() => {
					writes.push(value);
				}),
		};
		await Effect.runPromise(Effect.gen(function*() {
			yield* vault.replace('original', 'approved', actor);
			if (kind === 'workflow') yield* grants.putWorkflow(workflow, actor);
			if (kind === 'release') yield* grants.put(release, actor);
			if (kind === 'copy' || kind === 'setup') {
				yield* grants.put({ ...release, delivery: 'repository', secretName: 'RELEASE_TOKEN' }, actor);
				yield* grants.putWorkflow({
					...workflow,
					delivery: 'repository',
					repositoryId: 7,
					repository: release.repository,
					secretName: 'BUILD_TOKEN',
				}, actor);
			}
			// Interleave the admin writes after grant selection and before the ciphertext read.
			const read = credentials.sealed.bind(credentials);
			credentials.sealed = (...args) => Effect.gen(function*() {
				credentials.sealed = read;
				yield* credentials.rename('original', 'moved', 1, actor);
				yield* vault.replace('original', 'unrelated', actor);
				return yield* read(...args);
			});
			const attempt = (alias: string) => Effect.gen(function*() {
				if (kind === 'setup') {
					return yield* vault.setupCargoToken(run.repositoryId, release.workflow, ['RELEASE_TOKEN']);
				}
				if (kind === 'copy') return yield* vault.deliverSecrets(alias, writer, actor);
				if (kind === 'release') return yield* vault.runtime(alias, release.operation, run);
				return yield* vault.workflow([alias], run);
			});
			expect(yield* Effect.flip(attempt('original'))).toMatchObject({ problem: { code: 'forbidden' } });
			expect((yield* audit.recent()).filter(row => row.action === 'credential.reveal')).toEqual([]);
			expect(writes).toEqual([]);
			expect(yield* deliveries.list()).toEqual([]);
			const result = yield* attempt('moved');
			if (kind === 'copy') expect(writes).toEqual(['approved', 'approved']);
			else expect(result).toEqual(kind === 'workflow' ? { moved: 'approved' } : 'approved');
		}));
	},
);
