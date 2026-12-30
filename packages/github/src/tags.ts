import { PageInfoForward } from '@kjanat/effect-octokit/graphql';
import { Effect, Schema } from 'effect';
import { GraphQL } from 'effect/graphql';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { RefState } from '@/domain/refs.ts';
import type { GitObject } from '@/github/resources.ts';
import { annotatedTagSchema, gitTagSchema } from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';

interface TagTarget {
	__typename: string;
	oid: string;
	target?: TagTarget | undefined;
}
const tagTargetSchema: Schema.Codec<TagTarget, unknown> = mutableStruct({
	__typename: textSchema,
	oid: textSchema,
	target: Schema.optional(Schema.suspend(() => tagTargetSchema)),
});
const tagRefsSchema = mutableStruct({
	repository: mutableStruct({
		refs: mutableStruct({
			pageInfo: PageInfoForward,
			nodes: mutableArray(mutableStruct({ name: textSchema, target: tagTargetSchema })),
		}),
	}),
});
const tagPeelDepth = 8;
function tagTargetSelection(depth: number): string {
	return depth === 0 ? '__typename oid' : `__typename oid ... on Tag{target{${tagTargetSelection(depth - 1)}}}`;
}
const TagRefs = GraphQL.query('TagRefs', {
	document: `query TagRefs($owner: String!, $name: String!, $after: String) {
		repository(owner: $owner, name: $name) {
			refs(refPrefix: "refs/tags/", first: 100, after: $after) {
				pageInfo { hasNextPage endCursor }
				nodes { name target { ${tagTargetSelection(tagPeelDepth)} } }
			}
		}
	}`,
	variables: { owner: Schema.String, name: Schema.String, after: Schema.NullOr(Schema.String) },
	result: tagRefsSchema,
});

export interface TagRequest {
	name: string;
	commit: string;
	message: string;
	tagger: { name: string; email: string; date: string };
	signed: boolean;
	expectedOid: string;
}

export function peelTag(
	github: GitHubRequests,
	repository: string,
	object: GitObject,
	token: string,
): Effect.Effect<GitObject, DomainError> {
	if (object.type !== 'tag') return Effect.succeed(object);
	return readEndpoint(github, gitTagSchema, token, 'GET /repos/{owner}/{repo}/git/tags/{tag_sha}', {
		...restRepository(repository),
		tag_sha: object.sha,
	}).pipe(
		Effect.map(tag => tag.object),
	);
}

/** GitHub builds the tag object from these fields; a signature appended to the message verifies when the fields reproduce the signed payload. */
export function prepareTag(
	github: GitHubRequests,
	name: string,
	token: string,
	tag: TagRequest,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const created = yield* readEndpoint(github, annotatedTagSchema, token, 'POST /repos/{owner}/{repo}/git/tags', {
			...restRepository(name),
			tag: tag.name,
			message: tag.message,
			object: tag.commit,
			type: 'commit',
			tagger: tag.tagger,
		});
		yield* checkTag(created, tag.expectedOid, tag.name, tag.commit, tag.signed);
	});
}

const checkTag = Effect.fnUntraced(function*(
	actual: Decoded<typeof annotatedTagSchema>,
	oid: string,
	name: string,
	commit: string,
	signed: boolean,
) {
	if (actual.sha !== oid || actual.tag !== name) {
		return yield* precondition(
			`GitHub returned a different tag object for ${name} (expected ${oid}, got ${actual.tag} at ${actual.sha})`,
		);
	}
	if (actual.object.type !== 'commit' || actual.object.sha !== commit) {
		return yield* precondition(`Tag ${name} does not point directly to commit ${commit}`);
	}
	if (signed && !actual.verification?.verified) {
		return yield* precondition(
			`GitHub did not verify the signature of ${name} (${actual.verification?.reason ?? 'unknown reason'})`,
		);
	}
});

export const verifyTag = Effect.fnUntraced(function*(
	github: GitHubRequests,
	repository: string,
	token: string,
	oid: string,
	name: string,
	commit: string,
	signed: boolean,
) {
	const actual = yield* readEndpoint(
		github,
		annotatedTagSchema,
		token,
		'GET /repos/{owner}/{repo}/git/tags/{tag_sha}',
		{
			...restRepository(repository),
			tag_sha: oid,
		},
	);
	yield* checkTag(actual, oid, name, commit, signed);
});

export function tagRefs(github: GitHubRequests, name: string, token: string): Effect.Effect<RefState[], DomainError> {
	return Effect.gen(function*() {
		const [owner = '', repository = ''] = name.split('/');
		const result: RefState[] = [];
		const seen = new Set<string>();
		let after: string | null = null;
		for (let page = 1; page <= 100; page++) {
			const response: Decoded<typeof tagRefsSchema> = yield* github.graphql(token, TagRefs, {
				owner,
				name: repository,
				after,
			});
			const { nodes, pageInfo } = response.repository.refs;
			for (const { name: tag, target } of nodes) {
				let peeled = target;
				while (peeled.target) peeled = peeled.target;
				if (peeled.__typename !== 'Commit') return yield* precondition('Tag does not resolve to a commit');
				result.push({ name: tag, oid: target.oid, commit: peeled.oid });
			}
			if (!pageInfo.hasNextPage) return result;
			if (!pageInfo.endCursor || seen.has(pageInfo.endCursor)) {
				return yield* precondition('Tag discovery cursor did not advance');
			}
			after = pageInfo.endCursor;
			seen.add(after);
		}
		return yield* precondition('Tag discovery limit exceeded');
	});
}
