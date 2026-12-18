import { expect, test } from 'bun:test';
import { updateJavascriptLock } from '@/discovery/domain/managers/javascript-lock.ts';
import { updateUvLock } from '@/release/domain/planning/uv-lock.ts';

const widget = {
	path: 'widget/package.json',
	before: '{"name":"widget","version":"1.0.0"}',
	after: '{"name":"widget","version":"2.0.0"}',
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

const peer = {
	path: 'consumer/package.json',
	before: '{"peerDependencies":{"widget":"^1.0.0"}}',
	after: '{"peerDependencies":{"widget":"^2.0.0"}}',
};

test('npm updates a peer requirement only when its existing binding is local', () => {
	const lock = (binding?: unknown) => JSON.stringify({
		lockfileVersion: 3,
		packages: { '': JSON.parse(peer.before), 'node_modules/widget': binding },
	});
	const update = (source: string) => updateJavascriptLock('consumer/package-lock.json', source, [widget, peer], {});
	expect(update(lock({ version: '1.0.0', peer: true }))).toBeUndefined();
	for (const source of [lock({ link: true, resolved: '../widget' }), lock()]) {
		expect(update(source)).toBe(source.replace('^1.0.0', '^2.0.0'));
	}
});

test('pnpm auto-installed peers keep their local binding or require preparation', () => {
	const source = `lockfileVersion: '9.0'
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
		workspaces: { '': JSON.parse(peer.before) },
		packages: { widget: ['widget@1.0.0', '', {}, 'sha512-test'] },
	});
	expect(updateJavascriptLock('consumer/bun.lock', source, [widget, peer], {})).toBeUndefined();
});

test.each(
	[
		['pnpm-lock.yaml', "lockfileVersion: '9.0'\nimporters:\n  .: {}\n"],
		['yarn.lock', '__metadata:\n  version: 8\n"widget@workspace:.":\n  resolution: "widget@workspace:."\n'],
	] as const,
)('version-only releases still validate %s', (file, source) => {
	const update = (text: string) => updateJavascriptLock(`widget/${file}`, text, [widget], {});
	expect(update(source)).toBe(source);
	expect(update(source + '<<<<<<< HEAD\n=======\n>>>>>>> branch\n')).toBeUndefined();
	expect(update('plain text')).toBeUndefined();
});

test.each([
	['1.0.0-rc.2', '1.0.0rc2'],
	['1.0.0', '1.0.0'],
	['2.0.0-beta.1+Build-02', '2.0.0b1+build.2'],
])('uv writes the normalized version of %s in local package and dependency records', (version, normalized) => {
	const before = '[project]\nname = "widget"\nversion = "1.0.0-rc.1"\n';
	const edit = { path: 'widget/pyproject.toml', before, after: before.replace('1.0.0-rc.1', version) };
	const source = `version = 1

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
	const consumer = {
		path: 'packages/app/package.json',
		before: '{"name":"@team/consumer","dependencies":{"widget":"^1.0.0"}}',
		after: '{"name":"@team/consumer","dependencies":{"widget":"^2.0.0"}}',
	};
	const source = (nested?: unknown[]) => JSON.stringify({
		lockfileVersion: 1,
		workspaces: { '': {}, 'packages/app': JSON.parse(consumer.before), widget: JSON.parse(widget.before) },
		packages: { widget: ['widget@workspace:widget'], '@team/consumer/widget': nested },
	});
	const update = (lock: string) => updateJavascriptLock('bun.lock', lock, [widget, consumer], {});
	expect(update(source(['widget@1.0.0', '', {}, 'sha512-test']))).toBeUndefined();
	expect(update(source())).toBe(source().replaceAll('1.0.0', '2.0.0'));
});

test.each([
	'# yarn lockfile v1\n\n"widget@file:./widget":\n  version "1.0.0"\n',
	'__metadata:\n  version: 8\n"widget@file:./widget":\n  version: 1.0.0\n  resolution: "widget@file:./widget#./widget::hash=abc"\n  checksum: xyz\n',
])('a Yarn file copy requires regeneration even when the descriptor did not change (%#)', source => {
	expect(updateJavascriptLock('yarn.lock', source, [widget], {
		'package.json': '{"dependencies":{"widget":"file:./widget"}}',
	})).toBeUndefined();
});

const rangeConsumer = { name: 'root', workspaces: ['widget'], dependencies: { widget: '1.x' } };
for (
	const [path, source] of [
		['yarn.lock', '# yarn lockfile v1\n'],
		[
			'yarn.lock',
			'__metadata:\n  version: 8\n"root@workspace:.":\n  resolution: "root@workspace:."\n  dependencies:\n    widget: "npm:1.x"\n"widget@npm:1.x, widget@workspace:widget":\n  resolution: "widget@workspace:widget"\n',
		],
		[
			'pnpm-lock.yaml',
			"lockfileVersion: '9.0'\nimporters:\n  .:\n    dependencies:\n      widget:\n        specifier: 1.x\n        version: link:widget\n  widget: {}\n",
		],
		[
			'bun.lock',
			JSON.stringify({
				lockfileVersion: 1,
				workspaces: { '': rangeConsumer, widget: JSON.parse(widget.before) },
				packages: { widget: ['widget@workspace:widget'] },
			}),
		],
		[
			'package-lock.json',
			JSON.stringify({
				lockfileVersion: 3,
				packages: {
					'': rangeConsumer,
					widget: JSON.parse(widget.before),
					'node_modules/widget': { link: true, resolved: 'widget' },
				},
			}),
		],
	] as const
) {
	test(`${path} rechecks unchanged workspace ranges on version bumps (${source.slice(0, 10)})`, () => {
		const files = { 'package.json': JSON.stringify(rangeConsumer), 'widget/package.json': widget.before };
		expect(updateJavascriptLock(path, source, [widget], files)).toBeUndefined();
		const patch = { ...widget, after: widget.after.replace('2.0.0', '1.0.1') };
		expect(updateJavascriptLock(path, source, [patch], files)).toBe(source.replace('1.0.0', '1.0.1'));
	});
}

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
	const source =
		'# widget@file:./widget\n__metadata:\n  version: 8\n"widget@workspace:widget":\n  resolution: "widget@workspace:widget"\n';
	expect(updateJavascriptLock('yarn.lock', source, [widget], {})).toBe(source);
});
