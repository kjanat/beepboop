import { expect, test } from 'bun:test';
import { defined } from '@root/test/support/defined.ts';
import { inAnyState } from '@root/test/support/executions.ts';
import { botId, ownerId } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { npmManifest, publishWorkflow, runWorkflow } from '@root/test/support/repositories.ts';
import type { FakeWorkflowRunIdentity, World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { Automation } from '@/automation/service.ts';
import { refPlanSchema, tagObjectId } from '@/domain/refs.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { createExecution } from '@/release/domain/execution/execution.ts';
import { executionId } from '@/release/domain/identity-keys.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const version = '3.0.0', prefix = 'rshellcheck-v', tag = prefix + version;
const alias = 'upstream-0.12.0', promotionJob = 'Promote all stable registry aliases';
const approved = 'd'.repeat(40);

async function fixture(event = 'workflow_dispatch', moving = false) {
	const signatures: string[] = [];
	world.env.SIGNER = {
		identity: async () => ({ publicKey: 'fixture', userId: 'Release Bot <release@example.com>' }),
		sign: async payload => {
			signatures.push(payload);
			return '-----BEGIN PGP SIGNATURE-----\nmock\n-----END PGP SIGNATURE-----\n';
		},
	};
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', version),
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'tools/oracle.json': '{"version":"0.12.0"}',
		'.github/workflows/publish.yml': publishWorkflow,
		'.github/workflows/major.yml': runWorkflow(
			"{ push: { tags: ['rshellcheck-v*'] }, workflow_dispatch: {} }",
			'echo major',
		),
		'.github/workflows/release.yml': runWorkflow(
			"{ push: { tags: ['rshellcheck-v*'] }, workflow_dispatch: {} }",
			'npm publish',
		),
		'.github/beepboop.json': JSON.stringify({
			managers: ['npm', 'workflow', 'github-release'],
			streams: {
				main: {
					packages: ['pkg:npm/widget'],
					release: { workflow: { file: 'publish.yml', refs: { phase: 'version', prefix, signed: true } } },
					workflows: {
						'major-alias': {
							file: 'major.yml',
							mode: 'observe',
							needs: ['release'],
							ref: 'refs/tags/rshellcheck-v*',
							refs: { phase: 'aliases', prefix, promotionJob, aliases: ['major'] },
						},
						'observe-release': {
							file: 'release.yml',
							mode: 'observe',
							needs: ['release'],
							ref: 'refs/tags/rshellcheck-v*',
							publications: ['pkg:github/octo/widget'],
							refs: {
								phase: 'aliases',
								prefix,
								promotionJob,
								aliases: [{
									prefix: 'upstream-',
									metadata: { file: 'tools/oracle.json', key: 'version' },
									kind: 'signed',
								}],
							},
						},
					},
				},
			},
		}),
	});
	const previous = world.github.head(repository);
	if (moving) {
		world.github.recordTag(repository, prefix + '2.9.9', 'a'.repeat(40), previous, true);
		world.github.recordTag(repository, alias, 'b'.repeat(40), previous, true);
		world.github.push(repository, { 'README.md': '# New release' }, 'Prepare a new release');
	}
	const sourceSha = world.github.head(repository);
	const ready = await world.run(
		Automation.use(service =>
			service.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const stream = defaultStreamName;
	const parent = await world.run(
		createExecution(ready, {
			stream,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version },
			sourceSha,
			version,
		}),
	);
	const coordinator = world.coordinators.instance(String(repository.id));
	await coordinator.startupFinished();
	await coordinator.storage.put(Keys.execution.prefix + parent.id, {
		...inAnyState(parent, 'succeeded'),
		dependencies: [],
		confirmedTagOid: approved,
		refPlan: {
			repository: repository.name,
			executionId: parent.id,
			version,
			changes: [{ name: tag, expected: approved, commit: sourceSha, annotated: true, signed: true }],
		},
	});
	world.github.recordTag(repository, tag, approved, sourceSha, true);
	repository.releases.push({
		id: 1,
		tag,
		target: sourceSha,
		draft: false,
		prerelease: false,
		authorId: botId,
		body: '',
		assets: ['rshellcheck.zip'],
	});
	const job = { name: promotionJob, status: 'completed', conclusion: 'success' };
	const runId = 9001;
	const observerId = await Effect.runPromise(
		executionId(repository.id, stream, 'observe-release', { kind: 'observed', runId }),
	);
	repository.runs.push({
		id: runId,
		path: '.github/workflows/release.yml',
		event,
		headSha: sourceSha,
		headBranch: tag,
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: 'Release',
		inputs: event === 'workflow_dispatch' ? { publish_existing: tag, registry: 'all' } : {},
		jobs: [job],
	});
	const identity = { repository, runId, file: 'release.yml', sha: sourceSha, event, ref: 'refs/tags/' + tag };
	let writes = 0, immutable = true;
	world.network.serve('api.github.com', async request => {
		const path = new URL(request.url).pathname;
		if (
			request.method === 'POST' && path.endsWith('/graphql')
			&& (await request.clone().json() as { operationName: string }).operationName === 'UpdateRefs'
		) writes++;
		const response = await world.github.handle(request);
		if (response.ok && path.endsWith('/releases/tags/' + tag)) {
			return Response.json({ ...await response.json() as object, immutable });
		}
		return response;
	});
	return {
		repository,
		sourceSha,
		signatures,
		job,
		writes: () => writes,
		setImmutable: (value: boolean) => {
			immutable = value;
		},
		changeBinding: async () => {
			const observer = defined(await world.coordinator(repository).execution(observerId));
			await coordinator.storage.put(Keys.execution.prefix + observerId, {
				...observer,
				configurationSha: 'f'.repeat(40),
			});
		},
		finish: async () => {
			const run = defined(repository.runs.find(run => run.id === runId));
			run.status = 'completed';
			run.conclusion = 'success';
			expect((await world.workflowRun(repository, run, 'success', event)).status).toBe(202);
			await world.wait(30_000);
			return world.coordinator(repository).execution(observerId);
		},
		register: async () => {
			const response = await bearer(world, await world.runToken(identity))('/api/workflow/begin', {
				stream,
				operation: 'observe-release',
			});
			expect(response.status, JSON.stringify(response.body)).toBe(200);
		},
		promote: async (override: Partial<FakeWorkflowRunIdentity> = {}) =>
			bearer(world, await world.runToken({ ...identity, ...override }))('/api/workflow/promote-refs', {
				kind: 'aliases',
			}),
	};
}

