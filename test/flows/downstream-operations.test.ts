import { expect, spyOn, test } from 'bun:test';
import type { Repository } from '@root/test/support/github.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { editableConfiguration, publishWorkflow } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Automation } from '@/automation/service.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { createExecution } from '@/release/domain/execution/execution.ts';
import { executionTriggerKey, parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';

let world: World;
eachWorld(created => {
	world = created;
});

async function releaseExecution(
	{
		enqueue = true,
		sharedPrerequisite = false,
		published = true,
		files = {},
		npmRef,
		npmNeeds,
		buildPublishes = false,
		buildNeeds,
	}: {
		enqueue?: boolean;
		sharedPrerequisite?: boolean;
		published?: boolean;
		files?: Record<string, string>;
		npmRef?: string;
		npmNeeds?: string[];
		buildPublishes?: boolean;
		buildNeeds?: string[];
	} = {},
) {
	const config = editableConfiguration();
	config.streams.main.workflows = {
		npm: {
			file: 'npm.yml',
			needs: npmNeeds ?? (sharedPrerequisite ? ['release', 'build'] : ['release']),
			...(published || buildPublishes ? {} : { publications: ['pkg:npm/widget'] }),
			...(npmRef ? { ref: npmRef } : {}),
		},
		...(sharedPrerequisite
			? {
				build: {
					file: 'build.yml',
					...(buildNeeds ? { needs: buildNeeds } : {}),
					...(buildPublishes ? { publications: ['pkg:npm/widget'] } : {}),
				},
				unrelated: { file: 'lint.yml' },
			}
			: {}),
		'github-release': { file: 'release.yml', needs: sharedPrerequisite ? ['npm', 'build'] : ['npm'] },
	};
	if (!published) config.streams.main.packages = undefined;
	const repository = world.github.create('octo/continuations', {
		'package.json': JSON.stringify({ name: 'widget', version: '1.0.0' }),
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/publish.yml': publishWorkflow,
		'.github/workflows/build.yml': publishWorkflow,
		'.github/workflows/lint.yml': publishWorkflow,
		'.github/workflows/npm.yml': publishWorkflow,
		'.github/workflows/release.yml': publishWorkflow,
		...files,
	});
	if (published) world.npm.publish('widget', '1.0.0');
	const app = await world.run(Automation);
	const stored = await world.run(app.catalog.discover(repository.name, repository.id));
	const ready = await world.run(requireReady(stored));
	const execution = await world.run(
		createExecution(ready, {
			stream: defaultStreamName,
			operation: 'release',
			trigger: parseExecutionTrigger(`release:1.0.0:${stored.sha}`),
			sourceSha: stored.sha,
			version: '1.0.0',
		}),
	);
	execution.state = 'running';
	execution.runId = 9001;
	execution.runAttempt = 1;
	repository.runs.push({
		id: 9001,
		path: '.github/workflows/publish.yml',
		event: 'workflow_dispatch',
		headSha: stored.sha,
		headBranch: 'master',
		status: 'completed',
		conclusion: 'success',
		attempt: 1,
		title: 'Check',
		inputs: {},
	});
	const coordinator = world.coordinator(repository);
	if (enqueue) await coordinator.enqueue(execution);
	return {
		repository,
		app,
		execution,
		coordinator,
		storage: world.coordinators.instance(String(repository.id)).storage,
	};
}

async function executions(repository: Repository) {
	return (await world.coordinator(repository).exportJournal()).filter(entry => entry.key.startsWith('execution:')).map(
		entry => decodeExecutionV1(entry.value),
	);
}

test('a completed release dispatches its dependent workflow', async () => {
	const { repository, execution } = await releaseExecution();
	await world.wait(20_000);
	const child = (await executions(repository)).find(run => run.operation === 'npm');
	if (!child) throw new Error('Expected npm execution');
	expect(child && executionTriggerKey(child.trigger)).toBe(executionTriggerKey(execution.trigger));
	expect(child?.sourceSha).toBe(execution.sourceSha);
	expect(child?.version).toBe(execution.version);
	expect(repository.runs.some(run => run.path.endsWith('release.yml'))).toBe(false);
	await world.wait(20_000);
	const npmRun = repository.runs.find(run => run.path.endsWith('npm.yml'));
	if (!npmRun) throw new Error('Expected npm dispatch');
	npmRun.status = 'completed';
	npmRun.conclusion = 'success';
	await world.wait(60_000);
	const release = (await executions(repository)).find(run => run.operation === 'github-release');
	expect(repository.runs.some(run => run.path.endsWith('release.yml'))).toBe(true);
	expect(release?.dependencies).toEqual([child?.id]);
	expect(release?.sourceSha).toBe(execution.sourceSha);
	expect(release?.version).toBe(execution.version);
});

for (
	const { change, version, dispatched, state } of [
		{ change: 'dependency update', version: '1.0.0', dispatched: true, state: 'running' },
		{ change: 'version bump', version: '1.0.1', dispatched: false, state: 'failed' },
	]
) {
	test(`a ${change} after the release succeeded ${dispatched ? 'keeps' : 'stops'} its dependent workflow`, async () => {
		const { repository, execution } = await releaseExecution();
		world.github.push(repository, {
			'package.json': JSON.stringify({ name: 'widget', version, dependencies: { 'left-pad': '1.3.0' } }),
		}, `Apply a ${change}`);
		await world.wait(40_000);
		const npm = (await executions(repository)).find(run => run.operation === 'npm');
		expect(repository.runs.some(run => run.path.endsWith('npm.yml'))).toBe(dispatched);
		expect([npm?.sourceSha, npm?.state]).toEqual([execution.sourceSha, state]);
	});
}

test('a dependency update keeps the dependent workflow of a release from a changelog correction branch', async () => {
	const { repository, execution, coordinator } = await releaseExecution({ enqueue: false });
	const base = execution.sourceSha, pullRequestBranch = 'release/main/changelog';
	repository.refs.set(`heads/${pullRequestBranch}`, base);
	const { sha: head } = world.github.push(
		repository,
		{ 'CHANGELOG.md': '# 1.0.0\n' },
		'Correct the changelog',
		pullRequestBranch,
	);
	await coordinator.enqueue({
		...execution,
		sourceSha: head,
		changelogCorrection: { base, head, pullRequestBranch },
	});
	world.github.push(repository, {
		'package.json': JSON.stringify({ name: 'widget', version: '1.0.0', dependencies: { 'left-pad': '1.3.0' } }),
	}, 'Update dependencies');
	await world.wait(40_000);
	const npm = (await executions(repository)).find(run => run.operation === 'npm');
	expect([npm?.sourceSha, npm?.state, npm?.reason]).toEqual([head, 'running', undefined]);
});

test('a workflow change after the release succeeded stops its dependent workflow', async () => {
	const { repository } = await releaseExecution();
	world.github.push(
		repository,
		{ '.github/workflows/npm.yml': `${publishWorkflow}# changed\n` },
		'Change npm workflow',
	);
	await world.wait(40_000);
	const npm = (await executions(repository)).find(run => run.operation === 'npm');
	expect(npm?.state).toBe('failed');
	expect(npm?.reason).toContain('trigger the operation again');
});

async function unfinishedRelease(files: Record<string, string> = {}, npmRef?: string) {
	const release = await releaseExecution({ published: false, files, npmRef });
	const { repository, storage, execution, app } = release;
	const npm = (await executions(repository)).find(run => run.operation === 'npm');
	if (!npm) throw new Error('Expected npm execution');
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	await storage.put(`execution:${npm.id}`, { ...npm, state: 'failed', attempts: 1 });
	const push = async (files: Record<string, string | null>) => {
		const pushed = world.github.push(repository, files, 'Move the branch');
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(16_000);
		expect((await world.run(app.store.repositories.get(repository.id)))?.sha).toBe(pushed.sha);
		return pushed;
	};
	const releases = async () => (await executions(repository)).filter(run => run.operation === 'release');
	const retry = () => release.coordinator.recover(npm.id, 'retry', { kind: 'admin', subject: 'admin' });
	return { ...release, npm, push, releases, retry };
}
const dependencyUpdate = (dependency: string) => ({
	'package.json': JSON.stringify({ name: 'widget', version: '1.0.0', dependencies: { [dependency]: '1.3.0' } }),
});

test('a pushed dependency update starts no second release while a failed dependent publication can retry', async () => {
	const { execution, push, releases, retry, repository, npm } = await unfinishedRelease();
	await push(dependencyUpdate('left-pad'));
	expect((await releases()).map(run => run.id)).toEqual([execution.id]);
	await retry();
	await world.wait(16_000);
	const run = repository.runs.find(entry => entry.path.endsWith('npm.yml'));
	expect(run?.inputs.beepboop_execution_id).toBe(npm.id);
});

test('a push resumes a dependent publication that stopped before it ran', async () => {
	const { repository, execution, storage } = await releaseExecution({ published: false });
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	const workflow = '.github/workflows/npm.yml';
	world.github.push(repository, { [workflow]: `${publishWorkflow}# changed\n` }, 'Change npm workflow');
	await world.wait(40_000);
	const npm = (await executions(repository)).find(run => run.operation === 'npm');
	expect([npm?.state, npm?.attempts]).toEqual(['failed', 0]);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	const stopped = await executions(repository);
	expect(stopped.find(run => run.id === npm?.id)?.state).toBe('failed');
	const duplicate = stopped.find(run => run.operation === 'release' && run.state === 'awaiting-approval');
	if (!duplicate) throw new Error('Expected a replacement release');

	world.github.push(repository, { 'NOTES.md': 'Unrelated\n' }, 'Add notes');
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	expect((await executions(repository)).find(run => run.id === duplicate.id)?.state).toBe('awaiting-approval');

	world.github.push(
		repository,
		{ [workflow]: publishWorkflow, ...dependencyUpdate('left-pad') },
		'Restore npm workflow',
	);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(40_000);
	const resumed = await executions(repository);
	expect(resumed.find(run => run.id === npm?.id)?.state).toBe('running');
	expect(repository.runs.filter(run => run.path.endsWith('npm.yml')).map(run => run.inputs.beepboop_execution_id))
		.toEqual([npm?.id]);
	const replaced = resumed.filter(run => run.sourceSha === duplicate.sourceSha);
	expect(replaced.map(run => [run.operation, run.state]).sort()).toEqual<string[][]>([
		['github-release', 'cancelled'],
		['npm', 'cancelled'],
		['release', 'cancelled'],
	]);
});

test('an unapproved newer release leaves a dependent publication retryable', async () => {
	const { push, retry, app, repository, coordinator, npm } = await unfinishedRelease();
	const newer = await push(dependencyUpdate('left-pad'));
	const ready = await world.run(requireReady(await world.run(app.catalog.discover(repository.name, repository.id))));
	const release = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'release',
		trigger: { kind: 'release', version: '1.0.0', sourceSha: newer.sha },
		sourceSha: newer.sha,
		version: '1.0.0',
	}));
	await coordinator.enqueue(release);
	expect((await executions(repository)).find(run => run.id === release.id)?.state).toBe('awaiting-approval');
	await retry();
	await world.wait(16_000);
	expect(repository.runs.find(run => run.path.endsWith('npm.yml'))?.inputs.beepboop_execution_id).toBe(npm.id);
});

