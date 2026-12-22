import { expect, test } from 'bun:test';
import { widgetConfiguration } from '@root/test/support/repositories.ts';
import { Effect } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import { compactEdit, digestText } from '@/domain/compact-edit.ts';
import { configurationSchema } from '@/domain/configuration/schema.ts';
import type { Inventory, Snapshot } from '@/domain/inventory.ts';
import type { RefState } from '@/domain/refs.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { dependenciesReady } from '@/release/domain/execution/execution.ts';
import { resolveInputs } from '@/release/domain/execution/outputs.ts';
import type { Execution, ReleasePlan, Stream } from '@/release/domain/execution/types.ts';
import {
	carriedReleasePlan,
	mayCarryReleaseFromEarlierRevision,
	releaseBeginning,
	releaseOpensVersionPullRequest,
	releasePlannerAtRevision,
	restartIncludesWholeReleaseStream,
	selectedPackagesForReleaseStream,
	stoppedReleaseOwningTag,
	taggedReleaseTarget,
	taggedRestartPlan,
} from '@/release/domain/planning/release-request.ts';
import {
	preparedFilesMatchingPlan,
	startingWorkflowFile,
	workflowRunReleaseStartRefusal,
} from '@/release/domain/planning/workflow-run-release-rules.ts';

const files: Record<string, string> = {
	'Cargo.toml': `\
[workspace]
members = ["a", "b"]
[workspace.package]
version = "1.2.0"
`,
	'a/Cargo.toml': `\
[package]
name = "a"
version.workspace = true
`,
	'b/Cargo.toml': `\
[package]
name = "b"
version.workspace = true
`,
	'version.json': '{ "version": "1.2.0" }\n',
};
const snapshot: Snapshot = {
	repository: { id: 1, name: 'octo/crates', defaultBranch: 'master' },
	sha: 'a'.repeat(40),
	files,
	paths: Object.keys(files),
};
const inventory: Inventory = discover(snapshot, ['cargo']);
const sourceSha = 's'.repeat(40);
const tag: RefState = { name: 'v1.2.0', oid: 'o'.repeat(40), commit: sourceSha };

function stream(changes: (raw: Record<string, unknown>) => void = () => {}): Stream {
	const raw = JSON.parse(widgetConfiguration());
	raw.managers = ['cargo'];
	raw.streams.main.packages = ['pkg:cargo/a', 'pkg:cargo/b'];
	raw.streams.main.mustPublish = [];
	raw.streams.main.release.workflow.publications = [];
	changes(raw.streams.main);
	const decoded = decodeSync(configurationSchema, raw).streams[defaultStreamName];
	if (!decoded) throw new Error('Expected the main stream');
	return decoded;
}

function stopped(fields: Record<string, unknown> = {}): Execution {
	return decodeExecutionV1({
		id: 'stopped',
		repositoryId: 1,
		repository: 'octo/crates',
		stream: 'main',
		version: '1.2.0',
		configurationSha: 'configuration',
		sourceSha,
		trigger: { kind: 'release', version: '1.2.0', sourceSha },
		configuration: decodeSync(configurationSchema, JSON.parse(widgetConfiguration())),
		publications: [],
		artifacts: [],
		operation: 'release',
		presetShas: {},
		dependencies: [],
		attempts: 1,
		createdAt: 1,
		updatedAt: 1,
		state: 'failed',
		...fields,
	});
}

