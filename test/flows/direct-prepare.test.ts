import { expect, spyOn, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { bearer, text } from '@root/test/support/http.ts';
import { one } from '@root/test/support/lists.ts';
import { prepareWorkflow } from '@root/test/support/packed-release.ts';
import { only, prepareRelease, releaseExecutions } from '@root/test/support/releases.ts';
import { passChecks, widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { workflowBeginView } from '@/contract/views.ts';
import { compactEdit, digestText, expandEdit, matchesOutput } from '@/domain/compact-edit.ts';
import { upstream } from '@/domain/problems/domain-error.ts';
import { RepositoryGateway } from '@/github/repository-gateway.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const parserPath = 'src/parser.c';

async function beginVersionCommit(
	source: 'tags' | 'manifest' | 'regenerate' | 'parser' | 'legacy',
	lockPadding = '',
	changelogPadding = '',
	parserPrefix = '',
	viaPr = false,
) {
	const regenerate = source === 'regenerate';
	const manifest = source === 'manifest';
	const repository = widget(world.github, { configured: false, version: manifest ? '0.6.1' : '1.0.0' });
	const packages = manifest ? ['pkg:npm/widget'] : [];
	if (manifest) world.npm.publish('widget', '0.6.1');
	repository.refs.set('tags/v0.6.1', world.github.head(repository));
	const stream = {
		packages,
		versionSource: manifest ? undefined : { kind: 'tags', prefix: 'v' },
		versionFiles: [
			{ path: 'CHANGELOG.md', format: 'keep-a-changelog' },
			...(source === 'legacy' ? [{ path: 'VERSION', format: 'text', prefix: 'version="', suffix: '"' }] : []),
			...(source === 'parser'
				? [{
					path: parserPath,
					format: 'text',
					pattern: '^ *\\.minor_version = (?<version>[0-9]+),',
					template: '{minor}',
				}]
				: []),
			...(regenerate ? [{ path: 'package.json', format: 'json', key: ['version'] }] : []),
		],
		startFrom: [{ via: 'action', workflow: 'start-release.yml' }],
		prepare: { workflow: { file: 'prepare.yml' }, versionLands: viaPr ? 'via-version-pr' : 'via-direct-commit' },
		release: {
			publishWhen: viaPr ? 'version-pr-merged' : 'version-commit-pushed',
			workflow: { file: 'publish.yml', refs: { phase: 'version', prefix: 'v' }, publications: packages },
		},
	};
	const managers = manifest ? ['npm', 'workflow'] : ['workflow'];
	const head = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({ managers, streams: { main: stream } }),
		'.github/workflows/prepare.yml': prepareWorkflow,
		...(source === 'legacy' ? { VERSION: '\uFEFFversion="0.6.1"\n' } : {}),
		...(source === 'parser'
			? { [parserPath]: parserPrefix + '/* parser */\n'.repeat(90_000) + '  .minor_version = 6,\n' }
			: {}),
		...(regenerate
			? {
				'package-lock.json': lockPadding
					+ '{"version":"1.0.0","lockfileVersion":3,"packages":{"":{"version":"1.0.0"}}}',
			}
			: {}),
		'CHANGELOG.md': `\
## [Unreleased]

- New feature

## [0.6.1] - 2026-12-14

[Unreleased]: https://github.com/octo/widget/compare/v0.6.1...HEAD
${changelogPadding}`,
	}, 'Prepare the release in a workflow');
	passChecks(repository, head.sha);
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const identity = { repository, runId: 78, sha: head.sha, file: 'start-release.yml' };
	const started = manifest
		? (await prepareRelease(api, { repositoryId: repository.id, stream: 'main', version: '0.7.0' })).prepared
		: await bearer(world, await world.runToken(identity))('/api/workflow/start', { stream: 'main', version: 'minor' });
	expect(started.status).toBe(200);
	const executionId = text(started.body, 'id');
	await world.wait(20_000);
	const run = one(repository.runs, 'prepare run');
	run.status = 'in_progress';
	const prepare = bearer(world, await world.runToken(runIdentity(repository, run, 'prepare.yml')));
	const begun = await prepare('/api/workflow/begin', { executionId });
	expect(begun.status).toBe(200);
	const edits = decodeSync(workflowBeginView, begun.body).plan?.edits ?? [];
	return { repository, api, executionId, prepare, head, run, edits, bytes: begun.bytes };
}

