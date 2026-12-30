import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { testActionRef } from '@root/test/support/action-refs.ts';
import { configuredOperationNamed } from '@root/test/support/actions.ts';
import type { Repository } from '@root/test/support/github.ts';
import { botId, ownerId } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { widget } from '@root/test/support/repositories.ts';
import { applySetup, discoverSetup, previewSetup } from '@root/test/support/setup.ts';
import { streamName } from '@root/test/support/streams.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Result, Schema } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import type { WorkflowEvidence } from '@/discovery/domain/workflow-analysis/workflow-evidence.ts';
import { initialSetupBranch } from '@/domain/setup-branches.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync, looseStruct, mutableArray, mutableRecord, mutableStruct } from '@/kernel/schema/structs.ts';
import { inferredJob } from '@/setup/editing/rules.ts';
import { integrateWorkflow, workflowActions, workflowCredentials } from '@/setup/workflows/integrate.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const workflow = readFileSync(join(import.meta.dir, '../fixtures/workflows/multi-job-publish.yml'), 'utf8');
const packages = ['pkg:cargo/git-remote-refs', 'pkg:npm/git-remote-refs'];

function refsRepository(publish = workflow) {
	return world.github.create('octo/refs', {
		'Cargo.toml': `\
[package]
name = "git-remote-refs"
version = "0.1.0"
edition = "2024"
license = "MIT"
`,
		'package.json':
			'{"name":"git-remote-refs","version":"0.1.0","license":"MIT","scripts":{"prepack":"npm run build"}}\n',
		'.github/workflows/publish.yml': publish,
	});
}

function choices(job = 'crates-io'): SetupChoices {
	return {
		streams: [{
			name: streamName('git-remote-refs'),
			packages,
			mustPublish: packages,
			versionScope: 'one-for-stream',
			release: {
				file: 'publish.yml',
				job,
				existingTriggers: 'keep-and-block-conflicts',
				commands: '',
				publicationSteps: {},
				tagPrefix: 'v',
			},
		}],
	};
}

const configuration = mutableStruct({
	streams: mutableRecord(
		Schema.String,
		looseStruct({
			credentials: mutableArray(Schema.String),
			release: looseStruct({
				workflow: looseStruct({ file: Schema.String, publications: mutableArray(Schema.String) }),
			}),
		}),
	),
});

async function mergedGrants(repository: Repository) {
	const merged = world.github.merge(repository, 1);
	await world.webhook('pull_request', {
		action: 'closed',
		pull_request: {
			number: 1,
			merged: true,
			body: repository.pulls[0]?.body,
			merge_commit_sha: merged.sha,
			user: { id: botId },
			merged_by: { id: ownerId, login: 'octo' },
			head: { ref: initialSetupBranch, sha: repository.pulls[0]?.head.sha, repo: { id: repository.id } },
			base: { repo: { id: repository.id } },
		},
		repository: { id: repository.id, full_name: repository.name, owner: { id: ownerId } },
	});
	await world.wait(2_000);
	const granted = await world.db.prepare("SELECT DISTINCT actor_json FROM audit WHERE action='credential.grant'").all();
	expect(granted.results).toEqual([{ actor_json: JSON.stringify({ kind: 'merge', login: 'octo' }) }]);
	const rows = await world.db.prepare('SELECT document FROM grants WHERE repository_id=?').bind(repository.id).all();
	return decodeSync(mutableArray(mutableStruct({ document: Schema.String })), rows.results).map(row => {
		const grant = decodeSync(
			looseStruct({
				alias: Schema.String,
				operation: Schema.String,
				workflow: Schema.String,
				environment: Schema.optional(Schema.String),
			}),
			JSON.parse(row.document),
		);
		return [grant.alias, grant.operation, grant.workflow, grant.environment];
	}).sort();
}

test('setup adopts a publish workflow that already runs Beepboop in several jobs', async () => {
	const repository = refsRepository();
	const api = bearer(world, await world.cliSession());
	const inferred = await discoverSetup(api, repository.name);
	expect(inferred.blockers).toEqual([]);
	expect(inferred.edits.map(edit => edit.path)).toEqual(['.github/beepboop.json']);
	expect(inferred.choices.streams[0]?.release).toMatchObject({ file: 'publish.yml', tagPrefix: 'v' });
	for (const job of ['package', 'crates-io', 'npm', 'release']) {
		const plan = await previewSetup(api, repository.name, choices(job));
		expect(plan.blockers).toEqual([]);
		expect(plan.edits.map(edit => edit.path)).toEqual(['.github/beepboop.json']);
		const stream = decodeSync(
			configuration,
			JSON.parse(plan.edits.find(edit => edit.path === '.github/beepboop.json')?.after ?? '{}'),
		).streams['git-remote-refs'];
		expect(stream?.credentials).toEqual(['crates-io', 'npm-token']);
		expect(stream?.release.workflow.publications).toEqual([...packages, 'github-release:octo/refs']);
		expect(stream?.release.workflow['refs']).toEqual({ phase: 'version', prefix: 'v' });
		expect(stream?.['packageTags']).toEqual(packages);
		expect(plan.notes.some(note => note.includes('declares prepack'))).toBe(false);
		expect(plan.notes).toEqual(expect.arrayContaining([
			'publish.yml: runs Beepboop in jobs package, crates-io, npm, release; setup leaves the workflow unchanged.',
			'publish.yml: when the repository owner merges this PR, Beepboop grants it the stored crates-io secret for the release operation in the crates-io environment.',
			'publish.yml: when the repository owner merges this PR, Beepboop grants it the stored npm-token secret for the release operation in the npm environment.',
		]));
	}
});

test('preserved multi-job setup warns only for the managed publish job', async () => {
	const managed = workflow.replace(
		/^(  npm:\n[^]*?)      # Trusted publishing works[^]*?(?=^  release:)/m,
		(_, npm: string) =>
			npm + `\
      - uses: actions/checkout@v7
        with:
          ref: \${{ needs.package.outputs.source-sha }}
          persist-credentials: false

      - uses: kjanat/beepboop/actions/publish@v1
        with:
          execution-id: \${{ steps.beepboop.outputs.execution-id }}
          npm-tarballs: package

`,
	);
	const repository = refsRepository(managed);
	const api = bearer(world, await world.cliSession());
	const plan = await previewSetup(api, repository.name, choices());
	expect(plan.blockers).toEqual([]);
	expect(plan.edits.map(edit => edit.path)).toEqual(['.github/beepboop.json']);
	expect(plan.notes.filter(note => note.includes('declares prepack'))).toEqual([
		'git-remote-refs (package.json) declares prepack. In publish.yml, job npm, if npm-tarballs has no archive for this package and version, make its required tools and dependencies available after the planned source checkout and before publishing.',
	]);
});