test('a changelog correction keeps the declared artifact producer and its original SHA', async () => {
	const workflow = { file: 'publish.yml', ref: 'master', inputs: {}, required: true };
	const artifact = {
		id: 19,
		runId: 17,
		name: 'binary',
		digest: `sha256:${'a'.repeat(64)}`,
		expiresAt: '2026-02-01T00:00:00Z',
	};
	const producer = stopped({
		id: 'builder',
		operation: 'build',
		state: 'succeeded',
		runId: artifact.runId,
		artifacts: [artifact],
		workflow: { ...workflow, outputs: [{ id: artifact.name, kind: 'binary' }] },
	});
	const corrected = 'c'.repeat(40);
	const recipient = stopped({
		sourceSha: corrected,
		changelogCorrection: { base: 'b'.repeat(40), head: corrected },
		dependencies: [producer.id],
		workflow: { ...workflow, artifactInputs: [{ operation: producer.operation, output: artifact.name }] },
	});
	const now = Date.parse('2026-01-01T00:00:00Z');
	expect(dependenciesReady(recipient, [producer])).toBe(true);
	expect(await Effect.runPromise(resolveInputs(recipient, [producer], now))).toEqual([
		expect.objectContaining({ executionId: producer.id, artifact, sourceSha }),
	]);
	expect(dependenciesReady({ ...recipient, changelogCorrection: undefined }, [producer])).toBe(false);
	expect(await Effect.runPromise(Effect.flip(resolveInputs(recipient, [producer], Date.parse(artifact.expiresAt)))))
		.toHaveProperty('message', 'Output is unavailable: build/binary');
});

function plan(fields: Partial<ReleasePlan> = {}): ReleasePlan {
	return {
		_tag: 'Release',
		version: '1.3.0',
		sourceSha,
		edits: [],
		packages: [],
		diagnostics: [],
		requiresPreparation: false,
		...fields,
	};
}

const failure = <A>(effect: Effect.Effect<A, { message: string }>) =>
	Effect.runPromise(Effect.flip(effect)).then(error => error.message);

test('a release selects the stream packages unless it names packages inside the stream', async () => {
	expect(await Effect.runPromise(selectedPackagesForReleaseStream(stream(), inventory, undefined))).toEqual([
		'pkg:cargo/a',
		'pkg:cargo/b',
	]);
	expect(await Effect.runPromise(selectedPackagesForReleaseStream(stream(), inventory, ['pkg:cargo/a']))).toEqual([
		'pkg:cargo/a',
	]);
	const narrow = stream(main => {
		main.packages = ['pkg:cargo/a'];
	});
	expect(await failure(selectedPackagesForReleaseStream(narrow, inventory, ['pkg:cargo/b']))).toBe(
		'Package is outside this release stream',
	);
	const independent = stream(main => {
		delete main.packages;
		main.versionScope = 'per-package';
	});
	expect(await failure(selectedPackagesForReleaseStream(independent, inventory, undefined))).toBe(
		'Select packages for an independent release',
	);
});

test('a tagged stream releases the next version after its latest tag or restarts it when forced', async () => {
	const tags = [tag, { ...tag, name: 'v1.1.0' }];
	expect(await Effect.runPromise(taggedReleaseTarget(tags, 'v', { bump: 'minor' }, false))).toEqual({
		kind: 'release-version',
		version: '1.3.0',
	});
	expect(await Effect.runPromise(taggedReleaseTarget(tags, 'v', { version: '1.2.0' }, true))).toEqual({
		kind: 'restart-tagged-release',
		version: '1.2.0',
		tag,
	});
	expect(await failure(taggedReleaseTarget(tags, 'v', { version: '1.2.0' }, false))).toBe(
		'Target version must be newer',
	);
	expect(await Effect.runPromise(taggedReleaseTarget([], 'v', { version: '1.0.0' }, false))).toEqual({
		kind: 'release-version',
		version: '1.0.0',
	});
	expect(await failure(taggedReleaseTarget([], 'v', { bump: 'patch' }, false))).toBe(
		'Select an explicit version for the first release',
	);
});

