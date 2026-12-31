import { afterEach, expect, test } from 'bun:test';
import { begin, configuredOperationNamed, runAction, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { inAnyState } from '@root/test/support/executions.ts';
import type { Repository } from '@root/test/support/github.ts';
import { botId, FakeGitHub, filesAt, ownerId } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { executions } from '@root/test/support/releases.ts';
import {
	dispatchedPublishWorkflow,
	npmManifest,
	passChecks,
	publishWorkflow,
} from '@root/test/support/repositories.ts';
import type { SigningKey } from '@root/test/support/signing.ts';
import { fakeSigner, signingKey } from '@root/test/support/signing.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { Store } from '@/automation/store.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import type { Edit } from '@/domain/inventory.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { createExecution, expectedRunTitle, inState } from '@/release/domain/execution/execution.ts';
import { executionTriggerKey, parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import { releasePublicationCommit } from '@/release/domain/refs.ts';

let world: World, key: SigningKey | undefined;
eachWorld(created => {
	world = created;
});
afterEach(() => {
	key?.dispose();
	key = undefined;
});

const files: Edit[] = [
	{ path: 'dist/main.mjs', before: '', after: 'export const installed = true;\n' },
	{ path: 'dist/post.mjs', before: '', after: 'export const cached = true;\n' },
];

async function fixture(
	options: {
		enabled?: boolean;
		packageTags?: boolean;
		immutable?: boolean;
		cancelled?: boolean;
		foreignRun?: boolean;
		moveTagOnReleaseRead?: boolean;
		moveCompanionOnReleaseRead?: boolean;
		companion?: boolean;
		longComparison?: boolean;
		tagAliases?: boolean;
		tagRelease?: boolean;
	} = {},
) {
	key = signingKey('Release Maintainer <release@example.com>');
	const signer = fakeSigner(key);
	world.env.SIGNER = signer;
	const configuration = {
		managers: ['npm', 'workflow', 'github-release'],
		streams: {
			main: {
				packages: ['pkg:npm/widget'],
				...(options.packageTags ? { packageTags: ['pkg:npm/widget'] } : {}),
				required: ['github-release:octo/widget'],
				release: {
					approval: 'required',
					workflow: {
						file: 'publish.yml',
						publications: ['github-release:octo/widget'],
						refs: {
							phase: 'version',
							signed: true,
							immutable: true,
							distribution: { files: files.map(file => file.path), ancestry: 'ours' },
						},
					},
				},
				workflows: {
					aliases: {
						file: 'aliases.yml',
						needs: ['release'],
						...(options.tagAliases || options.tagRelease ? { ref: 'refs/tags/v*' } : {}),
						...(options.tagRelease
							? { publications: ['github-release:octo/widget'] }
							: { refs: { phase: 'aliases', aliases: ['major', 'minor'] } }),
					},
				},
			},
		},
	};
	const settings = { enabled: options.enabled ?? true, immutable: options.immutable ?? true };
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', '1.2.3'),
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'.github/beepboop.json': JSON.stringify(configuration),
		'.github/workflows/publish.yml': publishWorkflow,
		'.github/workflows/aliases.yml': publishWorkflow,
	});
	const source = world.github.head(repository);
	passChecks(repository, source);
	world.network.serve('api.github.com', async request => {
		const url = new URL(request.url);
		if (url.pathname.endsWith('/immutable-releases')) return Response.json({ enabled: settings.enabled });
		if (options.longComparison && url.pathname.includes('/compare/')) {
			const complete = new URL(url);
			complete.search = '';
			const response = await world.github.handle(new Request(complete, request));
			const value: unknown = await response.json();
			if (typeof value !== 'object' || value === null || !('commits' in value) || !Array.isArray(value.commits)) {
				throw new Error('Expected comparison commits');
			}
			const commits = [
				...Array.from({ length: 250 }, (_, index) => ({
					sha: (index + 1).toString(16).padStart(40, '0'),
					parents: [{ sha: source }],
					commit: { tree: { sha: source } },
				})),
				...value.commits,
			];
			const size = Number(url.searchParams.get('per_page') ?? 250), page = Number(url.searchParams.get('page') ?? 1);
			return Response.json({ ...value, commits: commits.slice((page - 1) * size, page * size) });
		}
		const response = await world.github.handle(request);
		if (options.foreignRun && url.pathname.endsWith('/actions/runs/123') && response.ok) {
			const value: unknown = await response.json();
			if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('Expected workflow run');
			return Response.json({ ...value, repository: { id: repository.id + 1 } }, { status: response.status });
		}
		if (url.pathname.includes('/releases') && response.ok && response.headers.get('content-type')?.includes('json')) {
			const value: unknown = await response.json();
			if (options.moveTagOnReleaseRead && url.pathname.endsWith('/releases/tags/v1.2.3')) {
				repository.refs.set('tags/v1.2.3', source);
			}
			if (options.moveCompanionOnReleaseRead && url.pathname.endsWith('/releases/tags/v1.2.3')) {
				repository.refs.set('tags/go/v1.2.3', source);
			}
			return typeof value === 'object' && value !== null && !Array.isArray(value) && 'tag_name' in value
				? Response.json({ ...value, immutable: settings.immutable }, { status: response.status })
				: Response.json(value, { status: response.status });
		}
		return response;
	});
	const api = bearer(world, await world.cliSession());
	const discovered = await api('/api/repositories/discover', { repository: repository.name });
	expect(discovered.status).toBe(200);
	const record = await Effect.runPromise(new Store(world.db).repositories.get(repository.id));
	if (!record) throw new Error('Repository missing');
	const ready = await world.run(requireReady(record));
	const coordinator = world.coordinator(repository);
	const create = async (operation: 'release' | 'aliases', dependencies: ExecutionId[] = [], register = false) => {
		const execution = await world.run(
			createExecution(ready, {
				stream: defaultStreamName,
				operation,
				trigger: parseExecutionTrigger('distribution'),
				sourceSha: source,
				version: '1.2.3',
			}),
		);
		const workflowSha = world.github.head(repository);
		const identity: RunIdentity = {
			repositoryId: repository.id,
			repository: repository.name,
			ownerId,
			actorId: ownerId,
			runId: operation === 'release' ? 123 : 124,
			runAttempt: 1,
			sha: workflowSha,
			workflowSha,
			workflowRef: `${repository.name}/.github/workflows/${
				operation === 'release' ? 'publish.yml' : 'aliases.yml'
			}@refs/heads/master`,
			ref: 'refs/heads/master',
			event: 'workflow_dispatch',
			reusableWorkflowSha: null,
			deploymentEnvironment: null,
		};
		repository.runs.push({
			id: identity.runId,
			path: `.github/workflows/${operation === 'release' ? 'publish.yml' : 'aliases.yml'}`,
			event: 'workflow_dispatch',
			headSha: workflowSha,
			headBranch: repository.defaultBranch,
			status: 'in_progress',
			conclusion: null,
			attempt: 1,
			title: expectedRunTitle(execution),
			inputs: { beepboop_execution_id: execution.id },
		});
		await coordinator.enqueue({
			...inAnyState(execution, register ? 'dispatching' : options.cancelled ? 'cancelled' : 'running'),
			...(options.companion ? { moduleTags: [{ id: 'pkg:golang/github.com/octo/widget/go', prefix: 'go/v' }] } : {}),
			dependencies,
			...(register
				? { attempts: 1 }
				: {
					runId: identity.runId,
					runAttempt: identity.runAttempt,
					workflowSha,
					...(options.cancelled ? { reason: 'Cancelled by a stale client' } : {}),
				}),
		});
		return { execution, identity };
	};
	const releaseExecution = await create('release');
	const startTagAliases = async () => {
		await coordinator.enqueue({
			...await world.run(createExecution(ready, {
				stream: defaultStreamName,
				operation: 'aliases',
				trigger: parseExecutionTrigger('distribution'),
				sourceSha: source,
				version: '1.2.3',
			})),
			dependencies: [releaseExecution.execution.id],
		});
		await world.wait(16_000);
		return defined(repository.runs.find(run => run.path === '.github/workflows/aliases.yml'));
	};
	return { repository, source, api, coordinator, signer, releaseExecution, create, settings, startTagAliases };
}

