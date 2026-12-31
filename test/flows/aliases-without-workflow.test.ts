import { expect, test } from 'bun:test';
import { begin, runAction, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import type { Run } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { executions, prepareRelease } from '@root/test/support/releases.ts';
import { dispatchedPublishWorkflow, npmManifest, passChecks } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Result } from 'effect';
import { parseRepositoryConfiguration } from '@/domain/configuration/presets.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const npm = {
	file: 'npm.yml',
	mode: 'observe',
	ref: 'refs/tags/v*',
	needs: ['release'],
	publications: ['pkg:npm/widget'],
};
const majorAndMinor = { phase: 'aliases', aliases: ['major', 'minor'] };
const configuration = (refs: object) => ({
	managers: ['npm', 'workflow'],
	streams: {
		main: {
			packages: ['pkg:npm/widget'],
			mustPublish: ['pkg:npm/widget'],
			prepare: { strategy: 'managed' },
			release: { workflow: { file: 'publish.yml', publications: [], refs: { phase: 'version' } } },
			workflows: { npm, aliases: { needs: ['npm'], refs } },
		},
	},
});

/** Releases a version: publish.yml pushes its tag, and that push starts npm.yml. */
async function release(version: string, refs: object = majorAndMinor) {
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', '1.0.0'),
		'upstream.json': '{ "version": "0.11.0" }\n',
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'.github/beepboop.json': JSON.stringify(configuration(refs)),
		'.github/workflows/publish.yml': dispatchedPublishWorkflow('Publish', 'main', 'release', ''),
		'.github/workflows/npm.yml': "on: { push: { tags: ['v*'] } }\njobs: {}\n",
	});
	world.npm.publish('widget', '1.0.0');
	const api = bearer(world, await world.cliSession());
	expect(await api('/api/repositories/discover', { repository: repository.name })).toMatchObject({ status: 200 });
	const request = { repositoryId: repository.id, stream: 'main', version };
	await prepareRelease(api, request, { start: false });
	await world.wait(16_000);
	const { sha } = world.github.merge(repository, defined(repository.pulls.at(-1)).number);
	passChecks(repository, sha);
	await world.push(repository);
	await world.wait(16_000);
	await prepareRelease(api, request, { start: true });
	await world.wait(16_000);

	const publish: Run = defined(repository.runs.findLast(run => run.path === '.github/workflows/publish.yml'));
	publish.status = 'in_progress';
	const identity = runIdentity(repository, publish, 'publish.yml');
	const id = defined(publish.inputs.beepboop_execution_id);
	await begin(world, identity, id, 'main', 'release');
	await runAction(world, 'refs-plan', identity, { EXECUTION_ID: id });
	publish.status = 'completed';
	publish.conclusion = 'success';
	await world.workflowRun(repository, publish, 'success', 'workflow_dispatch');
	await world.wait(16_000);

	const npmRun: Run = {
		...publish,
		id: 9001,
		path: '.github/workflows/npm.yml',
		event: 'push',
		headSha: sha,
		headBranch: `v${version}`,
		inputs: {},
	};
	const finishNpm = async () => {
		world.npm.publish('widget', version);
		repository.runs.push(npmRun);
		await world.workflowRun(repository, npmRun, 'success', 'push');
		await world.wait(60_000);
	};
	const find = async (operation: string) =>
		defined((await executions(api)).find(execution => execution.operation === operation));
	const tag = (name: string) => repository.refs.get(`tags/${name}`);
	return { repository, api, sha, finishNpm, find, tag };
}

test('v1 and v1.1 move to the release once npm has it, without a run on GitHub', async () => {
	const { repository, sha, finishNpm, find, tag } = await release('1.1.0');
	expect([tag('v1'), tag('v1.1')]).toEqual([undefined, undefined]);
	await finishNpm();
	expect([tag('v1'), tag('v1.1')]).toEqual([sha, sha]);
	expect((await find('aliases')).state).toBe('succeeded');
	expect(repository.runs.map(run => run.path)).toEqual(['.github/workflows/publish.yml', '.github/workflows/npm.yml']);
});

