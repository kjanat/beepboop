import { expect, test } from 'bun:test';
import { prepareWorkflow } from '@root/test/support/packed-release.ts';
import { Effect } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import { configurationSchema } from '@/domain/configuration/schema.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { versionFileSchema } from '@/domain/version-files.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import type { PreparationPlan } from '@/release/domain/execution/types.ts';
import { createReleasePreparation } from '@/release/domain/managed.ts';
import { planVersionFiles } from '@/release/domain/planning/editors.ts';
import { planRelease } from '@/release/domain/planning/managers.ts';
import { planReleaseSet } from '@/release/domain/planning/plan.ts';
import { preparedFilesMatchingPlan } from '@/release/domain/planning/workflow-run-release-rules.ts';

const manifest = '{"name":"widget","version":"1.0.0"}';
const npmLock = '{"name":"widget","version":"1.0.0","lockfileVersion":3}';
const npmRule = decodeSync(versionFileSchema, { path: 'package.json', format: 'json', key: ['version'] });
const crate = '[package]\nname = "widget"\nversion = "1.0.0"\n';
const cargoLock = 'version = 4\n[[package]]\nname = "widget"\nversion = "1.0.0"\n';
const cargoRule = decodeSync(versionFileSchema, { path: 'Cargo.toml', format: 'toml', key: ['package', 'version'] });

function load(files: Record<string, string>, unsupported: string[] = [], readLocks = true) {
	const reads: string[] = [];
	const snapshot = Effect.runPromise(buildSnapshot(
		{
			repository: { id: 1, name: 'octo/widget', defaultBranch: 'master' },
			sha: 'a'.repeat(40),
			entries: Object.keys(files).map(path => ({ path, type: 'blob', mode: '100644' })),
			read(path) {
				reads.push(path);
				return unsupported.includes(path)
					? Effect.fail(precondition('Unsupported file'))
					: Effect.succeed(files[path] ?? null);
			},
			tags: () => Effect.succeed([]),
		},
		[],
		readLocks,
	));
	return { reads, snapshot };
}

function ready(snapshot: Snapshot, workflow: boolean) {
	return requireReady({
		...snapshot.repository,
		sha: snapshot.sha,
		access: { kind: 'active' },
		configuration: decodeSync(configurationSchema, {
			streams: { main: workflow ? { prepare: { strategy: 'managed', workflow: { file: 'prepare.yml' } } } : {} },
		}),
		inventory: discover(snapshot, ['workflow']),
		presetShas: {},
		diagnostics: [],
		updatedAt: 0,
	});
}

const filler = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, n) => [`dir${n}/Makefile`, '']));

test.each(
	[
		['package-lock.json', npmLock],
		['consumer/package-lock.json', '{"lockfileVersion":3,"packages":{"..":{"name":"widget","version":"1.0.0"}}}'],
	] as const,
)('the final discovery slot goes to %s before an independent example', async (lock, source) => {
	const { reads, snapshot } = load({
		'examples/demo/package-lock.json': 'invalid',
		'package.json': manifest,
		'consumer/package.json': '{"dependencies":{"widget":"file:.."}}',
		...filler(397),
		[lock]: source,
	});
	const plan = await Effect.runPromise(planVersionFiles(await snapshot, '1.1.0', [npmRule]));
	expect(reads).toHaveLength(400);
	expect(reads).not.toContain('examples/demo/package-lock.json');
	expect(plan.edits.map(edit => edit.path)).toEqual(['package.json', lock]);
	expect(plan.edits[1]?.after).toBe(source.replace('1.0.0', '1.1.0'));
	expect(plan.requiresPreparation).toBe(false);
});

test('exhausting the read budget leaves a version-only bump available for delegated preparation', async () => {
	const { reads, snapshot } = load({
		'package.json': manifest,
		'package-lock.json': npmLock,
		'.github/workflows/prepare.yml': prepareWorkflow,
		...filler(398),
	});
	const input = await snapshot;
	const plan = await Effect.runPromise(planVersionFiles(input, '1.1.0', [npmRule]));
	expect(reads).toHaveLength(400);
	expect(plan.edits.map(edit => edit.path)).toEqual(['package.json']);
	expect(plan.requiresPreparation).toBe(true);
	const repository = await Effect.runPromise(ready(input, true));
	const execution = await Effect.runPromise(createReleasePreparation(repository, defaultStreamName, plan));
	expect(execution.preparation?._tag).toBe('Delegated');
	expect(execution.preparation?.plan.lockfiles).toEqual(['package-lock.json']);
});