test('an owner resume publishes the signed alias from the approved immutable tag exactly once', async () => {
	const scenario = await fixture();
	world.github.push(scenario.repository, { 'tools/oracle.json': '{"version":"0.13.0"}' }, 'Advance main');
	const response = await scenario.promote();
	expect(response.status).toBe(200);
	const plan = decodeSync(refPlanSchema, response.body);
	expect(plan.versionTag).toEqual({ name: tag, oid: approved, commit: scenario.sourceSha });
	const change = plan.changes[0];
	if (!change?.object) throw new Error('Expected a signed alias');
	expect(change).toMatchObject({
		name: alias,
		signed: true,
		annotated: true,
		commit: scenario.sourceSha,
		expected: null,
	});
	const oid = await Effect.runPromise(tagObjectId(change.object));
	expect(scenario.repository.refs.get('tags/' + alias)).toBe(oid);
	expect(scenario.repository.tagObjects.get(oid)).toMatchObject({
		name: alias,
		commit: scenario.sourceSha,
		verified: true,
		raw: change.object,
	});
	expect(scenario.signatures[0]).toContain(`object ${scenario.sourceSha}\ntype commit\ntag ${alias}\n`);
	expect((await scenario.promote()).body).toEqual(response.body);
	expect(scenario.signatures).toHaveLength(1);
	expect(scenario.writes()).toBe(1);
	const completed = await scenario.finish();
	expect(completed?.state).toBe('succeeded');
	expect(completed?.refPlan?.changes).toEqual(plan.changes);
	expect(completed?.publications).toContainEqual(
		expect.objectContaining({ id: 'refs:observe-release', outcome: 'succeeded' }),
	);
});

test('a successful single-registry retry does not create an outstanding alias operation', async () => {
	const scenario = await fixture();
	scenario.job.conclusion = 'skipped';
	expect(await scenario.finish()).toBeUndefined();
	expect(scenario.writes()).toBe(0);
});

