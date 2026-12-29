import { describe, expect, test } from 'bun:test';
import type { Repository } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { one } from '@root/test/support/lists.ts';
import { only, releaseExecutions } from '@root/test/support/releases.ts';
import { editableConfiguration, npmManifest, passChecks, widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Schema } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { decodeSync, looseStruct, mutableArray } from '@/kernel/schema/structs.ts';
import { withModuleMoves } from '@/release/domain/planning/module-moves.ts';
import { planReleaseSet } from '@/release/domain/planning/plan.ts';

let world: World;
eachWorld(created => {
	world = created;
});

function snapshotOf(files: Record<string, string>): Snapshot {
	return {
		repository: { id: 1, name: 'octo/widget', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: Object.keys(files),
	};
}

async function moved(files: Record<string, string>, version: string, manifest = 'go.mod') {
	const snapshot = snapshotOf(files);
	const packages = discover(snapshot, ['go']).packages.filter(pkg => pkg.manifest === manifest);
	const edits: Edit[] = [];
	const diagnostics: string[] = [];
	const plan = await Effect.runPromise(
		withModuleMoves(snapshot, [{ packages, version }], { sourceSha: snapshot.sha, edits, diagnostics }),
	);
	return { ...plan, files: { ...files, ...Object.fromEntries(plan.edits.map(edit => [edit.path, edit.after])) } };
}

describe('a module on /v2 released as 3.0.0', () => {
	const goMod = 'module github.com/octo/widget/cli/v2\n\ngo 1.26\n';

	test.each([
		[
			'an import',
			'cli/main.go',
			'import "github.com/octo/widget/cli/v2/run"',
			'import "github.com/octo/widget/cli/v3/run"',
		],
		['a text in Go code', 'cli/main.go', '"/cli/v2/cmd/"', '"/cli/v3/cmd/"'],
		[
			'a package URL',
			'.github/x.yml',
			'pkg:golang/github.com/octo/widget/cli/v2',
			'pkg:golang/github.com/octo/widget/cli/v3',
		],
		[
			'a linker flag',
			'Makefile',
			'-X github.com/octo/widget/cli/v2.Version=1',
			'-X github.com/octo/widget/cli/v3.Version=1',
		],
		[
			'an install of the latest version',
			'README.md',
			'github.com/octo/widget/cli/v2@latest',
			'github.com/octo/widget/cli/v3@latest',
		],
		[
			'an install of a version',
			'README.md',
			'github.com/octo/widget/cli/v2/a@v2.4.0',
			'github.com/octo/widget/cli/v3/a@v3.0.0',
		],
		[
			'an install of a major version',
			'README.md',
			'github.com/octo/widget/cli/v2@v2',
			'github.com/octo/widget/cli/v3@v3',
		],
	])('changes %s', async (_name, path, before, after) => {
		const { files } = await moved({ 'cli/go.mod': goMod, [path]: before }, '3.0.0', 'cli/go.mod');
		expect(files[path]).toBe(after);
	});

	test.each([
		['a version tag', 'README.md', 'cli/v2.4.0'],
		['the module of another project', 'cli/main.go', 'import "cloud.google.com/cli/v2"'],
		['a longer major version', 'README.md', 'github.com/octo/widget/cli/v21'],
		['the changelog', 'CHANGELOG.md', 'Added github.com/octo/widget/cli/v2'],
		['checksums', 'cli/go.sum', 'github.com/octo/widget/cli/v2 v2.4.0 h1:abc='],
		['vendored code', 'vendor/modules.txt', '# github.com/octo/widget/cli/v2 v2.4.0'],
	])('leaves %s', async (_name, path, text) => {
		const { files } = await moved({ 'cli/go.mod': goMod, [path]: text }, '3.0.0', 'cli/go.mod');
		expect(files[path]).toBe(text);
	});

	test('changes go.mod and drops its retractions, which Go refuses on another major path', async () => {
		const retracting = `${goMod}
// Broken on Windows.
retract v2.1.0

retract (
	v2.2.0 // wrong checksum
	[v2.3.0, v2.3.4]
)

require example.com/lib v1.0.0
`;
		const { files } = await moved({ 'cli/go.mod': retracting }, '3.0.0', 'cli/go.mod');
		expect(files['cli/go.mod']).toBe(
			'module github.com/octo/widget/cli/v3\n\ngo 1.26\n\nrequire example.com/lib v1.0.0\n',
		);
	});
});

describe('a module without a major in its path released as 2.0.0', () => {
	const goMod = 'module github.com/octo/widget\n\ngo 1.26\n';
	const main = (path: string) => `package main

import "${path}/run"

const home = "github.com/octo/widget"
`;

	test.each([
		['imports, not other texts', 'main.go', main('github.com/octo/widget'), main('github.com/octo/widget/v2')],
		['a package URL', '.github/x.yml', '"pkg:golang/github.com/octo/widget"', '"pkg:golang/github.com/octo/widget/v2"'],
		['the module name in a workflow', '.github/x.yml', '"github.com/octo/widget"', '"github.com/octo/widget/v2"'],
		['an install', 'README.md', 'go install github.com/octo/widget/cmd', 'go install github.com/octo/widget/v2/cmd'],
		[
			'a documentation link',
			'README.md',
			'https://pkg.go.dev/github.com/octo/widget',
			'https://pkg.go.dev/github.com/octo/widget/v2',
		],
	])('changes %s', async (_name, path, before, after) => {
		const { files } = await moved({ 'go.mod': goMod, [path]: before }, '2.0.0');
		expect(files[path]).toBe(after);
	});

	test.each([
		['the address of the repository', 'README.md', 'https://github.com/octo/widget/issues'],
		['a module below it', 'main.go', 'import "github.com/octo/widget/api"'],
	])('leaves %s', async (_name, path, text) => {
		const api = 'module github.com/octo/widget/api\n';
		const { files } = await moved({ 'go.mod': goMod, 'api/go.mod': api, [path]: text }, '2.0.0');
		expect(files[path]).toBe(text);
	});

	const requires = 'module example.com/demo\n\nrequire github.com/octo/widget v1.4.0\n';

	test('a module that takes it from the repository moves along', async () => {
		const { files } = await moved({
			'go.mod': goMod,
			'demo/go.mod': `${requires}\nreplace github.com/octo/widget => ../\n`,
			'demo/main.go': 'import "github.com/octo/widget"',
		}, '2.0.0');
		expect(files['demo/go.mod']).toBe(`module example.com/demo

require github.com/octo/widget/v2 v2.0.0

replace github.com/octo/widget/v2 => ../
`);
		expect(files['demo/main.go']).toBe('import "github.com/octo/widget/v2"');
	});

	test('a module that requires a published version stays on it', async () => {
		const main = 'import "github.com/octo/widget"';
		const plan = await moved({ 'go.mod': goMod, 'demo/go.mod': requires, 'demo/main.go': main }, '2.0.0');
		expect([plan.files['demo/go.mod'], plan.files['demo/main.go']]).toEqual([requires, main]);
		expect(plan.diagnostics).toContain(
			'demo/go.mod requires a published version of github.com/octo/widget, so it stays on that version.',
		);
	});
});

test.each([
	['an earlier major', 'go.mod', 'github.com/octo/widget/v3', '2.4.0'],
	['a module with a directory per major', 'v2/go.mod', 'github.com/octo/widget/v2', '3.0.0'],
])('a release is refused for %s', async (_name, path, module, version) => {
	await expect(moved({ [path]: `module ${module}\n` }, version, path)).rejects.toThrow(
		`${version} does not match the major version in the module path ${module}`,
	);
});

test('a release set moves the module of the group that goes to its next major', async () => {
	const files = {
		'a/go.mod': 'module github.com/octo/widget/a/v2\n',
		'b/go.mod': 'module github.com/octo/widget/b/v2\n',
	};
	const snapshot = { ...snapshotOf(files), tags: ['a/v2.1.0', 'b/v2.1.0'] };
	const plan = await Effect.runPromise(planReleaseSet(snapshot, discover(snapshot, ['go']), {
		groups: [
			{ id: 'a', version: '3.0.0', packages: ['pkg:golang/github.com/octo/widget/a/v2'] },
			{ id: 'b', version: '2.2.0', packages: ['pkg:golang/github.com/octo/widget/b/v2'] },
		],
		operations: [],
	}));
	expect(plan.edits.map(edit => [edit.path, edit.after])).toEqual([
		['a/go.mod', 'module github.com/octo/widget/a/v3\n'],
	]);
});

const request = looseStruct({
	sourceSha: Schema.String,
	planId: Schema.String,
	starts: Schema.Boolean,
	edits: mutableArray(looseStruct({ path: Schema.String })),
});

/** Start 3.0.0, merge its version PR and return the merge. */
async function releasedMajor(repository: Repository) {
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const major = { repositoryId: repository.id, stream: 'main', version: { bump: 'major' } };
	const planned = await api('/api/releases/plan', major);
	expect([planned.status, planned.body]).toEqual([200, expect.anything()]);
	const { sourceSha, planId, starts, edits } = decodeSync(request, planned.body);
	const prepared = await api('/api/releases/prepare', { ...major, sourceSha, planId, start: starts });
	expect([prepared.status, prepared.body]).toEqual([200, expect.objectContaining({ operation: 'prepare' })]);
	await world.wait(16_000);
	const merged = world.github.merge(repository, one(repository.pulls, 'version PR').number);
	passChecks(repository, merged.sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(16_000);
	return { api, merged, paths: edits.map(edit => edit.path).sort() };
}

test('a major release moves its Go modules in the version PR and starts once that is merged', async () => {
	world.network.serve('proxy.golang.org', request =>
		request.url.includes('/v3/')
			? new Response(null, { status: 404 })
			: Response.json({ Version: 'v2.1.0' }));
	const repository = widget(world.github);
	const configuration = editableConfiguration();
	const { release } = configuration.streams.main;
	configuration.streams.main = {
		...configuration.streams.main,
		packages: ['pkg:npm/widget', 'pkg:golang/github.com/octo/widget/wasm/v2'],
		companionModules: ['pkg:golang/github.com/octo/widget/cli/v2'],
		prepare: { strategy: 'managed' },
		release: { ...release, workflow: { ...release.workflow, refs: { phase: 'version', prefix: 'widget-v' } } },
	};
	world.npm.publish('widget', '2.1.0');
	for (const tag of ['widget-v2.1.0', 'wasm/v2.1.0', 'cli/v2.1.0']) {
		repository.refs.set(`tags/${tag}`, world.github.head(repository));
	}
	const head = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({ ...configuration, managers: ['npm', 'go', 'workflow'] }),
		'package.json': npmManifest('widget', '2.1.0'),
		'wasm/go.mod': 'module github.com/octo/widget/wasm/v2\n',
		'wasm/run/run.go': 'package run\n',
		'wasm/main.go': 'package wasm\n\nimport _ "github.com/octo/widget/wasm/v2/run"\n',
		'cli/go.mod': 'module github.com/octo/widget/cli/v2\n',
		'docs/install.md': 'go install github.com/octo/widget/cli/v2@latest\n',
	}, 'Add the Go modules');
	passChecks(repository, head.sha);
	const { api, merged, paths } = await releasedMajor(repository);
	expect(paths).toEqual([
		'.github/beepboop.json',
		'cli/go.mod',
		'docs/install.md',
		'package.json',
		'wasm/go.mod',
		'wasm/main.go',
	]);
	expect(world.github.file(repository, 'wasm/main.go')).toContain('"github.com/octo/widget/wasm/v3/run"');
	expect(world.github.file(repository, '.github/beepboop.json')).not.toContain('/v2');
	expect(await only(api, 'release')).toMatchObject({
		version: '3.0.0',
		sourceSha: merged.sha,
		moduleTags: [
			{ id: 'pkg:golang/github.com/octo/widget/cli/v3', prefix: 'cli/v' },
			{ id: 'pkg:golang/github.com/octo/widget/wasm/v3', prefix: 'wasm/v' },
		],
	});
});

