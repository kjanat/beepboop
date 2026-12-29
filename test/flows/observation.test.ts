import { describe, expect, test } from 'bun:test';
import { begin, configuredOperationNamed, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { executionIdOf, operationOf } from '@root/test/support/execution-ids.ts';
import type { Repository, Run } from '@root/test/support/github.ts';
import { bearer, field } from '@root/test/support/http.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { editableConfiguration, runWorkflow } from '@root/test/support/repositories.ts';
import { applyChoices, applySetup, discoverSetup, previewSetup } from '@root/test/support/setup.ts';
import { streamName } from '@root/test/support/streams.ts';
import { beginTagRun, frozenTagRun, tagObserver } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Fiber, Schema, Struct } from 'effect';
import { TestClock } from 'effect/testing';
import { ProjectionBackfill } from '@/automation/projection-backfill.ts';
import { Automation } from '@/automation/service.ts';
import { addTaggedDispatch } from '@/automation/workflow-recovery.ts';
import { publishersSkipped } from '@/discovery/domain/workflow-analysis/skipped-publishers.ts';
import { domainError } from '@/domain/problems/domain-error.ts';
import { requireReady } from '@/domain/repository.ts';
import { updateBranch } from '@/domain/setup-branches.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import { parseSetupPlan } from '@/domain/setup-plan.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import type { Contract, Decoded, Encoded, ValidationContext } from '@/kernel/schema/structs.ts';
import {
	decodeSync,
	looseStruct,
	mapped,
	mutableArray,
	mutableRecord,
	mutableStruct,
	preserveUnknown,
	refined,
	safeDecode,
	schemaIssues,
	strictStruct,
	withValidation,
} from '@/kernel/schema/structs.ts';
import { migrateStoredExecutionsToReleaseStageName } from '@/persistence/durable/release-stage-name.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { runFailedNote } from '@/release/domain/execution/execution.ts';
import { executionTriggerKey, parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { releaseProgress } from '@/release/domain/summaries.ts';
import { registerWhileParentRuns } from '@/server/handlers/release/workflow.ts';
import { loaders } from '@/server/loaders.ts';
import { dashboard, runsPage } from '@/server/views/executions.ts';
import { overview } from '@/server/views/overview.ts';

let world: World;
eachWorld(created => {
	world = created;
});

function workflow(on: string, run: string): string {
	return `\
name: Release
${runWorkflow(on, run)}`;
}

function npmRelease(name: string, version: string, on: string, run = 'npm publish'): Repository {
	return world.github.create(`octo/${name}`, {
		'package.json': JSON.stringify({ name, version }),
		'.github/workflows/release.yml': workflow(on, run),
	});
}

function observedOnly(choices: SetupChoices): SetupChoices {
	return {
		...choices,
		streams: choices.streams.map(({ prepare: _prepare, release: _release, ...stream }) => ({
			...stream,
			...(stream.observe ? { observe: stream.observe.map(({ needs: _needs, ...binding }) => binding) } : {}),
		})),
	};
}

async function adopt(repository: Repository, observed = false) {
	const api = bearer(world, await world.cliSession());
	const plan = await discoverSetup(api, repository.name);
	expect(plan.blockers).toEqual([]);
	const choices = observed ? observedOnly(plan.choices) : plan.choices;
	const reviewed = observed ? await previewSetup(api, repository.name, choices) : plan;
	expect(reviewed.blockers).toEqual([]);
	const applied = await applySetup(api, repository.name, reviewed, choices);
	expect(applied.status).toBe(200);
	world.github.merge(repository, 1);
	const reopened = await discoverSetup(api, repository.name);
	return { plan, reopened };
}

async function observe(
	repository: Repository,
	event: string,
	branch: string,
	path = '.github/workflows/release.yml',
): Promise<Execution[]> {
	const run = {
		id: 9000 + repository.runs.length,
		createdAt: '2026-01-01T00:00:00Z',
		path,
		event,
		headSha: world.github.head(repository),
		headBranch: branch,
		status: 'completed' as const,
		conclusion: 'success',
		attempt: 1,
		title: 'Release',
		inputs: {},
	};
	repository.runs.push(run);
	await world.workflowRun(repository, run, 'success', event);
	await world.wait(2_000);
	const journal = await world.coordinator(repository).exportJournal();
	return journal.filter(entry => entry.key.startsWith('execution:')).map(entry => decodeExecutionV1(entry.value));
}

test('an adopted prefixed tag family is observed with its version and publication', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { plan, reopened } = await adopt(repository, true);
	const binding = {
		name: 'observe-release',
		file: 'release.yml',
		ref: 'refs/tags/widget-v*',
		publications: ['pkg:npm/widget'],
	};
	expect(plan.choices.streams[0]?.observe).toEqual([{ ...binding, needs: ['release'] }]);
	expect(reopened.choices.streams[0]?.observe).toEqual([binding]);
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const [execution, ...rest] = await observe(repository, 'push', 'widget-v1.2.0');
	expect(rest).toEqual([]);
	expect(execution?.version).toBe('1.2.0');
	expect(execution?.publications.map(publication => [publication.id, publication.outcome])).toEqual([
		['pkg:npm/widget', 'succeeded'],
	]);
});

test('a manually dispatched release takes its version from the manifest', async () => {
	const repository = npmRelease('cli', '2.0.0', '{ workflow_dispatch: {} }');
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe).toEqual([
		{ name: 'observe-release', file: 'release.yml', publications: ['pkg:npm/cli'] },
	]);
	world.npm.publish('cli', '2.0.0');
	const [dispatched] = await observe(repository, 'workflow_dispatch', 'master');
	expect(dispatched?.version).toBeUndefined();
	expect(dispatched?.publications.map(publication => [publication.id, publication.version, publication.outcome]))
		.toEqual([['pkg:npm/cli', '2.0.0', 'succeeded']]);
	const executions = await observe(repository, 'workflow_run', 'master');
	expect(executions).toHaveLength(2);
	const triggered = executions.find(execution => execution.id !== dispatched?.id);
	expect(triggered?.publications.map(publication => [publication.id, publication.version, publication.outcome]))
		.toEqual([['pkg:npm/cli', '2.0.0', 'succeeded']]);
	expect(triggered?.state).toBe('succeeded');
});

test('a tag prefix with a directory is proposed, applied and restored', async () => {
	const repository = world.github.create('octo/tools', {
		'Cargo.toml': `\
[package]
name = "tools"
version = "0.1.0"
publish = false
`,
		'.github/workflows/release.yml': workflow(
			"{ push: { tags: 'tools/v*' } }",
			'gh release create "$GITHUB_REF_NAME" plugin.wasm',
		),
	});
	const { plan, reopened } = await adopt(repository);
	expect(plan.choices.streams[0]?.versionSource).toEqual({ kind: 'tags', prefix: 'tools/v' });
	expect(plan.choices.streams[0]?.observe?.[0]?.ref).toBe('refs/tags/tools/v*');
	expect(reopened.choices.streams).toEqual(plan.choices.streams);
	expect(reopened.blockers).toEqual([]);
	repository.refs.set('tags/tools/v0.2.0', world.github.head(repository));
	const [execution] = await observe(repository, 'push', 'tools/v0.2.0');
	expect(execution?.version).toBe('0.2.0');
});

test('a dispatch at a prefixed tag is observed as that release', async () => {
	const repository = world.github.create('octo/tools', {
		'Cargo.toml': `\
[package]
name = "tools"
version = "0.1.0"
publish = false
`,
		'.github/workflows/release.yml': workflow(
			"{ push: { tags: 'tools/v*' }, workflow_dispatch: {} }",
			'gh release create "$GITHUB_REF_NAME" plugin.wasm',
		),
	});
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe?.map(binding => binding.ref)).toContain('refs/tags/tools/v*');
	repository.refs.set('tags/tools/v0.2.0', world.github.head(repository));
	const executions = await observe(repository, 'workflow_dispatch', 'tools/v0.2.0');
	expect(executions.map(execution => execution.version)).toEqual(['0.2.0']);
});

test('a workflow with tag and dispatch triggers is observed once, on its tags', async () => {
	const repository = npmRelease(
		'widget',
		'1.2.0',
		"{ push: { tags: ['widget-v*'] }, workflow_dispatch: { inputs: { registry: { type: string } } } }",
	);
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe).toEqual([
		{
			name: 'observe-release',
			file: 'release.yml',
			ref: 'refs/tags/widget-v*',
			publications: ['pkg:npm/widget'],
			needs: ['release'],
		},
	]);
});

test('reopening setup keeps the implicit coverage of an observe binding', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { plan } = await adopt(repository);
	const [stream] = plan.choices.streams;
	if (!stream) throw new Error('Expected an adopted stream');
	const path = ['.github', 'beepboop.json'].join('/');
	const stored = decodeSync(
		mutableStruct({
			streams: mutableRecord(
				Schema.String,
				mutableStruct({ workflows: mutableRecord(Schema.String, mutableRecord(Schema.String, Schema.Unknown)) }).pipe(
					preserveUnknown,
				),
			),
		}).pipe(preserveUnknown),
		JSON.parse(world.github.file(repository, path) ?? '{}'),
	);
	const current = stored.streams[stream.name];
	if (!current) throw new Error('Expected the stored stream');
	const { packages: _packages, ...rest } = current;
	const workflows = Object.fromEntries(
		Object.entries(current.workflows).map(([name, { publications: _publications, ...binding }]) => [name, binding]),
	);
	world.github.push(
		repository,
		{ [path]: JSON.stringify({ ...stored, streams: { ...stored.streams, [stream.name]: { ...rest, workflows } } }) },
		'Drop explicit coverage',
	);
	const api = bearer(world, await world.cliSession());
	const reopened = await discoverSetup(api, repository.name);
	expect(reopened.choices.streams[0]?.packages).toEqual(['pkg:npm/widget']);
	expect(reopened.choices.streams[0]?.observe?.map(binding => binding.publications)).toEqual([['pkg:npm/widget']]);
});

