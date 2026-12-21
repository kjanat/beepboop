import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { zip } from '@root/test/support/zip.ts';
import { Cause, Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { downloadWorkflowArtifact } from '@/github/artifacts.ts';
import { RepositoryGateway } from '@/github/repository-gateway.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import {
	distributionArtifactMaximumBytes as limit,
	readDistributionArtifact,
} from '@/release/distribution/artifact.ts';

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
const manifest = (names = paths, mode = '100644') => Buffer.from(JSON.stringify({
	version: 1,
	files: names.map(path => ({ path, mode: path === mainPath ? mode : '100644' })),
}));
const files = { [mainPath]: main, [postPath]: post };
const entries = { ...files, [manifestPath]: manifest() };
const workflowRun = { id: 123, repository_id: 1, head_sha: runSha };
const metadata = {
	id: 456,
	created_at: '2026-11-17T12:01:00Z',
	expired: false,
	workflow_run: workflowRun,
};
const artifactPath = `/repos/${repository}/actions/artifacts/456`;

class TokenGateway extends RepositoryGateway {
	override token() {
		return Effect.succeed('synthetic');
	}
}

const archive = zip(entries);
const digest = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

function fixture(options: {
	paths?: string[];
	archive?: Uint8Array;
	download?: Response;
	metadata?: Partial<typeof metadata & { digest: string; size_in_bytes: number }>;
	startedAt?: string;
	currentAttempt?: number;
	sourceBytes?: Uint8Array;
} = {}) {
	const bytes = options.archive ?? archive;
	const hash = digest(bytes);
	const calls: Request[] = [];
	const gateway = new TokenGateway(
		{ GITHUB_APP_ID: 'synthetic', GITHUB_APP_PRIVATE_KEY: '' },
		1,
		async (input, init) => {
			const request = new Request(input, init);
			calls.push(request);
			const { pathname, searchParams } = new URL(request.url);
			if (pathname === artifactPath + '/zip') return options.download ?? new Response(new Uint8Array(bytes));
			if (pathname === artifactPath) {
				return Response.json({
					...metadata,
					digest: `sha256:${hash}`,
					size_in_bytes: bytes.byteLength,
					...options.metadata,
				});
			}
			if (pathname === `/repos/${repository}/actions/runs/123/attempts/2`) {
				return Response.json({ run_started_at: options.startedAt ?? '2026-11-17T12:00:00Z' });
			}
			if (pathname === `/repos/${repository}/actions/runs/123`) {
				return Response.json({ run_attempt: options.currentAttempt ?? identity.runAttempt });
			}
			if (pathname.includes('/contents/')) {
				expect(searchParams.get('ref')).toBe(sourceSha);
				if (options.sourceBytes) return Response.json({ sha: 'c'.repeat(40), type: 'file' });
				return new Response(null, { status: 404 });
			}
			if (pathname === `/repos/${repository}/git/blobs/${'c'.repeat(40)}`) {
				return Response.json({
					encoding: 'base64',
					content: Buffer.from(options.sourceBytes ?? []).toString('base64'),
				});
			}
			throw new Error(`Unexpected artifact request: ${request.url}`);
		},
	);
	const run = () => Effect.runPromise(readDistributionArtifact(gateway, {
		artifact: { id: 456, digest: hash },
		identity,
		sourceSha,
		paths: options.paths ?? paths,
	}));
	return { calls, run };
}

test('distribution artifacts preserve uploaded bytes and read the authorized source through Git blobs', async () => {
	const before = Buffer.from([0, 0xff, 0x62]);
	const scenario = fixture({ sourceBytes: before });
	expect(await scenario.run()).toEqual(
		Object.entries(files).map(([path, contents]) => ({
			path,
			before: before.toString('base64'),
			after: contents.toString('base64'),
			encoding: 'base64',
			mode: '100644',
		})),
	);
	const download = scenario.calls.find(request => request.url === `https://api.github.com${artifactPath}/zip`);
	expect(download?.headers.get('authorization')).toBe('Bearer synthetic');
});