test('a preserved multi-job workflow cannot apply changes to its stored credential mapping', async () => {
	const repository = refsRepository();
	const api = bearer(world, await world.cliSession());
	const original = { CARGO_REGISTRY_TOKEN: 'crates-io', NODE_AUTH_TOKEN: 'npm-token' };
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({
			streams: {
				'git-remote-refs': {
					packages,
					mustPublish: packages,
					release: {
						workflow: {
							file: 'publish.yml',
							publications: packages,
							setup: { job: 'crates-io', credentials: original },
						},
					},
				},
			},
		}),
	}, 'Record the existing credential mapping');
	const inspected = await discoverSetup(api, repository.name);
	expect(inspected.blockers).toEqual([]);
	const release = inspected.choices.streams[0]?.release;
	if (!release) throw new Error('missing release workflow');
	expect(release.credentials).toEqual(original);
	release.credentials = { NODE_AUTH_TOKEN: 'npm-token', CARGO_REGISTRY_TOKEN: 'crates-io' };
	expect((await previewSetup(api, repository.name, inspected.choices)).blockers).toEqual([]);
	delete release.credentials;
	expect((await previewSetup(api, repository.name, inspected.choices)).blockers).toEqual([]);
	const edits: Record<string, string>[] = [{ CARGO_REGISTRY_TOKEN: 'new-key' }, {}];
	for (const edited of edits) {
		release.credentials = edited;
		const plan = await previewSetup(api, repository.name, inspected.choices);
		expect(plan.edits.some(edit => edit.path.endsWith('.yml'))).toBe(false);
		expect(plan.blockers).toContain(
			'publish.yml: setup preserves this multi-job workflow. Choose “Create a release workflow” under Release workflow to generate the selected mappings. To keep this workflow, edit the credential steps in job crates-io and the git-remote-refs stream’s release credential mappings in .github/beepboop.json together.',
		);
	}
	release.file = 'release-from-setup.yml';
	release.job = 'publish';
	release.commands = 'beepboop publish';
	release.credentials = { CARGO_REGISTRY_TOKEN: 'new-key' };
	const generated = await previewSetup(api, repository.name, inspected.choices);
	expect(generated.blockers).toEqual([]);
	expect(generated.edits.find(edit => edit.path.endsWith('/release-from-setup.yml'))?.after)
		.toContain('{"CARGO_REGISTRY_TOKEN":"new-key"}');
});

test('setup names each gap in a workflow that runs Beepboop in several jobs', async () => {
	const broken = workflow
		.replace('"id": "pkg:npm/git-remote-refs"', '"id": "pkg:npm/other"')
		.replace('ref: ${{ needs.package.outputs.source-sha }}\n', 'fetch-depth: 1\n')
		.replace('run-name: ${{ inputs.beepboop_title || github.workflow }}\n', '')
		.replace(
			`\
      - name: Tag the published version
        uses: kjanat/beepboop/actions/publish-refs@v1
`,
			`\
      - name: Tag the published version
        uses: actions/github-script@v8
`,
		);
	const repository = refsRepository(broken);
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const plan = await previewSetup(api, repository.name, choices());
	expect(plan.blockers).toEqual([
		'publish.yml: set run-name to ${{ inputs.beepboop_title || github.workflow }}',
		'publish.yml: job crates-io: check out the begin context sourceSha, or a job output that carries it',
		'publish.yml: report a result for pkg:npm/git-remote-refs from a job with a begin step',
		'publish.yml: tag the release with publish-refs',
	]);
});

test('a credential job with an expression environment blocks the grant it cannot match', async () => {
	const repository = refsRepository(
		workflow.replace('    environment: crates-io\n', '    environment: ${{ inputs.registry }}\n'),
	);
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const plan = await previewSetup(api, repository.name, choices());
	expect(plan.blockers).toEqual([
		'publish.yml: give the job that requests crates-io a fixed environment name. Beepboop grants a credential to one named environment.',
	]);
	expect(plan.notes.filter(note => note.includes('grants it the stored'))).toEqual([
		'publish.yml: when the repository owner merges this PR, Beepboop grants it the stored npm-token secret for the release operation in the npm environment.',
	]);
});

test('a credential step with an expression for its aliases blocks setup', async () => {
	const repository = refsRepository(
		workflow.replace(`aliases: '["crates-io"]'`, 'aliases: ${{ vars.RELEASE_ALIASES }}'),
	);
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const plan = await previewSetup(api, repository.name, choices());
	expect(plan.blockers).toEqual([
		'publish.yml: list the credential aliases of job crates-io as literal JSON. Beepboop grants the aliases that setup reads from the workflow.',
	]);
});

test('merging the adoption PR grants each workflow credential in its job environment', async () => {
	const repository = refsRepository();
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const plan = await previewSetup(api, repository.name, choices());
	expect(plan.blockers).toEqual([]);
	expect((await applySetup(api, repository.name, plan, plan.choices)).status).toBe(200);
	await world.sealCredential('crates-io');
	await world.sealCredential('npm-token');
	expect(await mergedGrants(repository)).toEqual([
		['crates-io', 'release', 'publish.yml', 'crates-io'],
		['npm-token', 'release', 'publish.yml', 'npm'],
	]);
});

const base = readFileSync(join(import.meta.dir, '../fixtures/workflows/multi-job-minimal.yml'), 'utf8');