test('a manual dispatch of a branch publisher verifies its publications', async () => {
	const repository = npmRelease('branch', '3.0.0', '{ push: { branches: [master] }, workflow_dispatch: {} }');
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe).toEqual([
		{ name: 'observe-release', file: 'release.yml', ref: 'refs/heads/master', publications: ['pkg:npm/branch'] },
	]);
	world.npm.publish('branch', '3.0.0');
	const [execution] = await observe(repository, 'workflow_dispatch', 'master');
	expect(execution?.runCreatedAt).toBe(Date.UTC(2026, 0, 1));
	expect(execution?.publications.map(publication => [publication.id, publication.version, publication.outcome]))
		.toEqual([['pkg:npm/branch', '3.0.0', 'succeeded']]);
	const pushed = (await observe(repository, 'push', 'master')).find(candidate => candidate.id !== execution?.id);
	expect(pushed?.publications.map(publication => [publication.id, publication.version, publication.outcome]))
		.toEqual([['pkg:npm/branch', '3.0.0', 'succeeded']]);
	expect(pushed?.state).toBe('succeeded');
});

test('setup accepts the shorthand refs that configuration accepts', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { reopened } = await adopt(repository);
	const [stream] = reopened.choices.streams;
	if (!stream?.observe) throw new Error('Expected an observed stream');
	const choices: SetupChoices = {
		streams: [{ ...stream, observe: stream.observe.map(binding => ({ ...binding, ref: 'widget-v*' })) }],
	};
	const api = bearer(world, await world.cliSession());
	const preview = await api('/api/repositories/setup/preview', { repository: repository.name, choices });
	expect(preview.status).toBe(200);
	const plan = await Effect.runPromise(parseSetupPlan(preview.body));
	expect(plan.blockers).toEqual([]);
	expect(plan.choices.streams[0]?.observe?.map(binding => binding.ref)).toEqual(['widget-v*']);
});

async function pin(
	repository: Repository,
	plan: { choices: SetupChoices },
	ref: string,
): Promise<void> {
	const [stream] = plan.choices.streams;
	if (!stream) throw new Error('Expected an adopted stream');
	const path = ['.github', 'beepboop.json'].join('/');
	const stored = decodeSync(
		mutableStruct({
			streams: mutableRecord(
				Schema.String,
				mutableStruct({ workflows: mutableRecord(Schema.String, mutableRecord(Schema.String, Schema.Unknown)) }).pipe(
					preserveUnknown,
				),
			),
		}).pipe(preserveUnknown),
		JSON.parse(world.github.file(repository, path) ?? '{}'),
	);
	const current = stored.streams[stream.name];
	if (!current) throw new Error('Expected the stored stream');
	const workflows = Object.fromEntries(
		Object.entries(current.workflows).map(([name, binding]) => [name, { ...binding, ref }]),
	);
	world.github.push(
		repository,
		{ [path]: JSON.stringify({ ...stored, streams: { ...stored.streams, [stream.name]: { ...current, workflows } } }) },
		'Pin the release tag',
	);
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
}

test('an observe binding on an exact tag keeps the tag version', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { plan } = await adopt(repository);
	await pin(repository, plan, 'refs/tags/widget-v1.2.0');
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const execution = (await observe(repository, 'push', 'widget-v1.2.0')).find(entry =>
		entry.operation === 'observe-release'
	);
	expect(execution?.version).toBe('1.2.0');
	expect(execution?.publications.map(publication => [publication.id, publication.outcome])).toEqual([
		['pkg:npm/widget', 'succeeded'],
	]);
});

test('an observe binding on a shorthand tag glob keeps the tag version', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { plan } = await adopt(repository);
	await pin(repository, plan, 'widget-v*');
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const [execution] = await observe(repository, 'push', 'widget-v1.2.0');
	expect(execution?.version).toBe('1.2.0');
	expect(execution?.publications.map(publication => [publication.id, publication.outcome])).toEqual([
		['pkg:npm/widget', 'succeeded'],
	]);
});

test('an observe binding on a numbered tag glob keeps every version component', async () => {
	const repository = npmRelease('widget', '1.2.3', "{ push: { tags: ['v*'] } }");
	const { plan } = await adopt(repository, true);
	await pin(repository, plan, 'refs/tags/v1.*');
	world.npm.publish('widget', '1.2.3');
	repository.refs.set('tags/v1.2.3', world.github.head(repository));
	const [execution] = await observe(repository, 'push', 'v1.2.3');
	expect(execution?.version).toBe('1.2.3');
	expect(execution?.state).toBe('succeeded');
});

test('a placeholder manifest version is verified at the release version', async () => {
	const repository = npmRelease('widget', '0.0.0', "{ push: { tags: ['v*'] } }");
	await adopt(repository);
	world.npm.publish('widget', '1.2.3');
	repository.refs.set('tags/v1.2.3', world.github.head(repository));
	const [execution] = await observe(repository, 'push', 'v1.2.3');
	expect(execution?.version).toBe('1.2.3');
	expect(execution?.state).toBe('succeeded');
	expect(execution?.publications.map(publication => [publication.id, publication.version, publication.outcome]))
		.toEqual([['pkg:npm/widget', '1.2.3', 'succeeded']]);
});

async function complete(
	repository: Repository,
	run: Pick<Run, 'id' | 'event' | 'attempt' | 'createdAt' | 'jobs'> & {
		branch: string;
		conclusion: string;
		path?: string;
		headSha?: string;
	},
): Promise<Execution[]> {
	const path = run.path ?? '.github/workflows/release.yml';
	const existing = repository.runs.find(entry => entry.id === run.id);
	if (existing) {
		existing.status = 'completed';
		existing.conclusion = run.conclusion;
		existing.attempt = run.attempt;
	} else {
		repository.runs.push({
			id: run.id,
			createdAt: run.createdAt,
			jobs: run.jobs,
			path,
			event: run.event,
			headSha: run.headSha ?? world.github.head(repository),
			headBranch: run.branch,
			status: 'completed',
			conclusion: run.conclusion,
			attempt: run.attempt,
			title: 'Release',
			inputs: {},
		});
	}
	await world.workflowRun(repository, { id: run.id, path }, run.conclusion, run.event);
	await world.wait(2_000);
	const journal = await world.coordinator(repository).exportJournal();
	return journal.filter(entry => entry.key.startsWith('execution:')).map(entry => decodeExecutionV1(entry.value));
}

test.each([
	['both historical executions', true],
	['only the historical release execution', false],
])(
	'replaying observed workflows after a release name collision with %s preserves execution IDs',
	async (_, seedSibling) => {
		const release = { file: 'release.yml', mode: 'observe', inputs: {}, required: true, publications: [] };
		const configuration = {
			extends: [],
			managers: ['npm'],
			subscriptions: [],
			streams: {
				main: {
					prepare: { version: 'manual' },
					promote: {},
					concurrency: 'queue',
					credentials: [],
					workflows: { release, 'observe-release': release },
				},
			},
		};
		const repository = world.github.create('octo/widget', {
			'package.json': '{"name":"widget","version":"1.0.0"}',
			'.github/beepboop.json': JSON.stringify(configuration),
			'.github/workflows/release.yml': workflow('{ workflow_dispatch: {} }', 'echo release'),
		});
		await world.run(
			Automation.use(automation =>
				automation.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
			),
		);
		const coordinator = world.coordinators.instance(String(repository.id));
		await coordinator.startupFinished();
		const sha = world.github.head(repository);
		const runId = 9001;
		const trigger = { kind: 'observed', runId } as const;
		const expected = [];
		for (
			const [operation, renamed] of [['release', 'observe-release-2'], ['observe-release', 'observe-release']] as const
		) {
			const id = await sha256Hex(
				JSON.stringify([repository.id, defaultStreamName, operation, executionTriggerKey(trigger)]),
			);
			expected.push({
				id: executionIdOf(id),
				operation: operationOf(renamed),
				runId,
				runAttempt: 2,
				state: 'succeeded' as const,
			});
			if (operation === 'observe-release' && !seedSibling) continue;
			await coordinator.storage.put(Keys.execution.prefix + id, {
				id,
				repositoryId: repository.id,
				repository: repository.name,
				stream: defaultStreamName,
				operation,
				trigger,
				configuration,
				configurationSha: sha,
				sourceSha: sha,
				presetShas: {},
				dependencies: [],
				workflow: { ...release, ref: repository.defaultBranch },
				attempts: 0,
				publications: [],
				artifacts: [],
				runId,
				runAttempt: 1,
				state: 'failed',
				createdAt: Date.now(),
				updatedAt: Date.now(),
			});
		}
		await migrateStoredExecutionsToReleaseStageName(coordinator.storage, Keys.execution.prefix);
		const executions = await complete(repository, {
			id: runId,
			event: 'workflow_dispatch',
			branch: repository.defaultBranch,
			conclusion: 'success',
			attempt: 2,
		});
		expect(
			executions.map(({ id, operation, runId, runAttempt, state }) => ({ id, operation, runId, runAttempt, state }))
				.sort((left, right) => left.id.localeCompare(right.id)),
		).toEqual(expected.sort((left, right) => left.id.localeCompare(right.id)));
	},
);

for (const lostResponse of [false, true]) {
	test(`an observed tag run confirms a capacity retry after a ${lostResponse ? 'lost' : 'successful'} response`, async () => {
		if (lostResponse) {
			world.network.serve('api.github.com', async request => {
				const response = await world.github.handle(request);
				return request.url.endsWith('/rerun-failed-jobs') ? Response.json({}, { status: 502 }) : response;
			});
		}
		const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
		await adopt(repository);
		const branch = 'widget-v1.2.0';
		repository.refs.set(`tags/${branch}`, world.github.head(repository));
		const failed = { id: 9001, branch, event: 'push', conclusion: 'failure' };
		await complete(repository, {
			...failed,
			attempt: 1,
			jobs: [{ name: 'Build', status: 'completed', conclusion: 'cancelled', runner_id: 0, steps: [] }],
		});
		await world.wait(60_000);
		expect(world.github.run(repository, failed.id).attempt).toBe(2);
		const now = Date.now();
		const [second] = await complete(repository, { ...failed, attempt: 2 });
		expect(second).toMatchObject({ state: 'running', capacityRetryAttempts: [1], notBefore: now + 120_000 });
		expect(second?.pendingCapacityRetry).toBeUndefined();
	});
}

test('a re-run attempt records its own outcome', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const [first] = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'failure',
		attempt: 1,
	});
	expect(first?.state).toBe('failed');
	world.npm.publish('widget', '1.2.0');
	const after = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'success',
		attempt: 2,
	});
	expect(after.map(execution => [execution.runAttempt, execution.state])).toEqual([[2, 'succeeded']]);
});