test('a resume requires the owner, current attempt, successful promotion and original version object', async () => {
	const scenario = await fixture();
	expect((await scenario.promote({ actorId: ownerId + 1 })).status).toBe(403);
	expect((await scenario.promote({ attempt: 2 })).status).toBe(403);
	for (const conclusion of ['skipped', 'failure']) {
		scenario.job.conclusion = conclusion;
		const response = await scenario.promote();
		expect(response.status).toBe(422);
		expect(JSON.stringify(response.body)).toContain(promotionJob);
	}
	scenario.job.conclusion = 'success';
	scenario.job.name = 'Promote npm aliases';
	expect((await scenario.promote()).status).toBe(422);
	scenario.job.name = promotionJob;
	const release = defined(scenario.repository.releases[0]);
	release.prerelease = true;
	expect((await scenario.promote()).status).toBe(422);
	release.prerelease = false;
	scenario.setImmutable(false);
	expect((await scenario.promote()).status).toBe(422);
	scenario.setImmutable(true);
	world.github.recordTag(scenario.repository, tag, 'e'.repeat(40), scenario.sourceSha, true);
	const response = await scenario.promote();
	expect(response.status).toBe(422);
	expect(JSON.stringify(response.body)).toContain('differs from the approved release');
	expect(scenario.repository.refs.has('tags/' + alias)).toBe(false);
	expect(scenario.writes()).toBe(0);
	expect(scenario.signatures).toHaveLength(0);
});

test('a tag push requires a registered run for the approved release', async () => {
	const scenario = await fixture('push');
	expect((await scenario.promote()).status).toBe(403);
	// The GitHub release and alias jobs can each call begin on the same tag run.
	await scenario.register();
	await scenario.register();
	expect((await scenario.promote()).status).toBe(200);
	expect(scenario.writes()).toBe(1);
	const completed = await scenario.finish();
	expect(completed?.state).toBe('succeeded');
	expect(completed?.refPlan?.changes[0]?.name).toBe(alias);
});

test('a signed alias moves conditionally and a different object at the same target cannot pass a retry', async () => {
	const scenario = await fixture('workflow_dispatch', true);
	const response = await scenario.promote();
	expect(response.status).toBe(200);
	const change = decodeSync(refPlanSchema, response.body).changes[0];
	expect(change).toMatchObject({
		name: alias,
		commit: scenario.sourceSha,
		expected: 'b'.repeat(40),
		replaces: true,
		signed: true,
	});
	if (!change?.object) throw new Error('Expected the signed alias object');
	expect(scenario.repository.refs.get('tags/' + alias)).toBe(await Effect.runPromise(tagObjectId(change.object)));
	world.github.recordTag(scenario.repository, alias, 'e'.repeat(40), scenario.sourceSha, true);
	const retry = await scenario.promote();
	expect(retry.status).toBe(422);
	expect(JSON.stringify(retry.body)).toContain(alias);
	expect(scenario.signatures).toHaveLength(1);
	expect(scenario.writes()).toBe(1);
});

test('two authorized operations on the same release do not reuse each other’s frozen plans', async () => {
	const scenario = await fixture();
	expect((await scenario.promote()).status).toBe(200);
	const run = defined(scenario.repository.runs[0]);
	scenario.repository.runs.push({ ...run, id: 9002, path: '.github/workflows/major.yml' });
	const result = await scenario.promote({ file: 'major.yml', runId: 9002 });
	expect(result.status, JSON.stringify(result.body)).toBe(200);
	expect(decodeSync(refPlanSchema, result.body).changes[0]?.name).toBe('rshellcheck-v3');
	expect(scenario.repository.refs.get('tags/rshellcheck-v3')).toBe(scenario.sourceSha);
	expect(scenario.writes()).toBe(2);
	expect(scenario.signatures).toHaveLength(1);
});

test('registration under a different configuration cannot promote the release', async () => {
	const scenario = await fixture('push');
	await scenario.register();
	await scenario.changeBinding();
	expect((await scenario.promote()).status).toBe(403);
	expect(scenario.signatures).toHaveLength(0);
	expect(scenario.writes()).toBe(0);
});
