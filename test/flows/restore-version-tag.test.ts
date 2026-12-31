import { describe, expect, test } from 'bun:test';
import { begin, runAction, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { operationOf } from '@root/test/support/execution-ids.ts';
import type { Repository, Run } from '@root/test/support/github.ts';
import { bearer, field } from '@root/test/support/http.ts';
import { executions, prepareRelease } from '@root/test/support/releases.ts';
import { dispatchedPublishWorkflow, npmManifest, passChecks } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const npmOnTag = {
	file: 'npm.yml',
	ref: 'refs/tags/v*',
	publications: ['pkg:npm/widget'],
};
const configuration = (signed: boolean | undefined, workflows: object = {}) =>
	JSON.stringify({
		managers: ['npm', 'workflow'],
		streams: {
			main: {
				packages: ['pkg:npm/widget'],
				mustPublish: ['pkg:npm/widget'],
				prepare: { strategy: 'managed' },
				release: { workflow: { file: 'publish.yml', publications: [], refs: { phase: 'version', signed } } },
				workflows: { ...workflows, npm: { ...npmOnTag, needs: ['release', ...Object.keys(workflows)] } },
			},
		},
	});

/** Releases 1.1.0 from its merged version PR. */
async function release(signed: boolean, workflows?: object, beforeTag?: (repository: Repository) => Promise<string>) {
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', '1.0.0'),
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'.github/beepboop.json': configuration(signed, workflows),
		'.github/workflows/publish.yml': dispatchedPublishWorkflow('Publish', 'main', 'release', ''),
		'.github/workflows/aliases.yml': dispatchedPublishWorkflow('Aliases', 'main', 'aliases', ''),
		'.github/workflows/checks.yml': dispatchedPublishWorkflow('Checks', 'main', 'checks', ''),
		'.github/workflows/npm.yml': dispatchedPublishWorkflow('npm', 'main', 'npm', ''),
	});
	world.npm.publish('widget', '1.0.0');
	const api = bearer(world, await world.cliSession());
	await api('/api/repositories/discover', { repository: repository.name });
	const request = { repositoryId: repository.id, stream: 'main', version: '1.1.0' };
	await prepareRelease(api, request, { start: false });
	await world.wait(16_000);
	const { sha } = world.github.merge(repository, defined(repository.pulls.at(-1)).number);
	passChecks(repository, sha);
	await world.push(repository);
	await world.wait(16_000);

	const start = async () => {
		const { prepared } = await prepareRelease(api, request, { start: true });
		await world.wait(16_000);
		return prepared;
	};
	const recover = async (id: string, recovery: string) => {
		const reply = await api('/api/executions/recover', { id, recovery });
		await world.wait(16_000);
		return reply;
	};
	const runsOf = (file: string) => repository.runs.filter(run => run.path === `.github/workflows/${file}`);
	const releaseRuns = () => runsOf('publish.yml');
	const publishTag = async () => {
		const run: Run = defined(releaseRuns().at(-1));
		run.status = 'in_progress';
		const identity = runIdentity(repository, run, 'publish.yml');
		const id = defined(run.inputs.beepboop_execution_id);
		await begin(world, identity, id, 'main', 'release');
		await runAction(world, 'refs-plan', identity, { EXECUTION_ID: id });
		run.status = 'completed';
		run.conclusion = 'success';
		await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
		await world.wait(16_000);
		return repository.tagObjects.get(defined(repository.refs.get('tags/v1.1.0')));
	};
	const find = async (operation: string) =>
		defined((await executions(api)).find(execution => execution.operation === operation));
	const push = async (files: Record<string, string>) => {
		passChecks(repository, world.github.push(repository, files, 'Change files').sha);
		await world.push(repository);
		await world.wait(16_000);
	};
	await start();
	const commit = await beforeTag?.(repository) ?? sha;
	expect(await publishTag()).toMatchObject({ commit, verified: signed });
	const npm = runsOf('npm.yml').at(-1);
	const failNpm = async () => {
		const run = defined(npm);
		expect(run.headBranch).toBe('v1.1.0');
		run.status = 'completed';
		run.conclusion = 'failure';
		await world.workflowRun(repository, run, 'failure', 'workflow_dispatch');
		await world.wait(60_000);
	};
	return { repository, api, sha, start, recover, publishTag, runsOf, releaseRuns, find, push, npm, failNpm };
}

