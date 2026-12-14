import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { snapshotSource } from '@/github/contents.ts';
import { githubRequests } from '@/github/transport.ts';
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