test('a push resumes the other dependent operations when one workflow ref is gone', async () => {
	const { repository, execution, storage } = await releaseExecution({
		sharedPrerequisite: true,
		published: false,
		npmRef: 'publishing',
	});
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	for (const run of await executions(repository)) {
		if (run.operation === 'npm' || run.operation === 'build') {
			await storage.put(`execution:${run.id}`, { ...run, state: 'failed' });
		}
	}
	const logs = loggedErrors();
	world.github.push(repository, dependencyUpdate('left-pad'), 'Move the branch');
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	const states = new Map<string, string>(
		(await executions(repository)).filter(run => run.sourceSha === execution.sourceSha).map(
			run => [run.operation, run.state],
		),
	);
	expect([states.get('npm'), states.get('build')]).toEqual(['failed', 'running']);
	expect(logs.events()).toContainEqual(expect.objectContaining({ event: 'dependent-operation.resume-failed' }));
});

for (
	const { base, resumed } of [{ base: 'succeeded', resumed: 'running' }, { base: 'failed', resumed: 'failed' }] as const
) {
	test(`a push finds a prerequisite ${resumed} after its own prerequisite ${base}`, async () => {
		const { repository, execution, storage } = await releaseExecution({
			sharedPrerequisite: true,
			published: false,
			buildNeeds: ['unrelated'],
		});
		await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
		const planned = await executions(repository);
		const build = planned.find(run => run.operation === 'build');
		const prerequisite = planned.find(run => run.operation === 'unrelated');
		if (!build || !prerequisite) throw new Error('Expected both prerequisites');
		await storage.put(`execution:${build.id}`, { ...build, state: 'failed' });
		await storage.put(`execution:${prerequisite.id}`, { ...prerequisite, state: base, attempts: 1 });
		world.github.push(repository, dependencyUpdate('left-pad'), 'Move the branch');
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(16_000);
		expect((await executions(repository)).find(run => run.id === build.id)?.state).toBe(resumed);
	});
}