function integration(
	source: string,
	options: { tagPrefix?: string; release?: boolean; job?: string; files?: readonly string[] } = {},
) {
	const snapshot = {
		repository: { id: 1, name: 'octo/widget', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files: { 'package.json': '{"name":"widget","version":"1.0.0"}\n', '.github/workflows/publish.yml': source },
		paths: ['package.json', '.github/workflows/publish.yml'],
	};
	const result = integrateWorkflow(
		testActionRef,
		snapshot,
		defaultStreamName,
		'release',
		{
			file: 'publish.yml',
			existingTriggers: 'keep-and-report',
			commands: '',
			publicationSteps: {},
			...(options.tagPrefix ? { tagPrefix: options.tagPrefix } : {}),
			...(options.job ? { job: options.job } : {}),
		},
		discover(snapshot).packages,
		undefined,
		undefined,
		options.release,
		options.files ? [...options.files] : undefined,
	);
	if (Result.isFailure(result)) throw result.failure;
	return result.success;
}

function integrated(
	source: string,
	options: { tagPrefix?: string; release?: boolean; job?: string; files?: readonly string[] } = {},
) {
	const result = integration(source, options);
	expect(result.content).toBe(source);
	return result;
}

test.each(['artifact-id: 123', 'artifact-id: 123, artifact-digest: digest, files: "[]"'])(
	'setup blocks incomplete or mixed publish-refs receipts %s',
	receipt => {
		const source = `${base}      - uses: kjanat/beepboop/actions/publish-refs@v1
        with: { ${receipt} }
`;
		expect(integrated(source).blockers.join(' ')).toContain(
			'pass artifact-id and artifact-digest together without files',
		);
	},
);

test.each([true, false])('setup migrates a multi-job tag step (shared issuer %s)', shared => {
	const source = `\
${base}      - id: issuer
        uses: kjanat/beepboop/actions/token@v1
      - uses: kjanat/beepboop/actions/publish-refs@v1
        env:
          "\${{ insert }}": \${{ fromJSON(steps.issuer.outputs.git-identity || '{}') }}
          COLOR: always
        with:
          token: \${{ steps.issuer.outputs.token }}
          service: https://example.com
          artifact-id: \${{ steps.upload.outputs.artifact-id }}
          artifact-digest: \${{ steps.upload.outputs.artifact-digest }}
${shared ? '      - run: echo ok\n        env: { GH_TOKEN: "${{ steps.issuer.outputs.token }}" }\n' : ''}`;
	const result = integration(source, { files: ['dist/index.js'] });
	expect(result.blockers).toEqual([]);
	expect(result.content.includes('actions/token@v1')).toBe(shared);
	expect(result.content).not.toContain('git-identity');
	expect(result.content).not.toContain(' token:');
	expect(result.content).toContain('COLOR: always');
	expect(result.content).toContain('service: https://example.com');
	expect(result.content).toContain('artifact-digest:');
	expect(result.content).not.toContain('files:');
	expect(integrated(result.content, { files: ['dist/index.js'] }).blockers).toEqual([]);
});

test('setup distinguishes an unreachable or invalid manifest from an incompatible ref publisher', async () => {
	const pin = 'v1.17.7';
	const ref = `kjanat/beepboop/actions/publish-refs@${pin}`;
	const repository = refsRepository(workflow.replace('kjanat/beepboop/actions/publish-refs@v1', ref));
	const api = bearer(world, await world.cliSession());
	const inspect = async (respond: () => Response) => {
		world.network.serve('raw.githubusercontent.com', respond);
		const plan = await previewSetup(api, repository.name, choices());
		const message = plan.blockers.join(' ');
		expect(message).toContain(ref);
		expect(message).toContain(
			`https://raw.githubusercontent.com/kjanat/beepboop/${pin}/actions/publish-refs/action.yml`,
		);
		expect(message).not.toContain('private-value');
		expect(message).not.toContain('Update the publish-refs pin');
		return message;
	};
	const network = await inspect(() => {
		throw new TypeError('fetch failed at https://proxy.example/?token=private-value', {
			cause: new Error('DNS lookup failed (ENOTFOUND)'),
		});
	});
	expect(network).toContain('DNS lookup failed (ENOTFOUND)');
	expect(await inspect(() => new Response('private-value', { status: 503 }))).toContain('HTTP 503');
	const yaml = await inspect(() => new Response('inputs: [private-value'));
	expect(yaml).toContain('Invalid YAML');
	expect(yaml).toContain('line 1');
	expect(await inspect(() => new Response('private-value'))).toContain('Expected an Action metadata mapping');
	for (const name of ['artifact-id', 'artifact-digest', 'token']) {
		const invalid = JSON.stringify({ inputs: { 'artifact-id': {}, 'artifact-digest': {}, [name]: 'private-value' } });
		expect(await inspect(() => new Response(invalid))).toContain(`Expected a mapping for inputs.${name}`);
	}
	expect(await inspect(() => new Response('inputs: {artifact-id: {}, artifact-digest: {}, token: {required: "True"}}')))
		.toContain('Expected true or false for inputs.token.required');
});

test.each([true, false])(
	'setup checks server-side ref support at an existing commit pin (supported %s)',
	async supported => {
		const pin = 'b'.repeat(40);
		const repository = refsRepository(workflow.replace(
			'publish-refs@v1',
			`publish-refs@${pin}
        with:
          token: \${{ secrets.OLD_TOKEN }}`,
		));
		const metadata = readFileSync(
			join(import.meta.dir, '../../packages/actions/actions/publish-refs/action.yml'),
			'utf8',
		);
		world.network.serve('raw.githubusercontent.com', request => {
			expect(new URL(request.url).pathname).toBe(`/kjanat/beepboop/${pin}/actions/publish-refs/action.yml`);
			return new Response(supported ? metadata : 'inputs: { token: { required: true } }');
		});
		const plan = await previewSetup(bearer(world, await world.cliSession()), repository.name, choices());
		if (!supported) {
			expect(plan.blockers.join(' ')).toContain('Update the publish-refs pin');
			expect(plan.blockers.join(' ')).toContain(
				`Cannot verify server-side ref publication for kjanat/beepboop/actions/publish-refs@${pin}`,
			);
			return;
		}
		expect(plan.blockers).toEqual([]);
		const content = plan.edits.find(edit => edit.path.endsWith('publish.yml'))?.after ?? '';
		expect(content).toContain(`actions/publish-refs@${pin}`);
		expect(content).not.toContain('OLD_TOKEN');
	},
);

const tooling = [
	`\
      - uses: kjanat/beepboop/actions/token@v1
        id: token
        with: { execution-id: "\${{ inputs.beepboop_execution_id }}" }
`,
	`\
      - uses: actions/create-github-app-token@v2
        id: app
`,
	`\
      - uses: step-security/harden-runner@v2
        with: { egress-policy: audit }
`,
];

test('a single job counts only an unconditional planned checkout after its existing begin step', () => {
	const single = `\
name: Publish
run-name: \${{ inputs.beepboop_title || github.workflow }}
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id: { type: string, required: true }
      beepboop_title: { type: string, required: false }
permissions: { contents: read, id-token: write }
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: beepboop
        with: { execution-id: "\${{ inputs.beepboop_execution_id }}", stream: main, operation: release }
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(steps.beepboop.outputs.context).sourceSha }}" }
      - run: npm publish
`;
	const blocker = 'publish.yml: checkout the execution sourceSha after begin';
	expect(integration(single).blockers).not.toContain(blocker);
	expect(integration(single.replace('fromJSON', 'fromJson')).blockers).not.toContain(blocker);
	const conditional = single.replace(
		`\
      - uses: actions/checkout@v7
        with: { ref:`,
		`\
      - uses: actions/checkout@v7
        if: false
        with: { ref:`,
	);
	expect(integration(conditional).blockers).toContain(blocker);
	const elsewhere = single.replace(
		'        with: { ref: "${{ fromJSON(steps.beepboop.outputs.context).sourceSha }}" }',
		'        with: { ref: "${{ fromJSON(steps.beepboop.outputs.context).sourceSha }}", path: release }',
	);
	expect(integration(elsewhere).blockers).toContain(blocker);
	const order = 'publish.yml: move the steps before the checkout of the execution sourceSha after that checkout';
	expect(integration(single).blockers).not.toContain(order);
	const early = single
		.replace('      - run: npm publish\n', '')
		.replace(
			`\
      - uses: actions/checkout@v7
        with: { ref:`,
			`\
      - run: npm publish
$&`,
		);
	expect(integration(early).blockers).toContain(order);
	expect(
		integration(single.replace(
			`\
      - uses: actions/checkout@v7
        with: { ref:`,
			`${tooling[0]}$&`,
		)).blockers,
	).toContain(
		'publish.yml: move the steps between the first checkout and the checkout of the execution sourceSha after that checkout',
	);
	for (const setup of tooling) {
		const prepared = single
			.replace(
				`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin`,
				'      - uses: ./actions/begin',
			)
			.replace(
				`\
      - uses: actions/checkout@v7
        with: { ref:`,
				`${setup}$&`,
			);
		expect(integration(prepared).blockers).not.toContain(order);
	}
	expect(
		integration(
			single.replace(
				`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin`,
				`\
      - run: echo start
$&`,
			),
		)
			.blockers,
	).not.toContain(order);
	expect(
		integration(
			early.replace(
				`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin`,
				'      - uses: ./actions/begin',
			),
		).blockers,
	)
		.toContain(order);
});

test('setup refuses to rewrite a step that repeats the insert directive key', () => {
	const publishRefs = (inputs: readonly string[]) => `\
name: Publish
run-name: \${{ inputs.beepboop_title || github.workflow }}
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id: { type: string, required: true }
      beepboop_title: { type: string, required: false }
permissions: { contents: write, id-token: write }
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        id: beepboop
        with: { execution-id: "\${{ inputs.beepboop_execution_id }}", stream: main, operation: promote }
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(steps.beepboop.outputs.context).sourceSha }}" }
      - uses: kjanat/beepboop/actions/publish-refs@v1
        with:
${inputs.join('\n')}
`;
	const blocker =
		'publish.yml: job publish repeats the ${{ insert }} key in a step that setup must change; change that step by hand';
	const repeated = integration(
		publishRefs([
			'          ${{ insert }}: ${{ fromJSON(vars.first_inputs) }}',
			'          ${{ insert }}: ${{ fromJSON(vars.second_inputs) }}',
		]),
		{ files: ['dist/index.js'] },
	);
	expect(repeated.blockers).toContain(blocker);
	expect(repeated.content.match(/\$\{\{ insert \}\}/g)).toHaveLength(2);
	const single = integration(publishRefs(['          ${{ insert }}: ${{ fromJSON(vars.first_inputs) }}']), {
		files: ['dist/index.js'],
	});
	expect(single.blockers).not.toContain(blocker);
	expect(single.content).toContain('dist/index.js');
});

test('a workflow wired across jobs, or one wired job that depends on another, stays unchanged', () => {
	expect(integrated(base)).toEqual({
		content: base,
		blockers: [],
		notes: ['publish.yml: runs Beepboop in jobs build, publish; setup leaves the workflow unchanged.'],
	});
	const single = base.replace(/ {6}- uses: kjanat\/beepboop\/actions\/begin@v1\n {8}id: start\n.*\n/, '');
	expect(integrated(single).notes).toEqual([
		'publish.yml: runs Beepboop in jobs publish; setup leaves the workflow unchanged.',
	]);
	const carried = base
		.replace(
			`\
  build:
    runs-on: ubuntu-latest
`,
			`\
  build-package:
    runs-on: ubuntu-latest
    outputs:
      source: \${{ fromJSON(steps.start.outputs.context).sourceSha }}
`,
		)
		.replace('    needs: build\n', '    needs: build-package\n')
		.replace(
			'      - id: npm\n',
			`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ needs.build-package.outputs.source }}" }
      - id: npm
`,
		);
	expect(integrated(carried.replaceAll('fromJSON', 'FROMJSON')).blockers).toEqual([]);
	expect(integrated(carried).notes).toEqual([
		'publish.yml: runs Beepboop in jobs build-package, publish; setup leaves the workflow unchanged.',
	]);
	const distributed = `\
${base}      - uses: kjanat/beepboop/actions/publish-refs@v1
        with: { files: '["dist/index.js"]' }
`;
	expect(integrated(distributed, { files: ['dist/index.js'] }).blockers).toEqual([]);
	const spaced = distributed.replace(`'["dist/index.js"]'`, `'[ "dist/index.js" ]'`);
	expect(integrated(spaced, { files: ['dist/index.js'] }).blockers).toEqual([]);
	const handBegun = carried.replaceAll('build-package', 'begin');
	expect(integrated(handBegun).notes).toEqual([
		'publish.yml: runs Beepboop in jobs begin, publish; setup leaves the workflow unchanged.',
	]);
	const bootstrapped = base.replace(
		`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
		`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: start
`,
	);
	expect(integrated(bootstrapped).blockers).toEqual([]);
	for (const setup of tooling) {
		const before = base.replace(
			`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
			`${setup}$&`,
		);
		expect(integrated(before).blockers).toEqual([]);
		const after = base.replace(
			`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(`,
			`${setup}$&`,
		);
		expect(integrated(after).blockers).toEqual([]);
	}
	const announced = base.replace(
		`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
		`\
      - run: echo start
$&`,
	);
	expect(integrated(announced).blockers).toEqual([]);
	const always = base.replace(
		'      - uses: kjanat/beepboop/actions/report@v1\n',
		`\
      - uses: kjanat/beepboop/actions/report@v1
        if: always()
`,
	);
	expect(integrated(always).blockers).toEqual([]);
	const skippedBuild = base.replace(
		`\
  build:
    runs-on: ubuntu-latest
`,
		`\
  build:
    if: false
    runs-on: ubuntu-latest
`,
	);
	for (const status of ['always()', 'ALWAYS( )', '${{ !cancelled() }}', "${{ always() && contains('it''s', 's') }}"]) {
		const withStatusCheck = skippedBuild.replace(
			'    needs: build\n',
			`\
    needs: build
    if: ${status}
`,
		);
		expect(integrated(withStatusCheck).blockers).toEqual([]);
	}
	const independent = skippedBuild.replace('    needs: build\n', '');
	expect(integrated(independent).blockers).toEqual([]);
	const writeAll = base.replace('permissions: { contents: read, id-token: write }', 'permissions: write-all');
	expect(integrated(writeAll).blockers).toEqual([]);
	const conditional = single.replace('    needs: build\n', "    if: ${{ github.ref == 'refs/heads/master' }}\n");
	expect(integrated(conditional, { job: 'publish' }).blockers).toEqual([
		'publish.yml: reusable, matrix, dependent, conditional or container jobs require explicit workflow integration before setup',
	]);
	const ledger = base.replace(
		/ {6}- id: npm\n[\s\S]*$/,
		`\
      - uses: kjanat/beepboop/actions/publish@v1
        with: { execution-id: "\${{ steps.beepboop.outputs.execution-id }}" }
`,
	);
	expect(integrated(ledger).blockers).toEqual([]);
});

for (
	const [label, source, blockers, options] of [
		[
			'another trigger',
			base.replace(
				'on:\n',
				`\
on:
  push: { branches: [master] }
`,
			),
			['a workflow that runs Beepboop in several jobs must run only on workflow_dispatch'],
		],
		[
			'an optional execution input',
			base.replace(
				'beepboop_execution_id: { type: string, required: true }',
				'beepboop_execution_id: { type: string }',
			),
			['workflow_dispatch needs the required string input beepboop_execution_id'],
		],
		[
			'a required title input',
			base.replace(
				'beepboop_title: { type: string, required: false }',
				'beepboop_title: { type: string, required: true }',
			),
			['workflow_dispatch needs the optional string input beepboop_title'],
		],
		[
			'a required input without a default',
			base.replace(
				'      beepboop_title: { type: string, required: false }\n',
				`\
      beepboop_title: { type: string, required: false }
      target: { type: string, required: true }
`,
			),
			['required dispatch input target needs a configured default'],
		],
		[
			'another run name',
			base.replace(/^run-name: .*\n/m, ''),
			['set run-name to ${{ inputs.beepboop_title || github.workflow }}'],
		],
		[
			'a reporting job without begin',
			`\
${base}  stray:
    runs-on: ubuntu-latest
    steps:
      - uses: kjanat/beepboop/actions/report@v1
`,
			['job stray reports publications without a begin step'],
		],
		[
			'two begin steps in one job',
			base.replace(
				'      - uses: actions/checkout@v7\n',
				`\
      - uses: kjanat/beepboop/actions/begin@v1
        with: { stream: main, operation: release }
      - uses: actions/checkout@v7
`,
			),
			['job build has more than one begin step'],
		],
		[
			'a begin step without an ID',
			base.replace('        id: start\n', ''),
			[
				'job build: begin needs a static step ID',
				'job build: check out the begin context sourceSha, or a job output that carries it',
			],
		],
		[
			'a begin step without the execution input',
			base.replace(
				`\
with: { execution-id: "\${{ inputs.beepboop_execution_id }}", stream: main, operation: release }
      - uses: actions/checkout`,
				`\
with: { stream: main, operation: release }
      - uses: actions/checkout`,
			),
			['job build: begin must take inputs.beepboop_execution_id'],
		],
		[
			'a job without an OIDC token',
			base.replace(
				`\
  build:
    runs-on: ubuntu-latest
`,
				`\
  build:
    runs-on: ubuntu-latest
    permissions: { contents: read }
`,
			),
			['job build needs id-token: write'],
		],
		[
			'a checkout of the dispatch ref',
			base.replace(
				'with: { ref: "${{ fromJSON(steps.start.outputs.context).sourceSha }}" }',
				'with: { fetch-depth: 0 }',
			),
			['job build: check out the begin context sourceSha, or a job output that carries it'],
		],
		[
			'a checkout before its begin step',
			base.replace(
				`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(steps.start.outputs.context).sourceSha }}" }
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
			),
			['job build: check out the begin context sourceSha after the begin step'],
		],
		[
			'a bootstrap checkout without a planned checkout after begin',
			base.replace(
				`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
				`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: start
`,
			).replace(
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(steps.start.outputs.context).sourceSha }}" }
`,
				'',
			),
			['job build: check out the begin context sourceSha, or a job output that carries it'],
		],
		...['path: release', 'repository: octo/other'].map(input =>
			[
				`a bootstrap checkout whose planned checkout sets ${input}`,
				base.replace(
					`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
					`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: start
`,
				).replace(
					'sourceSha }}" }\n',
					`sourceSha }}", ${input} }\n`,
				),
				['job build: check out the begin context sourceSha at the path and repository of the bootstrap checkout'],
			] as const
		),
		[
			'a step that uses the bootstrap checkout before the planned checkout',
			base.replace(
				`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
				`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: start
`,
			).replace(
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(`,
				`\
      - run: npm publish
$&`,
			),
			['job build: move the steps before the planned checkout after it'],
		],
		[
			'a step between the bootstrap checkout and its planned replacement after another planned checkout',
			base.replace(
				`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
				`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: start
`,
			).replace(
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(`,
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(steps.start.outputs.context).sourceSha }}", path: tools }
      - run: npm publish
