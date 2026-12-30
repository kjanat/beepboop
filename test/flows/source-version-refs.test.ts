import { expect, test } from 'bun:test';
import { runAction } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { inAnyState } from '@root/test/support/executions.ts';
import { ownerId } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { npmManifest, passChecks, publishWorkflow } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { tokenPermissions } from '@/auth/workflow-token.ts';
import { Store } from '@/automation/store.ts';
import type { TagSignerBinding } from '@/domain/refs.ts';
import { tagObjectId } from '@/domain/refs.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { createExecution, expectedRunTitle } from '@/release/domain/execution/execution.ts';
import { parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';

let world: World;
eachWorld(created => {
	world = created;
});

async function fixture(advance: boolean | 'diverge' | 'diverged correction' = true, signed = true) {
	const calls: { data: string; caller: string }[] = [];
	const signer: TagSignerBinding = {
		identity: async () => ({ publicKey: 'test public key', userId: 'Release Bot (CI) <release@example.com>' }),
		sign: async (data, caller) => {
			calls.push({ data, caller });
			return `\
-----BEGIN PGP SIGNATURE-----
mock
-----END PGP SIGNATURE-----
`;
		},
	};
	world.env.SIGNER = signer;
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', '1.2.3'),
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'.github/beepboop.json': JSON.stringify({
			managers: ['npm', 'workflow', 'github-release'],
			streams: {
				main: {
					packages: ['pkg:npm/widget'],
					required: ['github-release:octo/widget'],
					release: {
						approval: 'required',
						workflow: {
							file: 'publish.yml',
							publications: ['github-release:octo/widget'],
							refs: { phase: 'version', signed },
						},
					},
				},
			},
		}),
		'.github/workflows/publish.yml': publishWorkflow,
	});
	const initial = world.github.head(repository);
	const base = advance === 'diverged correction'
		? world.github.push(repository, { 'README.md': 'Pre-correction' }, 'Release base').sha
		: initial;
	const source = typeof advance === 'string'
		? world.github.push(repository, {
			'README.md': `\
# widget
Release source.
`,
		}, 'Release source').sha
		: initial;
	passChecks(repository, source);
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const record = await Effect.runPromise(new Store(world.db).repositories.get(repository.id));
	if (!record) throw new Error('Repository missing');
	const ready = await world.run(requireReady(record));
	const coordinator = world.coordinator(repository);
	const execution = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'release',
		trigger: parseExecutionTrigger('source-version'),
		sourceSha: source,
		version: '1.2.3',
	}));
	const identity: RunIdentity = {
		repositoryId: repository.id,
		repository: repository.name,
		ownerId,
		actorId: ownerId,
		runId: 123,
		runAttempt: 1,
		sha: source,
		workflowSha: source,
		workflowRef: `${repository.name}/.github/workflows/publish.yml@refs/heads/master`,
		ref: 'refs/heads/master',
		event: 'workflow_dispatch',
		reusableWorkflowSha: null,
		deploymentEnvironment: null,
	};
	repository.runs.push({
		id: identity.runId,
		path: '.github/workflows/publish.yml',
		event: 'workflow_dispatch',
		headSha: source,
		headBranch: repository.defaultBranch,
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: expectedRunTitle(execution),
		inputs: { beepboop_execution_id: execution.id },
	});
	await coordinator.enqueue({
		...inAnyState(execution, 'running'),
		dependencies: [],
		runId: identity.runId,
		runAttempt: identity.runAttempt,
		workflowSha: source,
		...(advance === 'diverged correction'
			? { changelogCorrection: { base, head: source, pullRequestBranch: 'release/correction' } }
			: {}),
	});
	if (typeof advance === 'string') repository.refs.set(`heads/${repository.defaultBranch}`, initial);
	if (advance) {
		world.github.push(repository, {
			'README.md': `\
# widget
New.
`,
		}, 'Unrelated advance');
	}
	let tags = 0, refs = 0, wrongOid = false;
	world.network.serve('api.github.com', async request => {
		const path = new URL(request.url).pathname;
		const isTag = request.method === 'POST' && path.endsWith('/git/tags');
		if (isTag) tags++;
		if (
			request.method === 'POST' && path.endsWith('/graphql')
			&& (await request.clone().json() as { operationName: string }).operationName === 'UpdateRefs'
		) refs++;
		const response = await world.github.handle(request);
		if (isTag && wrongOid && response.ok) {
			const value = await response.json() as { sha: string };
			return Response.json({ ...value, sha: 'f'.repeat(40) }, { status: response.status });
		}
		return response;
	});
	return {
		repository,
		source,
		calls,
		executionId: execution.id,
		run: { repository, sha: source, runId: identity.runId, file: 'publish.yml' },
		plan: () => coordinator.refs(execution.id, identity),
		publish: () => coordinator.publishRelease(execution.id, identity),
		complete: async () => {
			const run = repository.runs.find(run => run.id === identity.runId);
			if (!run) throw new Error('Missing workflow run');
			run.status = 'completed';
			run.conclusion = 'success';
			await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
			await world.wait(2000);
			return coordinator.execution(execution.id);
		},
		frozen: async () => (await coordinator.execution(execution.id))?.refPlan,
		counts: () => ({ tags, refs }),
		wrongOid: (value: boolean) => {
			wrongOid = value;
		},
	};
}

