import { expect, test } from 'bun:test';
import type { CheckRun, Run } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { only } from '@root/test/support/releases.ts';
import {
	editableConfiguration,
	npmManifest,
	passChecks,
	runWorkflow,
	widget,
} from '@root/test/support/repositories.ts';
import { streamName } from '@root/test/support/streams.ts';
import type { World } from '@root/test/support/world.ts';
import { adminSubject, eachWorld } from '@root/test/support/world.ts';
import type { GateView } from '@/contract/views.ts';
import { streamGates } from '@/contract/views.ts';
import type { ExecutionState } from '@/domain/execution-states.ts';
import { gatedRelease } from '@/domain/release-gates.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';

let world: World;
eachWorld(instance => {
	world = instance;
});

const list = '/api/repositories/gates';
const skip = `${list}/skip`;
const restore = `${list}/restore`;
const clear = { pending: [], failed: [], blocked: [] };
const admin = { kind: 'admin', subject: adminSubject } as const;

function targets(action: string) {
	return world.db.sqlite.query<{ target: string }, [string]>('SELECT target FROM audit WHERE action=? ORDER BY rowid')
		.all(action).map(row => row.target);
}

async function project(policy: 'manual' | 'automatic') {
	const repository = widget(world.github, { configured: false });
	const config = editableConfiguration();
	config.streams.main.credentials = [];
	if (policy === 'automatic') config.streams.main.release.publishWhen = 'version-commit-pushed';
	const head = world.github.push(repository, { '.github/beepboop.json': JSON.stringify(config) }, 'Set release policy');
	passChecks(repository, head.sha);
	world.npm.publish('widget', '1.0.0');
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const stream = { repositoryId: repository.id, stream: defaultStreamName };
	const view = async () => decodeSync(streamGates, (await api(list, stream)).body);
	const version = (files: Record<string, string> = {}) =>
		world.github.push(repository, {
			'package.json': npmManifest('widget', '1.1.0'),
			...files,
		}, 'Version 1.1.0');
	async function push() {
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(16_000);
		const execution = await only(api, 'release');
		expect(execution.state).toBe('awaiting-approval');
		expect(world.github.dispatches).toBeEmpty();
		const { id, sourceSha } = execution;
		return {
			execution,
			readiness: async () => (await api('/api/executions/approval-readiness', { id })).body,
			publish: (options: { queue?: boolean; force?: boolean } = {}) =>
				api('/api/executions/publish', { id, sourceSha, ...options }),
		};
	}
	return { repository, api, stream, view, version, push };
}

async function pendingDeployment(policy: 'manual' | 'automatic', name?: string) {
	const app = await project(policy);
	const path = '.github/workflows/site.yml';
	const commit = app.version({ [path]: (name ? `name: ${name}\n` : '') + runWorkflow('push', 'npm run deploy') });
	const run: Run = {
		id: 29,
		workflowId: 7,
		...(name ? { name } : {}),
		path,
		headSha: commit.sha,
		headBranch: app.repository.defaultBranch,
		event: 'push',
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: commit.message,
		inputs: {},
	};
	const job: CheckRun = { name: 'publish', status: 'in_progress', conclusion: null, runId: run.id };
	const checks = [job];
	app.repository.runs.push(run);
	app.repository.checks.set(commit.sha, checks);
	const complete = async (conclusion: 'success' | 'failure') => {
		for (const item of [job, run]) {
			item.status = 'completed';
			item.conclusion = conclusion;
		}
		await world.wait(60_000);
	};
	return { ...app, ...await app.push(), run, checks, complete };
}

test.each(['manual', 'automatic'] as const)('%s publishing after the deployment check passes', async policy => {
	const manual = policy === 'manual';
	const { execution, api, readiness, publish, complete } = await pendingDeployment(policy, manual ? undefined : 'Site');
	const { id } = execution;
	const pending = [{
		message: `Waiting for check ${manual ? 'site.yml' : 'Site'} / publish`,
		checkName: 'publish',
		runId: 29,
		checkSource: 'workflow:7',
	}];
	const card = (await api('/api/executions/get', { id })).body;
	expect(card).toMatchObject({ state: 'awaiting-approval', workflowFile: 'publish.yml' });
	expect(card).not.toHaveProperty('runId');
	expect(await readiness()).toEqual({ ...clear, pending });
	if (manual) expect((await publish()).status).toBe(422);
	await complete('success');
	if (manual) {
		expect(world.github.dispatches).toBeEmpty();
		expect(await readiness()).toEqual(clear);
		expect((await publish()).body).toMatchObject({ state: 'ready' });
	} else {
		expect(world.github.dispatches).toMatchObject([{ file: 'publish.yml', inputs: { beepboop_execution_id: id } }]);
		expect((await only(api, 'release')).waitedChecks).toEqual(pending);
		expect(await readiness()).toEqual({
			...clear,
			stale: true,
			blocked: ['This release is not waiting for you to publish it'],
		});
	}
});