function recordRelease(repository: Repository, target: string, authorId: number) {
	repository.releases.push({ id: 999, tag: 'v1.2.3', target, draft: false, prerelease: false, authorId, body: '' });
}

async function completeRun(repository: Repository, id: number, conclusion: 'success' | 'failure') {
	const run = repository.runs.find(run => run.id === id);
	if (!run) throw new Error('Expected release run');
	run.status = 'completed';
	run.conclusion = conclusion;
	await world.workflowRun(repository, run, conclusion, 'workflow_dispatch');
	await world.wait(2000);
}

async function nativePublication(options: Parameters<typeof fixture>[0] = {}, empty = false) {
	const scenario = await fixture(options);
	const { repository, releaseExecution, source } = scenario;
	const distribution = world.github.push(
		repository,
		Object.fromEntries(files.map(file => [file.path, empty ? '' : file.after])),
		'Build distribution',
	);
	distribution.authorId = botId;
	const ancestry = world.github.push(
		repository,
		Object.fromEntries(files.map(file => [file.path, null])),
		'Record distribution ancestry',
	);
	ancestry.parents = [source, distribution.sha];
	world.github.recordTag(repository, 'v1.2.3', 'b'.repeat(40), distribution.sha, true);
	recordRelease(repository, repository.defaultBranch, botId);
	const run = repository.runs.find(run => run.id === releaseExecution.identity.runId);
	if (!run) throw new Error('Expected native publication run');
	run.status = 'completed';
	run.conclusion = 'success';
	return { ...scenario, distribution, ancestry, run };
}

test('native publication reconciliation rejects empty distribution blobs', async () => {
	const { coordinator, releaseExecution, repository, run } = await nativePublication({}, true);
	await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
	await world.wait(2000);
	const reconciled = await coordinator.execution(releaseExecution.execution.id);
	expect(reconciled?.state).not.toBe('succeeded');
	expect(reconciled?.refPlan).toBeUndefined();
});

test.each([false, true])(
	'native publication reconciles signed distribution ancestry with default-branch advance %s',
	async advance => {
		const { coordinator, releaseExecution, repository, source, distribution, ancestry, run, signer } =
			await nativePublication();
		const head = advance
			? world.github.push(repository, { 'README.md': '# Next work\n' }, 'Continue development').sha
			: ancestry.sha;
		expect((await world.workflowRun(repository, run, 'success', 'workflow_dispatch')).status).toBe(202);
		await world.wait(2000);
		expect(await coordinator.execution(releaseExecution.execution.id)).toMatchObject({
			state: 'succeeded',
			sourceSha: source,
			release: { commit: distribution.sha },
			refPlan: { distribution: { ancestryCommit: ancestry.sha } },
			publications: [
				{ id: 'pkg:github/octo/widget', outcome: 'succeeded' },
				{ id: 'refs:release', outcome: 'succeeded' },
			],
		});
		expect(world.github.head(repository)).toBe(head);
		expect(filesAt(repository, ancestry.sha)).toEqual(filesAt(repository, source));
		expect(signer.calls).toHaveLength(0);
	},
);

