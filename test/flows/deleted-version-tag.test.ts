import { expect, test } from 'bun:test';
import { begin, runAction, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import type { Run } from '@root/test/support/github.ts';
import { bearer, field } from '@root/test/support/http.ts';
import { prepareRelease, releaseExecutions } from '@root/test/support/releases.ts';
import { dispatchedPublishWorkflow, npmManifest, passChecks } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const configuration = (kind: 'annotated' | 'signed') =>
	JSON.stringify({
		managers: ['npm', 'workflow'],
		streams: {
			main: {
				packages: ['pkg:npm/widget'],
				mustPublish: ['pkg:npm/widget'],
				prepare: { strategy: 'managed' },
				release: { workflow: { file: 'publish.yml', publications: [], refs: { phase: 'version', kind } } },
				workflows: {
					npm: {
						file: 'npm.yml',
						mode: 'observe',
						ref: 'refs/tags/v*',
						needs: ['release'],
						publications: ['pkg:npm/widget'],
					},
				},
			},
		},
	});

/** Releases 1.1.0 from its merged version PR with an unsigned tag, then deletes that tag and turns signing on. */
async function releaseWithDeletedTag() {
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', '1.0.0'),
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'.github/beepboop.json': configuration('annotated'),
		'.github/workflows/publish.yml': dispatchedPublishWorkflow('Publish', 'main', 'release', ''),
		'.github/workflows/npm.yml': "on: { push: { tags: ['v*'] } }\njobs: {}\n",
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
	const publishTag = async () => {
		const run: Run = defined(repository.runs.at(-1));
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
	await start();
	expect(await publishTag()).toMatchObject({ commit: sha, verified: false });
	repository.refs.delete('tags/v1.1.0');
	passChecks(
		repository,
		world.github.push(repository, { '.github/beepboop.json': configuration('signed') }, 'Sign tags').sha,
	);
	await world.push(repository);
	await world.wait(16_000);
	const [release] = await releaseExecutions(api);
	return { repository, api, sha, start, publishTag, release: defined(release) };
}

test.each([{ after: 'its tag was deleted', cancelled: false }, { after: 'it was also cancelled', cancelled: true }])(
	'starting a version again after $after creates the tag with the current settings',
	async ({ cancelled }) => {
		const { repository, api, sha, start, publishTag, release } = await releaseWithDeletedTag();
		if (cancelled) {
			expect((await api('/api/executions/cancel', { id: release.id, scope: 'release' })).status).toBe(200);
		}
		expect((await start()).body).toMatchObject({ id: release.id });
		expect(repository.runs).toHaveLength(2);
		expect(await publishTag()).toMatchObject({ commit: sha, verified: true });
	},
);

test('starting a cancelled version again stays refused once its package is public', async () => {
	const { repository, api, start, release } = await releaseWithDeletedTag();
	await api('/api/executions/cancel', { id: release.id, scope: 'release' });
	world.npm.publish('widget', '1.1.0');
	const refused = await start();
	expect([refused.status, field(refused.body, 'error')]).toEqual([
		422,
		'This release was cancelled. Retry it to resume.',
	]);
	expect(repository.runs).toHaveLength(1);
});
