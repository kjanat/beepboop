import { expect, test } from 'bun:test';
import { Buffer } from 'node:buffer';
import { Effect } from 'effect';
import { buildPreparedSnapshot, buildSnapshot } from '@/discovery/snapshot/builder.ts';
import { compactEdit, digestText, expandEdit, matchesSnapshotOutput, reviewEdit } from '@/domain/compact-edit.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import { versionFileSchema } from '@/domain/version-files.ts';
import { snapshotSource } from '@/github/contents.ts';
import { githubRequests } from '@/github/transport.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { planVersionFiles } from '@/release/domain/planning/editors.ts';

const path = 'grammars/tree-sitter-svg/src/parser.c';
const revision = 'a'.repeat(40);
const repository = { name: 'octo/widget', revision };
const rules = ['major', 'minor', 'patch'].map(component =>
	decodeSync(versionFileSchema, {
		path,
		format: 'text',
		pattern: `^ +\\.${component}_version = (?<version>[0-9]+),$`,
		template: `{${component}}`,
	})
);
function fields(version: string) {
	const [major, minor, patch] = version.split('.');
	return `      .major_version = ${major},\n      .minor_version = ${minor},\n      .patch_version = ${patch},\n`;
}

async function fixture(source: string, oid = digestText(source), cuts?: number[]) {
	const bytes = new TextEncoder().encode(source);
	const entry = { path, mode: '100644', type: 'blob', sha: oid, size: bytes.length };
	let requests = 0;
	const github = githubRequests(async input => {
		const url = new URL(String(input));
		if (url.pathname === '/repos/octo/widget') {
			return Response.json({
				id: 1,
				owner: { id: 2 },
				full_name: repository.name,
				default_branch: 'main',
				private: false,
			});
		}
		if (url.pathname.endsWith('/commits/' + revision)) {
			return Response.json({ sha: revision, commit: { verification: { verified: true } } });
		}
		if (url.pathname.endsWith('/git/trees/' + revision)) return Response.json({ truncated: false, tree: [entry] });
		if (!url.pathname.endsWith('/git/blobs/' + oid)) throw new Error(`Unexpected request: ${url.pathname}`);
		requests++;
		// Split UTF-8 sequences and vary response boundaries on a second pass.
		const stride = requests === 1 ? 4093 : 2039;
		return new Response(new ReadableStream({
			start(controller) {
				let start = 0;
				for (const end of cuts ?? [1]) {
					controller.enqueue(bytes.subarray(start, end));
					start = end;
				}
				for (let i = start; i < bytes.length; i += stride) controller.enqueue(bytes.subarray(i, i + stride));
				controller.close();
			},
		}));
	});
	const remote = await Effect.runPromise(snapshotSource(github, repository, 'token'));
	const snapshot = await Effect.runPromise(buildSnapshot({ ...remote, tags: () => Effect.succeed([]) }, rules));
	expect(snapshot.files[path]).toBeUndefined();
	expect(snapshot.versionBlobs?.get(path)?.oid).toBe(oid);
	expect(requests).toBe(0);
	return { snapshot, remote, count: () => requests };
}

test.each(
	[
		['0.8.0', 1],
		['1.10.13', 2],
	] as const,
)('plan large parser edits at %s using bounded source scans', async (target, reads) => {
	const prefix = '\uFEFF' + '/* 🐝 */\n'.repeat(99_999);
	const before = prefix + fields('0.7.1'), after = prefix + fields(target);
	const { snapshot, count } = await fixture(before);
	const plan = await Effect.runPromise(planVersionFiles(snapshot, target, rules));
	expect(count()).toBe(reads);
	expect(plan.edits.map(compactEdit)).toEqual([compactEdit({ path, before, after })]);
	const preview = plan.edits.map(reviewEdit);
	expect(preview[0]?.before).toContain('minor_version = 7');
	expect(preview[0]?.after).toContain(`minor_version = ${target.split('.')[1]}`);
	expect(JSON.stringify(preview).length).toBeLessThan(2048);
});

