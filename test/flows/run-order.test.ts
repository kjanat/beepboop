import { beforeEach, expect, test } from 'bun:test';
import { savedClient } from '@root/test/support/cli.ts';
import { discoveredWidget } from '@root/test/support/client.ts';
import type { Query } from '@root/test/support/d1.ts';
import { eachDirectory } from '@root/test/support/directories.ts';
import { executionIdOf } from '@root/test/support/execution-ids.ts';
import { one } from '@root/test/support/lists.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Schema } from 'effect';
import { ProjectionBackfill } from '@/automation/projection-backfill.ts';
import { Store } from '@/automation/store.ts';
import type { Client } from '@/cli/client/api.ts';
import type { executionFilter, InputOf } from '@/contract/routes.ts';
import { routes } from '@/contract/routes.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import type { Encoded } from '@/kernel/schema/structs.ts';
import { decodeSync, mutableRecord, mutableStruct } from '@/kernel/schema/structs.ts';
import { loaders } from '@/server/loaders.ts';
import { runsPage } from '@/server/views/executions.ts';
import { overview } from '@/server/views/overview.ts';

let world: World, directory: string, client: Client, token: string;
eachWorld(created => {
	world = created;
});
eachDirectory('beepboop-order-', created => {
	directory = created;
});
beforeEach(async () => {
	({ client, token } = await savedClient(world, directory));
});

type Row = [id: string, state: string, createdAt: number, updatedAt: number, changes?: Record<string, unknown>];
const insertRow = () =>
	world.db.prepare('INSERT INTO executions(id,repository_id,state,document,updated_at) VALUES(?,?,?,?,?)');

async function seed(rows: Row[], { legacy = false } = {}) {
	const repository = await discoveredWidget(world, token);
	const request: InputOf<typeof routes.releasesPlan> = {
		repositoryId: repository.id,
		stream: 'main',
		version: { bump: 'patch' },
	};
	const plan = await Effect.runPromise(client.call(routes.releasesPlan, request));
	const prepared = await Effect.runPromise(
		client.call(routes.releasesPrepare, { ...request, sourceSha: plan.sourceSha, planId: plan.planId }),
	);
	const row = decodeSync(
		mutableStruct({ document: Schema.String }),
		await world.db.prepare('DELETE FROM executions WHERE id=? RETURNING document').bind(prepared.id).first(),
	);
	const document = decodeSync(mutableRecord(Schema.String, Schema.Unknown), JSON.parse(row.document));
	if (legacy) {
		delete document.approvedAt;
		delete document.runId;
	}
	const statement = insertRow();
	const insert = async (rows: Row[]) => {
		await world.db.batch(rows.map(([id, state, createdAt, updatedAt, changes]) => {
			const stored = JSON.stringify({ ...document, id, state, createdAt, updatedAt, ...changes });
			return statement.bind(id, repository.id, state, stored, updatedAt);
		}));
		await Effect.runPromise(new ProjectionBackfill(world.db).drain());
	};
	await insert(rows);
	return { repositoryId: repository.id, insert };
}

const recent = (count: number, state: string, changes?: Row[4]) =>
	Array.from({ length: count }, (_, i): Row => [`${state}-${i}`, state, 10 + i, 100 + i, changes]);

async function stored() {
	const rows = await Effect.runPromise(new Store(world.db).readExecutions());
	return rows.map(entry => entry.kind === 'readable' ? entry.value.id : `unreadable:${entry.id}`);
}

const listed = (input: Encoded<typeof executionFilter>) =>
	Effect.runPromise(client.call(routes.executionsList, input)).then((rows): string[] => rows.map(entry => entry.id));

async function firstPage(first: string, second: string) {
	const page = await listed({});
	expect(page).toHaveLength(200);
	expect(page.slice(0, 2)).toEqual([first, second]);
	expect(await listed({ stream: 'main', limit: 1 })).toEqual([first]);
	expect(await stored()).toEqual(page);
	return page;
}

