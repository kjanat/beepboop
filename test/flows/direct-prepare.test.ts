import { expect, test } from 'bun:test';
import { runIdentity } from '@root/test/support/actions.ts';
import { bearer, text } from '@root/test/support/http.ts';
import { one } from '@root/test/support/lists.ts';
import { prepareWorkflow } from '@root/test/support/packed-release.ts';
import { only, releaseExecutions } from '@root/test/support/releases.ts';
import { passChecks, widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';

let world: World;
eachWorld(created => {
	world = created;
});

async function submitVersionCommit(regenerate = false) {
	const repository = widget(world.github, { configured: false });
	repository.refs.set('tags/v0.6.1', world.github.head(repository));
	const stream = {
		packages: [],
		versionSource: { kind: 'tags', prefix: 'v' },
		versionFiles: [
			{ path: 'CHANGELOG.md', format: 'keep-a-changelog' },
			...(regenerate ? [{ path: 'package.json', format: 'json', key: ['version'] }] : []),
		],
		startFrom: [{ via: 'action', workflow: 'start-release.yml' }],
		prepare: { workflow: { file: 'prepare.yml' }, versionLands: 'via-direct-commit' },
		release: {
			publishWhen: 'version-commit-pushed',
			workflow: { file: 'publish.yml', refs: { phase: 'version', prefix: 'v' }, publications: [] },
		},
	};
	const head = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({ managers: ['workflow'], streams: { main: stream } }),
		'.github/workflows/prepare.yml': prepareWorkflow,
		...(regenerate
			? { 'package-lock.json': '{"version":"1.0.0","lockfileVersion":3,"packages":{"":{"version":"1.0.0"}}}' }
			: {}),
		'CHANGELOG.md': `\
## [Unreleased]

- New feature

## [0.6.1] - 2026-12-14

[Unreleased]: https://github.com/octo/widget/compare/v0.6.1...HEAD
`,
	}, 'Configure a tag-based release');
	passChecks(repository, head.sha);
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const start = bearer(
		world,
		await world.runToken({ repository, runId: 78, sha: head.sha, file: 'start-release.yml' }),
	);
	const started = await start('/api/workflow/start', { stream: 'main', version: 'minor' });
	expect(started.status).toBe(200);
	const executionId = text(started.body, 'id');
	await world.wait(20_000);
	const run = one(repository.runs, 'prepare run');
	run.status = 'in_progress';
	const prepare = bearer(world, await world.runToken(runIdentity(repository, run, 'prepare.yml')));
	expect((await prepare('/api/workflow/begin', { executionId })).status).toBe(200);
	const edits = (await only(api, 'prepare')).preparation?.plan.edits ?? [];
	const files = edits.map(edit => ({ path: edit.path, content: edit.after }));
	if (regenerate) {
		expect(edits.map(edit => edit.path)).not.toContain('package-lock.json');
		files.push({
			path: 'package-lock.json',
			content: JSON.stringify(
				{ version: '0.7.0', lockfileVersion: 3, packages: { '': { version: '0.7.0' } } },
				null,
				2,
			),
		});
	}
	const prepared = await prepare('/api/workflow/prepared', { executionId, files });
	const sha = world.github.head(repository);
	expect(sha).not.toBe(head.sha);
	expect(prepared.body).toMatchObject({ kind: 'commit', head: sha });

	async function push() {
		expect((await world.push(repository)).status).toBe(202);
		await world.wait(16_000);
	}
	async function complete(conclusion: 'success' | 'failure') {
		run.status = 'completed';
		run.conclusion = conclusion;
		expect((await world.workflowRun(repository, run, conclusion, 'workflow_dispatch')).status).toBe(202);
		await world.wait(16_000);
	}
	return { api, repository, sha, push, complete };
}

test.each(['before', 'after'])('a push %s preparation completes triggers one release', async order => {
	const { api, repository, sha, push, complete } = await submitVersionCommit();
	passChecks(repository, sha);
	if (order === 'before') {
		await push();
		expect(await releaseExecutions(api)).toEqual([]);
	}
	await complete('success');
	if (order === 'after') await push();
	const release = await only(api, 'release');
	expect(release).toMatchObject({ version: '0.7.0', sourceSha: sha, approvedBy: 'start' });
	expect(repository.runs.map(run => run.inputs.beepboop_execution_id)).toEqual([expect.any(String), release.id]);
	await complete('success');
	await push();
	expect((await only(api, 'release')).id).toBe(release.id);
	expect(repository.runs.filter(run => run.path === '.github/workflows/publish.yml')).toHaveLength(1);
});

test('a direct push cannot release a failed preparation', async () => {
	const { api, repository, sha, push, complete } = await submitVersionCommit();
	passChecks(repository, sha);
	await push();
	await complete('failure');
	await push();
	expect((await only(api, 'prepare')).state).toBe('failed');
	expect(await releaseExecutions(api)).toEqual([]);
	expect(repository.runs).toHaveLength(1);
});

test('a direct push before preparation finishes still waits for checks', async () => {
	const { api, repository, sha, push, complete } = await submitVersionCommit();
	repository.checks.set(sha, [{ name: 'test', status: 'in_progress', conclusion: null, runId: 1 }]);
	await push();
	await complete('success');
	expect(await only(api, 'release')).toMatchObject({ state: 'awaiting-approval', sourceSha: sha });
	expect(repository.runs).toHaveLength(1);
	passChecks(repository, sha);
	await world.wait(60_000);
	expect(repository.runs.filter(run => run.path === '.github/workflows/publish.yml')).toHaveLength(1);
});

test('a configured workflow can regenerate a lock even when a managed edit is possible', async () => {
	const { repository, sha } = await submitVersionCommit(true);
	expect(world.github.file(repository, 'package-lock.json', sha)).toContain('"version": "0.7.0"');
});