test('a failed run counts as succeeded once every required publication is on the registry', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const failure = { id: 9001, event: 'push', branch: 'widget-v1.2.0', conclusion: 'failure', attempt: 1 };
	const [first] = await complete(repository, failure);
	expect([first?.state, first?.reason]).toEqual(['failed', 'GitHub workflow failed']);
	world.npm.publish('widget', '1.2.0');
	await world.coordinator(repository).recover(defined(first).id, 'reconcile', { kind: 'admin', subject: 'test' });
	await world.wait(2_000);
	const journal = await world.coordinator(repository).exportJournal();
	const late = journal.filter(entry => entry.key.startsWith('execution:')).map(entry => decodeExecutionV1(entry.value));
	expect(late.map(execution => [execution.state, execution.reason])).toEqual([['succeeded', runFailedNote]]);
});

test('a run that fails after publishing every required package counts as succeeded', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	world.npm.publish('widget', '1.2.0');
	const [published] = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'failure',
		attempt: 1,
	});
	expect([published?.state, published?.reason]).toEqual(['succeeded', runFailedNote]);
	expect(published?.publications.map(publication => publication.outcome)).toEqual(['succeeded']);
});

test('a late success for an older tag run leaves the newer failure actionable until its retry succeeds', async () => {
	const repository = world.github.create('octo/widget', {
		'.github/workflows/release.yml': workflow(
			"{ push: { tags: ['v*'] } }",
			'gh release create "$GITHUB_REF_NAME" widget.zip',
		),
	});
	await adopt(repository, true);
	const tag = { event: 'push', branch: 'v1.2.0', attempt: 1 };
	const target = world.github.head(repository);
	repository.refs.set(`tags/${tag.branch}`, target);
	const newer = { ...tag, id: 9002, createdAt: '2026-01-02T00:00:00Z' };
	const older = { ...tag, id: 9001, createdAt: '2026-01-01T00:00:00Z' };
	await complete(repository, { ...newer, conclusion: 'failure' });
	repository.releases.push({
		id: 42,
		tag: tag.branch,
		target,
		draft: false,
		prerelease: false,
		authorId: 1,
		body: '',
		assets: ['widget.zip'],
	});
	const runs = await complete(repository, { ...older, conclusion: 'success' });
	expect(runs.map(run => [run.runId, run.state, run.runCreatedAt]).sort()).toEqual([
		[older.id, 'succeeded', Date.parse(older.createdAt)],
		[newer.id, 'failed', Date.parse(newer.createdAt)],
	]);
	const board = dashboard(runs, [], []);
	expect(board.waiting).toMatchObject([{ runId: newer.id, state: 'failed' }]);
	expect(board.releases[0]?.latest.runId).toBe(newer.id);
	const late = defined(runs.find(run => run.runId === older.id));
	const paged = dashboard([late], [], [], { replacements: board.waiting });
	expect(paged.releases.map(release => ({
		status: releaseProgress(release).kind,
		latest: release.latest.runId,
		shown: release.attempts.map(run => run.runId),
	}))).toEqual([{ status: 'attention', latest: newer.id, shown: [older.id] }]);
	const legacy = runs.map(run => ({ ...run, runCreatedAt: undefined })).reverse();
	expect(dashboard(legacy, [], []).waiting.map(run => run.runId)).toEqual([newer.id]);

	const api = bearer(world, await world.cliSession());
	const retry = await api('/api/executions/recover', { id: defined(board.waiting[0]).id, recovery: 'retry' });
	expect(retry.status).toBe(200);
	const retried = await complete(repository, { ...newer, conclusion: 'success', attempt: 2 });
	expect(retried.find(run => run.runId === newer.id)).toMatchObject({ state: 'succeeded', runAttempt: 2 });
	expect(dashboard(retried, [], []).waiting).toEqual([]);
});

test('retrying a failed observed tag release by its short ID re-runs the failed jobs', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const [failed] = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'failure',
		attempt: 1,
	});
	if (!failed) throw new Error('Expected the failed release');
	const api = bearer(world, await world.cliSession());
	const retried = await api('/api/executions/recover', { id: failed.id.slice(0, 12), recovery: 'retry' });
	expect([retried.status, field(retried.body, 'id'), field(retried.body, 'state')]).toEqual([
		200,
		failed.id,
		'uncertain',
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(2);
	world.npm.publish('widget', '1.2.0');
	const after = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'success',
		attempt: 2,
	});
	expect(after.map(execution => [execution.runAttempt, execution.state])).toEqual([[2, 'succeeded']]);
});

async function failedTagRelease(conclusion: string, tag: string, ref?: string) {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { plan } = await adopt(repository, true);
	if (ref !== undefined) await pin(repository, plan, ref);
	repository.refs.set(`tags/${tag}`, world.github.head(repository));
	const [failed] = await complete(repository, { id: 9001, event: 'push', branch: tag, conclusion, attempt: 1 });
	if (failed?.state !== 'failed') throw new Error('Expected the failed release');
	const api = bearer(world, await world.cliSession());
	const retry = () => api('/api/executions/recover', { id: failed.id, recovery: 'retry' });
	return { repository, failed, retry };
}

test('a retry refuses an observed release whose tag moved to a later commit', async () => {
	const { repository, failed, retry } = await failedTagRelease('failure', 'widget-v1.2.0');
	const later = world.github.push(repository, { 'README.md': '# widget\n' }, 'Document widget');
	repository.refs.set('tags/widget-v1.2.0', later.sha);
	const refused = await retry();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		`Tag widget-v1.2.0 moved to ${later.sha.slice(0, 12)}; this release builds ${failed.sourceSha.slice(0, 12)}`,
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
});

test('a retry refuses a moved tag of a shorthand tag pattern', async () => {
	const { repository, failed, retry } = await failedTagRelease('failure', 'widget-v1.2.0', 'widget-v*');
	const later = world.github.push(repository, { 'README.md': '# widget\n' }, 'Document widget');
	repository.refs.set('tags/widget-v1.2.0', later.sha);
	const refused = await retry();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		`Tag widget-v1.2.0 moved to ${later.sha.slice(0, 12)}; this release builds ${failed.sourceSha.slice(0, 12)}`,
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
});

test('a retry refuses an observed release whose tag was deleted while a branch has its name', async () => {
	const { repository, retry } = await failedTagRelease('failure', 'widget-v1.2.0');
	repository.refs.set('heads/widget-v1.2.0', world.github.head(repository));
	repository.refs.delete('tags/widget-v1.2.0');
	const refused = await retry();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		'Workflow ref widget-v1.2.0 no longer exists',
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
});

test('a retry refuses a shorthand tag pattern whose tag was deleted while a branch has its name', async () => {
	const { repository, failed, retry } = await failedTagRelease('failure', 'widget-v1.2.0', 'widget-v*');
	expect(failed.refNamespace).toBe('tags');
	repository.refs.set('heads/widget-v1.2.0', world.github.head(repository));
	repository.refs.delete('tags/widget-v1.2.0');
	const refused = await retry();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		'Workflow ref widget-v1.2.0 no longer exists',
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
});

test('a retry of a branch run under a shorthand pattern ignores a tag created with the branch name', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { plan } = await adopt(repository, true);
	await pin(repository, plan, 'widget-v*');
	repository.refs.set('heads/widget-v1.2.0', world.github.head(repository));
	const [failed] = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'failure',
		attempt: 1,
	});
	expect([failed?.state, failed?.version, failed?.refNamespace]).toEqual(['failed', undefined, 'heads']);
	const later = world.github.push(repository, { 'README.md': '# widget\n' }, 'Document widget');
	repository.refs.set('tags/widget-v1.2.0', later.sha);
	const api = bearer(world, await world.cliSession());
	const retried = await api('/api/executions/recover', { id: failed?.id ?? '', recovery: 'retry' });
	expect([retried.status, field(retried.body, 'state')]).toEqual([200, 'uncertain']);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(2);
});

test('an execution stored without its ref namespace still probes tags and then branches', async () => {
	const { repository, failed, retry } = await failedTagRelease('failure', 'widget-v1.2.0', 'widget-v*');
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = `execution:${failed.id}`;
	const stored = decodeSync(looseStruct({ refNamespace: Schema.Unknown }), await storage.get(key));
	delete stored.refNamespace;
	await storage.put(key, stored);
	repository.refs.set('heads/widget-v1.2.0', world.github.head(repository));
	repository.refs.delete('tags/widget-v1.2.0');
	expect((await retry()).status).toBe(200);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(2);
});

test.each(['observe-release', 'observe-release-2'])(
	'legacy release registers once on the matching %s tag binding',
	async name => {
		const run = await beginTagRun(world, {
			'observe-release': { ...tagObserver, ref: 'refs/heads/master' },
			'observe-release-3': { ...tagObserver, file: 'ci.yml' },
			[name]: tagObserver,
		});
		const registered = await run.begin('release', 'v1.2.0');
		expect(registered.status).toBe(200);
		expect(registered.body).toMatchObject({
			operation: name,
			runId: 9001,
			state: 'running',
			workflowFile: 'release.yml',
			version: '1.2.0',
			configurationWarningAnnotations: [],
		});
		const id = field(registered.body, 'id');
		for (const operation of [undefined, 'release', name]) {
			const again = await run.begin(operation);
			expect(again.status).toBe(200);
			expect(again.body).toMatchObject({ id, operation: name });
		}
		const observed = (await run.executions()).filter(execution => execution.trigger.kind === 'observed');
		expect(observed).toMatchObject([{ id, operation: name, refNamespace: 'tags' }]);
	},
);

const refusedLegacyTagRuns: { scenario: string; bindings: Record<string, typeof tagObserver>; file?: string }[] = [
	{
		scenario: 'two matching observers',
		bindings: { 'observe-release': tagObserver, 'observe-release-2': tagObserver },
	},
	{ scenario: 'a different workflow file', bindings: { 'observe-release': { ...tagObserver, file: 'ci.yml' } } },
	{ scenario: 'a different ref', bindings: { 'observe-release': { ...tagObserver, ref: 'refs/tags/other-*' } } },
	{ scenario: 'an unrelated observer', bindings: { 'observe-release-notify': tagObserver } },
	{ scenario: 'the managed release workflow', bindings: {}, file: 'publish.yml' },
	{
		scenario: 'a matching dispatch binding',
		bindings: {
			'observe-release': { ...tagObserver, mode: 'dispatch', file: 'publish.yml', ref: 'refs/tags/v1.2.0' },
		},
		file: 'publish.yml',
	},
];