test('an old execution cancelled after a newer execution started is listed below it', async () => {
	const { repositoryId } = await seed([
		['old-cancelled', 'cancelled', 1_000, 9_000],
		['new-running', 'running', 2_000, 3_000],
		['newest-failed', 'failed', 3_000, 4_000],
		['new-pending', 'pending', 2_500, 2_500],
	]);
	const expected = ['new-pending', 'new-running', 'newest-failed', 'old-cancelled'];
	expect(await listed({})).toEqual(expected);
	expect(await listed({ stream: 'main' })).toEqual(expected);
	expect(await listed({ repository: 'octo/widget' })).toEqual(expected);
	expect(await listed({ stream: 'main', limit: 2 })).toEqual(expected.slice(0, 2));
	expect(await listed({ states: 'cancelled,running' })).toEqual(['new-running', 'old-cancelled']);
	expect(await stored()).toEqual(expected);
	const scoped = await Effect.runPromise(new Store(world.db).executions(repositoryId));
	expect(scoped.map(entry => entry.id)).toEqual<string[]>(expected);
});

test('unfinished executions rank ahead of recently touched finished executions before the 200 row limit', async () => {
	await seed([['long-running', 'running', 1, 1], ...recent(205, 'succeeded')]);
	await firstPage('long-running', 'succeeded-204');
	expect(await listed({ stream: 'main', states: 'succeeded', limit: 1 })).toEqual(['succeeded-204']);
});

const stuck = { operation: 'prepare', attempts: 1 };
const blocked: Row[] = [
	['legacy-awaiting', 'blocked', 5, 5, { operation: 'release', attempts: 0 }],
	['legacy-stuck', 'blocked', 6, 6, stuck],
];

test('legacy blocked rows rank by their decoded state before the 200 row limit', async () => {
	await seed([...blocked, ...recent(205, 'succeeded')], { legacy: true });
	expect(await firstPage('legacy-awaiting', 'succeeded-204')).not.toContain('legacy-stuck');
});

test('blocked executions that stay blocked do not push an older pending execution out of the 200 row limit', async () => {
	await seed([['older-pending', 'pending', 1, 1], ...recent(201, 'blocked', stuck)], { legacy: true });
	await firstPage('older-pending', 'blocked-200');
	expect(await listed({ states: 'pending,blocked', limit: 2 })).toEqual(['older-pending', 'blocked-200']);
});

test('a malformed stored document stays an unreadable row and does not break ordering or filters', async () => {
	const { repositoryId } = await seed([
		['old-cancelled', 'cancelled', 1_000, 9_000],
		['new-running', 'running', 2_000, 3_000],
	]);
	await insertRow().bind('malformed', repositoryId, 'running', '{not json', 10_000).run();
	expect(await stored()).toEqual(['new-running', 'old-cancelled', 'unreadable:malformed']);
	expect(await listed({ stream: 'main' })).toEqual(['new-running', 'old-cancelled']);
});

test('a malformed branch target stays unreadable without preventing other attempts from loading', async () => {
	await seed([
		['bad-target', 'failed', 1, 1, {
			trigger: { kind: 'observed', runId: 1 },
			version: undefined,
			manifestTargets: [{ id: 'pkg:bad', version: '1.0.0' }],
		}],
		['still-running', 'running', 2, 2],
	]);
	const { executions } = await world.run(loaders.executions({ env: world.env, actor: 'admin', query: {} }));
	expect(executions.readable.map(run => run.id)).toEqual([executionIdOf('still-running')]);
	expect(executions.unreadable).toMatchObject([{
		id: 'bad-target',
		error: expect.stringContaining('manifestTargets'),
	}]);
});

test('a corrupt blocked row outside the requested page does not fail a limited list', async () => {
	const { repositoryId } = await seed([['new-running', 'running', 2_000, 3_000]]);
	const statement = insertRow();
	await world.db.batch([
		statement.bind('blocked-garbage', repositoryId, 'blocked', '{not json', 1),
		statement.bind('blocked-invalid', repositoryId, 'blocked', '{}', 2),
	]);
	expect(await listed({ limit: 1 })).toEqual(['new-running']);
	expect(await listed({ limit: 1, states: 'running,blocked' })).toEqual(['new-running']);
});

