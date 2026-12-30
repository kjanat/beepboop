import { afterEach, beforeEach, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { RefUpdate } from '@/github/push-refs.ts';
import { pushRefs } from '@/github/push-refs.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

let cwd = '';
let before = '', after = '', versionTag = '';

const git = (args: string[], input?: string | Uint8Array) =>
	execFileSync('git', ['-c', 'user.name=Bot', '-c', 'user.email=bot@example.org', ...args], { cwd, input });
const oid = (args: string[], input?: string) => git(args, input).toString().trim();
const refs = () => oid(['for-each-ref', '--format=%(refname) %(objectname)']).split('\n');

/** Serves the bare repository with Git's own receive-pack. */
const fetchImpl: Fetcher = async (input, init) => {
	const request = new Request(input, init);
	const advertise = request.method === 'GET';
	const answer = git(
		['receive-pack', '--stateless-rpc', ...(advertise ? ['--advertise-refs'] : []), '.'],
		new Uint8Array(await request.arrayBuffer()),
	);
	return new Response(
		advertise ? Buffer.concat([Buffer.from('001f# service=git-receive-pack\n0000'), answer]) : answer,
		{ headers: { 'content-type': `application/x-git-receive-pack-${advertise ? 'advertisement' : 'result'}` } },
	);
};
const push = (updates: readonly RefUpdate[]) =>
	pushRefs({
		url: 'https://github.com/octo/widget.git',
		token: 'test',
		updates,
		signal: new AbortController().signal,
		fetchImpl,
	});

beforeEach(() => {
	cwd = mkdtempSync(join(tmpdir(), 'push-refs-'));
	git(['init', '--bare', '--object-format=sha1', '-q']);
	const tree = oid(['mktree'], '');
	before = oid(['commit-tree', tree, '-m', 'before']);
	after = oid(['commit-tree', tree, '-p', before, '-m', 'after']);
	versionTag = oid(
		['mktag'],
		`object ${after}\ntype commit\ntag v1.0.1\ntagger Bot <bot@example.org> 1 +0000\n\nv1.0.1\n`,
	);
	git(['update-ref', 'refs/heads/actions', before]);
	git(['update-ref', 'refs/tags/v1', before]);
});
afterEach(() => rmSync(cwd, { recursive: true, force: true }));

test('creates an annotated version tag and moves its alias and branch', async () => {
	await push([
		{ ref: 'refs/tags/v1.0.1', expected: null, oid: versionTag },
		{ ref: 'refs/tags/v1', expected: before, oid: after },
		{ ref: 'refs/heads/actions', expected: before, oid: after },
	]);
	expect(refs()).toEqual([
		`refs/heads/actions ${after}`,
		`refs/tags/v1 ${after}`,
		`refs/tags/v1.0.1 ${versionTag}`,
	]);
});

test('changes nothing when one ref moved in the meantime', async () => {
	await expect(push([
		{ ref: 'refs/tags/v1.0.1', expected: null, oid: versionTag },
		{ ref: 'refs/tags/v1', expected: after, oid: versionTag },
	])).rejects.toMatchObject({
		code: 'cas_conflict',
		message: expect.stringContaining('refs/tags/v1 refused'),
	});
	expect(refs()).toEqual([`refs/heads/actions ${before}`, `refs/tags/v1 ${before}`]);
});

test('moves an annotated alias to another tag object', async () => {
	git(['update-ref', 'refs/tags/upstream', versionTag]);
	const next = oid(
		['mktag'],
		`object ${after}\ntype commit\ntag upstream\ntagger Bot <bot@example.org> 2 +0000\n\nnext\n`,
	);
	await push([{ ref: 'refs/tags/upstream', expected: versionTag, oid: next }]);
	expect(oid(['rev-parse', 'refs/tags/upstream'])).toBe(next);
});

test("a refusal shows the server's explanation", async () => {
	const hook = '#!/bin/sh\necho "error: GH013: Repository rule violations found for $1." >&2\nexit 1\n';
	writeFileSync(join(cwd, 'hooks/update'), hook, { mode: 0o755 });
	await expect(push([{ ref: 'refs/tags/v1', expected: before, oid: after }]))
		.rejects.toThrow('GH013: Repository rule violations found for refs/tags/v1.');
	expect(refs()).toEqual([`refs/heads/actions ${before}`, `refs/tags/v1 ${before}`]);
});
