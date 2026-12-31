import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { PromptEngine } from '@kjanat/dreamcli';
import { begin, configuredOperationNamed, gitOutput, runAction, runIdentity } from '@root/test/support/actions.ts';
import { runCli, savedClient } from '@root/test/support/cli.ts';
import { discoveredWidget } from '@root/test/support/client.ts';
import { defined } from '@root/test/support/defined.ts';
import { eachDirectory } from '@root/test/support/directories.ts';
import type { Repository } from '@root/test/support/github.ts';
import { ownerId, ownerLogin } from '@root/test/support/github.ts';
import { bearer, reply } from '@root/test/support/http.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { releasesOf } from '@root/test/support/releases.ts';
import {
	dispatchedPublishWorkflow,
	editableConfiguration,
	npmManifest,
	passChecks,
	publishWorkflow,
	widget,
	widgetConfiguration,
} from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { strip } from 'ansispeck';
import { Effect, Schema, Struct } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import { saveSession } from '@/cli/client/session-store.ts';
import { checkoutRepository } from '@/cli/git-checkout.ts';
import { app } from '@/cli/main.ts';
import { routes } from '@/contract/routes.ts';
import { binaryProgress, planReview } from '@/contract/views.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { refPlanSchema, tagObjectId } from '@/domain/refs.ts';
import type { PublishWhen } from '@/domain/setup-terms.ts';
import type { Contract, Decoded, Encoded, ValidationContext } from '@/kernel/schema/structs.ts';
import {
	decodeSync,
	looseStruct,
	mapped,
	mutableArray,
	mutableRecord,
	mutableStruct,
	refined,
	safeDecode,
	schemaIssues,
	strictStruct,
	withValidation,
} from '@/kernel/schema/structs.ts';
import { runFailedNote } from '@/release/domain/execution/execution.ts';

let world: World, directory: string, client: Client, token: string;
const requests: { path: string; body: unknown }[] = [];
const plans: Decoded<typeof planReview>[] = [];
eachWorld(created => {
	world = created;
});
eachDirectory('beepboop-release-', created => {
	directory = created;
});
beforeEach(async () => {
	({ client, token } = await savedClient(world, directory));
	requests.length = 0;
	plans.length = 0;
	world.network.serve(new URL(origin).host, async request => {
		const path = new URL(request.url).pathname;
		if (path.startsWith('/api/releases/')) requests.push({ path, body: await request.clone().json() });
		const response = await world.handle(request);
		if (path === '/api/releases/plan' && response.ok) plans.push(decodeSync(planReview, await response.clone().json()));
		return response;
	});
});
const run = runCli;
async function checkout(remotes: Record<string, string>) {
	const dir = join(directory, crypto.randomUUID());
	await mkdir(dir);
	gitOutput(dir, ['init']);
	for (const [name, url] of Object.entries(remotes)) gitOutput(dir, ['remote', 'add', name, url]);
	return dir;
}
function seed() {
	return discoveredWidget(world, token);
}
const prepareCalls = () => requests.filter(request => request.path === '/api/releases/prepare');
const streamRecord = mutableRecord(Schema.String, Schema.Unknown);
function widgetStreams() {
	return decodeSync(looseStruct({ streams: streamRecord }), JSON.parse(widgetConfiguration()));
}
function withMain(configuration: ReturnType<typeof widgetStreams>, changes: Record<string, unknown>) {
	return { ...decodeSync(streamRecord, configuration.streams.main), ...changes };
}

async function delegated(packages = ['widget'], published: Record<string, string> = { widget: '1.2.3' }) {
	const repository = widget(world.github);
	const configuration = editableConfiguration();
	configuration.streams.main.prepare = { strategy: 'workflow', workflow: { file: 'prepare.yml' } };
	configuration.streams.main.packages = packages.map(name => `pkg:npm/${name}`);
	configuration.streams.main.mustPublish = configuration.streams.main.packages;
	configuration.streams.main.release.workflow.publications = configuration.streams.main.packages;
	const files: Record<string, string> = {
		'.github/beepboop.json': JSON.stringify(configuration),
		'.github/workflows/prepare.yml': `\
name: Prepare
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id:
        required: true
        type: string
jobs:
  prepare:
    runs-on: ubuntu-latest
    steps:
      - run: ./scripts/prepare-release.sh
`,
	};
	for (const name of packages.filter(name => name !== 'widget')) {
		files[`packages/${name}/package.json`] = JSON.stringify({ name, version: '1.0.0' });
	}
	for (const [name, version] of Object.entries(published)) world.npm.publish(name, version);
	world.github.push(repository, files, 'Delegate version preparation to a workflow');
	const discovered = await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect(discovered.diagnostics).toEqual([]);
	return { repository, configuration };
}

for (
	const remote of [
		'https://github.com/octo/widget.git',
		'git@github.com:octo/widget.git',
		'ssh://git@github.com/octo/widget.git',
	]
) {
	test(`Git checkout resolution supports ${remote}`, async () => {
		const dir = await checkout({ origin: remote, upstream: 'https://github.com/other/widget.git' });
		expect(await Effect.runPromise(checkoutRepository(dir))).toBe('octo/widget');
	});
}

test('Git remote fallback is unambiguous and failures require an explicit repository', async () => {
	expect(
		await Effect.runPromise(
			checkoutRepository(
				await checkout({ upstream: 'git@github.com:octo/widget.git', backup: 'https://github.com/OCTO/widget.git' }),
			),
		),
	).toBe('octo/widget');
	await expect(
		Effect.runPromise(
			checkoutRepository(
				await checkout({ upstream: 'git@github.com:octo/widget.git', other: 'https://github.com/other/widget.git' }),
			),
		),
	).rejects.toThrow('multiple GitHub repositories');
	await expect(Effect.runPromise(checkoutRepository(await checkout({})))).rejects.toThrow('no Git remotes');
	await expect(Effect.runPromise(checkoutRepository(directory))).rejects.toThrow('current Git checkout');
	await expect(
		Effect.runPromise(
			checkoutRepository(
				await checkout({
					origin: 'https://gitlab.com/octo/widget.git',
					upstream: 'https://github.com/octo/widget.git',
				}),
			),
		),
	).rejects.toThrow('origin remote');
});

test('release resolves this checkout, previews server changes and hands the exact reviewed plan to preparation', async () => {
	const repository = await seed();
	const dir = await checkout({ origin: `git@github.com:${repository.name}.git` });
	await writeFile(join(dir, 'package.json'), '{"name":"local-only","version":"9.9.9"}');
	const before = process.cwd();
	try {
		process.chdir(dir);
		const declined = await run(['release', 'patch'], [false]);
		expect(declined.exitCode).toBe(0);
		expect(declined.stdout.join('')).toContain('widget');
		expect(declined.stdout.join('')).toContain('1.0.1');
		expect(declined.stdout.join('')).toContain(world.github.head(repository).slice(0, 12));
		expect(declined.stdout.join('')).toContain('Local branch commits and uncommitted files are not included');
		expect(prepareCalls()).toHaveLength(0);
		spyOn(client, 'pause').mockImplementation(() => Effect.promise(() => world.wait(16_000)));
		const accepted = await run(['release', 'patch'], [true]);
		expect(accepted.exitCode).toBe(0);
		expect(accepted.stdout.join('')).toContain('Merging the version PR publishes the release, and nothing asks again.');
		expect(accepted.stdout.join('')).not.toContain('runs publish');
		expect(prepareCalls()).toHaveLength(1);
		expect(prepareCalls()[0]?.body).toEqual({
			repositoryId: repository.id,
			stream: 'main',
			version: { bump: 'patch' },
			sourceSha: plans.at(-1)?.sourceSha,
			planId: plans.at(-1)?.planId,
			start: true,
		});
		expect(repository.pulls).toHaveLength(1);
		expect(world.github.dispatches).toHaveLength(0);
	} finally {
		process.chdir(before);
	}
});

test('command output stays in the command channel when the process runs in a terminal', async () => {
	const repository = await seed();
	const terminal = Object.getOwnPropertyDescriptor(process.stdout, 'isTTY');
	Object.defineProperty(process.stdout, 'isTTY', { value: true, configurable: true });
	try {
		const preview = await run(['release', 'patch', '--repository', repository.name, '--json']);
		expect(JSON.parse(preview.stdout.join(''))).toHaveProperty('plan.version', '1.0.1');
		const shown = await run(['repositories', 'show', repository.name, '--json']);
		expect(JSON.parse(Bun.stripANSI(shown.stdout.join('')))).toHaveProperty('name', repository.name);
	} finally {
		if (terminal) Object.defineProperty(process.stdout, 'isTTY', terminal);
		else Reflect.deleteProperty(process.stdout, 'isTTY');
	}
});

test('JSON previews are read-only and explicit --yes supports unattended preparation outside a checkout', async () => {
	const repository = await seed();
	const preview = await run(['release', 'patch', '--repository', repository.name, '--json']);
	expect(preview.exitCode).toBe(0);
	expect(JSON.parse(preview.stdout.join(''))).toHaveProperty('plan.version', '1.0.1');
	expect(prepareCalls()).toHaveLength(0);
	const prepared = await run(['release', 'patch', '--repository', repository.name, '--json', '--yes']);
	expect(prepared.exitCode).toBe(0);
	expect(JSON.parse(prepared.stdout.join(''))).toHaveProperty('preparation.operation', 'prepare');
	expect(prepareCalls()).toHaveLength(1);
	const missing = await run(['release', '--repository', repository.name, '--json']);
	expect(missing.exitCode).not.toBe(0);
	expect(missing.stdout.join('')).toContain('VERSION_REQUIRED');
	expect(prepareCalls()).toHaveLength(1);
});

test('eligible streams are inferred and ambiguous stream choices describe their packages', async () => {
	const repository = widget(world.github);
	world.npm.publish('widget', '1.0.0');
	const configuration = widgetStreams();
	configuration.streams.helper = { packages: ['pkg:npm/widget'], prepare: { strategy: 'managed' } };
	world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Add a helper stream');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect((await run(['release', 'patch', '--repository', repository.name, '--json'])).exitCode).toBe(0);
	configuration.streams.second = withMain(configuration, {
		release: {
			publishWhen: 'approved-in-beepboop',
			workflow: { file: 'second.yml', publications: ['pkg:npm/widget'] },
		},
	});
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(configuration),
		'.github/workflows/second.yml': publishWorkflow.replace('stream: main', 'stream: second'),
	}, 'Add another release stream');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const ambiguous = await run(['release', 'patch', '--repository', repository.name, '--json']);
	expect(ambiguous.exitCode).not.toBe(0);
	expect(ambiguous.stdout.join('')).toContain('STREAM_REQUIRED');
	const headless = await app.execute(['release', 'patch', '--repository', repository.name], { isTTY: false, env: {} });
	expect(headless.exitCode).not.toBe(0);
	expect(headless.stderr.join('')).toContain('Choose a release stream: main, second');
	expect(headless.stderr.join('')).toContain('Pass --stream NAME');
	const invalid = await app.execute(
		['release', 'patch', '--repository', repository.name, '--stream', 'Second Stream'],
		{
			isTTY: false,
			env: {},
		},
	);
	expect([invalid.exitCode === 0, invalid.stderr.join('')]).toEqual([false, expect.stringContaining('--stream')]);
	const prompts: string[] = [];
	const prompter: PromptEngine = {
		async promptOne(config) {
			if (config.kind === 'select') {
				prompts.push(...config.choices.map(choice => choice.label ?? choice.value));
				return { answered: true, value: 'second' };
			}
			return { answered: true, value: false };
		},
	};
	const selected = await app.execute(['release', 'patch', '--repository', repository.name], {
		prompter,
		isTTY: true,
		color: false,
		env: {},
	});
	expect(selected.exitCode).toBe(0);
	expect(prompts).toContain('second: widget on npm');
	expect(prompts.some(label => label.startsWith('helper'))).toBe(false);
	expect(selected.stdout.join('')).toContain('octo/widget / second');
	expect(prepareCalls()).toHaveLength(0);
});

test('omitted bumps prompt for a meaningful choice and semantic versions remain unchanged', async () => {
	const repository = await seed();
	const result = await run(['release', '--repository', repository.name], ['explicit', 'v1.2.3', false]);
	expect(result.exitCode).toBe(0);
	expect(requests.find(request => request.path === '/api/releases/plan')?.body).toHaveProperty('version', 'v1.2.3');
	const lower = await run([
		'releases',
		'plan',
		repository.name,
		'--stream',
		'main',
		'--release-version',
		'patch',
		'--json',
	]);
	expect(lower.exitCode).toBe(0);
	expect(JSON.parse(lower.stdout.join(''))).toHaveProperty('version', '1.0.1');
});

test('a stale source is refused after confirmation without silently replanning or starting a release', async () => {
	const repository = await seed();
	const prompter: PromptEngine = {
		async promptOne(config) {
			if (config.kind !== 'confirm') throw new Error('Unexpected prompt');
			world.github.push(repository, { 'README.md': '# A different source\n' }, 'Move source after preview');
			return { answered: true, value: true };
		},
	};
	const result = await app.execute(['release', 'patch', '--repository', repository.name], {
		prompter,
		isTTY: true,
		color: false,
		env: {},
	});
	expect(result.exitCode).not.toBe(0);
	expect(result.stderr.join('')).toContain('Refresh discovery');
	expect(requests.filter(request => request.path === '/api/releases/plan')).toHaveLength(1);
	expect(prepareCalls()).toHaveLength(1);
	expect(await Effect.runPromise(client.call(routes.executionsList, {}))).toEqual([]);
	expect(repository.pulls).toHaveLength(0);
});

test('a version the manifests already carry gets its release, and independent streams refuse a release', async () => {
	const repository = await seed();
	const carried = world.github.push(repository, {
		'package.json': npmManifest('widget', '1.1.0'),
	}, 'Versions already prepared');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const prepared = await run(['release', '1.1.0', '--repository', repository.name, '--yes', '--json']);
	expect(prepared.exitCode).toBe(0);
	expect(prepareCalls()).toHaveLength(1);
	expect(releasesOf(await Effect.runPromise(client.call(routes.executionsList, {})))).toEqual([
		expect.objectContaining({ version: '1.1.0', sourceSha: carried.sha, approvedBy: 'start' }),
	]);
	const configuration = widgetStreams();
	configuration.streams.main = withMain(configuration, { versionScope: 'per-package' });
	world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Use independent releases');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const independent = await run([
		'release',
		'patch',
		'--repository',
		repository.name,
		'--stream',
		'main',
		'--json',
		'--yes',
	]);
	expect(independent.exitCode).not.toBe(0);
	expect(independent.stdout.join('')).toContain('INDEPENDENT_STREAM');
	expect(prepareCalls()).toHaveLength(1);
});

for (const [bump, version] of [['patch', '1.2.4'], ['minor', '1.3.0'], ['major', '2.0.0']] as const) {
	test(`workflow-delegated ${bump} resolves on the server and prepares its reviewed target`, async () => {
		const { repository } = await delegated();
		const source = world.github.head(repository);
		const preview = await run(['release', bump, '--repository', repository.name, '--json']);
		expect(preview.exitCode).toBe(0);
		const plan = decodeSync(planReview, JSON.parse(preview.stdout.join('')).plan);
		expect(plan.version).toBe(version);
		expect(plan.edits).toEqual([]);
		expect(plan.requiresPreparation).toBe(true);
		expect(plan.starts).toBe(false);
		expect(prepareCalls()).toHaveLength(0);
		const prepared = await run(['release', bump, '--repository', repository.name, '--json', '--yes']);
		expect(prepared.exitCode).toBe(0);
		const output = JSON.parse(prepared.stdout.join(''));
		expect(output).toMatchObject({ plan: { version }, preparation: { operation: 'prepare', version } });
		expect(output.preparation).not.toHaveProperty('started');
		expect(prepareCalls()[0]?.body).toEqual({
			repositoryId: repository.id,
			stream: 'main',
			version: { bump },
			sourceSha: plan.sourceSha,
			planId: plan.planId,
			start: false,
		});
		const executions = await Effect.runPromise(client.call(routes.executionsList, {}));
		expect(executions.map(execution => ({ operation: execution.operation, version: execution.version }))).toEqual([{
			operation: 'prepare',
			version,
		}]);
		await world.wait(20_000);
		expect(world.github.dispatches.map(dispatch => dispatch.file)).toEqual(['prepare.yml']);
		expect(world.github.head(repository)).toBe(source);
		expect(repository.pulls).toHaveLength(0);
	});
}

test('delegated manifest preparation can release when its prepared versions reach the default branch', async () => {
	const { repository } = await delegated();
	const prepared = await run(['release', 'patch', '--repository', repository.name, '--json', '--yes']);
	expect(prepared.exitCode).toBe(0);
	await world.wait(20_000);
	expect(world.github.dispatches.map(dispatch => dispatch.file)).toEqual(['prepare.yml']);
	// The repository workflow supplies these generated changes; the CLI does not run it locally.
	const merged = world.github.push(repository, {
		'package.json': npmManifest('widget', '1.2.4'),
	}, 'Merge the workflow-prepared package version');
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([
		expect.objectContaining({ version: '1.2.4', sourceSha: merged.sha, state: 'awaiting-approval' }),
	]);
});