test('executions that tie on state and creation time keep the same order inside and after the 200 row limit', async () => {
	await seed([['a', 'pending', 1, 10], ['z', 'pending', 1, 20], ...recent(199, 'pending')]);
	const everything = await listed({});
	expect(everything).toHaveLength(200);
	expect(everything.at(-1)).toBe('a');
	expect(everything).not.toContain('z');
	expect(await listed({ stream: 'main' })).toEqual(everything);
});

test('a newer failed run outside the page retires only late observations of the same workflow file', async () => {
	const observed = (runId: number, file: string) => ({
		operation: 'ci',
		preparation: undefined,
		version: undefined,
		workflow: { mode: 'observe', ref: 'main', file },
		trigger: { kind: 'observed', runId },
		runId,
		runCreatedAt: runId,
	});
	await seed([
		...Array.from({ length: 198 }, (_, i): Row => [`running-${i}`, 'running', 1, 1]),
		['retry', 'failed', 30, 30, observed(13, 'ci.yml')],
		['late', 'failed', 31, 31, observed(11, 'ci.yml')],
		['other', 'failed', 32, 32, observed(12, 'docs.yml')],
	]);
	const context = { env: world.env, actor: 'admin', query: {} };
	const runs = await world.run(loaders.executions(context));
	expect(runs.executions.readable.slice(198).map(run => run.id)).toEqual<string[]>(['other', 'late']);
	const page = runsPage(runs);
	const home = overview(await world.run(loaders.overview(context)), 32);
	const outstanding = [executionIdOf('other')];
	expect({
		history: page.history.map(card => card.execution.id),
		needing: page.releases.flatMap(({ release }) => release.needing),
		waiting: home.waiting.map(run => run.id),
	}).toEqual({ history: [executionIdOf('late')], needing: outstanding, waiting: outstanding });
});

test('a later GitHub run dates a legacy observation even when a managed run started last', async () => {
	const workflow = { mode: 'observe', ref: 'main', file: 'ci.yml' };
	const ci = { operation: 'ci', version: '1.0.0', preparation: undefined, workflow };
	await seed([
		...Array.from({ length: 199 }, (_, i): Row => [`queued-${i}`, 'pending', 1, 1]),
		['legacy', 'failed', 100, 100, { ...ci, trigger: undefined, eventId: 'observed:9' }],
		['observed', 'succeeded', 3, 3, { ...ci, trigger: { kind: 'observed', runId: 10 }, runCreatedAt: 3 }],
		['managed', 'succeeded', 5, 5, { ...ci, trigger: { kind: 'schedule', tick: 5 } }],
	]);
	const waiting = async () => {
		const data = await world.run(loaders.overview({ env: world.env, actor: 'admin', query: {} }));
		return overview(data, 100).waiting.map(run => run.id);
	};
	expect(await waiting(), 'The older GitHub run cannot be newer than run 10').toEqual([]);
	// A Worker deployed before the attempt index still writes a valid state projection.
	await world.db.prepare(`UPDATE executions SET revision=2, state_revision=2, state_version=1,
		document=json_set(document,'$.workflow.file','docs.yml') WHERE id='observed'`).run();
	expect(await waiting(), 'Evidence for another workflow must stop affecting ci.yml').toEqual([
		executionIdOf('legacy'),
	]);
});