test.each(refusedLegacyTagRuns)(
	'legacy release refuses $scenario before creating an execution',
	async ({ bindings, file }) => {
		const run = await beginTagRun(world, bindings, file);
		const before = await run.executions();
		const refused = await run.begin('release');
		expect(refused.status).toBe(422);
		expect(await run.executions()).toEqual(before);
	},
);

test('a workflow can register by its authenticated file and ref without naming its configured operation', async () => {
	const run = await beginTagRun(world, {
		mirror: { ...tagObserver, file: 'ci.yml' },
		branch: { ...tagObserver, ref: 'refs/heads/master' },
		'publish-npm': tagObserver,
	});
	const registered = await run.begin();
	expect(registered.status).toBe(200);
	expect(registered.body).toMatchObject({ operation: 'publish-npm', version: '1.2.0', runId: 9001 });
});

test.each([
	{ request: 'release', first: 'observe-release', second: 'observe-release-2', legacyJournal: false },
	{ request: undefined, first: 'publish-npm', second: 'publish-docs', legacyJournal: false },
	{ request: 'release', first: 'observe-release-2', second: 'observe-release', legacyJournal: true },
])('a repeated begin cannot change from $first to $second after a configuration refresh', async ({
	request,
	first,
	second,
	legacyJournal,
}) => {
	const run = await beginTagRun(world, { [first]: tagObserver });
	const registered = await run.begin(request);
	expect(registered.status).toBe(200);
	expect(registered.body).toMatchObject({ operation: first });
	const id = field(registered.body, 'id');

	if (legacyJournal) {
		const storage = world.coordinators.instance(String(run.repository.id)).storage;
		expect(await storage.delete(Keys.workflowRegistration.prefix + 'main:9001')).toBe(true);
	}
	const config = editableConfiguration();
	config.streams.main.workflows = { [first]: { ...tagObserver, ref: 'refs/heads/master' }, [second]: tagObserver };
	config.streams.main.release.workflow.ref = 'refs/tags/v1.2.0';
	config.streams.main.release.workflow.publications = [];
	world.github.push(run.repository, { '.github/beepboop.json': JSON.stringify(config) }, 'Rename workflow operation');
	await world.run(
		Automation.use(service =>
			service.catalog.refresh(run.repository.name, run.repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const again = await run.begin(request);
	expect((await run.executions()).filter(execution => execution.trigger.kind === 'observed')).toMatchObject([
		{ id, operation: first, runId: 9001 },
	]);
	expect(again.status).toBe(409);
	expect(again.body).toMatchObject({ problem: { code: 'conflict', kind: 'stale-revision' } });
});

test('a workflow with no matching file and ref cannot register without an operation', async () => {
	const run = await beginTagRun(world, {
		mirror: { ...tagObserver, file: 'ci.yml' },
		branch: { ...tagObserver, ref: 'refs/heads/master' },
	});
	const before = await run.executions();
	expect((await run.begin()).status).toBe(422);
	expect(await run.executions()).toEqual(before);
});

test('a tag workflow that omits the version gets the tag version when it registers', async () => {
	const run = await beginTagRun(world, { 'observe-release': tagObserver });
	const registered = await run.begin('release');
	expect(registered.status).toBe(200);
	expect(registered.body).toMatchObject({ operation: 'observe-release', version: '1.2.0' });
});

test.each([7999, 19000])('a registration retry taking %i ms shares the original deadline', async duration => {
	await Effect.runPromise(
		Effect.gen(function*() {
			yield* TestClock.setTime(0);
			let attempts = 0;
			const register = Effect.gen(function*() {
				const attempt = ++attempts;
				if (attempt <= 2) {
					yield* Effect.sleep(1000);
					return yield* domainError({
						code: 'upstream',
						service: 'github',
						retryable: true,
						reason: 'release-workflow-running',
					}, `Waiting on attempt ${attempt}`);
				}
				yield* Effect.sleep(duration);
				return 'registered';
			});
			const fiber = yield* Effect.forkChild(
				registerWhileParentRuns(register, 20000).pipe(Effect.catch(error => Effect.succeed(error.message))),
			);
			yield* TestClock.adjust(20000);
			expect(attempts).toBe(3);
			expect(fiber.pollUnsafe()).toBeDefined();
			expect(yield* Fiber.join(fiber)).toBe(duration === 7999 ? 'registered' : 'Waiting on attempt 2');
		}).pipe(Effect.provide(TestClock.layer())),
	);
});

test('begin returns the retryable release status at the deadline without binding or re-enqueuing the tag run', async () => {
	const { run, historicalId, parentRun } = await frozenTagRun(world);
	const start = world.coordinators.calls.length;
	const waits: number[] = [];
	world.onRegistrationPoll = ms => {
		waits.push(ms);
		world.advance(ms);
	};
	const waiting = await run.begin('release', 'v1.2.0');
	expect(waiting.status).toBe(502);
	expect(waiting.body).toMatchObject({
		problem: { code: 'upstream', service: 'github', retryable: true, reason: 'release-workflow-running' },
	});
	expect(waits).toEqual([5000, 5000, 5000, 5000]);
	expect(world.coordinators.calls.slice(start).filter(call => call.method === 'enqueue')).toHaveLength(1);
	const pending = defined((await run.executions()).find(entry => entry.id === historicalId));
	expect(pending.state).toBe('pending');
	expect(pending.runId).toBeUndefined();
	parentRun.status = 'completed';
	parentRun.conclusion = 'success';
	expect((await run.begin('release', 'v1.2.0')).body).toMatchObject({ id: historicalId, state: 'running' });
	expect(waits).toHaveLength(4);
});

test.each(['failed release', 'new tag run attempt'])('begin stops waiting after a %s', async scenario => {
	const { run, historicalId, parentRun, repository, trigger } = await frozenTagRun(world);
	const waits: number[] = [];
	world.onRegistrationPoll = ms => {
		waits.push(ms);
		world.advance(ms);
		parentRun.status = 'completed';
		parentRun.conclusion = scenario === 'failed release' ? 'failure' : 'success';
		if (scenario === 'new tag run attempt') {
			defined(repository.runs.find(entry => entry.id === trigger.runId)).attempt++;
		}
	};
	const refused = await run.begin('release', 'v1.2.0');
	expect(refused.status).toBe(422);
	expect(refused.body).toMatchObject({
		error: scenario === 'failed release' ? 'Execution dependencies have not succeeded' : 'Run identity mismatch',
	});
	expect(waits).toEqual([5000]);
	expect((await run.executions()).find(entry => entry.id === historicalId)?.runId).toBeUndefined();
});

test('a frozen tag workflow waits for its managed parent and retries under the same historical execution', async () => {
	const { run, repository, trigger, historicalId, operation, sourceSha, version, parent, parentRun } =
		await frozenTagRun(world);
	const waits: number[] = [];
	world.onRegistrationPoll = ms => {
		waits.push(ms);
		world.advance(ms);
		parentRun.status = 'completed';
		parentRun.conclusion = 'success';
	};
	const registered = await run.begin('release', 'v1.2.0');
	expect(waits).toHaveLength(1);
	expect(registered.status).toBe(200);
	expect(registered.body).toMatchObject({ id: historicalId, operation, version });
	const linked = { id: historicalId, dependencies: [parent.id], refNamespace: 'tags' };
	const observed = async () => (await run.executions()).filter(execution => execution.trigger.kind === 'observed');
	expect(await observed()).toMatchObject([{ ...linked, runAttempt: 1 }]);

	await complete(repository, { id: trigger.runId, event: 'push', branch: 'v1.2.0', conclusion: 'failure', attempt: 1 });
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/executions/recover', { id: historicalId, recovery: 'retry' })).status).toBe(200);
	const retry = await run.begin('release', 'v1.2.0', 2);
	expect(retry.status).toBe(200);
	expect(retry.body).toMatchObject({ id: historicalId, operation, runId: trigger.runId, state: 'running' });
	expect(await observed()).toMatchObject([{ ...linked, runAttempt: 2 }]);
	await complete(repository, { id: trigger.runId, event: 'push', branch: 'v1.2.0', conclusion: 'failure', attempt: 2 });
	const path = '.github/workflows/release.yml';
	const head =
		world.github.push(repository, { [path]: taggedPublisher.replace('widget-v*', 'v*') }, 'Add recovery').sha;
	expect((await api('/api/executions/recovery-setup/apply', { id: historicalId, head, delivery: 'direct' })).status)
		.toBe(200);
	expect((await api('/api/executions/recover', { id: historicalId, recovery: 'redispatch' })).status).toBe(200);
	await world.wait(16_000);
	const dispatched = defined(repository.runs.find(entry => entry.inputs.beepboop_execution_id === historicalId));
	expect(dispatched.inputs.beepboop_release_tag).toBe('v1.2.0');
	dispatched.status = 'in_progress';
	await begin(
		world,
		runIdentity(repository, dispatched, 'release.yml'),
		historicalId,
		'main',
		configuredOperationNamed(operation),
	);
	expect(await observed()).toMatchObject([{
		id: historicalId,
		dependencies: [parent.id],
		refNamespace: 'heads',
		state: 'running',
		sourceSha,
	}]);
});

test('an older client sending publish and a job naming another operation can register the same run', async () => {
	const run = await beginTagRun(world, { publish: tagObserver, docs: tagObserver });
	const before = await run.executions();
	expect((await run.begin()).status).toBe(422);
	expect(await run.executions()).toEqual(before);
	const named = await run.begin('docs', '1.2.1-rc.1');
	expect(named.status).toBe(200);
	expect(named.body).toMatchObject({ operation: 'docs', version: '1.2.1-rc.1' });
	const sibling = await run.begin('publish');
	expect(sibling.status).toBe(200);
	expect(sibling.body).toMatchObject({ operation: 'publish', runId: 9001 });
	expect(field(sibling.body, 'id')).not.toBe(field(named.body, 'id'));
});

test('a run that registers itself records the namespace of the ref it ran on', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { plan } = await adopt(repository, true);
	await pin(repository, plan, 'widget-v*');
	const [stream] = plan.choices.streams;
	const operation = stream?.observe?.[0]?.name;
	if (!stream || operation === undefined) throw new Error('Expected an observed stream');
	const sha = world.github.head(repository);
	repository.refs.set('tags/widget-v1.2.0', sha);
	repository.refs.set('heads/widget-v1.3.0', sha);
	const registered: [string, string | undefined][] = [];
	for (const [id, namespace, name] of [[9001, 'tags', 'widget-v1.2.0'], [9002, 'heads', 'widget-v1.3.0']] as const) {
		repository.runs.push({
			id,
			path: '.github/workflows/release.yml',
			event: 'push',
			headSha: sha,
			headBranch: name,
			status: 'in_progress',
			conclusion: null,
			attempt: 1,
			title: 'Release',
			inputs: {},
		});
		const identity = {
			repository,
			runId: id,
			sha,
			file: 'release.yml',
			ref: `refs/${namespace}/${name}`,
			event: 'push',
		};
		await begin(world, identity, '', stream.name, configuredOperationNamed(operation));
	}
	const journal = await world.coordinator(repository).exportJournal();
	for (const entry of journal.filter(candidate => candidate.key.startsWith('execution:'))) {
		const execution = decodeExecutionV1(entry.value);
		registered.push([executionTriggerKey(execution.trigger), execution.refNamespace]);
	}
	expect(registered.sort()).toEqual([['observed:9001', 'tags'], ['observed:9002', 'heads']]);
});

test('a retry refuses an exact tag ref whose tag was deleted while a branch has its name', async () => {
	const { repository, retry } = await failedTagRelease('failure', 'widget-v1.2.0', 'refs/tags/widget-v1.2.0');
	repository.refs.set('heads/widget-v1.2.0', world.github.head(repository));
	repository.refs.delete('tags/widget-v1.2.0');
	const refused = await retry();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		'Workflow ref widget-v1.2.0 no longer exists',
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
});

test('a retry of an exact tag ref reads the tag while a branch with its name sits at another commit', async () => {
	const { repository, retry } = await failedTagRelease('failure', 'widget-v1.2.0', 'refs/tags/widget-v1.2.0');
	const later = world.github.push(repository, { 'README.md': '# widget\n' }, 'Document widget');
	repository.refs.set('heads/widget-v1.2.0', later.sha);
	const retried = await retry();
	expect([retried.status, field(retried.body, 'state')]).toEqual([200, 'uncertain']);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(2);
});

test('a retry refuses an exact tag ref whose tag moved to a later commit', async () => {
	const { repository, failed, retry } = await failedTagRelease('failure', 'widget-v1.2.0', 'refs/tags/widget-v1.2.0');
	const later = world.github.push(repository, { 'README.md': '# widget\n' }, 'Document widget');
	repository.refs.set('tags/widget-v1.2.0', later.sha);
	const refused = await retry();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		`Tag widget-v1.2.0 moved to ${later.sha.slice(0, 12)}; this release builds ${failed.sourceSha.slice(0, 12)}`,
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
});

test('a retry refuses an observed release whose run succeeded', async () => {
	const { repository, retry } = await failedTagRelease('success', 'widget-v1.3.0');
	const refused = await retry();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		'Workflow run 9001 succeeded, so it has no failed jobs to re-run. Fix the reported problem and re-run the workflow on GitHub',
	]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
});

test('a short ID that matches no operation is unknown', async () => {
	const api = bearer(world, await world.cliSession());
	const missing = await api('/api/executions/recover', { id: 'abcdef012345', recovery: 'retry' });
	expect(missing.status).toBe(404);
});

async function storedState(repository: Repository, id: string): Promise<string> {
	const journal = await world.coordinator(repository).exportJournal();
	const entry = journal.find(candidate => candidate.key === `execution:${id}`);
	if (!entry) throw new Error('Expected the stored execution');
	return decodeExecutionV1(entry.value).state;
}

test('a short ID shared by two operations is refused before either changes', async () => {
	const { repository, failed } = await failedTagRelease('failure', 'widget-v1.2.0');
	const prefix = failed.id.slice(0, 8);
	const twin = `${prefix}${failed.id.slice(8).split('').reverse().join('')}`;
	expect(twin).not.toBe(failed.id);
	const row = decodeSync(
		mutableStruct({
			repository_id: Schema.Finite,
			state: Schema.String,
			document: Schema.String,
			updated_at: Schema.Finite,
		}),
		await world.db.prepare('SELECT repository_id,state,document,updated_at FROM executions WHERE id=?')
			.bind(failed.id).first(),
	);
	await world.db.prepare('INSERT INTO executions(id,repository_id,state,document,updated_at) VALUES(?,?,?,?,?)')
		.bind(twin, row.repository_id, row.state, row.document, row.updated_at).run();
	const api = bearer(world, await world.cliSession());
	for (
		const refused of [
			await api('/api/executions/recover', { id: prefix, recovery: 'retry' }),
			await api('/api/executions/cancel', { id: prefix }),
		]
	) {
		expect([refused.status, field(refused.body, 'error')]).toEqual([
			422,
			`Several executions start with ${prefix}; give more of the ID`,
		]);
	}
	expect(await storedState(repository, failed.id)).toBe('failed');
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
	const longer = await api('/api/executions/cancel', { id: failed.id.slice(0, 63) });
	expect([longer.status, field(longer.body, 'id'), field(longer.body, 'state')]).toEqual([200, failed.id, 'cancelled']);
});

test('a short ID needs eight characters', async () => {
	const { repository, failed } = await failedTagRelease('failure', 'widget-v1.2.0');
	const api = bearer(world, await world.cliSession());
	const short = await api('/api/executions/recover', { id: failed.id.slice(0, 7), recovery: 'retry' });
	expect(short.status).toBe(404);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
	const retried = await api('/api/executions/recover', { id: failed.id.slice(0, 8), recovery: 'retry' });
	expect([retried.status, field(retried.body, 'id')]).toEqual([200, failed.id]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(2);
});

test('cancelling by short ID cancels that operation', async () => {
	const { repository, failed } = await failedTagRelease('failure', 'widget-v1.2.0');
	const api = bearer(world, await world.cliSession());
	const cancelled = await api('/api/executions/cancel', { id: failed.id.slice(0, 8) });
	expect([cancelled.status, field(cancelled.body, 'id'), field(cancelled.body, 'state')]).toEqual([
		200,
		failed.id,
		'cancelled',
	]);
	expect(await storedState(repository, failed.id)).toBe('cancelled');
});

test('a full ID with its repository reaches an operation the index has no row for', async () => {
	const { repository, failed } = await failedTagRelease('failure', 'widget-v1.2.0');
	await world.db.prepare('DELETE FROM executions WHERE id=?').bind(failed.id).run();
	const api = bearer(world, await world.cliSession());
	const unknown = await api('/api/executions/recover', { id: failed.id, recovery: 'retry' });
	expect(unknown.status).toBe(404);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(1);
	const retried = await api('/api/executions/recover', {
		id: failed.id,
		repositoryId: repository.id,
		recovery: 'retry',
	});
	expect([retried.status, field(retried.body, 'id')]).toEqual([200, failed.id]);
	expect(repository.runs.find(run => run.id === 9001)?.attempt).toBe(2);
});

test('a run without its tag fails once and an unreadable run stops being retried', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	const [execution] = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'success',
		attempt: 1,
	});
	expect(execution?.state).toBe('failed');
	expect(execution?.reason).toBe('Release tag widget-v1.2.0 was not found');
	await world.workflowRun(repository, { id: 9999, path: '.github/workflows/release.yml' }, 'success', 'push');
	await world.wait(2_000);
	await world.wait(12 * 60_000, 2_000);
	const journal = await world.coordinator(repository).exportJournal();
	expect(journal.filter(entry => entry.key.startsWith('observe:'))).toEqual([]);
});

