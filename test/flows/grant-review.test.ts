import { expect, test } from 'bun:test';
import { publishWorkflow } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, epoch } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { Automation } from '@/automation/service.ts';
import { requestGrant } from '@/credentials/grant.ts';
import { beepboopActor } from '@/domain/audit.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { createExecution, inState } from '@/release/domain/execution/execution.ts';
import { parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import { reviewGrants } from '@/server/scheduled/grants.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const day = 86_400_000;
const alias = 'crates-io';
const names = ['widget', 'helper'];
const packages = names.map(name => `pkg:cargo/${name}`);

async function setup(bootstrap: boolean) {
	const repository = world.github.create('octo/widget', {
		'Cargo.toml': `\
[workspace]
members = ["widget", "helper"]
`,
		...Object.fromEntries(
			names.map(name => [
				`${name}/Cargo.toml`,
				`\
[package]
name = "${name}"
version = "1.0.0"
`,
			]),
		),
		'.github/workflows/publish.yml': publishWorkflow,
		'.github/beepboop.json': JSON.stringify({
			managers: ['cargo', 'workflow'],
			streams: {
				main: { packages, release: { workflow: { file: 'publish.yml', publications: packages } } },
			},
		}),
	});
	return world.run(Effect.gen(function*() {
		const service = yield* Automation;
		const ready = yield* requireReady(yield* service.catalog.refresh(repository.name, repository.id));
		yield* service.vault().replace(alias, 'fixture', beepboopActor);
		const grant = {
			delivery: 'runtime',
			alias,
			operation: 'release',
			workflow: 'publish.yml',
			ref: 'refs/heads/master',
		};
		yield* service.vault().grant(
			yield* requestGrant({
				...grant,
				id: 'target',
				repository: repository.name,
				repositoryId: repository.id,
				...(bootstrap ? { bootstrap: { manager: 'cargo', stream: 'main', packages } } : {}),
			}),
			beepboopActor,
		);
		yield* service.vault().grant(
			yield* requestGrant({
				...grant,
				id: 'other',
				repository: 'octo/other',
				repositoryId: repository.id + 1,
			}),
			beepboopActor,
		);
		for (const [index, name] of names.entries()) {
			const version = `1.0.${index}`;
			const execution = yield* createExecution(ready, {
				stream: defaultStreamName,
				operation: 'release',
				trigger: parseExecutionTrigger(`release-${name}`),
				sourceSha: world.github.head(repository),
				version,
			});
			yield* service.coordinators.enqueue(
				repository.id,
				inState({
					...execution,
					runId: index + 10,
					publications: [{
						id: `pkg:cargo/${name}`,
						manager: 'cargo',
						name,
						version,
						required: true,
						outcome: 'succeeded',
					}],
				}, 'succeeded'),
			);
		}
		return ready;
	}));
}
function registry(failHelper: boolean, firstRun = 10) {
	world.network.serve('crates.io', request => {
		const name = new URL(request.url).pathname.split('/').at(-2) ?? '';
		if (name === 'helper' && failHelper) return new Response(null, { status: 503 });
		const index = names.indexOf(name);
		return Response.json({
			version: {
				crate: name,
				num: `1.0.${index}`,
				checksum: 'abcd',
				yanked: false,
				trustpub_data: { provider: 'github', repository: 'octo/widget', run_id: String(firstRun + index) },
			},
		});
	});
}

test('retire a bootstrap grant only after every covered package has trusted publishing evidence', async () => {
	const ready = await setup(true);
	registry(true);
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* reviewGrants(service, ready, epoch);
		expect(yield* service.grants.has('target')).toBe(true);
		registry(false);
		yield* reviewGrants(service, ready, epoch + 1);
		expect(yield* service.grants.has('target')).toBe(true);
		yield* reviewGrants(service, ready, epoch + day);
		expect(yield* service.grants.has('target')).toBe(false);
		expect(yield* service.grants.has('other')).toBe(true);
		expect(yield* service.credentials.activeVersion(alias)).toBe(1);
		expect((yield* service.store.activity()).filter(event => event.action === 'grant.revoke')).toHaveLength(1);
	}));
});