test('native publication reconciliation refuses a patch tag moved while reading the immutable release', async () => {
	const { coordinator, releaseExecution, repository, source, run } = await nativePublication({
		moveTagOnReleaseRead: true,
	});
	expect((await world.workflowRun(repository, run, 'success', 'workflow_dispatch')).status).toBe(202);
	await world.wait(2000);
	const reconciled = await coordinator.execution(releaseExecution.execution.id);
	expect(repository.refs.get('tags/v1.2.3')).toBe(source);
	expect(reconciled?.state).not.toBe('succeeded');
	expect(reconciled?.release).toBeUndefined();
	expect(reconciled?.refPlan).toBeUndefined();
	expect(reconciled?.publications.some(publication => publication.outcome === 'succeeded')).toBe(false);
});

test('reconciliation follows all ancestry pages without restarting a cancelled publication', async () => {
	const { coordinator, releaseExecution, repository, source, distribution, ancestry, run } = await nativePublication({
		cancelled: true,
		longComparison: true,
	});
	const mark = world.network.mark();
	const completed = await coordinator.recover(releaseExecution.execution.id, 'reconcile', {
		kind: 'admin',
		subject: 'release-maintainer',
	});
	expect(completed).toMatchObject({
		state: 'succeeded',
		sourceSha: source,
		release: { commit: distribution.sha },
		refPlan: { distribution: { ancestryCommit: ancestry.sha } },
	});
	expect(completed.reason).toBeUndefined();
	expect(run).toMatchObject({ status: 'completed', conclusion: 'success', attempt: 1 });
	expect(repository.releases).toHaveLength(1);
	const requests = world.network.since(mark);
	const paths = requests.map(exchange => new URL(exchange.url));
	expect(paths.filter(url => url.pathname.includes('/compare/')).map(url => url.searchParams.get('page')))
		.toEqual(['1', '2', '3']);
	expect(paths.some(url => /\/(cancel|rerun|rerun-failed-jobs)$/.test(url.pathname))).toBe(false);
});

for (const problem of [
	'lightweight version',
	'unverified version',
	'wrong tag name',
	'unsigned distribution',
	'unsigned ancestry',
	'different author',
	'extra file',
	'wrong parent',
	'missing ancestry',
	'changed ancestry tree',
	'wrong run attempt',
	'different workflow source',
	'foreign run',
]) {
	test(`native publication reconciliation rejects ${problem}`, async () => {
		const { coordinator, releaseExecution, repository, source, distribution, ancestry, run } = await nativePublication({
			foreignRun: problem === 'foreign run',
		});
		if (problem === 'lightweight version') repository.refs.set('tags/v1.2.3', distribution.sha);
		if (problem === 'unverified version') defined(repository.tagObjects.get('b'.repeat(40))).verified = false;
		if (problem === 'wrong tag name') defined(repository.tagObjects.get('b'.repeat(40))).name = 'other';
		if (problem === 'unsigned distribution') distribution.verified = false;
		if (problem === 'unsigned ancestry') ancestry.verified = false;
		if (problem === 'different author') distribution.authorId = ownerId;
		if (problem === 'extra file') {
			const tree = repository.trees.get(distribution.tree);
			if (!tree) throw new Error('Distribution tree missing');
			tree.set('unexpected.txt', { mode: '100644', type: 'blob', sha: 'f'.repeat(40) });
		}
		if (problem === 'wrong parent') distribution.parents = [];
		if (problem === 'missing ancestry') repository.refs.set(`heads/${repository.defaultBranch}`, source);
		if (problem === 'changed ancestry tree') ancestry.tree = distribution.tree;
		if (problem === 'wrong run attempt') run.attempt++;
		if (problem === 'different workflow source') run.headSha = 'e'.repeat(40);
		expect((await world.workflowRun(repository, run, 'success', 'workflow_dispatch')).status).toBe(202);
		await world.wait(2000);
		const reconciled = await coordinator.execution(releaseExecution.execution.id);
		expect(reconciled?.state).not.toBe('succeeded');
		expect(reconciled?.release).toBeUndefined();
		expect(reconciled?.refPlan).toBeUndefined();
	});
}

test('distribution authorization freezes a signed target while retaining source identity and source-only master', async () => {
	const scenario = await fixture();
	const { coordinator, releaseExecution, repository, source, signer } = scenario;
	const token = await world.runToken({
		repository,
		runId: releaseExecution.identity.runId,
		sha: source,
		file: 'publish.yml',
	});
	const response = await bearer(world, token)('/api/workflow/refs-plan', {
		executionId: releaseExecution.execution.id,
		files,
	});
	expect(response.status).toBe(200);
	const saved = defined(await coordinator.execution(releaseExecution.execution.id));
	const plan = defined(saved.refPlan);
	expect(response.body).toEqual(plan);
	if (!plan.distribution) throw new Error('Expected distribution evidence');
	expect(plan.changes.map(change => change.commit)).toEqual([plan.distribution.commit]);
	expect(plan.changes[0]?.signed).toBe(true);
	expect(signer.calls).toHaveLength(3);
	expect(world.github.head(repository)).toBe(plan.distribution.ancestryCommit);
	expect(filesAt(repository, plan.distribution.commit)['dist/main.mjs']).toBe(files[0]?.after);
	expect(filesAt(repository, plan.distribution.ancestryCommit)).toEqual(filesAt(repository, source));
	expect(saved.sourceSha).toBe(source);
	expect(decodeExecutionV1(JSON.parse(JSON.stringify(saved)))).toEqual(saved);
});

test('a rejected ancestry update keeps every tag absent and retry reuses the signed objects', async () => {
	const { coordinator, releaseExecution: { execution: { id }, identity }, repository, source, signer } =
		await fixture();
	repository.protectedBranches.add('master');
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('refs/heads/master refused (protected branch');
	expect(world.github.head(repository)).toBe(source);
	expect(repository.refs.has('tags/v1.2.3')).toBe(false);
	const frozen = defined((await coordinator.execution(id))?.refPlan);
	repository.protectedBranches.delete('master');
	const ancestry = defined(repository.commits.get(defined(frozen.distribution).ancestryCommit));
	ancestry.verified = false;
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('signatures');
	expect(repository.refs.has('tags/v1.2.3')).toBe(false);
	ancestry.verified = true;
	expect(await coordinator.refs(id, identity, files)).toEqual(frozen);
	expect(world.github.head(repository)).toBe(defined(frozen.distribution).ancestryCommit);
	expect(signer.calls).toHaveLength(3);
});