async function submitVersionCommit(source: 'tags' | 'manifest' | 'regenerate' = 'tags') {
	const { repository, api, executionId, prepare, head, run, edits } = await beginVersionCommit(source);
	const files = edits.map(edit => ({ path: edit.path, content: edit.after }));
	if (source === 'regenerate') {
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

test.each(['tags', 'manifest'] as const)('a direct push cannot release a failed preparation (%s)', async source => {
	const { api, repository, sha, push, complete } = await submitVersionCommit(source);
	passChecks(repository, sha);
	await push();
	await complete('failure');
	await push();
	expect((await only(api, 'prepare')).state).toBe('failed');
	expect(await releaseExecutions(api)).toEqual([]);
	expect(repository.runs).toHaveLength(1);
});

test('a direct commit retries an unanswered registry without another push', async () => {
	const { api, repository, sha, complete } = await submitVersionCommit('manifest');
	passChecks(repository, sha);
	world.network.serve('registry.npmjs.org', () => new Response(null, { status: 503 }));
	await complete('success');
	expect(await releaseExecutions(api)).toEqual([]);
	world.network.serve('registry.npmjs.org', request => world.npm.handle(request));
	await world.wait(75_000);
	expect(await only(api, 'release')).toMatchObject({ approvedBy: 'start', sourceSha: sha });
	expect(repository.runs.filter(run => run.path === '.github/workflows/publish.yml')).toHaveLength(1);
});

test.each(['tags', 'manifest'] as const)(
	'an early push preserves start approval and waits for checks (%s)',
	async source => {
		const { api, repository, sha, push, complete } = await submitVersionCommit(source);
		repository.checks.set(sha, [{ name: 'test', status: 'in_progress', conclusion: null, runId: 1 }]);
		await push();
		expect(await releaseExecutions(api)).toEqual([]);
		await complete('success');
		expect(await only(api, 'release')).toMatchObject({
			state: 'awaiting-approval',
			sourceSha: sha,
			approvedBy: 'start',
			started: { via: source === 'manifest' ? 'cli' : 'action' },
			gateFindings: [{ kind: 'checks-running', checks: ['test'] }],
		});
		expect(repository.runs).toHaveLength(1);
		passChecks(repository, sha);
		await world.wait(60_000);
		expect(repository.runs.filter(run => run.path === '.github/workflows/publish.yml')).toHaveLength(1);
	},
);

test('a configured workflow can regenerate a lock even when a managed edit is possible', async () => {
	const { repository, sha } = await submitVersionCommit('regenerate');
	expect(world.github.file(repository, 'package-lock.json', sha)).toContain('"version": "0.7.0"');
});

test('a delegated parser edit stays compact and commits only the verified result', async () => {
	const { repository, executionId, prepare, head, edits, bytes } = await beginVersionCommit('parser');
	const parser = edits.find(edit => edit.path === parserPath);
	const before = world.github.file(repository, parserPath, head.sha);
	if (!before) throw new Error('Expected the parser source');
	const expected = before.replace('= 6,', '= 7,');
	expect(bytes).toBeLessThan(16_384);
	expect(parser).toMatchObject({
		before: '',
		after: '',
		splice: { beforeOid: digestText(before), afterOid: digestText(expected) },
	});
	const submit = (oid: string) => prepare('/api/workflow/prepared', {
		executionId,
		files: edits.map(({ path, after }) => path === parserPath ? { path, oid } : { path, content: after }),
	});
	const rejected = await submit(digestText(before));
	expect(rejected.status).toBe(422);
	expect(JSON.stringify(rejected.body)).toContain('Prepared manifest differs from the reviewed plan');
	expect(world.github.head(repository)).toBe(head.sha);

	const accepted = await submit(digestText(expected));
	expect(accepted.status).toBe(200);
	const sha = world.github.head(repository);
	expect(accepted.body).toMatchObject({ kind: 'commit', head: sha });
	expect(repository.commits.get(sha)?.verified).toBe(true);
	expect(world.github.file(repository, parserPath, sha)).toBe(expected);
	expect(world.github.file(repository, 'CHANGELOG.md', sha)).toContain('## [0.7.0]');
});

test('a regenerated lockfile splice must reproduce its claimed output from the frozen source', async () => {
	const { repository, executionId, prepare, head, edits } = await beginVersionCommit(
		'regenerate',
		' '.repeat(1_100_000),
	);
	const path = 'package-lock.json';
	const before = world.github.file(repository, path, head.sha);
	if (!before) throw new Error('Missing source lock');
	const after = before.replaceAll('1.0.0', '0.7.0');
	const { splice } = compactEdit({ path, before, after });
	if (!splice) throw new Error('Missing lock splice');
	const submit = (insert: string) =>
		prepare('/api/workflow/prepared', {
			executionId,
			files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), {
				path,
				splice: { ...splice, insert },
			}],
		});
	expect((await submit('wrong')).status).toBe(422);
	expect(world.github.head(repository)).toBe(head.sha);
	expect((await submit(splice.insert)).status).toBe(200);
	expect(world.github.file(repository, path, world.github.head(repository)) === after).toBe(true);
});

