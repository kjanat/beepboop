import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Cause, Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { RepositoryGateway } from '@/github/repository-gateway.ts';
import { distributionArtifactMaximumBytes, readDistributionArtifact } from '@/release/distribution/artifact.ts';

const repository = 'octo/widget';
const sourceSha = 'a'.repeat(40);
const runSha = 'b'.repeat(40);
const identity: RunIdentity = {
	repositoryId: 1,
	repository,
	ownerId: 1,
	actorId: 1,
	runId: 123,
	runAttempt: 2,
	sha: runSha,
	workflowSha: runSha,
	workflowRef: `${repository}/.github/workflows/publish.yml@refs/heads/master`,
	ref: 'refs/heads/master',
	event: 'workflow_dispatch',
	reusableWorkflowSha: null,
	deploymentEnvironment: null,
};
const mainPath = 'dist/main.mjs';
const postPath = 'dist/post.mjs';
const paths = [mainPath, postPath];
const main = Buffer.from([0, 0xff, 0xfe, 0x61]);
const post = Buffer.from('export const saved = true;\n');
const manifestPath = 'beepboop-distribution.json';
const manifest = (files = paths.map(path => ({ path, mode: '100644' }))) =>
	Buffer.from(JSON.stringify({ version: 1, files }));
const entries = { 'dist/main.mjs': main, 'dist/post.mjs': post, [manifestPath]: manifest() };
const workflowRun = { id: 123, repository_id: 1, head_sha: runSha };

class TokenGateway extends RepositoryGateway {
	override token() {
		return Effect.succeed('synthetic');
	}
}

function zip(files: Record<string, Uint8Array>, directories: string[] = []): Buffer {
	const directory = mkdtempSync(join(tmpdir(), 'beepboop-distribution-artifact-'));
	try {
		for (const path of directories) mkdirSync(join(directory, path), { recursive: true });
		for (const [path, content] of Object.entries(files)) {
			mkdirSync(dirname(join(directory, path)), { recursive: true });
			writeFileSync(join(directory, path), content);
			chmodSync(join(directory, path), 0o644);
		}
		const result = spawnSync('zip', ['-q', '-r', '-', '.'], { cwd: directory });
		if (result.status !== 0) throw new Error(`Could not create ZIP fixture: ${result.stderr.toString()}`);
		return result.stdout;
	} finally {
		rmSync(directory, { recursive: true, force: true });
	}
}

const archive = zip(entries);
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function fixture(options: {
	paths?: string[];
	archive?: Uint8Array;
	download?: Uint8Array | ReadableStream<Uint8Array>;
	metadata?: Partial<{
		id: number;
		digest: string;
		expired: boolean;
		size_in_bytes: number;
		created_at: string;
		workflow_run: typeof workflowRun;
	}>;
	startedAt?: string;
	currentAttempt?: number;
	downloadStatus?: number;
	sourceBytes?: Uint8Array;
} = {}) {
	const bytes = options.archive ?? archive;
	const hash = digest(bytes);
	const calls: { url: string; authorization: string | null }[] = [];
	const gateway = new TokenGateway(
		{ GITHUB_APP_ID: 'synthetic', GITHUB_APP_PRIVATE_KEY: '' },
		1,
		async (input, init) => {
			const url = new URL(String(input));
			calls.push({
				url: url.href,
				authorization: new Headers(init?.headers).get('authorization'),
			});
			if (url.pathname === `/repos/${repository}/actions/artifacts/456/zip`) {
				const body = options.download ?? bytes;
				return new Response(body instanceof ReadableStream ? body : new Uint8Array(body), {
					status: options.downloadStatus ?? 200,
				});
			}
			if (url.pathname === `/repos/${repository}/actions/artifacts/456`) {
				return Response.json({
					id: 456,
					digest: `sha256:${hash}`,
					expired: false,
					size_in_bytes: bytes.byteLength,
					created_at: '2026-11-17T12:01:00Z',
					workflow_run: workflowRun,
					...options.metadata,
				});
			}
			if (url.pathname === `/repos/${repository}/actions/runs/123/attempts/2`) {
				return Response.json({ run_started_at: options.startedAt ?? '2026-11-17T12:00:00Z' });
			}
			if (url.pathname === `/repos/${repository}/actions/runs/123`) {
				return Response.json({ run_attempt: options.currentAttempt ?? identity.runAttempt });
			}
			if (url.pathname.includes('/contents/')) {
				expect(url.searchParams.get('ref')).toBe(sourceSha);
				if (options.sourceBytes) return Response.json({ sha: 'c'.repeat(40), type: 'file' });
				return new Response(null, { status: 404 });
			}
			if (url.pathname === `/repos/${repository}/git/blobs/${'c'.repeat(40)}`) {
				return Response.json({
					encoding: 'base64',
					content: Buffer.from(options.sourceBytes ?? []).toString('base64'),
				});
			}
			throw new Error(`Unexpected artifact request: ${url.href}`);
		},
	);
	return {
		gateway,
		calls,
		run: () => Effect.runPromise(readDistributionArtifact(gateway, {
			artifact: { id: 456, digest: hash },
			identity,
			sourceSha,
			paths: options.paths ?? paths,
		})),
	};
}

