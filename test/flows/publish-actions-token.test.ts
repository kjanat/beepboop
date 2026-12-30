import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import type { Repository } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { zip } from '@root/test/support/zip.ts';
import { Effect } from 'effect';
import { build } from 'tsdown';

import type { RunIdentity } from '@/auth/actions-oidc.ts';
import type { TokenIssuer } from '@/auth/workflow-token.ts';
import { authorizeActionsPublication } from '@/auth/workflow-token.ts';
import { Automation } from '@/automation/service.ts';
import { actionsPublicationSourcePaths } from '@/domain/beepboop-repository-layout.ts';
import { publishActionsPurpose } from '@/domain/workflow-token-purposes.ts';
import { revisionFiles } from '@/github/contents.ts';
import { githubRequests } from '@/github/transport.ts';
import { entrypoints } from '@/tooling/actions/runtime-bundle.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const root = join(import.meta.dir, '../..');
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
const token = `\
runs:
  using: composite
  steps:
    - uses: $/actions/deps/bun
`;
const bun = `\
runs:
  using: composite
  steps: []
`;
const code = Object.fromEntries(
	actionsPublicationSourcePaths.map(path =>
		/\.\w+$/.test(path) ? [path, `${path}\n`] : [`${path}/index.ts`, `export {};\n`]
	),
);