async function tagged(publishWhen: PublishWhen = 'approved-in-beepboop') {
	const { repository, configuration } = await delegated();
	configuration.streams.main.release.workflow.refs = { phase: 'version', prefix: 'v' };
	configuration.streams.main.release.publishWhen = publishWhen;
	world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Tag each release');
	const before = world.github.head(repository);
	const merged = world.github.push(repository, {
		'package.json': npmManifest('widget', '1.2.4'),
	}, 'Merge the workflow-prepared package version');
	return { repository, before, merged };
}
const releaseExecutions = async () => releasesOf(await Effect.runPromise(client.call(routes.executionsList, {})));

async function awaitingReleaseExecution() {
	const { repository, merged } = await tagged();
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	const [releaseExecution] = await releaseExecutions();
	if (!releaseExecution || releaseExecution.state !== 'awaiting-approval') {
		throw new Error('No awaiting release');
	}
	return { repository, merged, releaseExecution };
}

test.each([7, 12, 40])('publish accepts a %i-character reviewed commit and audits its full SHA', async length => {
	const { merged, releaseExecution } = await awaitingReleaseExecution();
	const result = await run([
		'executions',
		'publish',
		releaseExecution.id.slice(0, 12),
		'--source-sha',
		merged.sha.slice(0, length),
		'--json',
	]);
	expect([result.exitCode, result.stderr.join('')]).toEqual([0, '']);
	expect(JSON.parse(result.stdout.join(''))).toMatchObject({
		id: releaseExecution.id,
		sourceSha: merged.sha,
		state: 'ready',
	});
	const audit = await world.db.prepare("SELECT target FROM audit WHERE action='execution.publish'").first();
	expect(audit).toMatchObject({ target: `${releaseExecution.id}:${merged.sha}` });
});

test('approval API rejects malformed commit references and audits a valid short reference as its full SHA', async () => {
	const { merged, releaseExecution } = await awaitingReleaseExecution();
	const api = bearer(world, token);
	const before = await releaseExecutions();
	for (const sourceSha of [merged.sha.slice(0, 6), merged.sha + 'a', 'ABCDEF0', 'ggggggg']) {
		const response = await api('/api/executions/publish', { id: releaseExecution.id, sourceSha, force: true });
		expect(response.status).toBe(400);
		expect(await releaseExecutions()).toEqual(before);
		expect(await world.db.prepare("SELECT target FROM audit WHERE action='execution.publish'").first()).toBeNull();
	}
	const response = await api('/api/executions/publish', { id: releaseExecution.id, sourceSha: merged.sha.slice(0, 7) });
	expect(response.status).toBe(200);
	expect(response.body).toMatchObject({ id: releaseExecution.id, sourceSha: merged.sha, state: 'ready' });
	expect(await world.db.prepare("SELECT target FROM audit WHERE action='execution.publish'").first()).toEqual({
		target: `${releaseExecution.id}:${merged.sha}`,
	});
});

test.each([7, 12])('approve accepts table values with a %i-character prompted commit', async length => {
	const { repository, merged, releaseExecution } = await awaitingReleaseExecution();
	const listed = await run(['executions', 'list', '--repository', repository.name, '--operation', 'release']);
	const row = listed.stdout.join('').split('\n').find(line =>
		line.includes(repository.name) && line.includes('release')
	);
	const [id, , , , , commit] = row?.trim().split(/\s+/) ?? [];
	if (!id || !commit) throw new Error('Missing run table row');
	expect([id, commit]).toEqual([releaseExecution.id.slice(0, 12), merged.sha.slice(0, 12)]);
	const approved = await run(['executions', 'publish', id], [commit.slice(0, length)]);
	expect([approved.exitCode, approved.stderr.join('')]).toEqual([0, '']);
	expect(await releaseExecutions()).toEqual([
		expect.objectContaining({ id: releaseExecution.id, state: 'ready', sourceSha: merged.sha }),
	]);
});

test.each([
	{ key: 'q', action: 'detach', status: 0, state: 'awaiting-approval' },
	{ key: '\x03', action: 'cancel', status: 130, state: 'cancelled' },
	{ key: 'f', action: 'force', status: 0, state: 'ready' },
])('approval can $action from its terminal', async ({ key, action, status, state }) => {
	const { repository, merged, releaseExecution } = await awaitingReleaseExecution();
	repository.checks.set(merged.sha, [{ name: 'test', status: 'in_progress', conclusion: null, runId: 1 }]);
	using server = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: request => world.handle(request) });
	await Effect.runPromise(
		saveSession({ directory: join(directory, 'beepboop'), origin: server.url.origin }, { token }),
	);

	let output = '';
	let inputSent = false;
	const decoder = new TextDecoder();
	await using terminal = new Bun.Terminal({
		data(tty, bytes) {
			output += decoder.decode(bytes, { stream: true });
			if (!inputSent && output.includes('q detach    Ctrl+C cancel release    f force publish')) {
				inputSent = true;
				tty.write(key);
			}
		},
	});
	const cli = Bun.spawn([
		process.execPath,
		'packages/cli/src/main.ts',
		'executions',
		'publish',
		releaseExecution.id.slice(0, 12),
		'--source-sha',
		merged.sha.slice(0, 12),
		'--server',
		server.url.origin,
	], { terminal, env: { XDG_STATE_HOME: directory }, timeout: 30_000 });
	expect([await cli.exited, inputSent, strip(output)]).toEqual([
		status,
		true,
		expect.stringContaining('Publication queued'),
	]);
	const ref = { id: releaseExecution.id };
	const saved = await Effect.runPromise(client.call(routes.executionsGet, ref));
	expect(saved.state).toBe(state);
	if (action === 'detach') expect(saved.approvalRequest?.sourceSha).toBe(merged.sha);
	else expect(saved.approvalRequest).toBeUndefined();
	expect(world.github.dispatches).toHaveLength(0);

	if (action !== 'force') passChecks(repository, merged.sha);
	await world.wait(65_000);
	expect(world.github.dispatches).toHaveLength(action === 'cancel' ? 0 : 1);
	const audit = await world.db.prepare("SELECT target FROM audit WHERE action = 'execution.publish'").all();
	expect(audit.results).toEqual(
		action === 'cancel'
			? []
			: [
				{
					target: action === 'force'
						? `${releaseExecution.id}:${merged.sha} overriding: test running`
						: `${releaseExecution.id}:${merged.sha}`,
				},
			],
	);
});

test('force acknowledges publication that started while the CLI waited', async () => {
	const { repository, merged, releaseExecution } = await awaitingReleaseExecution();
	const ref = { id: releaseExecution.id, sourceSha: merged.sha };
	repository.checks.set(merged.sha, [{ name: 'test', status: 'in_progress', conclusion: null, runId: 1 }]);
	const queued = await Effect.runPromise(client.call(routes.executionsPublish, { ...ref, queue: true }));
	expect(queued.approvalRequest?.sourceSha).toBe(merged.sha);
	passChecks(repository, merged.sha);
	await world.wait(65_000);
	const started = await Effect.runPromise(client.call(routes.executionsGet, { id: releaseExecution.id }));
	expect(started.state).toBe('running');
	expect(await Effect.runPromise(client.call(routes.executionsPublish, { ...ref, force: true }))).toEqual(started);
	expect(world.github.dispatches).toHaveLength(1);
});

test.each(['failed check', 'new version'] as const)('queued approval stops on %s', async blocker => {
	const { repository, merged, releaseExecution } = await awaitingReleaseExecution();
	repository.checks.set(merged.sha, [{ name: 'test', status: 'in_progress', conclusion: null, runId: 1 }]);
	const cli = await run([
		'executions',
		'publish',
		releaseExecution.id,
		'--source-sha',
		merged.sha,
		'--detach',
		'--json',
	]);
	expect([cli.exitCode, cli.stderr.join('')]).toEqual([0, '']);
	expect(JSON.parse(cli.stdout.join(''))).toMatchObject({
		state: 'awaiting-approval',
		approvalRequest: { sourceSha: merged.sha },
	});
	if (blocker === 'failed check') {
		repository.checks.set(merged.sha, [{ name: 'test', status: 'completed', conclusion: 'failure', runId: 1 }]);
	} else {
		world.github.push(repository, { 'package.json': npmManifest('widget', '1.2.5') }, 'Raise the version again');
		passChecks(repository, merged.sha);
	}
	await world.wait(65_000);
	const saved = await Effect.runPromise(client.call(routes.executionsGet, { id: releaseExecution.id }));
	expect(saved.approvalRequest).toBeUndefined();
	expect(saved.reason).toContain(blocker === 'failed check' ? 'test' : 'Publish the release for that commit');
	passChecks(repository, merged.sha);
	await world.wait(65_000);
	expect(world.github.dispatches).toHaveLength(0);
});

test('approval refuses wrong or malformed commit references without changing the operation', async () => {
	const { merged, releaseExecution } = await awaitingReleaseExecution();
	const other = merged.sha[0] === 'a' ? 'b' : 'a';
	const suffix = merged.sha.endsWith('a') ? 'b' : 'a';
	for (const reference of [
		other + merged.sha.slice(1, 12),
		merged.sha.slice(0, 39) + suffix,
		merged.sha.slice(0, 6),
		merged.sha + 'a',
		'g'.repeat(7),
	]) {
		const refused = await run([
			'executions',
			'publish',
			releaseExecution.id.slice(0, 12),
			'--source-sha',
			reference,
			'--force',
		]);
		expect(refused.exitCode).not.toBe(0);
	}
	expect((await releaseExecutions())[0]?.state).toBe('awaiting-approval');
	expect(world.github.dispatches).toHaveLength(0);
	expect(await world.db.prepare("SELECT target FROM audit WHERE action='execution.publish'").first()).toBeNull();
});

test('approval with a short commit still rejects a branch whose version changed since', async () => {
	const { repository, merged, releaseExecution } = await awaitingReleaseExecution();
	world.github.push(repository, { 'package.json': npmManifest('widget', '1.2.5') }, 'Raise the version again');
	const refused = await run([
		'executions',
		'publish',
		releaseExecution.id.slice(0, 12),
		'--source-sha',
		merged.sha.slice(0, 7),
	]);
	expect(refused.exitCode).not.toBe(0);
	expect(refused.stderr.join('')).toContain('Publish the release for that commit');
	expect((await releaseExecutions())[0]?.state).toBe('awaiting-approval');
	expect(world.github.dispatches).toHaveLength(0);
});

test('a matching commit cannot disambiguate a shared run ID prefix', async () => {
	const { merged, releaseExecution } = await awaitingReleaseExecution();
	const prefix = releaseExecution.id.slice(0, 12);
	const next = releaseExecution.id[12] === 'a' ? 'b' : 'a';
	const twin = prefix + next + releaseExecution.id.slice(13);
	await world.db.prepare(
		'INSERT INTO executions(id,repository_id,state,document,updated_at) SELECT ?,repository_id,state,document,updated_at FROM executions WHERE id=?',
	)
		.bind(twin, releaseExecution.id).run();
	const refused = await run(['executions', 'publish', prefix, '--source-sha', merged.sha.slice(0, 7)]);
	expect(refused.exitCode).not.toBe(0);
	expect(refused.stderr.join('')).toContain(`Several executions start with ${prefix}`);
	expect(world.github.dispatches).toHaveLength(0);
});

test('a version whose tag targets another commit gets no release and a repository warning', async () => {
	const { repository, before, merged } = await tagged();
	repository.refs.set('tags/v1.2.4', before);
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([]);
	const discovered = await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect(discovered.diagnostics).toEqual([]);
	expect(discovered.findings).toEqual([{
		code: 'version-tagged',
		severity: 'warning',
		subject: { kind: 'stream', name: 'main' },
		message: `Version tag v1.2.4 already targets ${
			before.slice(0, 12)
		}, so pkg:npm/widget cannot publish 1.2.4. Release a new version.`,
	}]);
	expect(await releaseExecutions()).toEqual([]);
});

test('a package the registry cannot answer for gets no release and a repository warning', async () => {
	const { repository, merged } = await tagged();
	passChecks(repository, merged.sha);
	world.network.serve('registry.npmjs.org', () => new Response(null, { status: 503 }));
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([]);
	const discovered = await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect(discovered.findings).toContainEqual({
		code: 'release-unchecked',
		severity: 'warning',
		subject: { kind: 'stream', name: 'main' },
		message:
			'Beepboop starts no release of stream main until its registries answer for pkg:npm/widget. The next push or discovery asks again.',
	});
	world.network.serve('registry.npmjs.org', request => world.npm.handle(request));
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	await world.wait(1_000);
	expect((await releaseExecutions()).map(releaseExecution => [releaseExecution.version, releaseExecution.sourceSha]))
		.toEqual([[
			'1.2.4',
			merged.sha,
		]]);
});

async function besideGadget(
	module: { packages: string[]; files: Record<string, string> } = { packages: [], files: {} },
) {
	const { repository, configuration } = await delegated(['widget', 'gadget'], { widget: '1.2.3', gadget: '1.0.0' });
	const file = decodeSync(looseStruct({ streams: streamRecord }), JSON.parse(JSON.stringify(configuration)));
	const widgetId = 'pkg:npm/widget';
	const gadgetId = 'pkg:npm/gadget';
	file.streams.main = withMain(file, {
		packages: [widgetId, ...module.packages],
		mustPublish: [widgetId],
		release: {
			...configuration.streams.main.release,
			workflow: { ...configuration.streams.main.release.workflow, publications: [widgetId] },
		},
	});
	file.streams.gadget = withMain(file, {
		packages: [gadgetId],
		mustPublish: [gadgetId],
		release: {
			publishWhen: 'approved-in-beepboop',
			workflow: { file: 'gadget.yml', publications: [gadgetId], refs: { phase: 'version', prefix: 'gadget-v' } },
		},
	});
	const head = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({
			...file,
			...(module.packages.length ? { managers: ['npm', 'go', 'workflow'] } : {}),
		}),
		'.github/workflows/gadget.yml': publishWorkflow.replace('stream: main', 'stream: gadget'),
		'packages/gadget/package.json': JSON.stringify({ name: 'gadget', version: '1.1.0' }),
		...module.files,
	}, 'Split gadget into its own stream');
	passChecks(repository, head.sha);
	if (module.packages.length) {
		world.network.serve('proxy.golang.org', () => new Response(null, { status: 404 }));
	}
	return repository;
}
async function uncheckedBesideGadget() {
	const repository = await besideGadget();
	world.network.serve('registry.npmjs.org', request =>
		new URL(request.url).pathname === '/widget'
			? new Response(null, { status: 503 })
			: world.npm.handle(request));
	return repository;
}
const tagLookup = async (request: Request) =>
	new URL(request.url).pathname === '/graphql' && (await request.clone().text()).includes('refs/tags/');

test('a registry warning survives a later stream that fails', async () => {
	const repository = await uncheckedBesideGadget();
	let tagLookups = 0;
	world.network.serve('api.github.com', async request => {
		if (await tagLookup(request)) {
			tagLookups++;
			return Response.json({ message: 'Unicorn' }, { status: 502 });
		}
		return world.github.handle(request);
	});
	const discovered = await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect(tagLookups).toBeGreaterThan(0);
	expect(discovered.findings).toContainEqual({
		code: 'release-unchecked',
		severity: 'warning',
		subject: { kind: 'stream', name: 'main' },
		message:
			'Beepboop starts no release of stream main until its registries answer for pkg:npm/widget. The next push or discovery asks again.',
	});
});

const moduleOnItsNextPath = (version: string) => ({
	packages: ['pkg:golang/github.com/octo/widget/go/v3'],
	files: {
		'go/go.mod': 'module github.com/octo/widget/go/v3\n',
		'package.json': npmManifest('widget', version),
	},
});

test('a version that no longer fits a module path stops the release of its own stream only', async () => {
	const repository = await besideGadget(moduleOnItsNextPath('1.2.4'));
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect((await releaseExecutions()).map(({ stream, version }) => [stream, version])).toEqual([['gadget', '1.1.0']]);
	const discovered = await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect(discovered.findings).toContainEqual({
		code: 'module-path-mismatch',
		severity: 'warning',
		subject: { kind: 'stream', name: 'main' },
		message:
			'Beepboop starts no release of stream main, because 1.2.4 does not match the major version in the module path of pkg:golang/github.com/octo/widget/go/v3.',
	});
});

test('a module that waits on its next path for a major release gives no warning', async () => {
	const repository = await besideGadget(moduleOnItsNextPath('1.2.3'));
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect((await releaseExecutions()).map(({ stream, version }) => [stream, version])).toEqual([['gadget', '1.1.0']]);
	const discovered = await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect((discovered.findings ?? []).map(finding => finding.code)).not.toContain('module-path-mismatch');
});

test('the warnings of a slow discovery never replace a newer discovery', async () => {
	const repository = await uncheckedBesideGadget();
	let release!: () => void, entered!: () => void;
	const held = new Promise<void>(resolve => {
		release = resolve;
	});
	const reached = new Promise<void>(resolve => {
		entered = resolve;
	});
	let first = true;
	world.network.serve('api.github.com', async request => {
		if (await tagLookup(request)) {
			if (first) {
				first = false;
				entered();
				await held;
			}
			return Response.json({ message: 'Unicorn' }, { status: 502 });
		}
		return world.github.handle(request);
	});
	const slow = Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	await reached;
	const newer = world.github.push(repository, { 'README.md': '# widget, newer\n' }, 'Move the default branch');
	passChecks(repository, newer.sha);
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	release();
	await slow;
	const row = await world.db.prepare('SELECT document FROM repositories WHERE name=?').bind(repository.name).first();
	expect(decodeSync(looseStruct({ document: Schema.String }), row).document).toContain(`"sha":"${newer.sha}"`);
});