const completePath = '/api/workflow/refs-complete';

test('pinned Actions can confirm exact refs with their original workflow identity and no additional writes', async () => {
	const scenario = await fixture();
	const { executionId, run, repository, source } = scenario;
	const api = bearer(world, await world.runToken(run));
	expect((await api(completePath, { executionId })).status).toBe(422);
	expect(scenario.counts()).toEqual({ tags: 0, refs: 0 });
	const published = await api('/api/workflow/refs-plan', { executionId });
	expect(published.status).toBe(200);
	const response = await api(completePath, { executionId });
	expect(response.status).toBe(200);
	expect(response.headers.get('Deprecation')).toBe('true');
	expect(response.headers.get('Link')).toBe('</api/workflow/refs-plan>; rel="successor-version"');
	expect(response.body).toEqual(published.body);
	expect((await api(completePath, { executionId })).body).toEqual(published.body);
	for (const change of [{ runId: 99 }, { attempt: 2 }, { file: 'other.yml' }, { ref: 'refs/heads/another' }]) {
		const other = bearer(world, await world.runToken({ ...run, ...change }));
		expect((await other(completePath, { executionId })).status).toBe(422);
	}
	const oid = defined(repository.refs.get('tags/v1.2.3'));
	const tag = defined(repository.tagObjects.get(oid));
	tag.verified = false;
	expect((await api(completePath, { executionId })).status).toBe(422);
	tag.verified = true;
	const versionTag = { name: 'v1.2.3', commit: source, oid: 'd'.repeat(40) };
	expect((await api(completePath, { executionId, versionTag })).status).toBe(422);
	world.github.recordTag(repository, versionTag.name, versionTag.oid, source, true);
	expect((await api(completePath, { executionId, versionTag })).status).toBe(422);
	repository.refs.delete('tags/v1.2.3');
	expect((await api(completePath, { executionId })).status).toBe(422);
	expect(repository.refs.has('tags/v1.2.3')).toBe(false);
	expect(scenario.counts()).toEqual({ tags: 1, refs: 1 });
	expect(scenario.calls).toHaveLength(1);
});

test('preserved signed tags need no runner key and modern Actions receive the full plan', async () => {
	const scenario = await fixture();
	const { executionId, repository, run, source } = scenario;
	const oid = 'e'.repeat(40);
	world.github.recordTag(repository, 'v1.2.3', oid, source, true);
	const api = bearer(world, await world.runToken(run));
	const done = { repository: repository.name, executionId, version: '1.2.3', changes: [] };
	expect((await api('/api/workflow/refs-plan', { executionId })).body).toEqual(done);
	expect((await api(completePath, { executionId })).body).toEqual(done);
	const frozen = defined(await scenario.frozen());
	expect(frozen.publicKey).toBeUndefined();
	expect(frozen.changes[0]).toMatchObject({ name: 'v1.2.3', expected: oid, signed: true });
	const result = await runAction(world, 'refs-plan', run, { EXECUTION_ID: executionId });
	expect(JSON.parse(defined(result.outputs.result))).toEqual(frozen);
	expect(scenario.counts()).toEqual({ tags: 0, refs: 0 });
	expect(scenario.calls).toHaveLength(0);
});