test('pinned Actions confirm a distribution without resubmitting files and cannot repair missing ancestry', async () => {
	const { coordinator, releaseExecution: { execution: { id }, identity }, repository, source, signer } =
		await fixture();
	const plan = await coordinator.refs(id, identity, files);
	const token = await world.runToken({ repository, runId: identity.runId, sha: source, file: 'publish.yml' });
	const confirm = () => bearer(world, token)('/api/workflow/refs-complete', { executionId: id });
	expect((await confirm()).body).toEqual(plan);
	repository.refs.set('heads/master', source);
	expect((await confirm()).status).toBe(422);
	expect(world.github.head(repository)).toBe(source);
	repository.refs.set('heads/master', defined(plan.distribution).ancestryCommit);
	defined(repository.commits.get(defined(plan.distribution).commit)).verified = false;
	expect((await confirm()).status).toBe(422);
	expect(signer.calls).toHaveLength(3);
});

test('pinned Actions need no public key to confirm already verified distribution tags', async () => {
	const { coordinator, releaseExecution: { execution: { id }, identity }, repository, source, signer } =
		await fixture();
	const plan = await coordinator.refs(id, identity, files);
	const execution = defined(await coordinator.execution(id));
	const { publicKey: _publicKey, ...rest } = plan;
	const preserved = {
		...rest,
		changes: plan.changes.map(({ object: _object, ...change }) => ({
			...change,
			expected: defined(repository.refs.get(`tags/${change.name}`)),
		})),
	};
	const storage = world.coordinators.instance(String(repository.id)).storage;
	await storage.put(`execution:${id}`, { ...execution, refPlan: preserved });
	const api = bearer(
		world,
		await world.runToken({ repository, runId: identity.runId, sha: source, file: 'publish.yml' }),
	);
	const done = { repository: repository.name, executionId: id, version: plan.version, changes: [] };
	expect((await api('/api/workflow/refs-plan', { executionId: id, files })).body).toEqual(done);
	expect((await api('/api/workflow/refs-complete', { executionId: id })).body).toEqual(done);
	expect((await coordinator.execution(id))?.refPlan).toEqual(preserved);
	expect(signer.calls).toHaveLength(3);
});

test('a frozen distribution rechecks immutable releases before retrying a pending write', async () => {
	const { coordinator, releaseExecution: { execution: { id }, identity }, repository, source, settings, signer } =
		await fixture();
	repository.protectedBranches.add('master');
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('refs/heads/master refused (protected branch');
	const frozen = defined((await coordinator.execution(id))?.refPlan);
	repository.protectedBranches.delete('master');
	settings.enabled = false;
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('Enable immutable GitHub releases');
	expect(world.github.head(repository)).toBe(source);
	expect(repository.refs.has('tags/v1.2.3')).toBe(false);
	settings.enabled = true;
	expect(await coordinator.refs(id, identity, files)).toEqual(frozen);
	settings.enabled = false;
	expect(await coordinator.refs(id, identity, files)).toEqual(frozen);
	expect(signer.calls).toHaveLength(3);
});

test('a retry recognizes a landed ancestry merge followed by development without rewinding master', async () => {
	const { coordinator, releaseExecution: { execution: { id }, identity }, repository, source, signer } =
		await fixture();
	const plan = await coordinator.refs(id, identity, files);
	const head = world.github.push(repository, { 'README.md': '# Later work\n' }, 'Continue development').sha;
	expect(await coordinator.refs(id, identity, files)).toEqual(plan);
	expect(world.github.head(repository)).toBe(head);
	repository.refs.set('heads/master', source);
	world.github.push(repository, { 'README.md': '# Unrelated work\n' }, 'Diverge from the release');
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('master');
	repository.refs.set('heads/master', head);
	repository.refs.delete('tags/v1.2.3');
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('master');
	expect(repository.refs.has('tags/v1.2.3')).toBe(false);
	expect(signer.calls).toHaveLength(3);
});

test('automatic package tags target the peeled distribution commit used for backfill', async () => {
	const { coordinator, releaseExecution: { execution: { id }, identity }, repository } = await fixture({
		packageTags: true,
	});
	world.npm.publish('widget', '1.2.3');
	const plan = await coordinator.refs(id, identity, files);
	await coordinator.publishRelease(id, identity);
	await completeRun(repository, identity.runId, 'success');
	const tag = defined(repository.refs.get('tags/widget-v1.2.3'));
	expect(repository.tagObjects.get(tag)?.commit).toBe(defined(plan.distribution).commit);
});

test('distribution planning rejects files outside the authorized exact paths before signing', async () => {
	const { coordinator, releaseExecution, signer } = await fixture();
	await expect(coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, [
		...files,
		{ path: 'README.md', before: '# widget\n', after: '# changed\n' },
	])).rejects.toThrow('Distribution files must match');
	expect(signer.calls).toHaveLength(0);
	expect((await coordinator.execution(releaseExecution.execution.id))?.refPlan).toBeUndefined();
});

test('distribution authorization refuses disabled immutable releases before signing', async () => {
	const { coordinator, releaseExecution, signer } = await fixture({ enabled: false });
	await expect(coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files)).rejects
		.toThrow(
			'Enable immutable GitHub releases',
		);
	expect(signer.calls).toHaveLength(0);
});

