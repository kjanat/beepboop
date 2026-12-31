import { expect, test } from 'bun:test';
import { bearer } from '@root/test/support/http.ts';
import { runWorkflow } from '@root/test/support/repositories.ts';
import { applyChoices, discoverSetup } from '@root/test/support/setup.ts';
import { streamName } from '@root/test/support/streams.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const workflow = (on: string, run: string) => `\
name: Release
${runWorkflow(on, run)}`;
const widget = (on: string) => ({
	'package.json': JSON.stringify({ name: 'widget', version: '1.2.0' }),
	'.github/workflows/release.yml': workflow(on, 'npm publish'),
});
const plugin = (file: string, tags: string) => ({
	'Cargo.toml': `\
[package]
name = "tools"
version = "0.1.0"
publish = false
`,
	[`.github/workflows/${file}`]: workflow(
		`{ push: { tags: '${tags}' } }`,
		'gh release create "$GITHUB_REF_NAME" plugin.wasm',
	),
});

async function adopt(files: Record<string, string>, change: (choices: SetupChoices) => SetupChoices = same => same) {
	const repository = world.github.create('octo/widget', files);
	const api = bearer(world, await world.cliSession());
	const proposed = await discoverSetup(api, repository.name);
	const choices = change(proposed.choices);
	await applyChoices(api, repository.name, choices);
	world.github.merge(repository, 1);
	const reopened = await discoverSetup(api, repository.name);
	return { choices, reopened: reopened.choices };
}
const stages = (choices: SetupChoices) =>
	choices.streams.flatMap(stream => stream.operations ?? []).map(({ file, ref, needs, publications }) => ({
		file,
		ref,
		needs,
		publications,
	}));

test.each([
	['a prefixed tag', '{ push: { tags: [widget-v*] } }', 'refs/tags/widget-v*'],
	['two tag families', "{ push: { tags: ['foo-v*', 'bar-v*'] } }", 'refs/tags/foo-v*'],
	['a tag or a dispatch', '{ push: { tags: [widget-v*] }, workflow_dispatch: {} }', 'refs/tags/widget-v*'],
])('a workflow that starts on %s becomes a release stage on the tag', async (_, on, ref) => {
	const { choices, reopened } = await adopt(widget(on));
	expect(stages(choices)).toEqual([
		{ file: 'release.yml', ref, needs: ['release'], publications: ['pkg:npm/widget'] },
	]);
	expect(reopened.streams).toEqual(choices.streams);
});

test.each([
	[
		'also runs for branches',
		'{ push: { tags: [widget-v*], branches: [master, next] } }',
		'release.yml: its triggers also start it for other work; move the release jobs to their own workflow first',
	],
	[
		'starts by hand and has no named publishing step',
		'{ workflow_dispatch: {} }',
		'release.yml: select the publishing command step for pkg:npm/widget',
	],
])('setup asks for a change when the publishing workflow %s', async (_, on, blocker) => {
	const repository = world.github.create('octo/widget', widget(on));
	const plan = await discoverSetup(bearer(world, await world.cliSession()), repository.name);
	expect(plan.blockers).toEqual([blocker]);
});

test.each([
	['github.event_name', 'github.event_name'],
	['github.event.release.tag_name', 'github.event.release'],
	['github.event.action', 'github.event.action'],
	["github.event['action']", 'github.event.action'],
	['github.event.head_commit.message', 'github.event.head_commit'],
])('setup refuses a publishing workflow that reads %s', async (expression, named) => {
	const { '.github/workflows/release.yml': workflow = '', ...files }: Record<string, string> = widget(
		'{ push: { tags: [widget-v*] } }',
	);
	const repository = world.github.create('octo/widget', {
		...files,
		'.github/workflows/release.yml': `${workflow}      - run: echo "\${{ ${expression} }}"\n`,
	});
	const plan = await discoverSetup(bearer(world, await world.cliSession()), repository.name);
	expect(plan.blockers).toEqual([
		`release.yml: it reads ${named}, which changes when Beepboop starts the workflow`,
	]);
});

test('setup accepts a workflow that already starts only by hand and checks that', async () => {
	const { '.github/workflows/release.yml': workflow = '', ...files }: Record<string, string> = widget(
		'{ workflow_dispatch: {} }',
	);
	const repository = world.github.create('octo/widget', {
		...files,
		'.github/workflows/release.yml': `${workflow}  announce:
    if: github.event_name == 'workflow_dispatch'
    runs-on: ubuntu-latest
    steps:
      - run: echo published
