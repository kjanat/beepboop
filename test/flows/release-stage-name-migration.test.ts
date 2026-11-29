import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { migrationFiles, TestD1 } from '@root/test/support/d1.ts';
import { durableObjectState, MemoryStorage } from '@root/test/support/do-storage.ts';
import { executionIdOf } from '@root/test/support/execution-ids.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { canonicalConfiguration } from '@/domain/configuration/canonical.ts';
import { resolveConfiguration } from '@/domain/configuration/presets.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { storedDocumentWithReleaseStageName } from '@/persistence/codecs/release-stage-name.ts';
import {
	migrateStoredExecutionsToReleaseStageName,
	releaseStageNameMigrationMarkerKey,
} from '@/persistence/durable/release-stage-name.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { executionTriggerKey, parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import { executionId } from '@/release/domain/identity-keys.ts';
import { AutomationCoordinator } from '@/server/durable/automation-coordinator.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const releaseStageMigration = '0022_release_stage_name.sql';
const migrationsBeforeReleaseStageMigration = migrationFiles().filter(file => file < releaseStageMigration);

function storedStreamBeforeRename() {
	return {
		required: ['pkg:npm/widget', 'refs:promote'],
		versioning: 'workspace',
		concurrency: 'queue',
		prepare: { version: 'manual' },
		promote: {
			approval: 'required',
			workflow: { file: 'publish.yml', inputs: { beepboop_operation: 'promote' }, required: true },
		},
		workflows: {
			release: { file: 'release.yml', mode: 'observe', inputs: {}, required: true, needs: ['promote'] },
			mirror: {
				file: 'mirror.yml',
				inputs: {},
				required: true,
				needs: ['release', 'promote'],
				publications: ['refs:release'],
				artifactInputs: [{ operation: 'promote', output: 'bin' }],
			},
		},
		credentials: [],
		channels: { stable: 'latest', prerelease: 'next' },
	};
}

function storedStreamAfterRename() {
	return {
		required: ['pkg:npm/widget', 'refs:release'],
		versioning: 'workspace',
		concurrency: 'queue',
		prepare: { version: 'manual' },
		release: {
			approval: 'required',
			workflow: { file: 'publish.yml', inputs: { beepboop_operation: 'promote' }, required: true },
		},
		workflows: {
			'observe-release': { file: 'release.yml', mode: 'observe', inputs: {}, required: true, needs: ['release'] },
			mirror: {
				file: 'mirror.yml',
				inputs: {},
				required: true,
				needs: ['observe-release', 'release'],
				publications: ['refs:observe-release'],
				artifactInputs: [{ operation: 'release', output: 'bin' }],
			},
		},
		credentials: [],
		channels: { stable: 'latest', prerelease: 'next' },
	};
}

function storedConfiguration(stream: Record<string, unknown>, operation: string) {
	return {
		extends: [],
		managers: ['npm'],
		subscriptions: [{ id: 'follow', event: 'release', source: 'octo/upstream', stream: 'main', operation }],
		streams: { main: stream },
	};
}

function storedExecution(stage: 'before' | 'after') {
	const before = stage === 'before';
	const operation = before ? 'promote' : 'release';
	return {
		id: 'stage-execution',
		repositoryId: 1,
		repository: 'octo/widget',
		stream: 'main',
		version: '1.0.0',
		configurationSha: 'configuration',
		sourceSha: 'source',
		trigger: parseExecutionTrigger('release:1'),
		configuration: storedConfiguration(before ? storedStreamBeforeRename() : storedStreamAfterRename(), operation),
		operation,
		presetShas: {},
		dependencies: [],
		attempts: 1,
		workflow: {
			file: 'publish.yml',
			ref: 'main',
			inputs: { beepboop_operation: 'promote' },
			publications: ['pkg:npm/widget'],
			required: true,
		},
		publications: [{
			id: before ? 'refs:promote' : 'refs:release',
			manager: 'workflow',
			name: 'octo/widget',
			version: '1.0.0',
			outcome: 'succeeded',
			required: true,
		}],
		artifacts: [],
		createdAt: 1,
		updatedAt: 1,
		state: 'succeeded',
	};
}

