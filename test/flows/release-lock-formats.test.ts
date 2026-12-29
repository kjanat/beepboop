import { expect, test } from 'bun:test';
import { updateJavascriptLock } from '@/discovery/domain/managers/javascript-lock.ts';
import { updateUvLock } from '@/release/domain/planning/uv-lock.ts';

const widgetManifest = { name: 'widget', version: '1.0.0' };
const widget = {
	path: 'widget/package.json',
	before: JSON.stringify(widgetManifest),
	after: JSON.stringify({ ...widgetManifest, version: '2.0.0' }),
};

test('npm install-links updates packed file dependencies and their v2 copies by resolved path', () => {
	const packages = {
		'': { dependencies: { widget: 'file:../widget' } },
		'node_modules/widget': { version: '1.0.0', resolved: 'file:../widget' },
		'node_modules/other/node_modules/widget': { version: '1.0.0', resolved: 'https://registry.example/widget.tgz' },
	};
	const dependencies = { widget: { version: '1.0.0' } };
	for (const lockfileVersion of [2, 3]) {
		const lock = { lockfileVersion, packages, dependencies: lockfileVersion === 2 ? dependencies : undefined };
		const source = JSON.stringify(lock);
		const expected = structuredClone(lock);
		expected.packages['node_modules/widget'].version = '2.0.0';
		if (expected.dependencies) expected.dependencies.widget.version = '2.0.0';
		expect(updateJavascriptLock('consumer/package-lock.json', source, [widget], {})).toBe(JSON.stringify(expected));
		expect(updateJavascriptLock('consumer/package-lock.json', source.replace('1.0.0', '0.9.0'), [widget], {}))
			.toBeUndefined();
	}
});

const peerManifest = { peerDependencies: { widget: '^1.0.0' } };
const peer = {
	path: 'consumer/package.json',
	before: JSON.stringify(peerManifest),
	after: JSON.stringify({ peerDependencies: { widget: '^2.0.0' } }),
};

test('npm updates a peer requirement only when its existing binding is local', () => {
	const lock = (binding?: unknown) => JSON.stringify({
		lockfileVersion: 3,
		packages: { '': peerManifest, 'node_modules/widget': binding },
	});
	const update = (source: string) => updateJavascriptLock('consumer/package-lock.json', source, [widget, peer], {});
	expect(update(lock({ version: '1.0.0', peer: true }))).toBeUndefined();
	for (const source of [lock({ link: true, resolved: '../widget' }), lock()]) {
		expect(update(source)).toBe(source.replace('^1.0.0', '^2.0.0'));
	}
});

test('pnpm auto-installed peers keep their local binding or require preparation', () => {
	const source = `\
lockfileVersion: '9.0'
settings:
  autoInstallPeers: true
importers:
  consumer:
    dependencies:
      widget:
        specifier: ^1.0.0
        version: link:../widget
  widget: {}
`;
	const update = (lock: string) => updateJavascriptLock('pnpm-lock.yaml', lock, [widget, peer], {});
	expect(update(source)).toBe(source.replace('^1.0.0', '^2.0.0'));
	expect(update(source.replace('link:../widget', '1.0.0'))).toBeUndefined();
});

test('Bun leaves a peer bound to the registry for preparation', () => {
	const source = JSON.stringify({
		lockfileVersion: 1,
		workspaces: { '': peerManifest },
		packages: { widget: ['widget@1.0.0', '', {}, 'sha512-test'] },
	});
	expect(updateJavascriptLock('consumer/bun.lock', source, [widget, peer], {})).toBeUndefined();
});

test.each(
	[
		[
			'pnpm-lock.yaml',
			`\
lockfileVersion: '9.0'
importers:
  .: {}
`,
		],
		[
			'yarn.lock',
			`\
__metadata:
  version: 8
"widget@workspace:.":
  resolution: "widget@workspace:."
`,
		],
	] as const,
)('version-only releases still validate %s', (file, source) => {
	const update = (text: string) => updateJavascriptLock(`widget/${file}`, text, [widget], {});
	expect(update(source)).toBe(source);
	const conflict = ['<<<<<<< HEAD', '=======', '>>>>>>> branch', ''].join('\n');
	expect(update(source + conflict)).toBeUndefined();
	expect(update('plain text')).toBeUndefined();
});

test.each([
	['1.0.0-rc.2', '1.0.0rc2'],
	['1.0.0', '1.0.0'],
	['2.0.0-beta.1+Build-02', '2.0.0b1+build.2'],
])('uv writes the normalized version of %s in local package and dependency records', (version, normalized) => {
	const before = `\
[project]
name = "widget"
version = "1.0.0-rc.1"
`;
	const edit = { path: 'widget/pyproject.toml', before, after: before.replace('1.0.0-rc.1', version) };
	const source = `\
version = 1

[[package]]
name = "widget"
version = "1.0.0rc1"
source = { editable = "widget" }

[[package]]
name = "consumer"
version = "1.0.0"
source = { virtual = "." }
dependencies = [{ name = "widget", version = "1.0.0rc1", source = { editable = "widget" } }]
`;
	expect(updateUvLock('uv.lock', source, [edit])).toBe(source.replaceAll('1.0.0rc1', normalized));
	expect(updateUvLock('uv.lock', source.replace('rc1', 'rc3'), [edit])).toBeUndefined();
});

