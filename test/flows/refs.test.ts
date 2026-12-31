import { expect, test } from 'bun:test';
import { Effect, Exit, Schema } from 'effect';
import type { Package } from '@/domain/inventory.ts';
import { packageId } from '@/domain/package-identity.ts';
import { registry } from '@/domain/package-publication.ts';
import type { RefPolicy } from '@/domain/refs.ts';
import { semVer } from '@/domain/version.ts';
import { fileSource, tagSource } from '@/domain/version-tags.ts';
import { planRefs, streamModuleTagPrefixes, versionTagged } from '@/release/domain/refs.ts';
import { refsRequest } from '@/release/domain/refs-request.ts';

const commit = 'a'.repeat(40), other = 'b'.repeat(40), oid = 'c'.repeat(40);
const policy: RefPolicy = { phase: 'version', prefix: 'rshellcheck-v', aliases: [], signed: false };
const goModule: Package = {
	manager: 'go',
	name: 'github.com/octo/shellcheck/go',
	manifest: 'go/go.mod',
	versionSource: tagSource('go/v'),
	publication: registry,
	dependencies: [],
};
const rootModule: Package = {
	...goModule,
	name: 'github.com/octo/shellcheck',
	manifest: 'go.mod',
	versionSource: tagSource('v'),
};
const crate: Package = {
	manager: 'cargo',
	name: 'rshellcheck',
	version: '1.0.0',
	manifest: 'Cargo.toml',
	versionSource: fileSource('Cargo.toml', 'package.version'),
	publication: registry,
	dependencies: [],
};

test('module tag prefixes come from the Go modules a stream names', () => {
	const packages = [goModule, rootModule, crate];
	expect(streamModuleTagPrefixes(packages, { packages: [packageId(goModule)], companionModules: [packageId(crate)] }))
		.toEqual(['go/v']);
	expect(streamModuleTagPrefixes(packages, { packages: [packageId(crate)] })).toEqual([]);
	expect(streamModuleTagPrefixes(packages, undefined)).toEqual([]);
});

test('a version ref plan tags each named Go module next to the version tag', async () => {
	const changes = await Effect.runPromise(planRefs(policy, '1.1.0', commit, [], ['go/v', 'rshellcheck-v']));
	expect(changes).toEqual([
		{ name: 'rshellcheck-v1.1.0', expected: null, commit, annotated: true, signed: false },
		{ name: 'go/v1.1.0', expected: null, commit, annotated: true, signed: false },
	]);
});

test('a version ref plan keeps a module tag that already names the release commit', async () => {
	const changes = await Effect.runPromise(
		planRefs(policy, '1.1.0', commit, [{ name: 'go/v1.1.0', oid, commit }], ['go/v']),
	);
	expect(changes[1]).toEqual({ name: 'go/v1.1.0', expected: oid, commit, annotated: true, signed: false });
});

test.each<{ setting: string; policy: Pick<RefPolicy, 'signed'> & { annotated?: false }; signed: boolean }>([
	{ setting: 'no signing setting', policy: { signed: undefined }, signed: true },
	{ setting: 'signing turned on', policy: { signed: true }, signed: true },
	{ setting: 'signing turned off', policy: { signed: false }, signed: false },
	{ setting: 'lightweight tags', policy: { signed: undefined, annotated: false }, signed: false },
])('with $setting, new version and module tags have signed: $signed', async ({ policy: setting, signed }) => {
	const changes = await Effect.runPromise(planRefs({ ...policy, ...setting }, '1.1.0', commit, [], ['go/v']));
	expect(changes.map(change => change.signed)).toEqual([signed, signed]);
});

test('an unsigned version tag that already names the release commit is accepted unless signing is required', async () => {
	const existing = [{ name: 'rshellcheck-v1.1.0', oid, commit }];
	const signed = async (setting: boolean | undefined) =>
		(await Effect.runPromise(planRefs({ ...policy, signed: setting }, '1.1.0', commit, existing)))[0]?.signed;
	expect(await signed(undefined)).toBe(false);
	expect(await signed(true)).toBe(true);
});

test('a version ref plan refuses a module tag on another commit', async () => {
	const exit = await Effect.runPromiseExit(
		planRefs(policy, '1.1.0', commit, [{ name: 'go/v1.1.0', oid, commit: other }], ['go/v']),
	);
	expect(Exit.isFailure(exit)).toBe(true);
	expect(JSON.stringify(exit)).toContain(`Version tag go/v1.1.0 already targets ${other.slice(0, 12)}`);
});

test('a release is version-tagged only when every version tag names its commit', () => {
	const version = Schema.decodeSync(semVer)('1.1.0');
	const tags = [{ name: 'rshellcheck-v1.1.0', oid, commit }, { name: 'go/v1.1.0', oid, commit }];
	expect(versionTagged(policy, version, commit, tags, ['go/v'])).toBe(true);
	expect(versionTagged(policy, version, commit, tags.slice(0, 1), ['go/v'])).toBe(false);
	expect(versionTagged(policy, version, other, tags)).toBe(false);
	expect(versionTagged({ ...policy, phase: 'aliases' }, version, commit, tags)).toBe(false);
});

test('a version ref plan replaces a tag on another commit that the release reclaims', async () => {
	const tag = { name: 'v1.1.0', oid, commit: other };
	expect(await Effect.runPromise(planRefs({ ...policy, prefix: 'v' }, '1.1.0', commit, [tag], [], [tag]))).toEqual([
		{ name: 'v1.1.0', expected: oid, commit, annotated: true, signed: false, replaces: true },
	]);
	const moved = { ...tag, oid: 'e'.repeat(40) };
	const exit = await Effect.runPromiseExit(planRefs({ ...policy, prefix: 'v' }, '1.1.0', commit, [moved], [], [tag]));
	expect(JSON.stringify(exit)).toContain(`Version tag v1.1.0 already targets ${other.slice(0, 12)}`);
});

test('a ref call becomes a plan, a plan from an artifact, and an artifact rides alone', async () => {
	const artifact = { id: 7, digest: `sha256:${'d'.repeat(64)}` };
	const file = { path: 'dist/index.js', before: '', after: 'export {};\n' };
	const decided = (...args: Parameters<typeof refsRequest>) =>
		Effect.runPromise(
			refsRequest(...args).pipe(Effect.match({ onFailure: error => error.message, onSuccess: request => request })),
		);
	expect(
		await Promise.all([
			decided([file], undefined),
			decided([], artifact),
			decided([file], artifact),
		]),
	).toEqual([
		{ _tag: 'PlanRefs', files: [file] },
		{ _tag: 'PlanFromArtifact', artifact },
		'Unexpected distribution artifact',
	]);
});
