import { expect, test } from 'bun:test';
import { begin, configuredOperationNamed, runAction, runIdentity } from '@root/test/support/actions.ts';
import { discoveredWidget } from '@root/test/support/client.ts';
import { defined } from '@root/test/support/defined.ts';
import { botId, ownerId } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { one } from '@root/test/support/lists.ts';
import { approveRelease, only, prepareRelease } from '@root/test/support/releases.ts';
import { dispatchedPublishWorkflow, passChecks, widget } from '@root/test/support/repositories.ts';
import { streamName } from '@root/test/support/streams.ts';
import { tagRun } from '@root/test/support/tag-run.ts';
import type { FakeWorkflowRunIdentity, World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { Automation } from '@/automation/service.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { refPlanSchema } from '@/domain/refs.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { createExecution, inState } from '@/release/domain/execution/execution.ts';

let world: World;
eachWorld(created => {
	world = created;
});

function refusal(call: Promise<unknown>): Promise<string> {
	return call.then(() => 'accepted', (error: unknown) => error instanceof Error ? error.message : String(error));
}

test('run callbacks refuse a managed preparation and a run that is not bound to the release', async () => {
	const session = await world.cliSession();
	const repository = await discoveredWidget(world, session);
	const api = bearer(world, session);
	await prepareRelease(api, { repositoryId: repository.id, stream: 'main', version: '1.1.0' });
	await world.wait(20_000);
	const preparation = await only(api, 'prepare');
	const merged = world.github.merge(repository, one(repository.pulls, 'version PR').number);
	passChecks(repository, merged.sha);
	await world.push(repository);
	await world.wait(1_000);
	await approveRelease(api, merged.sha);
	await world.wait(16_000);
	const releaseExecution = await only(api, 'release');
	const ref = `refs/heads/${repository.defaultBranch}`;
	const stranger: RunIdentity = {
		repositoryId: repository.id,
		repository: repository.name,
		ownerId,
		actorId: botId,
		runId: 9_999,
		runAttempt: 1,
		sha: merged.sha,
		workflowSha: merged.sha,
		workflowRef: `${repository.name}/.github/workflows/other.yml@${ref}`,
		ref,
		event: 'workflow_dispatch',
		reusableWorkflowSha: null,
		deploymentEnvironment: null,
	};
	const coordinator = world.coordinator(repository);
	const purl = 'pkg:npm/widget@1.1.0';
	const callbacks = (id: ExecutionId) => [
		refusal(coordinator.register(id, stranger)),
		refusal(coordinator.prepared(id, stranger, [])),
		refusal(coordinator.report(id, stranger, [], [])),
		refusal(coordinator.refs(id, stranger)),
		refusal(coordinator.publishRelease(id, stranger)),
		refusal(coordinator.publishNext(id, stranger)),
		refusal(coordinator.publishClaim(id, stranger, purl, `sha256:${'0'.repeat(64)}`)),
		refusal(coordinator.publishReport(id, stranger, { executionId: id, purl, outcome: 'published' })),
	];
	expect(await Promise.all(callbacks(preparation.id))).toEqual(Array(8).fill('Execution has no workflow binding'));
	expect(await Promise.all(callbacks(releaseExecution.id))).toEqual([
		'Workflow binding mismatch',
		'Preparation run identity mismatch',
		'Report identity mismatch',
		'Ref operation identity mismatch',
		'Release operation identity mismatch',
		'Publication identity mismatch',
		'Publication identity mismatch',
		'Publication identity mismatch',
	]);
	expect(await only(api, 'release')).toEqual(releaseExecution);
});

test('a run on the release tag registers once, after its release succeeded', async () => {
	const { begin, coordinator, execution, identity, release, repository, run, store } = await tagRun(world);
	const succeeded = defined(await coordinator.execution(release.id));
	await store(inState(succeeded, 'failed'));
	expect((await begin()).body).toMatchObject({ error: 'Execution dependencies have not succeeded' });
	await store(succeeded);
	const branch = bearer(world, await world.runToken({ ...identity, ref: 'refs/heads/v1.2.0' }));
	expect((await branch('/api/workflow/begin', { executionId: execution.id, stream: 'main', operation: 'npm' })).body)
		.toMatchObject({ error: 'Workflow ref mismatch' });
	expect((await coordinator.execution(execution.id))?.runId).toBeUndefined();
	for (const _attempt of ['first', 'repeated']) expect((await begin()).status).toBe(200);
	expect(await coordinator.execution(execution.id)).toMatchObject({
		state: 'running',
		runId: run.id,
		dependencies: [release.id],
	});
	expect(repository.runs.filter(entry => entry.path === run.path)).toHaveLength(1);
});

test('a tag workflow that follows its release through another workflow gets a token to publish the GitHub release', async () => {
	const { begin, execution, executions, identity, ready, release, repository, store } = await tagRun(world, {
		npm: {
			file: 'npm.yml',
			ref: 'refs/tags/v*',
			needs: ['release'],
			publications: ['github-release:octo/widget'],
		},
		docs: { file: 'docs.yml', needs: ['release'], publications: [] },
	});
	world.github.recordTag(repository, 'v1.2.0', 'b'.repeat(40), ready.sha, true);
	const docs = defined((await executions()).find(({ operation }) => operation === 'docs'));
	expect(docs.dependencies).toEqual([release.id]);
	await store(inState(docs, 'succeeded'));
	await store({ ...execution, dependencies: [docs.id] });
	expect((await begin()).status).toBe(200);
	const api = bearer(world, await world.runToken(identity));
	expect(
		(await api('/api/workflow/token', {
			purpose: 'publish-tagged-release',
			permissions: { contents: 'write' },
			executionId: execution.id,
		})).status,
	).toBe(200);
});

test('only the registered run on the approved annotated tag gets a token to publish the GitHub release', async () => {
	const { begin, coordinator, execution, identity, ready, release, repository, run, store } = await tagRun(world, {
		npm: {
			file: 'npm.yml',
			ref: 'refs/tags/v*',
			needs: ['release'],
			publications: ['pkg:npm/widget', 'github-release:octo/widget'],
		},
	});
	const tag = 'v1.2.0', annotated = 'b'.repeat(40);
	world.github.recordTag(repository, tag, annotated, ready.sha, true);
	const grant = async (overrides: Partial<FakeWorkflowRunIdentity> = {}, body: object = {}) => {
		const api = bearer(world, await world.runToken({ ...identity, ...overrides }));
		return (await api('/api/workflow/token', {
			purpose: 'publish-tagged-release',
			permissions: { contents: 'write' },
			executionId: execution.id,
			...body,
		})).status;
	};
	expect(await grant()).toBe(403);
	expect((await begin()).status).toBe(200);
	expect(await grant()).toBe(200);
	const token = await runAction(world, 'token', identity, {
		EXECUTION_ID: execution.id,
		TOKEN_PURPOSE: 'publish-tagged-release',
		INPUTS: JSON.stringify({ 'permission-contents': 'write' }),
	});
	expect(token.outputs.token).toBeTruthy();
	for (const override of [
		{ runId: run.id + 1 },
		{ attempt: 2 },
		{ file: 'publish.yml' },
		{ actorId: botId + 1 },
		{ ref: 'refs/heads/v1.2.0' },
		{ ref: 'refs/tags/v1.2.1' },
		{ event: 'push' },
	]) expect([override, await grant(override)]).toEqual([override, 403]);
	expect(await grant({}, { executionId: release.id })).toBe(403);
	expect(await grant({}, { executionId: undefined })).toBe(403);
	expect(await grant({}, { permissions: { contents: 'write', pull_requests: 'write' } })).toBe(403);

	const succeeded = defined(await coordinator.execution(release.id));
	await store(inState(succeeded, 'failed'));
	expect(await grant()).toBe(403);
	await store(succeeded);
	repository.refs.set(`tags/${tag}`, ready.sha);
	expect(await grant()).toBe(403);
	world.github.recordTag(repository, tag, 'd'.repeat(40), 'c'.repeat(40), true);
	expect(await grant()).toBe(403);
});
