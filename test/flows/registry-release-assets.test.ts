import { expect, test } from 'bun:test';
import { begin, configuredOperationNamed, runAction, runIdentity } from '@root/test/support/actions.ts';
import { one } from '@root/test/support/lists.ts';
import { editableConfiguration, publishWorkflow } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Result } from 'effect';
import { Automation } from '@/automation/service.ts';
import { parseRepositoryConfiguration } from '@/domain/configuration/presets.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { releaseSchema } from '@/github/resources.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { registryReleaseAsset } from '@/publication/registries/release-asset.ts';
import { createExecution } from '@/release/domain/execution/execution.ts';

let world: World;
eachWorld(created => {
	world = created;
});

test('GitHub publication verifies the package from the completed npm operation before publishing its draft', async () => {
	const config = editableConfiguration();
	config.streams.main.workflows = {
		'github-release': {
			file: 'github-release.yml',
			mode: 'dispatch',
			needs: ['release'],
			releaseAssets: ['pkg:npm/widget'],
			publications: ['pkg:github/octo/widget'],
		},
	};
	const repository = world.github.create('octo/widget', {
		'package.json': JSON.stringify({ name: 'widget', version: '1.0.0' }),
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/publish.yml': publishWorkflow,
		'.github/workflows/github-release.yml': publishWorkflow,
	});
	const bytes = 'published widget';
	const integrity = 'sha512-' + new Bun.CryptoHasher('sha512').update(bytes).digest('base64');
	world.npm.publish('widget', '1.0.0', 'latest', integrity);
	const app = await world.run(Automation);
	const ready = await world.run(requireReady(await world.run(app.catalog.discover(repository.name, repository.id))));
	const sourceSha = ready.sha, version = '1.0.0';
	const parent = await world.run(
		createExecution(ready, {
			stream: defaultStreamName,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version },
			sourceSha,
			version,
		}),
	);
	parent.state = 'running';
	parent.runId = 9001;
	parent.runAttempt = 1;
	repository.runs.push({
		id: 9001,
		path: '.github/workflows/publish.yml',
		event: 'workflow_dispatch',
		headSha: sourceSha,
		headBranch: 'master',
		status: 'completed',
		conclusion: 'success',
		attempt: 1,
		title: 'Check',
		inputs: {},
	});
	world.github.recordTag(repository, 'v1.0.0', 'b'.repeat(40), sourceSha, true);
	expect(repository.releases).toHaveLength(0);
	const coordinator = world.coordinator(repository);
	await coordinator.enqueue(parent);
	await world.wait(20_000);
	const draft = one(repository.releases, 'draft');
	const run = one(
		repository.runs.filter(run => run.path === '.github/workflows/github-release.yml'),
		'GitHub release run',
	);
	run.status = 'in_progress';
	const identity = runIdentity(repository, run, 'github-release.yml');
	const id = run.inputs.beepboop_execution_id;
	if (typeof id !== 'string') throw new Error('Missing execution');
	await begin(world, identity, id, 'main', configuredOperationNamed('github-release'));
	const asset = 'widget-1.0.0.tgz';
	let tarball = 'different bytes';
	const methods: string[] = [];
	world.network.serve('registry.npmjs.org', request => {
		methods.push(request.method);
		return new URL(request.url).pathname === '/widget/-/' + asset ? new Response(tarball) : world.npm.handle(request);
	});
	const uploads: string[] = [];
	world.network.serve('uploads.github.com', async request => {
		const url = new URL(request.url);
		expect(url.pathname).toBe('/repos/octo/widget/releases/' + draft.id + '/assets');
		expect(url.searchParams.get('name')).toBe(asset);
		uploads.push(await request.text());
		if (uploads.length === 1) return new Response(null, { status: 422 });
		// A replacement tag can point to the same commit but carry a different signature.
		world.github.recordTag(repository, 'v1.0.0', 'c'.repeat(40), sourceSha, false);
		draft.assets = [asset];
		return Response.json({ id: 1, name: asset, state: 'uploaded', content_type: 'application/gzip' }, { status: 201 });
	});
	const correctDigest = 'sha256:' + new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
	let digest = correctDigest;
	world.network.serve('api.github.com', async request => {
		const response = await world.github.handle(request);
		if (
			request.method !== 'GET' || !new URL(request.url).pathname.endsWith('/releases/' + draft.id)
			|| !draft.assets?.length
		) return response;
		const release = decodeSync(releaseSchema, await response.json());
		return Response.json({ ...release, assets: release.assets.map(entry => ({ ...entry, digest })) });
	});
	const publish = () => runAction(world, 'publish-release', identity, { EXECUTION_ID: id });
	await expect(publish()).rejects.toThrow('Registry digest mismatch');
	expect(uploads).toEqual([]);
	expect(draft.draft).toBe(true);
	tarball = bytes;
	await expect(publish()).rejects.toThrow('uploading release asset');
	expect(uploads).toEqual([bytes]);
	expect(draft.draft).toBe(true);
	await expect(publish()).rejects.toThrow('Release tag changed');
	expect(draft.draft).toBe(true);
	world.github.recordTag(repository, 'v1.0.0', 'b'.repeat(40), sourceSha, true);
	digest = 'sha256:' + '0'.repeat(64);
	await expect(publish()).rejects.toThrow('mismatched GitHub release asset');
	expect(uploads).toEqual([bytes, bytes]);
	expect(draft.draft).toBe(true);
	digest = correctDigest;
	await publish();
	expect(uploads).toEqual([bytes, bytes]);
	expect(new Set(methods)).toEqual(new Set(['GET']));
	expect(repository.releases).toEqual([draft]);
	expect(draft.draft).toBe(false);
});

