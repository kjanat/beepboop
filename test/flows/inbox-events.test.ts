import { expect, test } from 'bun:test';
import { initialSetupBranch } from '@/domain/setup-branches.ts';
import type { PullRequestMerged } from '@/github/webhooks.ts';
import { inboxEvent } from '@/github/webhooks.ts';
import { decodeSync, encodeSync } from '@/kernel/schema/structs.ts';

const merge: PullRequestMerged = {
	action: 'closed',
	pull_request: {
		number: 1,
		merged: true,
		merge_commit_sha: 'a'.repeat(40),
		user: { id: 2 },
		merged_by: { id: 3, login: 'octo' },
		head: { ref: initialSetupBranch, repo: { id: 4 } },
		base: { repo: { id: 4 } },
	},
};

test('a queued setup_merged inbox event reads back as a merged pull request and saves under the new kind', () => {
	const legacy = decodeSync(inboxEvent, { kind: 'setup_merged', merge });
	expect(legacy).toEqual({ kind: 'pull_request_merged', merge });
	expect(encodeSync(inboxEvent, legacy)).toEqual({ kind: 'pull_request_merged', merge });
	expect(decodeSync(inboxEvent, { kind: 'pull_request_merged', merge })).toEqual(legacy);
});