$&`,
			),
			['job build: move the steps between the bootstrap checkout and the planned checkout after the planned checkout'],
		],
		[
			'a token step between the bootstrap checkout and the planned checkout',
			base.replace(
				`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
				`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: start
`,
			).replace(
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(`,
				`${tooling[0]}$&`,
			),
			['job build: move the steps between the bootstrap checkout and the planned checkout after the planned checkout'],
		],
		[
			'a publication action before begin and the planned checkout',
			base.replace(
				`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
				`\
      - uses: kjanat/beepboop/actions/publish-release@v1
$&`,
			),
			['job build: move the steps before the planned checkout after it'],
		],
		[
			'a step before the planned checkout',
			base.replace(
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(`,
				`\
      - run: npm publish
$&`,
			),
			['job build: move the steps before the planned checkout after it'],
		],
		...['if: false', 'continue-on-error: true'].map(guard =>
			[
				`a begin step with ${guard}`,
				base.replace(
					'        id: start\n',
					`\
        id: start
        ${guard}
`,
				),
				['job build: run begin without if or continue-on-error'],
			] as const
		),
		...['if: false', 'if: ${{ false }}'].map(guard =>
			[
				`a report step with ${guard}`,
				base.replace(
					'      - uses: kjanat/beepboop/actions/report@v1\n',
					`\
      - uses: kjanat/beepboop/actions/report@v1
        ${guard}
`,
				),
				['report a result for pkg:npm/widget from a job with a begin step'],
			] as const
		),
		[
			'a publishing job with if: false',
			base.replace(
				'    needs: build\n',
				`\
    needs: build
    if: false
`,
			),
			['report a result for pkg:npm/widget from a job with a begin step'],
		],
		[
			'a publishing job that needs a job with if: false',
			base.replace(
				`\
  build:
    runs-on: ubuntu-latest
`,
				`\
  build:
    if: false
    runs-on: ubuntu-latest
`,
			),
			['report a result for pkg:npm/widget from a job with a begin step'],
		],
		[
			'a publishing job that needs a job with if: false through another job',
			base
				.replace(
					`\
  build:
    runs-on: ubuntu-latest
`,
					`\
  build:
    if: false
    runs-on: ubuntu-latest
`,
				)
				.replace(
					`\
  publish:
    needs: build
`,
					`\
  gate:
    needs: build
    if: success()
    runs-on: ubuntu-latest
    steps:
      - run: echo gate
  publish:
    needs: gate
`,
				),
			['report a result for pkg:npm/widget from a job with a begin step'],
		],
		...["contains('always()', 'always')", "${{ format('it'' cancelled()') == 'x' }}"].map(status =>
			[
				`a publishing job that needs a job with if: false and quotes a status function in if: ${status}`,
				base
					.replace(
						`\
  build:
    runs-on: ubuntu-latest
`,
						`\
  build:
    if: false
    runs-on: ubuntu-latest
`,
					)
					.replace(
						'    needs: build\n',
						`\
    needs: build
    if: ${status}
`,
					),
				['report a result for pkg:npm/widget from a job with a begin step'],
			] as const
		),
		[
			'a publish-refs step with if: false',
			`\
${base}      - uses: kjanat/beepboop/actions/publish-refs@v1
        if: false
`,
			['tag the release with publish-refs'],
			{ tagPrefix: 'v' },
		],
		...['if: ${{ false }}', 'if: false', 'continue-on-error: true'].flatMap(guard => {
			const guarded = base.replace(
				`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ fromJSON(`,
				`\
      - uses: actions/checkout@v7
        ${guard}
        with: { ref: "\${{ fromJSON(`,
			).replace(
				'  publish:\n',
				`\
      - run: npm ci && npm run build
$&`,
			);
			const unconditional =
				'job build: check out the begin context sourceSha in a step without if or continue-on-error';
			return [
				[`a planned checkout with ${guard}`, guarded, [unconditional]],
				[
					`a bootstrap checkout whose planned checkout has ${guard}`,
					guarded.replace(
						`\
      - uses: kjanat/beepboop/actions/begin@v1
        id: start
`,
						`\
      - uses: actions/checkout@v7
      - uses: ./actions/begin
        id: start
`,
					),
					[unconditional, 'job build: check out the begin context sourceSha, or a job output that carries it'],
				],
			] as const;
		}),
		[
			'a checkout of the dispatch commit',
			base.replace('"${{ fromJSON(steps.start.outputs.context).sourceSha }}"', '"${{ github.sha }}"'),
			['job build: check out the begin context sourceSha, or a job output that carries it'],
		],
		[
			'a checkout of a job output from a job it does not need',
			base
				.replace(
					`\
  build:
    runs-on: ubuntu-latest
`,
					`\
  build-package:
    runs-on: ubuntu-latest
    outputs:
      source: \${{ fromJSON(steps.start.outputs.context).sourceSha }}
`,
				)
				.replace('    needs: build\n', '')
				.replace(
					'      - id: npm\n',
					`\
      - uses: actions/checkout@v7
        with: { ref: "\${{ needs.build-package.outputs.source }}" }
      - id: npm
`,
				),
			['job publish: check out the begin context sourceSha, or a job output that carries it'],
		],
		[
			'a checkout of a job output that carries something else',
			base.replace('"${{ fromJSON(steps.start.outputs.context).sourceSha }}"', '"${{ needs.publish.outputs.other }}"'),
			['job build: check out the begin context sourceSha, or a job output that carries it'],
		],
		[
			'a report for another execution',
			base.replace('execution-id: ${{ steps.beepboop.outputs.execution-id }}', 'execution-id: ${{ github.run_id }}'),
			['job publish: report must take the begin execution ID'],
		],
		[
			'unreadable publications',
			base.replace(`publications: '[{"id":"pkg:npm/widget"}]'`, `publications: '{"id":"pkg:npm/widget"}'`),
			[
				'job publish: report publications must be a JSON array',
				'report a result for pkg:npm/widget from a job with a begin step',
			],
		],
		[
			'a missing publication',
			base.replace('pkg:npm/widget', 'pkg:npm/other'),
			['report a result for pkg:npm/widget from a job with a begin step'],
		],
		['tags without publish-refs', base, ['tag the release with publish-refs'], { tagPrefix: 'v' }],
		[
			'a distribution publish-refs step without its files',
			`${base}      - uses: kjanat/beepboop/actions/publish-refs@v1\n`,
			['job publish: pass the distribution files ["dist/index.js"] to publish-refs'],
			{ files: ['dist/index.js'] },
		],
		[
			'a distribution publish-refs step with other files',
			`\
${base}      - uses: kjanat/beepboop/actions/publish-refs@v1
        with: { files: '["dist/other.js"]' }
`,
			['job publish: pass the distribution files ["dist/index.js"] to publish-refs'],
			{ files: ['dist/index.js'] },
		],
		[
			'a distribution publish-refs step with files that are not JSON',
			`\
${base}      - uses: kjanat/beepboop/actions/publish-refs@v1
        with: { files: dist/index.js }
`,
			['job publish: pass the distribution files ["dist/index.js"] to publish-refs'],
			{ files: ['dist/index.js'] },
		],
		['a release without publish-release', base, ['publish the GitHub release with publish-release'], { release: true }],
	] as const
) {
	test(`setup names ${label} in a workflow that runs Beepboop in several jobs`, () => {
		const result = integrated(source, options);
		expect(result.blockers).toEqual(blockers.map(blocker => `publish.yml: ${blocker}`));
		expect(result.notes).toEqual([]);
	});
}

