import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import { blobOid, digestText, maxVersionFileBytes } from '@/domain/compact-edit.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { isUnsupportedFile, readFile, revisionFiles, snapshotSource } from '@/github/contents.ts';
import { githubRequests, restBlob } from '@/github/transport.ts';
import { dispatchWorkflowRun } from '@/github/workflow-run-resources.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { discoverGitHub } from '@/tooling/discover.ts';

const repository = { id: 1, full_name: 'octo/widget', owner: { id: 2 }, default_branch: 'trunk', private: true };

test('discovery rejects a tree SHA even when the tree would require no file reads', async () => {
	const revision = 'b'.repeat(40);
	const paths: string[] = [];
	const github = githubRequests(async input => {
		const path = new URL(String(input)).pathname;
		paths.push(path);
		if (path === '/repos/octo/widget') return Response.json(repository);
		if (path.endsWith('/git/trees/' + revision)) return Response.json({ truncated: false, tree: [] });
		return new Response(null, { status: 404 });
	});
	await Effect.runPromise(Effect.flip(snapshotSource(github, { name: repository.full_name, revision }, 'token')));
	expect(paths).toEqual(['/repos/octo/widget', `/repos/octo/widget/commits/${revision}`]);
});

test.each([
	['git.example.test', 'https://git.example.test/api/v3', 'enterprise'],
	['octocorp.ghe.com', 'https://api.octocorp.ghe.com', 'cloud'],
])(
	'%s selects the API and token for discovery and release verification',
	async (host, origin, token) => {
		const sha = 'a'.repeat(40);
		const base = origin + '/repos/octo/widget';
		const calls: [string, string | null][] = [];
		const transport: Fetcher = async (input, init) => {
			const url = new URL(String(input));
			calls.push([url.origin + url.pathname, new Headers(init?.headers).get('authorization')]);
			if (url.pathname.endsWith('/widget')) return Response.json({ ...repository, private: false });
			if (url.pathname.endsWith('/commits/trunk')) {
				return Response.json({ sha, commit: { verification: { verified: true } } });
			}
			if (url.pathname.endsWith('/git/trees/' + sha)) {
				return Response.json({ truncated: false, tree: [{ path: 'README.md', mode: '100644', type: 'blob' }] });
			}
			if (url.pathname.endsWith('/contents/README.md')) {
				return Response.json({ encoding: 'base64', size: 2, content: btoa('ok') });
			}
			return new Response(null, { status: 404 });
		};
		const env = { GH_HOST: host, GH_ENTERPRISE_TOKEN: 'enterprise', GH_TOKEN: 'cloud' };
		const { snapshot, verification } = await Effect.runPromise(discoverGitHub('octo/widget@', env, transport));
		expect(snapshot.files['README.md']).toBe('ok');
		await Effect.runPromise(
			verification.github('GET /repos/{owner}/{repo}/releases/latest', { owner: 'octo', repo: 'widget' }),
		);
		expect(calls).toEqual(['', '/commits/trunk', '/git/trees/' + sha, '/contents/README.md', '/releases/latest']
			.map(path => [base + path, `Bearer ${token}`]));
	},
);

test('CLI discovery fails if a listed file disappears while the shared source still returns null', async () => {
	const sha = 'c'.repeat(40);
	const transport: Fetcher = async input => {
		switch (new URL(String(input)).pathname) {
			case '/repos/octo/widget':
				return Response.json(repository);
			case '/repos/octo/widget/commits/v1':
				return Response.json({ sha, commit: { verification: { verified: true } } });
			case `/repos/octo/widget/git/trees/${sha}`:
				return Response.json({ truncated: false, tree: [{ path: 'README.md', mode: '100644', type: 'blob' }] });
			default:
				return new Response(null, { status: 404 });
		}
	};
	const source = await Effect.runPromise(
		snapshotSource(githubRequests(transport), { name: repository.full_name, revision: 'v1' }, 'token'),
	);
	expect(await Effect.runPromise(source.read('README.md'))).toBeNull();
	const error = await Effect.runPromise(
		Effect.flip(discoverGitHub('octo/widget@v1', { GH_TOKEN: 'token' }, transport)),
	);
	expect(error.message).toContain(`README.md at ${sha}`);
});