test('releasing the version a delegated stream already carries creates its release without preparing it', async () => {
	const { repository, merged } = await tagged();
	passChecks(repository, merged.sha);
	world.network.serve('registry.npmjs.org', () => new Response(null, { status: 503 }));
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([]);
	const preview = await run(['release', '1.2.4', '--repository', repository.name, '--json']);
	expect(preview.exitCode).toBe(0);
	const plan = decodeSync(planReview, JSON.parse(preview.stdout.join('')).plan);
	expect([plan.sourceSha, plan.edits, plan.requiresPreparation]).toEqual([merged.sha, [], false]);
	const previewed = await run(['release', '1.2.4', '--repository', repository.name, '--dry-run']);
	expect([previewed.exitCode, previewed.stderr.join('')]).toEqual([0, '']);
	const output = previewed.stdout.join('');
	expect(output).toContain('master already carries 1.2.4. Starting publishes it.');
	expect(output).not.toContain('determined by preparation workflow');
	const released = await run(['release', '1.2.4', '--repository', repository.name, '--json', '--yes']);
	expect([released.exitCode, released.stderr.join('')]).toEqual([0, '']);
	expect(JSON.parse(released.stdout.join(''))).toHaveProperty('preparation.operation', 'release');
	expect(await releaseExecutions()).toEqual([
		expect.objectContaining({ version: '1.2.4', sourceSha: merged.sha, approvedBy: 'start' }),
	]);
	expect(world.github.dispatches.map(dispatch => dispatch.file)).not.toContain('prepare.yml');
	const [started] = await releaseExecutions();
	expect((await world.db.prepare('SELECT action FROM audit WHERE target=?').bind(started?.id).all()).results)
		.toEqual([{ action: 'execution.start' }]);
});

test('releasing a carried version without a start audits the release execution it creates', async () => {
	const { repository, merged } = await tagged();
	passChecks(repository, merged.sha);
	world.network.serve('registry.npmjs.org', () => new Response(null, { status: 503 }));
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([]);
	const request = { repositoryId: repository.id, stream: 'main', version: '1.2.4' };
	const plan = await Effect.runPromise(client.call(routes.releasesPlan, request));
	const created = await Effect.runPromise(
		client.call(routes.releasesPrepare, { ...request, sourceSha: plan.sourceSha, planId: plan.planId, start: false }),
	);
	expect([created.operation, created.version, created.started]).toEqual(['release', '1.2.4', undefined]);
	expect((await world.db.prepare('SELECT action FROM audit WHERE target=?').bind(created.id).all()).results)
		.toEqual([{ action: 'execution.release' }]);
});

test('releasing a carried version refuses a version tag on another commit', async () => {
	const { repository, before, merged } = await tagged();
	repository.refs.set('tags/v1.2.4', before);
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([]);
	const refused = await run(['release', '1.2.4', '--repository', repository.name, '--yes']);
	expect(refused.exitCode).not.toBe(0);
	expect(refused.stderr.join('')).toContain(
		`Version tag v1.2.4 already targets ${before.slice(0, 12)}. Release a new version.`,
	);
	expect(await releaseExecutions()).toEqual([]);
});

test('a delegated stream refuses a version its registries already publish or have passed', async () => {
	const { repository } = await tagged();
	world.npm.publish('widget', '1.2.4');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const released = await run(['release', '1.2.4', '--repository', repository.name, '--yes']);
	expect(released.exitCode).not.toBe(0);
	expect(released.stderr.join('')).toContain('1.2.4 is already released');
	const older = await run(['release', '1.2.2', '--repository', repository.name, '--yes']);
	expect(older.exitCode).not.toBe(0);
	expect(older.stderr.join('')).toContain('Target version must be newer');
	expect(prepareCalls()).toHaveLength(0);
	expect(world.github.dispatches.map(dispatch => dispatch.file)).not.toContain('prepare.yml');
});

test('no approval overrides a version tag on another commit, and the CLI cancels the release', async () => {
	const { repository, before, merged } = await tagged();
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	const [releaseExecution] = await releaseExecutions();
	if (!releaseExecution) throw new Error('No release');
	expect(releaseExecution).toEqual(expect.objectContaining({ state: 'awaiting-approval', sourceSha: merged.sha }));
	repository.refs.set('tags/v1.2.4', before);
	const conflict = `Version tag v1.2.4 already targets ${before.slice(0, 12)}`;
	expect(await Effect.runPromise(client.call(routes.executionsApprovalReadiness, { id: releaseExecution.id }))).toEqual(
		{
			pending: [],
			failed: [],
			blocked: [`${conflict}. Release a new version.`],
		},
	);
	const forced = await run(['executions', 'publish', releaseExecution.id, '--source-sha', merged.sha, '--force']);
	expect([forced.exitCode === 0, forced.stderr.join('')]).toEqual([false, expect.stringContaining(conflict)]);
	expect((await run(['executions', 'approve', releaseExecution.id, '--source-sha', merged.sha])).exitCode).not.toBe(0);
	expect((await releaseExecutions())[0]?.state).toBe('awaiting-approval');
	const cancelled = await run(['executions', 'cancel', releaseExecution.id, '--json']);
	expect(cancelled.exitCode).toBe(0);
	expect(await releaseExecutions()).toEqual([expect.objectContaining({ id: releaseExecution.id, state: 'cancelled' })]);
	expect((await run(['executions', 'cancel', releaseExecution.id])).exitCode).not.toBe(0);
});

test('push approval cancels a release once its version tag targets another commit', async () => {
	const { repository, before, merged } = await tagged('version-commit-pushed');
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	const [releaseExecution] = await releaseExecutions();
	expect(releaseExecution).toEqual(expect.objectContaining({ state: 'awaiting-approval', sourceSha: merged.sha }));
	repository.refs.set('tags/v1.2.4', before);
	passChecks(repository, merged.sha);
	await world.wait(60_000);
	expect(await releaseExecutions()).toEqual([expect.objectContaining({
		state: 'cancelled',
		reason: `Version tag v1.2.4 already targets ${before.slice(0, 12)}`,
	})]);
	expect(world.github.dispatches.map(dispatch => dispatch.file)).not.toContain('publish.yml');
});

test('secrets list preserves expiry and permissions for each version after rotation', async () => {
	const set = ['credentials', 'set', 'publisher'];
	const saved = await run(
		[
			...set,
			'--registry=npm',
			'--expires-at=2030-07-26T14:00:00+02:00',
			'--description=Publish docs',
			'--allowed-ip-ranges=192.0.2.0/24',
			'--package-access=write',
			'--packages=docs, @octo/site',
			'--scopes=@tools',
			'--organization-access=read',
			'--organizations=octo',
			'--organizations=tools',
		],
		['first-value'],
	);
	expect(saved.stderr).toEqual([]);
	const rotated = await run(
		[...set, '--registry=crates.io', '--package-access=read', '--packages=docs'],
		[true, 'next-value'],
	);
	expect(rotated.stderr).toEqual([]);
	const listed = (await run(['credentials', 'list'])).stdout.join('');
	expect(listed).toContain('2030-07-26T12:00:00.000Z');
	expect(listed).toContain('packages write docs, @octo/site, @tools');
	expect(listed).toContain('organizations read octo, tools');
	const json = (await run(['credentials', 'list', '--json'])).stdout.join('');
	expect(JSON.parse(json)).toMatchObject({
		credentials: [
			{ version: 2, policy: { ecosystem: 'cargo', packageAccess: 'read', packages: ['docs'] } },
			{ version: 1, policy: { ecosystem: 'npm', description: 'Publish docs', allowedIpRanges: ['192.0.2.0/24'] } },
		],
	});
	expect(listed + json).not.toMatch(/first-value|next-value/);
});

test('secrets set refuses invalid expiry and registry scope before saving', async () => {
	const set = ['credentials', 'set', 'publisher'];
	const invalidTime = await run([...set, '--expires-at=2030-02-31T12:00:00Z']);
	expect(invalidTime.stderr.join('')).toContain('--expires-at');
	const invalidScope = await run([...set, '--registry=crates.io', '--scopes=@octo']);
	expect(invalidScope.stderr.join('')).toContain('Package scopes require npm');
	expect((await Effect.runPromise(client.call(routes.credentialsList, {}))).credentials).toEqual([]);
});

test('release and bootstrap grants stop at an unconfigured repository before asking for a security key', async () => {
	const repository = widget(world.github, { configured: false });
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const elevated = spyOn(client, 'elevated');
	for (const flags of [['--stream', 'main'], ['--first-publication', 'npm']]) {
		const refused = await run(['credentials', 'grant', repository.name, 'npm-token', ...flags]);
		expect(refused.stderr.join('')).toContain('Repository has no release configuration');
		expect(refused.stdout.join('')).not.toContain('Granting');
	}
	expect(elevated).not.toHaveBeenCalled();
});

test('a bootstrap grant names its stream and registry without requiring a permanent credential mapping', async () => {
	const repository = await seed();
	await world.sealCredential('first-release');
	const refused = await run(['credentials', 'grant', repository.name, 'first-release', '--first-publication', 'npm']);
	expect(refused.stderr.join('')).toContain('no unpublished packages');
	world.network.serve('registry.npmjs.org', () => new Response(null, { status: 503 }));
	const unavailable = await run([
		'credentials',
		'grant',
		repository.name,
		'first-release',
		'--first-publication',
		'npm',
	]);
	expect(unavailable.exitCode).not.toBe(0);
	expect((await world.db.prepare('SELECT id FROM grants').all()).results).toEqual([]);
	world.network.serve('registry.npmjs.org', () => new Response(null, { status: 404 }));
	await world.elevate();
	spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	const granted = await run(['credentials', 'grant', repository.name, 'first-release', '--first-publication', 'npm']);
	expect(granted.stderr).toEqual([]);
	expect(granted.stdout.join('')).toContain('for npm first publication only');
	const listed = await run(['credentials', 'list']);
	expect(listed.stdout.join('')).toMatch(
		/first-release\s+octo\/widget\s+main\/release\s+runtime \(npm first publication\)/,
	);
});

test('set, grant and rename use the reviewed generation of a reused alias', async () => {
	const repository = await seed();
	const alias = 'build-token';
	const updates: { path: string; body: unknown }[] = [];
	world.network.serve(new URL(origin).host, async request => {
		const path = new URL(request.url).pathname;
		if (path === '/api/credentials/replace' || path === '/api/credentials/rename') {
			const body: unknown = await request.clone().json();
			if (path === '/api/credentials/replace' || (body && typeof body === 'object' && 'proof' in body)) {
				updates.push({ path, body });
			}
		}
		return world.handle(request);
	});
	await world.sealCredential(alias);
	spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	await world.elevate();
	const moved = await run(['credentials', 'rename', alias, 'old-build-token']);
	expect(moved.stderr).toEqual([]);
	const created = await run(['credentials', 'set', alias], ['replacement']);
	expect(created.stderr).toEqual([]);
	const { credentials } = await Effect.runPromise(client.call(routes.credentialsList, {}));
	const active = credentials.find(row => row.alias === alias && row.active);
	expect(active).toMatchObject({ version: 1, generation: expect.any(String) });
	const generation = active?.generation;
	updates.length = 0;
	const rotated = await run(['credentials', 'set', alias, '--yes'], ['rotated']);
	expect(rotated.stderr).toEqual([]);
	for (const flags of [[], ['--operation=release', '--delivery=repository', '--secret-name=BUILD_TOKEN']]) {
		await world.elevate();
		const granted = await run(['credentials', 'grant', repository.name, alias, ...flags]);
		expect(granted.stderr).toEqual([]);
		expect(granted.stdout.join('')).toContain('build-token (version 2)');
	}
	await world.elevate();
	const renamed = await run(['credentials', 'rename', alias, 'new-build-token']);
	expect(renamed.stderr).toEqual([]);
	expect(updates).toEqual([
		{
			path: '/api/credentials/replace',
			body: { alias, value: 'rotated', expectedVersion: 1, expectedGeneration: generation },
		},
		{
			path: '/api/credentials/rename',
			body: { alias, newAlias: 'new-build-token', expectedVersion: 2, expectedGeneration: generation, proof: 'proof' },
		},
	]);
});

test('registry access stays with the repository when a token is renamed and can be revoked independently', async () => {
	const repository = widget(world.github, { configured: false });
	await world.sealCredential('sdk-reader');
	spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	const saved = await run(
		['credentials', 'set', 'sdk-reader', '--registry=npm', '--package-access=read', '--packages=@octo/sdk'],
		[true, 'private-token'],
	);
	expect(saved.stderr).toEqual([]);
	await world.elevate();
	const granted = await run([
		'credentials',
		'grant',
		repository.name,
		'--registry',
		'npm',
		'--package',
		'@octo/sdk',
		'--access',
		'read',
		'--workflow=ci.yml',
		'--ref=refs/heads/main',
		'--environment=test',
	]);
	expect(granted.stderr).toEqual([]);
	await world.elevate();
	const renamed = await run(['credentials', 'rename', 'sdk-reader', 'renamed-reader', '--json']);
	expect(JSON.parse(renamed.stdout.join(''))).toEqual({ renamed: true });
	const listed = (await run(['credentials', 'list'])).stdout.join('');
	expect(listed).toContain('renamed-reader');
	expect(listed).not.toMatch(/sdk-reader|private-token/);
	expect(listed).toContain('npm read package @octo/sdk, ci.yml, refs/heads/main, environment test');
	const id = /([0-9a-f-]{36})\s+octo\/widget/.exec(listed)?.[1] ?? '';
	await world.elevate();
	const revoked = await run(['credentials', 'revoke', id]);
	expect(revoked.stderr).toEqual([]);
	expect(JSON.parse((await run(['credentials', 'list', '--json'])).stdout.join(''))).toMatchObject({
		credentials: [
			{ alias: 'renamed-reader', version: 2, policy: { ecosystem: 'npm', packages: ['@octo/sdk'] } },
			{ alias: 'renamed-reader', version: 1 },
		],
		grants: [],
		registryGrants: [],
	});
});

test('an explicit bootstrap stream grants only the requested publication operation without release configuration', async () => {
	const repository = world.github.create('octo/widget', { 'README.md': '# Widget' });
	await world.sealCredential('crates-io');
	await world.elevate();
	spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	const granted = await run([
		'credentials',
		'grant',
		repository.name,
		'crates-io',
		'--stream',
		'main',
		'--operation',
		'wit-syntax',
		'--environment',
		'crates-io',
		'--first-publication',
		'cargo',
	]);
	expect(granted.stderr).toEqual([]);
	const use = 'crates.io write package *, main/wit-syntax first publication only, environment crates-io';
	expect(granted.stdout.join('')).toContain(use);
	expect((await run(['credentials', 'list'])).stdout.join('')).toContain(use);
});

test('bootstrap defaults to release and preserves workflow and ref restrictions', async () => {
	const repository = widget(world.github, { configured: false });
	await world.elevate();
	spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	const granted = await run([
		'credentials',
		'grant',
		repository.name,
		'--stream=main',
		'--first-publication=npm',
		'--scope=@octo',
		'--workflow=publish.yml',
		'--ref=refs/heads/main',
	]);
	expect(granted.stderr).toEqual([]);
	const listed = await run(['credentials', 'list', '--json']);
	expect(JSON.parse(listed.stdout.join(''))).toMatchObject({
		grants: [],
		registryGrants: [{
			registry: { ecosystem: 'npm', scope: '@octo', access: 'write' },
			bootstrapOnly: { stream: 'main', operation: 'release' },
			workflow: 'publish.yml',
			ref: 'refs/heads/main',
		}],
	});
});

test('registry grants support crates.io packages and npm organizations without a stored alias', async () => {
	const repository = widget(world.github, { configured: false });
	spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	const grant = ['credentials', 'grant', repository.name, '--access=read'];
	await world.elevate();
	const cargo = await run([...grant, '--registry=crates.io', '--package=widget', '--json']);
	expect(JSON.parse(cargo.stdout.join(''))).toHaveProperty('registry', {
		ecosystem: 'cargo',
		access: 'read',
		package: 'widget',
	});
	await world.elevate();
	const npm = await run([...grant, '--registry=npm', '--organization=octo']);
	expect(npm.stderr).toEqual([]);
	const listed = (await run(['credentials', 'list'])).stdout.join('');
	expect(listed).toContain('crates.io read package widget');
	expect(listed).toContain('npm read organization octo');
});