test('a stream with only Go modules opens a version PR for a major release', async () => {
	world.network.serve('proxy.golang.org', request =>
		request.url.includes('/v3/')
			? new Response(null, { status: 404 })
			: Response.json({ Version: 'v2.1.0' }));
	const repository = widget(world.github);
	const configuration = editableConfiguration();
	const { release } = configuration.streams.main;
	const module = 'pkg:golang/github.com/octo/widget/go/v2';
	configuration.streams.main = {
		...configuration.streams.main,
		packages: [module],
		mustPublish: [module],
		versionSource: { kind: 'tags', prefix: 'go/v' },
		prepare: { strategy: 'managed' },
		release: {
			...release,
			workflow: { ...release.workflow, publications: [module], refs: { phase: 'version', prefix: 'go/v' } },
		},
	};
	repository.refs.set('tags/go/v2.1.0', world.github.head(repository));
	const head = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({ ...configuration, managers: ['go', 'workflow'] }),
		'go/go.mod': 'module github.com/octo/widget/go/v2\n',
	}, 'Release only the Go module');
	passChecks(repository, head.sha);
	const { api, merged, paths } = await releasedMajor(repository);
	expect(paths).toEqual(['.github/beepboop.json', 'go/go.mod']);
	expect(await only(api, 'release')).toMatchObject({ version: '3.0.0', sourceSha: merged.sha, approvedBy: 'start' });
	expect(await releaseExecutions(api)).toHaveLength(1);
});