test('a failed deployment revokes queued approval even with another publish job pending', async () => {
	const { execution: { id, sourceSha }, api, checks, publish, readiness, complete } = await pendingDeployment(
		'manual',
		'Site',
	);
	const queue = () => publish({ queue: true });
	expect((await queue()).body).toMatchObject({ state: 'awaiting-approval', approvalRequest: { sourceSha } });
	checks.push(
		{ name: 'publish', status: 'in_progress', conclusion: null, runId: 30 },
		{ name: 'Coverage', status: 'in_progress', conclusion: null, id: 50 },
	);
	await complete('failure');
	const card = (await api('/api/executions/get', { id })).body;
	expect(card).toMatchObject({ state: 'awaiting-approval' });
	expect(card).not.toHaveProperty('approvalRequest');
	expect(await readiness()).toEqual({
		pending: [
			{ message: 'Waiting for check publish' },
			{ message: 'Waiting for check Coverage', checkName: 'Coverage', checkSource: 'check:50' },
		],
		failed: [{ message: 'Check failed: Site / publish', runId: 29 }],
		blocked: [],
	});
	expect((await queue()).status).toBe(422);
	expect(world.github.dispatches).toBeEmpty();
	expect((await publish({ force: true })).body).toMatchObject({ state: 'ready' });
	expect(targets('execution.publish')).toEqual([
		`${id}:${sourceSha} overriding: checks failed: publish; publish, Coverage running`,
	]);
});

test('a gate change must still identify the exact commit and one workflow', async () => {
	const { stream, view, api, run, checks, execution } = await pendingDeployment('manual');
	const gate = { kind: 'check', name: 'publish' };
	const change = async (path: string, commit = execution.sourceSha) =>
		(await api(path, { ...stream, gate, expectedCheck: { commit, source: 'workflow:7' } })).status;
	const jobs = async () => (await view()).gates.filter(entry => entry.gate.kind === 'check');
	expect(await jobs()).toMatchObject([{ checkSource: 'workflow:7' }]);
	expect(await change(skip, 'd'.repeat(40))).toBe(409);
	checks.push({ name: 'publish', status: 'completed', conclusion: 'success', runId: 30 });
	const ambiguous = await jobs();
	expect(ambiguous).toHaveLength(1);
	expect(ambiguous[0]).not.toHaveProperty('checkSource');
	expect(await change(skip)).toBe(409);
	checks.pop();
	for (const [path, action] of [[skip, 'stream.gate.skip'], [restore, 'stream.gate.restore']] as const) {
		run.workflowId = 8;
		expect(await change(path)).toBe(409);
		expect(targets(action)).toBeEmpty();
		run.workflowId = 7;
		expect(await change(path)).toBe(200);
		expect(targets(action)).toEqual(['octo/widget:main:check publish']);
	}
});

function rejectStatus(commit: string) {
	world.network.serve('api.github.com', request =>
		new URL(request.url).pathname.endsWith(`/commits/${commit}/status`)
			? Response.json({ state: 'failure', total_count: 1, statuses: [] })
			: world.github.handle(request));
}

test.each(
	[
		['status', 'commit status failure', 'commit status failure'],
		['metadata', 'metadata incomplete: widget (package.json) lacks license', 'package metadata incomplete'],
		['check', 'checks failed: test', 'check test failure'],
		['signature', 'signature unverified', 'commit signature unverified'],
	] as const,
)(
	'skipping the failed %s gate resumes automatic publication and records who skipped it',
	async (kind, reason, note) => {
		const { api, repository, version, push, stream } = await project('automatic');
		const commit = version(
			kind === 'metadata' ? { 'package.json': npmManifest('widget', '1.1.0', { license: undefined }) } : {},
		);
		passChecks(repository, commit.sha);
		if (kind === 'signature') commit.verified = false;
		if (kind === 'status') rejectStatus(commit.sha);
		if (kind === 'check') {
			repository.checks.set(commit.sha, [{ name: 'test', status: 'completed', conclusion: 'failure', runId: 1 }]);
		}
		const { execution } = await push();
		expect(execution.reason).toBe(reason);
		const gate = kind === 'check' ? { kind, name: 'test' } : { kind };
		const response = await api(skip, { ...stream, gate });
		expect(decodeSync(streamGates, response.body).gates).toContainEqual(expect.objectContaining({
			gate,
			skipped: { actor: admin, at: expect.any(Number) },
		}));
		await world.wait(16_000);
		expect((await only(api, 'release')).reason).toBeUndefined();
		expect(world.github.dispatches.map(d => d.inputs.beepboop_execution_id)).toEqual([execution.id]);
		expect(targets('execution.publish')).toEqual([
			`${execution.id}:${commit.sha}:push skipping: ${note}, skipped by ${adminSubject}`,
		]);
	},
);