test('registry grants reject ambiguous permissions before asking for a security key', async () => {
	const elevated = spyOn(client, 'elevated');
	const permission = ['--registry=npm', '--access=read', '--package=@octo/sdk'];
	for (const flags of [
		['sdk-reader', ...permission],
		[...permission, '--scope=@octo'],
		[...permission, '--stream=main'],
		[...permission, '--delivery=repository', '--secret-name=TOKEN'],
		['--registry=npm', '--access=write', '--package=*'],
		['--registry=npm', '--access=write'],
		['--registry=npm', '--organization=octo'],
		['--first-publication=cargo', '--stream=main', '--registry=npm'],
		['--first-publication=cargo', '--stream=main', '--access=read'],
		['--first-publication=cargo', '--stream=main', '--operation=prepare'],
		['other-token', '--first-publication=cargo', '--stream=main'],
	]) {
		const result = await run(['credentials', 'grant', 'octo/widget', ...flags, '--json']);
		expect(result.stdout.join(''), flags.join(' ')).toContain('INVALID_GRANT');
	}
	expect(elevated).not.toHaveBeenCalled();
});

test('a workflow grant lists its owner, workflow, ref and environment and can be revoked without release discovery', async () => {
	const scope = `${ownerLogin}/*`;
	await world.sealCredential('docs:deploy');
	await world.elevate();
	const elevated = spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	const granted = await run([
		'credentials',
		'grant',
		scope,
		'docs:deploy',
		'--workflow',
		'docs.yml',
		'--ref',
		'refs/tags/docs-*',
		'--environment',
		'production',
	]);
	expect(granted.stderr).toEqual([]);
	expect(elevated).toHaveBeenCalledTimes(1);
	const listed = await run(['credentials', 'list']);
	const text = listed.stdout.join('');
	expect(text.split(/\s+/).join(' ')).toContain(`${scope} docs.yml, refs/tags/docs-*, environment production`);
	const id = /([0-9a-f-]{36})\s+docs:deploy/.exec(text)?.[1] ?? '';
	await world.elevate();
	const revoked = await run(['credentials', 'revoke', id, '--json']);
	expect(JSON.parse(revoked.stdout.join(''))).toEqual({ revoked: true });
	expect((await Effect.runPromise(client.call(routes.credentialsList, {}))).grants).toEqual([]);
});

test('an unenrolled repository accepts runtime and GitHub secret grants', async () => {
	const repository = widget(world.github, { configured: false });
	await world.sealCredential('deploy');
	spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	for (
		const [delivery, flags] of [
			['runtime', []],
			['repository', ['--delivery', 'repository', '--secret-name', 'DEPLOY_TOKEN']],
			['environment', ['--delivery', 'environment', '--environment', 'docs', '--secret-name', 'DOCS_TOKEN']],
		] as const
	) {
		await world.elevate();
		const result = await run(['credentials', 'grant', repository.name, 'deploy', ...flags, '--json']);
		expect(JSON.parse(result.stdout.join('')), delivery).toMatchObject({
			repository: repository.name,
			alias: 'deploy',
			delivery,
		});
	}
	const listed = (await run(['credentials', 'list'])).stdout.join('');
	expect(listed).toContain('all workflows');
	expect(listed).toContain('GitHub secret DEPLOY_TOKEN');
	expect(listed).toContain('GitHub secret DOCS_TOKEN, environment docs');
});

test('grant options that would drop a restriction fail before the security key prompt', async () => {
	const elevated = spyOn(client, 'elevated');
	for (
		const [repository, ...flags] of [
			['octo/*', '--stream=main'],
			['octo/*', '--operation=release'],
			['octo/*', '--first-publication=npm'],
			['octo/*', '--stream=main', '--first-publication=npm'],
			['octo/*', '--delivery=repository', '--secret-name=TOKEN'],
			['octo/widget', '--operation=release', '--ref=refs/heads/main'],
			['octo/widget', '--stream=main', '--workflow=publish.yml'],
			['octo/widget', '--first-publication=npm', '--delivery=repository', '--secret-name=TOKEN'],
			['octo/widget', '--delivery=repository', '--secret-name=TOKEN', '--environment=production'],
			['octo/widget', '--delivery=environment', '--secret-name=TOKEN', '--environment=docs', '--workflow=docs.yml'],
			['octo/widget', '--secret-name=TOKEN'],
			['octo/widget', '--ref=main'],
		] as const
	) {
		const result = await run(['credentials', 'grant', repository, 'deploy', ...flags, '--json']);
		expect(result.stdout.join(''), flags.join(' ')).toContain('INVALID_GRANT');
	}
	expect(elevated).not.toHaveBeenCalled();
});

test('a workflow grant keeps the reviewed version through the security key prompt', async () => {
	const alias = 'deploy';
	await world.sealCredential(alias);
	await world.elevate();
	spyOn(client, 'elevated').mockImplementation(() =>
		Effect.gen(function*() {
			yield* client.call(routes.credentialsReplace, { alias, value: 'rotated', expectedVersion: 1 });
			return 'proof';
		})
	);
	const result = await run(['credentials', 'grant', 'octo/*', alias]);
	expect(result.stdout.join('')).toContain('deploy (version 1)');
	expect(result.stderr.join('')).toContain('deploy changed since you checked it');
	expect((await Effect.runPromise(client.call(routes.credentialsList, {}))).grants).toEqual([]);
});

test.each([{ file: 'next.yml' }, { ref: 'stable' }])(
	'a release grant refuses a workflow change during approval: %j',
	async change => {
		const repository = await seed();
		await world.sealCredential('npm-token');
		await world.elevate();
		const configuration = editableConfiguration();
		Object.assign(configuration.streams.main.release.workflow, change);
		const elevated = spyOn(client, 'elevated').mockImplementation(() =>
			Effect.gen(function*() {
				world.github.push(repository, {
					'.github/beepboop.json': JSON.stringify(configuration),
					'.github/workflows/next.yml': publishWorkflow,
				}, 'Update the release workflow');
				yield* client.call(routes.repositoriesDiscover, { repository: repository.name });
				return 'proof';
			})
		);
		const args = ['credentials', 'grant', repository.name, 'npm-token', '--stream', 'main'];
		const grant = await run(args);
		expect(grant.stderr.join('')).toContain('Workflow changed');
		expect(grant.stdout.join('')).toContain('publish.yml@refs/heads/master');
		expect((await Effect.runPromise(client.call(routes.credentialsList, {}))).grants).toEqual([]);
		elevated.mockReturnValue(Effect.succeed('proof'));
		const retry = await run([...args, '--json']);
		expect(JSON.parse(retry.stdout.join(''))).toMatchObject({
			workflow: change.file ?? 'publish.yml',
			ref: change.ref ? 'refs/heads/stable' : 'refs/heads/master',
		});
	},
);

test('an explicit release grant asks for the security key once and stores the grant', async () => {
	const repository = await seed();
	await world.sealCredential('npm-token');
	await world.elevate();
	const elevated = spyOn(client, 'elevated').mockReturnValue(Effect.succeed('proof'));
	const granted = await run(['credentials', 'grant', repository.name, 'npm-token', '--operation', 'release']);
	expect(granted.exitCode).toBe(0);
	expect(elevated).toHaveBeenCalledTimes(1);
	const rows = await world.db.prepare('SELECT alias FROM grants WHERE repository_id=?').bind(repository.id).all();
	expect(rows.results).toEqual([{ alias: 'npm-token' }]);
	expect(granted.stdout.join('')).toBe(
		`\
Granting octo/widget main/release (publish.yml@refs/heads/master) access to npm-token (version 1).
✔ octo/widget main/release (publish.yml@refs/heads/master) can use npm-token.
`,
	);
	expect(granted.activity).toContainEqual({ type: 'spinner:start', text: 'Reading octo/widget' });
	const listed = await run(['credentials', 'list']);
	expect(listed.activity).toContainEqual({ type: 'spinner:start', text: 'Naming the granted repositories' });
	expect(listed.stdout.join('')).toMatch(/npm-token\s+octo\/widget\s+release\s+runtime/);
	const grant = /([0-9a-f-]{36})\s+npm-token/.exec(listed.stdout.join(''))?.[1] ?? '';
	await world.elevate();
	const revoked = await run(['credentials', 'revoke', grant]);
	expect(revoked.stderr).toEqual([]);
	expect(revoked.stdout.join('')).toBe(`✔ Revoked grant ${grant}.\n`);
	await world.elevate();
	const again = await run(['credentials', 'revoke', grant, '--json']);
	expect(again.exitCode).not.toBe(0);
	expect(JSON.parse(again.stdout.join(''))).toHaveProperty('error.message', 'Unknown grant');
});

test('managed manifest plans with custom version files release after the version PR is merged', async () => {
	const repository = await seed();
	const configuration = decodeSync(
		looseStruct({ streams: looseStruct({ main: looseStruct({}) }) }),
		JSON.parse(widgetConfiguration()),
	);
	configuration.streams.main.versionFiles = [{ path: 'VERSION', format: 'text', prefix: 'version=', suffix: '\n' }];
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(configuration),
		'VERSION': 'version=1.0.0\n',
	}, 'Keep the custom version file synchronized');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	spyOn(client, 'pause').mockImplementation(() => Effect.promise(() => world.wait(16_000)));
	const prepared = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(prepared.exitCode).toBe(0);
	expect(prepared.stdout.join('')).toContain('Merging the version PR publishes the release, and nothing asks again.');
	expect(prepared.stdout.join('')).not.toContain('runs publish');
	expect(plans.at(-1)?.edits.map(edit => edit.path).sort()).toEqual(['VERSION', 'package.json']);
	const [pull] = repository.pulls;
	if (!pull) throw new Error('No version PR');
	expect(world.github.file(repository, 'VERSION', pull.head.sha)).toBe('version=1.0.1\n');
	const merged = world.github.merge(repository, pull.number);
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([
		expect.objectContaining({ version: '1.0.1', sourceSha: merged.sha, approvedBy: 'start' }),
	]);
});

test('a version-file-only preparation does not promise or create publication after merge', async () => {
	const packageId = 'pkg:golang/github.com/octo/tagged';
	world.network.serve('proxy.golang.org', () => new Response(null, { status: 404 }));
	const repository = world.github.create('octo/tagged', {
		'go.mod': `\
module github.com/octo/tagged

go 1.26
`,
		'VERSION': 'version=1.0.0\n',
		'.github/workflows/publish.yml': publishWorkflow.replaceAll('pkg:npm/widget', packageId),
		'.github/beepboop.json': JSON.stringify({
			managers: ['go', 'workflow'],
			streams: {
				main: {
					packages: [packageId],
					mustPublish: [packageId],
					versionFiles: [{ path: 'VERSION', format: 'text', prefix: 'version=', suffix: '\n' }],
					prepare: { strategy: 'managed' },
					release: {
						publishWhen: 'approved-in-beepboop',
						workflow: { file: 'publish.yml', publications: [packageId] },
					},
				},
			},
		}),
	});
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	spyOn(client, 'pause').mockImplementation(() => Effect.promise(() => world.wait(16_000)));
	const prepared = await run(['release', '1.1.0', '--repository', repository.name], [true]);
	expect(prepared.exitCode).toBe(0);
	expect(prepared.stdout.join('')).toContain('Version files alone do not start publication');
	expect(prepared.stdout.join('')).toContain(
		'when package manifests and configured version files match an unreleased version',
	);
	expect(prepared.stdout.join('')).not.toContain('releases start');
	expect(plans.at(-1)?.edits.map(edit => edit.path)).toEqual(['VERSION']);
	await world.wait(20_000);
	const [pull] = repository.pulls;
	if (!pull) throw new Error('No version PR');
	expect(world.github.resolve(repository, pull.head.sha).message).toContain(
		`Co-authored-by: ${ownerLogin} <${ownerId}+${ownerLogin}@users.noreply.github.com>`,
	);
	world.github.merge(repository, pull.number);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect(await releaseExecutions()).toEqual([]);
});

test('workflow bumps require a known baseline and explicit versions stay delegated', async () => {
	const { repository } = await delegated(['widget'], {});
	const refused = await run(['release', 'patch', '--repository', repository.name, '--yes', '--json']);
	expect(refused.exitCode).not.toBe(0);
	expect(refused.stdout.join('')).toContain('explicit version for the first release');
	expect(prepareCalls()).toHaveLength(0);
	const explicit = await run(['release', '4.0.0', '--repository', repository.name, '--json']);
	expect(explicit.exitCode).toBe(0);
	const plan = decodeSync(planReview, JSON.parse(explicit.stdout.join('')).plan);
	expect(plan.version).toBe('4.0.0');
	expect(plan.edits).toEqual([]);
	expect(plan.requiresPreparation).toBe(true);
});

test('workflow bump baselines use only the selected publishable package group', async () => {
	const { repository, configuration } = await delegated(['widget', 'other'], { widget: '1.2.3', other: '2.0.0' });
	const ambiguous = await run(['release', 'minor', '--repository', repository.name, '--yes', '--json']);
	expect(ambiguous.exitCode).not.toBe(0);
	expect(ambiguous.stdout.join('')).toContain('synchronized version group');
	expect(prepareCalls()).toHaveLength(0);
	const explicit = await run(['release', '4.0.0', '--repository', repository.name, '--json']);
	expect(explicit.exitCode).toBe(0);
	expect(decodeSync(planReview, JSON.parse(explicit.stdout.join('')).plan).version).toBe('4.0.0');
	configuration.streams.main.packages = ['pkg:npm/widget'];
	configuration.streams.main.mustPublish = ['pkg:npm/widget'];
	configuration.streams.main.release.workflow.publications = ['pkg:npm/widget'];
	world.github.push(
		repository,
		{ '.github/beepboop.json': JSON.stringify(configuration) },
		'Select only widget for this stream',
	);
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const selected = await run(['release', 'minor', '--repository', repository.name, '--json']);
	expect(selected.exitCode).toBe(0);
	expect(decodeSync(planReview, JSON.parse(selected.stdout.join('')).plan).version).toBe('1.3.0');
});

test('a tag-derived version its registry already publishes is refused, not prepared again', async () => {
	const { repository, configuration } = await delegated(['widget'], { widget: '2.5.0' });
	configuration.streams.main.versionSource = { kind: 'tags', prefix: 'v' };
	world.github.push(
		repository,
		{ '.github/beepboop.json': JSON.stringify(configuration) },
		'Take release versions from tags',
	);
	repository.refs.set('tags/v2.4.6', world.github.head(repository));
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	for (const version of ['minor', '2.5.0']) {
		const refused = await run(['release', version, '--repository', repository.name, '--yes']);
		expect([version, refused.exitCode === 0, refused.stderr.join('')]).toEqual([
			version,
			false,
			expect.stringContaining('2.5.0 is already released'),
		]);
	}
	const behind = await run(['release', 'patch', '--repository', repository.name, '--yes']);
	expect([behind.exitCode === 0, behind.stderr.join('')]).toEqual([
		false,
		expect.stringContaining('Target version must be newer'),
	]);
	expect(prepareCalls()).toHaveLength(0);
	expect(world.github.dispatches.map(dispatch => dispatch.file)).not.toContain('prepare.yml');
});

test('workflow tag-derived bumps remain authoritative when registry packages are unpublished', async () => {
	const { repository, configuration } = await delegated(['widget'], {});
	configuration.streams.main.versionSource = { kind: 'tags', prefix: 'v' };
	world.github.push(
		repository,
		{ '.github/beepboop.json': JSON.stringify(configuration) },
		'Take release versions from tags',
	);
	repository.refs.set('tags/v2.4.6', world.github.head(repository));
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const preview = await run(['release', 'minor', '--repository', repository.name, '--json']);
	expect(preview.exitCode).toBe(0);
	const plan = decodeSync(planReview, JSON.parse(preview.stdout.join('')).plan);
	expect(plan.version).toBe('2.5.0');
	expect(plan.edits).toEqual([]);
	expect(plan.requiresPreparation).toBe(true);
	const explicit = await run(['release', '3.0.0', '--repository', repository.name, '--json']);
	expect(explicit.exitCode).toBe(0);
	expect(decodeSync(planReview, JSON.parse(explicit.stdout.join('')).plan).version).toBe('3.0.0');
	expect(prepareCalls()).toHaveLength(0);
	const existing = (await releaseExecutions()).map(execution => execution.id);
	const prepared = await run(['release', 'minor', '--repository', repository.name], [true]);
	expect(prepared.exitCode).toBe(0);
	expect(prepared.stdout.join('')).toContain('tag-based streams do not start publication after merge');
	expect(prepared.stdout.join('')).toContain('Starting publication from this preparation is not supported yet');
	expect(prepared.stdout.join('')).not.toContain('releases start');
	expect(prepared.stdout.join('')).not.toContain('runs publish');
	const merged = world.github.push(repository, {
		'package.json': npmManifest('widget', '2.5.0'),
	}, 'Merge the tag-derived preparation');
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	expect((await releaseExecutions()).map(execution => execution.id)).toEqual(existing);
});

async function cliStarts() {
	const repository = await seed();
	const configuration = decodeSync(
		looseStruct({ streams: looseStruct({ main: looseStruct({}) }) }),
		JSON.parse(widgetConfiguration()),
	);
	configuration.streams.main.prepare = { strategy: 'managed', versionLands: 'via-direct-commit' };
	configuration.streams.main.credentials = [];
	const head = world.github.push(
		repository,
		{ '.github/beepboop.json': JSON.stringify(configuration) },
		'Start from the CLI',
	);
	passChecks(repository, head.sha);
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	return repository;
}

