import { expect, test } from 'bun:test';
import { defined } from '@root/test/support/defined.ts';
import type { Repository } from '@root/test/support/github.ts';
import type { Api } from '@root/test/support/http.ts';
import { bearer } from '@root/test/support/http.ts';
import { buildThenRelease, finish, lastRun, releaseSet } from '@root/test/support/release-sets.ts';
import { approveRelease, only, releaseExecutions } from '@root/test/support/releases.ts';
import {
	editableConfiguration,
	npmManifest,
	passChecks,
	publishWorkflow,
	runWorkflow,
	widget,
} from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { dashboard } from '@/server/views/executions.ts';

// Beepboop starts `publish.yml`, which creates the release of `widget` 1.1.0.
// GitHub starts `npm.yml`, which publishes the package to npm.

let world: World;
eachWorld(created => {
	world = created;
});

const minute = 60_000;
const notOnNpm = 'widget 1.1.0 is not on npm.';

/** The commit with version 1.1.0 is on master. The release waits for approval. */
async function pushVersion(repository: Repository) {
	const { sha } = world.github.push(repository, { 'package.json': npmManifest('widget', '1.1.0') }, 'Release 1.1.0');
	passChecks(repository, sha);
	await world.push(repository);
	await world.wait(1_000);
	return sha;
}

/** You approve the release and `publish.yml` finishes. */
async function release(api: Api, repository: Repository, sha: string) {
	await approveRelease(api, sha);
	await world.wait(16_000);
	const run = defined(repository.runs.at(-1));
	run.status = 'completed';
	run.conclusion = 'success';
	await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
	await world.wait(16_000);
}

async function releaseWithoutReport() {
	const repository = widget(world.github);
	world.npm.publish('widget', '1.0.0');
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	await release(api, repository, await pushVersion(repository));
	return { api, repository };
}

async function repositoryWithTwoWorkflows(otherWorkflows = {}) {
	const repository = widget(world.github);
	world.npm.publish('widget', '1.0.0');
	const configuration = editableConfiguration();
	const { main } = configuration.streams;
	main.release.workflow.publications = [];
	Object.assign(main, {
		workflows: { npm: { file: 'npm.yml', mode: 'observe', publications: ['pkg:npm/widget'] }, ...otherWorkflows },
	});
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(configuration),
		'.github/workflows/repair.yml': publishWorkflow.replace('operation: release', 'operation: repair'),
		'.github/workflows/npm.yml': `name: npm\n${runWorkflow('{ push: { branches: [master] } }', 'npm publish')}`,
	}, 'Publish in a second workflow');
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	return { api, repository };
}

async function versionCommit(otherWorkflows = {}) {
	const { api, repository } = await repositoryWithTwoWorkflows(otherWorkflows);
	return { api, repository, sha: await pushVersion(repository) };
}

async function releasedWidget(otherWorkflows = {}) {
	const { api, repository, sha } = await versionCommit(otherWorkflows);
	await release(api, repository, sha);
	expect(await only(api, 'release')).toMatchObject({ state: 'succeeded', version: '1.1.0' });
	return { api, repository, sha };
}

/** `npm.yml` finished on `headSha`. */
async function finishNpmWorkflow(repository: Repository, headSha: string, conclusion = 'success', attempt = 1) {
	const run = {
		id: 7001,
		path: '.github/workflows/npm.yml',
		event: 'push',
		headSha,
		headBranch: 'master',
		status: 'completed',
		conclusion,
		attempt,
		title: 'npm',
		inputs: {},
	};
	repository.runs = [...repository.runs.filter(({ id }) => id !== run.id), run];
	await world.workflowRun(repository, run, conclusion, 'push');
	await world.wait(16_000);
}

async function runs(repository: Repository) {
	const journal = await world.coordinator(repository).exportJournal();
	return journal.filter(entry => entry.key.startsWith('execution:')).map(entry => decodeExecutionV1(entry.value));
}

/** What "Needs your attention" shows now. */
async function listed(repository: Repository) {
	return dashboard(await runs(repository), [], []).waiting.map(run => [run.operation, run.reason]);
}

const npmRuns = async (repository: Repository) =>
	(await runs(repository)).filter(run => String(run.operation) === 'npm');

async function releasePackages(api: Api) {
	const [release] = await releaseExecutions(api);
	return release?.awaited?.map(({ name, version, outcome }) => ({ name, version, outcome }));
}

test('Beepboop asks npm for the exact version after the release workflow finished', async () => {
	const { api } = await releasedWidget();
	expect(await releasePackages(api)).toEqual([{ name: 'widget', version: '1.1.0', outcome: 'pending' }]);
	world.npm.publish('widget', '1.1.0');
	await world.wait(minute);
	expect(await releasePackages(api)).toEqual([{ name: 'widget', version: '1.1.0', outcome: 'succeeded' }]);
});

test('npm holds the version for its own checks: the release is not listed and then turns green', async () => {
	const { repository, sha } = await releasedWidget();
	await finishNpmWorkflow(repository, sha);
	await world.wait(10 * minute);
	expect(await npmRuns(repository)).toMatchObject([{ state: 'verifying', version: '1.1.0' }]);
	expect(await listed(repository)).toEqual([]);
	world.npm.publish('widget', '1.1.0');
	await world.wait(2 * minute);
	expect(await npmRuns(repository)).toMatchObject([{ state: 'succeeded' }]);
	expect(dashboard(await runs(repository), [], []).releases[0]).toMatchObject({ verified: 1, attention: false });
});