function publishable(repository: Repository): string {
	return world.github.push(repository, {
		...code,
		'.github/workflows/publish-actions.yml': workflow,
		'actions/token/action.yml': token,
		'actions/deps/bun/action.yml': bun,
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

const run = 'a'.repeat(40), head = 'b'.repeat(40);
type Files = Record<string, readonly [string, string]>;

function listing(files: Files) {
	const blobs = Object.entries(files).map(([path, [mode, text]]) => ({
		path,
		type: 'blob',
		mode,
		sha: String(Bun.hash(`${mode} ${text}`)),
	}));
	const directories = new Set(
		blobs.flatMap(({ path }) =>
			path.split('/').slice(0, -1).map((_, index, parts) => parts.slice(0, index + 1).join('/'))
		),
	);
	const trees = [...directories].map(directory => ({
		path: directory,
		type: 'tree',
		mode: '040000',
		sha: String(Bun.hash(JSON.stringify(blobs.filter(({ path }) => path.startsWith(`${directory}/`))))),
	}));
	return [...blobs, ...trees];
}

function authorizedFor(trees: Record<string, Files>, truncated = false): Promise<boolean> {
	const identity: RunIdentity = {
		repositoryId: 41,
		repository: 'octo/widget',
		ownerId: 7,
		actorId: 7,
		runId: 900,
		runAttempt: 1,
		sha: run,
		workflowSha: run,
		workflowRef: 'octo/widget/.github/workflows/publish-actions.yml@refs/heads/master',
		ref: 'refs/heads/master',
		event: 'push',
		reusableWorkflowSha: null,
		deploymentEnvironment: null,
	};
	const issuer: TokenIssuer = {
		botIdentity: Effect.succeed({ login: 'beepboop[bot]', id: 9, email: 'bot@example.com' }),
		defaultRevision: () => Effect.succeed({ ref: 'refs/heads/master', sha: head }),
		revisionFiles: (name, _id, sha) => {
			const files = trees[sha] ?? {};
			const response = (path: string): unknown => {
				if (!path.includes('/contents/')) return { truncated, tree: listing(files) };
				const content = files[decodeURIComponent(path.split('/contents/')[1]?.split('?')[0] ?? '')]?.[1];
				return content === undefined ? null : { encoding: 'base64', content: btoa(content), size: content.length };
			};
			const github = githubRequests(async input => {
				const result = response(new URL(String(input)).pathname);
				return result === null ? new Response(null, { status: 404 }) : Response.json(result);
			});
			return revisionFiles(github, name, sha, 'token');
		},
		freshInstallationToken: () => Effect.succeed('minted'),
		workflowRun: () => Effect.succeed({ title: '', path: '' }),
	};
	return Effect.runPromise(authorizeActionsPublication(identity, 7, issuer).pipe(Effect.isSuccess));
}

function file(content: string, mode = '100644'): readonly [string, string] {
	return [mode, content];
}

const codeFiles: Files = Object.fromEntries(Object.entries(code).map(([path, text]) => [path, file(text)]));

test('Actions publication compares modes and refuses local uses it cannot resolve', async () => {
	const script = { 'actions/deps/bun/action.yml': file(bun), 'actions/deps/bun/setup.sh': file('echo\n') };
	const at = (uses: string, extra: Files = script): Files => ({
		...codeFiles,
		'.github/workflows/publish-actions.yml': file(`\
jobs:
  publish:
    steps:
      - uses: ${uses}
`),
		...extra,
	});
	expect(await authorizedFor({ [run]: at('$/actions/deps/bun'), [head]: at('$/actions/deps/bun') })).toBe(true);
	expect(await authorizedFor({ [run]: at('$/actions/deps/bun'), [head]: at('$/actions/deps/bun') }, true)).toBe(false);
	const insertDirectives = {
		'actions/deps/bun/action.yml': file(
			`\
runs:
  using: composite
  steps:
    - uses: kjanat/actions@triage
      with:
        \${{ insert }}: \${{ inputs }}
        \${{ insert }}: \${{ steps.credential.outputs }}
`,
		),
	};
	expect(
		await authorizedFor({
			[run]: at('$/actions/deps/bun', insertDirectives),
			[head]: at('$/actions/deps/bun', insertDirectives),
		}),
	).toBe(true);
	expect(
		await authorizedFor({
			[run]: at('$/actions/deps/bun'),
			[head]: at('$/actions/deps/bun', { ...script, 'actions/deps/bun/setup.sh': file('echo\n', '100755') }),
		}),
	).toBe(false);
	expect(await authorizedFor({ [run]: at('./${{ matrix.action }}'), [head]: at('./${{ matrix.action }}') })).toBe(
		false,
	);
	expect(await authorizedFor({ [run]: at('$/actions/missing'), [head]: at('$/actions/missing') })).toBe(false);
	const broken = { 'actions/deps/bun/action.yml': file('runs: [\n') };
	expect(await authorizedFor({ [run]: at('$/actions/deps/bun', broken), [head]: at('$/actions/deps/bun', broken) }))
		.toBe(false);
	expect(
		await authorizedFor({
			[run]: at('./', { 'action.yml': file(bun), 'README.md': file('one\n') }),
			[head]: at('./', { 'action.yml': file(bun), 'README.md': file('two\n') }),
		}),
	).toBe(false);
	const { 'src/tooling/runtime.ts': _, ...withoutRuntime } = at('$/actions/deps/bun');
	expect(await authorizedFor({ [run]: withoutRuntime, [head]: withoutRuntime })).toBe(false);
});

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

test('an older source is authorized only while its workflow, nested actions and build inputs still match', async () => {
	const source: Files = {
		...codeFiles,
		'.github/workflows/publish-actions.yml': file(workflow),
		'.github/workflows/ci.yml': file('jobs: {}'),
		'actions/token/action.yml': file(token),
		'actions/deps/bun/action.yml': file(bun),
	};
	const allowed = (edits: Files) => authorizedFor({ [run]: source, [head]: { ...source, ...edits } });
	expect(await allowed({ 'README.md': file('Moved on.') })).toBe(true);
	for (const path of [
		'.github/workflows/publish-actions.yml',
		'.github/workflows/ci.yml',
		'actions/deps/bun/action.yml',
		'src/tooling/actions/distribute.ts',
	]) {
		expect(await allowed({ [path]: file(`${source[path]?.[1]}\n# changed\n`) }), path).toBe(false);
	}
});

test('the publish code covers every module the publish job runs or bundles', async () => {
	const { bundles } = await build({
		entry: [
			'src/tooling/actions/distribute.ts',
			'src/tooling/actions/release.ts',
			...entrypoints.map(entry => `packages/actions/src/${entry}.ts`),
		],
		cwd: root,
		tsconfig: join(root, 'tsconfig.json'),
		write: false,
		clean: false,
		dts: false,
		logLevel: 'silent',
		deps: { neverBundle: true },
		treeshake: false,
	});
	const loaded = new Set(
		bundles.flatMap(bundle => bundle.chunks.flatMap(chunk => chunk.type === 'chunk' ? chunk.moduleIds : [])),
	);
	expect(loaded.has(join(root, 'packages/actions/src/client.ts'))).toBe(true);
	expect(loaded.has(join(root, 'src/tooling/actions/runtime-bundle.ts'))).toBe(true);
	const local = [...loaded].map(path => relative(root, path)).filter(path => !path.includes('node_modules/'));
	expect(
		local.filter(path => !actionsPublicationSourcePaths.some(code => path === code || path.startsWith(`${code}/`))),
	)
		.toEqual([]);
	const workflow = await Bun.file(join(root, '.github/workflows/publish-actions.yml')).text();
	expect(workflow).not.toContain('actions/token');
	expect(workflow).toContain('actions/upload-artifact');
	expect(workflow).toContain('id-token: write');
});

test('the Actions workflow publishes only the current attempt’s verified runtime artifact and freezes it for retry', async () => {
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
	const promote = async (receipt = digest, environment = 'tag') =>
		bearer(
			world,
			await world.runToken({
				repository,
				runId,
				sha,
				file: 'publish-actions.yml',
				event: 'push',
				environment,
			}),
		)('/api/workflow/promote-refs', { kind: 'actions', artifact: { id: 456, digest: receipt } });
	const other = 'sha256:' + '0'.repeat(64);
	expect((await promote(digest, 'different')).status).toBe(403);
	expect((await promote(other)).status).toBe(422);
	expect(repository.refs.has('heads/actions')).toBe(false);
	const published = await promote();
	expect(published.status, JSON.stringify(published.body)).toBe(200);
	expect((await promote()).body).toEqual(published.body);
	expect((await promote(other)).status).toBe(422);
	expect(signatures).toHaveLength(2);
	expect(downloads).toBe(1);
	const commit = repository.refs.get('heads/actions');
	expect(commit).toBeDefined();
	expect(repository.refs.get('tags/v1')).toBe(commit);
	expect(repository.refs.get('tags/v1.0')).toBe(commit);
	expect(world.github.file(repository, 'actions/README.md', commit)).toBe('release notes');
});
