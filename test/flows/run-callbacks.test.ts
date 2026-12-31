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
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { Automation } from '@/automation/service.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { refPlanSchema } from '@/domain/refs.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { createExecution, inState } from '@/release/domain/execution/execution.ts';
import { managedReleaseForObservedTag } from '@/release/domain/identity-keys.ts';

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

test('a tag run binds its managed release only after that exact release succeeds', async () => {
	const repository = widget(world.github, { configured: false });
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({
			managers: ['npm', 'workflow'],
			streams: {
				main: {
					packages: ['pkg:npm/widget'],
					release: { workflow: { file: 'publish.yml', publications: [] } },
					workflows: {
						aliases: {
							file: 'aliases.yml',
							needs: ['observe-release'],
							publications: ['github-release:octo/widget'],
							refs: { phase: 'aliases', prefix: 'v', aliases: ['major'] },
						},
						'observe-release': {
							file: 'tag.yml',
							mode: 'observe',
							ref: 'v*',
							needs: ['release'],
							publications: ['pkg:npm/widget', 'pkg:github/octo/widget'],
						},
					},
				},
			},
		}),
		'.github/workflows/aliases.yml': dispatchedPublishWorkflow('Aliases', 'main', 'begin', '')
			.replace('operation: release', 'operation: aliases'),
		'.github/workflows/tag.yml': `\
on: { push: { tags: ['v*'] } }
jobs:
  tag:
    runs-on: ubuntu-latest
    steps: [{ run: npm publish }]
`,
	}, 'Configure tag publication');
	const app = await world.run(Automation);
	const ready = await world.run(requireReady(await world.run(app.catalog.discover(repository.name, repository.id))));
	const sourceSha = ready.sha, version = '1.0.0';
	const release = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'release',
		trigger: { kind: 'release', sourceSha, version },
		sourceSha,
		version,
	}));
	const observed = await world.run(createExecution(ready, {
		stream: defaultStreamName,
		operation: 'observe-release',
		trigger: { kind: 'observed', runId: 9001 },
		sourceSha,
		version,
		observed: true,
	}));
	observed.refNamespace = 'tags';
	const ref = `refs/tags/v${version}`;
	const identity: RunIdentity = {
		repositoryId: repository.id,
		repository: repository.name,
		ownerId,
		actorId: botId,
		runId: 9001,
		runAttempt: 1,
		sha: sourceSha,
		workflowSha: sourceSha,
		workflowRef: `${repository.name}/.github/workflows/tag.yml@${ref}`,
		ref,
		event: 'push',
		reusableWorkflowSha: null,
		deploymentEnvironment: null,
	};
	const tagRun = {
		id: identity.runId,
		path: '.github/workflows/tag.yml',
		event: 'push',
		headSha: sourceSha,
		headBranch: `v${version}`,
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: 'Publish',
		inputs: {},
	};
	const parentRun = {
		...tagRun,
		id: 9000,
		path: '.github/workflows/publish.yml',
		event: 'workflow_dispatch',
		headBranch: repository.defaultBranch,
	};
	const actionRun = { ...runIdentity(repository, tagRun, 'tag.yml'), ref, event: 'push' };
	const grant = async (overrides: Partial<typeof actionRun & { attempt: number }> = {}, body: object = {}) => {
		const api = bearer(world, await world.runToken({ ...actionRun, ...overrides }));
		const permissions = { contents: 'write' };
		return api('/api/workflow/token', { purpose: 'publish-tagged-release', permissions, ...body });
	};
	world.github.recordTag(repository, `v${version}`, 'b'.repeat(40), sourceSha, true);
	repository.runs.push(tagRun, parentRun);
	const coordinator = world.coordinator(repository);
	await coordinator.enqueue(observed);
	await coordinator.enqueue(release);
	for (const mismatch of [
		{ repositoryId: release.repositoryId + 1 },
		{ stream: streamName('other') },
		{ version: '1.0.1' },
		{ sourceSha: 'c'.repeat(40) },
		{ trigger: observed.trigger },
	]) expect(managedReleaseForObservedTag(observed, { ...release, ...mismatch })).toBe(false);
	expect(await refusal(coordinator.register(observed.id, identity))).toBe('Execution dependencies have not succeeded');
	expect(await coordinator.execution(release.id)).toMatchObject({ state: 'awaiting-approval' });
	expect((await grant()).status).toBe(403);
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const branchRef = `refs/heads/v${version}`;
	const journal = await coordinator.exportJournal();
	expect(
		await refusal(coordinator.register(observed.id, {
			...identity,
			ref: branchRef,
			workflowRef: `${repository.name}/.github/workflows/tag.yml@${branchRef}`,
		})),
	).toBe('Workflow ref namespace mismatch');
	expect(await coordinator.exportJournal()).toEqual(journal);
	await storage.put(
		`execution:${release.id}`,
		inState({ ...release, attempts: 1, runId: parentRun.id, runAttempt: 1 }, 'running'),
	);
	expect(await refusal(coordinator.register(observed.id, identity))).toContain('Waiting for the release workflow');
	expect(await coordinator.execution(observed.id)).toMatchObject({
		state: 'pending',
		dependencies: observed.dependencies,
	});
	const finished = repository.runs.find(run => run.id === parentRun.id);
	if (!finished) throw new Error('Missing parent run');
	finished.status = 'completed';
	finished.conclusion = 'failure';
	finished.jobs = [{ name: 'Release', status: 'completed', conclusion: 'cancelled', runner_id: 0, steps: [] }];
	await expect(coordinator.register(observed.id, identity)).rejects.toMatchObject({
		problem: { code: 'upstream', service: 'github', retryable: true, reason: 'release-workflow-running' },
	});
	expect(finished.attempt).toBe(1);
	world.advance(60_000);
	await expect(coordinator.register(observed.id, identity)).rejects.toMatchObject({
		problem: { code: 'upstream', service: 'github', retryable: true, reason: 'release-workflow-running' },
	});
	expect(await coordinator.execution(release.id)).toMatchObject({ state: 'uncertain', runId: parentRun.id });
	expect(finished.attempt).toBe(2);
	finished.status = 'completed';
	finished.conclusion = 'success';
	finished.jobs = [{ name: 'Release', status: 'completed', conclusion: 'success' }];
	const linked = { state: 'running', runId: tagRun.id, dependencies: [release.id] };
	expect(await coordinator.register(observed.id, identity)).toMatchObject(linked);
	expect(await coordinator.execution(release.id)).toMatchObject({ state: 'succeeded' });
	const token = await runAction(world, 'token', actionRun, {
		TOKEN_PURPOSE: 'publish-tagged-release',
		INPUTS: JSON.stringify({ 'permission-contents': 'write' }),
	});
	expect(token.outputs.token).toBeTruthy();
	expect((await grant({}, { executionId: observed.id })).status).toBe(200);
	for (const override of [
		{ runId: tagRun.id + 1 },
		{ attempt: 2 },
		{ file: 'publish.yml' },
		{ actorId: botId + 1 },
		{ ref: branchRef },
		{ ref: 'refs/tags/v1.0.1' },
		{ event: 'workflow_dispatch' },
	]) expect((await grant(override)).status).toBe(403);
	expect((await grant({}, { purpose: undefined })).status).toBe(403);
	expect((await grant({}, { executionId: release.id })).status).toBe(403);
	expect((await grant({}, { permissions: { contents: 'write', pull_requests: 'write' } })).status).toBe(403);
	repository.refs.set(`tags/v${version}`, sourceSha);
	expect((await grant()).status).toBe(403);
	world.github.recordTag(repository, `v${version}`, 'd'.repeat(40), 'c'.repeat(40), true);
	expect((await grant()).status).toBe(403);
	world.github.recordTag(repository, `v${version}`, 'b'.repeat(40), sourceSha, true);

	// A completed webhook may have written the real parent before begin. A retry keeps its link.
	expect(await coordinator.register(observed.id, identity)).toMatchObject(linked);
	// An earlier observation may have happened before the parent settled, leaving an empty list.
	const { refNamespace: _namespace, ...legacyTag } = observed;
	await storage.put(`execution:${observed.id}`, { ...legacyTag, dependencies: [] });
	const registered = await coordinator.register(observed.id, identity);
	expect(registered).toMatchObject(linked);
	const managed = defined(await coordinator.execution(release.id));
	await storage.put(`execution:${observed.id}`, { ...legacyTag, dependencies: [] });
	await storage.put(`execution:${release.id}`, inState(release, 'failed'));
	expect(await refusal(coordinator.register(observed.id, identity))).toBe('Execution dependencies have not succeeded');
	expect((await grant()).status).toBe(403);

	await storage.put(`execution:${release.id}`, managed);
	await storage.put(`execution:${observed.id}`, inState(registered, 'succeeded'));
	await coordinator.recover(observed.id, 'reconcile', { kind: 'admin', subject: 'admin' });
	await world.wait(20_000);
	const follow = defined(repository.runs.find(run => run.path.endsWith('/aliases.yml')));
	const followIdentity = runIdentity(repository, follow, 'aliases.yml');
	const followId = defined(follow.inputs.beepboop_execution_id);
	await begin(world, followIdentity, followId, 'main', configuredOperationNamed('aliases'));
	const publish = () => runAction(world, 'refs-plan', followIdentity, { EXECUTION_ID: followId });
	await expect(publish()).rejects.toThrow('Missing approved version tag');
	expect(repository.refs.has('tags/v1')).toBe(false);
	const approved = 'b'.repeat(40);
	await storage.put(`execution:${release.id}`, {
		...managed,
		workflow: { ...defined(managed.workflow), refs: { phase: 'version', prefix: 'v', aliases: [], kind: 'annotated' } },
		confirmedTagOid: approved,
		refPlan: {
			executionId: release.id,
			repository: repository.name,
			version,
			changes: [{ name: `v${version}`, commit: sourceSha, expected: approved, annotated: true, signed: false }],
		},
	});
	const refs = await publish();
	expect(repository.refs.get('tags/v1')).toBe(sourceSha);
	expect(decodeSync(refPlanSchema, JSON.parse(defined(refs.outputs.result))).changes)
		.toMatchObject([{ name: 'v1', commit: sourceSha }]);
	await runAction(world, 'publish-release', followIdentity, { EXECUTION_ID: followId });
	expect(repository.releases).toMatchObject([{ tag: `v${version}`, target: sourceSha, draft: false }]);
});
