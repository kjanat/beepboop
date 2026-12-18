import { expect, test } from 'bun:test';
import { call } from '@root/test/support/client.ts';
import { defined } from '@root/test/support/defined.ts';
import { executionIdOf, operationOf } from '@root/test/support/execution-ids.ts';
import type { Run } from '@root/test/support/github.ts';
import { ownerId } from '@root/test/support/github.ts';
import { bearer, field } from '@root/test/support/http.ts';
import { prepareReleaseSet, releaseSet } from '@root/test/support/release-sets.ts';
import { editableConfiguration, npmManifest, runWorkflow, widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { Automation } from '@/automation/service.ts';
import { routes } from '@/contract/routes.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { createExecution, inState } from '@/release/domain/execution/execution.ts';
import { releaseSummaries } from '@/release/domain/summaries.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const actor = { kind: 'admin' as const, subject: String(ownerId) };
const stream = defaultStreamName;
const observe = (file: string, ...publications: string[]) => ({ file, mode: 'observe', ref: 'main', publications });
const workflow = runWorkflow('{ push: { branches: [main] } }', 'npm publish');

function branch(id: number, headSha: string, file: string): Run {
	return {
		id,
		path: `.github/workflows/${file}`,
		event: 'push',
		headSha,
		headBranch: 'main',
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: 'Publish',
		inputs: {},
	};
}

test('before reports, only runs targeting the stopped version and their continuations are cancelled', async () => {
	const repository = widget(world.github);
	const config = editableConfiguration();
	const one = 'pkg:npm/widget', two = 'pkg:npm/other';
	config.streams.main.versionScope = 'per-package';
	config.streams.main.packages = [one, two];
	config.streams.main.workflows = {
		widget: observe('widget.yml', one),
		other: observe('other.yml', two),
		both: observe('both.yml', one, two),
		mirror: { file: 'publish.yml', mode: 'dispatch', ref: 'main', publications: [], needs: ['widget'] },
	};
	const sourceSha = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(config),
		'other/package.json': npmManifest('other', '2.0.0'),
		'.github/workflows/widget.yml': workflow,
		'.github/workflows/other.yml': workflow,
		'.github/workflows/both.yml': workflow,
	}, 'Publish independent versions').sha;
	const ready = await world.run(
		Automation.use(service =>
			service.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const coordinator = world.coordinator(repository);
	const version = '1.0.0';
	const release = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream,
			sourceSha,
			version,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version },
		})),
	);
	const begin = async (operation: string, runId: number, version?: string) => {
		const file = `${operation}.yml`;
		const run = branch(runId, sourceSha, file);
		repository.runs.push(run);
		const api = bearer(
			world,
			await world.runToken({
				repository,
				runId,
				file,
				sha: sourceSha,
				event: 'push',
				ref: 'refs/heads/main',
				attempt: 1,
			}),
		);
		return { begun: await api('/api/workflow/begin', { stream, operation, version }), run };
	};
	const register = async (operation: string, runId: number, version?: string) => {
		const { begun, run } = await begin(operation, runId, version);
		expect(begun.body).toMatchObject({ state: 'running', runId });
		const execution = defined(await coordinator.execution(executionIdOf(String(field(begun.body, 'id')))));
		expect(execution.publications).toEqual([]);
		return { execution, run };
	};
	// The initial registration can commit before the first callback attaches runId.
	const early = branch(9000, sourceSha, 'widget.yml');
	repository.runs.push(early);
	const observed = await coordinator.enqueue({
		...await world.run(createExecution(ready, {
			stream,
			sourceSha,
			operation: 'widget',
			observed: true,
			trigger: { kind: 'observed', runId: early.id },
		})),
		refNamespace: 'heads',
	});
	expect(observed.runId).toBeUndefined();
	const first = await register('widget', 9001);
	const second = await register('other', 9002);
	const mixed = await register('both', 9003, '2.0.0');
	const legacy = await register('both', 9005, '2.0.0');
	const { manifestTargets: _targets, ...previous } = legacy.execution;
	await world.coordinators.instance(String(repository.id)).storage.put(`execution:${legacy.execution.id}`, {
		...previous,
		manifestVersions: ['1.0.0', '2.0.0'],
	});
	const mirror = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream,
			sourceSha,
			operation: 'mirror',
			trigger: first.execution.trigger,
		})),
	);
	await coordinator.cancel(release.id, actor, 'release');
	expect((await begin('both', 9004, '2.0.0')).begun.status).toBe(422);
	expect(early.conclusion).toBe('cancelled');
	expect(legacy.run.conclusion).toBe('cancelled');
	expect([first.run.conclusion, second.run.conclusion, mixed.run.conclusion]).toEqual(['cancelled', null, 'cancelled']);
	for (const entry of [first.execution, mixed.execution, mirror]) {
		expect(await coordinator.execution(entry.id)).toMatchObject({ state: 'cancelled', releaseCancelledBy: actor });
	}
	expect(await coordinator.execution(second.execution.id)).toEqual(second.execution);
	const otherVersion = '2.0.0';
	const stopped = defined(await coordinator.execution(mixed.execution.id));
	const widgetPackage = defined(ready.inventory.packages.find(pkg => pkg.name === 'widget'));
	const attention = (published: string, execution = stopped) =>
		releaseSummaries(
			[execution],
			[{
				...ready,
				inventory: { ...ready.inventory, packages: [{ ...widgetPackage, publicationStatus: 'published', published }] },
			}],
		)[0]?.attention;
	expect([attention(version), attention(otherVersion)]).toEqual([true, false]);
	// Without a manifest binding for widget, the declared version still applies to it.
	const partial = { ...stopped, manifestTargets: [{ id: two, version: otherVersion }] };
	expect([attention(version, partial), attention(otherVersion, partial)]).toEqual([false, true]);
	const other = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream,
			sourceSha,
			version: otherVersion,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version: otherVersion },
		})),
	);
	await coordinator.cancel(other.id, actor, 'release');
	await expect(coordinator.recover(mixed.execution.id, 'retry', actor)).rejects.toThrow('Another release is stopped');
	expect(await coordinator.releaseStopped(repository.id, stream, version)).toBe(true);
	expect(await coordinator.releaseStopped(repository.id, stream, otherVersion)).toBe(true);
	expect(mixed.run.attempt).toBe(1);
});