test('new files use empty source bytes and preserve manifest modes even in a 0644 ZIP', async () => {
	const result = await fixture({ archive: zip({ ...files, [manifestPath]: manifest(paths, '100755') }) }).run();
	expect(result.map(({ path, mode, before }) => ({ path, mode, before }))).toEqual([
		{ path: mainPath, mode: '100755', before: '' },
		{ path: postPath, mode: '100644', before: '' },
	]);
});

test('distribution artifacts reject another repository, run, commit, or digest before downloading', async () => {
	for (const metadata of [
		{ workflow_run: { ...workflowRun, repository_id: 2 } },
		{ workflow_run: { ...workflowRun, id: 124 } },
		{ workflow_run: { ...workflowRun, head_sha: sourceSha } },
		{ digest: `sha256:${'0'.repeat(64)}` },
		{ expired: true },
	]) {
		const scenario = fixture({ metadata });
		await expect(scenario.run()).rejects.toThrow('does not belong to this workflow run and digest');
		expect(scenario.calls).toHaveLength(1);
	}
});

test.each([
	{
		options: { metadata: { size_in_bytes: limit + 1 } },
		error: `Distribution artifact is ${limit + 1} bytes, exceeding the ${limit} byte limit`,
	},
	{ options: { startedAt: '2026-11-17T12:02:00Z' }, error: 'predates this workflow attempt' },
	{ options: { currentAttempt: 3 }, error: 'belongs to a different workflow attempt' },
])('rejects the artifact before downloading ($error)', async ({ options, error }) => {
	const scenario = fixture(options);
	await expect(scenario.run()).rejects.toThrow(error);
	expect(scenario.calls.some(call => call.url.endsWith('/456/zip'))).toBe(false);
});

test('distribution downloads distinguish unavailable archives from tampered bytes', async () => {
	await expect(fixture({ download: new Response(null, { status: 404 }) }).run())
		.rejects.toThrow('GitHub HTTP 404 downloading workflow artifact');
	await expect(fixture({ download: new Response('tampered') }).run()).rejects.toThrow('artifact digest mismatch');
});

test('distribution archives require the declared files and root manifest', async () => {
	const read = (files: Record<string, Buffer>) => fixture({ archive: zip(files) }).run();
	await expect(read({ ...entries, 'README.md': post })).rejects.toThrow('contains unconfigured files');
	await expect(read({ [postPath]: post, [manifestPath]: manifest() })).rejects.toThrow('missing dist/main.mjs');
	for (const missing of [{ 'main.mjs': main, 'post.mjs': post }, files]) {
		await expect(read(missing)).rejects.toThrow('requires a root beepboop-distribution.json manifest');
	}
});

const withManifest = (content: Buffer) => fixture({ archive: zip({ ...files, [manifestPath]: content }) }).run();

test('distribution manifests reject invalid modes, versions, JSON and undeclared or duplicate paths', async () => {
	for (const content of [manifest(paths, '120000'), Buffer.from('{"version":2,"files":[]}'), Buffer.from('not JSON')]) {
		await expect(withManifest(content)).rejects.toThrow('Invalid distribution artifact manifest');
	}
	for (const names of [[mainPath], [...paths, mainPath], [...paths, '../outside'], ['main.mjs', 'post.mjs']]) {
		await expect(withManifest(manifest(names))).rejects.toThrow('must declare every configured path exactly once');
	}
});

test('distribution manifests must be nonempty and at most 64 KiB', async () => {
	for (const size of [0, 65_537]) {
		await expect(withManifest(Buffer.alloc(size, ' '))).rejects.toThrow(
			'requires a root beepboop-distribution.json manifest',
		);
	}
	const content = Buffer.alloc(65_536, ' ');
	manifest().copy(content);
	expect((await withManifest(content)).map(file => file.path)).toEqual(paths);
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
				[manifestPath]: manifest(configured),
				'attestation.json': Buffer.from('{}'),
			}),
		});
		expect((await scenario.run()).map(file => file.path)).toEqual(configured);
	});
}

