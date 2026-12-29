import { expect, test } from 'bun:test';
import { Effect, Exit } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import type { Package, Snapshot } from '@/domain/inventory.ts';
import { fileSource, tagSource } from '@/domain/version-tags.ts';
import { planRelease } from '@/release/domain/planning/managers.ts';
import {
	bumpedVersion,
	recommendedVersion,
	resolvePackageVersion,
	unreleasedManifestVersion,
} from '@/release/domain/version.ts';

function manifest(version = '1.2.0'): Package {
	return {
		manager: 'npm',
		name: 'widget',
		version,
		published: '1.1.0',
		publicationStatus: 'published',
		manifest: 'package.json',
		versionSource: fileSource('package.json', 'version'),
		publication: { kind: 'registry' },
		dependencies: [],
	};
}

function module(version: string | undefined = '1.1.0'): Package {
	return {
		...manifest(),
		manager: 'go',
		name: 'github.com/octo/widget/go',
		version,
		manifest: 'go/go.mod',
		versionSource: tagSource('go/v'),
	};
}

test('the next manifest release does not require its Go version tag to exist already', () => {
	expect(unreleasedManifestVersion([manifest(), module()])).toBe('1.2.0');
	expect(
		unreleasedManifestVersion([manifest(), {
			...module(),
			version: undefined,
			published: undefined,
			publicationStatus: 'missing',
		}]),
	).toBe('1.2.0');
});

test('tag-only packages cannot infer a manifest release', () => {
	expect(unreleasedManifestVersion([{ ...module(), publicationStatus: 'missing' }])).toBeUndefined();
});

test('mixed releases still require synchronized manifests and verified registry state', () => {
	expect(unreleasedManifestVersion([manifest(), manifest('1.3.0'), module()])).toBeUndefined();
	expect(unreleasedManifestVersion([manifest(), { ...module(), publicationStatus: 'unchecked' }])).toBeUndefined();
	expect(unreleasedManifestVersion([manifest(), { ...module(), published: '1.3.0' }])).toBeUndefined();
	expect(unreleasedManifestVersion([{ ...manifest(), published: '1.2.0' }, { ...module('1.2.0'), published: '1.2.0' }]))
		.toBeUndefined();
});

test('a major release moves a Go module to its new path', () => {
	const published = { ...manifest('2.1.0'), published: '2.1.0' };
	const moved: Package = {
		...module(),
		name: 'github.com/octo/widget/go/v3',
		version: undefined,
		published: undefined,
		publicationStatus: 'missing',
		previousModule: { name: 'github.com/octo/widget/go/v2', version: '2.1.0' },
	};
	const bumped = (packages: Package[], bump: 'minor' | 'major') =>
		Effect.runSyncExit(resolvePackageVersion(packages, { bump }));
	expect(bumped([published, moved], 'major')).toEqual(Exit.succeed('3.0.0'));
	expect(bumped([moved], 'major')).toEqual(Exit.succeed('3.0.0'));
	expect(Exit.isFailure(bumped([published, moved], 'minor'))).toBe(true);
	expect(Effect.runSync(bumpedVersion([published, moved], { bump: 'major' }))).toBe('3.0.0');
	expect(Effect.runSync(bumpedVersion([published, moved], { bump: 'minor' }))).toBeUndefined();
	const prepared = (version: string) =>
		Effect.runSync(recommendedVersion([{ ...published, version }, { ...moved, version }]));
	expect(prepared('3.0.0')).toBe('3.0.0');
	expect(prepared('2.2.0')).toBeUndefined();
	const first = { ...moved, previousModule: undefined };
	expect(Exit.isFailure(bumped([published, first], 'major'))).toBe(true);
	expect(Effect.runSync(bumpedVersion([published, first], { bump: 'major' }))).toBeUndefined();
});

const unanswered = (version: string): Package => ({
	...manifest(version),
	name: 'gadget',
	manifest: 'packages/gadget/package.json',
	versionSource: fileSource('packages/gadget/package.json', 'version'),
	published: undefined,
	publicationStatus: 'failed',
});

test('a bump says which package the registry did not answer for', () => {
	const packages = [{ ...manifest('1.1.0'), published: '1.1.0' }, { ...unanswered('1.1.0'), version: undefined }];
	const refused = Effect.runSync(Effect.flip(resolvePackageVersion(packages, { bump: 'minor' })));
	expect(refused.message).toBe(
		'The registry did not answer for pkg:npm/gadget. Try again, or select an explicit version',
	);
	expect(Effect.runSync(bumpedVersion(packages, { bump: 'minor' }))).toBeUndefined();
});