test('Bun selects the workspace-specific binding before the global workspace link', () => {
	const consumerManifest = { name: '@team/consumer', dependencies: { widget: '^1.0.0' } };
	const consumer = {
		path: 'packages/app/package.json',
		before: JSON.stringify(consumerManifest),
		after: JSON.stringify({ ...consumerManifest, dependencies: { widget: '^2.0.0' } }),
	};
	const source = (nested?: unknown[]) => JSON.stringify({
		lockfileVersion: 1,
		workspaces: { '': {}, 'packages/app': consumerManifest, widget: widgetManifest },
		packages: { widget: ['widget@workspace:widget'], '@team/consumer/widget': nested },
	});
	const update = (lock: string) => updateJavascriptLock('bun.lock', lock, [widget, consumer], {});
	expect(update(source(['widget@1.0.0', '', {}, 'sha512-test']))).toBeUndefined();
	expect(update(source())).toBe(source().replaceAll('1.0.0', '2.0.0'));
});

test.each([
	`\
# yarn lockfile v1

"widget@file:./widget":
  version "1.0.0"
`,
	`\
__metadata:
  version: 8
"widget@file:./widget":
  version: 1.0.0
  resolution: "widget@file:./widget#./widget::hash=abc"
  checksum: xyz
`,
])('a Yarn file copy requires regeneration even when the descriptor did not change (%#)', source => {
	expect(updateJavascriptLock('yarn.lock', source, [widget], {
		'package.json': '{"dependencies":{"widget":"file:./widget"}}',
	})).toBeUndefined();
});

const rangeConsumer = { name: 'root', workspaces: ['widget'], dependencies: { widget: '1.x' } };
const yarnWorkspace = `\
__metadata:
  version: 8
"root@workspace:.":
  resolution: "root@workspace:."
  dependencies:
    widget: "npm:1.x"
"widget@npm:1.x, widget@workspace:widget":
  resolution: "widget@workspace:widget"
`;
const pnpmWorkspace = `\
lockfileVersion: '9.0'
importers:
  .:
    dependencies:
      widget:
        specifier: 1.x
        version: link:widget
  widget: {}
`;
const bunWorkspace = JSON.stringify({
	lockfileVersion: 1,
	workspaces: { '': rangeConsumer, widget: widgetManifest },
	packages: { widget: ['widget@workspace:widget'] },
});
const npmWorkspace = JSON.stringify({
	lockfileVersion: 3,
	packages: {
		'': rangeConsumer,
		widget: widgetManifest,
		'node_modules/widget': { link: true, resolved: 'widget' },
	},
});

test.each(
	[
		['Yarn Classic', 'yarn.lock', '# yarn lockfile v1\n'],
		['Yarn Berry', 'yarn.lock', yarnWorkspace],
		['pnpm', 'pnpm-lock.yaml', pnpmWorkspace],
		['Bun', 'bun.lock', bunWorkspace],
		['npm', 'package-lock.json', npmWorkspace],
	] as const,
)('%s rechecks unchanged workspace ranges on version bumps', (_, path, source) => {
	const files = { 'package.json': JSON.stringify(rangeConsumer), 'widget/package.json': widget.before };
	expect(updateJavascriptLock(path, source, [widget], files)).toBeUndefined();
	const patch = { ...widget, after: JSON.stringify({ ...widgetManifest, version: '1.0.1' }) };
	expect(updateJavascriptLock(path, source, [patch], files)).toBe(source.replace('1.0.0', '1.0.1'));
});

test('a Bun lock may omit the project version only inside a valid workspace record', () => {
	const update = (data: unknown) =>
		updateJavascriptLock('bun.lock', JSON.stringify(data), [{ ...widget, path: 'package.json' }], {});
	const valid = { lockfileVersion: 2, configVersion: 1, workspaces: { '': { name: 'widget' } }, packages: {} };
	expect(update(valid)).toBe(JSON.stringify(valid));
	for (const malformed of [
		{},
		{ ...valid, lockfileVersion: 99 },
		{ ...valid, packages: [] },
		{ ...valid, workspaces: {} },
		{ ...valid, workspaces: { '': null } },
		{ ...valid, packages: { widget: {} } },
	]) {
		expect(update(malformed)).toBeUndefined();
	}
});

test('Yarn ignores file locators mentioned only in comments', () => {
	const source = `\
# widget@file:./widget
__metadata:
  version: 8
"widget@workspace:widget":
  resolution: "widget@workspace:widget"
`;
	expect(updateJavascriptLock('yarn.lock', source, [widget], {})).toBe(source);
});