test('a forced restart needs the whole stream and exactly one stopped release on the tagged commit', () => {
	expect(restartIncludesWholeReleaseStream(stream(), inventory, undefined)).toBe(true);
	expect(restartIncludesWholeReleaseStream(stream(), inventory, ['pkg:cargo/a'])).toBe(false);
	const failed = stopped();
	expect(stoppedReleaseOwningTag([failed], '1.2.0', tag)?.id).toBe<string | undefined>('stopped');
	expect(stoppedReleaseOwningTag([stopped({ state: 'cancelled' })], '1.2.0', tag)?.id).toBe<string | undefined>(
		'stopped',
	);
	expect(stoppedReleaseOwningTag([failed, stopped({ id: 'other' })], '1.2.0', tag)).toBeUndefined();
	expect(stoppedReleaseOwningTag([stopped({ state: 'ready' })], '1.2.0', tag)).toBeUndefined();
	expect(stoppedReleaseOwningTag([failed], '1.2.0', { ...tag, commit: 'c'.repeat(40) })).toBeUndefined();
	const corrected = { ...tag, commit: 'c'.repeat(40) };
	const correctedRelease = stopped({ sourceSha: corrected.commit });
	expect(stoppedReleaseOwningTag([correctedRelease], '1.2.0', corrected)).toBeUndefined();
	const reconciled = { ...correctedRelease, changelogCorrection: { base: sourceSha, head: corrected.commit } };
	expect(stoppedReleaseOwningTag([reconciled], '1.2.0', corrected)?.id).toBe(failed.id);
	expect(stoppedReleaseOwningTag([failed], '1.1.0', tag)).toBeUndefined();
	const restart = taggedRestartPlan(failed, '1.2.0', inventory, undefined);
	expect([restart.version, restart.sourceSha, restart.edits, restart.requiresPreparation, restart.diagnostics])
		.toEqual(['1.2.0', sourceSha, [], false, ['Restart stopped release stopped on its original commit']]);
	expect(restart.packages.map(pkg => pkg.name)).toEqual(['a', 'b']);
});

test('a release plans manifests, then configured version files, then hands preparation to the workflow', async () => {
	const managed = await Effect.runPromise(
		releasePlannerAtRevision(stream(), inventory, '1.3.0', undefined, undefined)(snapshot),
	);
	expect(managed.edits.map(edit => edit.path)).toContain('Cargo.toml');
	const versionFiles = stream(main => {
		main.versionFiles = [{ path: 'version.json', format: 'json', key: ['version'] }];
	});
	const filesOnly = await Effect.runPromise(
		releasePlannerAtRevision(versionFiles, { ...inventory, packages: [] }, '1.3.0', undefined, undefined)(snapshot),
	);
	expect(filesOnly.edits.map(edit => edit.path)).toEqual(['version.json']);
	const delegated = stream(main => {
		main.prepare = { strategy: 'workflow', workflow: { file: 'prepare.yml' } };
	});
	const handed = await Effect.runPromise(
		releasePlannerAtRevision(delegated, inventory, '1.3.0', undefined, undefined)(snapshot),
	);
	expect([handed.edits, handed.requiresPreparation]).toEqual([[], true]);
});

test('an earlier version-file edit with an unread lock leaves the current release usable', async () => {
	const streamWithFile = stream(main => {
		main.versionFiles = [{ path: 'package.json', format: 'json', key: ['version'] }];
	});
	const planAt = releasePlannerAtRevision(
		streamWithFile,
		{ ...inventory, packages: [] },
		'1.3.0',
		undefined,
		undefined,
	);
	const revision = (sha: string, version: string): Snapshot => ({
		...snapshot,
		sha,
		files: { 'package.json': JSON.stringify({ name: 'widget', version }), 'package-lock.json': '' },
		paths: ['package.json', 'package-lock.json'],
		unreadLockfiles: ['package-lock.json'],
	});
	const current = await Effect.runPromise(planAt(revision('a'.repeat(40), '1.3.0')));
	const earlier = await Effect.runPromise(planAt(revision('b'.repeat(40), '1.2.0')));
	expect(mayCarryReleaseFromEarlierRevision(streamWithFile, current)).toBe(true);
	expect(earlier.requiresPreparation).toBe(true);
	expect(carriedReleasePlan(current, earlier)).toBe(current);
});