test('workflow credentials carry the environment of their job, belong to its operation and name unreadable requests', () => {
	const source = `\
jobs:
  first:
    environment: { name: crates-io, url: https://crates.io }
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        with: { operation: release }
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["crates-io", 7, ""]' }
  second:
    if: \${{ inputs.beepboop_operation == 'release' }}
    steps:
      - uses: $/actions/credentials
        with: { aliases: '["npm-token"]' }
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["npm-token"]' }
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: not json }
  third:
    environment: npm
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        with: { operation: release }
      - uses: kjanat/beepboop/actions/publish@v1
        with: { credentials: '{"NODE_AUTH_TOKEN": "npm-token"}' }
      - uses: actions/checkout@v7
  unwrapped:
    if: inputs.beepboop_operation  ==  'release'
    steps:
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["unwrapped-token"]' }
  expressed:
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        with: { operation: release }
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: "\${{ vars.RELEASE_ALIASES }}" }
  embedded:
    if: \${{ inputs.beepboop_operation == 'release' }}
    steps:
      - uses: kjanat/beepboop/actions/publish@v1
        with: { credentials: '{"TOKEN": "\${{ vars.TOKEN }}"}' }
  preparation:
    if: \${{ inputs.beepboop_operation == 'release' }}
    steps:
      - uses: kjanat/beepboop/actions/begin@v1
        with: { operation: prepare }
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["prepare-token"]' }
  unguarded:
    steps:
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["stray-token"]' }`;
	expect(workflowCredentials(source, 'release')).toEqual({
		credentials: [
			{ alias: 'crates-io', environment: 'crates-io' },
			{ alias: 'npm-token' },
			{ alias: 'npm-token', environment: 'npm' },
			{ alias: 'unwrapped-token' },
		],
		unresolved: ['second', 'expressed', 'embedded'],
	});
	expect(workflowCredentials(source, 'prepare')).toEqual({ credentials: [{ alias: 'prepare-token' }], unresolved: [] });
	expect(workflowCredentials(undefined, 'release')).toEqual({ credentials: [], unresolved: [] });
	expect(workflowCredentials(source, 'prepare', 'unguarded').credentials).toEqual([
		{ alias: 'prepare-token' },
		{ alias: 'stray-token' },
	]);
	const only = `\
jobs:
  only:
    steps:
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["only-token"]' }
`;
	expect(workflowCredentials(only, 'release').credentials).toEqual([{ alias: 'only-token' }]);
	expect([...workflowActions(source)].sort()).toEqual(['begin', 'credentials', 'publish']);
});