function onReleasePoll(...steps: Array<() => Promise<unknown>>) {
	const wait = () => world.wait(16_000);
	const polls = [wait, ...steps];
	spyOn(client, 'pause').mockImplementation(() => Effect.promise(async () => {
		await (polls.shift() ?? wait)();
	}));
}

async function checkedPush(repository: Repository) {
	passChecks(repository, world.github.head(repository));
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
}

function dispatched(repository: Repository) {
	const run = repository.runs.at(-1);
	if (!run) throw new Error('The release dispatched no run');
	return run;
}

async function beginWidget(repository: Repository) {
	const run = dispatched(repository);
	run.status = 'in_progress';
	await begin(
		world,
		runIdentity(repository, run, 'publish.yml'),
		defined(run.inputs.beepboop_execution_id),
		'main',
		'release',
	);
	return run;
}

async function reportWidget(repository: Repository) {
	const run = dispatched(repository);
	world.npm.publish('widget', '1.0.1');
	await runAction(world, 'report', runIdentity(repository, run, 'publish.yml'), {
		EXECUTION_ID: defined(run.inputs.beepboop_execution_id),
		PUBLICATIONS: JSON.stringify([
			{ id: 'pkg:npm/widget', manager: 'npm', name: 'widget', version: '1.0.1', outcome: 'succeeded' },
		]),
	});
}

async function completeRun(repository: Repository, conclusion: 'success' | 'failure' | 'cancelled') {
	const run = dispatched(repository);
	run.status = 'completed';
	run.conclusion = conclusion;
	await world.workflowRun(repository, run, conclusion, 'workflow_dispatch');
	await world.wait(16_000);
}

async function releaseWidget(repository: Repository) {
	await beginWidget(repository);
	await reportWidget(repository);
	await completeRun(repository, 'success');
}

function releaseRun(repository: Repository, beforePush?: () => void) {
	onReleasePoll(
		() => {
			beforePush?.();
			return checkedPush(repository);
		},
		async () => {
			const run = await beginWidget(repository);
			run.jobs = [{
				id: 265,
				name: 'Publish widget',
				status: 'in_progress',
				conclusion: null,
				steps: [{ number: 6, name: 'Upload to npm', status: 'in_progress' }],
			}];
		},
		async () => {
			await reportWidget(repository);
			await completeRun(repository, 'success');
		},
	);
}

test('release follows a started release through the bump, checks, dispatch and publication', async () => {
	const repository = await cliStarts();
	const declined = await run(['release', 'patch', '--repository', repository.name], [false]);
	expect(declined.stdout.join('')).toContain('Release start cancelled.');
	releaseRun(repository);
	const started = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(started.exitCode).toBe(0);

	const output = started.stdout.join('');
	const runId = dispatched(repository).id;
	const runUrl = `https://github.com/octo/widget/actions/runs/${runId}`;
	const commit = world.github.resolve(repository, repository.defaultBranch).sha;
	expect(output).toContain('Packages');
	expect(output).toContain('--- a/package.json');
	expect(strip(output)).toContain(`Pushed version commit ${commit.slice(0, 12)} to master`);
	expect(output).toContain(`\u001b]8;;https://github.com/octo/widget/commit/${commit}`);
	expect(strip(output)).toContain(`GitHub workflow run ${runId}`);
	expect(output).toContain(`\u001b]8;;${runUrl}`);
	expect(output).toContain('Publications');
	expect(output).toContain('\u001b]8;;https://npm.im/package/widget/v/1.0.1');
	expect(output).toContain('Released 1.0.1 of octo/widget');
	const live = started.activity.flatMap(event => event.type === 'spinner:update' ? [event.text] : []);
	expect(live).toEqual(expect.arrayContaining([
		expect.stringContaining(`\u001b]8;;${runUrl}/job/265#step:6:1`),
		expect.stringContaining('Published 0/1 | Awaiting publication reports for widget'),
	]));
	expect(live.map(strip)).toContainEqual(expect.stringContaining('Running Publish widget | Upload to npm'));
	expect(prepareCalls()).toHaveLength(1);
	const executions = await Effect.runPromise(client.call(routes.executionsList, {}));
	expect(executions.flatMap(execution => execution.preparationResult ?? [])).toEqual([
		{ kind: 'via-direct-commit', url: expect.any(String), head: expect.any(String) },
	]);
});

test('activity output stays out of JSON output', async () => {
	const repository = await cliStarts();
	const json = await run(['release', 'patch', '--repository', repository.name, '--json', '--yes']);
	expect(json.exitCode).toBe(0);
	expect(JSON.parse(json.stdout.join(''))).toHaveProperty('preparation.operation', 'prepare');
	expect(json.stderr.join('')).not.toContain('Planning');
});

test.each([
	{ changelog: 'rotated during preparation after a dispatch is throttled', throttled: true },
	{ changelog: 'edited in a newer unmerged preparation', unmergedPreparation: true },
	{ changelog: 'already updated before dispatch', adopted: true },
	{ changelog: 'changed again while GitHub dispatches', movesDuringDispatch: true },
	{ changelog: 'used by native downstream publication', movesDuringDispatch: true, publishDownstream: 'native' },
	{ changelog: 'reported by downstream publication', movesDuringDispatch: true, publishDownstream: 'report' },
	{ changelog: 'used for a distribution after a protected-branch push', movesDuringDispatch: true, blockedPush: true },
	{ changelog: 'followed by a source change during dispatch', movesDuringDispatch: true, unrelated: true },
	{ changelog: 'followed by a source change after dispatch', movesDuringDispatch: true, unrelatedAfter: true },
])('automatically reconciles the managed changelog $changelog', async scenario => {
	const { movesDuringDispatch, unrelated, unrelatedAfter, unmergedPreparation, throttled, adopted, blockedPush } =
		scenario;
	const publishDownstream = blockedPush ? 'distribution' : scenario.publishDownstream;
	const downstream = movesDuringDispatch && !unrelated && !unrelatedAfter;
	const retryCorrection = downstream && !publishDownstream;
	const reportDownstream = publishDownstream === 'report';
	const distribution = publishDownstream === 'distribution';
	if (distribution) {
		world.env.SIGNER = {
			identity: async () => ({ publicKey: 'test key', userId: 'Release Bot <release@example.com>' }),
			sign: async () => '-----BEGIN PGP SIGNATURE-----\nmock\n-----END PGP SIGNATURE-----\n',
		};
	}
	const repository = await cliStarts();
	const runs = () => repository.runs.filter(entry => entry.path === '.github/workflows/publish.yml');
	const api = bearer(world, token);
	const path = 'CHANGELOG.md';
	const secondary = 'docs/CHANGELOG.md';
	const configuration = defined(world.github.file(repository, '.github/beepboop.json', world.github.head(repository)));
	const config = decodeSync(
		looseStruct({
			streams: looseStruct({ main: looseStruct({ release: looseStruct({ workflow: looseStruct({}) }) }) }),
		}),
		JSON.parse(configuration),
	);
	config.streams.main.versionFiles = (downstream ? [path, secondary] : [path])
		.map(path => ({ path, format: 'keep-a-changelog' }));
	const githubPublication = 'github-release:octo/widget';
	config.streams.main.release.workflow.publications = publishDownstream
		? ['pkg:npm/widget']
		: ['pkg:npm/widget', githubPublication];
	config.streams.main.release.workflow.refs = { phase: 'version', prefix: 'v' };
	if (publishDownstream) config.streams.main.mustPublish = ['pkg:npm/widget', githubPublication];
	if (downstream) {
		config.streams.main.workflows = {
			mirror: {
				file: 'mirror.yml',
				needs: ['release'],
				publications: publishDownstream ? [githubPublication] : [],
				...(publishDownstream
					? {
						refs: distribution
							? {
								phase: 'version',
								prefix: 'mirror-v',
								signed: true,
								immutable: true,
								distribution: { files: [path], ancestry: 'ours' },
							}
							: reportDownstream
							? { phase: 'version', prefix: 'mirror-v' }
							: { phase: 'aliases', prefix: 'v', aliases: ['major'] },
					}
					: {}),
			},
		};
	}
	const unprepared = `\
# Changelog

## [Unreleased]

### Fixed

- First fix

## [1.0.0] - 2026-01-01

[Unreleased]: https://github.com/octo/widget/compare/v1.0.0...HEAD
`;
	const original = throttled ? unprepared : unprepared.replace('### Fixed', '## [1.0.1] - 2026-02-01\n\n### Fixed')
		.replace('v1.0.0...HEAD', 'v1.0.1...HEAD')
		.concat('[1.0.1]: https://github.com/octo/widget/compare/v1.0.0...v1.0.1\n');
	const configured = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(config),
		[path]: original,
		...(downstream
			? {
				[secondary]: original,
				'.github/workflows/mirror.yml': dispatchedPublishWorkflow('Mirror', 'main', 'begin', '')
					.replace('operation: release', 'operation: mirror'),
			}
			: {}),
	}, 'Manage the changelog');
	passChecks(repository, configured.sha);
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const started = await run(['release', 'patch', '--repository', repository.name, '--json', '--yes']);
	if (started.exitCode !== 0) throw new Error(started.stdout.join('') + started.stderr.join(''));
	await world.wait(16_000);
	const prepared = world.github.head(repository);
	expect(prepared).not.toBe(configured.sha);
	const changelog = defined(world.github.file(repository, path, prepared));
	expect(changelog).toMatch(/## \[1\.0\.1\] - \d{4}-\d{2}-\d{2}\n\n### Fixed\n\n- First fix/);
	if (!throttled) expect(changelog).toBe(original);
	const withNotes = (notes: string) => changelog.replace('## [Unreleased]', `## [Unreleased]\n\n### Fixed\n\n${notes}`);
	const push = async (sha: string) => {
		passChecks(repository, sha);
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(16_000);
	};
	await push(prepared);
	const firstRun = defined(runs()[0]);
	const id = defined(firstRun.inputs.beepboop_execution_id);
	const finish = async (job: Repository['runs'][number], conclusion: 'failure' | 'success') => {
		job.status = 'completed';
		job.conclusion = conclusion;
		await world.workflowRun(repository, job, conclusion, 'workflow_dispatch');
		await world.wait(16_000);
	};
	await finish(firstRun, 'failure');
	if (retryCorrection) {
		expect((await api('/api/executions/recover', { id, recovery: 'retry' })).status).toBe(200);
		expect(firstRun.attempt).toBe(2);
		await finish(firstRun, 'failure');
	}

	const stale = world.github.push(
		repository,
		{ [path]: withNotes('- Second fix') },
		'Fix a second bug after preparation',
	);
	let moved = stale.sha;
	let dispatchRetries = 0;
	let failChangelogRead = false;
	const writeRaceNotes = ['- At the last moment', '- One more note before the correction lands'];
	let advancesAtWrite = 0;
	let failCorrectionPush = retryCorrection;
	let failCorrectedDraft = retryCorrection;
	if (movesDuringDispatch || throttled) {
		world.network.serve('api.github.com', async request => {
			const pathName = new URL(request.url).pathname;
			if (failChangelogRead && request.method === 'GET' && pathName.endsWith(`/contents/${path}`)) {
				failChangelogRead = false;
				return Response.json({ message: 'Changelog read blocked' }, { status: 403 });
			}
			if (
				throttled && advancesAtWrite < writeRaceNotes.length && request.method === 'PATCH'
				&& pathName.includes('/git/refs/')
			) {
				const added = writeRaceNotes.slice(0, ++advancesAtWrite);
				world.github.push(
					repository,
					{ [path]: withNotes(['- Second fix', ...added].join('\n\n')) },
					'Add a final note',
				);
			}
			if (failCorrectionPush && moved !== stale.sha && request.method === 'PATCH' && pathName.includes('/git/refs/')) {
				failCorrectionPush = false;
				return Response.json({ message: 'Temporary branch update failure' }, { status: 503 });
			}
			if (
				blockedPush && moved !== stale.sha && request.method === 'PATCH' && pathName.endsWith('/git/refs/heads/master')
			) {
				return Response.json({ message: 'GH013: Changes must be made through a pull request' }, { status: 422 });
			}
			if (failCorrectedDraft && moved !== stale.sha && request.method === 'POST' && pathName.endsWith('/releases')) {
				failCorrectedDraft = false;
				return Response.json({ message: 'Draft service is unavailable' }, { status: 503 });
			}
			if (
				moved === stale.sha && request.method === 'POST'
				&& pathName.endsWith('/actions/workflows/publish.yml/dispatches')
			) {
				if (throttled && dispatchRetries++ === 0) {
					return Response.json(
						{ message: 'GitHub is rate limiting the dispatch' },
						{ status: 429, headers: { 'Retry-After': '1' } },
					);
				}
				if (movesDuringDispatch) {
					moved = world.github.push(
						repository,
						unrelated
							? { 'src/unreviewed.ts': 'export const addedDuringDispatch = true;\n' }
							: { [path]: withNotes('- Second fix\n\n- Late fix') },
						'Advance the branch during dispatch',
					).sha;
				}
			}
			if (distribution && pathName.endsWith('/immutable-releases')) return Response.json({ enabled: true });
			const response = await world.github.handle(request);
			if (!distribution || !response.ok || request.method !== 'POST' || !pathName.endsWith('/releases')) {
				return response;
			}
			const value = await response.json();
			return Response.json({ ...Object(value), immutable: true }, { status: response.status });
		});
	}
	await push(stale.sha);
	const awaiting = defined((await releaseExecutions()).find(entry => entry.sourceSha === stale.sha));
	expect((await api('/api/executions/publish', { id: awaiting.id, sourceSha: stale.sha })).status).toBe(200);
	const notes = (additions: string) => changelog.replace('- First fix', `- First fix\n\n${additions}`);
	if (adopted) {
		moved = world.github.push(repository, { [path]: notes('- Second fix') }, 'Put the note in its release').sha;
	}
	await world.wait(throttled ? 76_000 : 16_000);
	expect(runs()).toHaveLength(2);
	const job = defined(runs().at(-1));
	const releaseId = defined(job.inputs.beepboop_execution_id);
	if (throttled) {
		expect(dispatchRetries).toBe(2);
		expect((await world.coordinator(repository).execution(executionIdentifier.make(releaseId)))?.attempts).toBe(2);
	}
	if (unmergedPreparation) {
		const coordinator = world.coordinator(repository);
		const original = await coordinator.execution(executionIdentifier.make(id));
		const stored = defined(await coordinator.execution(defined(original?.started?.preparationId)));
		const branch = 'alternate-version-preparation';
		repository.refs.set(`heads/${branch}`, prepared);
		const alternative = world.github.push(
			repository,
			{ [path]: withNotes('- Second fix') },
			'Keep the late note unreleased in an alternative proposal',
			branch,
		);
		const proposed = await world.github.handle(new Request(`https://api.github.com/repos/${repository.name}/pulls`, {
			method: 'POST',
			body: JSON.stringify({
				head: branch,
				base: repository.defaultBranch,
				title: 'Alternative preparation',
				body: '',
			}),
		}));
		expect(proposed.status).toBe(201);
		const { number } = defined(repository.pulls.at(-1));
		const alternateId = executionIdentifier.make('unmerged-changelog-preparation');
		await world.coordinators.instance(String(repository.id)).storage.put(`execution:${alternateId}`, {
			...stored,
			id: alternateId,
			createdAt: Date.now(),
			started: undefined,
			preparation: {
				...defined(stored.preparation),
				result: {
					kind: 'pull-request',
					head: alternative.sha,
					url: `https://github.com/${repository.name}/pull/${number}`,
				},
			},
		});
		await finish(job, 'failure');
		expect((await coordinator.execution(executionIdentifier.make(releaseId)))?.state).toBe('failed');
		job.attempt++;
		job.conclusion = null;
	}
	expect(job.headSha).toBe(moved);
	job.status = 'in_progress';
	let identity = { ...runIdentity(repository, job, 'publish.yml'), attempt: job.attempt };
	let workflow = bearer(world, await world.runToken(identity));
	if (throttled) {
		failChangelogRead = true;
		expect((await workflow('/api/workflow/begin', { executionId: releaseId })).status).toBe(403);
		expect((await world.coordinator(repository).execution(executionIdentifier.make(releaseId)))?.changelogCorrection)
			.toBeUndefined();
		job.attempt++;
		identity = { ...identity, attempt: job.attempt, actorId: ownerId };
		workflow = bearer(world, await world.runToken(identity));
	}
	if (unrelated || unrelatedAfter) {
		const rejected = unrelatedAfter
			? world.github.push(
				repository,
				{ 'src/unreviewed.ts': 'export const afterDispatch = true;\n' },
				'Change the source',
			).sha
			: moved;
		const refused = await workflow('/api/workflow/begin', { executionId: releaseId });
		expect(refused.status).toBe(422);
		expect(world.github.head(repository)).toBe(rejected);
		return;
	}
	const latest = downstream
		? world.github.push(repository, {
			[path]: withNotes('- Second fix\n\n- Late fix\n\n- Last fix'),
			[secondary]: notes('- Already filed in the release'),
		}, 'Add notes after GitHub has created the run').sha
		: moved;
	if (retryCorrection) {
		let correctionHead: string | undefined;
		for (const [status, attempt] of [[502, 2], [502, 3]] as const) {
			expect((await workflow('/api/workflow/begin', { executionId: releaseId })).status).toBe(status);
			const checkpoint = await world.coordinator(repository).execution(executionIdentifier.make(releaseId));
			correctionHead ??= defined(checkpoint?.changelogCorrection?.head);
			expect(checkpoint).toMatchObject({
				sourceSha: stale.sha,
				runHeadSha: moved,
				changelogCorrection: { head: correctionHead, base: latest },
			});
			expect(world.github.head(repository)).toBe(attempt === 2 ? latest : correctionHead);
			await finish(job, 'failure');
			expect((await api('/api/executions/recover', { id: releaseId, recovery: 'retry' })).status).toBe(200);
			expect(job.attempt).toBe(attempt);
			job.status = 'in_progress';
			identity = { ...identity, attempt: job.attempt };
			workflow = bearer(world, await world.runToken(identity));
		}
	}

	const begun = await begin(world, identity, releaseId, 'main', 'release');
	const correctionPR = repository.pulls.find(pull => pull.head.ref.includes('/changelog-'));
	expect(Boolean(correctionPR)).toBe(blockedPush === true);
	if (correctionPR) expect(correctionPR).toMatchObject({ state: 'open', merged: false });
	const corrected = correctionPR?.head.sha ?? world.github.head(repository);
	expect(corrected === latest).toBe(adopted === true);
	expect(world.github.file(repository, path, corrected)).toBe(
		notes(
			downstream
				? '- Second fix\n\n- Late fix\n\n- Last fix'
				: throttled
				? ['- Second fix', ...writeRaceNotes].join('\n\n')
				: '- Second fix',
		),
	);
	if (downstream) {
		expect(world.github.file(repository, secondary, corrected)).toBe(notes('- Already filed in the release'));
	}
	expect(world.github.file(repository, 'package.json', corrected)).toBe(
		world.github.file(repository, 'package.json', stale.sha),
	);
	expect(repository.checks.has(corrected)).toBe(false);
	expect(JSON.parse(begun.outputs.context ?? '{}')).toMatchObject({ id: releaseId, sourceSha: corrected });
	if (!movesDuringDispatch && !adopted) return;
	expect((await workflow('/api/workflow/begin', { executionId: releaseId })).body).toMatchObject({
		id: releaseId,
		sourceSha: corrected,
	});
	if (adopted) return;
	expect(world.github.head(repository)).toBe(blockedPush ? latest : corrected);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);

	world.npm.publish('widget', '1.0.1');
	await runAction(world, 'report', identity, {
		EXECUTION_ID: releaseId,
		PUBLICATIONS: JSON.stringify([
			{ id: 'pkg:npm/widget', manager: 'npm', name: 'widget', version: '1.0.1', outcome: 'succeeded' },
		]),
	});
	const planned = await runAction(world, 'refs-plan', identity, { EXECUTION_ID: releaseId });
	const refPlan = decodeSync(refPlanSchema, JSON.parse(planned.outputs.result ?? '{}'));
	expect(refPlan.changes).toContainEqual(expect.objectContaining({ name: 'v1.0.1', commit: corrected }));
	expect(repository.refs.has('tags/v1.0.1')).toBe(true);
	if (!publishDownstream) await runAction(world, 'publish-release', identity, { EXECUTION_ID: releaseId });
	await finish(job, 'success');
	expect(runs()).toHaveLength(2);
	expect((await world.coordinator(repository).execution(executionIdentifier.make(releaseId)))?.state).toBe('succeeded');
	const mirror = defined(repository.runs.find(entry => entry.path === '.github/workflows/mirror.yml'));
	expect(mirror.headSha).toBe(blockedPush ? latest : corrected);
	const mirrorId = defined(mirror.inputs.beepboop_execution_id);
	mirror.status = 'in_progress';
	const mirrorIdentity = runIdentity(repository, mirror, 'mirror.yml');
	const mirrored = await begin(world, mirrorIdentity, mirrorId, 'main', configuredOperationNamed('mirror'));
	expect(JSON.parse(mirrored.outputs.context ?? '{}')).toMatchObject({
		id: mirrorId,
		sourceSha: distribution ? corrected : stale.sha,
	});
	const releaseEvents = async () =>
		(await world.coordinator(repository).exportJournal())
			.filter(({ key }) => key.startsWith('release-event:'));
	if (publishDownstream) expect(await releaseEvents()).toEqual([]);
	if (distribution) {
		const branch = defined(correctionPR).head.ref;
		repository.refs.delete(`heads/${branch}`);
		const token = await world.runToken(mirrorIdentity);
		const downstreamApi = bearer(world, token);
		const before = defined(world.github.file(repository, path, corrected));
		const request = {
			executionId: mirrorId,
			files: [{ path, before, after: before + '\nDistribution\n' }],
		};
		const done = { repository: repository.name, executionId: mirrorId, version: '1.0.1', changes: [] };
		expect((await downstreamApi('/api/workflow/refs-plan', request)).body).toEqual(done);
		expect((await downstreamApi('/api/workflow/refs-complete', { executionId: mirrorId })).body).toEqual(done);
		const planRefs = async () =>
			reply(
				await world.handle(new Request(origin + '/api/workflow/refs-plan', {
					method: 'POST',
					headers: {
						Authorization: `Bearer ${token}`,
						'Content-Type': 'application/json',
						Prefer: 'return=representation',
					},
					body: JSON.stringify(request),
				})),
			);
		const plan = await planRefs();
		const { changes, distribution: evidence } = decodeSync(refPlanSchema, plan.body);
		const proof = defined(evidence), change = defined(changes[0]), ref = `heads/${branch}`;
		expect(proof).toMatchObject({ sourceSha: corrected, branch, expected: null });
		const oid = await Effect.runPromise(tagObjectId(defined(change.object)));
		expect(repository.refs.get(`tags/${change.name}`)).toBe(oid);
		expect(repository.refs.get(ref)).toBe(proof.ancestryCommit);
		expect((await planRefs()).body).toEqual(plan.body);
		repository.refs.delete(ref);
		await expect(runAction(world, 'publish-release', mirrorIdentity, { EXECUTION_ID: mirrorId }))
			.rejects.toThrow('Distribution ancestry did not land');
		expect(repository.refs.has(ref)).toBe(false);
		repository.refs.set(ref, proof.ancestryCommit);
		await runAction(world, 'publish-release', mirrorIdentity, { EXECUTION_ID: mirrorId });
		expect(repository.refs.get(ref)).toBe(proof.ancestryCommit);
		await finish(mirror, 'success');
		expect(await releaseEvents()).toMatchObject([{ value: { release: { commit: corrected, tag: change.name } } }]);
		return;
	}
	const targetTag = reportDownstream ? 'mirror-v1.0.1' : 'v1.0.1';
	if (publishDownstream) {
		const draft = defined(repository.releases.find(entry => entry.tag === targetTag));
		expect(draft).toMatchObject({ draft: true, target: corrected });
		if (reportDownstream) {
			world.github.recordTag(repository, targetTag, 'b'.repeat(40), corrected, true);
			draft.draft = false;
			await runAction(world, 'report', mirrorIdentity, {
				EXECUTION_ID: mirrorId,
				PUBLICATIONS: JSON.stringify([{
					id: githubPublication,
					manager: 'github-release',
					name: repository.name,
					version: targetTag,
					outcome: 'succeeded',
				}]),
			});
		} else await runAction(world, 'publish-release', mirrorIdentity, { EXECUTION_ID: mirrorId });
		expect((await world.coordinator(repository).execution(executionIdentifier.make(mirrorId)))?.release)
			.toMatchObject({ tag: targetTag, commit: corrected });
		const refs = await runAction(world, 'refs-plan', mirrorIdentity, { EXECUTION_ID: mirrorId });
		expect(decodeSync(refPlanSchema, JSON.parse(refs.outputs.result ?? '{}')).changes)
			.toContainEqual(expect.objectContaining({ name: reportDownstream ? targetTag : 'v1', commit: corrected }));
		if (!reportDownstream) expect(repository.refs.get('tags/v1')).toBe(corrected);
	}
	expect(repository.releases.filter(entry => entry.tag === targetTag)).toEqual([
		expect.objectContaining({ draft: false, target: corrected }),
	]);
	await finish(mirror, 'success');
	expect((await world.coordinator(repository).execution(executionIdentifier.make(mirrorId)))?.state).toBe('succeeded');
	if (publishDownstream) expect(await releaseEvents()).toMatchObject([{ value: { release: { commit: corrected } } }]);
}, 60_000);