/** Lets npm refuse the unsigned tag of 1.1.0, then removes `signed: false`. */
async function refusedRelease() {
	const released = await release(false);
	const { find, npm, push } = released;
	await released.failNpm();
	await push({ '.github/beepboop.json': configuration(undefined) });
	const npmRelease = await find('npm');
	expect(npmRelease.state).toBe('failed');
	return { ...released, release: await find('release'), npm: defined(npm), npmRelease };
}

const situations = [
	{ tag: 'deleted', cancelled: false },
	{ tag: 'deleted', cancelled: true },
	{ tag: 'unsigned', cancelled: false },
	{ tag: 'unsigned', cancelled: true },
];

describe.each(situations)('after npm refused the tag (tag: $tag, cancelled: $cancelled)', ({ tag, cancelled }) => {
	test.each(['start', 'retry', 'redispatch'])('%s publishes a signed tag', async action => {
		const { repository, api, sha, start, recover, publishTag, releaseRuns, release, npmRelease } =
			await refusedRelease();
		if (tag === 'deleted') repository.refs.delete('tags/v1.1.0');
		if (cancelled) {
			expect((await api('/api/executions/cancel', { id: release.id, scope: 'release' })).status).toBe(200);
		}
		const reply = action === 'start' ? await start() : await recover(npmRelease.id, action);
		expect([reply.status, field(reply.body, 'error')]).toEqual([200, undefined]);
		expect(releaseRuns()).toHaveLength(2);
		expect(await publishTag()).toMatchObject({ commit: sha, verified: true });
	});
});

describe('a signed tag that someone made by hand after the old one was deleted', () => {
	test.each(['start', 'retry'])('%s lifts the cancellation and leaves the tag alone', async action => {
		const { repository, api, sha, start, recover, releaseRuns, release, npm, npmRelease } = await refusedRelease();
		await api('/api/executions/cancel', { id: release.id, scope: 'release' });
		const oid = 'c'.repeat(40);
		world.github.recordTag(repository, 'v1.1.0', oid, sha, true);
		const beginNpm = () =>
			begin(
				world,
				{ ...runIdentity(repository, npm, 'npm.yml'), attempt: npm.attempt },
				npmRelease.id,
				'main',
				operationOf('npm'),
			);
		await expect(beginNpm()).rejects.toThrow('Execution cannot register this run');

		const reply = action === 'start' ? await start() : await recover(npmRelease.id, action);
		expect([reply.status, field(reply.body, 'error')]).toEqual([200, undefined]);
		expect(npm.attempt).toBe(2);
		await beginNpm();
		expect(repository.refs.get('tags/v1.1.0')).toBe(oid);
		expect(releaseRuns()).toHaveLength(1);
	});
});

test('starting a cancelled version again stays refused once its package is public', async () => {
	const { repository, api, start, releaseRuns, release } = await refusedRelease();
	repository.refs.delete('tags/v1.1.0');
	await api('/api/executions/cancel', { id: release.id, scope: 'release' });
	world.npm.publish('widget', '1.1.0');
	const refused = await start();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		'This release was cancelled. Retry it to resume.',
	]);
	expect(releaseRuns()).toHaveLength(1);
});

test.each(['start', 'retry'])('%s makes a deleted tag again while aliases wait for a failed stage', async action => {
	const { repository, sha, start, recover, publishTag, runsOf, releaseRuns, find } = await release(true, {
		docs: { file: 'aliases.yml', needs: ['release'], publications: [] },
		aliases: { needs: ['docs'], refs: { phase: 'aliases', aliases: ['major'] } },
	});
	const docs = defined(runsOf('aliases.yml').at(-1));
	docs.status = 'completed';
	docs.conclusion = 'failure';
	await world.workflowRun(repository, docs, 'failure', 'workflow_dispatch');
	await world.wait(16_000);
	expect((await find('aliases')).state).toBe('ready');
	repository.refs.delete('tags/v1.1.0');
	const reply = action === 'start' ? await start() : await recover((await find('docs')).id, action);
	expect([reply.status, field(reply.body, 'error')]).toEqual([200, undefined]);
	expect(releaseRuns()).toHaveLength(2);
	expect(await publishTag()).toMatchObject({ commit: sha, verified: true });
});