test('release assets require one upstream publisher and a dispatched GitHub destination', () => {
	const config = editableConfiguration();
	const release = {
		file: 'github-release.yml',
		mode: 'dispatch',
		needs: ['release'],
		releaseAssets: ['pkg:npm/widget'],
		publications: ['pkg:github/octo/widget'],
	};
	const valid = (change: Partial<typeof release>) => {
		config.streams.main.workflows = { 'github-release': { ...release, ...change } };
		return Result.isSuccess(parseRepositoryConfiguration(config));
	};
	expect(valid({})).toBe(true);
	expect(valid({ mode: 'observe' })).toBe(false);
	expect(valid({ needs: [] })).toBe(false);
	expect(valid({ publications: [] })).toBe(false);
	expect(valid({ releaseAssets: ['pkg:npm/other'] })).toBe(false);
	expect(valid({ releaseAssets: ['pkg:npm/widget', 'pkg:npm/widget'] })).toBe(false);
});

test('Cargo archive verification uses the registry checksum and the same GitHub digest', async () => {
	const bytes = 'published crate';
	const checksum = new Bun.CryptoHasher('sha256').update(bytes).digest('hex');
	const download = (digest: string) =>
		Effect.runPromise(
			registryReleaseAsset(
				{
					id: 'pkg:cargo/widget',
					manager: 'cargo',
					name: 'widget',
					version: '1.0.0',
					required: true,
					outcome: 'succeeded',
					digest,
				},
				async url => {
					expect(String(url)).toBe('https://static.crates.io/crates/widget/widget-1.0.0.crate');
					return new Response(bytes);
				},
			),
		);
	const asset = await download(checksum);
	expect(asset.name).toBe('widget-1.0.0.crate');
	expect(asset.digest).toBe('sha256:' + checksum);
	await expect(download('0'.repeat(64))).rejects.toThrow();
});

test('registry transfers use Worker-compatible manual redirects and reject the redirect body', async () => {
	const bytes = 'archive';
	const digest = 'sha512-' + new Bun.CryptoHasher('sha512').update(bytes).digest('base64');
	const transfer = registryReleaseAsset(
		{
			id: 'pkg:npm/%40octo/widget',
			manager: 'npm',
			name: '@octo/widget',
			version: '1.0.0',
			required: true,
			outcome: 'succeeded',
			digest,
		},
		async (url, init) => {
			expect(init?.redirect).toBe('manual');
			expect(String(url)).toBe('https://registry.npmjs.org/@octo/widget/-/widget-1.0.0.tgz');
			return new Response(bytes, { status: 302, headers: { location: 'https://other.example/file' } });
		},
	);
	await expect(Effect.runPromise(transfer)).rejects.toThrow('HTTP 302');
});