test('merging a setup PR grants a credential once when the choice and the workflow both request it', async () => {
	const repository = widget(world.github, { configured: false });
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const choices: SetupChoices = {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:npm/widget'],
			mustPublish: ['pkg:npm/widget'],
			versionScope: 'one-for-stream',
			release: {
				file: 'release-widget.yml',
				job: 'publish',
				existingTriggers: 'keep-and-report',
				commands: 'npm publish',
				publicationSteps: {},
				credentials: { NODE_AUTH_TOKEN: 'npm-token' },
			},
		}],
	};
	const plan = await previewSetup(api, repository.name, choices);
	expect(plan.blockers).toEqual([]);
	expect(plan.notes.filter(note => note.includes('grants it the stored'))).toEqual([
		'release-widget.yml: when the repository owner merges this PR, Beepboop grants it the stored npm-token secret for the release operation.',
	]);
	expect((await applySetup(api, repository.name, plan, plan.choices)).status).toBe(200);
	await world.sealCredential('npm-token');
	expect(await mergedGrants(repository)).toEqual([['npm-token', 'release', 'release-widget.yml', undefined]]);
});

test('merging a shared workflow grants a publication credential to the publication operation only', async () => {
	const repository = widget(world.github, { configured: false });
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const choices: SetupChoices = {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:npm/widget'],
			mustPublish: ['pkg:npm/widget'],
			versionScope: 'one-for-stream',
			prepare: {
				file: 'release-widget.yml',
				job: 'prepare',
				existingTriggers: 'keep-and-report',
				commands: 'npm install',
				publicationSteps: {},
			},
			release: {
				file: 'release-widget.yml',
				job: 'publish',
				existingTriggers: 'keep-and-report',
				commands: 'npm publish',
				publicationSteps: {},
				credentials: { NODE_AUTH_TOKEN: 'npm-token' },
			},
		}],
	};
	const plan = await previewSetup(api, repository.name, choices);
	expect(plan.blockers).toEqual([]);
	expect(plan.notes.filter(note => note.includes('grants it the stored'))).toEqual([
		'release-widget.yml: when the repository owner merges this PR, Beepboop grants it the stored npm-token secret for the release operation.',
	]);
	expect((await applySetup(api, repository.name, plan, plan.choices)).status).toBe(200);
	await world.sealCredential('npm-token');
	expect(await mergedGrants(repository)).toEqual([['npm-token', 'release', 'release-widget.yml', undefined]]);
	await discoverSetup(api, repository.name);
	const merged = await previewSetup(api, repository.name, plan.choices);
	expect(merged.notes.filter(note => note.includes('grants it the stored'))).toEqual([
		'release-widget.yml: when the repository owner merges this PR, Beepboop grants it the stored npm-token secret for the release operation.',
	]);
});

