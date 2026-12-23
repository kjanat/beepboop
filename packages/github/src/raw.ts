import { publicFileAtCommit, refCommit } from '@kjanat/effect-octokit/refs';
import { Effect, Option, Result } from 'effect';
import { parseJsonFile } from '@/domain/parsing/json.ts';
import { record } from '@/domain/parsing/schema-result.ts';
import { gitRepository } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export function rawFile(transport: Fetcher, repository: string, commit: string, path: string) {
	return publicFileAtCommit(gitRepository(transport, repository), commit, path);
}

export const rawJsonFile = Effect.fnUntraced(
	function*(transport: Fetcher, repository: string, path: string, ref: string | undefined) {
		const commit = yield* refCommit(gitRepository(transport, repository), ref);
		if (Option.isNone(commit)) return Option.none<{ value: unknown; sha: string }>();
		const text = yield* rawFile(transport, repository, commit.value, path);
		if (Option.isNone(text)) return Option.none<{ value: unknown; sha: string }>();
		const value = yield* Effect.try(() => parseJsonFile(text.value));
		return Result.isSuccess(record(value))
			? Option.some({ value, sha: commit.value })
			: Option.none<{ value: unknown; sha: string }>();
	},
	Effect.orElseSucceed(() => Option.none<{ value: unknown; sha: string }>()),
);