test('distribution artifacts preserve uploaded bytes and read the authorized source through Git blobs', async () => {
	const before = Buffer.from([0, 0xff, 0x62]);
	const scenario = fixture({ sourceBytes: before });
	expect(await scenario.run()).toEqual([
		{
			path: mainPath,
			before: before.toString('base64'),
			after: main.toString('base64'),
			encoding: 'base64',
			mode: '100644',
		},
		{
			path: postPath,
			before: before.toString('base64'),
			after: post.toString('base64'),
			encoding: 'base64',
			mode: '100644',
		},
	]);
	expect(scenario.calls.find(call => call.url.endsWith('/456/zip'))).toEqual({
		url: `https://api.github.com/repos/${repository}/actions/artifacts/456/zip`,
		authorization: 'Bearer synthetic',
	});
});

test('new distribution files use empty reviewed source bytes', async () => {
	expect((await fixture().run()).map(file => file.before)).toEqual(['', '']);
});

test('distribution artifacts preserve manifest executable modes when upload-artifact normalizes ZIP files to 0644', async () => {
	const result = await fixture({
		archive: zip({
			...entries,
			[manifestPath]: manifest([{ path: mainPath, mode: '100755' }, { path: postPath, mode: '100644' }]),
		}),
	}).run();
	expect(result.map(file => ({ path: file.path, mode: file.mode }))).toEqual([
		{ path: mainPath, mode: '100755' },
		{ path: postPath, mode: '100644' },
	]);
});

test('distribution artifacts reject another repository, run, commit, or digest before downloading', async () => {
	for (const metadata of [
		{ workflow_run: { ...workflowRun, repository_id: 2 } },
		{ workflow_run: { ...workflowRun, id: 124 } },
		{ workflow_run: { ...workflowRun, head_sha: sourceSha } },
		{ digest: `sha256:${'0'.repeat(64)}` },
		{ expired: true },
		{ size_in_bytes: 8 * 1024 * 1024 + 1 },
	]) {
		const scenario = fixture({ metadata });
		await expect(scenario.run()).rejects.toThrow('does not belong to this workflow run and digest');
		expect(scenario.calls).toHaveLength(1);
	}
});

test('distribution artifacts reject uploads from an earlier workflow attempt', async () => {
	const scenario = fixture({ startedAt: '2026-11-17T12:02:00Z' });
	await expect(scenario.run()).rejects.toThrow('predates this workflow attempt');
	expect(scenario.calls.some(call => call.url.endsWith('/456/zip'))).toBe(false);
});

test('distribution artifacts reject a superseded attempt before downloading newer bytes', async () => {
	const scenario = fixture({
		currentAttempt: 3,
		metadata: { created_at: '2026-11-17T12:03:00Z' },
	});
	await expect(scenario.run()).rejects.toThrow('belongs to a different workflow attempt');
	expect(scenario.calls.some(call => call.url.endsWith('/456/zip'))).toBe(false);
});

test('distribution artifacts verify downloaded bytes independently of GitHub metadata', async () => {
	await expect(fixture({ download: Buffer.from('tampered') }).run()).rejects.toThrow('artifact digest mismatch');
});

test('distribution artifacts reject unconfigured files and require every configured file', async () => {
	await expect(fixture({ archive: zip({ ...entries, 'README.md': Buffer.from('unexpected') }) }).run())
		.rejects.toThrow('contains unconfigured files');
	await expect(fixture({ archive: zip({ 'dist/post.mjs': post, [manifestPath]: manifest() }) }).run())
		.rejects.toThrow('missing dist/main.mjs');
});

