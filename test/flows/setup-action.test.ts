import { expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { testActionMajor } from '@root/test/support/action-refs.ts';
import { materialize } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { npmManifest } from '@root/test/support/repositories.ts';
import { resolvedRepositoryConfiguration } from '@root/test/support/setup.ts';
import { streamName } from '@root/test/support/streams.ts';
import { Effect, Result, Schema } from 'effect';
import { parse, stringify } from 'yaml';
import { requestBody } from '@/actions/protocol.ts';
import { discover } from '@/discovery/domain/discover.ts';
import { builtinPresets } from '@/domain/configuration/builtin-presets.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import { actionReleaseWorkflowFile } from '@/domain/setup-choices-and-requests.ts';
import { parseSetupPlan } from '@/domain/setup-plan.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync, mutableStruct } from '@/kernel/schema/structs.ts';
import { previewSetup } from '@/setup/draft.ts';
import { supportsRefPlan } from '@/setup/publishing.ts';
import { generatedPublishers } from '@/setup/summary.ts';
import { actionReleaseOffer } from '@/setup/workflows/action-release.ts';

type ActionRelease = NonNullable<SetupChoices['streams'][number]['actionRelease']>;

function snapshot(files: Record<string, string>): Snapshot {
	return {
		repository: { id: 1, name: 'octo/action', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: Object.keys(files),
	};
}
async function preview(source: Snapshot, choices?: SetupChoices) {
	return Effect.runPromise(
		previewSetup(
			source,
			discover(source),
			choices,
			{ resolveAction: testActionMajor, head: null },
			await resolvedRepositoryConfiguration(source),
		),
	);
}

test('ref publisher inspection preserves a failed metadata response read and its cause', async () => {
	const cause = new Error('socket closed before the response body arrived');
	const inspected = await Effect.runPromise(Effect.result(supportsRefPlan(async () => new Response(new ReadableStream({
		start(controller) {
			controller.error(cause);
		},
	})), 'v1.17.7')));
	if (Result.isSuccess(inspected)) throw new Error('Expected metadata inspection to fail');
	expect(inspected.failure.message).toContain('Could not read the response');
	expect(inspected.failure.message).toContain(cause.message);
	expect(inspected.failure.cause).toBe(cause);
});

test('the github-action preset names the release workflow that setup generates', () => {
	const file = mutableStruct({ file: Schema.String });
	const preset = decodeSync(
		mutableStruct({
			streams: mutableStruct({
				main: mutableStruct({
					release: mutableStruct({ workflow: file }),
				}),
			}),
		}),
		builtinPresets['github-action'],
	);
	expect(preset.streams.main.release.workflow.file).toBe(actionReleaseWorkflowFile);
});

test('Yarn build suggestions respect the packageManager major version', () => {
	for (const [version, install] of [['1.22.22', '--frozen-lockfile'], ['4.10.3', '--immutable']]) {
		const offer = actionReleaseOffer(
			snapshot({
				'action.yml': 'runs: {using: node24, main: main.mjs}',
				'package.json': JSON.stringify({ packageManager: `yarn@${version}`, scripts: { build: 'tsdown' } }),
			}),
		);
		expect(offer?.commands).toBe(`\
yarn install ${install}
yarn build`);
	}
});

test('a new distribution workflow builds the action and publishes selected npm packages', async () => {
	const source = snapshot({
		'action.yml': 'runs: {using: node24, main: dist/main.mjs}',
		'package.json': JSON.stringify({
			...JSON.parse(npmManifest('widget', '1.0.0')),
			packageManager: 'bun@1.4.4',
			scripts: { build: 'tsdown' },
		}),
	});
	const plan = await preview(source, {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:npm/widget'],
			mustPublish: ['pkg:npm/widget'],
			versionScope: 'one-for-stream',
			actionRelease: { kind: 'distribution', files: ['dist/main.mjs'] },
		}],
	});
	expect(plan.blockers).toEqual([]);
	expect(generatedPublishers(defined(plan.choices.streams[0]), plan).map(({ workflow }) => workflow.file)).toEqual([
		'release.yml',
	]);
	const workflow = parse(defined(plan.edits.find(edit => edit.path === '.github/workflows/release.yml')).after);
	const steps = workflow.jobs.release.steps;
	const build = steps.findIndex((step: { run?: string }) => step.run?.includes('bun run build'));
	const publish = steps.findIndex((step: { uses?: string }) => step.uses?.includes('/actions/publish@'));
	expect(build).toBeGreaterThanOrEqual(0);
	expect(publish).toBeGreaterThan(build);
	expect(steps.some((step: { uses?: string }) => step.uses?.includes('/actions/report@'))).toBe(false);
});

