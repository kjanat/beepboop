import { afterEach, beforeEach, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect, Schedule } from 'effect';
import { uploadReleaseAssets } from '@/actions/upload-release-assets.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { TransientBackoff } from '@/kernel/http/retry.ts';

const content = Buffer.from([0, 255, 13, 32]);
const digest = `sha256:${createHash('sha256').update(content).digest('hex')}`;
const releasePath = '/repos/test/demo/releases/4';
const uploadEndpoint = `https://uploads.github.com${releasePath}/assets`;
const file = 'output.tgz';
const remote = { id: 17, name: file, label: null, state: 'uploaded', size: content.length, digest };
const draft = { id: 4, draft: true, tag_name: 'v1', upload_url: `${uploadEndpoint}{?name,label}` };
let workspace: string;

beforeEach(() => {
	workspace = mkdtempSync(join(tmpdir(), 'beepboop-upload-test-'));
	writeFileSync(join(workspace, file), content);
});
afterEach(() => rmSync(workspace, { recursive: true, force: true }));

function run(transport: Fetcher, extra: Record<string, string> = {}) {
	return Effect.runPromise(
		uploadReleaseAssets({
			GITHUB_WORKSPACE: workspace,
			GITHUB_REPOSITORY: 'test/demo',
			REQUESTED_RELEASE_ID: '4',
			DRAFT_RELEASE_ID: '4',
			DRAFT_RELEASE_TAG: 'v1',
			GH_TOKEN: 'repo-token',
			ASSETS: file,
			...extra,
		}, transport).pipe(Effect.provideService(TransientBackoff, () => Schedule.forever)),
	);
}

test('uploads exact bytes with an optional filename and display label to the draft by ID', async () => {
	const name = 'download.tgz';
	const label = 'Installer (arm64 & amd64)';
	writeFileSync(
		join(workspace, 'assets.csv'),
		`\
asset,sha256,displayname,name
${file},${digest},${label},${name}
`,
	);
	const requests: string[] = [];
	await run(async (input, init) => {
		const url = new URL(String(input));
		const headers = new Headers(init?.headers);
		requests.push(`${init?.method} ${url.pathname}`);
		expect(headers.get('authorization')).toBe('Bearer repo-token');
		if (url.pathname === releasePath) return Response.json(draft);
		if (init?.method === 'GET') return Response.json([]);
		expect(url.origin).toBe('https://uploads.github.com');
		expect(url.searchParams.get('name')).toBe(name);
		expect(url.searchParams.get('label')).toBe(label);
		expect(init?.body).toBeInstanceOf(Blob);
		expect(headers.get('content-type')).toBe(Bun.file(name).type || 'application/octet-stream');
		expect(headers.get('content-length')).toBe(String(content.length));
		expect(await new Response(init?.body).bytes()).toEqual(new Uint8Array(content));
		return Response.json({ ...remote, name, label }, { status: 201 });
	}, { MANIFEST_FILE: 'assets.csv', ASSETS: '', MANIFEST_FORMAT: 'csv' });
	expect(requests).toEqual([`GET ${releasePath}`, `GET ${releasePath}/assets`, `POST ${releasePath}/assets`]);
});

const readDraft = `GET ${releasePath}`;
const upload = `POST ${releasePath}/assets`;
const assetPath = '/repos/test/demo/releases/assets/17';
const starter = { ...remote, state: 'starter', size: 0, digest: null };
type Exchange = [request: string, reply: unknown];

function listing(...assets: unknown[]): Exchange[] {
	return [[readDraft, draft], [`GET ${releasePath}/assets`, assets]];
}

async function checkRequests(exchanges: Exchange[], env: Record<string, string> = {}, error?: string) {
	const requests: string[] = [];
	const result = run(async (input, init) => {
		const reply = exchanges[requests.length]?.[1];
		requests.push(`${init?.method} ${new URL(String(input)).pathname}`);
		if (reply instanceof Error) throw reply;
		if (reply instanceof Response) return reply;
		return Response.json(reply, { status: init?.method === 'POST' ? 201 : 200 });
	}, env);
	if (error) await expect(result).rejects.toThrow(error);
	else await result;
	expect(requests).toEqual(exchanges.map(([request]) => request));
}

