import { GitHub } from '@kjanat/effect-octokit';
import { graphql } from '@kjanat/effect-octokit/graphql';
import type { Schema } from 'effect';
import { Clock, Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { invalidRequest, precondition } from '@/domain/problems/domain-error.ts';
import { execute, GitHubRejection, rateLimited } from '@/github/execute.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export function githubGraphql<A>(
	transport: Fetcher,
	token: string,
	document: string,
	schema: Schema.Decoder<A>,
	variables: Readonly<Record<string, unknown>> = {},
): Effect.Effect<A, DomainError> {
	return execute(transport, 'POST /graphql', token, client =>
		graphql(document, schema, variables).pipe(
			Effect.provideService(GitHub, client),
			Effect.catchTags({
				SchemaError: error => Effect.fail(invalidRequest(error)),
				GitHubGraphQLError: error => Effect.gen(function*() {
					const reason = error.errors.map(issue => issue.message).join('; ') || error.message;
					if (error.errors.some(issue => rateLimited(issue.message, issue.type))) {
						return yield* new GitHubRejection(429, reason, (yield* Clock.currentTimeMillis) + 60_000);
					}
					return yield* precondition(reason);
				}),
			}),
		), /^\s*query\b/.test(document));
}