test('confirmation of an in-flight signed plan verifies the stored bytes and records the publication', async () => {
	const scenario = await fixture();
	const { executionId, repository, run, source } = scenario;
	const api = bearer(world, await world.runToken(run));
	scenario.wrongOid(true);
	await expect(scenario.plan()).rejects.toThrow('different tag object');
	const plan = defined(await scenario.frozen());
	const object = defined(plan.changes[0]?.object);
	const oid = await Effect.runPromise(tagObjectId(object));
	const coordinator = world.coordinator(repository);
	expect((await api(completePath, { executionId })).status).toBe(422);
	expect((await coordinator.execution(executionId))?.confirmedTagOid).toBeUndefined();
	world.github.recordTag(repository, 'v1.2.3', oid, source, true);
	expect((await api(completePath, { executionId })).body).toEqual(plan);
	const confirmed = defined(await coordinator.execution(executionId));
	expect(confirmed.confirmedTagOid).toBe(oid);
	expect(confirmed.publications).toContainEqual(expect.objectContaining({ id: 'refs:release', outcome: 'succeeded' }));
	expect(scenario.counts()).toEqual({ tags: 1, refs: 0 });
	expect(scenario.calls).toHaveLength(1);
});

test.each([
	{ operation: 'creation', lease: { expected: null } },
	{ operation: 'replacement', lease: { expected: 'a'.repeat(40), replaces: true } },
])('replaying old unsigned tag $operation requires the exact stored tag OID', async ({ lease }) => {
	const scenario = await fixture(false, false);
	const { executionId, repository, run, source } = scenario;
	const api = bearer(world, await world.runToken(run));
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const execution = defined(await world.coordinator(repository).execution(executionId));
	const receipt = { name: 'v1.2.3', commit: source, oid: 'd'.repeat(40) };
	const refPlan = {
		repository: repository.name,
		executionId,
		version: '1.2.3',
		changes: [{ name: receipt.name, commit: source, ...lease, annotated: true, signed: false }],
	};
	world.github.recordTag(repository, receipt.name, receipt.oid, source, false);
	await storage.put(`execution:${executionId}`, { ...execution, refPlan });
	const replay = () => api('/api/workflow/refs-plan', { executionId });
	expect((await replay()).status).toBe(422);
	expect((await api(completePath, { executionId, versionTag: receipt })).status).toBe(422);
	expect((await world.coordinator(repository).execution(executionId))?.confirmedTagOid).toBeUndefined();
	await storage.put(`execution:${executionId}`, { ...execution, refPlan, confirmedTagOid: receipt.oid });
	const replayed = await replay();
	expect(replayed.status).toBe(200);
	expect(replayed.body).toEqual(refPlan);
	expect((await world.coordinator(repository).execution(executionId))?.publications).toContainEqual(
		expect.objectContaining({ id: 'refs:release', outcome: 'succeeded' }),
	);
	const result = await api(completePath, { executionId, versionTag: receipt });
	expect(result.status).toBe(200);
	expect(result.body).toEqual(refPlan);
	const published = await api('/api/workflow/publish-release', { executionId });
	expect(published.status, JSON.stringify(published.body)).toBe(200);
	expect(repository.releases).toContainEqual(expect.objectContaining({ tag: receipt.name, draft: false }));
	repository.tagObjects.set(receipt.oid, { name: 'v1.2.4', commit: source, verified: false });
	expect((await replay()).status).toBe(422);
	world.github.recordTag(repository, receipt.name, 'e'.repeat(40), source, false);
	expect((await replay()).status).toBe(422);
	repository.refs.delete(`tags/${receipt.name}`);
	expect((await replay()).status).toBe(422);
	expect(await world.coordinator(repository).execution(executionId)).toMatchObject({
		refPlan,
		confirmedTagOid: receipt.oid,
	});
	expect(scenario.counts()).toEqual({ tags: 0, refs: 0 });
	expect(scenario.calls).toHaveLength(0);
});

test('a stale authorized source release creates precisely its frozen signed tag and retries idempotently', async () => {
	const scenario = await fixture();
	expect(world.github.head(scenario.repository)).not.toBe(scenario.source);
	const plan = await scenario.plan();
	const frozen = await scenario.frozen();
	const change = frozen?.changes[0];
	if (!frozen || !change?.object) throw new Error('Expected frozen signed tag');
	const oid = await Effect.runPromise(tagObjectId(change.object));
	expect(change.expected).toBeNull();
	expect(change.commit).toBe(scenario.source);
	expect(plan).toEqual(frozen);
	expect(scenario.repository.refs.get('tags/v1.2.3')).toBe(oid);
	expect(scenario.repository.tagObjects.get(oid)).toMatchObject({
		commit: scenario.source,
		raw: change.object,
		verified: true,
	});
	expect(scenario.counts()).toEqual({ tags: 1, refs: 1 });
	expect(await scenario.plan()).toEqual(plan);
	expect(await scenario.frozen()).toEqual(frozen);
	expect(scenario.counts()).toEqual({ tags: 1, refs: 1 });
	expect(scenario.calls).toHaveLength(1);
	expect(world.github.tokenPermissions).toContainEqual({ contents: 'write', workflows: 'write' });
	expect(scenario.counts()).toEqual({ tags: 1, refs: 1 });
});

