import { expect, spyOn, test } from 'bun:test';
import { TestD1 } from '@root/test/support/d1.ts';
import { TestPreparationBucket } from '@root/test/support/preparation-bucket.ts';
import { Effect } from 'effect';
import { artifactPrefix } from '@/automation/preparation-artifacts.ts';
import { compactEdit } from '@/domain/compact-edit.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import { inspectPreparationArtifacts, sweepPreparationArtifacts } from '@/server/scheduled/preparation-artifacts.ts';

type Record = NonNullable<Effect.Success<ReturnType<Parameters<typeof inspectPreparationArtifacts>[1]>>>;
const day = 86_400_000;
const now = 100 * day;
const repository = 10;
const input = { size: 1, digest: 'a'.repeat(64) };
const accepted = { size: 1, digest: 'b'.repeat(64) };
const unused = 'c'.repeat(64);

function edit(path: string, artifact: typeof input) {
	const edit = compactEdit({ path, before: 'a'.repeat(65536) + 'x', after: 'a'.repeat(65536) + 'y' });
	if (!edit.splice) throw new Error('Expected a splice');
	return { ...edit, splice: { ...edit.splice, insert: '', artifact } };
}

function execution(id: string, state: Record['state'] = 'succeeded'): Record {
	return {
		id: executionIdentifier.make(id),
		repositoryId: repository,
		operation: prepareOperation,
		state,
		updatedAt: day,
		preparation: {
			_tag: 'Delegated',
			plan: {
				_tag: 'Release',
				version: '1.0.0',
				sourceSha: 'source',
				edits: [edit('package.json', input)],
				packages: [],
				diagnostics: [],
				requiresPreparation: false,
			},
			edits: [edit('bun.lock', accepted)],
			result: { kind: 'commit', url: 'https://github.com/example/repo/commit/head', head: 'head' },
		},
	};
}

function seed(bucket: TestPreparationBucket, id: string, digest: string, uploaded = day, repo = repository) {
	const key = artifactPrefix(repo, id) + digest;
	bucket.objects.set(key, new Uint8Array([1]));
	bucket.uploads.set(key, new Date(uploaded));
	return key;
}

test('retirement removes only old unreferenced objects from sealed preparations', async () => {
	const bucket = new TestPreparationBucket();
	const records = new Map([
		['done', execution('done')],
		['recent', { ...execution('recent'), updatedAt: now - 36 * day }],
		['failed', execution('failed', 'failed')],
		['cancelled', execution('cancelled', 'cancelled')],
		['running', execution('running', 'running')],
		['missing', execution('missing')],
	]);
	const obsolete = seed(bucket, 'done', unused);
	const protectedKeys = [
		seed(bucket, 'done', input.digest),
		seed(bucket, 'done', accepted.digest),
		seed(bucket, 'done', 'd'.repeat(64), now - 37 * day),
		seed(bucket, 'before-journal', unused),
		seed(bucket, 'done', unused, day, repository + 1),
		seed(bucket, 'missing', unused),
	];
	for (const id of ['failed', 'cancelled', 'running', 'recent']) {
		protectedKeys.push(seed(bucket, id, input.digest), seed(bucket, id, accepted.digest), seed(bucket, id, unused));
	}
	const load = (_: number, id: string) => Effect.succeed(records.get(id));
	const audit = await Effect.runPromise(inspectPreparationArtifacts(bucket, load, now, undefined));
	expect(audit.report.retired).toBe(0);
	expect(bucket.objects.has(obsolete)).toBe(true);
	const { report } = await Effect.runPromise(inspectPreparationArtifacts(bucket, load, now, 30));
	expect(report).toMatchObject({
		retired: 1,
		retiredBytes: 1,
		retainedBytes: protectedKeys.length,
		missing: 2,
		unknown: 2,
	});
	expect([...bucket.objects.keys()].sort()).toEqual(protectedKeys.sort());
});

test('scheduled retirement resumes at the next page and revisits failed deletes', async () => {
	const bucket = new TestPreparationBucket();
	const db = new TestD1();
	const finished = execution('done');
	seed(bucket, 'done', input.digest);
	seed(bucket, 'done', accepted.digest);
	for (let i = 0; i < 53; i++) seed(bucket, 'done', i.toString(16).padStart(64, '0'));
	const remove = spyOn(bucket, 'delete');
	remove.mockRejectedValueOnce(new Error('R2 temporarily unavailable'));
	const run = () => Effect.runPromise(sweepPreparationArtifacts(db, bucket, () => Effect.succeed(finished), now, '30'));
	await run();
	expect(remove).toHaveBeenCalledTimes(50);
	expect(bucket.objects.size).toBe(6);
	await run();
	expect(remove).toHaveBeenCalledTimes(53);
	expect(bucket.objects.size).toBe(3);
	await run();
	expect(remove).toHaveBeenCalledTimes(54);
	expect(bucket.objects.size).toBe(2);
});
