import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { snapshotSource } from '@/github/contents.ts';
import { githubRequests } from '@/github/transport.ts';
import { dispatchWorkflowRun } from '@/github/workflow-run-resources.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

const repository = { id: 1, full_name: 'octo/widget', owner: { id: 2 }, default_branch: 'trunk', private: true };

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
		snapshotSource(githubRequests(transport), transport, { name: repository.full_name, id: repository.id }, 'token'),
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