test('a late legacy publication cannot approve newer work when both GitHub runs are off-page', async () => {
	const release = { operation: 'release', version: '1.0.0', preparation: undefined };
	const { insert } = await seed([
		['approval', 'awaiting-approval', 5, 5, { ...release, trigger: { kind: 'schedule', tick: 5 } }],
		['anchor', 'failed', 3, 3, { ...release, trigger: { kind: 'observed', runId: 10 }, runCreatedAt: 3 }],
		['late', 'succeeded', 100, 100, {
			...release,
			trigger: { kind: 'observed', runId: 9 },
			publications: [{
				id: 'pkg:npm/widget',
				manager: 'npm',
				name: 'widget',
				version: '1.0.0',
				required: true,
				outcome: 'succeeded',
			}],
		}],
	]);
	const approvals = async () => {
		const data = await world.run(loaders.executions({ env: world.env, actor: 'admin', query: {} }));
		return runsPage(data).releases.flatMap(({ release }) =>
			release.executions.filter(run => run.state === 'awaiting-approval').map(run => run.id)
		);
	};
	expect(await approvals()).toEqual([executionIdOf('approval')]);
	await insert(Array.from({ length: 199 }, (_, i): Row => [`queued-${i}`, 'pending', 1, 1, { version: '2.0.0' }]));
	expect(await approvals(), 'GitHub run 9 already existed when run 10 started before approval')
		.toEqual([executionIdOf('approval')]);
});

test('the releases page still receives a fresh succeeded execution when 200 unfinished executions exist', async () => {
	await seed([['done', 'succeeded', 1, 1], ...recent(200, 'running')]);
	const data = await world.run(loaders.releases({ env: world.env, actor: 'admin', query: {} }));
	expect(data.executions.map(entry => entry.id)).toEqual<string[]>(['done']);
});

test('the prepare page parses its repository ID and stream from the query', async () => {
	const prepare = (query: Record<string, string>) =>
		world.run(loaders.releases({ env: world.env, actor: 'admin', query }));
	const chosen = await prepare({ repository: '42', stream: 'main' });
	expect([chosen.selectedRepositoryId, chosen.selectedStreamName]).toEqual([42, defaultStreamName]);
	const malformed = await prepare({ repository: 'octo/widget', stream: 'main' });
	expect([malformed.selectedRepositoryId, malformed.selectedStreamName]).toEqual([undefined, undefined]);
	const invalidStream = await prepare({ repository: '42', stream: 'Main Stream' });
	expect([invalidStream.selectedRepositoryId, invalidStream.selectedStreamName]).toEqual([undefined, undefined]);
	const repositories = await world.run(
		loaders.repositories({ env: world.env, actor: 'admin', query: { repository: 'octo/widget' } }),
	);
	expect(repositories.selectedRepositoryName).toBe('octo/widget');
});

function queryPlan({ sql, values }: Query) {
	return world.db.sqlite.prepare(`EXPLAIN QUERY PLAN ${sql}`).all(...values).map(step =>
		String(Reflect.get(step ?? {}, 'detail'))
	);
}

test('the execution list reads executions in index order and caps the blocked rows that stay blocked', async () => {
	await seed([...blocked, ['new-running', 'running', 7, 7]], { legacy: true });
	world.db.reset();
	expect(await listed({})).toEqual(['new-running', 'legacy-awaiting', 'legacy-stuck']);
	const query = one(world.db.queries.filter(query => /FROM executions .*ORDER BY/s.test(query.sql)), 'list query');
	expect(queryPlan(query)).toEqual(['SCAN executions USING INDEX executions_listed']);
	expect(query.sql).toContain('LIMIT ?');
	world.db.reset();
	await listed({});
	expect(world.db.queries.filter(query => query.sql.startsWith('UPDATE executions'))).toEqual([]);
});

test('a short ID is found by an index search on the execution ID', async () => {
	const { repositoryId } = await seed([['abcdef0123456789', 'running', 1, 1], ['abcdef01ffffffff', 'running', 2, 2]]);
	const store = new Store(world.db);
	expect(await Effect.runPromise(store.executionsStarting('abcdef012'))).toEqual([
		{ id: executionIdOf('abcdef0123456789'), repositoryId },
	]);
	expect(await Effect.runPromise(store.executionsStarting('abcdef01'))).toHaveLength(2);
	expect(await Effect.runPromise(store.executionsStarting('abcdef02'))).toEqual([]);
	const query = one(world.db.queries.slice(-1), 'prefix query');
	expect(queryPlan(query)).toEqual(['SEARCH executions USING INDEX sqlite_autoindex_executions_1 (id>? AND id<?)']);
});