test('"Run latest workflow" on a later stage makes the tag again and then runs its edited workflow', async () => {
	const { repository, sha, recover, push, publishTag, runsOf, find } = await release(true, {
		docs: { file: 'aliases.yml', needs: ['release'], publications: [] },
	});
	const docs = defined(runsOf('aliases.yml').at(-1));
	docs.status = 'completed';
	docs.conclusion = 'failure';
	await world.workflowRun(repository, docs, 'failure', 'workflow_dispatch');
	await world.wait(16_000);
	await push({ '.github/workflows/aliases.yml': dispatchedPublishWorkflow('Docs fixed', 'main', 'docs', '') });
	repository.refs.delete('tags/v1.1.0');
	const reply = await recover((await find('docs')).id, 'redispatch');
	expect([reply.status, field(reply.body, 'error')]).toEqual([200, undefined]);
	expect(await publishTag()).toMatchObject({ commit: sha, verified: true });
	expect((await find('docs')).state).toBe('dispatching');
	expect(runsOf('aliases.yml')).toHaveLength(2);
});

test.each(['failure', 'cancelled'])(
	'a stage that ended in %s waits for a stage added to its needs when its tag is made again',
	async conclusion => {
		const docs = { file: 'aliases.yml', needs: ['release'], publications: [] };
		const { repository, api, recover, push, publishTag, runsOf, find } = await release(true, { docs });
		const run = defined(runsOf('aliases.yml').at(-1));
		if (conclusion === 'cancelled') await api('/api/executions/cancel', { id: (await find('docs')).id });
		run.status = 'completed';
		run.conclusion = conclusion;
		await world.workflowRun(repository, run, conclusion, 'workflow_dispatch');
		await world.wait(16_000);
		await push({
			'.github/beepboop.json': configuration(true, {
				checks: { file: 'checks.yml', needs: ['release'], publications: [] },
				docs: { ...docs, needs: ['release', 'checks'] },
			}),
		});
		repository.refs.delete('tags/v1.1.0');
		await recover((await find('docs')).id, 'retry');
		await publishTag();
		expect([runsOf('checks.yml').length, runsOf('aliases.yml').length]).toEqual([1, 1]);

		const checks = defined(runsOf('checks.yml')[0]);
		checks.status = 'completed';
		checks.conclusion = 'success';
		await world.workflowRun(repository, checks, 'success', 'workflow_dispatch');
		await world.wait(60_000);
		expect(runsOf('aliases.yml')).toHaveLength(2);
	},
);

test('a retry leaves an unsigned tag alone once its package is public', async () => {
	const { repository, recover, releaseRuns, npmRelease } = await refusedRelease();
	const tag = repository.refs.get('tags/v1.1.0');
	world.npm.publish('widget', '1.1.0');
	await recover(npmRelease.id, 'retry');
	expect(repository.refs.get('tags/v1.1.0')).toBe(defined(tag));
	expect(releaseRuns()).toHaveLength(1);
});

test('"Run latest workflow" makes a deleted tag again with the edited release workflow', async () => {
	const { repository, sha, recover, push, publishTag, releaseRuns, find, failNpm } = await release(true);
	await failNpm();
	const edited = dispatchedPublishWorkflow('Publish', 'main', 'release', '').replace('Publish', 'Publish fixed');
	await push({ '.github/workflows/publish.yml': edited });
	repository.refs.delete('tags/v1.1.0');
	const reply = await recover((await find('release')).id, 'redispatch');
	expect(field(reply.body, 'error')).toBeUndefined();
	expect(releaseRuns()).toHaveLength(2);
	expect(await publishTag()).toMatchObject({ commit: sha, verified: true });
});

test.each(['failed at the start', 'failed while it pushed', 'was cancelled'])(
	'an alias run that %s runs again after its version tag is made again, also when the repository moved on',
	async ending => {
		const aliases = { file: 'aliases.yml', needs: ['release'], refs: { phase: 'aliases', aliases: ['major'] } };
		const { repository, api, sha, recover, push, publishTag, runsOf, find } = await release(true, { aliases });
		const moveAliases = async () => {
			const run = defined(runsOf('aliases.yml').at(-1));
			run.status = 'in_progress';
			const identity = runIdentity(repository, run, 'aliases.yml');
			const id = defined(run.inputs.beepboop_execution_id);
			await begin(world, identity, id, 'main', operationOf('aliases'));
			await runAction(world, 'refs-plan', identity, { EXECUTION_ID: id });
		};
		const first = defined(runsOf('aliases.yml').at(-1));
		if (ending === 'failed while it pushed') {
			world.network.serve('github.com', () => new Response(null, { status: 503 }));
			await expect(moveAliases()).rejects.toThrow();
			world.network.serve('github.com', request => world.github.git(request));
		}
		if (ending === 'was cancelled') {
			expect((await api('/api/executions/cancel', { id: (await find('aliases')).id })).status).toBe(200);
		}
		first.status = 'completed';
		first.conclusion = ending === 'was cancelled' ? 'cancelled' : 'failure';
		await world.workflowRun(repository, first, first.conclusion, 'workflow_dispatch');
		await world.wait(16_000);
		await push({ 'README.md': '# widget\n\nMore.\n' });
		repository.refs.delete('tags/v1.1.0');
		await recover((await find('aliases')).id, 'retry');
		await publishTag();

		expect(runsOf('aliases.yml')).toHaveLength(2);
		await moveAliases();
		expect(repository.refs.get('tags/v1')).toBe(sha);
	},
);