test('a same-size public response with the wrong blob ID falls back to Contents', async () => {
	const revision = 'a'.repeat(40);
	const entry = { path: 'VERSION', mode: '100644', type: 'blob', sha: digestText('1.0'), size: 3 };
	let publicReads = 0;
	const github = githubRequests(async input => {
		const url = new URL(String(input));
		if (url.hostname !== 'api.github.com') {
			publicReads++;
			return new Response('2.0');
		}
		if (url.pathname === '/repos/octo/widget') return Response.json({ ...repository, private: false });
		if (url.pathname.endsWith('/commits/' + revision)) {
			return Response.json({ sha: revision, commit: { verification: { verified: true } } });
		}
		if (url.pathname.endsWith('/git/trees/' + revision)) return Response.json({ truncated: false, tree: [entry] });
		if (url.pathname.endsWith('/contents/VERSION')) {
			return Response.json({ encoding: 'base64', size: 3, content: btoa('1.0') });
		}
		return new Response(null, { status: 404 });
	});
	const source = await Effect.runPromise(snapshotSource(github, { name: repository.full_name, revision }, 'token'));
	expect(await Effect.runPromise(source.read(entry.path))).toBe('1.0');
	expect(publicReads).toBeGreaterThan(0);
});

test('a tag directory prefix excludes neighboring directories', async () => {
	const sha = 'a'.repeat(40);
	const transport: Fetcher = async input => {
		switch (new URL(String(input)).pathname) {
			case '/repos/octo/widget':
				return Response.json(repository);
			case '/repos/octo/widget/commits/trunk':
				return Response.json({ sha, commit: { verification: { verified: true } } });
			case `/repos/octo/widget/git/trees/${sha}`:
				return Response.json({ truncated: false, tree: [] });
			case '/repos/octo/widget/git/matching-refs/tags/pkg/lib':
				return Response.json([{ ref: 'refs/tags/pkg/lib/v1' }, { ref: 'refs/tags/pkg/lib2/v1' }]);
			default:
				return new Response(null, { status: 404 });
		}
	};
	const source = await Effect.runPromise(
		snapshotSource(githubRequests(transport), { name: repository.full_name, id: repository.id }, 'token'),
	);
	expect(await Effect.runPromise(source.tags(['pkg/lib/']))).toEqual(['pkg/lib/v1']);
});

test('dispatch resolves the default branch only when the workflow omits its ref', async () => {
	const calls: unknown[] = [];
	const github = githubRequests(async (input, init) => {
		const path = new URL(String(input)).pathname;
		calls.push([path, init?.body ? JSON.parse(String(init.body)) : null]);
		return Response.json(path === '/repos/octo/widget' ? repository : { workflow_run_id: 7 });
	});
	const inputs = { package: 'widget' };
	for (const ref of [undefined, 'stable']) {
		await Effect.runPromise(dispatchWorkflowRun(github, repository.full_name, 'publish.yml', 'token', { ref, inputs }));
	}
	const dispatch = '/repos/octo/widget/actions/workflows/publish.yml/dispatches';
	expect(calls).toEqual([
		['/octo/widget.git/info/refs', null],
		['/repos/octo/widget', null],
		[dispatch, { ref: 'trunk', inputs }],
		[dispatch, { ref: 'stable', inputs }],
	]);
});

test.each([true, false])('large ordinary version files use raw tree blobs (private=%s)', async hidden => {
	const revision = 'a'.repeat(40);
	const path = 'grammars/tree-sitter-svg/src/parser.c';
	const source = '\uFEFF/* π */\n' + ' '.repeat(1_048_576) + '.minor_version = 7,\n.patch_version = 1,\n';
	const sha = digestText(source);
	const size = Buffer.byteLength(source);
	const calls: string[] = [];
	const github = githubRequests(async (input, init) => {
		const url = new URL(String(input));
		calls.push(url.pathname);
		if (url.pathname === '/repos/octo/widget') return Response.json({ ...repository, private: hidden });
		if (url.pathname.endsWith('/commits/' + revision)) {
			return Response.json({ sha: revision, commit: { verification: { verified: true } } });
		}
		if (url.pathname.endsWith('/git/trees/' + revision)) {
			return Response.json({ truncated: false, tree: [{ path, mode: '100755', type: 'blob', sha, size }] });
		}
		if (url.pathname.endsWith('/git/blobs/' + sha)) {
			const headers = new Headers(init?.headers);
			expect(headers.get('accept')).toBe('application/vnd.github.raw+json');
			expect(headers.get('authorization')).toBe('Bearer token');
			return new Response(source);
		}
		if (url.pathname.includes('/contents/')) return Response.json({ encoding: 'none', size, sha, content: '' });
		return new Response(null, { status: 404 });
	});
	const name = repository.full_name;
	const snapshot = await Effect.runPromise(snapshotSource(github, { name, revision }, 'token'));
	const files = await Effect.runPromise(buildSnapshot({ ...snapshot, tags: () => Effect.succeed([]) }, [path]));
	expect(files.files[path]).toBe(source);
	const committed = await Effect.runPromise(revisionFiles(github, name, revision, 'token'));
	expect(committed.entries.get(path)).toBe('100755 ' + sha);
	expect(await Effect.runPromise(committed.read(path))).toBe(source);
	expect(calls).toEqual(
		[
			'',
			'/commits/' + revision,
			'/git/trees/' + revision,
			'/git/blobs/' + sha,
			'/git/trees/' + revision,
			'/git/blobs/' + sha,
		].map(p => '/repos/octo/widget' + p),
	);
	expect(await Effect.runPromise(readFile(github, name, path, revision, 'token'))).toBe(source);
});