test('the publishing workflow is green but npm never shows the version', async () => {
	const { repository, sha } = await releasedWidget();
	await finishNpmWorkflow(repository, sha);
	await world.wait(31 * minute);
	expect(await listed(repository)).toEqual([['npm', notOnNpm]]);
});

test('the publishing workflow never starts', async () => {
	const { repository } = await releasedWidget();
	await world.wait(100 * minute);
	expect(await listed(repository)).toEqual([]);
	await world.wait(25 * minute);
	expect(await listed(repository)).toEqual([['release', notOnNpm]]);
});

test('a listed release leaves the list once npm has the version', async () => {
	const { repository } = await releasedWidget();
	await world.wait(125 * minute);
	expect(await listed(repository)).toHaveLength(1);
	world.npm.publish('widget', '1.1.0');
	await world.wait(2 * minute);
	expect(await listed(repository)).toEqual([]);
});

test('Beepboop stops asking npm after a day, and the release stays listed', async () => {
	const { repository } = await releasedWidget();
	await world.wait(25 * 60 * minute, 3_000);
	let requests = 0;
	world.network.serve('registry.npmjs.org', request => {
		requests++;
		return world.npm.handle(request);
	});
	await world.wait(60 * minute);
	expect(requests).toBe(0);
	expect(await listed(repository)).toEqual([['release', notOnNpm]]);
});

test('a failed publishing workflow is listed at once, with the release it belongs to', async () => {
	const { repository, sha } = await releasedWidget();
	await finishNpmWorkflow(repository, sha, 'failure');
	expect(await npmRuns(repository)).toMatchObject([{ state: 'failed', version: '1.1.0' }]);
	expect((await listed(repository)).map(([operation]) => operation)).toEqual(['npm']);
});

test('a green push that releases nothing is not recorded', async () => {
	const { repository } = await repositoryWithTwoWorkflows();
	const manifest = npmManifest('widget', '1.0.0', { private: true });
	const { sha } = world.github.push(repository, { 'package.json': manifest }, 'Stop publishing');
	await finishNpmWorkflow(repository, sha);
	expect(await npmRuns(repository)).toEqual([]);
});

test('a green push of a version that waits for approval is not listed', async () => {
	const { repository, sha } = await versionCommit();
	await finishNpmWorkflow(repository, sha);
	await world.wait(31 * minute);
	expect((await npmRuns(repository)).map(run => run.version)).toEqual([undefined]);
	expect((await listed(repository)).map(([operation]) => operation)).toEqual(['release']);
});

test('a failed push leaves the list when its second attempt is green', async () => {
	const { repository } = await repositoryWithTwoWorkflows();
	const manifest = npmManifest('widget', '1.0.0', { private: true });
	const { sha } = world.github.push(repository, { 'package.json': manifest }, 'Stop publishing');
	await finishNpmWorkflow(repository, sha, 'failure');
	expect(await listed(repository)).toHaveLength(1);
	await finishNpmWorkflow(repository, sha, 'success', 2);
	expect(await listed(repository)).toEqual([]);
});

test('a release workflow that publishes but reports nothing also waits for npm', async () => {
	const { api, repository } = await releaseWithoutReport();
	expect(await only(api, 'release')).toMatchObject({ state: 'verifying' });
	expect(await listed(repository)).toEqual([]);
	world.npm.publish('widget', '1.1.0');
	await world.wait(2 * minute);
	expect(await only(api, 'release')).toMatchObject({ state: 'succeeded' });
});

test('npm answers with a version that it did not accept: the release is listed', async () => {
	const { repository } = await releasedWidget();
	const rejected = { name: 'widget', version: '1.1.0', dist: { integrity: '' } };
	world.network.serve('registry.npmjs.org', () => Response.json(rejected));
	await world.wait(125 * minute);
	expect(await listed(repository)).toEqual([[
		'release',
		'widget 1.1.0 is on npm, but it was withdrawn or is not the package that was built.',
	]]);
});

test('a backfill for the same package does not count as its publisher', async () => {
	const { api } = await releasedWidget({
		repair: {
			file: 'repair.yml',
			mode: 'dispatch',
			backfill: true,
			ref: 'refs/heads/master',
			publications: ['pkg:npm/widget'],
		},
	});
	expect(await releasePackages(api)).toEqual([{ name: 'widget', version: '1.1.0', outcome: 'pending' }]);
});

test('Beepboop also asks npm for the packages of a release set', async () => {
	world.runReleaseWorkflows();
	const { repository, idle, stored, approve } = await releaseSet(world, buildThenRelease, undefined, true);
	await world.wait(1_000);
	await idle();
	await finish(world, repository, lastRun(repository, 'build.yml'), 'success');
	await idle();
	await approve('release');
	await world.wait(1_000);
	await idle();
	await finish(world, repository, lastRun(repository, 'publish.yml'), 'success');
	await idle();
	expect(await stored('release')).toMatchObject({ state: 'succeeded', awaited: [{ outcome: 'pending' }] });
	world.npm.publish('widget', '1.1.0');
	await world.wait(2 * minute);
	expect(await stored('release')).toMatchObject({ awaited: [{ outcome: 'succeeded' }] });
});
