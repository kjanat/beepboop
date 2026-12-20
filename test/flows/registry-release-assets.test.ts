import { expect, test } from 'bun:test';
import { begin, configuredOperationNamed, runAction, runIdentity } from '@root/test/support/actions.ts';
import { durableObjectState } from '@root/test/support/do-storage.ts';
import { ownerId } from '@root/test/support/github.ts';
import { one } from '@root/test/support/lists.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { editableConfiguration, publishWorkflow } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { zip } from '@root/test/support/zip.ts';
import { Effect, Result } from 'effect';
import { Automation } from '@/automation/service.ts';
import { parseRepositoryConfiguration } from '@/domain/configuration/presets.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { releaseSchema } from '@/github/resources.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { maxArchiveBytes, registryReleaseAsset } from '@/publication/registries/release-asset.ts';
import { createExecution } from '@/release/domain/execution/execution.ts';
import { executionId } from '@/release/domain/identity-keys.ts';
import { AutomationCoordinator } from '@/server/durable/automation-coordinator.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const asset = 'widget-1.0.0.tgz';
const bytes = 'published widget';
const digest = (body: string | Uint8Array) => 'sha256:' + new Bun.CryptoHasher('sha256').update(body).digest('hex');

async function release(names = ['widget'], artifact?: Uint8Array, downloadError?: Error) {
	const packages = names.map(name => 'pkg:npm/' + name);
	const config = editableConfiguration();
	config.streams.main.packages = packages;
	config.streams.main.mustPublish = packages;
	config.streams.main.release.workflow.publications = packages;
	if (artifact) config.streams.main.release.workflow.outputs = [{ id: 'widget', kind: 'package' }];
	config.streams.main.workflows = {
		'github-release': {
			file: 'github-release.yml',
			mode: 'dispatch',
			needs: ['release'],
			...(artifact ? { artifactInputs: [{ operation: 'release', output: 'widget' }] } : {}),
			releaseAssets: packages,
			publications: ['pkg:github/octo/widget'],
		},
	};
	const repository = world.github.create('octo/widget', {
		'package.json': JSON.stringify({ name: 'widget', version: '1.0.0', workspaces: ['packages/*'] }),
		...Object.fromEntries(
			names.slice(1).map(name => [`packages/${name}/package.json`, JSON.stringify({ name, version: '1.0.0' })]),
		),
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/publish.yml': publishWorkflow,
		'.github/workflows/github-release.yml': publishWorkflow,
	});
	for (const name of names) {
		const integrity = 'sha512-' + new Bun.CryptoHasher('sha512').update('published ' + name).digest('base64');
		world.npm.publish(name, '1.0.0', 'latest', integrity);
	}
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
	if (artifact) {
		parent.artifacts.push({
			runId: parent.runId,
			id: 501,
			name: 'widget',
			digest: digest(artifact),
			expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
		});
	}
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
	const id = await world.run(executionId(repository.id, parent.stream, 'github-release', parent.trigger));
	const downloads: string[] = [], uploads: string[] = [];
	const files = new Map<string, string>();
	const metadata = new Map<string, { digest: string; size: number }>();
	const draft = () => one(repository.releases, 'draft');
	world.network.serve('registry.npmjs.org', request => {
		const url = new URL(request.url);
		if (!url.pathname.includes('/-/')) return world.npm.handle(request);
		const filename = url.pathname.split('/').at(-1) ?? '';
		downloads.push(filename);
		if (downloadError) throw downloadError;
		const content = files.get(filename);
		return content === undefined ? new Response(null, { status: 404 }) : new Response(content);
	});
	world.network.serve('uploads.github.com', async request => {
		const url = new URL(request.url);
		expect(url.pathname).toBe('/repos/octo/widget/releases/' + draft().id + '/assets');
		const name = url.searchParams.get('name') ?? '';
		const body = await request.text();
		uploads.push(body);
		metadata.set(name, { digest: digest(body), size: body.length });
		draft().assets = [...metadata.keys()];
		return Response.json(
			{ id: uploads.length, name, state: 'uploaded', content_type: 'application/gzip' },
			{ status: 201 },
		);
	});
	world.network.serve('api.github.com', async request => {
		if (artifact && new URL(request.url).pathname.endsWith('/actions/artifacts/501')) {
			return Response.json({
				id: 501,
				name: 'widget',
				digest: digest(artifact),
				expired: false,
				workflow_run: { id: parent.runId, repository_id: repository.id, head_sha: sourceSha },
			});
		}
		if (artifact && new URL(request.url).pathname.endsWith('/actions/artifacts/501/zip')) {
			if (downloadError) throw downloadError;
			return new Response(new Uint8Array(artifact));
		}
		const response = await world.github.handle(request);
		if (
			request.method !== 'GET' || !new URL(request.url).pathname.includes('/releases/') || !metadata.size
			|| !response.ok
		) return response;
		const release = decodeSync(releaseSchema, await response.json());
		return Response.json({
			...release,
			assets: release.assets.map(entry => ({ ...entry, ...metadata.get(entry.name) })),
		});
	});
	const start = async () => {
		const run = one(
			repository.runs.filter(run => run.path === '.github/workflows/github-release.yml'),
			'GitHub release run',
		);
		expect(run.inputs.beepboop_execution_id).toBe(id);
		run.status = 'in_progress';
		const identity = runIdentity(repository, run, 'github-release.yml');
		await begin(world, identity, id, 'main', configuredOperationNamed('github-release'));
		return () => runAction(world, 'publish-release', identity, { EXECUTION_ID: id });
	};
	return {
		id,
		repository,
		sourceSha,
		downloads,
		uploads,
		files,
		metadata,
		draft,
		start,
		consumer: () => world.coordinator(repository).execution(id),
		producer: () => world.coordinator(repository).execution(parent.id),
	};
}