test('distribution retries preserve the signed plan and reject changed or missing file metadata', async () => {
	const { coordinator, releaseExecution, signer } = await fixture();
	const executable = files.map(file => ({ ...file, mode: '100755' as const }));
	const planRefs = (files: Parameters<typeof coordinator.refs>[2]) =>
		coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files);
	const plan = await planRefs(executable);
	expect(await planRefs(executable)).toEqual(plan);
	for (const changed of [
		executable.map(file => ({ ...file, after: `${file.after}// changed\n` })),
		executable.map(file => ({ ...file, before: 'different reviewed source' })),
		executable.map(file => ({ ...file, mode: '100644' as const })),
		files,
		executable.slice(1),
	]) {
		await expect(planRefs(changed)).rejects.toThrow('Distribution files differ from the frozen plan');
	}
	expect((await coordinator.execution(releaseExecution.execution.id))?.refPlan).toEqual(plan);
	expect(signer.calls).toHaveLength(3);
});

test('distribution completion requires the exact signed patch tag and landed ancestry', async () => {
	const { coordinator, releaseExecution: { execution: { id }, identity }, repository, source } = await fixture();
	const plan = await coordinator.refs(id, identity, files);
	if (!plan.distribution) throw new Error('Expected distribution');
	const tag = defined(repository.refs.get('tags/v1.2.3'));
	repository.refs.set('tags/v1.2.3', 'b'.repeat(40));
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('v1.2.3');
	repository.refs.set('tags/v1.2.3', tag);
	repository.refs.set('heads/master', source);
	await expect(coordinator.refs(id, identity, files)).rejects.toThrow('master');
	repository.refs.set('heads/master', plan.distribution.ancestryCommit);
	expect(await coordinator.refs(id, identity, files)).toEqual(plan);
	const saved = await coordinator.execution(id);
	expect(saved?.publications.find(publication => publication.id === 'refs:release')).toMatchObject({
		id: 'refs:release',
		manager: 'workflow',
		name: repository.name,
		version: '1.2.3',
		outcome: 'succeeded',
		required: true,
	});
});

test('immutable publication accepts only the frozen distribution commit and records its source separately', async () => {
	const { coordinator, releaseExecution, repository, source } = await fixture();
	const plan = await coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files);
	if (!plan.distribution) throw new Error('Expected distribution');
	const tag = defined(repository.refs.get('tags/v1.2.3'));
	world.github.recordTag(repository, 'v1.2.3', 'd'.repeat(40), source, true);
	await expect(coordinator.publishRelease(releaseExecution.execution.id, releaseExecution.identity)).rejects.toThrow(
		'Distribution tag object differs from the signed plan',
	);
	repository.refs.set('tags/v1.2.3', tag);
	const published = await coordinator.publishRelease(releaseExecution.execution.id, releaseExecution.identity);
	expect(published.sourceSha).toBe(source);
	expect(published.release?.commit).toBe(plan.distribution.commit);
	expect(repository.releases.at(-1)?.target).toBe(plan.distribution.commit);
});

test('aliases that run on the distribution tag move to the verified build', async () => {
	const { coordinator, releaseExecution, repository, source, startTagAliases } = await fixture({ tagAliases: true });
	const { id } = releaseExecution.execution;
	const plan = await coordinator.refs(id, releaseExecution.identity, files);
	const { commit } = defined(plan.distribution);
	await coordinator.publishRelease(id, releaseExecution.identity);
	await completeRun(repository, releaseExecution.identity.runId, 'success');
	const run = await startTagAliases();
	expect([run.headBranch, run.headSha]).toEqual(['v1.2.3', commit]);
	run.status = 'in_progress';
	const identity = runIdentity(repository, run, 'aliases.yml');
	const aliasesId = defined(run.inputs.beepboop_execution_id);
	await begin(world, identity, aliasesId, 'main', configuredOperationNamed('aliases'));
	const promote = () => runAction(world, 'refs-plan', identity, { EXECUTION_ID: aliasesId });
	const distribution = defined(repository.commits.get(commit));
	const tree = distribution.tree;
	distribution.tree = 'e'.repeat(40);
	await expect(promote()).rejects.toThrow('Distribution commit signatures, trees or parents');
	expect(repository.refs.has('tags/v1')).toBe(false);
	distribution.tree = tree;
	await promote();
	expect(repository.refs.get('tags/v1')).toBe(commit);
	expect(repository.refs.get('tags/v1.2')).toBe(commit);
	expect((await coordinator.execution(id))?.sourceSha).toBe(source);
});

test('a workflow that runs on the distribution tag publishes the release of the verified build', async () => {
	const { coordinator, releaseExecution, repository, startTagAliases } = await fixture({ tagRelease: true });
	const { id } = releaseExecution.execution;
	const { commit } = defined((await coordinator.refs(id, releaseExecution.identity, files)).distribution);
	await coordinator.publishRelease(id, releaseExecution.identity);
	await completeRun(repository, releaseExecution.identity.runId, 'success');
	const run = await startTagAliases();
	run.status = 'in_progress';
	const identity = runIdentity(repository, run, 'aliases.yml');
	const tagExecution = executionIdentifier.make(defined(run.inputs.beepboop_execution_id));
	await begin(world, identity, tagExecution, 'main', configuredOperationNamed('aliases'));
	const published = await coordinator.publishRelease(tagExecution, {
		...releaseExecution.identity,
		runId: run.id,
		sha: run.headSha,
		workflowSha: run.headSha,
		ref: 'refs/tags/v1.2.3',
		workflowRef: `${repository.name}/.github/workflows/aliases.yml@refs/tags/v1.2.3`,
	});
	expect(published.release).toMatchObject({ tag: 'v1.2.3', commit });
});