test('a tag ahead of the manifest fails the observed release', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.3.0', world.github.head(repository));
	const [execution] = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.3.0',
		conclusion: 'success',
		attempt: 1,
	});
	expect(execution?.state).toBe('failed');
	expect(execution?.reason).toBe('Tag widget-v1.3.0 names version 1.3.0, but widget carries 1.2.0');
	expect(execution?.publications).toEqual([]);
});

test('an unsigned commit does not fail an observed release', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	const head = repository.commits.get(world.github.head(repository));
	if (!head) throw new Error('Expected the head commit');
	head.verified = false;
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const [execution] = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'success',
		attempt: 1,
	});
	expect(execution?.state).toBe('succeeded');
});

test('a workflow_run run on a prefixed tag matches its tag binding', async () => {
	const repository = world.github.create('octo/widget', {
		'package.json': JSON.stringify({ name: 'widget', version: '1.2.0' }),
		'.github/workflows/release.yml': workflow("{ push: { tags: ['widget-v*'] } }", 'echo build'),
		'.github/workflows/publish.yml': workflow(
			'{ workflow_run: { workflows: [Release], types: [completed] } }',
			'npm publish',
		),
	});
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe).toEqual([
		{ name: 'observe-release', file: 'release.yml', ref: 'refs/tags/widget-v*', publications: [], needs: ['release'] },
		{ name: 'publish', file: 'publish.yml', ref: 'refs/tags/widget-v*', publications: ['pkg:npm/widget'] },
	]);
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	await complete(repository, { id: 9001, event: 'push', branch: 'widget-v1.2.0', conclusion: 'success', attempt: 1 });
	const choices: SetupChoices = {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:npm/widget'],
			mustPublish: ['pkg:npm/widget'],
			versionScope: 'one-for-stream',
			observe: [{ name: 'publish', file: 'publish.yml', ref: 'refs/tags/widget-v*', publications: ['pkg:npm/widget'] }],
		}],
	};
	const api = bearer(world, await world.cliSession());
	await applyChoices(api, repository.name, choices);
	world.github.merge(repository, 2);
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const executions = await complete(repository, {
		id: 9002,
		event: 'workflow_run',
		branch: 'widget-v1.2.0',
		conclusion: 'success',
		attempt: 1,
		path: '.github/workflows/publish.yml',
	});
	const followed = executions.find(execution => execution.runId === 9002);
	expect(followed?.operation).toBe<string | undefined>('publish');
	expect(followed?.version).toBe('1.2.0');
	expect(followed?.publications.map(publication => [publication.id, publication.outcome])).toEqual([
		['pkg:npm/widget', 'succeeded'],
	]);
});

test('a tag push on a workflow with tag and branch triggers is recorded once', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'], branches: [master, next] } }");
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe?.map(binding => binding.ref)).toEqual([
		'refs/tags/widget-v*',
		'refs/heads/*',
	]);
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	const executions = await complete(repository, {
		id: 9001,
		event: 'push',
		branch: 'widget-v1.2.0',
		conclusion: 'success',
		attempt: 1,
	});
	expect(executions.map(execution => [execution.operation, execution.version])).toEqual([['observe-release', '1.2.0']]);
});

