import { publicFileAtCommit, publicRefCommit } from '@kjanat/effect-octokit/refs';
import { Effect, Option, Result } from 'effect';
import { record } from '@/domain/parsing/schema-result.ts';
import { githubUserAgent } from '@/github/origins.ts';
import { restRepository } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export function publicRepository(fetch: Fetcher, repository: string) {
	return { ...restRepository(repository), fetch, userAgent: githubUserAgent };
}

export function rawFile(transport: Fetcher, repository: string, commit: string, path: string) {
	return publicFileAtCommit(publicRepository(transport, repository), commit, path);
}

export const rawJsonFile = Effect.fnUntraced(
	function*(transport: Fetcher, repository: string, path: string, ref: string | undefined) {
		const commit = yield* publicRefCommit(publicRepository(transport, repository), ref);
		if (Option.isNone(commit)) return Option.none<{ value: unknown; sha: string }>();
		const text = yield* rawFile(transport, repository, commit.value, path);
		if (Option.isNone(text)) return Option.none<{ value: unknown; sha: string }>();
		const value = yield* Effect.try((): unknown => JSON.parse(text.value));
		return Result.isSuccess(record(value))
			? Option.some({ value, sha: commit.value })
			: Option.none<{ value: unknown; sha: string }>();
	},
	Effect.orElseSucceed(() => Option.none<{ value: unknown; sha: string }>()),
);
