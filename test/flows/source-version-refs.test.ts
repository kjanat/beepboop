import { expect, test } from 'bun:test';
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

async function fixture(advance: boolean | 'diverge' = true) {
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
							refs: { phase: 'version', signed: true },
						},
					},
				},
			},
		}),
		'.github/workflows/publish.yml': publishWorkflow,
	});
	const initial = world.github.head(repository);
	const source = advance === 'diverge'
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
	});
	if (advance === 'diverge') repository.refs.set(`heads/${repository.defaultBranch}`, initial);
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
		if (request.method === 'POST' && path.endsWith('/git/refs')) refs++;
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
		plan: () => coordinator.refs(execution.id, identity, false),
		complete: () => coordinator.refs(execution.id, identity, true),
		frozen: async () => (await coordinator.execution(execution.id))?.refPlan,
		counts: () => ({ tags, refs }),
		wrongOid: (value: boolean) => {
			wrongOid = value;
		},
	};
}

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
	expect(plan.changes).toEqual([{ ...change, expected: oid }]);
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
	expect(await scenario.complete()).toEqual(frozen);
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
	await expect(scenario.plan()).rejects.toThrow(/differs from the frozen signed tag/);
	expect(scenario.repository.refs.get('tags/v1.2.3')).toBe(other);
	expect(scenario.counts()).toEqual({ tags: 1, refs: 1 });
	expect(scenario.calls).toHaveLength(1);
});

test('a version release at the current default revision remains a runner operation', async () => {
	const scenario = await fixture(false);
	const plan = await scenario.plan();
	expect(plan.changes[0]?.object).toBeDefined();
	expect(plan.changes[0]?.expected).toBeNull();
	expect(await scenario.frozen()).toEqual(plan);
	expect(scenario.counts()).toEqual({ tags: 0, refs: 0 });
	expect(world.github.tokenPermissions).not.toContainEqual({ contents: 'write', workflows: 'write' });
});

test('a source revision outside default branch ancestry is not tagged by the server', async () => {
	const scenario = await fixture('diverge');
	expect(world.github.head(scenario.repository)).not.toBe(scenario.source);
	const plan = await scenario.plan();
	expect(plan.changes[0]?.object).toBeDefined();
	expect(plan.changes[0]?.expected).toBeNull();
	expect(scenario.counts()).toEqual({ tags: 0, refs: 0 });
	expect(world.github.tokenPermissions).not.toContainEqual({ contents: 'write', workflows: 'write' });
});

test('workflow token issuance still rejects workflows write permission', async () => {
	expect(await Effect.runPromise(tokenPermissions({ workflows: 'write' }).pipe(Effect.isSuccess))).toBe(false);
	expect(await Effect.runPromise(tokenPermissions({ contents: 'write' }).pipe(Effect.isSuccess))).toBe(true);
});
