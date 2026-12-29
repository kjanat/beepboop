import { expect, test } from 'bun:test';
import { widgetConfiguration } from '@root/test/support/repositories.ts';
import { Effect } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import { configurationSchema } from '@/domain/configuration/schema.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import {
	delegatedPlan,
	releaseBeginning,
	releasePlannerAtRevision,
} from '@/release/domain/planning/release-request.ts';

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
};
const snapshot: Snapshot = {
	repository: { id: 1, name: 'octo/crates', defaultBranch: 'master' },
	sha: 'a'.repeat(40),
	files,
	paths: Object.keys(files),
};

function delegatedStream() {
	const raw = JSON.parse(widgetConfiguration());
	raw.streams.main.packages = ['pkg:cargo/a'];
	raw.streams.main.prepare = { strategy: 'workflow', workflow: { file: 'prepare.yml' } };
	const stream = decodeSync(configurationSchema, raw).streams[defaultStreamName];
	if (!stream) throw new Error('Expected the main stream');
	return stream;
}

function publishedAt(version: string) {
	const inventory = discover(snapshot, ['cargo']);
	inventory.packages = inventory.packages.map(pkg => ({
		...pkg,
		publicationStatus: 'published' as const,
		published: version,
	}));
	return inventory;
}

test('a carried version that managed editing cannot plan still dispatches its preparation workflow', async () => {
	const plan = await Effect.runPromise(
		delegatedPlan(snapshot, publishedAt('1.1.0'), delegatedStream(), '1.2.0', ['pkg:cargo/a']),
	);
	expect([plan.version, plan.sourceSha, plan.edits, plan.requiresPreparation]).toEqual([
		'1.2.0',
		snapshot.sha,
		[],
		true,
	]);
});

test('a carried version its registries already publish is refused, not prepared again', async () => {
	const released = await Effect.runPromise(Effect.flip(
		delegatedPlan(snapshot, publishedAt('1.2.0'), delegatedStream(), '1.2.0', ['pkg:cargo/a']),
	));
	expect(released.message).toBe('1.2.0 is already released');
	const older = await Effect.runPromise(Effect.flip(
		delegatedPlan(snapshot, publishedAt('1.3.0'), delegatedStream(), '1.2.0', ['pkg:cargo/a']),
	));
	expect(older.message).toBe('Target version must be newer');
});

test('managed Go releases skip only generated preparation without version file changes', async () => {
	const files = {
		'go.mod': `\
module github.com/octo/crates

go 1.26
`,
		VERSION: 'version=1.0.0\n',
	};
	const path = '.github/workflows/release.yml';
	const prefix = `\
jobs:
  release:
    if: \${{ inputs.beepboop_operation == 'release' }}
    steps:
      - run: echo release
  prepare:
    steps:
      - uses: actions/checkout@v7
      - uses: kjanat/beepboop/actions/begin@v1
      - uses: actions/checkout@v7
      - uses: kjanat/beepboop/actions/prepare@v1
`;
	const workflow = prefix + '        with: { mode: combined }\n';
	const split = prefix + `\
        with: { mode: apply }
      - uses: kjanat/beepboop/actions/prepare@v1
        with: { mode: submit }
`;
	const revision = { ...snapshot, files: { ...files, [path]: workflow }, paths: [...Object.keys(files), path] };
	const inventory = discover(revision, ['go']);
	const raw = JSON.parse(widgetConfiguration());
	raw.streams.main.packages = ['pkg:golang/github.com/octo/crates'];
	raw.streams.main.versionSource = { kind: 'tags', prefix: 'v' };
	raw.streams.main.prepare = { strategy: 'managed', workflow: { file: 'release.yml', setup: { job: 'prepare' } } };
	const stream = decodeSync(configurationSchema, raw).streams[defaultStreamName];
	if (!stream) throw new Error('Expected the main stream');
	for (const generated of [workflow, split]) {
		const plan = await Effect.runPromise(
			releasePlannerAtRevision(stream, inventory, '1.1.0', stream.packages, 'v')({
				...revision,
				files: { ...files, [path]: generated },
			}),
		);
		expect(releaseBeginning(stream, plan, undefined, undefined).kind).toBe('release-without-preparation');
	}
	const checked = { ...revision, files: { ...files, [path]: workflow + '      - run: go test ./...\n' } };
	const customPlan = await Effect.runPromise(
		releasePlannerAtRevision(stream, inventory, '1.1.0', stream.packages, 'v')(checked),
	);
	expect(releaseBeginning(stream, customPlan, undefined, undefined).kind).toBe('managed-preparation');
	const withFile = {
		...stream,
		versionFiles: [{
			path: 'VERSION',
			format: 'text' as const,
			template: '{version}',
			prefix: 'version=',
			suffix: '\n',
		}],
	};
	const edited = await Effect.runPromise(
		releasePlannerAtRevision(withFile, inventory, '1.1.0', stream.packages, 'v')(revision),
	);
	expect(edited.edits.map(edit => edit.path)).toEqual(['VERSION']);
	expect(releaseBeginning(withFile, edited, undefined, undefined).kind).toBe('managed-preparation');
});