test('distribution uploads require the root manifest instead of accepting flattened two-path uploads', async () => {
	await expect(fixture({ archive: zip({ 'main.mjs': main, 'post.mjs': post }) }).run())
		.rejects.toThrow('requires a root beepboop-distribution.json manifest');
	const result = await fixture({ archive: zip(entries) }).run();
	expect(result.map(file => file.path)).toEqual(paths);
});

test('distribution manifests reject invalid modes, versions, and JSON', async () => {
	for (const content of [
		manifest([{ path: mainPath, mode: '120000' }, { path: postPath, mode: '100644' }]),
		Buffer.from(JSON.stringify({ version: 2, files: [] })),
		Buffer.from('not JSON'),
	]) {
		await expect(fixture({ archive: zip({ ...entries, [manifestPath]: content }) }).run())
			.rejects.toThrow('Invalid distribution artifact manifest');
	}
});

test('distribution manifests require exact configured paths without duplicate or extra entries', async () => {
	for (const files of [
		[{ path: mainPath, mode: '100644' }],
		[...paths, mainPath].map(path => ({ path, mode: '100644' })),
		[...paths, '../outside'].map(path => ({ path, mode: '100644' })),
		['main.mjs', 'post.mjs'].map(path => ({ path, mode: '100644' })),
	]) {
		await expect(fixture({ archive: zip({ ...entries, [manifestPath]: manifest(files) }) }).run())
			.rejects.toThrow('must declare every configured path exactly once');
	}
});

for (const nested of [false, true]) {
	test(`distribution artifacts support 64 configured files and both metadata files with directories ${nested}`, async () => {
		const configured = Array.from(
			{ length: 64 },
			(_, index) => nested ? `dir${index}/nested/file.mjs` : `file${index}.mjs`,
		);
		const files = Object.fromEntries(configured.map(path => [path, post]));
		const scenario = fixture({
			paths: configured,
			archive: zip({
				...files,
				[manifestPath]: manifest(configured.map(path => ({ path, mode: '100644' }))),
				'attestation.json': Buffer.from('{}'),
			}),
		});
		expect((await scenario.run()).map(file => file.path)).toEqual(configured);
	});
}

test('distribution artifacts reject invalid file budgets before any network requests', async () => {
	for (const configured of [[], [mainPath, mainPath], Array.from({ length: 65 }, (_, index) => `file${index}.mjs`)]) {
		const scenario = fixture({ paths: configured });
		await expect(scenario.run()).rejects.toThrow('require 1 to 64 distinct configured files');
		expect(scenario.calls).toEqual([]);
	}
});

test('distribution artifacts reject the reserved manifest path before any network requests', async () => {
	for (const path of [manifestPath, `${manifestPath}/main.mjs`]) {
		const scenario = fixture({ paths: [path] });
		await expect(scenario.run()).rejects.toThrow('reserved for artifact transport metadata');
		expect(scenario.calls).toEqual([]);
	}
});

test('distribution artifacts reject configured paths needing more than 128 directories before network requests', async () => {
	const scenario = fixture({
		paths: [`${Array.from({ length: 129 }, (_, index) => `dir${index}`).join('/')}/file.mjs`],
	});
	await expect(scenario.run()).rejects.toThrow('paths require more than 128 directories');
	expect(scenario.calls).toEqual([]);
});

test('distribution ZIP metadata entries have a separate bounded directory budget', async () => {
	const directories = Array.from({ length: 129 }, (_, index) => `extra${index}`);
	await expect(fixture({ archive: zip(entries, directories) }).run()).rejects.toThrow('exceeds 128 directory entries');
});

test('distribution ZIP file entries remain bounded independently of directory entries', async () => {
	const extra = Object.fromEntries(Array.from({ length: 64 }, (_, index) => [`extra${index}`, post]));
	await expect(fixture({ archive: zip({ ...entries, ...extra }) }).run()).rejects.toThrow('exceeds 66 file entries');
});

test('distribution artifacts reject missing, empty and oversized manifests', async () => {
	for (const content of [undefined, Buffer.alloc(0), Buffer.alloc(65_537, ' ')]) {
		const files = { [mainPath]: main, [postPath]: post, ...(content === undefined ? {} : { [manifestPath]: content }) };
		await expect(fixture({ archive: zip(files) }).run()).rejects.toThrow(
			'requires a root beepboop-distribution.json manifest',
		);
	}
});