test('record one review notice for a permanent grant and leave the grant in place', async () => {
	const ready = await setup(false);
	registry(false);
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* Effect.all([reviewGrants(service, ready, epoch), reviewGrants(service, ready, epoch)], { concurrency: 2 });
		yield* reviewGrants(service, ready, epoch + day);
		expect(yield* service.grants.has('target')).toBe(true);
		const notices = (yield* service.store.activity()).filter(event => event.action === 'grant.review');
		expect(notices).toHaveLength(1);
		expect(notices[0]?.target).toContain('trusted publishing verified');
	}));
});

test('flag stale runtime bindings independently of the alias without revoking them', async () => {
	const ready = await setup(false);
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		const [grant] = yield* service.grants.list({ repositoryId: ready.id });
		if (!grant) throw new Error('Missing fixture grant');
		yield* service.vault().grant({ ...grant, id: 'stale', alias: 'custom', workflow: 'old.yml' }, beepboopActor);
		yield* reviewGrants(service, ready, epoch);
		expect(yield* service.grants.has('stale')).toBe(true);
		const notices = (yield* service.store.activity()).filter(event => event.action === 'grant.review');
		expect(notices.some(event => event.target.includes('custom (stale) — no matching credential binding'))).toBe(true);
	}));
});

test('trusted publications still count after more than a page of unrelated successes', async () => {
	const ready = await setup(true);
	registry(false);
	await world.db.prepare(`\

\t\tWITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i<201),
\t\tsample AS (SELECT * FROM executions WHERE repository_id=? LIMIT 1)
\t\tINSERT INTO executions(id,repository_id,state,document,updated_at,revision,state_version,state_revision)
\t\tSELECT 'later-'||i, repository_id,state,
\t\t\tjson_set(document,'$.id','later-'||i,'$.createdAt',json_extract(document,'$.createdAt')+i,'$.publications',json_array()),
\t\t\tupdated_at+i, revision,state_version,state_revision FROM sample,n
\t`).bind(ready.id).run();
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		const recent = yield* service.store.filteredExecutions({ repository: ready.name, states: ['succeeded'] });
		expect(recent).toHaveLength(200);
		expect(recent.every(run => run.publications.length === 0)).toBe(true);
		yield* reviewGrants(service, ready, epoch);
		expect(yield* service.grants.has('target')).toBe(false);
	}));
});

test('reusing a trusted package in another run preserves the original publishing evidence', async () => {
	const ready = await setup(true);
	registry(false);
	await world.db.prepare(`\

\t\tINSERT INTO executions(id,repository_id,state,document,updated_at,revision,state_version,state_revision)
\t\tSELECT 'reused', repository_id,state,
\t\t\tjson_set(document,'$.id','reused','$.createdAt',json_extract(document,'$.createdAt')+1,'$.runId',200),
\t\t\tupdated_at+1, revision,state_version,state_revision FROM executions WHERE repository_id=? LIMIT 1
\t`).bind(ready.id).run();
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* reviewGrants(service, ready, epoch);
		expect(yield* service.grants.has('target')).toBe(false);
	}));
});

test('a publisher run outside the recorded executions cannot retire a grant', async () => {
	const ready = await setup(true);
	registry(false, 500);
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* reviewGrants(service, ready, epoch);
		expect(yield* service.grants.has('target')).toBe(true);
	}));
});

test('a newer run from a different ref cannot hide matching trusted publication evidence', async () => {
	const ready = await setup(true);
	registry(false);
	await world.db.prepare(`\

 INSERT INTO executions(id,repository_id,state,document,updated_at,revision,state_version,state_revision)
 SELECT 'other-ref',repository_id,state,
 json_set(document,'$.id','other-ref','$.createdAt',json_extract(document,'$.createdAt')+1,'$.workflow.ref','release'),
 updated_at+1,revision,state_version,state_revision FROM executions WHERE repository_id=? LIMIT 1
 `).bind(ready.id).run();
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* reviewGrants(service, ready, epoch);
		expect(yield* service.grants.has('target')).toBe(false);
	}));
});