test('the current workflow can publish again for a distribution tag', async () => {
	const { api, coordinator, releaseExecution, repository, startTagAliases } = await fixture({ tagRelease: true });
	const { id } = releaseExecution.execution;
	const { commit } = defined((await coordinator.refs(id, releaseExecution.identity, files)).distribution);
	await coordinator.publishRelease(id, releaseExecution.identity);
	await completeRun(repository, releaseExecution.identity.runId, 'success');
	const failed = await startTagAliases();
	failed.status = 'in_progress';
	const tagExecution = executionIdentifier.make(defined(failed.inputs.beepboop_execution_id));
	const operation = configuredOperationNamed('aliases');
	await begin(world, runIdentity(repository, failed, 'aliases.yml'), tagExecution, 'main', operation);
	repository.releases.length = 0;
	await completeRun(repository, failed.id, 'failure');
	expect((await coordinator.execution(tagExecution))?.state).toBe('failed');

	world.github.push(repository, {
		'.github/workflows/aliases.yml': dispatchedPublishWorkflow('Aliases', 'main', 'aliases', '')
			.replace('inputs:', 'inputs:\n      beepboop_release_tag: { type: string }'),
	}, 'Fix the workflow');
	expect(await api('/api/executions/recover', { id: tagExecution, recovery: 'redispatch' })).toMatchObject({
		status: 200,
	});
	await world.wait(16_000);
	const run = defined(repository.runs.findLast(entry => entry.path === '.github/workflows/aliases.yml'));
	expect(run.inputs).toMatchObject({ beepboop_release_tag: 'v1.2.3' });
	run.status = 'in_progress';
	const started = await begin(world, runIdentity(repository, run, 'aliases.yml'), tagExecution, 'main', operation);
	expect(JSON.parse(defined(started.outputs.context))).toMatchObject({ sourceSha: commit });
});

test('deleting the tags of one distribution one after the other brings each back unchanged', async () => {
	const { coordinator, releaseExecution, repository, api } = await fixture({ companion: true });
	const { execution, identity } = releaseExecution;
	const plan = await coordinator.refs(execution.id, identity, files);
	await coordinator.publishRelease(execution.id, identity);
	await completeRun(repository, identity.runId, 'success');
	for (const { id } of await executions(api)) {
		if (id !== execution.id) await api('/api/executions/cancel', { id });
	}
	for (const tag of ['tags/go/v1.2.3', 'tags/v1.2.3']) {
		const oid = defined(repository.refs.get(tag));
		repository.refs.delete(tag);
		const reply = await api('/api/executions/recover', { id: execution.id, recovery: 'retry' });
		expect(reply).toMatchObject({ status: 200 });
		await world.wait(16_000);
		const run = defined(repository.runs.findLast(entry => entry.path === '.github/workflows/publish.yml'));
		run.status = 'in_progress';
		await begin(world, runIdentity(repository, run, 'publish.yml'), execution.id, 'main', 'release');
		const again = { ...identity, runId: run.id, sha: run.headSha, workflowSha: run.headSha };
		const restored = await coordinator.refs(execution.id, again, files);
		expect(restored.distribution).toMatchObject(defined(plan.distribution));
		expect(repository.refs.get(tag)).toBe(oid);
		await coordinator.publishRelease(execution.id, again);
		await completeRun(repository, run.id, 'success');
	}
});

test('retrying a workflow that ran on a deleted distribution tag makes that tag again', async () => {
	const { coordinator, releaseExecution, repository, api, source, startTagAliases } = await fixture({
		tagAliases: true,
	});
	const { execution, identity } = releaseExecution;
	const plan = await coordinator.refs(execution.id, identity, files);
	await coordinator.publishRelease(execution.id, identity);
	await completeRun(repository, identity.runId, 'success');
	const commit = defined(plan.distribution).commit;
	const aliases = await startTagAliases();
	expect(aliases.headSha).toBe(commit);
	aliases.status = 'completed';
	aliases.conclusion = 'failure';
	await world.workflowRun(repository, aliases, 'failure', 'workflow_dispatch');
	await world.wait(16_000);
	const failed = defined((await executions(api)).find(entry => entry.id === aliases.inputs.beepboop_execution_id));
	expect([failed.state, commit === source]).toEqual(['failed', false]);
	for (const { id } of await executions(api)) {
		if (id !== execution.id && id !== failed.id) await api('/api/executions/cancel', { id });
	}

	repository.refs.delete('tags/v1.2.3');
	expect(await api('/api/executions/recover', { id: failed.id, recovery: 'retry' })).toMatchObject({ status: 200 });
	await world.wait(16_000);
	const run = defined(repository.runs.findLast(entry => entry.path === '.github/workflows/publish.yml'));
	expect(run.id).not.toBe(identity.runId);
	run.status = 'in_progress';
	await begin(world, runIdentity(repository, run, 'publish.yml'), execution.id, 'main', 'release');
	const again = { ...identity, runId: run.id, sha: run.headSha, workflowSha: run.headSha };
	expect((await coordinator.refs(execution.id, again, files)).distribution?.commit).toBe(commit);
	expect(repository.refs.has('tags/v1.2.3')).toBe(true);
});