test.each(
	[
		{ written: true, kind: 'source', signed: true },
		{ written: false, kind: 'source', signed: false },
		{ written: true, kind: 'distribution', signed: true },
		{ written: false, kind: 'distribution', signed: undefined },
	] as const,
)('setup of a $kind release turns the written `signed: $written` into $signed', async ({ written, kind, signed }) => {
	const source = snapshot({ 'action.yml': 'runs: {using: composite, steps: []}' });
	const choices = (actionRelease: ActionRelease): SetupChoices => ({
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease,
			release: {
				file: 'release.yml',
				job: 'release',
				commands: 'bun run build',
				existingTriggers: 'replace-with-dispatch',
				publicationSteps: {},
			},
		}],
	});
	const first = await preview(source, choices({ kind: 'source' }));
	const files = { ...source.files, ...Object.fromEntries(first.edits.map(edit => [edit.path, edit.after])) };
	const config = JSON.parse(defined(files['.github/beepboop.json']));
	config.streams.main.release.workflow.refs = { phase: 'version', prefix: 'v', immutable: true, signed: written };
	files['.github/beepboop.json'] = JSON.stringify(config);
	const plan = await preview(
		snapshot(files),
		choices(kind === 'source' ? { kind } : { kind, files: ['dist/main.mjs'] }),
	);
	expect(plan.blockers).toEqual([]);
	const edited = plan.edits.find(edit => edit.path === '.github/beepboop.json')?.after
		?? files['.github/beepboop.json'];
	expect(JSON.parse(edited).streams.main.release.workflow.refs.signed).toBe(signed);
});

test('manual publication workflows inherit their configured ref prefix and receive ref and Release steps', async () => {
	const source = snapshot({ 'action.yml': 'runs: {using: composite, steps: []}' });
	const first = await preview(source, {
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'source' },
			release: {
				file: 'release.yml',
				job: 'release',
				commands: '',
				existingTriggers: 'replace-with-dispatch',
				publicationSteps: {},
				tagPrefix: 'tool-v',
			},
		}],
	});
	const files = { ...source.files, ...Object.fromEntries(first.edits.map(edit => [edit.path, edit.after])) };
	const config = JSON.parse(defined(files['.github/beepboop.json']));
	delete config.streams.main.release.workflow.setup;
	config.streams.main.release.workflow.refs = { phase: 'version', prefix: 'tool-v' };
	delete config.streams.main.workflows;
	files['.github/beepboop.json'] = JSON.stringify(config);
	delete files['.github/workflows/action-aliases.yml'];
	const workflow = parse(defined(files['.github/workflows/release.yml']));
	workflow.jobs.release.steps = workflow.jobs.release.steps.filter((step: { uses?: string }) =>
		!/\/actions\/(?:publish-refs|publish-release|token)@/.test(step.uses ?? '')
	);
	files['.github/workflows/release.yml'] = stringify(workflow);
	const plan = await preview(snapshot(files), {
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'source' },
			release: {
				file: 'release.yml',
				job: 'release',
				commands: '',
				existingTriggers: 'replace-with-dispatch',
				publicationSteps: {},
			},
		}],
	});
	expect(plan.blockers).toEqual([]);
	const next = JSON.parse(defined(plan.edits.find(edit => edit.path === '.github/beepboop.json')).after).streams.main;
	expect(next.release.workflow.refs.prefix).toBe('tool-v');
	expect(next.workflows.aliases.refs.prefix).toBe('tool-v');
	const content = defined(plan.edits.find(edit => edit.path === '.github/workflows/release.yml')).after;
	expect(content).toContain('/actions/publish-refs@');
	expect(content).toContain('/actions/publish-release@');
});