test('GitHub returning a different tag object does not create a ref, and a retry reuses the frozen object', async () => {
	const scenario = await fixture();
	scenario.wrongOid(true);
	await expect(scenario.plan()).rejects.toThrow(/different tag object/);
	expect(scenario.counts()).toEqual({ tags: 1, refs: 0 });
	expect(scenario.repository.refs.has('tags/v1.2.3')).toBe(false);
	const frozen = await scenario.frozen();
	expect(frozen?.changes[0]?.expected).toBeNull();
	expect(frozen?.changes[0]?.object).toBeDefined();
	scenario.wrongOid(false);
	const plan = await scenario.plan();
	expect(plan.changes[0]?.object).toBe(frozen?.changes[0]?.object);
	expect(await scenario.frozen()).toEqual(frozen);
	expect(scenario.calls).toHaveLength(1);
	expect(scenario.counts()).toEqual({ tags: 2, refs: 1 });
});

test('a conflicting tag object at the same commit is not accepted or replaced on retry', async () => {
	const scenario = await fixture();
	await scenario.plan();
	const other = 'e'.repeat(40);
	world.github.recordTag(scenario.repository, 'v1.2.3', other, scenario.source, true);
	await expect(scenario.plan()).rejects.toThrow(/differs from the frozen plan/);
	expect(scenario.repository.refs.get('tags/v1.2.3')).toBe(other);
	expect(scenario.counts()).toEqual({ tags: 1, refs: 1 });
	expect(scenario.calls).toHaveLength(1);
});

test('a version release at the current default revision uses the same server operation', async () => {
	const scenario = await fixture(false);
	const plan = await scenario.plan();
	expect(plan.changes[0]?.object).toBeDefined();
	expect(plan.changes[0]?.expected).toBeNull();
	expect(await scenario.frozen()).toEqual(plan);
	expect(scenario.counts()).toEqual({ tags: 1, refs: 1 });
	expect(world.github.tokenPermissions).toContainEqual({ contents: 'write', workflows: 'write' });
});

test.each(['diverge', 'diverged correction'] as const)(
	'the server rejects a source outside default branch ancestry (%s)',
	async mode => {
		const scenario = await fixture(mode);
		expect(world.github.head(scenario.repository)).not.toBe(scenario.source);
		await expect(scenario.plan()).rejects.toThrow(/ancestry/);
		expect(scenario.counts()).toEqual({ tags: 0, refs: 0 });
		expect(world.github.tokenPermissions).not.toContainEqual({ contents: 'write', workflows: 'write' });
	},
);

test('workflow token issuance still rejects workflows write permission', async () => {
	expect(await Effect.runPromise(tokenPermissions({ workflows: 'write' }).pipe(Effect.isSuccess))).toBe(false);
	expect(await Effect.runPromise(tokenPermissions({ contents: 'write' }).pipe(Effect.isSuccess))).toBe(true);
});

test('a same-commit unsigned object cannot satisfy signed publication or earn a receipt during reconciliation', async () => {
	const scenario = await fixture(false);
	world.github.recordTag(scenario.repository, 'v1.2.3', 'd'.repeat(40), scenario.source, false);
	await expect(scenario.publish()).rejects.toThrow(/Confirm version refs/);
	expect(scenario.repository.releases).toHaveLength(0);
	scenario.repository.releases.push({
		id: 1,
		tag: 'v1.2.3',
		target: scenario.source,
		draft: false,
		prerelease: false,
		authorId: ownerId,
		body: '',
	});
	const reconciled = await scenario.complete();
	expect(reconciled?.state).not.toBe('succeeded');
	expect(reconciled?.publications.some(p => p.id === 'refs:release' && p.outcome === 'succeeded')).toBe(false);
});
