import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import type { Repository } from '@root/test/support/github.ts';
import { botId, ownerId } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { zip } from '@root/test/support/zip.ts';

import { Automation } from '@/automation/service.ts';
import { publishActionsPurpose } from '@/domain/workflow-token-purposes.ts';
import { entrypoints } from '@/tooling/actions/runtime-bundle.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const workflow = `\
name: Verify and publish Actions
on: { push: { branches: [master] } }
jobs:
  verify:
    uses: $/.github/workflows/ci.yml
  publish:
    needs: verify
    runs-on: ubuntu-latest
    steps:
      - uses: $/actions/token
      - run: bun src/tooling/actions/distribute.ts
`;
function publishable(repository: Repository): string {
	return world.github.push(repository, {
		'.github/workflows/publish-actions.yml': workflow,
	}, 'Add the publish workflow').sha;
}

async function publicationToken(
	repository: Repository,
	sha: string,
	purpose: string = publishActionsPurpose,
): Promise<number> {
	const bearer = await world.runToken({ repository, runId: 7, sha, file: 'publish-actions.yml', event: 'push' });
	const response = await world.handle(
		new Request(`${origin}/api/workflow/token`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({ purpose, permissions: { contents: 'write', workflows: 'write' } }),
		}),
	);
	return response.status;
}

test('the Actions workflow cannot obtain an App ref write token', async () => {
	const repository = widget(world.github);
	const run = publishable(repository);
	world.github.push(repository, {
		'README.md': `\
# widget

Moved on.
`,
		'src/automation/service.ts': 'export {};\n',
		'packages/cli/src/index.ts': 'export {};\n',
	}, 'Change server code');
	expect(await publicationToken(repository, run)).toBe(403);
});

test('an unknown token purpose is refused at the request boundary', async () => {
	const repository = widget(world.github);
	expect(await publicationToken(repository, publishable(repository), 'publish-everything')).toBe(400);
});

test('the Actions workflow publishes its own commit after master moved on, from the verified artifact of this attempt', async () => {
	const signatures: string[] = [];
	world.env.SIGNER = {
		identity: async () => ({ publicKey: 'fixture', userId: 'Release Bot <release@example.com>' }),
		sign: async payload => {
			signatures.push(payload);
			return '-----BEGIN PGP SIGNATURE-----\nmock\n-----END PGP SIGNATURE-----\n';
		},
	};
	const repository = world.github.create('kjanat/beepboop', {
		'.github/workflows/publish-actions.yml': workflow,
		'packages/actions/actions/begin/action.yml': 'runs: { using: composite, steps: [] }',
		'packages/actions/actions/README.md': 'release notes',
	});
	await world.run(Automation.use(service => service.catalog.discover(repository.name, repository.id)));
	const sha = world.github.head(repository), runId = 700;
	world.github.push(repository, {
		'.github/workflows/publish-actions.yml': `${workflow}# changed\n`,
		'packages/actions/actions/README.md': 'newer notes',
	}, 'Change the publish workflow');
	repository.runs.push({
		id: runId,
		path: '.github/workflows/publish-actions.yml',
		event: 'push',
		headSha: sha,
		headBranch: repository.defaultBranch,
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: 'Publish Actions',
		inputs: {},
		jobs: [],
	});
	const runtime = {
		previous: null,
		files: entrypoints.map(name => ({
			path: `actions/runtime/${name}.ts`,
			mode: '100644',
			content: Buffer.from(name).toString('base64'),
		})),
	};
	const bytes = zip({ 'actions.json': Buffer.from(JSON.stringify(runtime)) });
	const digest = 'sha256:' + createHash('sha256').update(bytes).digest('hex');
	let downloads = 0;
	world.network.serve('api.github.com', request => {
		const path = new URL(request.url).pathname;
		if (path.endsWith('/actions/artifacts/456/zip')) {
			downloads++;
			return new Response(new Uint8Array(bytes));
		}
		if (path.endsWith('/actions/artifacts/456')) {
			return Response.json({
				id: 456,
				name: 'actions-1',
				expired: false,
				size_in_bytes: bytes.byteLength,
				digest,
				created_at: '2026-11-17T12:01:00Z',
				workflow_run: { id: runId, repository_id: repository.id, head_sha: sha },
			});
		}
		if (path.endsWith('/attempts/1')) return Response.json({ run_started_at: '2026-11-17T12:00:00Z' });
		return world.github.handle(request);
	});
	const promote = async (receipt = digest, environment = 'tag', actorId = ownerId) =>
		bearer(
			world,
			await world.runToken({
				repository,
				runId,
				sha,
				file: 'publish-actions.yml',
				event: 'push',
				environment,
				actorId,
			}),
		)('/api/workflow/promote-refs', { kind: 'actions', artifact: { id: 456, digest: receipt } });
	const other = 'sha256:' + '0'.repeat(64);
	expect((await promote(digest, 'different')).status).toBe(403);
	expect((await promote(other)).status).toBe(422);
	expect(repository.refs.has('heads/actions')).toBe(false);
	const published = await promote();
	expect(published.status, JSON.stringify(published.body)).toBe(200);
	expect((await promote()).body).toEqual(published.body);
	expect((await promote(digest, 'tag', botId)).status).toBe(200);
	expect((await promote(digest, 'tag', 77)).status).toBe(403);
	expect((await promote(other)).status).toBe(422);
	expect(signatures).toHaveLength(2);
	expect(downloads).toBe(1);
	const commit = repository.refs.get('heads/actions');
	expect(commit).toBeDefined();
	expect(repository.refs.get('tags/v1')).toBe(commit);
	expect(repository.refs.get('tags/v1.0')).toBe(commit);
	expect(world.github.file(repository, 'actions/README.md', commit)).toBe('release notes');
});
