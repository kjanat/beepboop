import { Effect, Schema } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { issueEventSchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { looseStruct, mutableArray } from '@/kernel/schema/structs.ts';

const issueList = mutableArray(looseStruct({
	title: Schema.String,
	pull_request: Schema.optional(Schema.Unknown),
}));

export function ensureIssue(
	github: GitHubRequests,
	name: string,
	token: string,
	issue: { title: string; body: string },
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		for (let page = 1;; page++) {
			const existing = yield* readEndpoint(github, issueList, token, 'GET /repos/{owner}/{repo}/issues', {
				...restRepository(name),
				state: 'all',
				per_page: 100,
				page,
			});
			if (existing.some(candidate => !candidate.pull_request && candidate.title === issue.title)) return;
			if (existing.length < 100) break;
		}
		yield* github.endpoint(token, 'POST /repos/{owner}/{repo}/issues', { ...restRepository(name), ...issue });
	});
}

export function mergeCommit(
	github: GitHubRequests,
	repository: string,
	number: number,
	token: string,
): Effect.Effect<string | undefined, DomainError> {
	return Effect.gen(function*() {
		for (let page = 1; page <= 10; page++) {
			const events = yield* readEndpoint(
				github,
				mutableArray(issueEventSchema),
				token,
				'GET /repos/{owner}/{repo}/issues/{issue_number}/events',
				{ ...restRepository(repository), issue_number: number, per_page: 100, page },
			);
			const merged = events.find((event) => event.event === 'merged');
			if (merged) return typeof merged.commit_id === 'string' ? merged.commit_id : undefined;
			if (events.length < 100) return undefined;
		}
		return undefined;
	});
}