const directories = Array.from({ length: 129 }, (_, index) => `extra${index}`);
test('distribution rejects invalid file budgets and reserved paths before making requests', async () => {
	const reject = async (paths: string[], error: string) => {
		const scenario = fixture({ paths });
		await expect(scenario.run()).rejects.toThrow(error);
		expect(scenario.calls).toEqual([]);
	};
	for (const names of [[], [mainPath, mainPath], directories.slice(0, 65)]) {
		await reject(names, 'require 1 to 64 distinct configured files');
	}
	for (const name of [manifestPath, `${manifestPath}/main.mjs`]) {
		await reject([name], 'reserved for artifact transport metadata');
	}
	await reject([`${directories.join('/')}/file.mjs`], 'paths require more than 128 directories');
});

test('ZIP files and directories have independent entry limits', async () => {
	await expect(fixture({ archive: zip(entries, directories) }).run()).rejects.toThrow('exceeds 128 directory entries');
	const extra = Object.fromEntries(directories.slice(0, 64).map(name => [name, post]));
	await expect(fixture({ archive: zip({ ...entries, ...extra }) }).run()).rejects.toThrow('exceeds 66 file entries');
});

const download = (transport: Fetcher, maximum = limit) =>
	downloadWorkflowArtifact(transport, repository, 456, 'private-token', maximum);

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
	const bytes = await Effect.runPromise(download((_input, init) => fetch(api.url, init), archive.length));
	expect(digest(bytes)).toBe(digest(archive));
});

function failedDownload(cause: Error, fetchFailed = false) {
	const transport = async () => {
		if (fetchFailed) throw cause;
		return new Response(new ReadableStream<Uint8Array>({ start: controller => controller.error(cause) }));
	};
	return Effect.runPromise(Effect.flip(download(transport)));
}

test('distribution downloads retain fetch and response read failures as retryable GitHub errors', async () => {
	const reset = new TypeError('fetch failed', {
		cause: Object.assign(new Error('socket closed'), { code: 'ECONNRESET' }),
	});
	const timeout = new DOMException('storage read timed out', 'TimeoutError');
	for (const cause of [reset, timeout]) {
		const failure = await failedDownload(cause, cause === reset);
		expect(failure.problem).toEqual({ code: 'upstream', service: 'github', retryable: true });
		expect(failure.message).toBe(`GitHub unreachable downloading workflow artifact: ${failure.detail}`);
		expect(failure.cause).toBe(cause);
		expect(failure.detail).toContain(cause === reset ? 'ECONNRESET' : 'storage read timed out');
	}
});

test('download diagnostics retain the archive location without URL credentials or signatures', async () => {
	const url = 'https://private-user:private-password@storage.test/archive?sig=private-signature&expires=123';
	for (const cause of [
		new TypeError(`connection reset ${url}`, { cause: new Error('request token private-token') }),
		Object.assign(new TypeError('connection reset https://storage.test/archive'), { url }),
		new TypeError('connection reset https://storage.test/archive', {
			cause: new Error(
				'Authorization: Bearer private-credential\r\nCookie: session=private-session; csrf=private-csrf',
			),
		}),
	]) {
		const failure = await failedDownload(cause);
		const logs = Cause.pretty(Cause.fail(failure));
		expect(failure.detail).toContain('connection reset https://storage.test/archive');
		expect(logs).toContain('connection reset https://storage.test/archive');
		expect(failure.message).toContain('GitHub unreachable downloading workflow artifact: connection reset');
		expect(logs + JSON.stringify(failure)).not.toMatch(/private-|[?]sig=|expires=/);
	}
});

test('distribution downloads stop and cancel the response stream at the size limit', async () => {
	let cancelled = false;
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new Uint8Array(limit));
			controller.enqueue(new Uint8Array(1));
		},
		cancel() {
			cancelled = true;
		},
	});
	await expect(Effect.runPromise(download(async () => new Response(stream)))).rejects.toThrow(
		`Workflow artifact exceeds ${limit} bytes`,
	);
	expect(cancelled).toBe(true);
});