test('a prerelease finishes and moves no alias', async () => {
	const { finishNpm, find, tag } = await release('1.1.0-rc.1');
	await finishNpm();
	expect([tag('v1'), tag('v1.1')]).toEqual([undefined, undefined]);
	expect((await find('aliases')).state).toBe('succeeded');
});

test('an alias can be named after a version in a file of the release', async () => {
	const { sha, finishNpm, tag } = await release('1.1.0', {
		phase: 'aliases',
		aliases: [{ prefix: 'upstream-', metadata: { file: 'upstream.json', key: 'version' } }],
	});
	await finishNpm();
	expect(tag('upstream-0.11.0')).toBe(sha);
});

test('an alias that cannot be signed fails with the reason, and Retry moves it once a signer is there', async () => {
	const { api, sha, finishNpm, find, tag, repository } = await release('1.1.0', {
		phase: 'aliases',
		signed: true,
		aliases: ['major'],
	});
	const { SIGNER } = world.env;
	Reflect.deleteProperty(world.env, 'SIGNER');
	await finishNpm();
	const failed = await find('aliases');
	expect([failed.state, failed.reason]).toEqual([
		'failed',
		'Signed tags require the signing service. Remove refs.signed to publish unsigned tags.',
	]);
	expect(tag('v1')).toBeUndefined();
	world.env.SIGNER = SIGNER;
	expect((await api('/api/executions/recover', { id: failed.id, recovery: 'retry' })).status).toBe(200);
	await world.wait(16_000);
	expect((await find('aliases')).state).toBe('succeeded');
	expect(repository.tagObjects.get(defined(tag('v1')))).toMatchObject({ commit: sha, verified: true });
});

test('a failed answer from GitHub is tried again without anyone asking', async () => {
	const { sha, finishNpm, find, tag } = await release('1.1.0');
	let down = true;
	world.network.serve(
		'github.com',
		request => down ? new Response(null, { status: 503 }) : world.github.git(request),
	);
	await finishNpm();
	expect([(await find('aliases')).state, tag('v1')]).toEqual(['ready', undefined]);
	down = false;
	await world.wait(120_000);
	expect((await find('aliases')).state).toBe('succeeded');
	expect(tag('v1')).toBe(sha);
});

test('a cancelled release moves no alias', async () => {
	const { api, finishNpm, find, tag } = await release('1.1.0');
	const { id } = await find('release');
	expect((await api('/api/executions/cancel', { id, scope: 'release' })).status).toBe(200);
	await finishNpm();
	expect([tag('v1'), tag('v1.1')]).toEqual([undefined, undefined]);
});

test.each([
	{ what: 'moves no aliases', step: {} },
	{ what: 'pushes version tags', step: { refs: { phase: 'version' } } },
	{ what: 'observes a run', step: { mode: 'observe', refs: majorAndMinor } },
	{ what: 'publishes a package', step: { publications: ['pkg:npm/widget'], refs: majorAndMinor } },
	{ what: 'waits for a job', step: { refs: { ...majorAndMinor, promotionJob: 'Promote' } } },
])('an operation that $what needs a workflow file', ({ step }) => {
	const parsed = parseRepositoryConfiguration({
		streams: {
			main: { release: { workflow: { file: 'publish.yml' } }, workflows: { step: { needs: ['release'], ...step } } },
		},
	});
	expect(Result.isFailure(parsed) && parsed.failure.message).toContain('file');
});

test('the release operation always needs a workflow file', () => {
	const parsed = parseRepositoryConfiguration({
		streams: { main: { release: { workflow: { refs: majorAndMinor } } } },
	});
	expect(Result.isFailure(parsed) && parsed.failure.message).toContain('Name a workflow file');
});

test('a repository that took the file from the github-action preset still loads', () => {
	const parsed = parseRepositoryConfiguration({
		streams: {
			main: {
				release: { workflow: { file: 'release.yml', refs: { phase: 'version' } } },
				workflows: { aliases: { ref: 'main', needs: ['release'], publications: [], refs: majorAndMinor } },
			},
		},
	});
	expect(Result.isSuccess(parsed)).toBe(true);
});
