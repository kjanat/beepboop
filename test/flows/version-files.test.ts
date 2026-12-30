import { expect, spyOn, test } from 'bun:test';
import { RE2 } from '@kjanat/re2-wasm';
import { TestPreparationBucket } from '@root/test/support/preparation-bucket.ts';
import { Cause, Effect, Exit, Result } from 'effect';
import { TestClock } from 'effect/testing';
import { preparationArtifacts } from '@/automation/preparation-artifacts.ts';
import { discover } from '@/discovery/domain/discover.ts';
import { reconcilePreparedChangelog } from '@/discovery/domain/editing/keep-a-changelog.ts';
import { applyVersionFiles } from '@/discovery/domain/editing/version-files.ts';
import { versionReader } from '@/discovery/domain/version-fields/read.ts';
import { compactEdit, expandEdit, matchesOutput, reviewEdit } from '@/domain/compact-edit.ts';
import { configurationSchema } from '@/domain/configuration/schema.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { re2Pattern, versionFileSchema } from '@/domain/version-files.ts';
import { decodeSync, encodeSync, safeDecode } from '@/kernel/schema/structs.ts';
import { decodeExecutionV1, executionSchema } from '@/release/adapters/codecs/execution-v1.ts';
import { preparationCheckpoint } from '@/release/domain/execution/execution.ts';
import { freezeEdits, reviewEdits, stageEdits } from '@/release/domain/freeze-edits.ts';
import { planIdentity } from '@/release/domain/identity-keys.ts';
import { createReleasePreparation } from '@/release/domain/managed.ts';
import { planVersionFiles } from '@/release/domain/planning/editors.ts';
import { planRelease } from '@/release/domain/planning/managers.ts';
import { planReleaseSet } from '@/release/domain/planning/plan.ts';
import { preparationRequest } from '@/release/domain/preparation-request.ts';

const literal = { path: 'README.md', format: 'text', prefix: 'version="', suffix: '"' };
const pattern = { path: 'README.md', format: 'text', pattern: 'version="(?<version>[^"\\n]+)"' };

const changelogRule = decodeSync(versionFileSchema, { path: 'CHANGELOG.md', format: 'keep-a-changelog' });
const packageVersionRule = decodeSync(versionFileSchema, { path: 'package.json', format: 'json', key: ['version'] });
const comparison = 'https://github.com/octo/tool/compare/';
const changelog = `\
# Changelog\r
\r
## [Unreleased]\r
\r
### Added\r
\r
- Add a new command.\r
\r
\`\`\`markdown\r
## [Unreleased]\r
\`\`\`\r
\r
## [1.0.0] - 2026-01-01\r
\r
- Initial release.\r
\r
[Unreleased]: ${comparison}tool-v1.0.0...HEAD\r
[1.0.0]: https://github.com/octo/tool/releases/tag/tool-v1.0.0\r
`;

const rotatedChangelog = changelog
	.replace(
		'## [Unreleased]',
		`\
## [Unreleased]\r
\r
## [1.1.0] - 2026-06-14`,
	)
	.replace(
		`[Unreleased]: ${comparison}tool-v1.0.0...HEAD`,
		`\
[Unreleased]: ${comparison}tool-v1.1.0...HEAD\r
[1.1.0]: ${comparison}tool-v1.0.0...tool-v1.1.0`,
	);