test('all planners distinguish unsupported reads from a genuinely empty lockfile', async () => {
	const files = { 'package.json': manifest, 'package-lock.json': '' };
	const unread = await load(files, ['package-lock.json']).snapshot;
	const empty = await load(files).snapshot;
	const inventory = discover(unread, ['npm']);
	const planners: ((snapshot: Snapshot) => Effect.Effect<PreparationPlan, DomainError>)[] = [
		(snapshot: Snapshot) => planRelease(snapshot, inventory, '1.1.0'),
		(snapshot: Snapshot) => planVersionFiles(snapshot, '1.1.0', [npmRule]),
		(snapshot: Snapshot) => planReleaseSet(snapshot, inventory, {
			groups: [{ id: 'widget', packages: ['pkg:npm/widget'], version: '1.1.0' }],
			operations: [{ id: 'publish', group: 'widget' }],
		}),
	];
	for (const planner of planners) {
		const plan = await Effect.runPromise(planner(unread));
		expect(plan.requiresPreparation).toBe(true);
		expect(plan.lockfilePreparation?.unread).toEqual(['package-lock.json']);
		await expect(Effect.runPromise(planner(empty))).rejects.toThrow('Cannot update package-lock.json');
	}
});

test('Cargo validates only the edited crate and its reachable manifests', async () => {
	const files = {
		'Cargo.toml': crate,
		'Cargo.lock': cargoLock,
		'examples/demo/Cargo.toml': '[invalid',
		'examples/demo/Cargo.lock': cargoLock.replace('widget', 'demo'),
		'example/Cargo.toml': '[package]\nname = "example"\nversion = "1.0.0"\n',
		'example/Cargo.lock': '',
	};
	const plan = async (root: string) => {
		const input = await load({ ...files, 'Cargo.toml': root }, ['example/Cargo.lock']).snapshot;
		return Effect.runPromise(planVersionFiles(input, '1.1.0', [cargoRule]));
	};
	const managed = await plan(crate);
	expect(managed.edits.map(edit => edit.path)).toEqual(['Cargo.toml', 'Cargo.lock']);
	expect(managed.requiresPreparation).toBe(false);
	await expect(plan(crate + '[dependencies]\ndemo = { path = "examples/demo" }\n')).rejects.toThrow(
		'Cannot update Cargo.lock',
	);
});

test('Cargo keeps unreadable locks for path consumers and incomplete graphs', async () => {
	const input = await load(
		{
			'Cargo.toml': crate,
			'consumer/Cargo.toml': '[package]\nname="app"\n[dependencies]\nwidget={path=".."}',
			'consumer/Cargo.lock': cargoLock,
			'incomplete/Cargo.toml': '[workspace]\nmembers=["fixtures/*"]',
			'incomplete/fixtures/app/Cargo.toml': crate,
			'incomplete/Cargo.lock': cargoLock,
			'independent/Cargo.toml': crate,
			'independent/Cargo.lock': cargoLock,
		},
		[],
		false,
	).snapshot;
	const plan = await Effect.runPromise(planVersionFiles(input, '1.1.0', [cargoRule]));
	expect(plan.lockfilePreparation?.unread).toEqual(['consumer/Cargo.lock', 'incomplete/Cargo.lock']);
});

test('a Cargo override names the consumer lock in a managed preparation refusal', async () => {
	const input = await load({
		'Cargo.toml': crate,
		'Cargo.lock': cargoLock,
		'consumer/Cargo.toml': '[package]\nname="app"\n[patch.crates-io]\nwidget={path=".."}',
		'consumer/Cargo.lock': cargoLock,
	}).snapshot;
	const plan = await Effect.runPromise(planVersionFiles(input, '1.1.0', [cargoRule]));
	const repository = await Effect.runPromise(ready(input, false));
	await expect(Effect.runPromise(createReleasePreparation(repository, defaultStreamName, plan)))
		.rejects.toThrow('Dependency changes need new resolutions (consumer/Cargo.lock)');
});