test('setup reads the credential aliases of the job it adds begin to', async () => {
	const repository = widget(world.github, { configured: false });
	world.github.push(repository, {
		'.github/workflows/ship.yml': `\
name: Ship
on: { workflow_dispatch: {} }
jobs:
  ship:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["npm-token"]' }
      - id: npm
        run: npm publish
  lint:
    runs-on: ubuntu-latest
    steps:
      - uses: kjanat/beepboop/actions/credentials@v1
        with: { aliases: '["stray-token"]' }
`,
	}, 'Add a ship workflow');
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const choices: SetupChoices = {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:npm/widget'],
			mustPublish: ['pkg:npm/widget'],
			versionScope: 'one-for-stream',
			release: {
				file: 'ship.yml',
				job: 'ship',
				existingTriggers: 'keep-and-report',
				commands: '',
				publicationSteps: { 'pkg:npm/widget': 'npm' },
			},
		}],
	};
	const plan = await previewSetup(api, repository.name, choices);
	expect(plan.blockers).toEqual([]);
	expect(plan.notes.filter(note => note.includes('grants it the stored'))).toEqual([
		'ship.yml: when the repository owner merges this PR, Beepboop grants it the stored npm-token secret for the release operation.',
	]);
	expect((await applySetup(api, repository.name, plan, plan.choices)).status).toBe(200);
	for (const alias of ['npm-token', 'stray-token']) await world.sealCredential(alias);
	expect(await mergedGrants(repository)).toEqual([['npm-token', 'release', 'ship.yml', undefined]]);
});