`,
	});
	const plan = await discoverSetup(bearer(world, await world.cliSession()), repository.name);
	expect(plan.blockers).toEqual([]);
});

test('setup accepts a publishing workflow that reads the repository from its event', async () => {
	const { '.github/workflows/release.yml': workflow = '', ...files }: Record<string, string> = widget(
		'{ push: { tags: [widget-v*] } }',
	);
	const repository = world.github.create('octo/widget', {
		...files,
		'.github/workflows/release.yml': `${workflow}      - run: echo "\${{ github.event.repository.name }}"\n`,
	});
	expect((await discoverSetup(bearer(world, await world.cliSession()), repository.name)).blockers).toEqual([]);
});

test('a tag prefix with a directory is proposed, applied and restored', async () => {
	const { choices, reopened } = await adopt(plugin('release.yml', 'tools/v*'));
	expect(choices.streams[0]?.versionSource).toEqual({ kind: 'tags', prefix: 'tools/v' });
	expect(stages(choices).map(stage => stage.ref)).toEqual(['refs/tags/tools/v*']);
	expect(reopened.streams).toEqual(choices.streams);
});

test('a workflow filename with dots is adopted', async () => {
	const { choices, reopened } = await adopt(plugin('release.plugin.yml', 'v*'));
	expect(stages(choices).map(stage => stage.file)).toEqual(['release.plugin.yml']);
	expect(reopened.streams).toEqual(choices.streams);
});

test('reopening setup keeps an empty required set', async () => {
	const { reopened } = await adopt(
		widget('{ push: { tags: [widget-v*] } }'),
		choices => ({ streams: choices.streams.map(stream => ({ ...stream, mustPublish: [] })) }),
	);
	expect(reopened.streams[0]?.mustPublish).toEqual([]);
});

test('each adopted tag family gets its own release starter', async () => {
	const release = (name: string) => `\
name: ${name}
on: { push: { tags: ['${name}-v*'] } }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: npm publish packages/${name}
`;
	const { choices } = await adopt({
		'packages/alpha/package.json': JSON.stringify({ name: 'alpha', version: '1.0.0' }),
		'packages/beta/package.json': JSON.stringify({ name: 'beta', version: '2.0.0' }),
		'package-lock.json': '{}\n',
		'.github/workflows/alpha.yml': release('alpha'),
		'.github/workflows/beta.yml': release('beta'),
		'.github/workflows/release-alpha.yml': workflow('{ workflow_dispatch: {} }', 'echo taken'),
	});
	expect(choices.streams.map(stream => ({
		name: stream.name,
		prepare: stream.prepare?.file,
		release: stream.release && { file: stream.release.file, tagPrefix: stream.release.tagPrefix },
	}))).toEqual([
		{
			name: streamName('alpha'),
			prepare: 'prepare-release.yml',
			release: { file: 'release-alpha-2.yml', tagPrefix: 'alpha-v' },
		},
		{
			name: streamName('beta'),
			prepare: 'prepare-release-2.yml',
			release: { file: 'release-beta.yml', tagPrefix: 'beta-v' },
		},
	]);
	expect(stages(choices).map(({ ref, needs }) => ({ ref, needs }))).toEqual([
		{ ref: 'refs/tags/alpha-v*', needs: ['release'] },
		{ ref: 'refs/tags/beta-v*', needs: ['release'] },
	]);
});
