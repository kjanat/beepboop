import { Effect, Schema } from 'effect';
import { GraphQL } from 'effect/graphql';
import { countSchema, textSchema } from '@/domain/parsing/schema-result.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { refNamespace } from '@/domain/ref-pattern.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';

export const UpdateRefs = GraphQL.mutation('UpdateRefs', {
	document: `mutation UpdateRefs($input: UpdateRefsInput!) {
		updateRefs(input: $input) { clientMutationId }
	}`,
	variables: {
		input: Schema.Struct({
			repositoryId: Schema.String,
			refUpdates: Schema.Array(Schema.Struct({
				name: Schema.String,
				beforeOid: Schema.String,
				afterOid: Schema.String,
				force: Schema.Boolean,
			})),
		}),
	},
	result: Schema.Struct({ updateRefs: Schema.Struct({ clientMutationId: Schema.NullOr(Schema.String) }) }),
});

export interface RefUpdate {
	readonly ref: string;
	readonly expected: string | null;
	readonly oid: string;
	readonly force: boolean;
}

const absent = '0'.repeat(40);
const repositoryIdentity = mutableStruct({ id: countSchema, node_id: textSchema });

/** Submit the whole frozen batch once. Only the publisher can reconcile an ambiguous result. */
export const updateRefs = Effect.fnUntraced(function*(
	github: GitHubRequests,
	name: string,
	id: number,
	token: string,
	updates: readonly RefUpdate[],
) {
	const seen = new Set<string>();
	for (const { ref, expected, oid, force } of updates) {
		const namespace = refNamespace(ref);
		if (
			!namespace || seen.has(ref) || !shaPattern.test(oid) || oid === absent
			|| (expected !== null && (!shaPattern.test(expected) || expected === absent))
			|| (force && (namespace !== 'tags' || expected === null))
		) {
			return yield* precondition(`Invalid release ref update for ${ref}`);
		}
		seen.add(ref);
	}
	const repository = yield* readEndpoint(
		github,
		repositoryIdentity,
		token,
		'GET /repos/{owner}/{repo}',
		restRepository(name),
	);
	if (repository.id !== id) return yield* precondition(`Repository identity changed for ${name}`);
	yield* github.graphql(token, UpdateRefs, {
		input: {
			repositoryId: repository.node_id,
			refUpdates: updates.map(({ ref, expected, oid, force }) => ({
				name: ref,
				beforeOid: expected ?? absent,
				afterOid: oid,
				force,
			})),
		},
	});
});