test('the draft waits across a coordinator restart for each exact tarball without rerunning npm', async () => {
	const { repository, downloads, uploads, files, draft, start, producer, consumer } = await release([
		'widget',
		'helper',
	]);
	files.set(asset, bytes);
	await world.wait(90_000);
	const settled = await producer();
	expect(settled?.state).toBe('succeeded');
	expect(uploads).toEqual([bytes]);
	expect(repository.runs).toHaveLength(1);
	expect(draft().draft).toBe(true);
	const pending = await consumer();
	expect(pending?.reason).toContain('helper-1.0.0.tgz (Registry returned HTTP 404)');
	expect(pending?.archives?.[0]?.receipt).toEqual({ assetId: 1, digest: digest(bytes), size: bytes.length });
	const instance = world.coordinators.instance(String(repository.id));
	await AutomationCoordinator.dispose(instance.object);
	instance.object = new AutomationCoordinator(
		durableObjectState(instance.name, instance.storage),
		world.env,
		world.application,
	);
	files.clear();
	await world.wait(180_000);
	expect((await consumer())?.archives?.[1]?.deadline).toBe(pending?.archives?.[1]?.deadline);
	expect(repository.runs).toHaveLength(1);
	files.set('helper-1.0.0.tgz', 'published helper');
	await world.wait(45_000);
	expect(uploads).toEqual([bytes, 'published helper']);
	expect(downloads.filter(name => name === asset)).toHaveLength(1);
	const count = downloads.length;
	files.clear();
	const publish = await start();
	await publish();
	expect(draft().draft).toBe(false);
	expect(downloads).toHaveLength(count);
	expect(repository.runs).toHaveLength(2);
	expect(await producer()).toEqual(settled);
});

test('a late archive resumes the GitHub release automatically after fast polling ends', async () => {
	const { repository, draft, downloads, uploads, consumer, producer, files } = await release();
	await world.wait(12 * 60_000);
	expect(await consumer()).toMatchObject({
		state: 'ready',
		reason: expect.stringContaining(`${asset} (Registry returned HTTP 404)`),
	});
	const published = await producer();
	expect(published?.state).toBe('succeeded');
	expect(repository.runs).toHaveLength(1);
	expect(draft().draft).toBe(true);
	expect(uploads).toEqual([]);
	const count = downloads.length;
	files.set(asset, bytes);
	await world.wait(60_000);
	expect(downloads).toHaveLength(count);
	await world.wait(10 * 60_000);
	expect(downloads).toHaveLength(count + 1);
	expect(uploads).toEqual([bytes]);
	expect(repository.runs).toHaveLength(2);
	expect(await producer()).toEqual(published);
});

test.each(['registry', 'artifact'])(
	'a %s download failure retains safe diagnostics until the operator cancels',
	async source => {
		const error = new TypeError('fetch failed https://storage.test/archive?sig=private-signature', {
			cause: Object.assign(new Error('socket closed'), { code: 'ECONNRESET' }),
		});
		const { consumer, id, repository } = await release(
			['widget'],
			source === 'artifact' ? new Uint8Array([1]) : undefined,
			error,
		);
		const logged = loggedErrors();
		await world.wait(20_000);
		const pending = await consumer();
		expect(pending?.reason).toContain('https://storage.test/archive');
		expect(pending?.archives?.[0]?.observation?.match(/ECONNRESET/g)).toHaveLength(1);
		world.advance(10 * 60_000);
		await world.wait(1);
		const waiting = await consumer();
		expect(waiting?.reason).toMatch(/Waiting.*ECONNRESET/);
		await world.coordinator(repository).cancel(id, { kind: 'admin', subject: String(ownerId) });
		await world.wait(11 * 60_000);
		expect((await consumer())?.state).toBe('cancelled');
		const events = logged.events();
		expect(events).toHaveLength(2);
		expect(events).toContainEqual(expect.objectContaining({
			event: 'release.archive-transfer-failed',
			archive: asset,
			cause: expect.stringContaining('ECONNRESET'),
		}));
		expect(JSON.stringify([events, pending, waiting])).not.toContain('private-signature');
	},
);