test('a branch push is not classified as a tag by a tag glob', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['*'], branches: [master] } }");
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe?.map(binding => binding.ref)).toContain('refs/tags/*');
	world.npm.publish('widget', '1.2.0');
	const executions = await observe(repository, 'push', 'master');
	expect(executions.map(execution => [execution.state, execution.reason])).toEqual([['succeeded', undefined]]);
});

test('reopening setup keeps an empty required set', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const api = bearer(world, await world.cliSession());
	const suggested = await discoverSetup(api, repository.name);
	const [stream] = suggested.choices.streams;
	if (!stream?.observe) throw new Error('Expected an observed stream');
	const choices: SetupChoices = { streams: [{ ...stream, mustPublish: [] }] };
	await applyChoices(api, repository.name, choices);
	world.github.merge(repository, 1);
	const reopened = await discoverSetup(api, repository.name);
	expect(reopened.choices.streams[0]?.mustPublish).toEqual([]);
});

test('a run without a head branch is ignored', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'], branches: [master, next] } }");
	await adopt(repository);
	repository.runs.push({
		id: 9001,
		path: '.github/workflows/release.yml',
		event: 'push',
		headSha: world.github.head(repository),
		headBranch: null,
		status: 'completed',
		conclusion: 'success',
		attempt: 1,
		title: 'Release',
		inputs: {},
	});
	await world.workflowRun(repository, { id: 9001, path: '.github/workflows/release.yml' }, 'success', 'push');
	await world.wait(2_000);
	const journal = await world.coordinator(repository).exportJournal();
	expect(journal.filter(entry => entry.key.startsWith('execution:') || entry.key.startsWith('observe:'))).toEqual([]);
});

test("a tag glob on one workflow does not reclassify another workflow's branch runs", async () => {
	const repository = world.github.create('octo/widget', {
		'package.json': JSON.stringify({ name: 'widget', version: '1.2.0' }),
		'.github/workflows/release.yml': workflow('{ release: { types: [published] } }', 'npm publish'),
		'.github/workflows/snapshot.yml': workflow('{ push: { branches: [master] } }', 'npm publish --tag next'),
	});
	const { plan } = await adopt(repository);
	expect(plan.choices.streams.flatMap(stream => stream.observe?.map(binding => binding.ref) ?? []).sort()).toEqual([
		'refs/heads/master',
		'refs/tags/*',
	]);
	const [execution] = await observe(repository, 'push', 'master', '.github/workflows/snapshot.yml');
	expect(execution?.operation).toBe<string | undefined>('snapshot');
	expect(execution?.state).toBe('succeeded');
	expect(execution?.version).toBeUndefined();
});

test('a transient tag lookup failure is retried instead of failing the release', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	await adopt(repository);
	world.npm.publish('widget', '1.2.0');
	repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
	let failing = true;
	world.network.serve('api.github.com', request =>
		failing && request.url.includes('/git/ref/tags/widget-v1.2.0')
			? Response.json({ message: 'Unicorn' }, { status: 503 })
			: world.github.handle(request));
	const first = await observe(repository, 'push', 'widget-v1.2.0');
	expect(first).toEqual([]);
	failing = false;
	await world.wait(2 * 60_000, 2_000);
	const journal = await world.coordinator(repository).exportJournal();
	const executions = journal.filter(entry => entry.key.startsWith('execution:')).map(entry =>
		decodeExecutionV1(entry.value)
	);
	expect(executions.map(execution => [execution.version, execution.state])).toEqual([['1.2.0', 'succeeded']]);
	world.network.serve('api.github.com', request => world.github.handle(request));
});

test('a publisher on a non-default branch is observed on that branch', async () => {
	const repository = npmRelease('snapshots', '1.0.0', '{ push: { branches: [release] } }', 'npm publish --tag next');
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe).toEqual([
		{ name: 'observe-release', file: 'release.yml', ref: 'refs/heads/release', publications: [] },
	]);
	const [execution] = await observe(repository, 'push', 'release');
	expect(execution?.stream).toBe(plan.choices.streams[0]?.name);
	expect(execution?.publications).toEqual([]);
});

test('editing an adopted stream clears publications and leaves observation', async () => {
	const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
	const { reopened } = await adopt(repository);
	const api = bearer(world, await world.cliSession());
	const stored = async () =>
		decodeSync(
			mutableStruct({
				streams: mutableRecord(
					Schema.String,
					mutableStruct({
						workflows: Schema.optional(
							mutableRecord(Schema.String, mutableStruct({ mode: Schema.String }).pipe(preserveUnknown)),
						),
					}).pipe(preserveUnknown),
				),
			}),
			JSON.parse(world.github.file(repository, '.github/beepboop.json', updateBranch) ?? '{}'),
		);
	const apply = async (choices: SetupChoices) => {
		await applyChoices(api, repository.name, choices);
	};
	const [stream] = reopened.choices.streams;
	if (!stream?.observe) throw new Error('Expected an observed stream');
	await apply({
		streams: [{
			...stream,
			packages: [],
			mustPublish: [],
			observe: stream.observe.map(binding => ({ ...binding, publications: [] })),
		}],
	});
	expect((await stored()).streams[stream.name]?.workflows?.['observe-release']).toEqual({
		file: 'release.yml',
		mode: 'observe',
		ref: 'refs/tags/widget-v*',
		publications: [],
		needs: ['release'],
	});
	const { observe: _observe, versionSource: _versionSource, ...managed } = stream;
	await apply({
		streams: [{
			...managed,
			prepare: {
				file: 'prepare.yml',
				job: 'prepare',
				existingTriggers: 'keep-and-report',
				commands: 'npm install',
				publicationSteps: {},
			},
			release: {
				file: 'publish.yml',
				job: 'release',
				existingTriggers: 'keep-and-report',
				commands: 'npm publish',
				publicationSteps: {},
			},
		}],
	});
	const workflows = (await stored()).streams[stream.name]?.workflows ?? {};
	expect(Object.values(workflows).filter(binding => binding.mode === 'observe')).toEqual([]);
});

test('every tag family of a workflow is observed', async () => {
	const repository = npmRelease('families', '1.0.0', "{ push: { tags: ['foo-v*', 'bar-v*'] } }");
	const { plan } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe?.map(binding => binding.ref)).toEqual([
		'refs/tags/foo-v*',
		'refs/tags/bar-v*',
	]);
	world.npm.publish('families', '1.0.0');
	repository.refs.set('tags/bar-v1.0.0', world.github.head(repository));
	const [execution] = await observe(repository, 'push', 'bar-v1.0.0');
	expect(execution?.version).toBe('1.0.0');
	expect(execution?.publications.map(publication => publication.outcome)).toEqual(['succeeded']);
});

test('each adopted tag family gets its own release starter', async () => {
	const release = (name: string) => `\
name: ${name}
on: { push: { tags: ['${name}-v*'] } }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: npm publish packages/${name}
`;
	const repository = world.github.create('octo/families', {
		'packages/alpha/package.json': JSON.stringify({ name: 'alpha', version: '1.0.0' }),
		'packages/beta/package.json': JSON.stringify({ name: 'beta', version: '2.0.0' }),
		'package-lock.json': '{}\n',
		'.github/workflows/alpha.yml': release('alpha'),
		'.github/workflows/beta.yml': release('beta'),
		'.github/workflows/release-alpha.yml': workflow('{ workflow_dispatch: {} }', 'echo taken'),
	});
	const api = bearer(world, await world.cliSession());
	const plan = await discoverSetup(api, repository.name);
	expect(plan.blockers).toEqual([]);
	expect(plan.choices.streams.map(stream => ({
		name: stream.name,
		prepare: stream.prepare?.file,
		release: stream.release && { file: stream.release.file, tagPrefix: stream.release.tagPrefix },
		observe: stream.observe?.map(binding => ({ ref: binding.ref, needs: binding.needs })),
	}))).toEqual([
		{
			name: streamName('alpha'),
			prepare: 'prepare-release.yml',
			release: { file: 'release-alpha-2.yml', tagPrefix: 'alpha-v' },
			observe: [{ ref: 'refs/tags/alpha-v*', needs: ['release'] }],
		},
		{
			name: streamName('beta'),
			prepare: 'prepare-release-2.yml',
			release: { file: 'release-beta.yml', tagPrefix: 'beta-v' },
			observe: [{ ref: 'refs/tags/beta-v*', needs: ['release'] }],
		},
	]);
});

test('a workflow filename with dots is adopted', async () => {
	const repository = world.github.create('octo/dotted', {
		'Cargo.toml': `\
[package]
name = "dotted"
version = "0.1.0"
publish = false
`,
		'.github/workflows/release.plugin.yml': workflow(
			"{ push: { tags: ['v*'] } }",
			'gh release create "$GITHUB_REF_NAME" plugin.wasm',
		),
	});
	const { plan, reopened } = await adopt(repository);
	expect(plan.choices.streams[0]?.observe?.map(binding => binding.file)).toEqual(['release.plugin.yml']);
	expect(reopened.choices.streams).toEqual(plan.choices.streams);
});

async function observedPair(publications: string[]) {
	const repository = world.github.create('octo/pair', {
		'packages/a/package.json': JSON.stringify({ name: 'a', version: '1.0.0' }),
		'packages/b/package.json': JSON.stringify({ name: 'b', version: '1.0.0' }),
		'.github/workflows/release.yml': workflow('{ workflow_dispatch: {} }', 'cd packages/a && npm publish'),
	});
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const choices: SetupChoices = {
		streams: [{
			name: streamName('pair'),
			packages: ['pkg:npm/a', 'pkg:npm/b'],
			mustPublish: ['pkg:npm/a', 'pkg:npm/b'],
			versionScope: 'per-package',
			observe: [{ name: 'observe-release', file: 'release.yml', publications }],
		}],
	};
	await applyChoices(api, repository.name, choices);
	world.github.merge(repository, 1);
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	return repository;
}

test('an observed run records only the publications its binding lists', async () => {
	const repository = await observedPair(['pkg:npm/a']);
	world.npm.publish('a', '1.0.0');
	const [execution] = await observe(repository, 'workflow_dispatch', 'master');
	expect(execution?.publications.map(publication => [publication.id, publication.required, publication.outcome]))
		.toEqual([['pkg:npm/a', true, 'succeeded']]);
	expect(execution?.state).toBe('succeeded');
});

