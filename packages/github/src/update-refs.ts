import { Schema } from 'effect';
import { GraphQL } from 'effect/graphql';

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