test('an audit write failure leaves the bootstrap grant available for the next sweep', async () => {
	const ready = await setup(true);
	registry(false);
	world.db.sqlite.run(
		"CREATE TRIGGER fail_revoke BEFORE INSERT ON audit WHEN NEW.action='grant.revoke' BEGIN SELECT RAISE(ABORT,'audit unavailable'); END",
	);
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* Effect.flip(reviewGrants(service, ready, epoch));
		expect(yield* service.grants.has('target')).toBe(true);
		world.db.sqlite.run('DROP TRIGGER fail_revoke');
		yield* reviewGrants(service, ready, epoch + 1);
		expect(yield* service.grants.has('target')).toBe(false);
		expect((yield* service.store.activity()).filter(event => event.action === 'grant.revoke')).toHaveLength(1);
	}));
});

test('a later skipped optional publication cannot hide a successful publication on the same ref', async () => {
	const ready = await setup(true);
	registry(false);
	await world.db.prepare(`\

\t\tINSERT INTO executions(id,repository_id,state,document,updated_at,revision,state_version,state_revision)
\t\tSELECT 'optional',repository_id,state,
\t\t\tjson_set(document,'$.id','optional','$.createdAt',json_extract(document,'$.createdAt')+1,
\t\t\t\t'$.runId',200,'$.publications[0].required',json('false'),'$.publications[0].outcome','skipped'),
\t\t\tupdated_at+1,revision,state_version,state_revision FROM executions WHERE repository_id=? LIMIT 1
\t`).bind(ready.id).run();
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* reviewGrants(service, ready, epoch);
		expect(yield* service.grants.has('target')).toBe(false);
	}));
});

test('a stale bootstrap scope prompts review once and still retires after restoration and verification', async () => {
	const ready = await setup(true);
	const stale = {
		...ready,
		inventory: { ...ready.inventory, packages: ready.inventory.packages.filter(pkg => pkg.name !== 'helper') },
	};
	registry(false);
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		yield* reviewGrants(service, stale, epoch);
		yield* reviewGrants(service, stale, epoch + day);
		expect(yield* service.grants.has('target')).toBe(true);
		const notices = (yield* service.store.activity()).filter(event => event.action === 'grant.review');
		expect(notices).toHaveLength(1);
		expect(notices[0]?.target).toContain('Review temporary access');
		yield* reviewGrants(service, ready, epoch + day * 2);
		expect(yield* service.grants.has('target')).toBe(false);
	}));
});

test('the sweep distinguishes unavailable, invalid and missing configuration for temporary grants', async () => {
	const ready = await setup(true);
	const repository = world.github.repository(ready.name);
	const tick = () => world.run(Automation.use(service => service.scheduled));
	let unavailable = true;
	world.network.serve(
		'api.github.com',
		request => unavailable ? new Response(null, { status: 503 }) : world.github.handle(request),
	);
	await tick();
	unavailable = false;
	world.github.push(repository, { '.github/beepboop.json': '{' }, 'Break configuration');
	await tick();
	world.github.push(repository, { '.github/beepboop.json': null }, 'Remove configuration');
	await tick();
	await tick();
	await world.run(Effect.gen(function*() {
		const service = yield* Automation;
		expect(yield* service.grants.has('target')).toBe(true);
		const notices = (yield* service.store.activity()).filter(event => event.action === 'grant.review');
		expect(notices).toHaveLength(3);
		for (const reason of ['could not inspect', 'is invalid', 'is unconfigured']) {
			expect(notices.some(event => event.target.includes('(target)') && event.target.includes(reason))).toBe(true);
		}
	}));
});