test('an identical build before the reviewed checkout does not satisfy distribution publication', async () => {
	const source = snapshot({
		'action.yml': 'runs: {using: node24, main: main.mjs}',
		'main.mjs': 'source',
		'package.json': JSON.stringify({ private: true, packageManager: 'bun@1.4.4', scripts: { build: 'tsdown' } }),
	});
	const first = await preview(source, {
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'distribution', files: ['main.mjs'] },
		}],
	});
	const files = { ...source.files, ...Object.fromEntries(first.edits.map(edit => [edit.path, edit.after])) };
	const workflow = parse(defined(files['.github/workflows/release.yml']));
	const steps = workflow.jobs.release.steps;
	const [build] = steps.splice(steps.findIndex((step: { run?: string }) => step.run?.includes('bun run build')), 1);
	const reviewed = steps.findIndex((step: { with?: { ref?: string } }) => step.with?.ref?.includes('sourceSha'));
	steps.splice(reviewed, 0, build);
	files['.github/workflows/release.yml'] = stringify(workflow);
	expect((await preview(snapshot(files), first.choices)).blockers).toEqual([
		'release.yml: move the steps before the checkout of the execution sourceSha after that checkout',
	]);
	steps.splice(steps.indexOf(build), 1);
	steps.unshift(build);
	files['.github/workflows/release.yml'] = stringify(workflow);
	const plan = await preview(snapshot(files), first.choices);
	expect(plan.blockers).toEqual([]);
	const nextSteps =
		parse(defined(plan.edits.find(edit => edit.path === '.github/workflows/release.yml')).after).jobs.release.steps;
	const checkout = nextSteps.findIndex((step: { with?: { ref?: string } }) => step.with?.ref?.includes('sourceSha'));
	const refs = nextSteps.findIndex((step: { uses?: string }) => step.uses?.includes('/actions/publish-refs@'));
	expect(nextSteps.slice(checkout + 1, refs).some((step: { run?: string }) => step.run?.includes('bun run build')))
		.toBe(true);
});

test('adoption offers action refs only for action metadata at root or nested paths', async () => {
	expect(actionReleaseOffer(snapshot({ 'README.md': 'hi' }))).toBeUndefined();
	for (const path of ['action.yml', 'action.yaml', 'actions/tool/action.yml', 'packages/tool/action.yaml']) {
		const source = snapshot({
			[path]: `\
name: Tool
runs:
  using: composite
  steps: []
`,
		});
		const plan = await preview(source);
		expect(plan.actionReleaseOffer).toEqual({ manifests: [path], files: [], missing: [], commands: '' });
		expect(plan.choices.streams.every(stream => stream.actionRelease === undefined)).toBe(true);
		expect((await Effect.runPromise(parseSetupPlan(plan))).actionReleaseOffer).toEqual(plan.actionReleaseOffer);
	}
});

test('JavaScript entry points resolve against their metadata folder and reject unsafe paths', () => {
	const source = snapshot({
		'packages/a/action.yaml': `\
runs:
  using: node24
  main: ./bundle/start.mjs
  post: bundle/finish.mjs
  pre: ../../shared/pre.mjs
`,
		'packages/a/bundle/finish.mjs': '// saved',
		'action.yml': `\
runs:
  using: node24
  main: /absolute.mjs
  post: \${{ inputs.path }}
  pre: ../escape.mjs
`,
		'package.json': JSON.stringify({ private: true, packageManager: 'bun@1.4.4', scripts: { build: 'tsdown' } }),
	});
	expect(actionReleaseOffer(source)).toEqual({
		manifests: ['action.yml', 'packages/a/action.yaml'],
		files: ['packages/a/bundle/finish.mjs', 'packages/a/bundle/start.mjs', 'shared/pre.mjs'],
		missing: ['packages/a/bundle/start.mjs', 'shared/pre.mjs'],
		commands: `\
bun install --frozen-lockfile
bun run build`,
	});
});

test('composite and Docker actions can adopt immutable patch releases and dependent major/minor refs', async () => {
	for (const runs of [
		`\
using: composite
  steps: []`,
		`\
using: docker
  image: Dockerfile`,
	]) {
		const source = snapshot({
			'action.yml': `\
name: Tool
runs:
  ${runs}
`,
		});
		const plan = await preview(source, {
			streams: [{
				name: defaultStreamName,
				packages: [],
				mustPublish: [],
				versionScope: 'none',
				actionRelease: { kind: 'source' },
			}],
		});
		expect(plan.blockers).toEqual([]);
		const config = JSON.parse(defined(plan.edits.find(edit => edit.path === '.github/beepboop.json')).after);
		expect(config.streams.main.release.workflow.refs).toEqual({
			phase: 'version',
			prefix: 'v',
			immutable: true,
		});
		expect(config.streams.main.versionSource).toEqual({ kind: 'tags', prefix: 'v' });
		expect(config.streams.main.workflows.aliases).toMatchObject({
			needs: ['release'],
			refs: { phase: 'aliases', aliases: ['major', 'minor'] },
		});
		const release = defined(plan.edits.find(edit => edit.path === '.github/workflows/release.yml')).after;
		expect(release).toContain('/actions/publish-release@');
		expect(release).not.toContain('bun run build');
		expect(config.streams.main.workflows.aliases.file).toBeUndefined();
		expect(plan.edits.some(edit => edit.path.endsWith('action-aliases.yml'))).toBe(false);
	}
});

