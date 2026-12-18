import { GitHub } from '@kjanat/effect-octokit';
import type { GitHubOperation } from '@kjanat/effect-octokit/graphql';
import { graphql } from '@kjanat/effect-octokit/graphql';
import { Clock, Effect } from 'effect';
import type { GraphQL } from 'effect/graphql';
import { DomainError, invalidRequest, precondition } from '@/domain/problems/domain-error.ts';
import { execute, GitHubRejection, rateLimited } from '@/github/execute.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export function githubGraphql<Op extends GitHubOperation>(
	transport: Fetcher,
	token: string,
	operation: Op,
	variables: GraphQL.Variables<Op>,
): Effect.Effect<GraphQL.Result<Op>, DomainError> {
	return execute(transport, 'POST /graphql', token, client =>
		graphql(operation, variables).pipe(
			Effect.provideService(GitHub, client),
			Effect.catchTags({
				GraphQLSchemaError: error =>
					Effect.fail(
						error.stage === 'variables' ? invalidRequest(error.cause) : new DomainError({
							problem: { code: 'upstream', service: 'github', retryable: true },
							message: `GitHub returned an invalid response for GraphQL ${operation.name}`,
							cause: error,
						}),
					),
				GitHubGraphQLError: error => Effect.gen(function*() {
					const reason = error.errors.map(issue => issue.message).join('; ') || error.message;
					if (error.errors.some(issue => rateLimited(issue.message, issue.type))) {
						return yield* new GitHubRejection(429, reason, (yield* Clock.currentTimeMillis) + 60_000);
					}
					return yield* precondition(reason);
				}),
			}),
		), { readOnlyGraphql: operation.kind === 'query' });
}