function snapshotOf(files: Record<string, string>, name = 'octo/tool') {
	return {
		repository: { id: 1, name, defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: Object.keys(files),
	};
}

function planChangelog(content: string, version: string, currentVersion = '1.0.0') {
	const files = {
		'CHANGELOG.md': content,
		'package.json': `{"version":"${currentVersion}"}\n`,
		'README.md': `Install version="${currentVersion}".\n`,
	};
	const rules = [changelogRule, packageVersionRule, decodeSync(versionFileSchema, pattern)];
	return Effect.runPromise(
		Effect.gen(function*() {
			yield* TestClock.setTime(Date.parse('2026-06-15T00:30:00+02:00'));
			return yield* planVersionFiles(snapshotOf(files), version, rules).pipe(Effect.result);
		}).pipe(Effect.provide(TestClock.layer())),
	);
}

test('plan hashes preserve historical diagnostics while plans show the current wording', async () => {
	const files = {
		'package.json': '{"name":"widget","version":"1.0.0"}\n',
		'package-lock.json': '{"lockfileVersion":3,"version":"1.0.0"}',
	};
	const snapshot = snapshotOf(files, 'octo/widget');
	const inventory = discover(snapshot, ['npm']);
	const current = await Effect.runPromise(Effect.all([
		planRelease(snapshot, inventory, { version: '1.1.0' }),
		planVersionFiles(snapshot, '1.1.0', [packageVersionRule]),
		planVersionFiles(snapshot, '1.0.0', [packageVersionRule]),
		planReleaseSet(snapshot, inventory, {
			groups: [{ id: 'widget', packages: ['pkg:npm/widget'], version: '1.1.0' }],
			operations: [{ id: 'publish', group: 'widget' }],
		}),
	]));

	// Recreate the legacy planner's output for this same snapshot. Its lock
	// was a marker, so the old plan deferred writing it to a workflow.
	expect(current[2]?.lockfiles).toEqual([]);
	const plans = current.map((plan, index) => ({
		...plan,
		// Older plans included all source locks even for a no-op.
		lockfiles: ['package-lock.json'],
		edits: plan.edits.filter(edit => edit.path !== 'package-lock.json'),
		requiresPreparation: index !== 2,
		diagnostics: index === 2
			? plan.diagnostics
			: index === 1
			? ['Preparation workflow must regenerate lockfiles before the release']
			: ['Preparation workflow must regenerate lockfiles and generated version carriers before the release'],
	}));
	expect(current.every(plan => !plan.requiresPreparation)).toBe(true);
	// Captured by running the same planners on master before the terminology change.
	expect(await Effect.runPromise(Effect.forEach(plans, plan => planIdentity(plan)))).toEqual([
		'763934b5517ee837da775ab79cd982c74eb1f1f26f5cbeeb5aca1c35d68215c3',
		'126bf5519c7d3b1e242a746485e466912b561cf8f4cf24e689c955eaf05b6a06',
		'cdefaf7bc6cf53e37f31c64813bc2a6b33435daea4ee5d039bb61de9c35eb41d',
		'71907845e990976593119dac33cbb972e762801dbe3b5eb14d181111c3d984d2',
	]);
});

test('release preparation ignores a separate preview lockfile but keeps a workspace lockfile', async () => {
	const preview = {
		'.github/preview/package.json': '{"name":"preview","private":true,"dependencies":{"pkg-pr-new":"1.0.0"}}',
		'.github/preview/package-lock.json': '{"name":"preview","lockfileVersion":3}',
	};
	const repository = { id: 1, name: 'octo/widget', defaultBranch: 'master' };
	const sha = 'a'.repeat(40);
	const rootFiles = {
		...preview,
		'package.json': '{"name":"widget","version":"1.0.0"}',
		'CHANGELOG.md': changelog,
	};
	const root = { repository, sha, files: rootFiles, paths: Object.keys(rootFiles) };
	const { plan, execution } = await Effect.runPromise(
		Effect.gen(function*() {
			const inventory = discover(root, ['npm']);
			const configuration = decodeSync(configurationSchema, { streams: { main: {} } });
			const ready = yield* requireReady({
				...repository,
				sha,
				configuration,
				inventory,
				access: { kind: 'active' },
				presetShas: {},
				diagnostics: [],
				updatedAt: 0,
			});
			const plan = yield* planRelease(root, inventory, { version: '1.1.0' }, undefined, undefined, [changelogRule]);
			const execution = yield* createReleasePreparation(ready, defaultStreamName, plan);
			return { plan, execution };
		}).pipe(Effect.provide(TestClock.layer())),
	);
	expect(plan.edits.map(edit => edit.path)).toEqual(['package.json', 'CHANGELOG.md']);
	expect(execution.preparation?._tag).toBe('Managed');

	const memberFiles = {
		...preview,
		'package.json': '{"name":"workspace","private":true,"workspaces":["packages/*"]}',
		'packages/widget/package.json': '{"name":"widget","version":"1.0.0"}',
		'package-lock.json': '{"name":"workspace","lockfileVersion":3,"packages":{"packages/widget":{"version":"1.0.0"}}}',
	};
	const workspace = { repository, sha, files: memberFiles, paths: Object.keys(memberFiles) };
	const memberPlan = await Effect.runPromise(
		planRelease(workspace, discover(workspace, ['npm']), { version: '1.1.0' }),
	);
	expect(memberPlan.edits.map(edit => edit.path)).toEqual(['packages/widget/package.json', 'package-lock.json']);
	expect(memberPlan.requiresPreparation).toBe(false);
});

test('one version plan dates the changelog in UTC and updates source version files', async () => {
	const result = await planChangelog(changelog, '1.1.0');
	expect(Result.isSuccess(result) && result.success.edits.map(edit => [edit.path, edit.after])).toEqual([
		['CHANGELOG.md', rotatedChangelog],
		['package.json', '{"version":"1.1.0"}\n'],
		['README.md', 'Install version="1.1.0".\n'],
	]);
});

test('a prepared version accepts a preserved date or tag link only in the same repository', async () => {
	const permalink = rotatedChangelog.replace(
		`${comparison}tool-v1.0.0...tool-v1.1.0`,
		'https://github.com/octo/tool/releases/tag/tool-v1.1.0',
	);
	for (const content of [rotatedChangelog.replace('2026-06-14', '2026-06-17'), permalink]) {
		const next = await planChangelog(content, '1.1.0', '1.1.0');
		expect(Result.isSuccess(next) && next.success.edits).toEqual([]);
	}
	const wrongRepository = await planChangelog(
		permalink.replace('octo/tool/releases', 'octo/other/releases'),
		'1.1.0',
		'1.1.0',
	);
	expect(Result.isFailure(wrongRepository) && wrongRepository.failure.problem.code).toBe('precondition');
});

function notes(unreleased: string, released = '') {
	const links = changelog.slice(changelog.indexOf('[Unreleased]:')).replaceAll('\r\n', '\n');
	return ['## [Unreleased]', unreleased, '## [1.0.0] - 2026-01-01', released, links].filter(Boolean).join('\n\n');
}

test('reconciliation preserves code indentation and merges categories across inline references', () => {
	const released = '### Added\n\n- Before\n\n[issue]: https://example.com\n\n- After\n\n### Changed\n\n    example()  ';
	const prior = '### Fixed\n\n- Later\n\n[link]: https://example.com/old';
	const kept = '### Fixed  \n\n- Later\n\n[link]: https://example.com/new';
	const duplicate = '### Changed  \n\n- New';
	const added = ['### Added\n\n- Before', duplicate, duplicate, kept, '    code()'].join('\n\n');
	const result = reconcilePreparedChangelog(notes(prior, released), notes(added, released), '1.0.0');
	expect(Result.getOrThrow(result)).toBe(notes(kept, released + '\n\n- New\n\n### Fixed  \n\n    code()'));
});

test('reconciliation moves new and edited entries once, retaining the selected order of untouched notes', () => {
	const prior = '- Later\n- Remove\n- Future';
	const cases = [
		[prior, '- New\n- Future\n- Middle\n- Later\n- Last', '- Future\n- Later', '- New\n- Middle\n- Last'],
		[prior, '- Later\n- Edited\n- Future\n  Details', '- Later', '- Edited\n- Future\n  Details'],
		[prior, '- Future\n- Later', '- Future\n- Later', ''],
		['detail', '- New\ndetail', '', '- New\ndetail'],
		['First line', 'First line\nSecond line', '', 'First line\nSecond line'],
	] as const;
	for (const [before, after, kept, moved] of cases) {
		const result = reconcilePreparedChangelog(notes(before), notes(after), '1.0.0');
		expect(Result.getOrThrow(result)).toBe(notes(kept, moved));
	}
});

test('version plans refuse an invalid or ambiguous changelog and older releases', async () => {
	for (const content of [
		changelog.replace('## [Unreleased]', '## In progress'),
		changelog.replace('tool-v1.0.0...HEAD', 'tool-v0.9.0...HEAD'),
		changelog.replace('tool-v1.0.0...HEAD', 'tool-v11.0.0...HEAD'),
		changelog.replace('tool-v1.0.0...HEAD', 'tool-v0.9.0...tool-v1.0.0...HEAD'),
		changelog + `[unreleased]: ${comparison}tool-v1.0.0...HEAD\r\n`,
	]) {
		const result = await planChangelog(content, '1.1.0');
		expect(Result.isFailure(result) && result.failure.problem.code).toBe('precondition');
	}
	const older = await planChangelog(changelog, '0.9.0');
	expect(Result.isFailure(older) && older.failure.problem.code).toBe('precondition');
});

test('version plans rotate an empty Unreleased section', async () => {
	const unreleasedNotes = changelog.slice(
		changelog.indexOf('## [Unreleased]') + '## [Unreleased]'.length,
		changelog.indexOf('## [1.0.0]'),
	);
	for (const notes of ['\r\n\r\n', '\r\n \t\r\n\r\n']) {
		const result = await planChangelog(changelog.replace(unreleasedNotes, notes), '1.1.0');
		expect(Result.isSuccess(result) && result.success.edits[0]?.after).toBe(
			rotatedChangelog.replace(unreleasedNotes, notes),
		);
	}
});

test('package and release set plans rotate the changelog with the manager version edits', async () => {
	const files = {
		'CHANGELOG.md': changelog,
		'package.json': '{"name":"tool","version":"1.0.0"}\n',
	};
	const snapshot = snapshotOf(files);
	const inventory = discover(snapshot, ['npm']);
	const plans = await Effect.runPromise(
		Effect.gen(function*() {
			yield* TestClock.setTime(Date.parse('2026-06-15T00:30:00+02:00'));
			return [
				yield* planRelease(snapshot, inventory, { version: '1.1.0' }, undefined, undefined, [changelogRule]),
				yield* planReleaseSet(
					snapshot,
					inventory,
					{ groups: [{ id: 'tool', packages: ['pkg:npm/tool'], version: '1.1.0' }] },
					undefined,
					[changelogRule],
				),
			];
		}).pipe(Effect.provide(TestClock.layer())),
	);
	for (const plan of plans) {
		expect(Object.fromEntries(plan.edits.map(edit => [edit.path, edit.after]))).toEqual({
			'CHANGELOG.md': rotatedChangelog,
			'package.json': '{"name":"tool","version":"1.1.0"}\n',
		});
	}
});

function pnpmVersionPreparation(options: {
	files?: Record<string, string>;
	paths?: string[];
	dependencyEdit?: boolean;
	workflow?: boolean;
} = {}) {
	const repository = { id: 1, name: 'octo/tool', defaultBranch: 'master' };
	const sha = 'a'.repeat(40);
	const files = {
		'package.json': '{"version":"1.0.0","dependencies":{"tool":"1.0.0"}}\n',
		'pnpm-lock.yaml': `\
lockfileVersion: '9.0'
importers:
  .: { dependencies: { tool: { specifier: 1.0.0, version: 1.0.0 } } }
`,
		'pnpm-workspace.yaml': `\
allowBuilds:
  esbuild: true
`,
		'README.md': 'Install version="1.0.0".\n',
		'CHANGELOG.md': changelog,
		...(options.workflow
			? {
				'.github/workflows/prepare.yml': `\
name: Prepare release
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id:
        required: true
        type: string
jobs:
  prepare:
    runs-on: ubuntu-latest
    steps:
      - run: echo prepare`,
			}
			: {}),
		...options.files,
	};
	const rules = [
		packageVersionRule,
		decodeSync(versionFileSchema, pattern),
		changelogRule,
		...(options.dependencyEdit
			? [decodeSync(versionFileSchema, { path: 'package.json', format: 'json', key: ['dependencies', 'tool'] })]
			: []),
	];
	const configuration = decodeSync(configurationSchema, {
		streams: {
			main: options.workflow
				? { prepare: { strategy: 'managed', workflow: { file: 'prepare.yml' } } }
				: {},
		},
	});
	const snapshot = { repository, sha, files, paths: [...Object.keys(files), ...options.paths ?? []] };
	return Effect.gen(function*() {
		const ready = yield* requireReady({
			...repository,
			access: { kind: 'active' },
			sha,
			configuration,
			presetShas: {},
			inventory: discover(snapshot, ['workflow']),
			diagnostics: [],
			updatedAt: 0,
		});
		const plan = yield* planVersionFiles(snapshot, '1.1.0', rules);
		const execution = yield* createReleasePreparation(ready, defaultStreamName, plan);
		return { plan, execution };
	});
}

test('one pnpm package with only version metadata edits gets a managed version PR without a workflow', async () => {
	const { plan, execution } = await Effect.runPromise(pnpmVersionPreparation());
	expect(plan.requiresPreparation).toBe(false);
	expect(plan.lockfiles).toEqual(['pnpm-lock.yaml']);
	expect(plan.edits.map(edit => edit.path)).toEqual(['package.json', 'README.md', 'CHANGELOG.md']);
	expect(execution.preparation?._tag).toBe('Managed');
	expect(execution.preparation?.plan).toEqual(plan);
});

test('pnpm workspace metadata does not force preparation but a new dependency resolution does', async () => {
	const cases: NonNullable<Parameters<typeof pnpmVersionPreparation>[0]>[] = [
		{ files: { 'pnpm-workspace.yaml': 'packages: [packages/*]\n' } },
		{ paths: ['packages/member/package.json'] },
	];
	for (const options of cases) {
		const { plan } = await Effect.runPromise(pnpmVersionPreparation(options));
		expect(plan.requiresPreparation).toBe(false);
	}
	for (const options of [
		{ paths: ['.pnpmfile.cjs'] },
		{ paths: ['.npmrc'] },
		{ files: { 'pnpm-workspace.yaml': 'pnpmfile: ./hooks.cjs\n' } },
		{ files: { 'pnpm-workspace.yaml': 'globalPnpmfile: ./hooks.cjs\n' } },
	]) {
		const managed = await Effect.runPromise(pnpmVersionPreparation(options).pipe(Effect.result));
		expect(Result.isFailure(managed) && managed.failure.message).toMatch(/Dependency changes need new resolutions/);
		const { plan } = await Effect.runPromise(pnpmVersionPreparation({ ...options, workflow: true }));
		expect(plan.requiresPreparation).toBe(true);
	}
	const result = await Effect.runPromise(pnpmVersionPreparation({ dependencyEdit: true }).pipe(Effect.result));
	expect(Result.isFailure(result) && result.failure.message).toMatch(/Dependency changes need new resolutions/);
	const { plan, execution } = await Effect.runPromise(
		pnpmVersionPreparation({ dependencyEdit: true, workflow: true }),
	);
	expect(plan.requiresPreparation).toBe(true);
	expect(execution.preparation?._tag).toBe('Delegated');
	expect(execution.preparation?.plan).toEqual(plan);
});

test('adversarial version patterns finish within an externally enforced deadline', () => {
	const child = Bun.spawnSync([
		process.execPath,
		'-e',
		`\

\t\timport { re2Pattern, textVersionPattern } from './packages/domain/src/version-files.ts';
\t\timport { Result, Schema } from 'effect';
\t\tfor (const expression of ['(?<version>(a+)+)$', '(?<version>(a|aa)+)$']) {
\t\t\tconst compiled = textVersionPattern(Schema.decodeUnknownSync(re2Pattern)(expression));
\t\t\tif (Result.isFailure(compiled)) throw new Error('Expected supported pattern');
\t\t\tif (compiled.success.test('a'.repeat(100_000) + '!')) throw new Error('Unexpected match');
\t\t}
\t`,
	], { cwd: new URL('../..', import.meta.url).pathname, timeout: 5000, killSignal: 'SIGKILL' });
	expect(child.exitedDueToTimeout).not.toBe(true);
	expect({ code: child.exitCode, error: child.stderr.toString() }).toEqual({ code: 0, error: '' });
});

test('pattern replacement preserves UTF-16 offsets around astral Unicode characters', async () => {
	const source = `\
😀 version="1.0.0" 🦀
𐐀 version="1.0.0"`;
	const { result, content } = await update(source, [pattern]);
	expect(Result.isSuccess(result)).toBe(true);
	expect(content).toBe(`\
😀 version="1.1.0" 🦀
𐐀 version="1.1.0"`);
});

async function update(original: string, rules: unknown[], current = original) {
	const files = { 'README.md': current };
	const result = await Effect.runPromise(
		applyVersionFiles(
			snapshotOf({ 'README.md': original }),
			files,
			rules.map(rule => decodeSync(versionFileSchema, rule)),
			{ release: '1.1.0' },
		).pipe(Effect.result),
	);
	return { result, content: files['README.md'] };
}

test('YAML version fields distinguish property names from typed keys and array indexes', async () => {
	const source = '"1": ["1.0.0"]\n1: ["2.0.0"]\n';
	const rule = { format: 'yaml' as const, path: 'README.md', key: ['1', 0] };
	const reader = versionReader(source);
	expect(await Effect.runPromise(reader.read(rule))).toBe('1.0.0');
	const { content, result } = await update(source, [rule]);
	expect(Result.isSuccess(result)).toBe(true);
	expect(content).toBe('"1": ["1.1.0"]\n1: ["2.0.0"]\n');
	for (const key of [['1', '0'], [1, 0]]) {
		expect((await Effect.runPromise(Effect.flip(reader.read({ ...rule, key })))).message).toContain('missing');
	}
});

test.each(['json', 'yaml'] as const)('duplicate %s fields are not readable or editable', async format => {
	const source = '{\n  "version": "private",\n  "version": "1.0.0"\n}';
	const rule = { format, path: 'README.md', key: ['version'] };
	const failure = await Effect.runPromise(Effect.flip(versionReader(source).read(rule)));
	expect(failure.message).toContain('line 3, column 3');
	expect(failure.message).toContain('DUPLICATE_KEY');
	expect(failure.message).not.toContain('private');
	expect(failure.cause).toMatchObject({ code: 'DUPLICATE_KEY' });
	const { result, content } = await update(source, [rule]);
	expect(Result.isFailure(result)).toBe(true);
	expect(content).toBe(source);
});

test('a YAML-compatible document still needs strict JSON syntax for a JSON selector', async () => {
	const reader = versionReader('version: 1.0.0\n');
	const selector = { path: 'README.md', key: ['version'] };
	expect(await Effect.runPromise(reader.read({ ...selector, format: 'yaml' }))).toBe('1.0.0');
	const failure = await Effect.runPromise(Effect.flip(reader.read({ ...selector, format: 'json' })));
	expect(failure.message).toContain('Invalid JSON');
	expect(failure.cause).toBeDefined();
});

test('a text read can stop at the second match while edits validate the entire file', async () => {
	const source = 'version="1" version="2" version="unfinished';
	const rule = { ...literal, format: 'text' as const };
	const failure = await Effect.runPromise(Effect.flip(versionReader(source).read(rule)));
	expect(failure.message).toContain('exactly one');
	const { result, content } = await update(source, [rule]);
	expect(Result.isFailure(result) && result.failure.message).toContain('suffix is missing');
	expect(content).toBe(source);
});

test('TOML versions can select a quoted key inside an array of tables', async () => {
	const path = 'versions.toml';
	const before = `\
[[build]]
"tool.version" = "0.9.0"
[[build]]
"tool.version" = "1.0.0" # publish
`;
	const rule = decodeSync(versionFileSchema, { path, format: 'toml', key: ['build', 1, 'tool.version'] });
	const snapshot = snapshotOf({ [path]: before });
	const plan = await Effect.runPromise(planVersionFiles(snapshot, '1.1.0', [rule]));
	expect(plan.edits).toEqual([{ path, before, after: before.replace('1.0.0', '1.1.0') }]);
});

test('version templates write SemVer components independently in parser metadata', async () => {
	const path = 'src/parser.c';
	const before = `\
    .abi_version = 15,
    .metadata = {
      .major_version = 1,
      .minor_version = 9,
      .patch_version = 12,
    },
`;
	const rules = ['major', 'minor', 'patch'].map(component =>
		decodeSync(versionFileSchema, {
			path,
			format: 'text',
			pattern: `^ *\\.${component}_version = (?<version>[0-9]+),`,
			template: `{${component}}`,
		})
	);
	const after = before.replace('.major_version = 1', '.major_version = 2')
		.replace('.minor_version = 9', '.minor_version = 10')
		.replace('.patch_version = 12', '.patch_version = 3');
	const plan = await Effect.runPromise(planVersionFiles(snapshotOf({ [path]: before }), '2.10.3-rc.1+build.2', rules));
	expect(plan.edits).toEqual([{ path, before, after }]);
	const prepared = await Effect.runPromise(
		planVersionFiles(snapshotOf({ [path]: after }), '2.10.3-rc.1+build.2', rules),
	);
	expect(prepared.edits).toEqual([]);
});

test('version templates share component expansion across structured and literal text rules', async () => {
	const files = {
		'version.json': '{"version":"old"}',
		'version.yaml': 'version: "old"\n',
		'version.toml': 'version = "old"\n',
		'VERSION': 'version="old"\n',
	};
	const template = 'v{major}.{minor}.{patch}:{version}';
	const rules = [
		...(['json', 'yaml', 'toml'] as const).map(format =>
			decodeSync(versionFileSchema, { path: `version.${format}`, format, key: ['version'], template })
		),
		decodeSync(versionFileSchema, { ...literal, path: 'VERSION', template }),
	];
	const plan = await Effect.runPromise(planVersionFiles(snapshotOf(files), '0.12.0-rc.1+build.2', rules));
	expect(Object.fromEntries(plan.edits.map(edit => [edit.path, edit.after]))).toEqual(
		Object.fromEntries(
			Object.entries(files).map(([path, value]) => [path, value.replace('old', 'v0.12.0:0.12.0-rc.1+build.2')]),
		),
	);
});

test('one literal text rule updates every selected version and preserves surrounding text', async () => {
	const original = `\
Current version="1.0.0".\r
Install version="1.0.0"; dependency="9.0.0".\r
`;
	const { result, content } = await update(original, [literal]);
	expect(Result.isSuccess(result)).toBe(true);
	expect(content).toBe(`\
Current version="1.1.0".\r
Install version="1.1.0"; dependency="9.0.0".\r
`);
});

test('a pattern updates version captures across varied README formatting', async () => {
	const original = `\
\`\`\`toml
fujo = "1.0.0"
fujo     = '1.0.0' # aligned example
fujo={ default-features = false, version = "1.0.0" }
fujo = { version = "1.0.0", default-features = false }
other = "7.0.0"
\`\`\``;
	const rule = {
		path: 'README.md',
		format: 'text',
		pattern: '^fujo[ \\t]*=[ \\t]*(?:\\{[^\\n}]*?\\bversion[ \\t]*=[ \\t]*)?["\'](?<version>[^"\'\\n]+)["\']',
	};
	const { result, content } = await update(original, [rule]);
	expect(Result.isSuccess(result)).toBe(true);
	expect(content).toBe(original.replaceAll('1.0.0', '1.1.0'));
});

test('patterns select repeated versions in plain prose without dependency syntax', async () => {
	const original = `\
Current release: v1.0.0
Download tool-v1.0.0.tar.gz
Dependency 8.0.0
`;
	const { result, content } = await update(original, [{
		path: 'README.md',
		format: 'text',
		pattern: '(?:release: v|tool-v)(?<version>\\d+\\.\\d+\\.\\d+)',
	}]);
	expect(Result.isSuccess(result)).toBe(true);
	expect(content).toBe(`\
Current release: v1.1.0
Download tool-v1.1.0.tar.gz
Dependency 8.0.0
`);
});

for (const rule of [literal, pattern]) {
	const kind = 'pattern' in rule ? 'pattern' : 'literal';
	const old = 'version="1.0.0"\n', next = 'version="1.1.0"\n';
	const original = old.repeat(2);

	test(`${kind} rules reject conflicts, changed counts and missing matches without editing`, async () => {
		const missing = 'No version here.\n';
		for (
			const [before, current] of [
				[original, next + 'version="2.0.0"\n'],
				[original, old],
				[original, old.repeat(3)],
				[missing, missing],
			] as const
		) {
			const { result, content } = await update(before, [rule], current);
			expect(Result.isFailure(result) && result.failure.problem.code).toBe('precondition');
			expect(content).toBe(current);
		}
	});

	test(`${kind} rules compose old and already updated occurrences`, async () => {
		const { result, content } = await update(original, [rule], old + next);
		expect(Result.isSuccess(result)).toBe(true);
		expect(content).toBe(next.repeat(2));
	});

	test(`${kind} replacements treat dollar expressions literally`, async () => {
		const { result, content } = await update(original, [{ ...rule, template: '{version}-$&-$$-$1' }]);
		expect(Result.isSuccess(result)).toBe(true);
		expect(content).toBe('version="1.1.0-$&-$$-$1"\n'.repeat(2));
	});

	test(`${kind} rules reject duplicate selectors`, async () => {
		const { result } = await update(old, [rule, rule]);
		expect(Result.isFailure(result) && result.failure.message).toContain('Duplicate version field');
	});
}

test('literal rules reject a missing suffix in any occurrence without changing the file', async () => {
	for (const original of [
		`\
version="1.0.0"
version="unfinished`,
		`\
version="1.0.0
version="1.0.0"
`,
	]) {
		const { result, content } = await update(original, [literal]);
		expect(Result.isFailure(result) && result.failure.problem.code).toBe('precondition');
		expect(content).toBe(original);
	}
});

test('patterns reject missing, empty, unmatched and overlapping version captures', async () => {
	for (
		const [source, expression] of [
			['1.0.0', '1\\.0\\.0'],
			['version=', 'version=(?<version>)'],
			['other', '(?<version>1\\.0\\.0)?other'],
		] as const
	) {
		const { result, content } = await update(source, [{ path: 'README.md', format: 'text', pattern: expression }]);
		expect(Result.isFailure(result) && result.failure.problem.code).toBe('precondition');
		expect(content).toBe(source);
	}
});

test('configuration rejects invalid regex syntax and mixed text selectors', () => {
	for (const rule of [
		{ ...pattern, pattern: '(' },
		{ ...pattern, pattern: '' },
		{ ...pattern, pattern: '(?=(?<version>aa))' },
		{ ...pattern, pattern: '(?<version>a)\\1' },
		{ ...pattern, pattern: 'a'.repeat(4097) },
		{ ...literal, pattern: pattern.pattern },
	]) expect(safeDecode(versionFileSchema, rule).success).toBe(false);
});

function patternEdit(expression: string) {
	const original = `\
version="1.0.0"
version="1.0.0"
`;
	const files = { 'README.md': original };
	const effect = applyVersionFiles(
		snapshotOf({ ...files }),
		files,
		[{ path: 'README.md', format: 'text', pattern: decodeSync(re2Pattern, expression), template: '{version}' }],
		{ release: '1.1.0' },
	);
	return { effect, files, original };
}

test('an invalid regex is refused as an RE2 pattern before any rule can apply it', () => {
	const parsed = safeDecode(re2Pattern, '(');
	expect(parsed.success).toBe(false);
	expect(parsed.success ? '' : parsed.error.message).toContain('Expected an RE2-compatible regular expression: ');
});

test('unexpected scanner exceptions remain defects and leave the file unchanged', () => {
	for (const bug of [new Error('scanner defect'), new SyntaxError('unexpected scanner syntax failure')]) {
		const { effect, files, original } = patternEdit(pattern.pattern);
		const scanner = spyOn(RE2.prototype, 'exec').mockImplementation(() => {
			throw bug;
		});
		let exit: Exit.Exit<unknown, unknown>;
		try {
			exit = Effect.runSyncExit(effect);
		} finally {
			scanner.mockRestore();
		}
		expect(Exit.isFailure(exit) && Cause.hasDies(exit.cause)).toBe(true);
		expect(Exit.isFailure(exit) && Cause.squash(exit.cause)).toBe(bug);
		expect(files['README.md']).toBe(original);
	}
});

test('pattern replacement edits only the named capture when the same version appears earlier in the match', async () => {
	const source = '😀 1.0.0 -> 1.0.0';
	const { result, content } = await update(source, [{ ...pattern, pattern: '1\\.0\\.0 -> (?<version>1\\.0\\.0)' }]);
	expect(Result.isSuccess(result)).toBe(true);
	expect(content).toBe('😀 1.0.0 -> 1.1.0');
});

test('a partial Cargo.lock text rule cannot leave a private workspace member behind', async () => {
	const files = {
		'Cargo.toml': `\
[workspace]
members = ["public", "private", "other"]
[workspace.package]
version = "1.0.0"
`,
		'public/Cargo.toml': `\
[package]
name = "widget"
version.workspace = true
`,
		'private/Cargo.toml': `\
[package]
name = "session"
version.workspace = true
publish = false
`,
		'other/Cargo.toml': `\
[package]
name = "other"
version = "1.0.0"
`,
		'Cargo.lock': `\
version = 4
[[package]]
name = "widget"
version = "1.0.0"
[[package]]
name = "session"
version = "1.0.0"
[[package]]
name = "other"
version = "1.0.0"
[[package]]
name = "remote"
version = "1.0.0"
source = "registry+https://example.org"
`,
	};
	const snapshot = snapshotOf(files);
	const version = decodeSync(versionFileSchema, {
		path: 'Cargo.toml',
		format: 'toml',
		key: ['workspace', 'package', 'version'],
	});
	const rule = (name: string) =>
		decodeSync(versionFileSchema, {
			path: 'Cargo.lock',
			format: 'text',
			prefix: `\
name = "${name}"
version = "`,
			suffix: '"',
		});
	const plan = await Effect.runPromise(planVersionFiles(snapshot, '1.1.0', [version, rule('widget')]));
	expect(plan.edits.filter(edit => edit.path === 'Cargo.lock').map(edit => edit.after)).toEqual([
		files['Cargo.lock'].replace('1.0.0', '1.1.0').replace('1.0.0', '1.1.0'),
	]);
	expect(plan.requiresPreparation).toBe(false);
	expect(plan.diagnostics.join(' ')).toContain('session');
	const conflict = await Effect.runPromise(
		planVersionFiles(snapshot, '1.1.0', [version, rule('remote')]).pipe(Effect.result),
	);
	expect(Result.isFailure(conflict)).toBe(true);
});

test.each([
	`\
[patch.crates-io]
helper = { path = "vendor/helper" }`,
	`\
[replace]
"helper:1.0.0" = { path = "vendor/helper" }`,
])(
	'Cargo can bump a project with an unchanged override and delegate changes to the override itself (%s)',
	async override => {
		const files = {
			'Cargo.toml': `\
[package]
name = "app"
version = "1.0.0"
[dependencies]
helper = "1"
` + override + '\n',
			'vendor/helper/Cargo.toml': `\
[package]
name = "helper"
version = "1.0.0"
`,
			'Cargo.lock': `\
version = 4
[[package]]
name = "app"
version = "1.0.0"
dependencies = ["helper"]
[[package]]
name = "helper"
version = "1.0.0"
`,
		};
		const snapshot = snapshotOf(files);
		const rule = (path: string) => decodeSync(versionFileSchema, { path, format: 'toml', key: ['package', 'version'] });
		const direct = await Effect.runPromise(planVersionFiles(snapshot, '1.1.0', [rule('Cargo.toml')]));
		expect(direct.requiresPreparation).toBe(false);
		expect(direct.edits.find(edit => edit.path === 'Cargo.lock')?.after).toBe(
			files['Cargo.lock'].replace('1.0.0', '1.1.0'),
		);
		const delegated = await Effect.runPromise(planVersionFiles(snapshot, '2.0.0', [rule('vendor/helper/Cargo.toml')]));
		expect(delegated.requiresPreparation).toBe(true);
		expect(delegated.edits.map(edit => edit.path)).toEqual(['vendor/helper/Cargo.toml']);
	},
);

test('a large version file survives managed preview, storage, and a pending Git push', async () => {
	const path = 'src/parser.c';
	const before = '\uFEFF/* 🐝 */\n'.repeat(100_000) + '  .minor_version = 9,\n';
	const after = before.replace('9,', '10,');
	const root = snapshotOf({ [path]: before });
	const rules = [
		decodeSync(versionFileSchema, {
			path,
			format: 'text',
			pattern: '^ *\\.minor_version = (?<version>[0-9]+),',
			template: '{minor}',
		}),
	];
	const ready = await Effect.runPromise(
		requireReady({
			...root.repository,
			sha: root.sha,
			configuration: decodeSync(configurationSchema, { streams: { main: { versionFiles: rules } } }),
			inventory: discover(root, ['workflow']),
			access: { kind: 'active' },
			presetShas: {},
			diagnostics: [],
			updatedAt: 0,
		}),
	);
	const plan = await Effect.runPromise(planVersionFiles(root, '1.10.0', rules));
	const preview = plan.edits.map(reviewEdit);
	expect(preview[0]?.before).toContain('.minor_version = 9');
	expect(preview[0]?.after).toContain('.minor_version = 10');
	expect(JSON.stringify(preview).length).toBeLessThan(1024);
	const execution = await Effect.runPromise(createReleasePreparation(ready, defaultStreamName, plan));
	const packed = { author: 'bot <bot@example.com> 123 +0000', message: 'Version' };
	const checkpoint = preparationCheckpoint(execution, 'c'.repeat(40), packed);
	const stored = JSON.stringify(encodeSync(executionSchema, checkpoint));
	expect(stored.length).toBeLessThan(8192);
	const recovered = decodeExecutionV1(JSON.parse(stored));
	const prep = recovered.preparation;
	if (prep?._tag !== 'Managed') throw new Error('Expected managed preparation');
	expect(prep.byteExact).toBe(true);
	expect(prep.packed).toEqual(packed);
	const signed = preparationCheckpoint(recovered, 'd'.repeat(40)).preparation;
	if (signed?._tag !== 'Managed') throw new Error('Expected replacement checkpoint');
	expect(signed.packed).toBeUndefined();
	expect(preparationRequest(recovered, signed, root, { ...signed, edits: signed.plan.edits })._tag).toBe(
		'ResumePullRequest',
	);
	expect(preparationRequest(recovered, prep, root, { ...prep, edits: prep.plan.edits })._tag).toBe('OpenPullRequest');
	expect(await Effect.runPromise(planIdentity(prep.plan, ready))).toBe(
		await Effect.runPromise(planIdentity(plan, ready)),
	);
	const [edit] = prep.plan.edits;
	if (!edit?.splice) throw new Error('Missing splice');
	expect(expandEdit(edit, before).after === after).toBe(true);
	expect(matchesOutput(edit, after)).toBe(true);
	expect(matchesOutput(edit, before)).toBe(false);
	expect(() => expandEdit(edit, before + ' ')).toThrow('changed since planning');
	const splice = edit.splice;
	expect(() => expandEdit({ ...edit, splice: { ...splice, insert: '11' } }, before)).toThrow('output mismatch');
	const bucket = new TestPreparationBucket();
	const wide = { ...plan, edits: [{ path, before, after: 'start' + after + 'end' }] };
	const id = await Effect.runPromise(planIdentity(wide, ready));
	const review = await Effect.runPromise(reviewEdits(wide.edits));
	expect(JSON.stringify(review).length).toBeLessThan(4096);
	expect(review[0]?.splice?.artifact).toBeDefined();
	expect(review[0]?.after.startsWith('start')).toBe(true);
	expect(review[0]?.after.endsWith('end')).toBe(true);
	const managed = await Effect.runPromise(
		createReleasePreparation(
			ready,
			defaultStreamName,
			wide,
			undefined,
			executionId => preparationArtifacts(bucket, ready.id, executionId).put,
		),
	);
	const saved = managed.preparation?.plan;
	if (!saved) throw new Error('Missing saved plan');
	expect(saved.edits[0]?.splice).toEqual(review[0]?.splice);
	expect(bucket.objects.size).toBe(1);
	expect(await Effect.runPromise(planIdentity(saved, ready))).toBe(id);
});

test('compact edits retain complete UTF-8 characters and bound widely separated changes', async () => {
	const prefix = 'x'.repeat(32768);
	const before = prefix + 'é界', after = prefix + 'ê界';
	const edit = compactEdit({ path: 'VERSION', before, after });
	expect(edit.splice?.insert).toBe('ê');
	expect(expandEdit(edit, before).after).toBe(after);
	const middle = 'a'.repeat(524288);
	const changes = [{ path: 'VERSION', before: 'a' + middle + 'a', after: 'b' + middle + 'b' }];
	const bucket = new TestPreparationBucket();
	const store = preparationArtifacts(bucket, 123, 'execution');
	const frozen = await Effect.runPromise(freezeEdits(changes, undefined, store.put));
	expect(JSON.stringify(frozen).length).toBeLessThan(512);
	const artifact = frozen[0]?.splice?.artifact;
	if (!artifact) throw new Error('Expected an external replacement');
	expect((await Effect.runPromise(store.text(artifact))) === changes[0]?.after).toBe(true);
});

test('large-file budget counts final bytes once per path, including unchanged snapshot files', async () => {
	const mib = 1_048_576;
	const before = 'version="1.0.0"'.padEnd(2 * mib);
	const root = snapshotOf({
		'README.md': before,
		'other/package.json': ' '.repeat(2 * mib),
		'CHANGELOG.md': 'é'.repeat(2 * mib),
		'inline.md': ' '.repeat(mib),
	});
	const rules = [decodeSync(versionFileSchema, literal)];
	const plan = await Effect.runPromise(planVersionFiles(root, '1.0.1', rules));
	expect(plan.edits).toHaveLength(1);
	const lock = compactEdit({ path: 'package-lock.json', before, after: before + 'x' });
	await expect(Effect.runPromise(freezeEdits([...plan.edits, lock], plan.largeFiles))).rejects.toThrow('8 MiB');
	await expect(Effect.runPromise(planVersionFiles(root, '1.0.10', rules))).rejects.toThrow('8 MiB');
	const edit = compactEdit({ path: '0', before, after: before + 'x' });
	const four = Array.from({ length: 4 }, (_, i) => ({ ...edit, path: String(i) }));
	await expect(Effect.runPromise(freezeEdits(four))).rejects.toThrow('8 MiB');
});

test('enforce the aggregate artifact budget even when every file is at the inline file limit', async () => {
	const edits = Array.from({ length: 9 }, (_, i) => ({ path: String(i), before: 'a', after: 'b'.repeat(1_048_576) }));
	await expect(Effect.runPromise(freezeEdits(edits))).rejects.toThrow('artifacts exceed 8 MiB');
});

test('only newly externalized edits reserve uploads when a digest is already planned', async () => {
	const edit = { path: 'a', before: 'old', after: 'z'.repeat(900_000) };
	const staged = await Effect.runPromise(stageEdits([edit]));
	const next = await Effect.runPromise(stageEdits([...staged.edits, { ...edit, path: 'b' }]));
	const artifact = staged.edits[0]?.splice?.artifact;
	if (!artifact) throw new Error('Missing planned artifact');
	expect(next.uploads).toMatchObject([{ path: 'b', artifact }]);
});

test('aggregate compaction keeps the actual version change in preview', async () => {
	const padding = 'x'.repeat(15000);
	const edits = Array.from({ length: 10 }, (_, index) => ({
		path: String(index),
		before: padding + '1.0.0' + padding,
		after: padding + '1.0.1' + padding,
	}));
	const review = await Effect.runPromise(reviewEdits(edits));
	const stored = await Effect.runPromise(stageEdits(edits));
	expect(review.map(edit => edit.splice)).toEqual(stored.edits.map(edit => edit.splice));
	for (const edit of review) {
		expect(edit.splice?.artifact).toBeDefined();
		expect(edit.before).toContain('1.0.0');
		expect(edit.after).toContain('1.0.1');
	}
});