test('setup leaves a mixed alias list under repository control', async () => {
	const metadata = { file: 'tools/oracle.json', key: 'version' };
	const aliases = ['major', 'minor', { prefix: 'upstream-', metadata, kind: 'signed' }];
	const source = snapshot({
		'action.yml': 'name: Tool\nruns: {using: composite, steps: []}\n',
		'tools/oracle.json': '{"version":"0.12.0"}',
		'.github/beepboop.json': JSON.stringify({
			extends: ['beepboop:github-action'],
			streams: {
				main: {
					release: { workflow: { refs: { immutable: true } } },
					workflows: { aliases: { refs: { aliases } } },
				},
			},
		}),
	});
	const plan = await preview(source);
	expect(plan.choices.streams[0]?.actionRelease).toBeUndefined();
	expect(plan.edits.some(edit => edit.path.endsWith('action-aliases.yml'))).toBe(false);
});

test('an action-only stream retains its selected prefix across patch, minor and major refs', async () => {
	const source = snapshot({
		'action.yml': `\
name: Tool
runs:
  using: composite
  steps: []
`,
	});
	const plan = await preview(source, {
		streams: [{
			name: streamName('tool'),
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			versionSource: { kind: 'tags', prefix: 'tool-v' },
			actionRelease: { kind: 'source' },
		}],
	});
	expect(plan.blockers).toEqual([]);
	const stream = JSON.parse(defined(plan.edits.find(edit => edit.path === '.github/beepboop.json')).after).streams.tool;
	expect(stream.versionSource.prefix).toBe('tool-v');
	expect(stream.release.workflow.refs.prefix).toBe('tool-v');
	expect(stream.workflows.aliases.refs.prefix).toBe('tool-v');
	expect(stream.workflows.aliases.refs.aliases).toEqual(['major', 'minor']);
});

test.each([{ signed: true }, { kind: 'annotated' }])(
	'setup preserves the alias policy %j',
	async policy => {
		const source = snapshot({ 'action.yml': 'runs: {using: composite, steps: []}' });
		const choices: SetupChoices = {
			streams: [{
				name: defaultStreamName,
				packages: [],
				mustPublish: [],
				versionScope: 'none',
				actionRelease: { kind: 'source' },
			}],
		};
		const adopted = await preview(source, choices);
		const files = { ...source.files, ...Object.fromEntries(adopted.edits.map(edit => [edit.path, edit.after])) };
		const config = JSON.parse(defined(files['.github/beepboop.json']));
		Object.assign(config.streams.main.workflows.aliases.refs, policy);
		files['.github/beepboop.json'] = JSON.stringify(config);
		const plan = await preview(snapshot(files), choices);
		expect(plan.blockers).toEqual([]);
		const next = JSON.parse(
			plan.edits.find(edit => edit.path === '.github/beepboop.json')?.after ?? files['.github/beepboop.json'],
		);
		expect(next.streams.main.workflows.aliases.refs).toEqual(config.streams.main.workflows.aliases.refs);
	},
);

test('setup hands the aliases of an earlier generated workflow to Beepboop and says to delete that file', async () => {
	const workflow = '.github/workflows/action-aliases.yml';
	const refs = { phase: 'aliases', prefix: 'v', aliases: ['major', 'minor'] };
	const source = snapshot({
		'action.yml': 'runs: {using: composite, steps: []}',
		[workflow]: 'on: workflow_dispatch\njobs: {}\n',
		'.github/workflows/release.yml': 'on: workflow_dispatch\njobs: {}\n',
		'.github/beepboop.json': JSON.stringify({
			streams: {
				main: {
					versionSource: { kind: 'tags', prefix: 'v' },
					release: { workflow: { file: 'release.yml', refs: { phase: 'version', immutable: true } } },
					workflows: {
						aliases: { file: 'action-aliases.yml', ref: 'master', needs: ['release'], publications: [], refs },
					},
				},
			},
		}),
	});
	const plan = await preview(source, {
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'source' },
		}],
	});
	const config = JSON.parse(defined(plan.edits.find(edit => edit.path === '.github/beepboop.json')).after);
	expect(config.streams.main.workflows.aliases).toEqual({ needs: ['release'], refs });
	expect(plan.notes).toContain('action-aliases.yml: Beepboop now moves the aliases itself. Delete this workflow.');
});