test.each(['start', 'retry'])(
	'%s makes the deleted tag again for a release from a changelog correction whose PR is still open',
	async action => {
		let corrected = '';
		const { repository, start, recover, publishTag, find, failNpm } = await release(true, {}, async repository => {
			const base = world.github.head(repository);
			const pullRequestBranch = 'release/main/changelog';
			repository.refs.set(`heads/${pullRequestBranch}`, base);
			corrected = world.github.push(repository, { 'CHANGELOG.md': '# 1.1.0\n' }, 'Correct it', pullRequestBranch).sha;
			passChecks(repository, corrected);
			const { storage } = world.coordinators.instance(String(repository.id));
			const stored = (await world.coordinator(repository).exportJournal())
				.filter(entry => entry.key.startsWith('execution:'))
				.map(entry => decodeExecutionV1(entry.value));
			const execution = defined(stored.find(entry => entry.operation === 'release'));
			await storage.put(`execution:${execution.id}`, {
				...execution,
				sourceSha: corrected,
				runHeadSha: base,
				changelogCorrection: { base, head: corrected, pullRequestBranch },
			});
			return corrected;
		});
		await failNpm();
		repository.refs.delete('tags/v1.1.0');
		const reply = action === 'start' ? await start() : await recover((await find('release')).id, action);
		expect([reply.status, field(reply.body, 'error')]).toEqual([200, undefined]);
		expect(await publishTag()).toMatchObject({ commit: corrected, verified: true });
	},
);

test('npm can be retried after the release workflow was taken out of the configuration', async () => {
	const { repository, push, recover, npm, npmRelease } = await refusedRelease();
	const document = JSON.parse(configuration(undefined));
	delete document.streams.main.release;
	await push({ '.github/beepboop.json': JSON.stringify(document) });
	repository.tagObjects.set('d'.repeat(40), { name: 'v1.1.0', commit: npmRelease.sourceSha, verified: true });
	repository.refs.set('tags/v1.1.0', 'd'.repeat(40));
	const reply = await recover(npmRelease.id, 'retry');
	expect([reply.status, field(reply.body, 'error')]).toEqual([200, undefined]);
	expect(npm.attempt).toBe(2);
});

test('a retry names the deleted tag that the changed configuration no longer makes', async () => {
	const { repository, push, recover, releaseRuns, runsOf, find } = await release(true);
	const run = defined(runsOf('npm.yml').at(-1));
	run.status = 'completed';
	run.conclusion = 'failure';
	await world.workflowRun(repository, run, 'failure', 'workflow_dispatch');
	await world.wait(16_000);
	const npm = await find('npm');
	repository.refs.delete('tags/v1.1.0');
	const document = JSON.parse(configuration(true));
	document.streams.main.release.workflow.refs.prefix = 'release-';
	await push({ '.github/beepboop.json': JSON.stringify(document) });
	const reply = await recover(npm.id, 'retry');
	expect([reply.status, field(reply.body, 'error')]).toEqual([
		422,
		'Tag v1.1.0 is gone and the configuration no longer makes it. Restore its prefix or module in .github/beepboop.json, then retry.',
	]);
	expect(releaseRuns()).toHaveLength(1);
});

test('a retry of an operation that the configuration no longer has is refused by name', async () => {
	const { repository, push, recover, releaseRuns, find, failNpm } = await release(true);
	await failNpm();
	repository.refs.delete('tags/v1.1.0');
	const document = JSON.parse(configuration(true));
	delete document.streams.main.workflows.npm;
	await push({ '.github/beepboop.json': JSON.stringify(document) });
	const reply = await recover((await find('npm')).id, 'retry');
	expect([reply.status, field(reply.body, 'error')]).toEqual([
		422,
		'The configuration no longer has npm. Retry the release instead.',
	]);
	expect(releaseRuns()).toHaveLength(1);
});