test('release help explains the flow, and the command list keeps the one-line description', async () => {
	const help = await app.execute(['release', '--help'], { isTTY: false, env: {} });
	const text = help.stdout.join('').replace(/\s+/g, ' ');
	expect(text).toContain('Review packages and version changes before confirming.');
	expect(text).toContain('beepboop release patch --dry-run');
	expect(text).toContain('Skip confirmation and publish without waiting for commit checks');
	const root = (await app.execute(['--help'], { isTTY: false, env: {} })).stdout.join('').replace(/\s+/g, ' ');
	expect(root).toContain('release Plan a release, then prepare its version or start publication');
	expect(root).not.toContain('startFrom');
});

test('--dry-run plans and previews without a prompt or a release', async () => {
	const repository = await cliStarts();
	const previewed = await app.execute(['release', '-r', 'patch', '-R', repository.name, '-s', 'main', '-n'], {
		isTTY: true,
		color: false,
		env: {},
		prompter: { promptOne: config => Promise.reject(new Error(`Unexpected prompt: ${config.message}`)) },
	});
	expect([previewed.exitCode, previewed.stderr.join('')]).toEqual([0, '']);
	const output = previewed.stdout.join('');
	expect(output).toContain('Release octo/widget / main → 1.0.1');
	expect(output).toContain('--- a/package.json\n+++ b/package.json');
	expect(output).toContain('-  "version": "1.0.0"');
	expect(output).toContain('+  "version": "1.0.1"');
	expect(output).toContain('Dry run: Beepboop started nothing.');
	const json = await run(['release', 'patch', '--repository', repository.name, '--dry-run', '--yes', '--json']);
	expect(json.exitCode).toBe(0);
	expect(decodeSync(planReview, JSON.parse(json.stdout.join('')).plan).version).toBe('1.0.1');
	expect(JSON.parse(json.stdout.join(''))).not.toHaveProperty('preparation');
	expect(requests.filter(request => request.path === '/api/releases/plan')).toHaveLength(2);
	expect(prepareCalls()).toHaveLength(0);
	expect(await Effect.runPromise(client.call(routes.executionsList, {}))).toEqual([]);
});

async function moduleOnNewPath(
	latest: Record<string, string>,
	{ npm = '2.1.0', prefix, tags = [] }: { npm?: string; prefix?: string; tags?: string[] } = {},
) {
	world.network.serve('proxy.golang.org', request => {
		const module = new URL(request.url).pathname.replace('/github.com/octo/widget/', '').replace('/@latest', '');
		return latest[module] ? Response.json({ Version: latest[module] }) : new Response(null, { status: 404 });
	});
	const repository = widget(world.github);
	const configuration = widgetStreams();
	const { release } = editableConfiguration().streams.main;
	configuration.streams.main = withMain(configuration, {
		packages: ['pkg:npm/widget', 'pkg:golang/github.com/octo/widget/wasm/v3'],
		companionModules: ['pkg:golang/github.com/octo/widget/cli/v3'],
		startFrom: [{ via: 'cli' }],
		release: {
			...release,
			workflow: { ...release.workflow, ...(prefix ? { refs: { phase: 'version', prefix } } : {}) },
		},
	});
	world.npm.publish('widget', npm);
	for (const tag of tags) repository.refs.set(`tags/${tag}`, world.github.head(repository));
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({ ...configuration, managers: ['npm', 'go', 'workflow'] }),
		'package.json': npmManifest('widget', npm),
		'wasm/go.mod': 'module github.com/octo/widget/wasm/v3\n',
		'cli/go.mod': 'module github.com/octo/widget/cli/v3\n',
	}, 'Move the Go modules to /v3');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	return repository;
}

describe('release preview of Go modules', () => {
	async function previewed(
		latest: Record<string, string>,
		{ bump = 'major', ...setup }: { bump?: string } & Parameters<typeof moduleOnNewPath>[1] = {},
	) {
		const repository = await moduleOnNewPath(latest, setup);
		const release = await run(['release', bump, '-R', repository.name, '--dry-run']);
		expect([release.exitCode, release.stderr.join('')]).toEqual([0, '']);
		return release.stdout.join('').split('\n').filter(row => row.includes('Go module proxy'))
			.map(row => row.trim().split(/ {2,}/));
	}

	const wasm = 'github.com/octo/widget/wasm/v3';
	const cli = 'github.com/octo/widget/cli/v3';

	test('a module on a new major path shows the version it had on the path before', async () => {
		expect(await previewed({ 'wasm/v2': 'v2.1.0' })).toEqual([[wasm, 'Go module proxy', '2.1.0', '3.0.0']]);
	});

	test('a module with a release on its own path shows the version of its tag', async () => {
		expect(
			await previewed(
				{ 'wasm/v2': 'v2.1.0', 'wasm/v3': 'v3.0.0' },
				{ npm: '3.0.0', tags: ['wasm/v2.1.0', 'wasm/v3.0.0'], bump: 'patch' },
			),
		).toEqual([[wasm, 'Go module proxy', '3.0.0', '3.0.1']]);
	});

	test('a module that was never released shows no version', async () => {
		expect(await previewed({}, { bump: '3.0.0' })).toEqual([[wasm, 'Go module proxy', 'none', '3.0.0']]);
	});

	test('a companion module is listed when the release pushes a version tag', async () => {
		expect(await previewed({ 'wasm/v2': 'v2.1.0', 'cli/v2': 'v2.0.4' }, { prefix: 'widget-v' })).toEqual([
			[wasm, 'Go module proxy', '2.1.0', '3.0.0'],
			[cli, 'Go module proxy', '2.0.4', '3.0.0'],
		]);
	});
});

test('a major release of a stream with only a Go module previews the move and its version PR', async () => {
	world.network.serve('proxy.golang.org', () => Response.json({ Version: 'v2.1.0' }));
	const repository = widget(world.github);
	const configuration = editableConfiguration();
	const { release } = configuration.streams.main;
	const module = 'pkg:golang/github.com/octo/widget/go/v2';
	configuration.streams.main = {
		...configuration.streams.main,
		packages: [module],
		mustPublish: [module],
		versionSource: { kind: 'tags', prefix: 'go/v' },
		release: {
			...release,
			workflow: { ...release.workflow, publications: [module], refs: { phase: 'version', prefix: 'go/v' } },
		},
	};
	repository.refs.set('tags/go/v2.1.0', world.github.head(repository));
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({ ...configuration, managers: ['go', 'workflow'] }),
		'go/go.mod': 'module github.com/octo/widget/go/v2\n',
	}, 'Release only the Go module');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const preview = await run(['release', 'major', '-R', repository.name, '--dry-run', '--merge', 'squash']);
	expect([preview.exitCode, preview.stderr.join('')]).toEqual([0, '']);
	const output = preview.stdout.join('');
	expect(output).toContain('+module github.com/octo/widget/go/v3');
	expect(output).toContain(
		'The Go module github.com/octo/widget/go/v2 becomes github.com/octo/widget/go/v3. Its old path stays at its last release.',
	);
	expect(output).toContain('Version PR: ');
	expect(output).not.toContain('goes straight to');
});

test('inspect names the earlier module of a Go module that has no release on its new path', async () => {
	const repository = await moduleOnNewPath({ 'wasm/v2': 'v2.1.0' });
	const inspected = await run(['repositories', 'inspect', repository.name]);
	expect(inspected.exitCode).toBe(0);
	const output = inspected.stdout.join('');
	expect(output).toMatch(/github\.com\/octo\/widget\/wasm\/v3 +Go module proxy +2\.1\.0 +none +\S+ missing/);
	expect(output).toContain('Earlier module of github.com/octo/widget/wasm/v3: github.com/octo/widget/wasm/v2 2.1.0');
});