test('a stopped release set blocks later manifest pushes and observations until retry', async () => {
	const { repository, preparation, pull, transport } = await prepareReleaseSet(world);
	const coordinator = world.coordinator(repository);
	await call(routes.executionsCancel, { id: preparation.id, scope: 'release' }, transport);
	world.github.merge(repository, pull.number);
	const config = editableConfiguration();
	config.streams.main.workflows = { widget: observe('widget.yml', 'pkg:npm/widget') };
	const sha = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/widget.yml': workflow,
	}, 'Observe the prepared version').sha;
	const run = branch(9100, sha, 'widget.yml');
	repository.runs.push(run);
	const discover = async () => {
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(1000);
		await coordinator.observeRun(repository.id, run.id);
		await world.wait(1000);
		return (await coordinator.exportJournal()).filter(entry => entry.key.startsWith(Keys.execution.prefix))
			.map(entry => decodeExecutionV1(entry.value)).filter(entry => entry.sourceSha === sha)
			.map(entry => entry.operation).sort();
	};
	expect(await discover()).toEqual([]);
	await call(routes.executionsRecover, { id: preparation.id, recovery: 'retry' }, transport);
	expect(await discover()).toEqual(['release', operationOf('widget')]);
});

test('another preparation cannot enqueue or start a frozen group whose version is stopped', async () => {
	const { repository, preparation, pull } = await prepareReleaseSet(world);
	const coordinator = world.coordinator(repository);
	const ready = await world.run(
		Automation.use(service =>
			service.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const version = '1.1.0', sourceSha = ready.sha;
	const other = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream,
			sourceSha,
			version,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version },
		})),
	);
	await coordinator.cancel(other.id, actor, 'release');
	const prepared = defined(await coordinator.execution(preparation.id));
	expect(prepared.releaseCancelledBy).toBeUndefined();
	await expect(coordinator.enqueue(prepared)).rejects.toThrow('This release was cancelled');
	const merged = world.github.merge(repository, pull.number);
	await expect(coordinator.startReleaseSet(preparation.id, merged.sha)).rejects.toThrow('This release was cancelled');
	expect(world.releaseWorkflow.instances.size).toBe(0);

	// Both owners existed before the first stop. Neither can start work
	// while the other still holds this version.
	await coordinator.cancel(preparation.id, actor, 'release');
	await expect(coordinator.recover(other.id, 'retry', actor)).rejects.toThrow('Another release is stopped');
	const waiting = await coordinator.recover(preparation.id, 'retry', actor);
	expect(waiting.stopProgress).toMatchObject({
		phase: 'waiting-for-overlapping-release',
		released: [version],
		blockers: [{ version }],
	});
	expect(await coordinator.recover(preparation.id, 'retry', actor)).toEqual(waiting);
	expect(await coordinator.releaseStopped(repository.id, stream, version)).toBe(true);
	expect((await coordinator.execution(preparation.id))?.releaseCancelledBy).toBeDefined();
	expect(world.releaseWorkflow.instances.size).toBe(0);
	await coordinator.recover(other.id, 'retry', actor);
	expect(await coordinator.releaseStopped(repository.id, stream, version)).toBe(false);
	await coordinator.recover(preparation.id, 'retry', actor);
	expect((await coordinator.execution(preparation.id))?.releaseCancelledBy).toBeUndefined();
});

