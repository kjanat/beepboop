import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { planLockfileEdits, planLocks } from '@/release/domain/planning/lockfiles.ts';

function snapshot(files: Snapshot['files']): Snapshot {
	return {
		repository: { id: 1, name: 'octo/widget', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: Object.keys(files),
	};
}

test('managed Cargo edits leave a same-named independent workspace member alone', () => {
	const manifest = '[package]\nname = "widget"\nversion = "1.0.0"\n';
	const lock = 'version = 4\n\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
	const input = snapshot({
		'Cargo.toml': manifest,
		'Cargo.lock': lock,
		'example/Cargo.toml': '[workspace]\nmembers = ["widget"]\n[workspace.package]\nversion = "1.0.0"\n',
		'example/widget/Cargo.toml': '[package]\nname = "widget"\nversion.workspace = true\n',
		'example/Cargo.lock': lock,
	});
	const edits: Edit[] = [{ path: 'Cargo.toml', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(input, edits, ['Cargo.lock', 'example/Cargo.lock'])).toEqual([]);
	expect(edits.map(edit => edit.path)).toEqual(['Cargo.toml', 'Cargo.lock']);
	expect(edits[1]?.after).toBe(lock.replace('1.0.0', '1.1.0'));
});

test('uv preparation keeps locks for transitive path consumers but not independent projects', () => {
	const manifest = '[project]\nname = "widget"\nversion = "1.0.0"\n';
	const input = snapshot({
		'pyproject.toml': manifest,
		'consumer/pyproject.toml': '[tool.uv.sources]\nwidget = { path = ".." }\n',
		'consumer/uv.lock': '',
		'transitive/pyproject.toml':
			'[tool.uv.sources]\nconsumer = [{ path = "../consumer", marker = "sys_platform == \'linux\'" }]\n',
		'transitive/uv.lock': '',
		'preview/pyproject.toml': '[tool.uv.sources]\ntool = { git = "https://example.invalid/tool" }\n',
		'preview/uv.lock': '',
	});
	const edits: Edit[] = [{ path: 'pyproject.toml', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(input, edits, ['consumer/uv.lock', 'transitive/uv.lock', 'preview/uv.lock'])).toEqual([
		'consumer/uv.lock',
		'transitive/uv.lock',
	]);
});

test('unreadable optional Cargo lock contents remain a marker for delegated preparation', async () => {
	const manifest = '[package]\nname = "widget"\nversion = "1.0.0"\n';
	const input = snapshot({ 'Cargo.toml': manifest, 'Cargo.lock': '' });
	const source = {
		...input,
		entries: input.paths.map(path => ({ path, type: 'blob', mode: '100644' })),
		read: (path: string) =>
			path === 'Cargo.lock'
				? Effect.fail(precondition('Unsupported file'))
				: Effect.succeed(input.files[path] ?? null),
		tags: () => Effect.succeed([]),
	};
	const loaded = await Effect.runPromise(buildSnapshot(source, [], true));
	expect(loaded.files['Cargo.lock']).toBe('');
	const edits: Edit[] = [{ path: 'Cargo.toml', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(loaded, edits, ['Cargo.lock'])).toEqual(['Cargo.lock']);
	await expect(Effect.runPromise(buildSnapshot(source, ['Cargo.lock'], true))).rejects.toThrow('Unsupported file');
	const failing = await Effect.runPromise(buildSnapshot(
		{
			...source,
			read: path => path === 'Cargo.lock' ? Effect.fail(precondition('Read failed')) : source.read(path),
		},
		[],
		true,
	));
	// An unrelated release must never request the failing file.
	await Effect.runPromise(planLocks(failing, [], ['Cargo.lock'], () => {}));
	await expect(Effect.runPromise(planLocks(failing, edits, ['Cargo.lock'], () => {}))).rejects.toThrow('Read failed');
});

test('Cargo does not infer package identity from a lock entry for an unread path dependency', () => {
	const manifest = '[package]\nname = "widget"\nversion = "1.0.0"\n';
	const lock = 'version = 4\n\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
	const input = snapshot({
		'Cargo.toml': manifest,
		'Cargo.lock': lock,
		'example/Cargo.toml':
			'[package]\nname = "example"\nversion = "0.1.0"\n[dependencies]\nwidget = { path = "../fixtures/widget" }\n',
		'example/Cargo.lock': lock,
	});
	const edits: Edit[] = [{ path: 'Cargo.toml', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(input, edits, ['Cargo.lock', 'example/Cargo.lock'])).toEqual(['example/Cargo.lock']);
	expect(edits.map(edit => edit.path)).toEqual(['Cargo.toml']);
});

test('uv follows named workspace members from a separate consumer', () => {
	const manifest = '[project]\nname = "my-widget"\nversion = "1.0.0"\n';
	const input = snapshot({
		'pyproject.toml':
			'[project]\nname = "root"\n[tool.uv.workspace]\nmembers = ["lib/*"]\n[tool.uv.sources]\nmy_widget = { workspace = true }\n',
		'lib/actual/pyproject.toml': manifest,
		'lib/other/pyproject.toml': '[project]\nname = "other"\nversion = "1.0.0"\n',
		'uv.lock': '',
		'consumer/pyproject.toml': '[tool.uv.sources]\nroot = { path = ".." }\n',
		'consumer/uv.lock': '',
	});
	const locks = ['uv.lock', 'consumer/uv.lock'];
	const release = (path: string, before: string): Edit[] => [
		{ path, before, after: before.replace('1.0.0', '1.1.0') },
	];
	expect(planLockfileEdits(input, release('lib/actual/pyproject.toml', manifest), locks)).toEqual(locks);
	expect(
		planLockfileEdits(input, release('lib/other/pyproject.toml', input.files['lib/other/pyproject.toml'] ?? ''), locks),
	)
		.toEqual(['uv.lock']);
});

test('uv path-linked members inherit sources relative to the workspace root unless overridden', () => {
	const widget = '[project]\nname = "my-widget"\nversion = "1.0.0"\n';
	const input = snapshot({
		'pyproject.toml':
			'[tool.uv.workspace]\nmembers = ["packages/*"]\n[tool.uv.sources]\nmy_widget = { workspace = true }\nhelper = { path = "vendor/helper" }\n',
		'packages/lib/pyproject.toml': '[project]\nname = "lib"\ndependencies = ["my-widget>=1", "helper"]\n',
		'packages/widget/pyproject.toml': widget,
		'packages/other/pyproject.toml':
			'[project]\nname = "other"\ndependencies = ["my-widget"]\n[tool.uv.sources]\nmy-widget = { index = "alternate" }\n',
		'vendor/helper/pyproject.toml': '[project]\nname = "helper"\nversion = "1.0.0"\n',
		'consumer/pyproject.toml': '[tool.uv.sources]\nlib = { path = "../packages/lib" }\n',
		'consumer/uv.lock': '',
		'override/pyproject.toml': '[tool.uv.sources]\nother = { path = "../packages/other" }\n',
		'override/uv.lock': '',
	});
	const locks = ['consumer/uv.lock', 'override/uv.lock'];
	for (const path of ['packages/widget/pyproject.toml', 'vendor/helper/pyproject.toml']) {
		const before = input.files[path] ?? '';
		expect(planLockfileEdits(input, [{ path, before, after: before.replace('1.0.0', '1.1.0') }], locks))
			.toEqual(['consumer/uv.lock']);
	}
});

test('uv workspace locks cover external paths declared only by included members', () => {
	const widget = '[project]\nname = "widget"\nversion = "1.0.0"\n';
	const path = 'libs/widget/pyproject.toml';
	const dep = '[tool.uv.sources]\nwidget = { path = "../../../libs/widget" }\n';
	const input = snapshot({
		[path]: widget,
		'app/pyproject.toml': '[tool.uv.workspace]\nmembers = ["packages/*"]\nexclude = ["packages/ignored"]\n',
		'app/packages/lib/pyproject.toml': dep,
		'control/pyproject.toml': '[tool.uv.workspace]\nmembers = ["packages/*"]\nexclude = ["packages/ignored"]\n',
		'control/packages/ignored/pyproject.toml': dep,
	});
	const edits = [{ path, before: widget, after: widget.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(input, edits, ['app/uv.lock', 'control/uv.lock'])).toEqual(['app/uv.lock']);
});

test('uv workspace source paths resolve to the named member of an external workspace', () => {
	const widget = '[project]\nname = "my-widget"\nversion = "1.0.0"\n';
	const path = 'workspace/packages/widget/pyproject.toml';
	const input = snapshot({
		[path]: widget,
		'workspace/pyproject.toml': '[tool.uv.workspace]\nmembers = ["packages/*"]\n',
		'consumer/pyproject.toml': '[tool.uv.sources]\nmy_widget = { workspace = "../workspace" }\n',
	});
	const edits = [{ path, before: widget, after: widget.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(input, edits, ['consumer/uv.lock', 'workspace/uv.lock'])).toEqual([
		'workspace/uv.lock',
		'consumer/uv.lock',
	]);
});

test('uv preparation selects consumers with direct local-file requirements', () => {
	const manifest = '[project]\nname = "widget"\nversion = "1.0.0"\n';
	const input = snapshot({
		'pyproject.toml': manifest,
		'consumer/pyproject.toml': '[project]\ndependencies = ["widget[extra] @ file://${PROJECT_ROOT}/.."]\n',
		'consumer/uv.lock': '',
		'spaced/pyproject.toml': '[project]\ndependencies = ["widget [extra] @ file://${PROJECT_ROOT}/.."]\n',
		'bridge-consumer/pyproject.toml':
			'[project]\ndependencies = ["bridge @ file://${PROJECT_ROOT}/../fixtures/bridge"]\n',
		'remote/pyproject.toml': '[project]\ndependencies = ["widget @ https://example.invalid/widget.whl"]\n',
		'remote/uv.lock': '',
	});
	const edits = [{ path: 'pyproject.toml', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(
		planLockfileEdits(input, edits, [
			'consumer/uv.lock',
			'spaced/uv.lock',
			'bridge-consumer/uv.lock',
			'remote/uv.lock',
		]),
	).toEqual(['consumer/uv.lock', 'spaced/uv.lock', 'bridge-consumer/uv.lock']);
});

test('snapshot recovers excluded members claimed by a nested uv workspace', async () => {
	const manifest = '[project]\nname = "widget"\nversion = "1.0.0"\n';
	const input = snapshot({
		'pyproject.toml': manifest,
		'app/pyproject.toml': '[tool.uv.workspace]\nmembers = ["fixtures/*"]\nexclude = ["fixtures/ignored"]\n',
		'app/fixtures/demo/pyproject.toml': '[tool.uv.sources]\nwidget = { path = "../../.." }\n',
		'app/fixtures/demo/bun.lock': '',
		'app/fixtures/ignored/pyproject.toml': '[project]\nname = "ignored"\n',
		'app/uv.lock': '',
	});
	const source = {
		repository: input.repository,
		sha: input.sha,
		entries: Object.keys(input.files).map(path => ({ path, type: 'blob' as const, mode: '100644' })),
		read: (path: string) => Effect.succeed(input.files[path] ?? null),
		tags: () => Effect.succeed([]),
	};
	const loaded = await Effect.runPromise(buildSnapshot(source));
	expect(loaded.files['app/fixtures/demo/pyproject.toml']).toBeDefined();
	expect(loaded.files['app/fixtures/ignored/pyproject.toml']).toBeUndefined();
	expect(loaded.files['app/fixtures/demo/bun.lock']).toBeUndefined();
	const edits = [{ path: 'pyproject.toml', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(loaded, edits, ['app/uv.lock'])).toEqual(['app/uv.lock']);
	const incomplete = await Effect.runPromise(buildSnapshot({
		...source,
		read: path =>
			path === 'app/fixtures/demo/pyproject.toml'
				? Effect.fail(precondition('Read failed'))
				: source.read(path),
	}));
	expect(incomplete.files['app/fixtures/demo/pyproject.toml']).toBeUndefined();
	expect(planLockfileEdits(incomplete, edits, ['app/uv.lock'])).toEqual(['app/uv.lock']);
});

test('managed Cargo lock rewrite must fit the GitHub Contents read limit', () => {
	const manifest = '[package]\nname = "widget"\nversion = "1.0.0"\n';
	const header = 'version = 4\n\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
	const lock = header + '#' + 'a'.repeat(1_048_576 - header.length - 2) + '\n';
	const input = snapshot({ 'Cargo.toml': manifest, 'Cargo.lock': lock });
	const edits: Edit[] = [{ path: 'Cargo.toml', before: manifest, after: manifest.replace('1.0.0', '1.10.0') }];
	expect(planLockfileEdits(input, edits, ['Cargo.lock'])).toEqual(['Cargo.lock']);
	expect(edits.map(edit => edit.path)).toEqual(['Cargo.toml']);
});

test('npm local path consumers keep independent-root locks for preparation', () => {
	const manifest = '{"name":"widget","version":"1.0.0"}';
	const input = snapshot({
		'package.json': manifest,
		'consumer/package.json': '{"dependencies":{"alias":"file:.."}}',
		'consumer/package-lock.json': '',
		'bridge/package.json': '{"optionalDependencies":{"consumer":"file:../consumer"}}',
		'bridge/bun.lock': '',
		'workspace/package.json': '{"workspaces":["./packages/*","!./packages/excluded"]}',
		'workspace/packages/child/package.json': '{"devDependencies":{"widget":"file:../../.."}}',
		'workspace/pnpm-lock.yaml': '',
		'independent/package.json':
			'{"workspaces":["packages/*","!packages/excluded"],"dependencies":{"widget":"^1.0.0","packed":"file:../packed.tgz"}}',
		'independent/packages/excluded/package.json': '{"dependencies":{"widget":"file:../../.."}}',
		'independent/package-lock.json': '',
	});
	const edits = [{ path: 'package.json', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(input, edits, [
		'consumer/package-lock.json',
		'bridge/bun.lock',
		'workspace/pnpm-lock.yaml',
		'independent/package-lock.json',
	])).toEqual(['consumer/package-lock.json', 'bridge/bun.lock', 'workspace/pnpm-lock.yaml']);
});

test('snapshot supplies nested pnpm workspace declarations to lockfile planning', async () => {
	const manifest = '{"name":"widget","version":"1.0.0"}';
	const input = snapshot({
		'package.json': manifest,
		'app/package.json': '{"name":"app"}',
		'app/pnpm-workspace.yaml': "packages:\n  - 'packages/*'\n",
		'app/packages/child/package.json': '{"dependencies":{"widget":"file:../../.."}}',
		'app/pnpm-lock.yaml': '',
		'other/pnpm-workspace.yml': "packages:\n  - 'packages/*'\n  - '!packages/ignored'\n",
		'other/packages/ignored/package.json': '{"dependencies":{"widget":"file:../../.."}}',
		'other/pnpm-lock.yaml': '',
	});
	const loaded = await Effect.runPromise(buildSnapshot({
		repository: input.repository,
		sha: input.sha,
		entries: Object.keys(input.files).map(path => ({ path, type: 'blob' as const, mode: '100644' })),
		read: (path: string) => Effect.succeed(input.files[path] ?? null),
		tags: () => Effect.succeed([]),
	}));
	const edits = [{ path: 'package.json', before: manifest, after: manifest.replace('1.0.0', '1.1.0') }];
	expect(planLockfileEdits(loaded, edits, ['app/pnpm-lock.yaml', 'other/pnpm-lock.yaml'])).toEqual([
		'app/pnpm-lock.yaml',
	]);
});

function managedBump(files: Record<string, string>, paths: string[], lockfiles: string[]) {
	const edits = paths.map(path => {
		const before = files[path] ?? '';
		return { path, before, after: before.replaceAll('1.0.0', '1.1.0') };
	});
	expect(planLockfileEdits(snapshot(files), edits, lockfiles)).toEqual([]);
	return { ...files, ...Object.fromEntries(edits.map(edit => [edit.path, edit.after])) };
}

test('npm and Bun update root and workspace versions without touching third-party resolutions', () => {
	const pkg = '{"name":"widget","version":"1.0.0"}';
	const external = '"node_modules/lib":{"version":"1.0.0","integrity":"sha512-test"}';
	const root = '{"name":"root","version":"1.0.0","workspaces":["packages/*"]}';
	const npm = '{"lockfileVersion":3,"version":"1.0.0","packages":{"":' + root + ',"packages/widget":' + pkg + ','
		+ external + '}}';
	const bun = '{"lockfileVersion":1,"workspaces":{"":' + root + ',"packages/widget":' + pkg
		+ ',},"packages":{"lib":["lib@1.0.0", "", {}, "sha512-test"]}}';
	const files = managedBump(
		{ 'package.json': root, 'packages/widget/package.json': pkg, 'package-lock.json': npm, 'bun.lock': bun },
		['package.json', 'packages/widget/package.json'],
		['package-lock.json', 'bun.lock'],
	);
	expect(files['package-lock.json']).toBe(
		npm.replaceAll('1.0.0', '1.1.0').replace('lib":{"version":"1.1.0', 'lib":{"version":"1.0.0'),
	);
	expect(files['bun.lock']).toBe(bun.replaceAll('"1.0.0"', '"1.1.0"'));
});

test.each(
	[
		[
			'pnpm-lock.yaml',
			"lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      widget:\n        specifier: ^1.0.0\n        version: link:packages/widget\n",
		],
		[
			'package-lock.json',
			'{"lockfileVersion":3,"packages":{"":{"dependencies":{"widget":"^1.0.0"}},"node_modules/widget":{"link":true,"resolved":"packages/widget"},"packages/widget":{"version":"1.0.0"}}}',
		],
		[
			'bun.lock',
			'{"lockfileVersion":1,"workspaces":{"":{"dependencies":{"widget":"^1.0.0"}},"packages/widget":{"version":"1.0.0"}},"packages":{"widget":["widget@workspace:packages/widget"]}}',
		],
		[
			'yarn.lock',
			'__metadata:\n  version: 8\n"root@workspace:.":\n  resolution: "root@workspace:."\n  dependencies:\n    widget: "npm:^1.0.0"\n"widget@npm:^1.0.0, widget@workspace:packages/widget":\n  version: 0.0.0-use.local\n  resolution: "widget@workspace:packages/widget"\n',
		],
	] as const,
)('workspace pins in %s keep the same local target', (path, source) => {
	const files = managedBump(
		{
			'package.json': '{"dependencies":{"widget":"^1.0.0"}}',
			'packages/widget/package.json': '{"name":"widget","version":"1.0.0"}',
			[path]: source,
		},
		['package.json', 'packages/widget/package.json'],
		[path],
	);
	expect(files[path]).toBe(source.replaceAll('1.0.0', '1.1.0'));
});

test('Yarn Classic and pnpm do not store the project version', () => {
	const files = {
		'package.json': '{"name":"a","version":"1.0.0"}',
		'yarn.lock': '# yarn lockfile v1\n\nlib@1.0.0:\n  version "1.0.0"\n',
		'pnpm-lock.yaml': "lockfileVersion: '9.0'\nimporters:\n  .: {}\n",
	};
	expect(managedBump(files, ['package.json'], ['yarn.lock', 'pnpm-lock.yaml'])).toEqual({
		...files,
		'package.json': '{"name":"a","version":"1.1.0"}',
	});
});

test('uv follows editable paths and qualified references while preserving registry records', () => {
	const local = '[[package]]\nname = "my-lib"\nversion = "1.0.0"\nsource = { editable = "lib" }\n';
	const consumer =
		'[[package]]\nname = "app"\nversion = "2.0.0"\nsource = { virtual = "." }\ndependencies = [\n { name = "my-lib", version = "1.0.0", source = { editable = "lib" } },\n]\n';
	const remote = '[[package]]\nname = "my-lib"\nversion = "1.0.0"\nsource = { registry = "https://pypi.org/simple" }\n';
	const files = managedBump(
		{
			'lib/pyproject.toml': '[project]\nname="My_Lib"\nversion="1.0.0"',
			'uv.lock': 'version = 1\n' + local + consumer + remote,
		},
		['lib/pyproject.toml'],
		['uv.lock'],
	);
	expect(files['uv.lock']).toBe('version = 1\n' + (local + consumer).replaceAll('1.0.0', '1.1.0') + remote);
});

test('Cargo updates disambiguated local references only', () => {
	const local =
		'version = 4\n[[package]]\nname = "widget"\nversion = "1.0.0"\ndependencies = ["widget 1.0.0", "widget 2.0.0"]\n';
	const registry = '[[package]]\nname = "widget"\nversion = "2.0.0"\nsource = "registry+https://example.com"\n';
	const files = managedBump(
		{ 'Cargo.toml': '[package]\nname="widget"\nversion="1.0.0"', 'Cargo.lock': local + registry },
		['Cargo.toml'],
		['Cargo.lock'],
	);
	expect(files['Cargo.lock']).toBe(local.replaceAll('1.0.0', '1.1.0') + registry);
});

test('a change to an external dependency leaves every lock to the resolver', () => {
	const before = '{"version":"1.0.0","dependencies":{"third-party":"1.0.0"}}';
	const edits = [{ path: 'package.json', before, after: before.replaceAll('1.0.0', '1.1.0') }];
	const locks = ['package-lock.json', 'pnpm-lock.yaml', 'bun.lock', 'yarn.lock'];
	expect(
		planLockfileEdits(
			snapshot({ 'package.json': before, ...Object.fromEntries(locks.map(path => [path, '{}'])) }),
			edits,
			locks,
		),
	).toEqual(locks);
	expect(edits).toHaveLength(1);
});

test('Yarn Classic omits local workspace pins but retains external resolutions', () => {
	const source = '# yarn lockfile v1\n\n';
	const root = '{"private":true,"workspaces":["lib"],"dependencies":{"lib":"1.0.0"}}';
	const lib = '{"name":"lib","version":"1.0.0"}';
	const files = { 'package.json': root, 'lib/package.json': lib, 'yarn.lock': source };
	expect(managedBump(files, ['package.json', 'lib/package.json'], ['yarn.lock'])['yarn.lock']).toBe(source);
	const edits = Object.entries(files).filter(([path]) => path !== 'yarn.lock').map(([path, before]) => ({
		path,
		before,
		after: before.replace('1.0.0', '1.1.0'),
	}));
	expect(
		planLockfileEdits(snapshot({ ...files, 'yarn.lock': source + 'lib@1.0.0:\n  version "1.0.0"\n' }), edits, [
			'yarn.lock',
		]),
	).toEqual(['yarn.lock']);
});

test('Yarn combines both consumers’ range changes in one workspace resolution key', () => {
	const source = `__metadata:
  version: 8
"a@workspace:a":
  resolution: "a@workspace:a"
  dependencies:
    lib: "npm:^1.0.0"
"b@workspace:b":
  resolution: "b@workspace:b"
  dependencies:
    lib: "npm:~1.0.0"
"lib@npm:^1.0.0, lib@npm:~1.0.0, lib@workspace:lib":
  version: 0.0.0-use.local
  resolution: "lib@workspace:lib"
`;
	const files = managedBump(
		{
			'a/package.json': '{"name":"a","dependencies":{"lib":"^1.0.0"}}',
			'b/package.json': '{"name":"b","dependencies":{"lib":"~1.0.0"}}',
			'lib/package.json': '{"name":"lib","version":"1.0.0"}',
			'yarn.lock': source,
		},
		['a/package.json', 'b/package.json', 'lib/package.json'],
		['yarn.lock'],
	);
	expect(files['yarn.lock']).toBe(source.replaceAll('1.0.0', '1.1.0'));
});

test('a Cargo bump cannot collapse distinct local and git sources into one dependency reference', () => {
	const before = '[package]\nname="widget"\nversion="1.0.0"';
	const input = snapshot({
		'Cargo.toml': before,
		'Cargo.lock': `version = 4
[[package]]
name = "app"
version = "1.0.0"
dependencies = ["widget 1.0.0", "widget 2.0.0"]
[[package]]
name = "widget"
version = "1.0.0"
[[package]]
name = "widget"
version = "2.0.0"
source = "git+https://example.com/widget#123"
`,
	});
	const edits = [{ path: 'Cargo.toml', before, after: before.replace('1.0.0', '2.0.0') }];
	expect(planLockfileEdits(input, edits, ['Cargo.lock'])).toEqual(['Cargo.lock']);
	expect(edits).toHaveLength(1);
});

test.each(['patch.crates-io', 'replace'])('Cargo follows the dependencies of a local %s target', table => {
	const key = table === 'replace' ? '"helper:1.0.0"' : 'helper';
	const lock = 'version = 4\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
	const files = managedBump(
		{
			'Cargo.toml': '[package]\nname="widget"\nversion="1.0.0"',
			'helper/Cargo.toml': '[package]\nname="helper"\nversion="1.0.0"\n[dependencies]\nwidget={path=".."}',
			'consumer/Cargo.toml': `[package]\nname="app"\n[dependencies]\nhelper="1"\n[${table}]\n${key}={path="../helper"}`,
			'consumer/Cargo.lock': lock,
		},
		['Cargo.toml'],
		['consumer/Cargo.lock'],
	);
	expect(files['consumer/Cargo.lock']).toBe(lock.replace('1.0.0', '1.1.0'));
});

test.each(['dev-dependencies', "target.'cfg(unix)'.dev-dependencies"])(
	'Cargo scopes %s to the owning workspace',
	section => {
		const pkg = '[package]\nname="widget"\nversion="1.0.0"\n';
		const helper = `[package]\nname="helper"\nversion="1.0.0"\n[${section}]\nwidget={path=".."}`;
		const own = 'version = 4\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
		const consumer = 'version = 4\n[[package]]\nname = "helper"\nversion = "1.0.0"\n';
		const files = managedBump(
			{
				'Cargo.toml': pkg,
				'helper/Cargo.toml': helper,
				'helper/Cargo.lock': own,
				'consumer/Cargo.toml': '[package]\nname="app"\n[dependencies]\nhelper={path="../helper"}',
				'consumer/Cargo.lock': consumer,
			},
			['Cargo.toml'],
			['helper/Cargo.lock', 'consumer/Cargo.lock'],
		);
		expect(files['helper/Cargo.lock']).toBe(own.replace('1.0.0', '1.1.0'));
		expect(files['consumer/Cargo.lock']).toBe(consumer);
	},
);

test('Cargo excludes unused patch dependencies without excluding another path to the released crate', () => {
	const app = '[package]\nname="app"\nversion="0.1.0"\n[patch.crates-io]\nalias={package="helper",path="../helper"}\n';
	const root = 'version = 4\n[[package]]\nname = "app"\nversion = "0.1.0"\n';
	const unused = '[[patch.unused]]\nname = "helper"\nversion = "1.0.0"\n';
	const widget = '[[package]]\nname = "widget"\nversion = "1.0.0"\n';
	const files = managedBump(
		{
			'Cargo.toml': '[package]\nname="widget"\nversion="1.0.0"',
			'helper/Cargo.toml': '[package]\nname="helper"\nversion="1.0.0"\n[dependencies]\nwidget={path=".."}',
			'consumer/Cargo.toml': app,
			'consumer/Cargo.lock': root + unused,
			'direct/Cargo.toml': app + '[dependencies]\nwidget={path=".."}',
			'direct/Cargo.lock': root + widget + unused,
		},
		['Cargo.toml'],
		['consumer/Cargo.lock', 'direct/Cargo.lock'],
	);
	expect(files['consumer/Cargo.lock']).toBe(root + unused);
	expect(files['direct/Cargo.lock']).toBe(root + widget.replace('1.0.0', '1.1.0') + unused);
});

test('a consuming Cargo lock resolves inherited paths from the external crate’s own workspace', () => {
	const lock = 'version = 4\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
	const files = managedBump(
		{
			'Cargo.toml':
				'[package]\nname="widget"\nversion="1.0.0"\n[workspace.dependencies]\nhelper={path="helper"}\n[dependencies]\nhelper.workspace=true',
			'helper/Cargo.toml': '[package]\nname="helper"\nversion="0.1.0"',
			'consumer/Cargo.toml': '[package]\nname="app"\n[workspace]\n[dependencies]\nwidget={path=".."}',
			'consumer/Cargo.lock': lock,
		},
		['Cargo.toml'],
		['consumer/Cargo.lock'],
	);
	expect(files['consumer/Cargo.lock']).toBe(lock.replace('1.0.0', '1.1.0'));
});

test.each(['', 'workspace=".."'])(
	'an external Cargo member inherits transitive paths from its workspace (%s)',
	declaration => {
		const lock = 'version = 4\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
		const files = managedBump(
			{
				'Cargo.toml': '[package]\nname="widget"\nversion="1.0.0"',
				'lib/Cargo.toml': '[workspace]\nmembers=["helper"]\n[workspace.dependencies]\nwidget={path=".."}',
				'lib/helper/Cargo.toml':
					`[package]\nname="helper"\nversion="0.1.0"\n${declaration}\n[dependencies]\nwidget.workspace=true`,
				'consumer/Cargo.toml': '[package]\nname="app"\n[workspace]\n[dependencies]\nhelper={path="../lib/helper"}',
				'consumer/Cargo.lock': lock,
			},
			['Cargo.toml'],
			['consumer/Cargo.lock'],
		);
		expect(files['consumer/Cargo.lock']).toBe(lock.replace('1.0.0', '1.1.0'));
	},
);