test('a push starts a new release after the dependent publication was cancelled', async () => {
	const { coordinator, npm, push, releases, storage } = await unfinishedRelease();
	await storage.put(`execution:${npm.id}`, { ...npm, state: 'ready' });
	await coordinator.cancel(npm.id, { kind: 'admin', subject: 'admin' });
	const updated = await push(dependencyUpdate('left-pad'));
	expect((await releases()).map(run => run.sourceSha)).toContain(updated.sha);
});

test('a GitHub outage defers a stalled prerequisite until the push is processed again', async () => {
	const { repository, execution, storage } = await releaseExecution({ sharedPrerequisite: true });
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	const build = (await executions(repository)).find(run => run.operation === 'build');
	if (!build) throw new Error('Expected a build');
	await storage.put(`execution:${build.id}`, { ...build, state: 'failed' });
	const github = (request: Request) => world.github.handle(request);
	world.network.serve(
		'api.github.com',
		request =>
			new URL(request.url).pathname.includes(`/compare/${execution.sourceSha}...`)
				? Response.json({ message: 'Unicorn' }, { status: 502 })
				: github(request),
	);
	loggedErrors();
	world.github.push(repository, dependencyUpdate('left-pad'), 'Move the branch');
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	const state = async () => (await executions(repository)).find(run => run.id === build.id)?.state;
	expect(await state()).toBe('failed');
	world.network.serve('api.github.com', github);
	await world.wait(120_000);
	expect(await state()).toBe('running');
});