test('a release without edits may carry an earlier revision that also needs no edits', () => {
	const head = plan();
	const edited = plan({ edits: [{ path: 'Cargo.toml', before: '', after: '' }] });
	expect(mayCarryReleaseFromEarlierRevision(stream(), head)).toBe(true);
	expect(mayCarryReleaseFromEarlierRevision(stream(), edited)).toBe(false);
	expect(mayCarryReleaseFromEarlierRevision(stream(), plan({ requiresPreparation: true }))).toBe(false);
	const tagged = stream(main => {
		main.versionSource = { kind: 'tags', prefix: 'v' };
	});
	expect(mayCarryReleaseFromEarlierRevision(tagged, head)).toBe(false);
	const earlier = plan({ sourceSha: 'e'.repeat(40) });
	expect(carriedReleasePlan(head, earlier)).toBe(earlier);
	expect(carriedReleasePlan(head, { ...earlier, requiresPreparation: true })).toBe(head);
});

test('a version PR opens for edits unless the stream bumps by commit or a workflow prepares it', () => {
	const edited = plan({ edits: [{ path: 'Cargo.toml', before: '', after: '' }] });
	expect(releaseOpensVersionPullRequest(stream(), edited)).toBe(true);
	expect(releaseOpensVersionPullRequest(stream(), plan({ requiresPreparation: true }))).toBe(true);
	expect(releaseOpensVersionPullRequest(stream(), plan())).toBe(false);
	const commit = stream(main => {
		main.prepare = { strategy: 'managed', bump: 'commit' };
	});
	expect(releaseOpensVersionPullRequest(commit, edited)).toBe(false);
	const delegated = stream(main => {
		main.prepare = { strategy: 'workflow', workflow: { file: 'prepare.yml' } };
	});
	expect(releaseOpensVersionPullRequest(delegated, edited)).toBe(false);
});

test('a release begins by restarting, releasing, or preparing through Beepboop or the workflow', () => {
	const restart = stopped();
	const started = { via: 'cli' as const, actor: { kind: 'admin' as const, subject: 'admin' }, force: true as const };
	expect(releaseBeginning(stream(), plan(), restart, started)).toEqual({
		kind: 'restart-stopped-release',
		restart,
		started,
	});
	expect(releaseBeginning(stream(), plan(), restart, { via: 'cli', actor: { kind: 'admin', subject: 'admin' } }))
		.toEqual({
			kind: 'release-without-preparation',
		});
	const edited = plan({ edits: [{ path: 'Cargo.toml', before: '', after: '' }] });
	expect(releaseBeginning(stream(), edited, undefined, undefined)).toEqual({ kind: 'managed-preparation' });
	const delegated = stream(main => {
		main.prepare = { strategy: 'workflow', workflow: { file: 'prepare.yml' } };
	});
	expect(releaseBeginning(delegated, edited, undefined, undefined)).toEqual({ kind: 'delegated-preparation' });
});

test('only the configured workflow_dispatch run on the default branch starts a release', () => {
	const run = {
		event: 'workflow_dispatch',
		ref: 'refs/heads/master',
		repository: 'octo/crates',
		workflowRef: 'octo/crates/.github/workflows/start-release.yml@refs/heads/master',
	};
	const startable = stream(main => {
		main.startFrom = [{ via: 'action', workflow: 'start-release.yml' }];
	});
	expect(startingWorkflowFile(run, 'master')).toBe('start-release.yml');
	expect(
		startingWorkflowFile({ ...run, workflowRef: 'other/repo/.github/workflows/x.yml@refs/heads/master' }, 'master'),
	)
		.toBeUndefined();
	expect(workflowRunReleaseStartRefusal(run, 'master', defaultStreamName, startable)).toBeUndefined();
	expect(workflowRunReleaseStartRefusal({ ...run, event: 'push' }, 'master', defaultStreamName, startable)).toBe(
		'A release starts only from a workflow_dispatch run',
	);
	expect(workflowRunReleaseStartRefusal({ ...run, ref: 'refs/heads/dev' }, 'master', defaultStreamName, startable))
		.toBe(
			'Start the release from master',
		);
	expect(workflowRunReleaseStartRefusal(run, 'master', defaultStreamName, stream())).toBe(
		'start-release.yml cannot start releases of main',
	);
	expect(workflowRunReleaseStartRefusal(run, 'master', defaultStreamName, undefined)).toBe(
		'start-release.yml cannot start releases of main',
	);
});