test('aliases inherit the completed release distribution without changing source identity', async () => {
	const { coordinator, releaseExecution, repository, source, create } = await fixture();
	const plan = await coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files);
	if (!plan.distribution) throw new Error('Expected distribution');
	await coordinator.publishRelease(releaseExecution.execution.id, releaseExecution.identity);
	await completeRun(repository, releaseExecution.identity.runId, 'success');
	expect((await coordinator.execution(releaseExecution.execution.id))?.state).toBe('succeeded');
	const aliases = await create('aliases', [releaseExecution.execution.id], true);
	const token = await world.runToken({
		repository,
		runId: aliases.identity.runId,
		sha: aliases.identity.sha,
		file: 'aliases.yml',
	});
	const began = await world.handle(new Request('https://beepboop.kjanat.dev/api/workflow/begin', {
		method: 'POST',
		headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
		body: JSON.stringify({ executionId: aliases.execution.id, stream: 'main', operation: 'aliases' }),
	}));
	expect(began.status).toBe(200);
	expect((await coordinator.execution(aliases.execution.id))?.workflowSha).toBe(plan.distribution.ancestryCommit);
	repository.refs.set('heads/master', source);
	await expect(coordinator.refs(aliases.execution.id, aliases.identity)).rejects.toThrow(
		'Distribution ancestry did not land',
	);
	expect(repository.refs.has('tags/v1')).toBe(false);
	repository.refs.set('heads/master', plan.distribution.ancestryCommit);
	const aliasPlan = await coordinator.refs(aliases.execution.id, aliases.identity);
	expect(aliasPlan.changes.map(change => [change.name, change.commit])).toEqual([
		['v1', plan.distribution.commit],
		['v1.2', plan.distribution.commit],
	]);
	expect((await coordinator.execution(aliases.execution.id))?.sourceSha).toBe(source);
	const { versionTag, ...legacyPlan } = aliasPlan;
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const legacy = { ...defined(await coordinator.execution(aliases.execution.id)), refPlan: legacyPlan };
	await storage.put(`execution:${aliases.execution.id}`, legacy);
	let writes = 0;
	world.network.serve('github.com', request => {
		if (FakeGitHub.pushes(request)) writes++;
		return world.github.git(request);
	});
	world.network.serve('api.github.com', request => {
		if (request.method === 'POST' && new URL(request.url).pathname.endsWith('/git/tags')) writes++;
		return world.github.handle(request);
	});
	const api = bearer(world, token);
	const replay = () => api('/api/workflow/refs-plan', { executionId: aliases.execution.id });
	const confirm = () => api('/api/workflow/refs-complete', { executionId: aliases.execution.id });
	world.github.recordTag(repository, 'v1.2.3', 'd'.repeat(40), plan.distribution.commit, true);
	expect((await replay()).status).toBe(422);
	repository.refs.set('tags/v1.2.3', defined(versionTag).oid);
	repository.refs.set('tags/v1.2', source);
	expect((await replay()).status).toBe(422);
	expect(repository.refs.get('tags/v1.2')).toBe(source);
	repository.refs.delete('tags/v1.2');
	expect((await replay()).status).toBe(422);
	expect(repository.refs.has('tags/v1.2')).toBe(false);
	expect((await coordinator.execution(aliases.execution.id))?.refPlan).toEqual(legacyPlan);
	repository.refs.set('tags/v1.2', plan.distribution.commit);
	const result = await replay();
	expect(result.status, JSON.stringify(result.body)).toBe(200);
	expect(result.body).toEqual(aliasPlan);
	expect((await coordinator.execution(aliases.execution.id))?.refPlan).toEqual(aliasPlan);
	await storage.put(`execution:${aliases.execution.id}`, { ...legacy, publications: [] });
	expect((await confirm()).body).toEqual(aliasPlan);
	expect((await coordinator.execution(aliases.execution.id))?.publications).toContainEqual(
		expect.objectContaining({ id: 'refs:aliases', outcome: 'succeeded' }),
	);
	repository.refs.delete('tags/v1');
	repository.refs.delete('tags/v1.2');
	expect((await replay()).status).toBe(422);
	expect((await confirm()).status).toBe(422);
	expect(repository.refs.has('tags/v1.2')).toBe(false);
	expect(writes).toBe(0);
	const workflow = defined(aliases.execution.workflow);
	const corrected = { ...releaseExecution.execution, sourceSha: plan.distribution.ancestryCommit, refPlan: plan };
	const refs = { ...defined(workflow.refs), phase: 'version' as const };
	const version = { ...aliases.execution, workflow: { ...workflow, refs } };
	expect(releasePublicationCommit(aliases.execution, corrected)).toBe(plan.distribution.commit);
	expect(releasePublicationCommit(version, corrected)).toBe(corrected.sourceSha);
});

test('distribution publication requires a plan and confirmation even when a patch tag exists', async () => {
	const { coordinator, releaseExecution, repository, source } = await fixture();
	const { execution: { id }, identity } = releaseExecution;
	const reason = 'Confirm distribution refs and ancestry before publishing the release';
	world.github.recordTag(repository, 'v1.2.3', 'd'.repeat(40), source, true);
	await expect(coordinator.publishRelease(id, identity)).rejects.toThrow(reason);
	expect(repository.releases).toEqual([]);
});

test('reconciliation refuses a source release when distribution publication has no authorized plan', async () => {
	const { coordinator, releaseExecution, repository, source } = await fixture();
	world.github.recordTag(repository, 'v1.2.3', 'd'.repeat(40), source, true);
	recordRelease(repository, source, ownerId);
	await completeRun(repository, releaseExecution.identity.runId, 'failure');
	const reconciled = await coordinator.execution(releaseExecution.execution.id);
	expect(reconciled?.state).toBe('failed');
	expect(reconciled?.release).toBeUndefined();
	expect(reconciled?.refPlan).toBeUndefined();
});

for (const problem of ['missing ancestry', 'different signed tag object']) {
	test(`publication rechecks confirmed distribution refs after ${problem}`, async () => {
		const { coordinator, releaseExecution, repository, source } = await fixture();
		const plan = await coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files);
		if (!plan.distribution) throw new Error('Expected distribution');
		if (problem === 'missing ancestry') repository.refs.set('heads/master', source);
		else world.github.recordTag(repository, 'v1.2.3', 'd'.repeat(40), plan.distribution.commit, true);
		await expect(coordinator.publishRelease(releaseExecution.execution.id, releaseExecution.identity)).rejects.toThrow(
			problem === 'missing ancestry'
				? 'Distribution ancestry did not land'
				: 'Distribution tag object differs from the signed plan',
		);
		expect(repository.releases).toEqual([]);
	});
}