test('release-set cancellation includes active tagged runs and continuations for the group version', async () => {
	const { repository, preparation } = await prepareReleaseSet(world);
	const coordinator = world.coordinator(repository);
	const ready = await world.run(
		Automation.use(service =>
			service.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const version = '1.1.0', sourceSha = ready.sha;
	const run = { ...branch(9310, sourceSha, 'build.yml'), headBranch: 'v1.1.0' };
	repository.runs.push(run);
	const trigger = { kind: 'observed' as const, runId: run.id };
	const observed = await coordinator.enqueue(inState({
		...await world.run(
			createExecution(ready, { stream, sourceSha, version, operation: 'build', trigger, observed: true }),
		),
		refNamespace: 'tags',
		runId: run.id,
	}, 'running'));
	const child = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream,
			sourceSha,
			operation: 'release',
			trigger,
			version,
		})),
	);
	await coordinator.cancel(preparation.id, actor, 'release');
	expect(run.conclusion).toBe('cancelled');
	for (const entry of [observed, child]) {
		expect(await coordinator.execution(entry.id)).toMatchObject({ state: 'cancelled', releaseCancelledBy: actor });
	}
});

test('a failed historical lookup stops known work and repeating Cancel resolves the missing branch', async () => {
	const repository = widget(world.github);
	const config = editableConfiguration();
	config.streams.main.workflows = { widget: observe('widget.yml', 'pkg:npm/widget') };
	const sourceSha = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/widget.yml': workflow,
	}, 'Observe one package').sha;
	const ready = await world.run(
		Automation.use(service =>
			service.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const coordinator = world.coordinator(repository);
	const version = '1.0.0';
	const release = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream,
			sourceSha,
			version,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version },
		})),
	);
	const run = branch(9321, sourceSha, 'widget.yml');
	repository.runs.push(run);
	const observation = await coordinator.enqueue({
		...await world.run(createExecution(ready, {
			stream,
			sourceSha,
			operation: 'widget',
			observed: true,
			trigger: { kind: 'observed', runId: run.id },
		})),
		refNamespace: 'heads',
	});
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const { manifestTargets: _targets, ...legacy } = observation;
	await storage.put(`execution:${observation.id}`, { ...legacy, sourceSha: 'f'.repeat(40) });
	await expect(coordinator.cancel(release.id, actor, 'release')).rejects.toThrow('GitHub runs 9321');
	expect(await coordinator.releaseStopped(repository.id, stream, version)).toBe(true);
	expect(await coordinator.execution(release.id)).toMatchObject({ state: 'cancelled', releaseCancelledBy: actor });
	expect(run.conclusion).toBeNull();
	const pending = defined(await coordinator.execution(release.id));
	expect(pending.stopProgress).toMatchObject({ phase: 'unconfirmed', unknownRuns: [run.id] });
	expect(releaseSummaries([pending])[0]).toMatchObject({ attention: true, cancelledAfterPublication: false });
	await expect(coordinator.recover(release.id, 'retry', actor)).rejects.toThrow('Finish cancellation');
	await storage.put(`execution:${observation.id}`, legacy);
	const confirmed = await coordinator.cancel(release.id, actor, 'finish');
	expect(confirmed.stopProgress).toBeUndefined();
	expect(confirmed.releaseCancelledBy).toEqual(actor);
	expect(run.conclusion).toBe('cancelled');
	expect(await coordinator.execution(observation.id)).toMatchObject({ state: 'cancelled', releaseCancelledBy: actor });
});