test('distribution artifacts accept a valid manifest at the 64 KiB boundary', async () => {
	const content = Buffer.alloc(65_536, ' ');
	manifest().copy(content);
	const result = await fixture({ archive: zip({ ...entries, [manifestPath]: content }) }).run();
	expect(result.map(file => file.path)).toEqual(paths);
});

test('distribution downloads read the archive after GitHub redirects to storage', async () => {
	using storage = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		fetch: () => new Response(new Uint8Array(archive)),
	});
	using api = Bun.serve({
		hostname: '127.0.0.1',
		port: 0,
		fetch: () => Response.redirect(storage.url.href, 307),
	});
	const gateway = new TokenGateway(
		{ GITHUB_APP_ID: 'synthetic', GITHUB_APP_PRIVATE_KEY: '' },
		1,
		(_input, init) => fetch(api.url, init),
	);
	const bytes = await Effect.runPromise(gateway.downloadWorkflowArtifact(repository, 456, 'synthetic', archive.length));
	expect(digest(bytes)).toBe(digest(archive));
});

test('distribution downloads report the HTTP status when the archive is unavailable', async () => {
	await expect(fixture({ downloadStatus: 404 }).run()).rejects.toThrow('GitHub HTTP 404 downloading workflow artifact');
});

test('distribution downloads retain fetch and response read failures as retryable GitHub errors', async () => {
	const reset = new TypeError('fetch failed', {
		cause: Object.assign(new Error('socket closed'), { code: 'ECONNRESET' }),
	});
	const timeout = new DOMException('storage read timed out', 'TimeoutError');
	for (const cause of [reset, timeout]) {
		const gateway = new TokenGateway({ GITHUB_APP_ID: 'synthetic', GITHUB_APP_PRIVATE_KEY: '' }, 1, async () => {
			if (cause === reset) throw cause;
			return new Response(new ReadableStream<Uint8Array>({ start: controller => controller.error(cause) }));
		});
		const failure = await Effect.runPromise(
			Effect.flip(gateway.downloadWorkflowArtifact(repository, 456, 'synthetic', 100)),
		);
		expect(failure.problem).toEqual({ code: 'upstream', service: 'github', retryable: true });
		expect(failure.message).toBe('GitHub unreachable downloading workflow artifact');
		expect(failure.cause).toBe(cause);
		expect(failure.detail).toContain(cause === reset ? 'ECONNRESET' : 'storage read timed out');
	}
});

test('distribution download diagnostics omit signed URLs and credentials from logs and API errors', async () => {
	const url = 'https://storage.test/archive?sig=private-signature&expires=123';
	for (const cause of [
		new TypeError(`connection reset ${url}`, {
			cause: new Error('Authorization: Bearer private-credential\nrequest token private-token'),
		}),
		Object.assign(new TypeError('connection reset'), { url, headers: { authorization: 'Bearer private-token' } }),
	]) {
		const gateway = fixture({
			download: new ReadableStream<Uint8Array>({ start: controller => controller.error(cause) }),
		}).gateway;
		const failure = await Effect.runPromise(
			Effect.flip(gateway.downloadWorkflowArtifact(repository, 456, 'private-token', 100)),
		);
		const logs = Cause.pretty(Cause.fail(failure));
		expect(failure.detail).toContain('connection reset');
		expect(logs).toContain('connection reset');
		expect(failure.message).toBe('GitHub unreachable downloading workflow artifact');
		expect(logs + JSON.stringify(failure)).not.toMatch(/private-|[?]sig=|expires=/);
	}
});

test('distribution downloads stop and cancel the response stream at the size limit', async () => {
	let cancelled = false;
	let sent = false;
	const stream = new ReadableStream<Uint8Array>({
		pull(controller) {
			controller.enqueue(new Uint8Array(sent ? 1 : 8 * 1024 * 1024));
			sent = true;
		},
		cancel() {
			cancelled = true;
		},
	});
	const scenario = fixture({ download: stream });
	await expect(
		Effect.runPromise(
			scenario.gateway.downloadWorkflowArtifact(repository, 456, 'synthetic', distributionArtifactMaximumBytes),
		),
	)
		.rejects.toThrow(`Workflow artifact exceeds ${distributionArtifactMaximumBytes} bytes`);
	expect(cancelled).toBe(true);
});
