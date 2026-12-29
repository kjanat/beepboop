import { afterEach, beforeEach, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Effect } from 'effect';
import { getDraftRelease } from '@/actions/upload-release-assets.ts';

const requests: string[] = [];
const draft = {
	id: 42,
	draft: true,
	tag_name: 'v1.2.3',
	upload_url: 'https://uploads.github.com/repos/test/demo/releases/42/assets{?name,label}',
};
let directory: string;

beforeEach(() => {
	directory = mkdtempSync(join(tmpdir(), 'beepboop-draft-release-'));
	requests.length = 0;
});

afterEach(() => rmSync(directory, { recursive: true, force: true }));

function getDraft(release = draft, id = '42') {
	return Effect.runPromise(getDraftRelease({
		GH_TOKEN: 'test',
		GITHUB_REPOSITORY: 'test/demo',
		GITHUB_OUTPUT: join(directory, 'output'),
		DRAFT_RELEASE_ID: id,
		DRAFT_RELEASE_TAG: 'v1.2.3',
	}, async (input, init) => {
		const request = new Request(input, init);
		requests.push(request.method + ' ' + request.url);
		return Response.json(release);
	}));
}

test('repeated lookups return the same recorded ID and upload URL using only GET by ID', async () => {
	await getDraft();
	await getDraft();
	expect(requests).toEqual(Array(2).fill('GET https://api.github.com/repos/test/demo/releases/42'));
	const output = readFileSync(join(directory, 'output'), 'utf8').replaceAll(/<<value_[^\n]+\n/g, '=').replaceAll(
		/^value_.*\n/gm,
		'',
	);
	expect(output).toBe(`\
release-id=42
upload-url=${draft.upload_url}
`.repeat(2));
});

test('a missing draft fails before contacting GitHub', async () => {
	await expect(getDraft(draft, '')).rejects.toThrow();
	expect(requests).toHaveLength(0);
});

test.each([
	{ ...draft, id: 43 },
	{ ...draft, draft: false },
	{ ...draft, tag_name: 'v2' },
	{ ...draft, upload_url: '' },
	{
		...draft,
		upload_url: `\
https://uploads.github.com/
other-output=bad`,
	},
])('an invalid release response produces no outputs', async release => {
	await expect(getDraft(release)).rejects.toThrow();
	expect(existsSync(join(directory, 'output'))).toBe(false);
});