test('a legacy planned source keeps its verified BOM across checkpoint and result retries', async () => {
	const { repository, executionId, prepare, edits } = await beginVersionCommit('legacy');
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = `execution:${executionId}`;
	const execution = decodeExecutionV1(await storage.get(key));
	const preparation = execution.preparation;
	if (preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	const legacy = edits.map(edit =>
		edit.path === 'VERSION' ? { ...edit, before: edit.before.slice(1), after: edit.after.slice(1) } : edit
	);
	const plan = { ...preparation.plan, edits: legacy };
	const old = { ...preparation, plan };
	delete old.byteExact;
	await storage.put(key, { ...execution, preparation: old });
	const submit = () => prepare('/api/workflow/prepared', {
		executionId,
		files: legacy.map(edit => ({ path: edit.path, content: edit.after })),
	});
	const first = await submit();
	expect(first.status).toBe(200);
	const saved = decodeExecutionV1(await storage.get(key));
	if (saved.preparation?._tag !== 'Delegated') throw new Error('Expected a saved preparation');
	const version = defined(saved.preparation.edits?.find(edit => edit.path === 'VERSION'));
	expect(version.before).toBe('\uFEFFversion="0.6.1"\n');
	expect(version.after).toBe('version="0.7.0"\n');
	const count = repository.commits.size;
	expect((await submit()).body).toEqual(first.body);
	const pending = { ...saved.preparation };
	delete pending.result;
	await storage.put(key, { ...saved, preparation: pending });
	expect((await submit()).body).toEqual(first.body);
	expect(repository.commits.size).toBe(count);
});

test('a legacy inline submission restores the verified source BOM before any Git checkpoint', async () => {
	const { repository, executionId, prepare, edits } = await beginVersionCommit('legacy');
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = `execution:${executionId}`;
	const execution = decodeExecutionV1(await storage.get(key));
	const preparation = execution.preparation;
	if (preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	const legacy = edits.map(edit =>
		edit.path === 'VERSION' ? { ...edit, before: edit.before.slice(1), after: edit.after.slice(1) } : edit
	);
	const old = { ...preparation, plan: { ...preparation.plan, edits: legacy }, edits: legacy };
	delete old.byteExact;
	await storage.put(key, { ...execution, preparation: old });
	const reply = await prepare('/api/workflow/prepared', {
		executionId,
		files: legacy.map(edit => ({ path: edit.path, content: edit.after })),
	});
	expect(reply.status).toBe(200);
	expect(world.github.file(repository, 'VERSION', world.github.head(repository))).toBe('version="0.7.0"\n');
});

test('an artifact retry repairs a legacy lockfile BOM before the first Git checkpoint', async () => {
	const bom = '\uFEFF';
	const { repository, executionId, prepare, head, edits, run } = await beginVersionCommit('regenerate', bom);
	const path = 'package-lock.json';
	const before = defined(world.github.file(repository, path, head.sha)).slice(bom.length);
	const after = before.replaceAll('1.0.0', '0.7.0');
	const artifact = { digest: createHash('sha256').update(after).digest('hex'), size: Buffer.byteLength(after) };
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = 'execution:' + executionId;
	const saved = decodeExecutionV1(await storage.get(key));
	if (saved.preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	const old = { ...saved.preparation, edits: [...edits, { path, before, after }] };
	delete old.byteExact;
	await storage.put(key, { ...saved, preparation: old });
	const uploaded = await world.handle(new Request(
		origin + '/api/workflow/preparation-artifact?'
			+ new URLSearchParams({ executionId, path, digest: artifact.digest }),
		{
			method: 'PUT',
			headers: {
				authorization: 'Bearer ' + await world.runToken(runIdentity(repository, run, 'prepare.yml')),
				'content-length': String(artifact.size),
			},
			body: after,
		},
	));
	expect(uploaded.status).toBe(200);
	const submit = (digest: string) => prepare('/api/workflow/prepared', {
		executionId,
		files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), {
			path,
			artifact: { ...artifact, digest },
		}],
	});
	expect((await submit('e'.repeat(64))).status).toBe(422);
	expect(world.github.head(repository)).toBe(head.sha);
	expect((await submit(artifact.digest)).status).toBe(200);
	expect(world.github.file(repository, path, world.github.head(repository))).toBe(after);
	const repaired = decodeExecutionV1(await storage.get(key)).preparation;
	if (repaired?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	expect(repaired.edits?.find(edit => edit.path === path)?.before).toBe(bom + before);
});

test('a packed retry rebuilds the checkpoint with the verified source BOM', async () => {
	const { repository, executionId, prepare, edits, head } = await beginVersionCommit(
		'legacy',
		'',
		'x'.repeat(33_000),
		'',
		true,
	);
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = `execution:${executionId}`;
	const execution = decodeExecutionV1(await storage.get(key));
	const preparation = execution.preparation;
	if (preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	const legacy = edits.map(edit =>
		edit.path === 'VERSION' ? { ...edit, before: edit.before.slice(1), after: edit.after.slice(1) } : edit
	);
	expect(legacy.some(edit => edit.splice)).toBe(true);
	const old = { ...preparation, plan: { ...preparation.plan, edits: legacy }, edits: legacy };
	delete old.byteExact;
	await storage.put(key, { ...execution, preparation: old });
	const branch = 'release/main/' + executionId;
	repository.refs.set('heads/' + branch, head.sha);
	const { sha: packedHead } = world.github.push(
		repository,
		Object.fromEntries(legacy.map(edit => [
			edit.path,
			edit.splice ? expandEdit(edit, defined(world.github.file(repository, edit.path, head.sha))).after : edit.after,
		])),
		'Prepared release',
		branch,
	);
	repository.refs.delete('heads/' + branch);
	let pushes = 0;
	const pack = spyOn(RepositoryGateway.prototype, 'preparePack').mockImplementation(
		(_name, _token, _base, packedEdits) => {
			expect(packedEdits.find(edit => edit.path === 'VERSION')?.before).toBe('\uFEFFversion="0.6.1"\n');
			return Effect.succeed({
				head: packedHead,
				push: ref =>
					Effect.gen(function*() {
						if (++pushes === 1) return yield* upstream('github', 'lost connection before pushing');
						repository.refs.set(ref.replace('refs/', ''), packedHead);
					}),
			});
		},
	);
	const submit = () => prepare('/api/workflow/prepared', {
		executionId,
		files: legacy.map(edit =>
			edit.splice ? { path: edit.path, oid: edit.splice.afterOid } : { path: edit.path, content: edit.after }
		),
	});
	try {
		expect((await submit()).status).toBe(502);
		const saved = decodeExecutionV1(await storage.get(key)).preparation;
		if (saved?._tag !== 'Delegated') throw new Error('Expected a saved preparation');
		expect(saved.head).toBe(packedHead);
		expect(saved.edits?.find(edit => edit.path === 'VERSION')?.before).toBe('\uFEFFversion="0.6.1"\n');
		expect((await submit()).status).toBe(200);
		expect(one(repository.pulls, 'version PR').head.sha).toBe(packedHead);
		expect(pushes).toBe(2);
	} finally {
		pack.mockRestore();
	}
});

test('a saved inline submission with an unchanged lockfile can be replayed after compaction', async () => {
	const { repository, executionId, prepare, head, edits } = await beginVersionCommit(
		'regenerate',
		'',
		'x'.repeat(33_000),
	);
	const lock = 'package-lock.json';
	const before = world.github.file(repository, lock, head.sha);
	if (!before) throw new Error('Missing source lock');
	expect(edits.find(edit => edit.path === 'CHANGELOG.md')?.splice).toBeDefined();
	const inline = edits.map(edit => expandEdit(edit, defined(world.github.file(repository, edit.path, head.sha))));
	const submit = (content: string) => prepare('/api/workflow/prepared', {
		executionId,
		files: [...inline.map(edit => ({ path: edit.path, content: edit.after })), { path: lock, content }],
	});
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = `execution:${executionId}`;
	const execution = decodeExecutionV1(await storage.get(key));
	const preparation = execution.preparation;
	if (preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	const plan = { ...preparation.plan, edits: inline };
	await storage.put(key, { ...execution, preparation: { ...preparation, plan } });
	const submitted = await submit(before);
	expect(submitted.status).toBe(200);
	const saved = decodeExecutionV1(await storage.get(key));
	if (saved.preparation?._tag !== 'Delegated') throw new Error('Expected a submitted preparation');
	const unchanged = defined(saved.preparation.edits?.find(edit => edit.path === lock));
	expect(matchesOutput(unchanged, before)).toBe(true);
	expect(matchesOutput(unchanged, before + '\n')).toBe(false);
	const historical = [...inline, { path: lock, before, after: before }];
	await storage.put(key, { ...saved, preparation: { ...saved.preparation, plan, edits: historical } });
	const retry = await submit(before);
	expect(retry.status).toBe(200);
	expect(retry.body).toEqual(submitted.body);
	const changed = await submit(before + '\n');
	expect(changed.status).toBe(422);
	expect(JSON.stringify(changed.body)).toContain('Submitted preparation changed');
});

test.each(['oversized', 'BOM', 'unchanged BOM'])('resume a stored %s lockfile checkpoint', async scenario => {
	const bom = scenario === 'oversized' ? '' : '\uFEFF';
	const { repository, executionId, prepare, head, edits, run } = await beginVersionCommit('regenerate', bom);
	const lock = 'package-lock.json';
	const before = defined(world.github.file(repository, lock, head.sha)).slice(bom.length);
	const changed = bom ? before.replaceAll('1.0.0', '0.7.0') : 'x'.repeat(530_000);
	const after = scenario === 'unchanged BOM' ? bom + before : changed;
	const submit = (content: string) => prepare('/api/workflow/prepared', {
		executionId,
		files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), { path: lock, content }],
	});
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = `execution:${executionId}`;
	const saved = decodeExecutionV1(await storage.get(key));
	const preparation = saved.preparation;
	if (preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	const oldEdits = [...edits, { path: lock, before, after }];
	const files = Object.fromEntries(oldEdits.map(edit => [edit.path, edit.after]));
	const commit = world.github.push(repository, files, 'Historical preparation');
	const checkpoint = commit.sha;
	expect(commit.parents).toEqual([head.sha]);
	expect(world.github.file(repository, lock, checkpoint) === after).toBe(true);
	const url = `https://github.com/${repository.name}/commit/${checkpoint}`;
	const result = { kind: 'commit', head: checkpoint, url };
	const pending = { ...preparation, edits: oldEdits, head: checkpoint };
	await storage.put(key, { ...saved, preparation: { ...pending, result } });
	const token = await world.runToken(runIdentity(repository, run, 'prepare.yml'));
	const upload = (body: string) =>
		world.handle(new Request(
			origin + '/api/workflow/preparation-artifact?' + new URLSearchParams({
				executionId,
				path: lock,
				digest: createHash('sha256').update(body).digest('hex'),
			}),
			{
				method: 'PUT',
				headers: { authorization: 'Bearer ' + token, 'content-length': String(Buffer.byteLength(body)) },
				body,
			},
		));
	expect((await upload('\uFEFF' + after)).status).toBe(422);
	const uploaded = await upload(after);
	expect(uploaded.status).toBe(200);
	const artifact = { digest: createHash('sha256').update(after).digest('hex'), size: Buffer.byteLength(after) };
	expect(await uploaded.json()).toEqual({ artifact });
	const resubmit = () => prepare('/api/workflow/prepared', {
		executionId,
		files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), { path: lock, artifact }],
	});
	expect((await resubmit()).body).toEqual(result);
	const acknowledged = await submit(after);
	expect(acknowledged.status).toBe(200);
	expect(acknowledged.body).toEqual(result);
	expect((await submit(after + 'y')).status).toBe(422);

	const commits = repository.commits.size;
	await storage.put(key, { ...saved, preparation: pending });
	expect((await submit(after + 'y')).status).toBe(422);
	const resumed = await resubmit();
	expect(resumed.status).toBe(200);
	expect(resumed.body).toEqual(result);
	expect(repository.commits.size).toBe(commits);
	expect(world.github.head(repository)).toBe(checkpoint);
});

test('a distant planned change downloads only its authorized insert and replays the signed commit', async () => {
	const { repository, executionId, prepare, head, edits, bytes } = await beginVersionCommit(
		'parser',
		'',
		'',
		'  .minor_version = 6,\n',
	);
	const source = defined(world.github.file(repository, parserPath, head.sha));
	const after = source.replaceAll('= 6,', '= 7,');
	const splice = defined(edits.find(e => e.path === parserPath)?.splice);
	const artifact = defined(splice.artifact);
	expect(splice.insert).toBe('');
	expect(artifact.size).toBeGreaterThan(1_048_576);
	expect(bytes).toBeLessThan(16_384);
	const download = (path: string, digest = artifact.digest) =>
		prepare('/api/workflow/preparation-artifact?' + new URLSearchParams({ executionId, path, digest }));
	expect((await download('CHANGELOG.md')).status).toBe(403);
	expect((await download(parserPath, '0'.repeat(64))).status).toBe(403);
	const data = await download(parserPath);
	expect(data.status).toBe(200);
	expect(data.body === after.slice(splice.offset, splice.offset + artifact.size)).toBe(true);
	const submit = () => prepare('/api/workflow/prepared', {
		executionId,
		files: edits.map(e => e.splice ? { path: e.path, oid: e.splice.afterOid } : { path: e.path, content: e.after }),
	});
	const [key, content] = one([...world.artifacts.objects], 'planned artifact');
	world.artifacts.objects.delete(key);
	expect((await submit()).status).toBe(422);
	expect(world.github.head(repository)).toBe(head.sha);
	world.artifacts.objects.set(key, content);
	const first = await submit();
	expect(first.status).toBe(200);
	expect(world.github.file(repository, parserPath, world.github.head(repository)) === after).toBe(true);
	const count = repository.commits.size;
	expect((await submit()).body).toEqual(first.body);
	expect(repository.commits.size).toBe(count);
});

test('OIDC lockfile upload is scoped to the bound run and keeps bytes outside the journal', async () => {
	const { repository, executionId, prepare, edits, run, head } = await beginVersionCommit('regenerate');
	const path = 'package-lock.json';
	const body = ' '.repeat(1_200_000) + '{"lockfileVersion":3}';
	const artifact = { digest: createHash('sha256').update(body).digest('hex'), size: body.length };
	const identity = runIdentity(repository, run, 'prepare.yml');
	const token = await world.runToken(identity);
	const upload = (file: string, bearer: string) => world.handle(new Request(
		origin + '/api/workflow/preparation-artifact?'
			+ new URLSearchParams({ executionId, path: file, digest: artifact.digest }),
		{
			method: 'PUT',
			headers: { authorization: 'Bearer ' + bearer, 'content-length': String(body.length) },
			body,
		},
	));
	expect((await upload(path, await world.runToken({ ...identity, runId: 123456 }))).status).toBe(403);
	expect((await upload('package.json', token)).status).toBe(403);
	expect((await upload('other/bun.lock', token)).status).toBe(403);
	expect(world.artifacts.objects.size).toBe(0);
	const submit = () => prepare('/api/workflow/prepared', {
		executionId,
		files: [...edits.map(e => ({ path: e.path, content: e.after })), { path, artifact }],
	});
	expect((await submit()).status).toBe(422);
	expect(world.github.head(repository)).toBe(head.sha);
	expect(await (await upload(path, token)).json()).toEqual({ artifact });
	expect((await upload(path, token)).status).toBe(200);
	expect(world.artifacts.objects.size).toBe(1);
	const result = await submit();
	expect(result.status).toBe(200);
	expect(world.github.file(repository, path, world.github.head(repository)) === body).toBe(true);
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const persisted = await storage.get(`execution:${executionId}`);
	expect(JSON.stringify(persisted).length).toBeLessThan(16_384);
	expect(JSON.stringify(persisted)).toContain(artifact.digest);
	expect((await submit()).body).toEqual(result.body);
});

test('concurrent and retried uploads reserve storage before writing to R2', async () => {
	const { repository, executionId, run, prepare, edits } = await beginVersionCommit('regenerate');
	const path = 'package-lock.json';
	const token = await world.runToken(runIdentity(repository, run, 'prepare.yml'));
	const upload = (body: string, bearer = token) => world.handle(new Request(
		origin + '/api/workflow/preparation-artifact?' + new URLSearchParams({
			executionId,
			path,
			digest: createHash('sha256').update(body).digest('hex'),
		}),
		{
			method: 'PUT',
			headers: { authorization: 'Bearer ' + bearer, 'content-length': String(body.length) },
			body,
		},
	));
	const inputs = ['a'.repeat(40000), 'b'.repeat(40000)];
	const results = await Promise.all(inputs.map(body => upload(body)));
	expect(results.map(r => r.status).sort()).toEqual([200, 422]);
	const accepted = defined(inputs[results.findIndex(r => r.status === 200)]);
	expect((await upload(accepted)).status).toBe(200);
	expect(world.artifacts.objects.size).toBe(1);
	// The older JSON path can also externalize bytes. It shares the reservation.
	const conflicting = await prepare('/api/workflow/prepared', {
		executionId,
		files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), { path, content: 'c'.repeat(40000) }],
	});
	expect(conflicting.status).toBe(422);
	expect(world.artifacts.objects.size).toBe(1);
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = 'execution:' + executionId;
	const execution = decodeExecutionV1(await storage.get(key));
	const prep = execution.preparation;
	if (prep?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	expect(prep.uploads).toHaveLength(1);
	await storage.put(key, { ...execution, runAttempt: 2 });
	const second = await world.runToken({ ...runIdentity(repository, run, 'prepare.yml'), attempt: 2 });
	expect((await upload(accepted)).status).toBe(403);
	expect((await upload('e'.repeat(40000), second)).status).toBe(200);
	expect((await upload(accepted, second)).status).toBe(422);
	const rebound = decodeExecutionV1(await storage.get(key)).preparation;
	if (rebound?._tag !== 'Delegated') throw new Error('Missing new reservation');
	expect(rebound.uploads?.[0]).toMatchObject({ runAttempt: 2, priorBytes: 40000 });
	const uploads = ['one/bun.lock', 'two/bun.lock'].map((path, i) => ({
		path,
		artifact: { size: 4 * 1024 * 1024, digest: String(i).repeat(64) },
	}));
	await storage.put(key, { ...execution, preparation: { ...prep, uploads } });
	expect((await upload('d'.repeat(40000))).status).toBe(422);
	expect(world.artifacts.objects.size).toBe(2);
});