test('prepared files must match the reviewed plan and carry every lockfile', async () => {
	const reviewed = plan({ edits: [{ path: 'Cargo.toml', before: 'old', after: 'new' }] });
	const manifest = { path: 'Cargo.toml', after: 'new' };
	const lock = { path: 'Cargo.lock', after: 'lock' };
	expect(await Effect.runPromise(preparedFilesMatchingPlan(reviewed, [manifest, lock], ['Cargo.toml', 'Cargo.lock'])))
		.toEqual([...reviewed.edits, lock]);
	expect(await failure(preparedFilesMatchingPlan(reviewed, [manifest, manifest], ['Cargo.toml']))).toBe(
		'Duplicate prepared path',
	);
	expect(await failure(preparedFilesMatchingPlan(reviewed, [manifest], ['Cargo.toml', 'Cargo.lock']))).toBe(
		'Prepared release is missing a lockfile',
	);
	expect(await failure(preparedFilesMatchingPlan(reviewed, [manifest, { path: 'x', after: '' }], ['Cargo.toml'])))
		.toBe('Prepared file is outside the release plan');
	expect(await failure(preparedFilesMatchingPlan(reviewed, [{ ...manifest, after: 'other' }], ['Cargo.toml']))).toBe(
		'Prepared manifest differs from the reviewed plan',
	);
	expect(await failure(preparedFilesMatchingPlan(reviewed, [], ['Cargo.toml']))).toBe(
		'Prepared release is missing a planned edit',
	);
	expect(await Effect.runPromise(preparedFilesMatchingPlan(plan(), [], ['Cargo.toml']))).toEqual([]);
});

test('legacy delegated edits restore a proven BOM only on the source side', async () => {
	const path = 'VERSION';
	const edit = { path, before: '1.0.0', after: '1.0.1' };
	const reviewed = plan({ edits: [edit] });
	const before = '\uFEFF1.0.0';
	const sources = new Map([[path, digestText(before)]]);
	const proposal = [{ path, after: edit.after }];
	expect(await Effect.runPromise(preparedFilesMatchingPlan(reviewed, proposal, [path], sources)))
		.toEqual([{ ...edit, before }]);
	expect(await Effect.runPromise(preparedFilesMatchingPlan(reviewed, proposal, [path]))).toEqual([edit]);
	expect(await failure(preparedFilesMatchingPlan(reviewed, [{ path, after: 'other' }], [path], sources)))
		.toBe('Prepared manifest differs from the reviewed plan');
});

test('a prepared blob id can only confirm a reviewed compact edit', async () => {
	const path = 'src/parser.c';
	const before = '1.0.0\n' + 'x'.repeat(1_100_000);
	const after = before.replace('1.0.0', '1.1.0');
	const edit = { path, before, after };
	const compact = compactEdit(edit);
	const proposal = { path, oid: digestText(after) };
	for (const reviewed of [plan({ edits: [edit] }), plan({ edits: [compact] })]) {
		expect(await Effect.runPromise(preparedFilesMatchingPlan(reviewed, [proposal], [path]))).toEqual([compact]);
		for (const invalid of [{ path, after: '' }, { path, oid: digestText(before) }]) {
			expect(await failure(preparedFilesMatchingPlan(reviewed, [invalid], [path]))).toBe(
				'Prepared manifest differs from the reviewed plan',
			);
		}
	}
	const original = plan({ edits: [edit] });
	expect(await Effect.runPromise(preparedFilesMatchingPlan(original, [{ path, after }], [path]))).toEqual([compact]);
	for (const [reviewed, content] of [[original, before], [plan({ edits: [compact] }), after]] as const) {
		expect(await failure(preparedFilesMatchingPlan(reviewed, [{ path, after: content }], [path]))).toBe(
			'Prepared manifest differs from the reviewed plan',
		);
	}
	const lock = { path: 'Cargo.lock', oid: proposal.oid };
	expect(await failure(preparedFilesMatchingPlan(plan(), [lock], [lock.path]))).toBe(
		'Prepared lockfile requires content',
	);
});