function storedSetup(stage: 'before' | 'after') {
	const before = stage === 'before';
	return {
		choices: {
			streams: [{
				name: 'main',
				packages: ['pkg:npm/widget'],
				versioning: 'workspace',
				required: ['pkg:npm/widget'],
				[before ? 'promote' : 'release']: { file: 'publish.yml' },
				observe: [{ name: before ? 'release' : 'observe-release', file: 'release.yml', publications: [] }],
				operations: [{
					name: 'mirror',
					file: 'mirror.yml',
					needs: before ? ['release', 'promote'] : ['observe-release', 'release'],
				}],
			}],
		},
		options: [{ kind: 'workflow', stream: 'main', operation: before ? 'promote' : 'release', file: 'publish.yml' }],
	};
}

function storedRepository(stage: 'before' | 'after') {
	const before = stage === 'before';
	return {
		id: 1,
		name: 'octo/widget',
		configuration: storedConfiguration(
			before ? storedStreamBeforeRename() : storedStreamAfterRename(),
			before ? 'promote' : 'release',
		),
	};
}

test('the D1 migration renames the release stage in stored documents and audit actions', async () => {
	const db = new TestD1(migrationsBeforeReleaseStageMigration);
	await db.batch([
		db.prepare("INSERT INTO release_events(id,document,created_at) VALUES('release:1','{}',1)"),
		db.prepare('INSERT INTO repositories(id,name,document,updated_at) VALUES(1,?,?,1)').bind(
			'octo/widget',
			JSON.stringify(storedRepository('before')),
		),
		db.prepare("INSERT INTO executions(id,repository_id,state,document,updated_at) VALUES('stage-execution',1,?,?,1)")
			.bind('succeeded', JSON.stringify(storedExecution('before'))),
		db.prepare('INSERT INTO onboarding(repository_id,document) VALUES(1,?)').bind(
			JSON.stringify(storedSetup('before')),
		),
		db.prepare(
			"INSERT INTO subscription_deliveries(id,event_id,repository_id,document,state,updated_at) VALUES('delivery',?,1,?,'pending',1)",
		).bind('release:1', JSON.stringify({ id: 'delivery', execution: storedExecution('before') })),
		db.prepare(
			"INSERT INTO audit(id,actor,action,target,created_at) VALUES('approve','admin','promotion.approve','x',1)",
		),
		db.prepare(
			"INSERT INTO audit(id,actor,action,target,created_at) VALUES('skip','admin','promotion.checks.skip','x',1)",
		),
		db.prepare("INSERT INTO audit(id,actor,action,target,created_at) VALUES('push','admin','release.push','x',1)"),
	]);
	db.sqlite.run(
		readFileSync(join(import.meta.dir, '../../packages/persistence/migrations', releaseStageMigration), 'utf8'),
	);

	const document = (table: string) =>
		JSON.parse(String(db.sqlite.query<{ document: string }, []>(`SELECT document FROM ${table}`).get()?.document));
	expect(document('repositories')).toEqual(storedRepository('after'));
	expect(document('executions')).toEqual(storedExecution('after'));
	expect(document('onboarding')).toEqual(storedSetup('after'));
	expect(document('subscription_deliveries')).toEqual({ id: 'delivery', execution: storedExecution('after') });
	expect(db.sqlite.query('SELECT action FROM audit ORDER BY id').all()).toEqual([
		{ action: 'release.publish' },
		{ action: 'release.push' },
		{ action: 'release.checks.skip' },
	]);
	expect(decodeExecutionV1(document('executions')).operation).toBe('release');
});

test('the durable object rewrite and the D1 migration rename stored documents the same way', () => {
	for (const stage of [storedRepository, storedExecution, storedSetup]) {
		expect(storedDocumentWithReleaseStageName(stage('before'))).toEqual(stage('after'));
	}
});