test.each(['inline', 'splice', 'artifact'])(
	'regenerated lockfiles replay across transports after %s acceptance',
	async first => {
		const { repository, executionId, prepare, edits, run, head } = await beginVersionCommit(
			'regenerate',
			' '.repeat(40000),
		);
		const path = 'package-lock.json';
		const token = await world.runToken(runIdentity(repository, run, 'prepare.yml'));
		const before = defined(world.github.file(repository, path, head.sha));
		const after = before.replaceAll('1.0.0', '0.7.0');
		const artifact = { digest: createHash('sha256').update(after).digest('hex'), size: Buffer.byteLength(after) };
		const upload = () => world.handle(new Request(
			origin + '/api/workflow/preparation-artifact?'
				+ new URLSearchParams({ executionId, path, digest: artifact.digest }),
			{
				method: 'PUT',
				headers: { authorization: 'Bearer ' + token, 'content-length': String(artifact.size) },
				body: after,
			},
		));
		const submit = (file: object) => prepare('/api/workflow/prepared', {
			executionId,
			files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), { path, ...file }],
		});
		const splice = (text: string) => defined(compactEdit({ path, before, after: text }).splice);
		const choices = new Map<string, object>([
			['inline', { content: after }],
			['splice', { splice: splice(after) }],
			['artifact', { artifact }],
		]);
		if (first === 'artifact') {
			expect((await upload()).status).toBe(200);
			expect((await submit({ content: 'small' })).status).toBe(422);
			expect((await submit({ splice: splice(before.replaceAll('1.0.0', '0.8.0')) })).status).toBe(422);
			expect(world.github.head(repository)).toBe(head.sha);
		}
		const storage = world.coordinators.instance(String(repository.id)).storage;
		const key = `execution:${executionId}`;
		if (first === 'inline') {
			// Earlier attempts consumed all 8 MiB. No additional writes are
			// permitted, even on a matching binary retry after acceptance.
			const current = decodeExecutionV1(await storage.get(key));
			const prior = current.preparation;
			if (prior?._tag !== 'Delegated') throw new Error('Missing preparation');
			const uploads = [{
				path,
				runId: 321,
				runAttempt: 1,
				artifact: { digest: 'a'.repeat(64), size: 4194304 },
				priorBytes: 4194304,
			}];
			await storage.put(key, { ...current, preparation: { ...prior, uploads } });
			expect((await upload()).status).toBe(422);
		}
		const result = await submit(defined(choices.get(first)));
		expect(result.status).toBe(200);
		const count = repository.commits.size;
		const saved = decodeExecutionV1(await storage.get(key));
		const prep = saved.preparation;
		if (prep?._tag !== 'Delegated') throw new Error('Expected saved preparation');
		const { result: _prior, ...pending } = prep;
		const writes = world.artifacts.objects.size;
		expect(writes).toBe(first === 'artifact' ? 1 : 0);
		expect((await upload()).status).toBe(200);
		expect(world.artifacts.objects.size).toBe(writes);
		for (const file of choices.values()) {
			expect((await submit(file)).body).toEqual(result.body);
			await storage.put(key, { ...saved, preparation: pending });
			expect((await submit(file)).body).toEqual(result.body);
		}
		expect((await submit({ content: after + 'x' })).status).toBe(422);
		expect(repository.commits.size).toBe(count);
		expect(world.artifacts.objects.size).toBe(writes);
	},
);