test('an explicit nested Cargo workspace version updates only inheriting members and their consumers', async () => {
	const path = 'rust/Cargo.toml';
	const root =
		'[workspace]\nmembers = ["members/*"]\nexclude = ["members/independent"]\n[workspace.package]\nversion = "1.0.0"\n';
	const member = '[package]\nname = "widget"\nversion.workspace = true\n';
	const fixed = '[[package]]\nname = "fixed"\nversion = "1.0.0"\n';
	const input = await load({
		[path]: root,
		'rust/members/widget/Cargo.toml': member,
		'rust/members/fixed/Cargo.toml': crate.replace('widget', 'fixed'),
		'rust/Cargo.lock': cargoLock + fixed,
		'consumer/Cargo.toml': '[package]\nname="app"\n[dependencies]\nwidget={path="../rust/members/widget"}',
		'consumer/Cargo.lock': cargoLock,
		'sibling/Cargo.toml': root,
		'sibling/members/widget/Cargo.toml': member,
		'sibling/Cargo.lock': cargoLock,
	}).snapshot;
	const rule = decodeSync(versionFileSchema, { path, format: 'toml', key: ['workspace', 'package', 'version'] });
	const plan = await Effect.runPromise(planVersionFiles(input, '1.1.0', [rule]));
	expect(Object.fromEntries(plan.edits.map(edit => [edit.path, edit.after]))).toEqual({
		[path]: root.replace('1.0.0', '1.1.0'),
		'rust/Cargo.lock': cargoLock.replace('1.0.0', '1.1.0') + fixed,
		'consumer/Cargo.lock': cargoLock.replace('1.0.0', '1.1.0'),
	});
});

test('nested uv batches cannot spend the reserved read for an affected lockfile', async () => {
	const { reads, snapshot } = load({
		'package.json': manifest,
		'package-lock.json': npmLock,
		'app/pyproject.toml': '[tool.uv.workspace]\nmembers = ["fixtures/*"]',
		'app/fixtures/first/pyproject.toml': '[project]\nname="first"',
		'app/fixtures/second/pyproject.toml': '[project]\nname="second"',
		...filler(396),
	});
	const plan = await Effect.runPromise(planVersionFiles(await snapshot, '1.1.0', [npmRule]));
	expect(reads).toHaveLength(400);
	expect(reads.filter(path => path.startsWith('app/fixtures/'))).toHaveLength(1);
	expect(plan.edits.map(edit => edit.path)).toEqual(['package.json', 'package-lock.json']);
	expect(plan.requiresPreparation).toBe(false);
});

test('inherited Cargo versions also update path requirements on unpublished workspace members', async () => {
	const files = {
		'Cargo.toml': '[workspace]\nmembers=["widget","helper","app"]\n[workspace.package]\nversion="1.0.0"\n',
		'widget/Cargo.toml': '[package]\nname="widget"\nversion.workspace=true\n',
		'unrelated/Cargo.toml': '[package]\nname="other"\nversion="0.1.0"\n[dependencies]\nhelper="=1.0.0"',
		'helper/Cargo.toml': '[package]\nname="helper"\nversion.workspace=true\npublish=false\n',
		'app/Cargo.toml':
			'[package]\nname="app"\nversion="0.5.0"\npublish=false\n[dependencies]\nhelper={path="../helper", version="=1.0.0"}\n',
		'Cargo.lock': cargoLock + '[[package]]\nname = "helper"\nversion = "1.0.0"\n',
	};
	const snapshot = await load(files).snapshot;
	const inventory = discover(snapshot, ['cargo']);
	const plan = await Effect.runPromise(planRelease(snapshot, inventory, '2.0.0', ['pkg:cargo/widget']));
	expect(plan.packages.map(pkg => pkg.name)).toEqual(['widget']);
	expect(plan.edits.map(edit => edit.path)).not.toContain('unrelated/Cargo.toml');
	expect(plan.edits.find(edit => edit.path === 'app/Cargo.toml')?.after).toContain('version="=2.0.0"');
	expect(plan.edits.find(edit => edit.path === 'Cargo.lock')?.after).toBe(
		files['Cargo.lock'].replaceAll('1.0.0', '2.0.0'),
	);
	const workspaceRule = decodeSync(versionFileSchema, {
		path: 'Cargo.toml',
		format: 'toml',
		key: ['workspace', 'package', 'version'],
	});
	await expect(Effect.runPromise(planVersionFiles(snapshot, '2.0.0', [workspaceRule]))).rejects.toThrow(
		'Cannot update Cargo.lock',
	);
});