test('an interrupted resume leaves the duplicate release and the stalled publication untouched', async () => {
	const { repository, execution, storage, coordinator, app } = await releaseExecution({ published: false });
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	const npm = (await executions(repository)).find(run => run.operation === 'npm');
	if (!npm) throw new Error('Expected npm execution');
	await storage.put(`execution:${npm.id}`, { ...npm, state: 'failed' });
	const newer = world.github.push(repository, dependencyUpdate('left-pad'), 'Move the branch');
	const ready = await world.run(requireReady(await world.run(app.catalog.discover(repository.name, repository.id))));
	await storage.put(`execution:${npm.id}`, { ...npm, state: 'failed' });
	const duplicate = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'release',
		trigger: { kind: 'release', version: '1.0.0', sourceSha: newer.sha },
		sourceSha: newer.sha,
		version: '1.0.0',
	}));
	await coordinator.enqueue(duplicate);
	const states = async () =>
		(await executions(repository)).filter(run => run.sourceSha === newer.sha || run.id === npm.id)
			.map(run => `${run.operation} ${run.state}`).sort();
	expect(await coordinator.resumableDependentOperations(defaultStreamName)).toEqual({
		resumable: [npm.id],
		duplicates: [duplicate.id],
	});
	const before = await states();
	const put = storage.put.bind(storage);
	const failure = spyOn(storage, 'put').mockImplementation(async (key, value) => {
		const keys = typeof key === 'string' ? [key] : Object.keys(key);
		if (keys.includes(`execution:${npm.id}`)) throw new Error('Interrupted resume write');
		return typeof key === 'string' ? put(key, value) : put(key);
	});
	await expect(coordinator.resumeDependentOperations(repository.id, defaultStreamName, [npm.id], [duplicate.id]))
		.rejects.toThrow();
	failure.mockRestore();
	expect(await states()).toEqual(before);
	await coordinator.resumeDependentOperations(repository.id, defaultStreamName, [npm.id], [duplicate.id]);
	expect(await states()).toEqual(['github-release cancelled', 'npm cancelled', 'npm ready', 'release cancelled']);
});