test('package tags follow a plain v tag and keep a configured list', async () => {
	const repository = refsRepository();
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const stream = async (tagPrefix: string) => {
		const chosen = choices();
		const [first] = chosen.streams;
		if (!first?.release) throw new Error('No release choice');
		first.release.tagPrefix = tagPrefix;
		const plan = await previewSetup(api, repository.name, chosen);
		expect(plan.blockers).toEqual([]);
		return decodeSync(
			configuration,
			JSON.parse(plan.edits.find(edit => edit.path === '.github/beepboop.json')?.after ?? '{}'),
		).streams['git-remote-refs'];
	};
	expect((await stream('v'))?.['packageTags']).toEqual(packages);
	expect((await stream('refs-v'))?.['packageTags']).toBeUndefined();
	world.github.push(
		repository,
		{
			'.github/beepboop.json': JSON.stringify({
				streams: { 'git-remote-refs': { packages, packageTags: ['pkg:npm/git-remote-refs'] } },
			}),
		},
		'Tag only the npm package',
	);
	await discoverSetup(api, repository.name);
	expect((await stream('v'))?.['packageTags']).toEqual(['pkg:npm/git-remote-refs']);
});

const extra = readFileSync(join(import.meta.dir, '../fixtures/workflows/multi-job-extra.yml'), 'utf8');

test('an additional operation workflow gets its credential grant in its job environment', async () => {
	const repository = world.github.create('octo/refs', {
		'Cargo.toml': `\
[package]
name = "git-remote-refs"
version = "0.1.0"
edition = "2024"
license = "MIT"
`,
		'package.json': '{"name":"git-remote-refs","version":"0.1.0","license":"MIT"}\n',
		'.github/workflows/publish.yml': workflow,
		'.github/workflows/extra.yml': extra,
	});
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const chosen = choices();
	const [stream] = chosen.streams;
	if (!stream) throw new Error('No stream');
	stream.operations = [{
		name: configuredOperationNamed('extra'),
		file: 'extra.yml',
		existingTriggers: 'keep-and-report',
		commands: '',
		publicationSteps: {},
		needs: ['release'],
		publications: ['pkg:npm/git-remote-refs'],
	}];
	const plan = await previewSetup(api, repository.name, chosen);
	expect(plan.blockers).toEqual([]);
	expect(plan.notes).toContain(
		'extra.yml: when the repository owner merges this PR, Beepboop grants it the stored extra-token secret for the extra operation in the extra environment.',
	);
	expect((await applySetup(api, repository.name, plan, plan.choices)).status).toBe(200);
	for (const alias of ['crates-io', 'npm-token', 'extra-token']) await world.sealCredential(alias);
	expect(await mergedGrants(repository)).toEqual([
		['crates-io', 'release', 'publish.yml', 'crates-io'],
		['extra-token', 'extra', 'extra.yml', 'extra'],
		['npm-token', 'release', 'publish.yml', 'npm'],
	]);
});

async function grantsAfterRetainedWorkflowEdit(updated: string) {
	const repository = refsRepository();
	const api = bearer(world, await world.cliSession());
	await discoverSetup(api, repository.name);
	const plan = await previewSetup(api, repository.name, choices());
	expect((await applySetup(api, repository.name, plan, plan.choices)).status).toBe(200);
	world.github.push(
		repository,
		{ '.github/workflows/publish.yml': updated },
		'Edit workflow credential request',
		initialSetupBranch,
	);
	for (const alias of ['crates-io', 'npm-token', 'extra-token']) await world.sealCredential(alias);
	return mergedGrants(repository);
}

test('merging skips an alias that the merged workflow adds without the configuration listing it', async () => {
	const updated = workflow.replace(`aliases: '["crates-io"]'`, `aliases: '["crates-io", "extra-token"]'`);
	expect(await grantsAfterRetainedWorkflowEdit(updated)).toEqual([
		['crates-io', 'release', 'publish.yml', 'crates-io'],
		['npm-token', 'release', 'publish.yml', 'npm'],
	]);
});

test('merging skips a configured credential when the retained workflow changes its reviewed environment', async () => {
	const updated = workflow.replace('    environment: crates-io\n', '    environment: unrelated\n');
	expect(await grantsAfterRetainedWorkflowEdit(updated)).toEqual([['npm-token', 'release', 'publish.yml', 'npm']]);
	expect((await world.db.prepare("SELECT target FROM audit WHERE action='grant.review'").all()).results).toEqual([
		{ target: expect.stringContaining('(crates-io). The merged workflow request differs from the reviewed scope') },
	]);
});

test('a workflow job is inferred from the begin role of the named stream only', () => {
	const evidence: WorkflowEvidence = {
		file: 'release.yml',
		jobs: ['build', 'publish'],
		steps: [],
		events: ['workflow_dispatch'],
		roles: [{ job: 'publish', stream: defaultStreamName, operation: 'release' }],
		preparationJobs: [],
		reportingJobs: ['publish'],
		prepares: false,
		reports: true,
		publishes: true,
	};
	expect(inferredJob('release', defaultStreamName, 'release.yml', evidence, undefined)).toBe('publish');
	expect(inferredJob('release', streamName('docs'), 'release.yml', evidence, undefined)).toBeUndefined();
	expect(inferredJob('release', undefined, 'release.yml', evidence, undefined)).toBeUndefined();
});