test('the coordinator rewrites stored executions once before it reads them', async () => {
	const storage = new MemoryStorage();
	await migrateStoredExecutionsToReleaseStageName(storage, Keys.execution.prefix);
	expect(await storage.get(releaseStageNameMigrationMarkerKey)).toBeUndefined();
	await storage.put(Keys.execution.prefix + 'stage-execution', storedExecution('before'));
	await storage.put(Keys.execution.prefix + 'current', storedExecution('after'));
	await migrateStoredExecutionsToReleaseStageName(storage, Keys.execution.prefix);
	expect(await storage.get(Keys.execution.prefix + 'stage-execution')).toEqual(storedExecution('after'));
	expect(await storage.get(Keys.execution.prefix + 'current')).toEqual(storedExecution('after'));
	await storage.put(Keys.execution.prefix + 'later', storedExecution('before'));
	await migrateStoredExecutionsToReleaseStageName(storage, Keys.execution.prefix);
	expect(await storage.get(Keys.execution.prefix + 'later')).toEqual(storedExecution('before'));

	const coordinated = world.storage('AutomationCoordinator:release-stage');
	await coordinated.put(Keys.execution.prefix + 'stage-execution', storedExecution('before'));
	const coordinator = new AutomationCoordinator(
		durableObjectState('release-stage', coordinated),
		world.env,
		world.application,
	);
	try {
		while (await coordinated.get(releaseStageNameMigrationMarkerKey) !== true) await Bun.sleep(0);
		expect((await coordinator.execution(executionIdOf('stage-execution')))?.operation).toBe('release');
	} finally {
		await AutomationCoordinator.dispose(coordinator);
	}
});

test('execution and plan identities of the release stage keep the hashes of stored executions', async () => {
	const hashed = (operation: string): Promise<string> =>
		Effect.runPromise(executionId(1, defaultStreamName, operation, parseExecutionTrigger('release:1')));
	const stored = (operation: string) => sha256Hex(JSON.stringify([1, 'main', operation, 'release:1']));
	expect(await hashed('release')).toBe(await stored('promote'));
	expect(await hashed('observe-release')).toBe(await stored('release'));
	expect(await hashed('release#pkg:npm/widget')).toBe(await stored('promote#pkg:npm/widget'));
	expect(await hashed('promote')).not.toBe(await hashed('release'));
	expect(await hashed('mirror')).toBe(await stored('mirror'));
});

test('a configuration file or pinned preset with the previous release stage name still resolves', async () => {
	const file = {
		extends: ['github>octo/presets:release#' + 'a'.repeat(40)],
		streams: {
			main: {
				packages: ['pkg:npm/widget'],
				workflows: {
					release: { file: 'release.yml', mode: 'observe', needs: ['promote'] },
					mirror: { file: 'mirror.yml', needs: ['release'] },
				},
			},
		},
	};
	const preset = {
		streams: { main: { promote: { publishWhen: 'version-pr-merged', workflow: { file: 'publish.yml' } } } },
	};
	const { configuration } = await Effect.runPromise(
		resolveConfiguration(file, () => Effect.succeed({ value: preset, sha: 'b'.repeat(40) })),
	);
	const stream = configuration.streams[defaultStreamName];
	expect([stream?.release.publishWhen, stream?.release.workflow?.file]).toEqual(['version-pr-merged', 'publish.yml']);
	expect(Object.keys(stream?.workflows ?? {})).toEqual(['observe-release', 'mirror']);
	expect([stream?.workflows['observe-release']?.needs, stream?.workflows.mirror?.needs]).toEqual([
		['release'],
		['observe-release'],
	]);

	const userWorkflowNamedPromote = {
		streams: {
			main: { workflows: { promote: { file: 'promote.yml' }, mirror: { file: 'mirror.yml', needs: ['promote'] } } },
		},
	};
	expect(canonicalConfiguration(userWorkflowNamedPromote, [])).toEqual(userWorkflowNamedPromote);
	expect(canonicalConfiguration({ streams: { main: { promote: { publishWhen: 'version-pr-merged' } } } }, []))
		.toEqual({ streams: { main: { release: { publishWhen: 'version-pr-merged' } } } });
});