test('a resume keeps a release that appeared after the GitHub check', async () => {
	const { repository, npm, coordinator, storage, execution } = await unfinishedRelease();
	await storage.put(`execution:${npm.id}`, { ...npm, state: 'failed', attempts: 0 });
	const { resumable, duplicates } = await coordinator.resumableDependentOperations(defaultStreamName);
	const id = executionIdentifier.make('d'.repeat(64));
	await storage.put(`execution:${id}`, {
		...execution,
		id,
		state: 'awaiting-approval',
		runId: undefined,
		runAttempt: undefined,
		createdAt: execution.createdAt + 1,
	});
	await coordinator.resumeDependentOperations(repository.id, defaultStreamName, resumable, duplicates);
	const runs = await executions(repository);
	expect([npm.id, id].map(expected => runs.find(run => run.id === expected)?.state)).toEqual([
		'ready',
		'awaiting-approval',
	]);
});

test('a push leaves a dependent publication alone when its workflow run failed', async () => {
	const { repository, npm, push } = await unfinishedRelease();
	await push(dependencyUpdate('left-pad'));
	expect((await executions(repository)).find(run => run.id === npm.id)?.state).toBe('failed');
	expect(repository.runs.some(run => run.path.endsWith('npm.yml'))).toBe(false);
});

test('a prerequisite of the release graph that publishes holds back a second release', async () => {
	const { repository, execution, storage } = await releaseExecution({
		sharedPrerequisite: true,
		published: false,
		buildPublishes: true,
	});
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	world.github.push(repository, dependencyUpdate('left-pad'), 'Move the branch');
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	expect((await executions(repository)).filter(run => run.operation === 'release').map(run => run.id)).toEqual([
		execution.id,
	]);
});

test('a push starts a new release when the dependent publication runs from another branch', async () => {
	const { push, releases } = await unfinishedRelease({}, 'publishing');
	const updated = await push(dependencyUpdate('left-pad'));
	expect((await releases()).map(run => run.sourceSha)).toContain(updated.sha);
});

test('a publication outside the release graph does not prevent a replacement release', async () => {
	const { repository, execution, storage } = await releaseExecution({
		sharedPrerequisite: true,
		published: false,
		npmNeeds: ['build'],
	});
	expect((await executions(repository)).some(run => run.operation === 'npm')).toBe(false);
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	const updated = world.github.push(repository, dependencyUpdate('left-pad'), 'Move the branch');
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	expect((await executions(repository)).filter(run => run.operation === 'release').map(run => run.sourceSha)).toContain(
		updated.sha,
	);
});