test('starting the release over cancels a waiting operation that the configuration no longer has', async () => {
	const docs = { file: 'aliases.yml', needs: ['release'], publications: [] };
	const { repository, push, start, runsOf, find } = await release(true, {
		docs,
		aliases: { needs: ['docs'], refs: { phase: 'aliases', aliases: ['major'] } },
	});
	const run = defined(runsOf('aliases.yml').at(-1));
	run.status = 'completed';
	run.conclusion = 'failure';
	await world.workflowRun(repository, run, 'failure', 'workflow_dispatch');
	await world.wait(16_000);
	expect((await find('aliases')).state).toBe('ready');
	await push({ '.github/beepboop.json': configuration(true, { docs }) });
	repository.refs.delete('tags/v1.1.0');
	expect((await start()).status).toBe(200);
	expect(await find('aliases')).toMatchObject({
		state: 'cancelled',
		reason: 'The configuration no longer has this operation',
	});
});

test('a cancelled release stays stopped when Beepboop cannot plan it again', async () => {
	const { repository, api, recover, find, failNpm, releaseRuns, publishTag, sha } = await release(true);
	await failNpm();
	repository.refs.delete('tags/v1.1.0');
	const { id } = await find('npm');
	await api('/api/executions/cancel', { id, scope: 'release' });
	world.network.serve('api.github.com', request => {
		const { pathname } = new URL(request.url);
		return pathname.includes('/git/trees/') ? Response.json({}, { status: 502 }) : world.github.handle(request);
	});
	expect((await recover(id, 'retry')).status).not.toBe(200);
	expect(releaseRuns()).toHaveLength(1);
	expect((await find('release')).releaseCancelledBy).toBeDefined();
	expect((await find('npm')).releaseCancelledBy).toBeDefined();

	world.network.serve('api.github.com', request => world.github.handle(request));
	const again = await recover(id, 'retry');
	expect([again.status, field(again.body, 'error')]).toEqual([200, undefined]);
	expect(await publishTag()).toMatchObject({ commit: sha, verified: true });
});

test('an operation of a cancelled release that cannot start again says why', async () => {
	const { repository, api, sha, start, release, npm, find } = await refusedRelease();
	await api('/api/executions/cancel', { id: release.id, scope: 'release' });
	world.github.recordTag(repository, 'v1.1.0', 'c'.repeat(40), sha, true);
	world.network.serve('api.github.com', request =>
		request.url.endsWith('/rerun-failed-jobs')
			? Response.json({ message: 'Resource not accessible' }, { status: 403 })
			: world.github.handle(request));
	expect((await start()).status).not.toBe(200);
	expect(npm.attempt).toBe(1);
	expect((await find('npm')).reason).toMatch(/^Could not start again: /);
});

function withoutPackage(signed: boolean | undefined) {
	const document = JSON.parse(configuration(signed));
	document.streams.main.workflows.npm.publications = [];
	document.streams.main.packages = [];
	document.streams.main.mustPublish = [];
	return JSON.stringify(document);
}

test('an unsigned tag stays when a package that the configuration dropped became public after the retry', async () => {
	const { repository, push, recover, publishTag, npmRelease } = await refusedRelease();
	const oid = repository.refs.get('tags/v1.1.0');
	await push({ '.github/beepboop.json': withoutPackage(undefined) });
	const reply = await recover(npmRelease.id, 'retry');
	expect([reply.status, field(reply.body, 'error')]).toEqual([200, undefined]);
	world.npm.publish('widget', '1.1.0');
	await expect(publishTag()).rejects.toThrow('Publication may have already started');
	expect(repository.refs.get('tags/v1.1.0')).toBe(oid);
});

test('an unsigned tag of a version that nobody prepared stays when a dropped package became public after a second failure', async () => {
	const { repository, push, recover, publishTag, releaseRuns, runsOf, failNpm, find } = await release(false);
	await failNpm();
	await world.coordinators.instance(String(repository.id)).storage.delete(
		Keys.execution.prefix + (await find('prepare')).id,
	);
	repository.refs.delete('tags/v1.1.0');
	await push({ '.github/beepboop.json': withoutPackage(false) });
	const { id } = await find('npm');
	expect((await recover(id, 'retry')).status).toBe(200);
	expect(await publishTag()).toMatchObject({ verified: false });
	const again = defined(runsOf('npm.yml').at(-1));
	Object.assign(again, { status: 'completed', conclusion: 'failure' });
	await world.workflowRun(repository, again, 'failure', 'workflow_dispatch');
	await world.wait(60_000);
	expect((await find('npm')).state).toBe('failed');

	world.npm.publish('widget', '1.1.0');
	await push({ '.github/beepboop.json': withoutPackage(undefined) });
	const started = releaseRuns().length;
	await recover(id, 'retry');
	expect(releaseRuns()).toHaveLength(started);
});