test('raw object reads enforce the declared byte count, UTF-8 and Git identity', async () => {
	const oid = digestText('ok');
	let requested = 0;
	let body: BodyInit = 'ok';
	const read = restBlob(async () => {
		requested++;
		return new Response(body);
	});
	const failure = (size: number) => Effect.runPromise(Effect.flip(read('token', 'octo/widget', oid, size)));
	expect((await failure(maxVersionFileBytes + 1)).message).toContain(String(maxVersionFileBytes));
	expect(requested).toBe(0);
	expect((await failure(3)).message).toContain('advertised size');
	body = 'no';
	expect((await failure(2)).message).toContain('expected OID');
	const invalidBytes = new Uint8Array([0xff, 0xfe]);
	body = invalidBytes;
	expect(isUnsupportedFile(await failure(2))).toBe(false);
	const invalid = await Effect.runPromise(Effect.flip(read('token', 'octo/widget', blobOid(invalidBytes), 2)));
	expect(isUnsupportedFile(invalid)).toBe(true);
	expect(invalid.message).toContain('valid UTF-8');
	let chunks = 0;
	body = new ReadableStream({
		pull(controller) {
			if (++chunks > 64) return controller.close();
			controller.enqueue(new Uint8Array(65_536));
		},
	});
	expect((await failure(1_048_577)).message).toContain('advertised size');
	expect(chunks).toBeLessThan(32);
});

test('revision reads reserve the large-file budget once per path before requesting the object', async () => {
	const sha = 'a'.repeat(40);
	const paths = ['a.c', 'b.c', 'c.c'];
	const tree = paths.map(path => ({ path, mode: '100644', type: 'blob', sha, size: maxVersionFileBytes }));
	const requests = githubRequests(async () => Response.json({ truncated: false, tree }));
	let reads = 0;
	requests.rawBlob = () => Effect.sync(() => {
		reads++;
		return 'ok';
	});
	const files = await Effect.runPromise(revisionFiles(requests, repository.full_name, sha, 'token'));
	for (const path of ['a.c', 'a.c', 'b.c']) expect(await Effect.runPromise(files.read(path))).toBe('ok');
	expect((await Effect.runPromise(Effect.flip(files.read('c.c')))).message).toContain('8 MiB');
	expect(reads).toBe(3);
});

test('failed large reads refund only reservations without a successful reader', async () => {
	const sha = 'a'.repeat(40);
	const paths = ['a.c', 'b.c', 'c.c', 'd.c'];
	const tree = paths.map(path => ({ path, mode: '100644', type: 'blob', sha, size: maxVersionFileBytes }));
	const requests = githubRequests(async () => Response.json({ truncated: false, tree }));
	let reads = 0;
	requests.rawBlob = () => {
		const attempt = ++reads;
		return Effect.promise(() => Promise.resolve()).pipe(
			Effect.flatMap(() => attempt <= 2 ? Effect.fail(precondition('Unavailable')) : Effect.succeed('ok')),
		);
	};
	const files = await Effect.runPromise(revisionFiles(requests, repository.full_name, sha, 'token'));
	expect((await Effect.runPromise(Effect.flip(files.read('a.c')))).message).toBe('Unavailable');
	const pair = await Effect.runPromise(Effect.all([
		Effect.flip(files.read('b.c')),
		files.read('b.c'),
	], { concurrency: 'unbounded' }));
	expect(pair[0].message).toBe('Unavailable');
	expect(pair[1]).toBe('ok');
	expect(await Effect.runPromise(files.read('c.c'))).toBe('ok');
	expect((await Effect.runPromise(Effect.flip(files.read('d.c')))).message).toContain('8 MiB');
	expect(reads).toBe(4);
});