test('rejects invalid hashes, paths and execution IDs before contacting GitHub', async () => {
	writeFileSync(join(workspace, 'bad'), content);
	symlinkSync(tmpdir(), join(workspace, 'outside'));
	const assets = [{ asset: file }, { asset: 'bad', sha256: '0'.repeat(64) }];
	await checkRequests([], { ASSETS: JSON.stringify(assets), MANIFEST_FORMAT: 'json' }, 'SHA-256 mismatch');
	await checkRequests([], { ASSETS: 'outside' }, 'inside the workspace');
	await checkRequests([], { DRAFT_RELEASE_ID: '999' }, "this execution's draft release");
});

test('rejects a published release, mismatched tag or unexpected credential destination before upload', async () => {
	for (const change of [{ draft: false }, { tag_name: 'wrong' }]) {
		await checkRequests([[readDraft, { ...draft, ...change }]], {}, 'not the requested draft');
	}
	const foreign = { ...draft, upload_url: 'https://example.org/upload' };
	await checkRequests([[readDraft, foreign]], {}, 'Unexpected GitHub upload URL');
});

test('a lost upload response triggers another draft check and reuses the matching digest', async () => {
	await checkRequests([...listing(), [upload, new Error('connection closed after upload')], ...listing(remote)]);
});

const relabel = { ASSETS: JSON.stringify([{ asset: file, displayname: 'Wasm' }]) };

test('finds a later-page upload and updates only its display label', async () => {
	const requests: string[] = [];
	await run(async (input, init) => {
		const url = new URL(String(input));
		requests.push(`${init?.method} ${url.pathname}${url.search}`);
		if (url.pathname === releasePath) return Response.json(draft);
		if (url.searchParams.get('page') === '1') {
			return Response.json(Array.from({ length: 100 }, (_, id) => ({ ...remote, id, name: `other-${id}` })));
		}
		if (url.searchParams.get('page') === '2') return Response.json([remote]);
		expect(JSON.parse(String(init?.body))).toEqual({ label: 'Wasm' });
		return Response.json({ ...remote, label: 'Wasm' });
	}, { ...relabel, MANIFEST_FORMAT: 'json' });
	expect(requests.at(-1)).toBe('PATCH /repos/test/demo/releases/assets/17');
	expect(requests.length).toBe(4);
});

test('a remote digest conflict prevents all uploads in the batch', async () => {
	writeFileSync(join(workspace, 'one'), content);
	const conflict = { ...remote, digest: 'sha256:wrong' };
	await checkRequests(listing(conflict), { ASSETS: 'one\n' + file }, 'asset ID 17');
});

test('a rerun waits for a foreign starter without deleting it and stops after three checks', async () => {
	await checkRequests([...listing(starter), ...listing(remote)]);
	const waiting = listing(starter);
	await checkRequests([...waiting, ...waiting, ...waiting], {}, 'incomplete (asset ID 17)');
});

function interruptedUpload(): Exchange[] {
	return [...listing(), [upload, new Response(null, { status: 502 })], ...listing(starter)];
}

test('recovers the empty starter left by its own failed 502 upload', async () => {
	await checkRequests([
		...interruptedUpload(),
		[`GET ${assetPath}`, starter],
		[`DELETE ${assetPath}`, new Response(null, { status: 204 })],
		[upload, remote],
	]);
});

test('a starter completed between listing and cleanup survives recovery after a 502', async () => {
	await checkRequests([...interruptedUpload(), [`GET ${assetPath}`, remote], ...listing(remote)]);
});

test('a successful relabel response must confirm the label on the same asset', async () => {
	const patch = `PATCH ${assetPath}`;
	await checkRequests([...listing(remote), [patch, remote]], relabel, 'did not apply the label');
	const other = { ...remote, id: 18, label: 'Wasm' };
	await checkRequests([...listing(remote), [patch, other]], relabel, 'different asset ID');
});