test('a failed GitHub comparison defers one stream, starts the other and is checked again', async () => {
	const { execution, app, repository, releases, retry } = await unfinishedRelease();
	const main = execution.configuration.streams[defaultStreamName];
	if (!main?.release.workflow) throw new Error('Expected a release workflow');
	const config = {
		...execution.configuration,
		streams: {
			[defaultStreamName]: { ...main, packages: ['pkg:npm/widget'], mustPublish: ['pkg:npm/widget'] },
			gadget: {
				...main,
				packages: ['pkg:npm/gadget'],
				mustPublish: ['pkg:npm/gadget'],
				release: { ...main.release, workflow: { file: 'gadget.yml', publications: ['pkg:npm/gadget'] } },
				workflows: {},
			},
		},
	};
	const storage = world.coordinators.instance(String(repository.id)).storage;
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded', configuration: config });
	const npm = (await executions(repository)).find(run => run.operation === 'npm');
	if (!npm) throw new Error('Expected npm execution');
	await storage.put(`execution:${npm.id}`, { ...npm, configuration: config });
	const github = (request: Request) => world.github.handle(request);
	world.network.serve(
		'api.github.com',
		request =>
			new URL(request.url).pathname.includes(`/compare/${execution.sourceSha}...`)
				? Response.json({ message: 'Unicorn' }, { status: 502 })
				: github(request),
	);
	const logs = loggedErrors();
	const pushed = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/gadget.yml': publishWorkflow.replace('stream: main', 'stream: gadget'),
		'gadget/package.json': JSON.stringify({ name: 'gadget', version: '1.0.0' }),
		...dependencyUpdate('left-pad'),
	}, 'Add a second stream');
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	expect((await releases()).map(run => [String(run.stream), run.sourceSha]).sort()).toEqual([
		['gadget', pushed.sha],
		['main', execution.sourceSha],
	]);
	expect(logs.events()).toContainEqual(expect.objectContaining({ event: 'dependent-publications.failed' }));
	const diagnostics = async () =>
		(await world.run(app.store.repositories.get(repository.id)))?.diagnostics.filter(entry =>
			entry.code === 'dependents-unchecked'
		).map(entry => entry.subject);
	expect(await diagnostics()).toEqual([{ kind: 'stream', name: defaultStreamName }]);
	world.network.serve('api.github.com', github);
	await world.wait(120_000);
	expect(await diagnostics()).toEqual([]);
	await retry();
});

test('a released package that turns private at a new version stops the dependent publication and starts a new release', async () => {
	const gadget = (fields: Record<string, unknown>) => ({
		'gadget/package.json': JSON.stringify({ name: 'gadget', ...fields }),
	});
	const { push, releases, retry } = await unfinishedRelease(gadget({ version: '1.0.0' }));
	const updated = await push(gadget({ version: '1.0.1', private: true }));
	await expect(retry()).rejects.toThrow('trigger the operation again');
	expect((await releases()).map(run => run.sourceSha)).toContain(updated.sha);
});

test('deleting a released package stops the dependent publication and starts a new release', async () => {
	const { push, releases, retry } = await unfinishedRelease({
		'gadget/package.json': JSON.stringify({ name: 'gadget', version: '1.0.0' }),
	});
	const updated = await push({ 'gadget/package.json': null });
	await expect(retry()).rejects.toThrow('trigger the operation again');
	expect((await releases()).map(run => run.sourceSha)).toContain(updated.sha);
});