describe('a push finished green, but Beepboop got no publication from it', () => {
	/** A repository whose release workflow has one job, `publish`, for a package that is not on npm. */
	async function pushedRepository() {
		const repository = await observedPair(['pkg:npm/a']);
		const manifest = JSON.stringify({ name: 'a', version: '1.0.0', private: true });
		world.github.push(repository, { 'packages/a/package.json': manifest }, 'Stop publishing a');
		return repository;
	}
	const publishJob = (conclusion: string) => [{ name: 'publish', status: 'completed', conclusion }];
	type RunChanges = Partial<Parameters<typeof complete>[1]>;
	const greenRun = { event: 'workflow_dispatch', branch: 'master', attempt: 1, conclusion: 'success' };
	/** GitHub finishes a run. Returns the runs that Beepboop then lists under "Needs your attention". */
	async function finishRun(repository: Repository, id: number, changes: RunChanges = {}) {
		const executions = await complete(repository, { ...greenRun, id, ...changes });
		return dashboard(executions, [], []).waiting.map(run => run.runId);
	}
	const runOf = (repository: Repository, id: number) => defined(repository.runs.find(run => run.id === id));

	const situations: { situation: string; jobs: Run['jobs']; listed: number[] }[] = [
		{ situation: 'the publish job was skipped: nothing to release', jobs: publishJob('skipped'), listed: [] },
		{ situation: 'the publish job ran: the package is missing', jobs: publishJob('success'), listed: [1] },
		{ situation: 'GitHub shows no jobs: Beepboop cannot tell', jobs: undefined, listed: [1] },
	];
	test.each(situations)('$situation, listed = $listed', async ({ jobs, listed }) => {
		expect(await finishRun(await pushedRepository(), 1, { jobs })).toEqual(listed);
	});

	test('a listed run leaves the list once GitHub shows that its publish job was skipped', async () => {
		const repository = await pushedRepository();
		expect(await finishRun(repository, 1)).toEqual([1]);
		expect(await finishRun(repository, 2, { jobs: publishJob('skipped') })).toEqual([1]);
		runOf(repository, 1).jobs = publishJob('skipped');
		expect(await finishRun(repository, 3, { jobs: publishJob('skipped') })).toEqual([]);
	});

	test('the same, when the workflow file got a new name in between', async () => {
		const repository = await pushedRepository();
		expect(await finishRun(repository, 1)).toEqual([1]);
		runOf(repository, 1).jobs = publishJob('skipped');
		const workflowFile = defined(world.github.file(repository, '.github/workflows/release.yml'));
		const configuration = defined(world.github.file(repository, '.github/beepboop.json'));
		world.github.push(repository, {
			'.github/workflows/ship.yml': workflowFile,
			'.github/beepboop.json': configuration.replace('release.yml', 'ship.yml'),
		}, 'Rename the release workflow');
		const api = bearer(world, await world.cliSession());
		expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
		const path = '.github/workflows/ship.yml';
		expect(await finishRun(repository, 2, { path, jobs: publishJob('skipped') })).toEqual([]);
	});

	test('a failed run leaves the list when its second attempt has nothing to release', async () => {
		const repository = await pushedRepository();
		expect(await finishRun(repository, 1, { conclusion: 'failure', jobs: publishJob('failure') })).toEqual([1]);
		runOf(repository, 1).jobs = publishJob('skipped');
		expect(await finishRun(repository, 1, { attempt: 2 })).toEqual([]);
	});

	test('a run is not lost when GitHub refuses to show its jobs for a while', async () => {
		const repository = await pushedRepository();
		const log = loggedErrors();
		world.network.serve('api.github.com', request =>
			new URL(request.url).pathname.endsWith('/jobs')
				? Response.json({ message: 'Resource not accessible by integration' }, { status: 403 })
				: world.github.handle(request));
		await complete(repository, { ...greenRun, id: 1, jobs: publishJob('success') });
		expect(log.events()).toContainEqual(expect.objectContaining({
			event: 'skipped-publishers.failed',
			repository: repository.name,
			runId: 1,
			error: expect.stringContaining('HTTP 403'),
		}));
		world.network.serve('api.github.com', request => world.github.handle(request));
		await world.wait(60_000);
		expect(await finishRun(repository, 2, { jobs: publishJob('skipped') })).toEqual([1]);
	});

	test.each([
		['of another repository', 'other/repo/.github/workflows/shared.yml@v1'],
		['pinned to another version', 'octo/pair/.github/workflows/shared.yml@v1'],
	])('a job that calls a workflow %s may have published the package', async (_, uses) => {
		const repository = await pushedRepository();
		world.github.push(repository, {
			'.github/workflows/release.yml': `\
on: { workflow_dispatch: {} }
jobs:
  publish: { runs-on: ubuntu-latest, steps: [{ run: npm publish }] }
  shared: { uses: '${uses}' }
`,
			'.github/workflows/shared.yml':
				'on: { workflow_call: {} }\njobs: { test: { runs-on: ubuntu-latest, steps: [{ run: npm test }] } }\n',
		}, 'Publish with a shared workflow');
		const jobs = [...publishJob('skipped'), { name: 'shared / publish', status: 'completed', conclusion: 'success' }];
		expect(await finishRun(repository, 1, { jobs })).toEqual([1]);
	});

	test('an operation that was configured after the commit does not explain a job of that commit', async () => {
		const repository = await pushedRepository();
		const { sha: headSha } = world.github.push(repository, {
			'.github/workflows/release.yml': `\
on: { workflow_dispatch: {} }
jobs:
  publish: { runs-on: ubuntu-latest, steps: [{ run: npm publish }] }
  crate: { runs-on: ubuntu-latest, steps: [{ run: cargo publish }] }
`,
		}, 'Publish a crate too');
		const configuration = JSON.parse(defined(world.github.file(repository, '.github/beepboop.json')));
		const { workflows } = configuration.streams.pair;
		workflows.publish = { ...workflows['observe-release'], publications: ['pkg:npm/b'] };
		world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Watch publish');
		const api = bearer(world, await world.cliSession());
		expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
		const jobs = [...publishJob('success'), { name: 'crate', status: 'completed', conclusion: 'skipped' }];
		const executions = await complete(repository, { ...greenRun, id: 1, headSha, jobs });
		expect(executions.find(run => run.operation === 'observe-release')).toMatchObject({
			state: 'blocked',
			publishersSkipped: false,
		});
	});

	test('a publish job that ran counts, also when an operation of another workflow has the same name', () => {
		const repository = { id: 1, name: 'octo/example', defaultBranch: 'master' };
		const files = {
			'.github/workflows/release.yml': `\
on: push
jobs:
  publish: { runs-on: ubuntu-latest, steps: [{ run: npm publish }] }
  crate: { runs-on: ubuntu-latest, steps: [{ run: cargo publish }] }
`,
		};
		const jobs = [
			{ name: 'publish', status: 'completed', conclusion: 'success' },
			{ name: 'crate', status: 'completed', conclusion: 'skipped' },
		];
		const nothingToRelease = (fileOfPublishOperation: string) =>
			publishersSkipped(
				{ repository, sha: 'a'.repeat(40), files, paths: Object.keys(files) },
				{
					operation: 'observe-release',
					binding: { file: 'release.yml' },
					workflows: { publish: { file: fileOfPublishOperation } },
				},
				jobs,
			);
		expect(nothingToRelease('other.yml')).toBe(false);
		expect(nothingToRelease('release.yml')).toBe(true);
	});
});

async function branchRetries() {
	const repository = await observedPair(['pkg:npm/a', 'pkg:npm/b']);
	const dispatch = { event: 'workflow_dispatch', branch: 'master', attempt: 1 };
	const [first] = await complete(repository, {
		...dispatch,
		id: 9101,
		conclusion: 'future_conclusion',
		createdAt: '2026-01-01T00:00:00Z',
	});
	const original = defined(first);
	expect(original.state).toBe('uncertain');
	expect(original.version).toBeUndefined();
	expect(original.manifestTargets).toEqual([
		{ id: 'pkg:npm/a', version: '1.0.0' },
		{ id: 'pkg:npm/b', version: '1.0.0' },
	]);
	const retry = async (id: number) => {
		const runs = await complete(repository, { ...dispatch, id, conclusion: 'success' });
		const run = defined(runs.find(entry => entry.runId === id));
		expect(run.state).toBe('succeeded');
		return run;
	};
	world.npm.publish('a', '1.0.0');
	world.npm.publish('b', '1.0.0');
	const matching = await retry(9102);
	world.github.push(
		repository,
		{ 'packages/b/package.json': JSON.stringify({ name: 'b', version: '1.1.0' }) },
		'Bump b',
	);
	world.npm.publish('b', '1.1.0');
	const changed = await retry(9103);
	const partial = { ...matching, publications: matching.publications.slice(0, 1) };
	return { original, matching, changed, partial };
}

test('a branch retry clears an unknown outcome only after verifying every manifest version', async () => {
	const { original, matching, changed, partial } = await branchRetries();
	const waiting = (run: Execution) => dashboard([original, run], [], []).waiting.map(entry => entry.id);
	expect(waiting(changed)).toEqual([original.id]);
	expect(waiting({ ...matching, operation: operationOf('observe-other') })).toEqual([original.id]);
	expect(waiting(partial)).toEqual([original.id]);
	const implicit = {
		...original,
		workflow: { ...defined(original.workflow), publications: undefined },
		manifestTargets: [...defined(original.manifestTargets)].reverse(),
		publications: [],
	};
	expect(dashboard([implicit, partial], [], []).waiting.map(run => run.id)).toEqual([original.id]);
	expect(dashboard([matching, implicit], [], []).waiting).toEqual([]);
	const settled = dashboard([original, matching], [], []);
	expect(settled.waiting.map(run => run.id)).toEqual([]);
	expect(settled.history.map(run => run.id)).toEqual([original.id]);
});

