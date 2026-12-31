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

test('a stopped release set blocks later pushes of that version until retry', async () => {
	const { repository, preparation, pull, transport } = await prepareReleaseSet(world);
	const coordinator = world.coordinator(repository);
	await call(routes.executionsCancel, { id: preparation.id, scope: 'release' }, transport);
	world.github.merge(repository, pull.number);
	const { sha } = world.github.push(repository, { 'NOTES.md': 'later\n' }, 'Push after the stop');
	const discover = async () => {
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(1000);
		return (await coordinator.exportJournal()).filter(entry => entry.key.startsWith(Keys.execution.prefix))
			.map(entry => decodeExecutionV1(entry.value)).filter(entry => entry.sourceSha === sha)
			.map(entry => entry.operation).sort();
	};
	expect(await discover()).toEqual([]);
	await call(routes.executionsRecover, { id: preparation.id, recovery: 'retry' }, transport);
	expect(await discover()).toEqual(['release']);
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