test('reconciliation after an ambiguous release response keeps the frozen target when master advances', async () => {
	const { coordinator, releaseExecution, repository, source, settings, signer } = await fixture({ immutable: false });
	const plan = await coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files);
	if (!plan.distribution) throw new Error('Expected distribution');
	await expect(coordinator.publishRelease(releaseExecution.execution.id, releaseExecution.identity)).rejects.toThrow(
		'Published GitHub release is not immutable',
	);
	expect((await coordinator.execution(releaseExecution.execution.id))?.release).toBeUndefined();
	expect(repository.releases).toHaveLength(1);
	settings.immutable = true;
	const newer = world.github.push(repository, { 'README.md': '# next work\n' }, 'Continue development');
	await completeRun(repository, releaseExecution.identity.runId, 'failure');
	const reconciled = await coordinator.execution(releaseExecution.execution.id);
	expect(reconciled?.state).toBe('succeeded');
	expect(reconciled?.sourceSha).toBe(source);
	expect(reconciled?.refPlan).toEqual(plan);
	expect(reconciled?.release?.commit).toBe(plan.distribution.commit);
	expect(world.github.head(repository)).toBe(newer.sha);
	expect(repository.releases).toHaveLength(1);
	expect(signer.calls).toHaveLength(3);
});

for (const problem of ['missing ancestry', 'different signed tag object']) {
	test(`reconciliation refuses a distribution release with ${problem}`, async () => {
		const { coordinator, releaseExecution, repository, source } = await fixture();
		const plan = await coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files);
		if (!plan.distribution) throw new Error('Expected distribution');
		if (problem === 'missing ancestry') repository.refs.set('heads/master', source);
		else world.github.recordTag(repository, 'v1.2.3', 'd'.repeat(40), plan.distribution.commit, true);
		recordRelease(repository, plan.distribution.commit, ownerId);
		await completeRun(repository, releaseExecution.identity.runId, 'failure');
		const reconciled = await coordinator.execution(releaseExecution.execution.id);
		expect(reconciled?.state).toBe('failed');
		expect(reconciled?.release).toBeUndefined();
		expect(reconciled?.refPlan).toEqual(plan);
	});
}

for (const problem of ['none', 'deleted release', 'mutable release', 'moved tag']) {
	test(`native reconciliation revalidates an existing release receipt: ${problem}`, async () => {
		const { coordinator, releaseExecution, repository, source, distribution, settings, run } = await nativePublication({
			moveTagOnReleaseRead: problem === 'moved tag',
		});
		const reported = await coordinator.report(
			releaseExecution.execution.id,
			releaseExecution.identity,
			[{
				id: `github-release:${repository.name}`,
				manager: 'github-release',
				name: repository.name,
				version: 'v1.2.3',
				outcome: 'succeeded',
				required: true,
			}],
			[],
		);
		expect(reported.release?.commit).toBe(source);
		if (problem === 'deleted release') repository.releases.length = 0;
		if (problem === 'mutable release') settings.immutable = false;
		await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
		await world.wait(2000);
		const completed = await coordinator.execution(releaseExecution.execution.id);
		if (problem === 'none') {
			expect(completed?.state).toBe('succeeded');
			expect(completed?.release?.commit).toBe(distribution.sha);
		} else {
			expect(completed?.state).not.toBe('succeeded');
			expect(completed?.refPlan).toBeUndefined();
			expect(completed?.publications.some(p => p.id === 'refs:release' && p.outcome === 'succeeded')).toBe(false);
		}
	});
}

for (const companion of ['missing', 'wrong commit', 'unsigned', 'correct']) {
	test(`native reconciliation requires companion module tags: ${companion}`, async () => {
		const { coordinator, releaseExecution, repository, source, distribution, run } = await nativePublication({
			companion: true,
		});
		if (companion !== 'missing') {
			world.github.recordTag(
				repository,
				'go/v1.2.3',
				'c'.repeat(40),
				companion === 'wrong commit' ? source : distribution.sha,
				companion !== 'unsigned',
			);
		}
		await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
		await world.wait(2000);
		const completed = await coordinator.execution(releaseExecution.execution.id);
		if (companion === 'correct') {
			expect(completed?.state).toBe('succeeded');
			expect(completed?.refPlan?.changes.map(change => change.name)).toEqual(['v1.2.3', 'go/v1.2.3']);
		} else {
			expect(completed?.state).not.toBe('succeeded');
			expect(completed?.refPlan).toBeUndefined();
		}
	});
}

for (const receipt of [false, true]) {
	test(`cancelled service distribution reconciles with existing release receipt ${receipt}`, async () => {
		const { coordinator, releaseExecution, repository } = await fixture();
		const plan = await coordinator.refs(releaseExecution.execution.id, releaseExecution.identity, files);
		if (!plan.distribution) throw new Error('Expected distribution');
		if (receipt) await coordinator.publishRelease(releaseExecution.execution.id, releaseExecution.identity);
		else {
			recordRelease(repository, plan.distribution.commit, botId);
		}
		await coordinator.cancel(releaseExecution.execution.id, { kind: 'admin', subject: 'maintainer' });
		const completed = await coordinator.recover(releaseExecution.execution.id, 'reconcile', {
			kind: 'admin',
			subject: 'maintainer',
		});
		expect(completed.state).toBe('succeeded');
		expect(completed.reason).toBeUndefined();
		expect(completed.release?.commit).toBe(plan.distribution.commit);
	});
}

test('native reconciliation rejects a companion tag moved during the release read', async () => {
	const { coordinator, releaseExecution, repository, distribution, run } = await nativePublication({
		companion: true,
		moveCompanionOnReleaseRead: true,
	});
	world.github.recordTag(repository, 'go/v1.2.3', 'c'.repeat(40), distribution.sha, true);
	await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
	await world.wait(2000);
	const completed = await coordinator.execution(releaseExecution.execution.id);
	expect(completed?.state).not.toBe('succeeded');
	expect(completed?.refPlan).toBeUndefined();
});