test('a permanent registry refusal stops the release with the HTTP status', async () => {
	const { consumer, uploads, repository } = await release();
	world.network.serve(
		'registry.npmjs.org',
		request =>
			new URL(request.url).pathname.includes('/-/') ? new Response(null, { status: 403 }) : world.npm.handle(request),
	);
	await world.wait(30_000);
	expect(await consumer()).toMatchObject({ state: 'failed', reason: `Downloading ${asset} returned HTTP 403` });
	expect(uploads).toEqual([]);
	expect(repository.runs).toHaveLength(1);
});

test.each([bytes, 'other build'])('a declared package artifact must match the npm publication (%s)', async body => {
	const artifact = zip({ [asset]: Buffer.from(body) });
	const { uploads, downloads, start, draft, consumer } = await release(['widget'], artifact);
	await world.wait(30_000);
	expect(downloads).toEqual([]);
	if (body === bytes) {
		expect(uploads).toEqual([bytes]);
		const publish = await start();
		await publish();
		expect(draft().draft).toBe(false);
	} else {
		expect(uploads).toEqual([]);
		expect(await consumer()).toMatchObject({ state: 'failed', reason: 'Registry digest mismatch for ' + asset });
	}
});

test.each([
	{ status: 422, state: 'failed', attempts: 1 },
	{ status: 429, state: 'ready', attempts: 2 },
])('a GitHub upload returning HTTP $status leaves the draft unpublished', async ({ status, state, attempts }) => {
	const { files, draft, consumer, repository } = await release();
	files.set(asset, bytes);
	world.network.serve('uploads.github.com', () => new Response(null, { status }));
	await world.wait(55_000);
	expect(await consumer()).toMatchObject({
		state,
		reason: expect.stringContaining(`HTTP ${status} uploading release asset`),
	});
	expect(world.network.log.filter(entry => entry.host === 'uploads.github.com')).toHaveLength(attempts);
	expect(repository.runs).toHaveLength(1);
	expect(draft().draft).toBe(true);
});

test('a file already on the draft needs source verification before reuse', async () => {
	const { files, draft, metadata, uploads, downloads, start } = await release();
	await world.wait(20_000);
	draft().assets = [asset];
	metadata.set(asset, { digest: digest(bytes), size: bytes.length });
	await world.wait(40_000);
	expect(draft().draft).toBe(true);
	files.set(asset, bytes);
	await world.wait(40_000);
	expect(downloads.length).toBeGreaterThan(1);
	const publish = await start();
	await publish();
	expect(uploads).toEqual([]);
	expect(draft().draft).toBe(false);
});

test('an archive with conflicting bytes fails immediately without uploading or dispatching', async () => {
	const { files, uploads, downloads, consumer, repository } = await release();
	files.set(asset, 'different bytes');
	await world.wait(120_000);
	expect(await consumer()).toMatchObject({ state: 'failed', reason: 'Registry digest mismatch for ' + asset });
	expect(downloads).toEqual([asset]);
	expect(uploads).toEqual([]);
	expect(repository.runs).toHaveLength(1);
});

test('publication checks the original tag and the exact GitHub receipt even during registry outage', async () => {
	const { files, draft, downloads, uploads, repository, sourceSha, metadata, start } = await release();
	files.set(asset, bytes);
	await world.wait(25_000);
	files.clear();
	const publish = await start();
	world.github.recordTag(repository, 'v1.0.0', 'c'.repeat(40), sourceSha, true);
	await expect(publish()).rejects.toThrow('Release tag changed');
	world.github.recordTag(repository, 'v1.0.0', 'b'.repeat(40), sourceSha, true);
	metadata.set(asset, { digest: 'sha256:' + '0'.repeat(64), size: bytes.length });
	await expect(publish()).rejects.toThrow('mismatched GitHub release asset');
	metadata.set(asset, { digest: digest(bytes), size: bytes.length + 1 });
	await expect(publish()).rejects.toThrow('mismatched GitHub release asset');
	expect(draft().draft).toBe(true);
	metadata.set(asset, { digest: digest(bytes), size: bytes.length });
	await publish();
	expect(downloads).toEqual([asset]);
	expect(uploads).toEqual([bytes]);
	expect(draft().draft).toBe(false);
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
	const download = (digest: string, response = new Response(bytes)) =>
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
					return response;
				},
			),
		);
	const asset = await download(checksum);
	expect(asset?.name).toBe('widget-1.0.0.crate');
	expect(asset?.digest).toBe('sha256:' + checksum);
	await expect(download('0'.repeat(64))).rejects.toThrow();
	const over = new Uint8Array(maxArchiveBytes + 4096);
	await expect(download(checksum, new Response(over))).rejects.toThrow(`received at least ${over.byteLength} bytes`);
	const reported = over.byteLength * 2;
	await expect(download(checksum, new Response(over, { headers: { 'content-length': String(reported) } })))
		.rejects.toThrow(`registry reported ${reported} bytes`);
	const cause = new Error('socket closed during transfer');
	const broken = new Response(new ReadableStream<Uint8Array>({ start: controller => controller.error(cause) }));
	const failure = await download(checksum, broken).catch((error: unknown) => error);
	expect(failure).toMatchObject({
		message: 'Could not download widget-1.0.0.crate from the registry: socket closed during transfer',
		detail: cause.message,
		cause,
	});
});