test('adopting action aliases blocks an unrelated aliases operation without replacing it', async () => {
	const source = snapshot({
		'action.yml': `\
name: Tool
runs:
  using: composite
  steps: []
`,
	});
	const choices: SetupChoices = {
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'source' },
		}],
	};
	const adopted = await preview(source, choices);
	const files = { ...source.files, ...Object.fromEntries(adopted.edits.map(edit => [edit.path, edit.after])) };
	const config = JSON.parse(defined(files['.github/beepboop.json']));
	const ownerAliases = {
		file: 'owner-other.yml',
		ref: 'master',
		needs: ['release'],
		publications: [],
		refs: { phase: 'aliases', prefix: 'custom-', aliases: ['major'] },
	};
	config.streams.main.workflows.aliases = ownerAliases;
	files['.github/beepboop.json'] = JSON.stringify(config);
	const plan = await preview(snapshot(files), choices);
	expect(plan.blockers.some(blocker => blocker.includes('aliases operation is already in use'))).toBe(true);
	const next = JSON.parse(
		plan.edits.find(edit => edit.path === '.github/beepboop.json')?.after ?? files['.github/beepboop.json'],
	);
	expect(next.streams.main.workflows.aliases).toEqual(ownerAliases);
	expect(plan.edits.some(edit => edit.path === '.github/workflows/action-aliases.yml')).toBe(false);
});

test('switching an existing managed source action to distribution inserts the chosen build before publication', async () => {
	for (const shared of [false, true]) {
		const source = snapshot({
			'action.yml': `\
name: Tool
runs:
  using: node24
  main: main.mjs
`,
			'main.mjs': 'original',
			'package.json': JSON.stringify({ private: true, packageManager: 'bun@1.4.4', scripts: { build: 'tsdown' } }),
		});
		const first = await preview(source, {
			streams: [{
				name: defaultStreamName,
				packages: [],
				mustPublish: [],
				versionScope: 'none',
				actionRelease: { kind: 'source' },
				...(shared
					? {
						prepare: {
							file: 'release.yml',
							job: 'prepare',
							existingTriggers: 'replace-with-dispatch' as const,
							commands: 'true',
							publicationSteps: {},
						},
						release: {
							file: 'release.yml',
							job: 'publish',
							existingTriggers: 'replace-with-dispatch' as const,
							commands: '',
							publicationSteps: {},
							tagPrefix: 'v',
						},
					}
					: {}),
			}],
		});
		const adopted = snapshot({
			...source.files,
			...Object.fromEntries(first.edits.map(edit => [edit.path, edit.after])),
		});
		const commands = `\
bun install --frozen-lockfile
bun run build`;
		const plan = await preview(adopted, {
			streams: [{
				...defined(first.choices.streams[0]),
				actionRelease: { kind: 'distribution', files: ['main.mjs'] },
				release: { ...defined(defined(first.choices.streams[0]).release), commands },
			}],
		});
		expect(plan.blockers).toEqual([]);
		const workflow = parse(defined(plan.edits.find(edit => edit.path === '.github/workflows/release.yml')).after);
		const steps = workflow.jobs[shared ? 'publish' : 'release'].steps;
		const build = steps.findIndex((step: { run?: string }) => step.run?.trim() === commands);
		const refs = steps.findIndex((step: { uses?: string }) => step.uses?.includes('/publish-refs@'));
		expect(build).toBeGreaterThanOrEqual(0);
		expect(build).toBeLessThan(refs);
		expect(steps.some((step: { uses?: string }) => step.uses?.startsWith('oven-sh/setup-bun@'))).toBe(true);
	}
});