test('approval counts duplicate checks once and reports only skipped gates present on the commit', async () => {
	const { repository, version, api, stream, push, view } = await project('manual');
	const { sha } = version();
	const lint = { kind: 'check', name: 'lint' } as const;
	const status = { kind: 'status' } as const;
	const absent = { kind: 'check', name: 'deploy' } as const;
	repository.checks.set(sha, [
		{ name: 'test', status: 'completed', conclusion: 'success', runId: 1 },
		{ name: 'lint', status: 'completed', conclusion: 'cancelled', runId: 1 },
		{ name: 'lint', status: 'completed', conclusion: 'failure', runId: 2 },
	]);
	rejectStatus(sha);
	const { execution, publish, readiness } = await push();
	const failed: GateView = { gate: lint, state: 'failed', fact: 'cancelled' };
	const rows: GateView[] = [
		{ gate: { kind: 'signature' }, state: 'passed', fact: 'verified' },
		{ gate: { kind: 'check', name: 'test' }, state: 'passed', fact: 'success' },
		failed,
		{ gate: status, state: 'failed', fact: 'failure' },
		{ gate: { kind: 'metadata' }, state: 'passed', fact: 'complete' },
	];
	expect(await view()).toEqual({ stream: defaultStreamName, commit: sha, version: '1.1.0', gates: rows });
	for (const gate of [lint, status, absent]) expect((await api(skip, { ...stream, gate })).status).toBe(200);
	const skipped = { actor: admin, at: expect.any(Number) };
	expect((await view()).gates).toEqual([
		...rows.map(row => row.state === 'failed' ? { ...row, skipped } : row),
		{ gate: absent, state: 'absent', fact: 'not on this commit', skipped },
	]);
	expect(await readiness()).toEqual(clear);
	expect((await publish()).status).toBe(200);
	expect(targets('execution.publish')).toEqual([
		`${execution.id}:${sha} skipping: check lint cancelled, skipped by ${adminSubject}; commit status failure, skipped by ${adminSubject}`,
	]);
	expect(targets('stream.gate.skip')).toEqual([
		'octo/widget:main:check lint',
		'octo/widget:main:commit status',
		'octo/widget:main:check deploy',
	]);
	const restored = await api(restore, { ...stream, gate: lint });
	expect(decodeSync(streamGates, restored.body).gates).toContainEqual(failed);
	const log = loggedErrors();
	expect((await api(skip, { ...stream, gate: status, skip: false })).status).toBe(200);
	expect(log.events()).toContainEqual(
		expect.objectContaining({ event: 'route.deprecated', path: skip, field: 'skip', replacement: restore }),
	);
	expect(targets('stream.gate.restore')).toEqual(['octo/widget:main:check lint', 'octo/widget:main:commit status']);
});

test('before any release the gate list uses the discovered commit and validates the stream on every route', async () => {
	const { repository, view, stream, api } = await project('manual');
	const commit = world.github.head(repository);
	repository.checks.set(
		commit,
		['success', 'failure'].map((conclusion, runId) => ({
			name: 'test',
			status: 'completed',
			conclusion,
			runId: runId + 1,
		})),
	);
	expect(await view()).toEqual({
		stream: defaultStreamName,
		commit,
		gates: [
			{ gate: { kind: 'signature' }, state: 'passed', fact: 'verified' },
			{ gate: { kind: 'check', name: 'test' }, state: 'failed', fact: 'failure' },
			{ gate: { kind: 'metadata' }, state: 'passed', fact: 'complete' },
		],
	});
	for (const path of [list, skip, restore]) {
		for (const [name, code] of [['nightly', 404], ['Invalid name', 400]] as const) {
			expect((await api(path, { ...stream, stream: name, gate: { kind: 'signature' } })).status).toBe(code);
		}
	}
	expect(targets('stream.gate.skip')).toBeEmpty();
	expect(targets('stream.gate.restore')).toBeEmpty();
});

test.each(
	[
		['awaiting-approval', 'succeeded', 1],
		['blocked', 'pending', 2],
		['succeeded', 'failed', 2],
		['failed', 'succeeded', undefined],
		['failed', 'cancelled', undefined],
	] as const,
)('the release gates for %s followed by %s select revision %s', (first, next, expected) => {
	const release = (state: ExecutionState, createdAt: number, stream = defaultStreamName) => ({
		state,
		createdAt,
		stream,
		operation: 'release',
	});
	const candidates = [release(next, 2), release('blocked', 3, streamName('cli')), release(first, 1)];
	expect(gatedRelease(candidates, defaultStreamName)?.createdAt).toBe(expected);
});