test('a package without a release joins the version that the others go to', () => {
	const first: Package = { ...unanswered('1.0.0'), publicationStatus: 'missing' };
	const packages = [{ ...manifest('1.1.0'), published: '1.1.0' }, first];
	expect(Effect.runSync(recommendedVersion(packages))).toBe('1.1.1');
	expect(Effect.runSync(bumpedVersion(packages, { bump: 'patch' }))).toBeUndefined();
});

const resolved = (packages: Package[], version: string) =>
	Effect.runSyncExit(resolvePackageVersion(packages, { version }));

test('a package without a registry answer still lets a partial release complete', () => {
	expect(resolved([{ ...manifest('1.1.0'), published: '1.1.0' }, unanswered('1.0.0')], '1.1.0'))
		.toEqual(Exit.succeed('1.1.0'));
	expect(resolved([unanswered('1.2.4')], '1.2.4')).toEqual(Exit.succeed('1.2.4'));
});

test('answered packages already at the target still refuse it', () => {
	expect(Exit.isFailure(resolved([{ ...manifest('1.1.0'), published: '1.1.0' }], '1.1.0'))).toBe(true);
	expect(Exit.isFailure(resolved([manifest(), unanswered('1.0.0')], '1.0.0'))).toBe(true);
});

test.each([
	[
		'table header',
		`\
[workspace.package] # shared fields
  version = "0.1.1"  # current`,
		'"0.1.1"',
		'"0.1.2"',
	],
	['dotted key', "  package . version    = '0.1.1'  # current", "'0.1.1'", '"0.1.2"'],
])(
	'plans a Cargo workspace version using a %s without rewriting neighboring fields',
	async (_, assignment, prior, next) => {
		const before = `\
[package]
name = "tool"
version = { workspace = true }
[workspace]
members = []
${assignment}
[workspace.metadata]
version = "0.1.1" # unrelated
`.replaceAll('\n', '\r\n');
		const snapshot: Snapshot = {
			repository: { id: 1, name: 'example/tool', defaultBranch: 'master' },
			sha: 'a'.repeat(40),
			files: { 'Cargo.toml': before },
			paths: ['Cargo.toml'],
		};
		const inventory = discover(snapshot);
		expect(inventory.diagnostics.some(diagnostic => diagnostic.code === 'invalid-manifest')).toBe(false);
		expect(inventory.packages.map(pkg => pkg.versionSource)).toEqual([
			fileSource('Cargo.toml', 'workspace.package.version'),
		]);
		const [pkg] = inventory.packages;
		if (!pkg) throw new Error('missing Cargo package');

		const prepared = await Effect.runPromise(
			planRelease(
				snapshot,
				{ ...inventory, packages: [{ ...pkg, publicationStatus: 'missing' }] },
				{ version: '0.1.1' },
			),
		);
		expect(prepared.edits).toEqual([]);

		const bumped = await Effect.runPromise(
			planRelease(
				snapshot,
				{ ...inventory, packages: [{ ...pkg, publicationStatus: 'published', published: '0.1.1' }] },
				{ bump: 'patch' },
			),
		);
		expect(bumped.version).toBe('0.1.2');
		expect(bumped.edits).toEqual([{ path: 'Cargo.toml', before, after: before.replace(prior, next) }]);
	},
);

test('Cargo edits an inline workspace version without touching a multiline example', async () => {
	const before = `\
[package]
name = "tool"
version.workspace = true
[workspace]
members = []
package = { version = "0.1.1" }
[workspace.metadata]
example = '''
[workspace]
package.version = "0.1.1"
'''
`;
	const snapshot: Snapshot = {
		repository: { id: 1, name: 'example/tool', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files: { 'Cargo.toml': before },
		paths: ['Cargo.toml'],
	};
	const inventory = discover(snapshot);
	expect(inventory.packages.map(pkg => pkg.version)).toEqual(['0.1.1']);
	const plan = await Effect.runPromise(planRelease(snapshot, inventory, { version: '0.1.2' }));
	expect(plan.edits).toEqual([{
		path: 'Cargo.toml',
		before,
		after: before.replace('package = { version = "0.1.1" }', 'package = { version = "0.1.2" }'),
	}]);
});