test('Runs and Overview check branch receipts beyond the first page before retiring an uncertain run', async () => {
	const { original, matching, changed, partial } = await branchRetries();
	const persist = (run: Execution) =>
		world.db.prepare('INSERT OR REPLACE INTO executions(id,repository_id,state,document,updated_at) VALUES(?,?,?,?,?)')
			.bind(run.id, run.repositoryId, run.state, JSON.stringify(run), run.updatedAt);
	// The older GitHub run arrived after its retries, so only it remains on the first page.
	const delivered = Date.now();
	await world.db.batch([
		persist({ ...original, createdAt: delivered, updatedAt: delivered }),
		persist(partial),
		persist(changed),
		...Array.from({ length: 199 }, (_, i) => {
			const runId = 9200 + i;
			return persist({
				...matching,
				id: executionIdOf(`other-${i}`),
				operation: operationOf('observe-other'),
				workflow: { ...defined(matching.workflow), publications: [] },
				manifestTargets: [],
				publications: [],
				trigger: { kind: 'observed', runId },
				runId,
				createdAt: delivered - i - 1,
				updatedAt: delivered - i - 1,
			});
		}),
	]);
	await Effect.runPromise(new ProjectionBackfill(world.db).drain());
	const waiting = async () => {
		const context = { env: world.env, actor: 'admin' as const };
		const runs = await world.run(loaders.executions({ ...context, query: { repository: original.repository } }));
		const home = await world.run(loaders.overview({ ...context, query: {} }));
		for (const { executions } of [runs, home]) {
			const visible = executions.readable.map(run => run.id);
			expect(visible).toHaveLength(200);
			expect(visible).toContain(original.id);
			expect(visible).not.toContain(matching.id);
			expect(visible).not.toContain(changed.id);
		}
		return {
			runs: runsPage(runs).releases.flatMap(row => row.release.needing),
			overview: overview(home).waiting.map(run => run.id),
		};
	};
	expect(await waiting(), 'A partial receipt and a different version leave the original run actionable')
		.toEqual({ runs: [original.id], overview: [original.id] });
	await persist({
		...matching,
		id: executionIdOf('remaining-receipt'),
		trigger: { kind: 'observed', runId: 9104 },
		runId: 9104,
		publications: matching.publications.slice(1),
	}).run();
	expect(await waiting(), 'Receipts split across retries cover both original versions')
		.toEqual({ runs: [], overview: [] });
});

for (const [name, queue] of [['observation', 'observe'], ['tracking', 'track']] as const) {
	test(`a run reported again while its ${name} is handled stays queued`, async () => {
		const repository = npmRelease('widget', '1.2.0', "{ push: { tags: ['widget-v*'] } }");
		await adopt(repository, true);
		world.npm.publish('widget', '1.2.0');
		repository.refs.set('tags/widget-v1.2.0', world.github.head(repository));
		const run = {
			id: 9100,
			path: '.github/workflows/release.yml',
			event: 'push',
			headSha: world.github.head(repository),
			headBranch: 'widget-v1.2.0',
			status: 'completed' as const,
			conclusion: 'success',
			attempt: 1,
			title: 'Release',
			inputs: {},
		};
		repository.runs.push(run);
		const coordinator = world.coordinator(repository);
		const storage = world.coordinators.instance(String(repository.id)).storage;
		const queued = `${queue}:${run.id}`;
		let suspended!: () => void;
		const reached = new Promise<void>(resolve => {
			suspended = resolve;
		});
		let resume!: () => void;
		const gate = new Promise<void>(resolve => {
			resume = resolve;
		});
		let held = false;
		world.network.serve('api.github.com', async request => {
			if (!held && storage.snapshot().has(queued) && new URL(request.url).pathname.includes('/actions/runs')) {
				held = true;
				suspended();
				await gate;
			}
			return world.github.handle(request);
		});

		await (queue === 'observe' ? coordinator.observeRun : coordinator.trackRun).call(
			coordinator,
			repository.id,
			run.id,
		);
		const alarm = coordinator.alarm();
		await reached;
		const reported = (queue === 'observe' ? coordinator.observeRun : coordinator.trackRun).call(
			coordinator,
			repository.id,
			run.id,
		);
		resume();
		await alarm;
		await reported;

		expect(storage.snapshot().has(queued)).toBe(true);
	});
}

const taggedPublisher = `\
name: Release
on:
  push:
    tags: ['widget-v*']
jobs:
  publish:
    runs-on: ubuntu-latest
    permissions: { contents: read, id-token: write }
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        id: release
        with:
          stream: main
          operation: observe-release
          version: \${{ github.ref_name }}
      - uses: actions/checkout@v7
        with:
          ref: \${{ fromJSON(steps.release.outputs.context).sourceSha }}
      - run: npm publish
`;

test('a failed observed release can install dispatch and retry the same tag from the default branch', async () => {
	const { repository, failed } = await failedTagRelease('failure', 'widget-v1.2.0');
	const api = bearer(world, await world.cliSession());
	const file = '.github/workflows/release.yml';
	const pushed = world.github.push(repository, { [file]: taggedPublisher }, 'Record publication context');
	const preview = await api('/api/executions/recovery-setup/preview', { id: failed.id });
	expect([preview.status, field(preview.body, 'head'), field(preview.body, 'ready')]).toEqual([200, pushed.sha, false]);
	const stale = await api('/api/executions/recovery-setup/apply', {
		id: failed.id,
		head: failed.sourceSha,
		delivery: 'direct',
	});
	expect(stale.status).toBe(422);
	const applied = await api('/api/executions/recovery-setup/apply', {
		id: failed.id,
		head: pushed.sha,
		delivery: 'direct',
	});
	expect([applied.status, field(applied.body, 'delivery')]).toEqual([200, 'direct']);
	expect(repository.runs).toHaveLength(1);
	expect(repository.refs.get('tags/widget-v1.2.0')).toBe(failed.sourceSha);
	expect(world.github.file(repository, file, world.github.head(repository))).toContain('workflow_dispatch:');
	const recovered = await api('/api/executions/recover', { id: failed.id, recovery: 'redispatch' });
	expect([recovered.status, field(recovered.body, 'state')]).toEqual([200, 'ready']);
	await world.wait(16_000);
	const run = defined(repository.runs.at(-1));
	expect([run.event, run.headBranch, run.inputs.beepboop_release_tag]).toEqual([
		'workflow_dispatch',
		repository.defaultBranch,
		'widget-v1.2.0',
	]);
	run.status = 'in_progress';
	const registered = await begin(
		world,
		runIdentity(repository, run, 'release.yml'),
		failed.id,
		'main',
		configuredOperationNamed('observe-release'),
	);
	expect(JSON.parse(registered.outputs.context ?? '').sourceSha).toBe(failed.sourceSha);
	world.npm.publish('widget', '1.2.0');
	run.status = 'completed';
	run.conclusion = 'success';
	await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
	await world.wait(16_000);
	const done = await api('/api/executions/get', { id: failed.id });
	expect([done.status, field(done.body, 'state'), field(done.body, 'sourceSha')]).toEqual([
		200,
		'succeeded',
		failed.sourceSha,
	]);
}, 60_000);

test('a missing or moved tag cannot offer to edit the workflow', async () => {
	const { repository, failed } = await failedTagRelease('failure', 'widget-v1.2.0');
	repository.refs.delete('tags/widget-v1.2.0');
	const api = bearer(world, await world.cliSession());
	const preview = await api('/api/executions/recovery-setup/preview', { id: failed.id });
	expect([preview.status, field(preview.body, 'error')]).toEqual([
		422,
		'Tag widget-v1.2.0 no longer points at the original commit',
	]);
});

test('a protected default branch routes recovery setup to a PR with auto-merge', async () => {
	const { repository, failed } = await failedTagRelease('failure', 'widget-v1.2.0');
	const api = bearer(world, await world.cliSession());
	const file = '.github/workflows/release.yml';
	const pushed = world.github.push(repository, { [file]: taggedPublisher }, 'Record publication context');
	repository.protectedBranches.add(repository.defaultBranch);
	repository.allowAutoMerge = true;
	const applied = await api('/api/executions/recovery-setup/apply', {
		id: failed.id,
		head: pushed.sha,
		delivery: 'direct',
	});
	expect([applied.status, field(applied.body, 'delivery'), field(applied.body, 'autoMerge')]).toEqual([
		200,
		'pull-request',
		true,
	]);
	expect(world.github.head(repository)).toBe(pushed.sha);
	expect(repository.refs.get('tags/widget-v1.2.0')).toBe(failed.sourceSha);
	expect(repository.runs).toHaveLength(1);
	expect(repository.pulls).toHaveLength(2);
	const retried = await api('/api/executions/recovery-setup/apply', {
		id: failed.id,
		head: pushed.sha,
		delivery: 'pull-request',
	});
	expect([retried.status, field(retried.body, 'url')]).toEqual([200, field(applied.body, 'url')]);
	expect(repository.pulls).toHaveLength(2);
	const branch = defined(repository.pulls.at(-1)).head.ref;
	world.github.push(repository, { 'README.md': 'User edit' }, 'Preserve user changes', branch);
	const changed = await api('/api/executions/recovery-setup/apply', {
		id: failed.id,
		head: pushed.sha,
		delivery: 'pull-request',
	});
	expect([changed.status, field(changed.body, 'error')]).toEqual([
		422,
		'Recovery branch changed; no pull request was created or updated.',
	]);
	expect(repository.pulls).toHaveLength(2);
});

test('tag recovery updates expressions in workflow values and preserves YAML comments', () => {
	const comment = '# ${{ github.ref_name }} ${GITHUB_REF_NAME} github.sha';
	const source = taggedPublisher.replace('fromJSON', 'fromJson').replace('npm publish', 'echo "${GITHUB_REF_NAME}"');
	const recovered = addTaggedDispatch(comment + '\n' + source);
	expect(recovered).toContain(comment);
	expect(recovered).toContain('version: ${{ inputs.beepboop_release_tag || github.ref_name }}');
	expect(recovered).toContain('echo "${BEEPBOOP_RELEASE_TAG}"');
	expect(addTaggedDispatch(source.replace('github.ref_name', 'github.sha'))).toBeUndefined();
});

test('automatic recovery refuses a second unpinned checkout and tag-only actions', () => {
	expect(addTaggedDispatch(taggedPublisher)).toBeDefined();
	expect(addTaggedDispatch(taggedPublisher.replace('steps.release', "steps['release']"))).toBeDefined();
	expect(addTaggedDispatch(taggedPublisher.replace('steps.release', "steps['re lease']"))).toBeUndefined();
	expect(addTaggedDispatch(taggedPublisher.replace('fromJSON', 'from JSON'))).toBeUndefined();
	expect(addTaggedDispatch(taggedPublisher.replace('      - run: npm publish', '      - uses: actions/checkout@v7')))
		.toBeUndefined();
	for (const uses of [
		'kjanat/beepboop/actions/publish-tagged-release@v1',
		`\
kjanat/beepboop/actions/token@v1
        with: { purpose: publish-tagged-release }`,
	]) {
		expect(addTaggedDispatch(taggedPublisher.replace('      - run: npm publish', `      - uses: ${uses}`)))
			.toBeUndefined();
	}
});