test('distribution adoption publishes the reviewed file list and builds using packageManager', async () => {
	const source = snapshot({
		'action.yaml': `\
name: Tool
runs:
  using: node24
  main: output/start.mjs
  post: output/finish.mjs
`,
		'package.json': JSON.stringify({
			name: 'tool',
			version: '1.0.0',
			private: true,
			packageManager: 'bun@1.4.4',
			scripts: { build: 'tsdown' },
		}),
	});
	const files = ['output/start.mjs', 'output/finish.mjs', 'output/LICENSES.txt'];
	const choices: SetupChoices = {
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'distribution', files },
		}],
	};
	const plan = await preview(source, choices);
	expect(plan.blockers).toEqual([]);
	const config = JSON.parse(defined(plan.edits.find(edit => edit.path === '.github/beepboop.json')).after);
	expect(config.streams.main.release.workflow.refs).toMatchObject({
		immutable: true,
		distribution: { files, ancestry: 'ours' },
	});
	const content = defined(plan.edits.find(edit => edit.path === '.github/workflows/release.yml')).after;
	const workflow = parse(content);
	const steps = workflow.jobs.release.steps;
	expect(steps.find((step: { uses?: string }) => step.uses?.includes('oven-sh/setup-bun@'))).toEqual({
		uses: 'oven-sh/setup-bun@v2',
	});
	const input = steps.find((step: { uses?: string }) => step.uses?.includes('/publish-refs@')).with.files;
	const checkout = materialize(source.files);
	try {
		for (const file of files) await Bun.write(join(checkout.dir, file), `built ${file}`);
		const request = requestBody('refs-plan', {
			EXECUTION_ID: 'execution',
			DISTRIBUTION_PATHS: input,
			GITHUB_WORKSPACE: checkout.dir,
		}, 0);
		expect(Result.isSuccess(request)).toBe(true);
		if (Result.isSuccess(request)) {
			expect(request.success).toEqual({
				executionId: 'execution',
				files: files.map(path => ({
					path,
					before: '',
					encoding: 'base64',
					mode: '100644',
					after: Buffer.from(`built ${path}`).toString('base64'),
				})),
			});
		}
	} finally {
		rmSync(checkout.dir, { recursive: true, force: true });
	}
	expect(content).toContain('bun run build');
	expect(content).not.toContain('bun-version');
	const refreshed = await preview(
		snapshot({ ...source.files, ...Object.fromEntries(plan.edits.map(edit => [edit.path, edit.after])) }),
	);
	expect(refreshed.blockers).toEqual([]);
	expect(refreshed.choices.streams[0]?.actionRelease).toEqual({ kind: 'distribution', files });
	expect(refreshed.edits).toEqual([]);
	const committed = snapshot({
		...source.files,
		...Object.fromEntries(plan.edits.map(edit => [edit.path, edit.after])),
		'output/start.mjs': 'built',
		'output/finish.mjs': 'built',
	});
	const switched = await preview(committed, {
		streams: [{
			...defined(refreshed.choices.streams[0]),
			actionRelease: { kind: 'source' },
			release: { ...defined(defined(refreshed.choices.streams[0]).release), commands: '' },
		}],
	});
	expect(switched.blockers).toEqual([]);
	const switchedWorkflow = parse(
		defined(switched.edits.find(edit => edit.path === '.github/workflows/release.yml')).after,
	);
	const switchedRefs = switchedWorkflow.jobs.release.steps.find((step: { uses?: string }) =>
		step.uses?.includes('/publish-refs@')
	);
	expect(switchedRefs.with?.files).toBeUndefined();
	expect(
		Result.getOrThrow(
			requestBody('refs-plan', { EXECUTION_ID: 'execution', DISTRIBUTION_PATHS: switchedRefs.with?.files }, 0),
		),
	).toEqual({ executionId: 'execution' });
	const untouched = await preview(source, {
		streams: choices.streams.map(({ actionRelease: _action, ...stream }) => stream),
	});
	expect(untouched.edits.some(edit => edit.path.endsWith('action-aliases.yml'))).toBe(false);
	expect(untouched.edits.find(edit => edit.path === '.github/beepboop.json')?.after).not.toContain('immutable');
});

test('a new stream beside a configured one gets its own default prefix', async () => {
	const source = snapshot({
		'action.yml': `\
name: Tool
runs:
  using: composite
  steps: []
`,
	});
	const first = await preview(source, {
		streams: [{
			name: defaultStreamName,
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'source' },
		}],
	});
	const adopted = snapshot({
		...source.files,
		...Object.fromEntries(first.edits.map(edit => [edit.path, edit.after])),
	});
	const plan = await preview(adopted, {
		streams: [{
			name: streamName('tools'),
			packages: [],
			mustPublish: [],
			versionScope: 'none',
			actionRelease: { kind: 'source' },
			release: {
				file: 'tools.yml',
				job: 'release',
				commands: '',
				existingTriggers: 'replace-with-dispatch',
				publicationSteps: {},
			},
		}],
	});
	const streams = JSON.parse(defined(plan.edits.find(edit => edit.path === '.github/beepboop.json')).after).streams;
	expect(streams.main.release.workflow.refs.prefix).toBe('v');
	expect(streams.tools.release.workflow.refs.prefix).toBe('tools-v');
});