test('a splice retry uses accepted inline edits before the version PR has a checkpoint', async () => {
	const { repository, executionId, prepare, edits, head } = await beginVersionCommit('regenerate', '', '', '', true);
	const path = 'package-lock.json';
	const before = defined(world.github.file(repository, path, head.sha));
	const after = before.replaceAll('1.0.0', '0.7.0');
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = 'execution:' + executionId;
	const execution = decodeExecutionV1(await storage.get(key));
	const pending = execution.preparation;
	if (pending?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	const accepted = [...edits, { path, before, after }];
	expect(accepted.some(edit => edit.splice)).toBe(false);
	await storage.put(key, { ...execution, preparation: { ...pending, edits: accepted } });
	const pack = spyOn(RepositoryGateway.prototype, 'preparePack');
	try {
		const files = edits.map(edit => ({ path: edit.path, content: edit.after }));
		const splice = {
			beforeOid: digestText(before),
			afterOid: digestText(after),
			offset: 0,
			remove: before.length,
			size: before.length,
			insert: after,
		};
		expect((await prepare('/api/workflow/prepared', { executionId, files: [...files, { path, splice }] })).status).toBe(
			200,
		);
		expect(pack).not.toHaveBeenCalled();
	} finally {
		pack.mockRestore();
	}
});

test('a missing accepted lockfile can be restored before an inline retry resumes its packed checkpoint', async () => {
	const { repository, executionId, prepare, edits, run } = await beginVersionCommit('regenerate', '', '', '', true);
	const path = 'package-lock.json';
	const after = '{"version":"0.7.0","lockfileVersion":3,"packages":{"":{"version":"0.7.0"}}}';
	const branch = 'release/main/' + executionId;
	repository.refs.set('heads/' + branch, world.github.head(repository));
	const files = edits.map(edit => ({ path: edit.path, content: edit.after }));
	const { sha: packedHead } = world.github.push(
		repository,
		{ ...Object.fromEntries(files.map(file => [file.path, file.content])), [path]: after },
		'Prepared release',
		branch,
	);
	repository.refs.delete('heads/' + branch);
	const artifact = { digest: createHash('sha256').update(after).digest('hex'), size: Buffer.byteLength(after) };
	const token = await world.runToken(runIdentity(repository, run, 'prepare.yml'));
	const upload = (body: string, digest: string) => world.handle(new Request(
		origin + '/api/workflow/preparation-artifact?'
			+ new URLSearchParams({ executionId, path, digest }),
		{
			method: 'PUT',
			headers: {
				authorization: 'Bearer ' + token,
				'content-length': String(artifact.size),
			},
			body,
		},
	));
	expect((await upload(after, artifact.digest)).status).toBe(200);
	let pushes = 0;
	const pack = spyOn(RepositoryGateway.prototype, 'preparePack').mockImplementation(
		(_name, _token, _base, packedEdits) => {
			expect(packedEdits.find(edit => edit.path === path)?.splice?.artifact).toEqual(artifact);
			return Effect.succeed({
				head: packedHead,
				push: ref =>
					Effect.gen(function*() {
						if (++pushes === 1) return yield* upstream('github', 'lost connection before pushing');
						repository.refs.set(ref.replace('refs/', ''), packedHead);
					}),
			});
		},
	);
	const submit = (lock: object) => prepare('/api/workflow/prepared', {
		executionId,
		files: [...files, { path, ...lock }],
	});
	try {
		expect((await submit({ artifact })).status).toBe(502);
		const storage = world.coordinators.instance(String(repository.id)).storage;
		const pending = decodeExecutionV1(await storage.get('execution:' + executionId)).preparation;
		expect(pending?.head).toBe(packedHead);
		expect(repository.pulls).toHaveLength(0);
		const key = one([...world.artifacts.objects.keys()], 'lockfile artifact');
		world.artifacts.objects.delete(key);
		expect((await upload('x'.repeat(artifact.size), artifact.digest)).status).toBe(422);
		expect(world.artifacts.objects.has(key)).toBe(false);
		expect((await upload(after, artifact.digest)).status).toBe(200);
		expect(world.artifacts.objects.has(key)).toBe(true);
		expect((await submit({ content: after })).status).toBe(200);
		expect(one(repository.pulls, 'version PR').head.sha).toBe(packedHead);
		expect(pushes).toBe(2);
	} finally {
		pack.mockRestore();
	}
});

test('a failed JSON lockfile upload can be completed over binary transport without changing its reservation', async () => {
	const { repository, executionId, run, prepare, edits } = await beginVersionCommit('regenerate');
	const path = 'package-lock.json', body = 'z'.repeat(40000);
	const artifact = { digest: createHash('sha256').update(body).digest('hex'), size: Buffer.byteLength(body) };
	const files = edits.map(edit => ({ path: edit.path, content: edit.after }));
	const storage = world.coordinators.instance(String(repository.id)).storage;
	const key = 'execution:' + executionId;
	const put = spyOn(world.artifacts, 'put').mockImplementationOnce(async () => {
		throw new Error('R2 write interrupted');
	});
	try {
		expect(
			(await prepare('/api/workflow/prepared', { executionId, files: [...files, { path, content: body }] })).status,
		)
			.toBe(502);
	} finally {
		put.mockRestore();
	}
	const pending = decodeExecutionV1(await storage.get(key)).preparation;
	if (pending?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	expect(pending.uploads).toEqual([expect.objectContaining({ path, artifact, afterOid: digestText(body) })]);
	const upload = await world.handle(new Request(
		origin + '/api/workflow/preparation-artifact?'
			+ new URLSearchParams({ executionId, path, digest: artifact.digest }),
		{
			method: 'PUT',
			headers: {
				authorization: 'Bearer ' + await world.runToken(runIdentity(repository, run, 'prepare.yml')),
				'content-length': String(artifact.size),
			},
			body,
		},
	));
	expect(upload.status).toBe(200);
	const resumed = decodeExecutionV1(await storage.get(key)).preparation;
	if (resumed?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
	expect(resumed.uploads).toEqual(pending.uploads);
	expect((await prepare('/api/workflow/prepared', { executionId, files: [...files, { path, artifact }] })).status)
		.toBe(200);
});

test.each(['binary', 'legacy JSON'] as const)(
	'an untyped %s reservation does not admit a partial insert',
	async transport => {
		const { api, repository, executionId, prepare, edits, run, head } = await beginVersionCommit('regenerate');
		const path = 'package-lock.json';
		const before = defined(world.github.file(repository, path, head.sha));
		const after = before.replace('1.0.0', 'z'.repeat(40000));
		const splice = defined(compactEdit({ path, before, after }).splice);
		expect(splice.remove).toBeLessThan(splice.size);
		const artifact = {
			digest: createHash('sha256').update(splice.insert).digest('hex'),
			size: Buffer.byteLength(splice.insert),
		};
		const identity = runIdentity(repository, run, 'prepare.yml');
		const storage = world.coordinators.instance(String(repository.id)).storage;
		const key = 'execution:' + executionId;
		const submit = (call: typeof prepare, file: { content: string } | { artifact: typeof artifact }) =>
			call('/api/workflow/prepared', {
				executionId,
				files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), { path, ...file }],
			});

		if (transport === 'binary') {
			const upload = await world.handle(new Request(
				origin + '/api/workflow/preparation-artifact?'
					+ new URLSearchParams({ executionId, path, digest: artifact.digest }),
				{
					method: 'PUT',
					headers: {
						authorization: 'Bearer ' + await world.runToken(identity),
						'content-length': String(artifact.size),
					},
					body: splice.insert,
				},
			));
			expect(upload.status).toBe(200);
		} else {
			const put = spyOn(world.artifacts, 'put').mockImplementationOnce(async () => {
				throw new Error('R2 write interrupted');
			});
			try {
				expect((await submit(prepare, { content: after })).status).toBe(502);
			} finally {
				put.mockRestore();
			}
			const staged = decodeExecutionV1(await storage.get(key));
			if (staged.preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
			const { afterOid, ...legacy } = one(staged.preparation.uploads ?? [], 'staged reservation');
			expect(afterOid).toBe(splice.afterOid);
			await storage.put(key, { ...staged, preparation: { ...staged.preparation, uploads: [legacy] } });
		}

		// Both legacy routes stored the same fields. Treating the bytes as an
		// insert could replace the complete file reserved by the binary route.
		const saved = decodeExecutionV1(await storage.get(key));
		if (saved.preparation?._tag !== 'Delegated') throw new Error('Expected a delegated preparation');
		expect(saved.preparation.uploads).toEqual([{ path, artifact, runId: run.id, runAttempt: 1, priorBytes: 0 }]);
		const rejected = await submit(prepare, { content: after });
		expect(rejected.status).toBe(422);
		expect(JSON.stringify(rejected.body)).toContain('use Retry in the Beepboop dashboard');
		expect(world.github.head(repository)).toBe(head.sha);

		if (transport === 'binary') {
			expect((await submit(prepare, { artifact })).status).toBe(200);
			expect(world.github.file(repository, path, world.github.head(repository))).toBe(splice.insert);
		} else {
			run.status = 'completed';
			run.conclusion = 'failure';
			expect((await world.workflowRun(repository, run, 'failure', 'workflow_dispatch')).status).toBe(202);
			await world.wait(16_000);
			expect((await only(api, 'prepare')).state).toBe('failed');
			expect((await api('/api/executions/recover', { id: executionId, recovery: 'retry' })).status).toBe(200);
			expect(run.attempt).toBe(2);
			run.status = 'in_progress';
			const retry = bearer(world, await world.runToken({ ...identity, attempt: run.attempt }));
			expect((await retry('/api/workflow/begin', { executionId })).status).toBe(200);
			expect((await submit(retry, { content: after })).status).toBe(200);
			expect(world.github.file(repository, path, world.github.head(repository))).toBe(after);
		}
	},
);

test('an outstanding upload cannot be replaced by an inline submission while R2 is writing', async () => {
	const { repository, executionId, prepare, edits, run, head } = await beginVersionCommit('regenerate');
	const path = 'package-lock.json', body = 'changed';
	const token = await world.runToken(runIdentity(repository, run, 'prepare.yml'));
	const entered = Promise.withResolvers<void>(), release = Promise.withResolvers<void>();
	const put = world.artifacts.put.bind(world.artifacts);
	world.artifacts.put = async (...args) => {
		entered.resolve();
		await release.promise;
		return put(...args);
	};
	const upload = world.handle(new Request(
		origin + '/api/workflow/preparation-artifact?' + new URLSearchParams({
			executionId,
			path,
			digest: createHash('sha256').update(body).digest('hex'),
		}),
		{ method: 'PUT', headers: { authorization: 'Bearer ' + token, 'content-length': String(body.length) }, body },
	));
	const submit = (content: string) => prepare('/api/workflow/prepared', {
		executionId,
		files: [...edits.map(edit => ({ path: edit.path, content: edit.after })), { path, content }],
	});
	try {
		await entered.promise;
		expect((await submit('other')).status).toBe(422);
		expect(world.github.head(repository)).toBe(head.sha);
	} finally {
		release.resolve();
	}
	expect((await upload).status).toBe(200);
	expect((await submit(body)).status).toBe(200);
});