test('a version stop pauses a launched release set until Retry', async () => {
	world.runReleaseWorkflows();
	const { repository, idle, stored } = await releaseSet(world);
	const coordinator = world.coordinator(repository);
	const ready = await world.run(
		Automation.use(service =>
			service.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const version = '1.1.0', sourceSha = ready.sha;
	const other = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream,
			sourceSha,
			version,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version },
		})),
	);
	await coordinator.cancel(other.id, actor, 'release');
	await world.wait(1000);
	await idle();
	expect((await stored('build')).runId).toBeUndefined();
	expect(repository.runs.filter(run => run.path.endsWith('/build.yml'))).toHaveLength(0);
	await coordinator.recover(other.id, 'retry', actor);
	await world.wait(1000);
	await idle();
	expect(repository.runs.filter(run => run.path.endsWith('/build.yml'))).toHaveLength(1);
});

test('three owners can retry two shared versions independently after a lost response', async () => {
	const { repository, preparation } = await prepareReleaseSet(world);
	const coordinator = world.coordinator(repository);
	const ready = await world.run(
		Automation.use(service =>
			service.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const prepared = defined(await coordinator.execution(preparation.id));
	const plan = prepared.preparation?.plan;
	if (plan?._tag !== 'ReleaseSet') throw new Error('Missing preparation');
	plan.groups.push({ id: 'other', version: '2.0.0', packages: ['pkg:npm/other'] });
	await world.coordinators.instance(String(repository.id)).storage.put(`execution:${preparation.id}`, prepared);
	const stop = async (version: string) => {
		const sourceSha = ready.sha;
		const other = await coordinator.enqueue(
			await world.run(createExecution(ready, {
				stream,
				sourceSha,
				version,
				operation: 'release',
				trigger: { kind: 'release', sourceSha, version },
			})),
		);
		await coordinator.cancel(other.id, actor, 'release');
		return other.id;
	};
	const a = await stop('1.1.0'), b = await stop('2.0.0');
	await coordinator.cancel(preparation.id, actor, 'release');
	const resume = () => coordinator.recover(preparation.id, 'retry', actor);
	await resume();
	expect((await resume()).stopProgress).toMatchObject({
		phase: 'waiting-for-overlapping-release',
		released: ['1.1.0', '2.0.0'],
		blockers: [{ version: '1.1.0' }, { version: '2.0.0' }],
	});
	await coordinator.recover(a, 'retry', actor);
	expect((await resume()).stopProgress).toMatchObject({
		released: ['1.1.0', '2.0.0'],
		blockers: [{ version: '2.0.0' }],
	});
	expect(await coordinator.releaseStopped(repository.id, stream, '1.1.0')).toBe(false);
	expect(await coordinator.releaseStopped(repository.id, stream, '2.0.0')).toBe(true);
	await coordinator.recover(b, 'retry', actor);
	const done = await resume();
	expect(done.stopProgress).toBeUndefined();
	expect(done.releaseCancelledBy).toBeUndefined();
});
