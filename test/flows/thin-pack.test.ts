import { expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TestPreparationBucket } from '@root/test/support/preparation-bucket.ts';
import { Effect } from 'effect';
import { preparationArtifacts } from '@/automation/preparation-artifacts.ts';
import { compactEdit } from '@/domain/compact-edit.ts';
import { prepareThinPack } from '@/github/thin-pack.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { freezeEdits } from '@/release/domain/freeze-edits.ts';

test('a mixed thin pack updates existing files without fetching blobs and compares the remote ref', async () => {
	const cwd = mkdtempSync(join(tmpdir(), 'thin-pack-'));
	try {
		const git = (args: string[], input?: string | Uint8Array) =>
			execFileSync('git', ['-c', 'user.name=Bot', '-c', 'user.email=bot@example.org', ...args], {
				cwd,
				input,
				maxBuffer: 2 * 1024 * 1024,
				env: { ...process.env, GIT_PROTOCOL: 'version=2' },
			});
		const oid = (args: string[], input?: string) => git(args, input).toString().trim();
		git(['init', '--bare', '--object-format=sha1', '-q']);
		git(['config', 'uploadpack.allowFilter', 'true']);
		git(['config', 'uploadpack.allowAnySHA1InWant', 'true']);
		const prefix = '/* 🐝 */\n#define PATCH ';
		const before = prefix + '8\n' + 'a'.repeat(1024 * 1024);
		const after = before.replace('8', '10');
		const beforeOid = oid(['hash-object', '-w', '--stdin'], before);
		const afterOid = oid(['hash-object', '--stdin'], after);
		const version = oid(['hash-object', '-w', '--stdin'], '8');
		const src = oid(['mktree'], `100755 blob ${beforeOid}\tparser.c\n100644 blob ${version}\tVERSION\n`);
		const root = oid(['mktree'], `040000 tree ${src}\tsrc\n120000 blob ${version}\tlink\n`);
		const base = oid(['commit-tree', root, '-m', 'base']);
		const ref = 'refs/heads/main';
		git(['update-ref', ref, base]);

		// Pipe Ply's wire requests through real upload-pack and receive-pack.
		const wants: string[] = [];
		const pushes: number[] = [];
		let dropReport = false;
		const fetchImpl: Fetcher = async (input, init) => {
			const req = new Request(input, init);
			const body = new Uint8Array(await req.arrayBuffer());
			const service = new URL(req.url).pathname.endsWith('/git-upload-pack') ? 'upload-pack' : 'receive-pack';
			if (service === 'upload-pack') {
				for (const match of new TextDecoder().decode(body).matchAll(/want [a-f0-9]{40}/g)) {
					wants.push(match[0].slice(5));
				}
			} else pushes.push(body.length);
			const response = git([service, '--stateless-rpc', '.'], body);
			if (dropReport && service === 'receive-pack') throw new Error('Connection lost after push');
			return new Response(response, { headers: { 'content-type': `application/x-git-${service}-result` } });
		};
		const edit = compactEdit({ path: 'src/parser.c', before, after });
		const splice = edit.splice;
		if (!splice) throw new Error('Expected compact parser edit');
		expect(splice.offset).toBe(Buffer.byteLength(prefix));
		const small = { path: 'src/VERSION', before: '8', after: '10' };
		const options = {
			url: 'https://github.com/example/repo.git',
			token: 'test',
			base,
			edits: [edit, small, { path: 'tools/bun.lock', before: '', after: 'lock' }],
			author: 'Bot <bot@example.org> 1797940604 +0000',
			message: 'Bump version',
			signal: new AbortController().signal,
			fetchImpl,
		};
		const plan = await prepareThinPack(options);
		expect(wants).toEqual([base, root, src]);
		expect(pushes).toEqual([]);
		await plan.push(ref, base);
		expect(pushes).toHaveLength(1);
		expect(pushes[0]).toBeLessThan(2048);
		expect(oid(['rev-parse', ref])).toBe(plan.head);
		expect(oid(['rev-parse', ref + '^'])).toBe(base);
		expect(oid(['ls-tree', ref, edit.path])).toBe(`100755 blob ${afterOid}\t${edit.path}`);
		expect(git(['show', ref + ':' + edit.path]).toString()).toBe(after);
		expect(oid(['show', ref + ':' + small.path])).toBe('10');
		expect(oid(['rev-parse', ref + ':link'])).toBe(version);
		expect(oid(['show', ref + ':tools/bun.lock'])).toBe('lock');
		await expect(plan.push(ref, plan.head)).rejects.toThrow('Unexpected old OID');
		expect(pushes).toHaveLength(1);
		await expect(plan.push('refs/heads/new', base)).rejects.toMatchObject({ code: 'cas_conflict' });
		dropReport = true;
		await expect(plan.push('refs/heads/new', '0'.repeat(40))).rejects.toMatchObject({ code: 'ambiguous' });
		expect(pushes).toHaveLength(3);
		expect(oid(['rev-parse', 'refs/heads/new'])).toBe(plan.head);

		await expect(prepareThinPack({ ...options, edits: [edit, edit] })).rejects.toThrow('Conflicting edits');
		await expect(prepareThinPack({ ...options, edits: [{ ...edit, splice: { ...splice, beforeOid: version } }] }))
			.rejects.toThrow('Source blob changed');
		await expect(prepareThinPack({ ...options, edits: [{ ...small, path: 'link' }] }))
			.rejects.toThrow('Git mode 120000');
		await expect(prepareThinPack({ ...options, edits: [{ ...small, path: 'missing' }] }))
			.rejects.toThrow('Missing file');
		dropReport = false;
		const bucket = new TestPreparationBucket();
		const store = preparationArtifacts(bucket, 123, 'pending');
		const whole = 'b'.repeat(600_000);
		const edits = await Effect.runPromise(
			freezeEdits([{ path: edit.path, before, after: whole }], undefined, store.put),
		);
		expect(edits[0]?.splice?.artifact?.size).toBe(whole.length);
		const external = () =>
			prepareThinPack({ ...options, edits, readArtifact: ref => Effect.runPromise(store.bytes(ref)) });
		const stored = await external();
		await stored.push('refs/heads/external', '0'.repeat(40));
		expect(oid(['rev-parse', 'refs/heads/external:src/parser.c'])).toBe(oid(['hash-object', '--stdin'], whole));
		bucket.objects.clear();
		await expect(external()).rejects.toThrow('artifact is missing');
		expect(pushes).toHaveLength(4);
	} finally {
		rmSync(cwd, { recursive: true, force: true });
	}
});