test('Cargo updates renamed target dependencies without rewriting metadata', async () => {
	const consumer = [
		'[package]',
		'name = "consumer"',
		'version = "0.5.0"',
		'publish = false',
		'[package.metadata.dependencies]',
		'widget = "1.0.0"',
		`[target.'cfg(unix)'.dependencies."alias"]`,
		'package = "widget"',
		'path = "../widget"',
		'version = "^1.0.0" # local',
		'',
	].join('\n');
	const files = {
		'Cargo.toml': '[workspace]\nmembers = ["widget", "consumer"]\n',
		'widget/Cargo.toml': '[package]\nname = "widget"\nversion = "1.0.0"\n',
		'consumer/Cargo.toml': consumer,
	};
	const snapshot = await load(files).snapshot;
	const plan = await Effect.runPromise(
		planRelease(snapshot, discover(snapshot, ['cargo']), '2.0.0', ['pkg:cargo/widget']),
	);
	expect(plan.edits.find(edit => edit.path === 'consumer/Cargo.toml')?.after).toBe(
		consumer.replace('^1.0.0', '^2.0.0'),
	);
});

test('workspace claims charge only the manifest for the final discovery read', async () => {
	const { reads, snapshot } = load({
		...filler(398),
		'package.json': '{"name":"root","workspaces":["fixtures/*"]}',
		'fixtures/member/package.json': manifest,
		'fixtures/member/package-lock.json': npmLock,
	});
	const input = await snapshot;
	expect(reads).toHaveLength(400);
	expect(input.files['fixtures/member/package.json']).toBe(manifest);
	expect(input.unreadLockfiles).toContain('fixtures/member/package-lock.json');
});

test('the delegated submission uses exactly the lockfiles frozen during planning', async () => {
	const unrelated = { path: 'example/package-lock.json', after: npmLock };
	const lock = { path: 'package-lock.json', after: npmLock.replace('1.0.0', '1.1.0') };
	const input = await load(
		{
			'package.json': manifest,
			[lock.path]: npmLock,
			'example/package.json': '{"name":"example","version":"0.0.1"}',
			[unrelated.path]: npmLock,
			'.github/workflows/prepare.yml': prepareWorkflow,
		},
		[],
		false,
	).snapshot;
	const plan = await Effect.runPromise(planRelease(input, discover(input, ['npm']), '1.1.0', ['pkg:npm/widget']));
	const repository = await Effect.runPromise(ready(input, true));
	const execution = await Effect.runPromise(createReleasePreparation(repository, defaultStreamName, plan));
	const frozen = execution.preparation?.plan;
	if (!frozen) throw new Error('Expected a preparation');
	expect(frozen.lockfiles).toEqual([lock.path]);
	const proposed = [...frozen.edits, lock];
	const submit = (files: typeof proposed) =>
		Effect.runPromise(preparedFilesMatchingPlan(frozen, files, Object.keys(input.files)));
	expect(await submit(proposed)).toEqual(proposed);
	await expect(submit(frozen.edits)).rejects.toThrow('missing a lockfile');
	await expect(submit([...proposed, unrelated])).rejects.toThrow('outside the release plan');
	await expect(
		Effect.runPromise(createReleasePreparation(await Effect.runPromise(ready(input, false)), defaultStreamName, plan)),
	).rejects.toThrow('entire JSON submission must fit in 1 MiB');
});