test('an already raised version with the cli start publishes once after one confirmation', async () => {
	const repository = await cliStarts();
	const head = world.github.push(repository, { 'package.json': npmManifest('widget', '1.0.1') }, 'Release 1.0.1');
	passChecks(repository, head.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	onReleasePoll(() => releaseWidget(repository));
	const prompts: string[] = [];
	const started = await app.execute(['release', '1.0.1', '--repository', repository.name], {
		isTTY: true,
		color: false,
		env: {},
		prompter: {
			promptOne: config => {
				prompts.push(config.message);
				return Promise.resolve({ answered: true, value: true });
			},
		},
	});
	expect([started.exitCode, started.stderr.join('')]).toEqual([0, '']);
	expect(prompts).toEqual(['Start and publish this release without further confirmation?']);
	const output = started.stdout.join('');
	expect(output).toContain('master already carries 1.0.1. Starting publishes it.');
	expect(output).toContain('Released 1.0.1 of octo/widget');
	expect(output).not.toContain('runs publish');
	expect(started.activity).toContainEqual({
		type: 'spinner:start',
		text: expect.stringContaining('Waiting for publication of'),
	});
	expect(prepareCalls()).toHaveLength(1);
	expect(world.github.dispatches.filter(dispatch => dispatch.file === 'publish.yml')).toHaveLength(1);
	const releasedRuns = (await releaseExecutions()).filter(execution => execution.version === '1.0.1');
	expect(releasedRuns.map(execution => [execution.state, execution.approvedBy])).toEqual([['succeeded', 'start']]);
});

test('release --force publishes over a failed check without asking', async () => {
	const repository = await cliStarts();
	const head = world.github.push(repository, { 'package.json': npmManifest('widget', '1.0.1') }, 'Release 1.0.1');
	repository.checks.set(head.sha, [{ name: 'test', status: 'completed', conclusion: 'cancelled', runId: 1 }]);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	onReleasePoll(() => releaseWidget(repository));
	const forced = await app.execute(['release', '1.0.1', '--repository', repository.name, '--force'], {
		isTTY: true,
		color: false,
		env: {},
		prompter: { promptOne: config => Promise.reject(new Error(`Unexpected prompt: ${config.message}`)) },
	});
	expect([forced.exitCode, forced.stderr.join('')]).toEqual([0, '']);
	const output = forced.stdout.join('');
	expect(output).toContain('Beepboop publishes without waiting on checks, the commit signature or package metadata.');
	expect(output).not.toContain('Failing checks or package metadata problems');
	expect(output).toContain('Released 1.0.1 of octo/widget');
	expect(prepareCalls().map(call => call.body)).toEqual([expect.objectContaining({ force: true })]);
	const releasedRuns = (await releaseExecutions()).filter(execution => execution.version === '1.0.1');
	expect(releasedRuns).toEqual([
		expect.objectContaining({ state: 'succeeded', started: expect.objectContaining({ force: true }) }),
	]);
});

test('release --force --json starts the release without asking', async () => {
	const repository = await cliStarts();
	const head = world.github.push(repository, { 'package.json': npmManifest('widget', '1.0.1') }, 'Release 1.0.1');
	passChecks(repository, head.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	const forced = await run(['release', '1.0.1', '--repository', repository.name, '--force', '--json']);
	expect(forced.exitCode).toBe(0);
	expect(JSON.parse(forced.stdout.join(''))).toHaveProperty('preparation.operation', 'release');
	expect(requests.find(call => call.path === '/api/releases/plan')?.body).toMatchObject({ force: true });
	expect(prepareCalls().map(call => call.body)).toEqual([expect.objectContaining({ force: true })]);
});

test('activity output stays out of piped output while the release is followed', async () => {
	const repository = await cliStarts();
	releaseRun(repository);
	const piped = await app.execute(['release', 'patch', '--repository', repository.name, '--yes'], {
		isTTY: false,
		env: {},
	});
	expect(piped.exitCode).toBe(0);
	for (const text of [...piped.stdout, ...piped.stderr]) {
		expect(text).not.toContain('Reading octo/widget');
		expect(text).not.toContain('Planning');
	}
});

test('without terminal input the release asks nothing, requires a version and starts after the preview', async () => {
	const repository = await seed();
	const headless = (args: string[], isTTY: boolean) =>
		app.execute(['release', ...args, '--repository', repository.name], { isTTY, color: false, env: {} });
	const missing = await headless([], false);
	expect(missing.exitCode).not.toBe(0);
	expect(missing.stderr.join('')).toContain('Choose a release version or bump');
	expect(missing.stderr.join('')).toContain('Pass patch, minor, major or a semantic version');
	expect(prepareCalls()).toHaveLength(0);
	spyOn(client, 'pause').mockImplementation(() => Effect.promise(() => world.wait(16_000)));
	const started = await headless(['patch'], true);
	expect([started.exitCode, started.stderr.join('')]).toEqual([0, '']);
	expect(started.stdout.join('')).toContain('Release octo/widget / main → 1.0.1');
	expect(prepareCalls()).toHaveLength(1);
});

test('terminal input with piped output still asks before the release starts', async () => {
	const repository = await seed();
	const prompts: string[] = [];
	const prompter: PromptEngine = {
		async promptOne(config) {
			prompts.push(config.message);
			return { answered: true, value: false };
		},
	};
	const piped = await app.execute(['release', 'patch', '--repository', repository.name], {
		prompter,
		isTTY: false,
		env: {},
	});
	expect([piped.exitCode, piped.stderr.join('')]).toEqual([0, '']);
	expect(prompts).toEqual(['Start and publish this release without further confirmation?']);
	expect(piped.stdout.join('')).toContain('Release start cancelled.');
	expect(prepareCalls()).toHaveLength(0);
});

test('without terminal input a cli start releases and approves its publication without asking', async () => {
	const repository = await cliStarts();
	releaseRun(repository);
	const started = await app.execute(['release', 'patch', '--repository', repository.name], { isTTY: false, env: {} });
	expect([started.exitCode, started.stderr.join('')]).toEqual([0, '']);
	expect(started.stdout.join('')).toContain('Released 1.0.1 of octo/widget');
	expect(prepareCalls()).toHaveLength(1);
	const releasedRuns = (await releaseExecutions()).filter(execution => execution.version === '1.0.1');
	expect(releasedRuns.map(execution => [execution.state, execution.approvedBy])).toEqual([['succeeded', 'start']]);
});

test('a release of a stream that publishes on merge starts anyway and asks to start it', async () => {
	const repository = await seed();
	const configuration = widgetStreams();
	configuration.streams.main = withMain(configuration, {
		prepare: { strategy: 'managed', versionLands: 'via-direct-commit' },
		release: { ...decodeSync(looseStruct({}), withMain(configuration, {}).release), publishWhen: 'version-pr-merged' },
	});
	world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Publish on merge');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const prompts: string[] = [];
	const declined = await app.execute(['release', 'patch', '--repository', repository.name], {
		isTTY: true,
		color: false,
		env: {},
		prompter: {
			promptOne: config => {
				prompts.push(config.message);
				return Promise.resolve({ answered: true, value: false });
			},
		},
	});
	expect([declined.exitCode, declined.stderr.join('')]).toEqual([0, '']);
	expect(plans.at(-1)?.starts).toBe(true);
	expect(prompts).toEqual(['Start and publish this release without further confirmation?']);
	expect(declined.stdout.join('')).not.toContain('This prepares 1.0.1');
	expect(declined.stdout.join('')).toContain('Release start cancelled.');
	expect(prepareCalls()).toHaveLength(0);
});

test('release output carries color and links in a terminal and the same text without them', async () => {
	const repository = await cliStarts();
	releaseRun(repository);
	const colored = await app.execute(['release', 'patch', '--repository', repository.name, '--yes'], {
		isTTY: true,
		color: true,
		env: {},
	});
	expect([colored.exitCode, colored.stderr.join('')]).toEqual([0, '']);
	const output = colored.stdout.join('');
	const run = dispatched(repository);
	expect(output).toContain(`\u001b]8;;https://github.com/octo/widget/actions/runs/${run.id}`);
	const text = output.replace(/(?<![0-9a-f])[0-9a-f]{12,64}(?![0-9a-f])/g, '<id>')
		.replaceAll(new RegExp(`\\b${run.id}\\b`, 'g'), '<run>');
	expect(text).toContain('\u001b[');
	expect(text).toMatchSnapshot('colored');
	expect(strip(text)).toContain('Release octo/widget / main → 1.0.1');
});

test('release shows the wait for checks and stops with the failing check', async () => {
	const repository = await cliStarts();
	onReleasePoll(
		async () => {
			repository.checks.set(world.github.head(repository), [
				{ name: 'test', status: 'in_progress', conclusion: null, runId: 1 },
			]);
			expect((await world.push(repository)).status).toBe(202);
			await world.wait(16_000);
		},
		async () => {
			repository.checks.set(world.github.head(repository), [
				{ name: 'test', status: 'completed', conclusion: 'failure', runId: 1 },
			]);
			await world.wait(16_000);
		},
	);
	const result = await run(['release', 'patch', '--repository', repository.name], [true, 'stop']);
	expect(result.exitCode).toBe(1);
	const head = world.github.head(repository);
	const waits = result.activity.flatMap(event => event.type === 'spinner:update' ? [strip(event.text)] : []);
	expect(waits).toContainEqual(
		expect.stringContaining(`Waiting for checks on ${head.slice(0, 12)} | Waiting for check test`),
	);
	expect(result.activity.map(event => event.type)).toContain('spinner:fail');
	expect(result.stderr.join('')).toBe('checks failed: test\n');
	expect(repository.runs).toEqual([]);
});

function stoppedThenPublished(
	repository: Repository,
	rerun: boolean,
	stop: (head: string) => void = head => {
		repository.checks.set(head, [{ name: 'test', status: 'completed', conclusion: 'failure', runId: 50 }]);
	},
	ci: 'completed' | 'in_progress' = 'completed',
) {
	onReleasePoll(
		async () => {
			const head = world.github.head(repository);
			stop(head);
			repository.runs.push({
				id: 50,
				path: '.github/workflows/ci.yml',
				event: 'push',
				headSha: head,
				headBranch: repository.defaultBranch,
				status: ci,
				conclusion: ci === 'completed' ? 'failure' : null,
				attempt: 1,
				title: 'CI',
				inputs: {},
			});
			expect((await world.push(repository)).status).toBe(202);
			await world.wait(16_000);
		},
		async () => {
			const ran = repository.runs.find(entry => entry.id === 50);
			if (ran) {
				ran.status = 'completed';
				ran.conclusion = rerun ? 'success' : 'failure';
			}
			if (rerun) passChecks(repository, world.github.head(repository));
			await world.wait(60_000);
		},
		() => releaseWidget(repository),
	);
}

test('release asks what next when the checks stop it, and releases without the check', async () => {
	const repository = await cliStarts();
	stoppedThenPublished(repository, false);
	const result = await run(['release', 'patch', '--repository', repository.name], [true, 'skip']);
	expect([result.exitCode, result.stderr.join('')]).toEqual([0, 'checks failed: test\n']);
	const output = result.stdout.join('');
	expect(output).toContain('This release ignores the checks that stopped it.');
	expect(output).toContain('Released 1.0.1 of octo/widget');
});

test('release --yes reruns the failed checks once and publishes once they pass', async () => {
	const repository = await cliStarts();
	stoppedThenPublished(repository, true);
	const result = await run(['release', 'patch', '--repository', repository.name, '--yes']);
	expect(result.exitCode).toBe(0);
	expect(result.stdout.join('')).toContain('Beepboop reruns the failed checks and publishes once they pass.');
	expect(repository.runs.find(entry => entry.id === 50)?.attempt).toBe(2);
});

test('release --yes stops when the rerun checks fail again', async () => {
	const repository = await cliStarts();
	stoppedThenPublished(repository, false);
	const result = await run(['release', 'patch', '--repository', repository.name, '--yes']);
	const [releaseExecution] = await releaseExecutions();
	expect([result.exitCode, result.stderr.join('')]).toEqual([
		1,
		`\
checks failed: test
checks failed: test
Choose with beepboop executions checks ${releaseExecution?.id} --choice rerun, skip or always
`,
	]);
	expect(repository.runs.find(entry => entry.id === 50)?.attempt).toBe(2);
});

test('release --yes leaves a stop without a failed check to the owner', async () => {
	const repository = await cliStarts();
	stoppedThenPublished(repository, false, head => {
		const commit = repository.commits.get(head);
		if (commit) commit.verified = false;
		passChecks(repository, head);
	});
	const result = await run(['release', 'patch', '--repository', repository.name, '--yes']);
	const [releaseExecution] = await releaseExecutions();
	expect([result.exitCode, result.stderr.join('')]).toEqual([
		1,
		`\
signature unverified
Choose with beepboop executions checks ${releaseExecution?.id} --choice rerun, skip or always
`,
	]);
});

test('release prints the refusal of a rerun while the failed check still runs, and the command to choose again', async () => {
	const repository = await cliStarts();
	stoppedThenPublished(repository, false, undefined, 'in_progress');
	const result = await run(['release', 'patch', '--repository', repository.name], [true, 'rerun']);
	const [releaseExecution] = await releaseExecutions();
	expect([result.exitCode, result.stderr.join('')]).toEqual([
		1,
		`\
checks failed: test
No finished check run failed, so none can rerun
Choose with beepboop executions checks ${releaseExecution?.id} --choice rerun, skip or always
`,
	]);
});

test('release without a terminal names the command that resolves the stopped checks', async () => {
	const repository = await cliStarts();
	stoppedThenPublished(repository, false);
	const result = await app.execute(['release', 'patch', '--repository', repository.name], { isTTY: false, env: {} });
	const [releaseExecution] = await releaseExecutions();
	expect([result.exitCode, result.stderr.join('')]).toEqual([
		1,
		`\
checks failed: test
Choose with beepboop executions checks ${releaseExecution?.id} --choice rerun, skip or always
`,
	]);
	const chosen = await run(['executions', 'checks', releaseExecution?.id ?? '', '--choice', 'always']);
	expect(chosen.exitCode).toBe(0);
	const short = releaseExecution?.id.slice(0, 12);
	expect(chosen.activity).toEqual([
		{ type: 'spinner:start', text: `Switching off the checks of ${short}` },
		{ type: 'spinner:succeed', text: `${short} is awaiting-approval` },
	]);
});

async function versionPrRepository(versionPrMerge?: 'squash') {
	const repository = await cliStarts();
	const configuration = JSON.parse(world.github.file(repository, '.github/beepboop.json') ?? '{}');
	configuration.streams.main.prepare = { strategy: 'managed', versionLands: 'via-version-pr', versionPrMerge };
	world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Bump through a PR');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	return repository;
}

test('release follows an auto-merged version PR through publication on the squash commit', async () => {
	const repository = await versionPrRepository();
	repository.allowAutoMerge = true;
	releaseRun(repository, () => {
		const [pull] = repository.pulls;
		if (!pull) throw new Error('No version PR');
		expect(pull.autoMerge).toBe('SQUASH');
		world.github.merge(repository, pull.number, 'squash');
	});
	const result = await run(['release', 'patch', '--repository', repository.name, '--yes', '--auto', '--force']);
	expect([result.exitCode, result.stderr.join('')]).toEqual([0, '']);
	const output = result.stdout.join('');
	expect(output).toContain(`https://github.com/octo/widget/pull/${repository.pulls[0]?.number}`);
	expect(output).toContain('Released 1.0.1 of octo/widget');
	expect(output).toContain('Publications');
	const rows = await Effect.runPromise(client.call(routes.executionsList, {}));
	const preparation = rows.find(row => row.operation === 'prepare');
	expect(preparation?.preparationResult?.head).not.toBe(world.github.head(repository));
	expect(rows.find(row => row.operation === 'release')).toMatchObject({
		sourceSha: world.github.head(repository),
		started: { preparationId: preparation?.id },
		state: 'succeeded',
	});
});

test('release reports why GitHub refused auto-merge instead of waiting for publication', async () => {
	const repository = await versionPrRepository('squash');
	spyOn(client, 'pause').mockImplementation(() => Effect.promise(() => world.wait(16_000)));
	const result = await run(['release', 'patch', '--repository', repository.name, '--yes']);
	expect(result.exitCode).toBe(1);
	expect(result.stderr.join('')).toContain('could not turn on squash auto-merge');
	expect(repository.runs).toEqual([]);
});

test('release links the version PR of a started release and stops following for the merge', async () => {
	const repository = await versionPrRepository();
	spyOn(client, 'pause').mockImplementation(() => Effect.promise(() => world.wait(16_000)));
	const result = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(result.exitCode).toBe(0);
	expect(result.activity).toContainEqual({
		type: 'spinner:succeed',
		text: expect.stringContaining(`\u001b]8;;https://github.com/octo/widget/pull/${repository.pulls[0]?.number}`),
	});
	expect(result.stdout.join('')).toContain('Merging the version PR publishes the release, and nothing asks again.');
	const executions = await Effect.runPromise(client.call(routes.executionsList, {}));
	expect(executions.flatMap(execution => execution.preparationResult ?? [])).toEqual([
		{
			kind: 'via-version-pr',
			url: `https://github.com/octo/widget/pull/${repository.pulls[0]?.number}`,
			head: expect.any(String),
		},
	]);
});

test('release stops with the reason when the version bump fails', async () => {
	const repository = await cliStarts();
	repository.protectedBranches.add(repository.defaultBranch);
	spyOn(client, 'pause').mockImplementation(() => Effect.promise(() => world.wait(16_000)));
	const result = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(result.exitCode).toBe(1);
	expect(result.activity.map(event => event.type)).toContain('spinner:fail');
	expect(result.stderr.join('')).toContain('Version preparation stopped: GitHub refused the version commit on master');
	const piped = await app.execute(['release', 'patch', '--repository', repository.name, '--yes'], {
		isTTY: false,
		env: {},
	});
	expect(piped.exitCode).toBe(1);
	expect(piped.stderr.join('')).toContain('Version preparation stopped: GitHub refused the version commit on master');
});

test('release reports a failed release run with its link', async () => {
	const repository = await cliStarts();
	onReleasePoll(
		() => checkedPush(repository),
		() => beginWidget(repository),
		() => completeRun(repository, 'failure'),
	);
	const result = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(result.exitCode).toBe(1);
	expect(result.activity).toContainEqual(
		expect.objectContaining({
			type: 'spinner:update',
			text: expect.stringContaining('Awaiting publication reports for widget'),
		}),
	);
	expect(result.activity).toContainEqual({ type: 'spinner:fail', text: 'GitHub workflow failed' });
	expect(result.stderr.join('')).toBe('GitHub workflow failed\n');
	expect(strip(result.stdout.join(''))).toContain(`GitHub workflow run ${repository.runs.at(-1)?.id}`);
	expect(result.stdout.join('')).toContain(
		`\u001b]8;;https://github.com/octo/widget/actions/runs/${repository.runs.at(-1)?.id}`,
	);
});

async function binaryStarts() {
	const repository = await cliStarts();
	const configuration = JSON.parse(world.github.file(repository, '.github/beepboop.json') ?? '{}');
	configuration.streams.main.release.workflow.publications = ['pkg:npm/widget', 'github-release:octo/widget'];
	configuration.streams.main.release.workflow.setup = {
		binaries: {
			builds: [{ toolchain: 'cargo', name: 'widget', manifest: 'Cargo.toml' }],
			targets: ['linux-amd64', 'darwin-arm64'],
		},
	};
	const head = world.github.push(
		repository,
		{ '.github/beepboop.json': JSON.stringify(configuration) },
		'Build release binaries',
	);
	passChecks(repository, head.sha);
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	return repository;
}

test('binary progress preserves waiting and cancelled GitHub states through the API and CLI', async () => {
	const repository = await binaryStarts();
	const name = 'Build widget (aarch64-apple-darwin)';
	onReleasePoll(
		() => checkedPush(repository),
		async () => {
			const workflow = await beginWidget(repository);
			const id = defined(workflow.inputs.beepboop_execution_id);
			for (const status of ['queued', 'requested', 'pending', 'waiting', 'in_progress']) {
				workflow.jobs = [{ name, status, conclusion: null }];
				const progress = await Effect.runPromise(client.call(routes.executionsBinaries, { id }));
				expect(progress.legs.find(leg => leg.job === name)).toMatchObject({
					state: status === 'in_progress' ? 'running' : 'waiting',
					status,
					conclusion: null,
				});
			}
			const legacyState = mutableArray(
				mutableStruct({ state: Schema.Literals(['waiting', 'running', 'succeeded', 'failed', 'skipped']) }),
			);
			for (const conclusion of [
				'success',
				'failure',
				'cancelled',
				'skipped',
				'neutral',
				'timed_out',
				'action_required',
				'startup_failure',
				'stale',
				'future_conclusion',
				null,
			]) {
				workflow.jobs = [{ name, status: 'completed', conclusion }];
				const progress = await Effect.runPromise(client.call(routes.executionsBinaries, { id }));
				expect(safeDecode(legacyState, progress.legs).success).toBe(true);
			}
			workflow.jobs = [{ name, status: 'future_status', conclusion: null }];
			const unknown = await Effect.runPromise(client.call(routes.executionsBinaries, { id }));
			expect(unknown.legs.find(leg => leg.job === name)).toMatchObject({ state: 'waiting', kind: 'unknown' });
			workflow.jobs = [
				{ name, status: 'completed', conclusion: 'cancelled', runner_id: 7, steps: [{}] },
				{ name: 'Build widget (x86_64-unknown-linux-gnu)', status: 'completed', conclusion: 'success' },
			];
			const progress = await Effect.runPromise(client.call(routes.executionsBinaries, { id }));
			expect(progress.legs.find(leg => leg.job === name)).toMatchObject({
				state: 'failed',
				kind: 'cancelled',
				status: 'completed',
				conclusion: 'cancelled',
			});
		},
		() => completeRun(repository, 'failure'),
	);
	const result = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(result.exitCode).not.toBe(0);
	expect(result.stderr.join('')).toContain('GitHub workflow failed');
	expect(result.stdout.join('')).toContain('cancelled');
	expect(result.activity).toContainEqual({
		type: 'spinner:fail',
		text: expect.stringContaining('Builds 2/2 | 1 failed'),
	});
});

test.each([false, true])('release follows each binary build leg and asset upload (legacy server: %s)', async legacy => {
	const repository = await binaryStarts();
	if (legacy) {
		world.network.serve(new URL(origin).host, async request => {
			const response = await world.handle(request);
			if (new URL(request.url).pathname !== routes.executionsBinaries.path || !response.ok) return response;
			const progress = decodeSync(binaryProgress, await response.json());
			for (const leg of progress.legs) {
				delete leg.kind;
				delete leg.status;
				delete leg.conclusion;
			}
			return Response.json(progress);
		});
	}

	const legs = ['Build widget (x86_64-unknown-linux-gnu)', 'Build widget (aarch64-apple-darwin)'];
	const assets = ['widget-x86_64-unknown-linux-gnu', 'widget-aarch64-apple-darwin'];
	onReleasePoll(
		() => checkedPush(repository),
		async () => {
			const run = await beginWidget(repository);
			run.jobs = [
				{ name: legs[0] ?? '', status: 'completed', conclusion: 'success' },
				{ name: legs[1] ?? '', status: 'in_progress', conclusion: null },
			];
		},
		async () => {
			const run = dispatched(repository);
			run.jobs = legs.map(name => ({ name, status: 'completed', conclusion: 'success' }));
		},
		async () => {
			await reportWidget(repository);
			const draft = repository.releases.find(release => release.draft);
			if (!draft) throw new Error('The release has no draft');
			draft.assets = [assets[0] ?? ''];
		},
		async () => {
			const run = dispatched(repository);
			const draft = repository.releases.find(release => release.draft);
			if (!draft) throw new Error('The release has no draft');
			draft.assets = [...assets];
			world.github.recordTag(repository, 'v1.0.1', 'a'.repeat(40), world.github.head(repository), true);
			await runAction(world, 'publish-release', runIdentity(repository, run, 'publish.yml'), {
				EXECUTION_ID: run.inputs.beepboop_execution_id ?? '',
			});
			await completeRun(repository, 'success');
		},
	);
	const result = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(result.stderr).toEqual([]);

	const progress = result.activity.flatMap(event => event.type === 'spinner:update' ? [event.text] : []);
	expect(progress).toEqual(expect.arrayContaining([
		expect.stringContaining('Builds 1/2'),
		expect.stringContaining('Builds 2/2'),
		expect.stringContaining('Assets uploaded 0/2'),
		expect.stringContaining('Assets uploaded 1/2'),
	]));
	const output = result.stdout.join('');
	expect(output).toContain(
		'binary  target        build        asset                            upload    \n'
			+ '------  ------------  -----------  -------------------------------  ----------\n'
			+ 'widget  linux-amd64   ✔ succeeded  widget-x86_64-unknown-linux-gnu  ✔ uploaded\n'
			+ 'widget  darwin-arm64  ✔ succeeded  widget-aarch64-apple-darwin      ✔ uploaded\n',
	);
	expect(strip(output)).toContain('GitHub release v1.0.1');
	expect(output).toContain('\u001b]8;;https://github.com/octo/widget/releases/tag/v1.0.1');
	expect(result.exitCode).toBe(0);
});

test('a failed build leg shows in the binary progress and the binaries table', async () => {
	const repository = await binaryStarts();
	onReleasePoll(
		() => checkedPush(repository),
		async () => {
			const run = await beginWidget(repository);
			run.jobs = [
				{ name: 'Build widget (x86_64-unknown-linux-gnu)', status: 'queued', conclusion: null },
				{ name: 'Build widget (aarch64-apple-darwin)', status: 'in_progress', conclusion: null },
			];
		},
		async () => {
			const run = dispatched(repository);
			run.jobs = [
				{ name: 'Build widget (x86_64-unknown-linux-gnu)', status: 'completed', conclusion: 'cancelled' },
				{ name: 'Build widget (aarch64-apple-darwin)', status: 'completed', conclusion: 'failure' },
			];
			await completeRun(repository, 'failure');
		},
	);
	const result = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(result.exitCode).toBe(1);

	expect(result.activity).toContainEqual({
		type: 'spinner:fail',
		text: expect.stringContaining('Builds 2/2 | 2 failed'),
	});
	expect(result.stderr.join('')).toContain(
		'GitHub workflow failed: Build widget (x86_64-unknown-linux-gnu) (cancelled), Build widget (aarch64-apple-darwin) (failed)',
	);
	const output = result.stdout.join('');
	expect(output).toContain('widget  linux-amd64   ✖ cancelled');
	expect(output).toContain('widget  darwin-arm64  ✖ failed');
});

async function publishBuiltWidget(repository: Repository) {
	dispatched(repository).jobs = [
		{ name: 'Build widget (x86_64-unknown-linux-gnu)', status: 'completed', conclusion: 'success' },
		{ name: 'Build widget (aarch64-apple-darwin)', status: 'completed', conclusion: 'success' },
	];
	await beginWidget(repository);
	await reportWidget(repository);
}

async function publishedAfterFailedRun(refs: boolean, conclusion: 'failure' | 'cancelled' = 'failure') {
	const stopped = conclusion === 'failure' ? 'failed' : 'cancelled';
	const repository = await binaryStarts();
	if (refs) {
		const configuration = JSON.parse(world.github.file(repository, '.github/beepboop.json') ?? '{}');
		configuration.streams.main.release.workflow.refs = { phase: 'version', prefix: 'v' };
		const head = world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Tag it');
		passChecks(repository, head.sha);
		await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	}
	onReleasePoll(
		() => checkedPush(repository),
		() => publishBuiltWidget(repository),
		() => completeRun(repository, conclusion),
	);
	const result = await run(['release', 'patch', '--repository', repository.name], [true]);
	expect(result.exitCode).toBe(1);
	const releaseExecution = async () => {
		const [found] = (await releaseExecutions()).filter(execution => execution.version === '1.0.1');
		if (!found) throw new Error('The release has no release run');
		return found;
	};
	expect((await releaseExecution()).state).toBe(stopped);
	const draft = repository.releases.find(release => release.draft);
	if (!draft) throw new Error('The release has no draft');
	draft.assets = ['widget-x86_64-unknown-linux-gnu', 'widget-aarch64-apple-darwin'];
	expect((await world.releasePublished(repository, 'v1.0.1')).status).toBe(202);
	await world.wait(16_000);
	expect((await releaseExecution()).state).toBe(stopped);
	world.github.recordTag(repository, 'v1.0.1', 'a'.repeat(40), world.github.head(repository), true);
	expect((await world.releasePublished(repository, 'v1.0.1')).status).toBe(202);
	await world.wait(16_000);
	expect((await releaseExecution()).state).toBe(stopped);
	draft.draft = false;
	expect((await world.releasePublished(repository, 'v9.9.9')).status).toBe(202);
	await world.wait(16_000);
	expect((await releaseExecution()).state).toBe(stopped);
	expect((await world.releasePublished(repository, 'v1.0.1')).status).toBe(202);
	await world.wait(16_000);
	const settled = await releaseExecution();
	expect([settled.state, settled.reason]).toEqual(['succeeded', conclusion === 'failure' ? runFailedNote : undefined]);
	return decodeSync(
		mutableArray(looseStruct({ id: Schema.String, outcome: Schema.String })),
		settled.publications,
	).map(publication => [publication.id, publication.outcome]).sort();
}

test('a release published after its run failed settles the failed operation', async () => {
	expect(await publishedAfterFailedRun(false)).toEqual([
		['pkg:github/octo/widget', 'succeeded'],
		['pkg:npm/widget', 'succeeded'],
	]);
});

test('a release published after its run was cancelled settles the cancelled operation', async () => {
	expect(await publishedAfterFailedRun(false, 'cancelled')).toEqual([
		['pkg:github/octo/widget', 'succeeded'],
		['pkg:npm/widget', 'succeeded'],
	]);
});

test('a release published after its run failed also records the tags the operation had to push', async () => {
	expect(await publishedAfterFailedRun(true)).toEqual([
		['pkg:github/octo/widget', 'succeeded'],
		['pkg:npm/widget', 'succeeded'],
		['refs:release', 'succeeded'],
	]);
});

async function publishedBeforeFailedRun(readable: boolean) {
	const repository = await binaryStarts();
	onReleasePoll(
		() => checkedPush(repository),
		() => publishBuiltWidget(repository),
		async () => {
			const draft = repository.releases.find(release => release.draft);
			if (!draft) throw new Error('The release has no draft');
			draft.assets = ['widget-x86_64-unknown-linux-gnu', 'widget-aarch64-apple-darwin'];
			draft.draft = false;
			world.github.recordTag(repository, 'v1.0.1', 'a'.repeat(40), world.github.head(repository), true);
			expect((await world.releasePublished(repository, 'v1.0.1')).status).toBe(202);
			await world.wait(16_000);
			if (!readable) {
				world.network.serve('api.github.com', request =>
					new URL(request.url).pathname === '/graphql'
						? new Response(null, { status: 500 })
						: world.github.handle(request));
			}
			await completeRun(repository, 'failure');
			world.network.serve('api.github.com', request => world.github.handle(request));
		},
	);
	await run(['release', 'patch', '--repository', repository.name], [true]);
	const [releaseExecution] = (await releaseExecutions()).filter(execution => execution.version === '1.0.1');
	return [releaseExecution?.state, releaseExecution?.reason];
}

test('a release published before Beepboop sees its failed run settles when the run ends', async () => {
	expect(await publishedBeforeFailedRun(true)).toEqual(['succeeded', runFailedNote]);
});

test('a failed run stays failed and logs the release check when GitHub cannot list the tags', async () => {
	const logged = loggedErrors();
	expect((await publishedBeforeFailedRun(false))[0]).toBe('failed');
	expect(logged.events()).toContainEqual(expect.objectContaining({
		event: 'execution.recheck-failed',
		executionId: expect.any(String),
		error: expect.any(String),
	}));
});

test('--auto, --no-auto and --merge send this release its version PR merge', async () => {
	const repository = await seed();
	const previewed = async (...flags: string[]) => {
		const result = await run(['release', 'patch', '--repository', repository.name, '--json', ...flags]);
		expect(result.exitCode).toBe(0);
		return decodeSync(looseStruct({}), JSON.parse(result.stdout.join(''))).versionPrMerge;
	};
	expect(await previewed()).toBeUndefined();
	expect(await previewed('--auto')).toBe('squash');
	expect(await previewed('--merge', 'rebase')).toBe('rebase');
	expect(await previewed('--auto', '--merge', 'merge')).toBe('merge');
	expect(await previewed('--no-auto')).toBe('manual');
	const configuration = widgetStreams();
	configuration.streams.main = withMain(configuration, { prepare: { strategy: 'managed', versionPrMerge: 'merge' } });
	world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Merge version PRs');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	expect(await previewed('--auto')).toBe('merge');
	const preview = await run(['release', 'patch', '--repository', repository.name, '--merge', 'rebase', '--dry-run']);
	expect(preview.stdout.join('')).toContain('Version PR: Beepboop turns on GitHub auto-merge, and GitHub rebases');
	expect(prepareCalls()).toHaveLength(0);
	const prepared = await run([
		'release',
		'patch',
		'--repository',
		repository.name,
		'--json',
		'--yes',
		'--merge',
		'rebase',
	]);
	expect(prepared.exitCode).toBe(0);
	expect(prepareCalls().map(call => decodeSync(looseStruct({}), call.body).versionPrMerge)).toEqual(['rebase']);
	const changed = await run(['release', 'patch', '--repository', repository.name, '--json', '--yes', '--no-auto']);
	expect(changed.exitCode).not.toBe(0);
	expect(changed.stdout.join('')).toContain('already being prepared with versionPrMerge rebase');
});

test('--no-auto with --merge, or any merge flag on a release without a version PR, prepares nothing', async () => {
	const repository = await seed();
	const refused = async (code: string, ...flags: string[]) => {
		const result = await run(['release', 'patch', '--repository', repository.name, '--json', '--yes', ...flags]);
		expect(result.exitCode).not.toBe(0);
		expect(result.stdout.join('')).toContain(code);
	};
	await refused('INVALID_FLAGS', '--no-auto', '--merge', 'squash');
	const configuration = widgetStreams();
	configuration.streams.main = withMain(configuration, {
		prepare: { strategy: 'managed', versionLands: 'via-direct-commit' },
	});
	world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Commit version bumps');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	await refused('NO_VERSION_PR', '--auto');
	await refused('NO_VERSION_PR', '--no-auto');
	expect(prepareCalls()).toHaveLength(0);
});

test('merge flags refuse a release that prepares in its own workflow or already carries its version', async () => {
	const { repository } = await delegated();
	const workflow = await run(['release', '1.2.4', '--repository', repository.name, '--json', '--yes', '--auto']);
	expect(workflow.exitCode).not.toBe(0);
	expect(workflow.stdout.join('')).toContain('NO_VERSION_PR');
	const configuration = widgetStreams();
	configuration.streams.main = withMain(configuration, {
		prepare: { strategy: 'managed' },
		credentials: [],
	});
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(configuration),
		'package.json': npmManifest('widget', '1.2.4'),
	}, 'Raise the version and start from the CLI');
	await Effect.runPromise(client.call(routes.repositoriesDiscover, { repository: repository.name }));
	const raised = await run([
		'release',
		'1.2.4',
		'--repository',
		repository.name,
		'--json',
		'--yes',
		'--merge',
		'squash',
	]);
	expect(raised.exitCode).not.toBe(0);
	expect(raised.stdout.join('')).toContain('NO_VERSION_PR');
	expect(prepareCalls()).toHaveLength(0);
});