test('a dependency update starts no second release while a changelog correction PR is open', async () => {
	const { execution, push, releases, repository, storage } = await unfinishedRelease();
	const base = execution.sourceSha, pullRequestBranch = 'release/main/changelog';
	repository.refs.set(`heads/${pullRequestBranch}`, base);
	const { sha: head } = world.github.push(
		repository,
		{ 'CHANGELOG.md': '# 1.0.0\n' },
		'Correct the changelog',
		pullRequestBranch,
	);
	await storage.put(`execution:${execution.id}`, {
		...execution,
		state: 'succeeded',
		sourceSha: head,
		changelogCorrection: { base, head, pullRequestBranch },
	});
	await push(dependencyUpdate('left-pad'));
	expect((await releases()).map(run => run.id)).toEqual([execution.id]);
});

test('a restored workflow starts a new release when a newer release used another workflow', async () => {
	const { execution, push, releases, storage } = await unfinishedRelease();
	const changed = await push({ '.github/workflows/npm.yml': `${publishWorkflow}# changed\n` });
	const newer = (await releases()).find(run => run.sourceSha === changed.sha);
	if (!newer) throw new Error('Expected a release of the changed workflow');
	await storage.put(`execution:${newer.id}`, {
		...newer,
		state: 'succeeded',
		createdAt: execution.createdAt + 1000,
	});
	const restored = await push({ '.github/workflows/npm.yml': publishWorkflow, ...dependencyUpdate('left-pad') });
	expect((await releases()).map(run => run.sourceSha)).toContain(restored.sha);
});

test('a package added at the released version starts a new release that includes it', async () => {
	const { push, releases } = await unfinishedRelease();
	const added = await push({
		'gadget/package.json': JSON.stringify({ name: 'gadget', version: '1.0.0' }),
	});
	expect((await releases()).map(run => run.sourceSha)).toContain(added.sha);
});

test('a pushed workflow change starts a new release when the failed dependent publication cannot retry', async () => {
	const { push, releases, retry } = await unfinishedRelease();
	const changed = await push({ '.github/workflows/npm.yml': `${publishWorkflow}# changed\n` });
	expect((await releases()).map(run => run.sourceSha)).toContain(changed.sha);
	await expect(retry()).rejects.toThrow('trigger the operation again');
});

test('a dependent publication stays stopped after a newer release of its version', async () => {
	const { execution, push, retry, app, repository, coordinator, storage } = await unfinishedRelease();
	const newer = await push(dependencyUpdate('left-pad'));
	const ready = await world.run(requireReady(await world.run(app.catalog.discover(repository.name, repository.id))));
	const release = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'release',
		trigger: { kind: 'release', version: '1.0.0', sourceSha: newer.sha },
		sourceSha: newer.sha,
		version: '1.0.0',
	}));
	await coordinator.enqueue(release);
	await storage.put(`execution:${release.id}`, { ...release, state: 'succeeded' });
	await push(dependencyUpdate('is-even'));
	expect(execution.sourceSha).not.toBe(newer.sha);
	await expect(retry()).rejects.toThrow('trigger the operation again');
});

test('an old release creates its missing continuation only on targeted recovery', async () => {
	const { repository, execution, coordinator, storage } = await releaseExecution();
	const initial = await executions(repository);
	const npm = initial.find(run => run.operation === 'npm');
	const github = initial.find(run => run.operation === 'github-release');
	if (!npm || !github) throw new Error('Expected planned executions');
	await storage.delete(`execution:${github.id}`);
	await storage.put(`execution:${npm.id}`, { ...npm, state: 'succeeded' });
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	await world.wait(20_000);
	expect(await executions(repository)).toHaveLength(2);
	await coordinator.recover(execution.id, 'reconcile', { kind: 'admin', subject: 'admin' });
	await coordinator.recover(execution.id, 'reconcile', { kind: 'admin', subject: 'admin' });
	const repaired = await executions(repository);
	expect(repaired).toHaveLength(3);
	expect(repaired.find(run => run.id === npm.id)?.state).toBe('succeeded');
	expect(repaired.find(run => run.id === github.id)?.dependencies).toEqual([npm.id]);
});