test('an unchanged streamed input still verifies the pinned OID and requires every selector', async () => {
	const before = '/* row */\n'.repeat(5000) + fields('0.7.1');
	const plan = async (content: string, oid?: string) => {
		const { snapshot } = await fixture(content, oid);
		return Effect.runPromise(planVersionFiles(snapshot, '0.7.1', rules));
	};
	expect((await plan(before)).edits).toEqual([]);
	await expect(plan(before, 'c'.repeat(40))).rejects.toThrow('expected OID');
	await expect(plan(before.replace('minor', 'missing'))).rejects.toThrow('must match at least once');
});

test('an overlong line falls back to the bounded whole-text planner without splitting a match', async () => {
	const before = ' '.repeat(36_000) + fields('0.7.1');
	const { snapshot, count } = await fixture(before);
	const [edit] = (await Effect.runPromise(planVersionFiles(snapshot, '0.8.0', rules))).edits;
	if (!edit) throw new Error('Missing parser edit');
	expect(count()).toBe(2);
	expect(expandEdit(edit, before).after).toBe(' '.repeat(36_000) + fields('0.8.0'));
});

const header = '\uFEFF🐝\r\n';
const sample = fields('12.34.56');
// Split the first capture at the scanner's 16,384-unit decoded block boundary.
const aligned = header.padEnd(16 * 1024 - sample.indexOf('12') - 2) + '\n';
const padding = '/* line */\r\n'.repeat(3000);

test.each(
	[
		['adjacent sets of captures', aligned + sample.repeat(2) + padding, '23.45.67', 1, 1],
		['repeated captures across blocks and at EOF', aligned + sample + padding + sample.trimEnd(), '1.2.3', 2, 1],
		['unchanged fields', aligned + sample + padding, '12.34.56', 1, 0],
		['CRLF after anchored fields', aligned + sample.replaceAll('\n', '\r\n') + padding, '1.2.3', 1, 'precondition'],
		['changes exceeding the 65,536-unit window', header + sample + padding.repeat(2) + sample, '23.45.67', 2, 1],
	] as const,
)('streamed and whole-document planners agree on %s', async (_, source, target, reads, outcome) => {
	const plan = (snapshot: Snapshot) =>
		Effect.runPromise(
			planVersionFiles(snapshot, target, rules).pipe(
				Effect.match({
					onFailure: error => error.problem,
					onSuccess: result => result.edits.map(compactEdit),
				}),
			),
		);
	const expected = await plan({
		repository: { id: 1, name: repository.name, defaultBranch: 'main' },
		sha: revision,
		paths: [path],
		files: { [path]: source },
	});
	expect(Array.isArray(expected) ? expected.length : expected.code).toBe(outcome);
	const oid = digestText(source);
	const bytes = Buffer.from(source);
	const capture = bytes.indexOf('12,');
	// Deliver the same bytes in one piece, split inside the BOM, emoji, CRLF
	// and capture, then with different framing on a second pass.
	for (const cuts of [[bytes.length], [1, 2, 4, 6, 8, capture, capture + 1, capture + 2], undefined]) {
		const { snapshot, count } = await fixture(source, oid, cuts);
		expect(await plan(snapshot)).toEqual(expected);
		expect(count()).toBe(reads);
	}
});

test('release start checks the selected tree without downloading the prepared blob', async () => {
	const before = '/* line */\n'.repeat(5000) + fields('0.7.1');
	const after = before.replace('7,', '8,');
	const { remote, count } = await fixture(after);
	const edit = compactEdit({ path, before, after });
	const selected = await Effect.runPromise(
		buildPreparedSnapshot({ ...remote, tags: () => Effect.succeed([]) }, [edit]),
	);
	expect(matchesSnapshotOutput(edit, selected)).toBe(true);
	expect(matchesSnapshotOutput(compactEdit({ path, before, after: after + '\n' }), selected)).toBe(false);
	expect(count()).toBe(0);
});