test('an interrupted plan leaves no runnable operations and can be retried', async () => {
	const { coordinator, execution, repository, storage } = await releaseExecution({ enqueue: false });
	const put = storage.put.bind(storage);
	const failure = spyOn(storage, 'put').mockImplementation(async (key, value) => {
		if (typeof key === 'string') return put(key, value);
		if (Object.keys(key).includes(`execution:${execution.id}`)) throw new Error('Interrupted plan write');
		return put(key);
	});
	await expect(coordinator.enqueue(execution)).rejects.toThrow();
	failure.mockRestore();
	expect(await executions(repository)).toHaveLength(0);
	await coordinator.enqueue(execution);
	expect((await executions(repository)).map(run => run.operation).sort()).toEqual<string[]>([
		'github-release',
		'npm',
		'release',
	]);
});

test('a shared prerequisite is planned once and unrelated workflows stay out of the release', async () => {
	const { repository } = await releaseExecution({ sharedPrerequisite: true });
	const planned = await executions(repository);
	expect(planned.map(run => run.operation).sort()).toEqual<string[]>(['build', 'github-release', 'npm', 'release']);
	const build = planned.find(run => run.operation === 'build');
	if (!build) throw new Error('Expected shared build');
	for (const run of planned.filter(run => ['npm', 'github-release'].includes(run.operation))) {
		expect(run.dependencies).toContain(build.id);
	}
});

test('a held release uses workflow metadata from its frozen configuration commit', async () => {
	const { execution, repository, coordinator } = await releaseExecution({ enqueue: false });
	const stream = execution.configuration.streams[defaultStreamName];
	const npm = stream?.workflows.npm;
	if (!npm) throw new Error('Expected npm workflow');
	npm.file = 'new-publish.yml';
	execution.configurationSha = world.github.push(repository, {
		'.github/workflows/new-publish.yml': publishWorkflow,
	}, 'Add npm dispatch workflow').sha;
	await coordinator.enqueue(execution);
	const member = (await executions(repository)).find(run => run.operation === 'npm');
	expect(member?.sourceSha).toBe(execution.sourceSha);
	expect(member?.configurationSha).toBe(execution.configurationSha);
	expect(member?.workflow?.file).toBe(npm.file);
});

test('a new release supersedes pending members but recovering an older plan preserves newer members', async () => {
	const { execution, repository, coordinator, storage, app } = await releaseExecution({ enqueue: false });
	const stream = execution.configuration.streams[defaultStreamName];
	if (!stream) throw new Error('Expected main stream');
	stream.concurrency = 'supersede-pending';
	await coordinator.enqueue(execution);
	const first = await executions(repository);
	const stored = await world.run(app.catalog.discover(repository.name, repository.id));
	const ready = await world.run(requireReady(stored));
	const next = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'release',
		sourceSha: execution.sourceSha,
		version: '1.0.1',
		trigger: parseExecutionTrigger(`release:1.0.1:${execution.sourceSha}`),
	}));
	next.configuration = execution.configuration;
	await coordinator.enqueue(next);
	const runs = await executions(repository);
	for (const member of first.filter(run => run.operation !== 'release')) {
		expect(runs.find(run => run.id === member.id)?.state).toBe('cancelled');
	}
	const missing = first.find(run => run.operation === 'npm');
	if (!missing) throw new Error('Expected older npm execution');
	await storage.delete(`execution:${missing.id}`);
	await storage.put(`execution:${execution.id}`, { ...execution, state: 'succeeded' });
	await coordinator.recover(execution.id, 'reconcile', { kind: 'admin', subject: 'admin' });
	const recovered = await executions(repository);
	expect(recovered.some(run => run.id === missing.id)).toBe(true);
	expect(
		recovered.filter(run =>
			executionTriggerKey(run.trigger) === executionTriggerKey(next.trigger) && run.operation !== 'release'
		).map(run => run.state),
	)
		.toEqual(['ready', 'ready']);
});
