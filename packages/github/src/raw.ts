import { GitHubError } from '@kjanat/effect-octokit';
import { Effect, Option, Result, Stream } from 'effect';
import { record } from '@/domain/parsing/schema-result.ts';
import { makeGitHubClient } from '@/github/execute.ts';
import { githubRawContentOrigin, githubWebOrigin } from '@/github/origins.ts';
import { restRepository } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';

const contentsLimit = 1_048_576;

// Public reads must not spend an installation's API quota. Git smart HTTP
// and the raw content CDN use different origins and have no REST routes.
const publicBytes = Effect.fnUntraced(
	function*(transport: Fetcher, baseUrl: string, route: string, parameters: Record<string, unknown>, limit: number) {
		const client = yield* makeGitHubClient(transport, {
			baseUrl,
			headers: { accept: '*/*' },
			decodeErrorBody: () => Effect.undefined,
			afterResponse: response =>
				response.status === 200 && !(Number(response.headers['content-length']) > limit)
					? Effect.void
					: Effect.fail(new GitHubError({ message: 'Unexpected public GitHub response' })),
		});
		let size = 0;
		const chunks = yield* client.bodyStream(route, parameters).pipe(
			Stream.mapEffect(chunk => {
				size += chunk.byteLength;
				return size > limit
					? Effect.fail(new GitHubError({ message: 'Public GitHub response too large' }))
					: Effect.succeed(chunk);
			}),
			Stream.runCollect,
		);
		const bytes = new Uint8Array(size);
		let offset = 0;
		for (const chunk of chunks) {
			bytes.set(chunk, offset);
			offset += chunk.byteLength;
		}
		return bytes;
	},
);

export const rawFile = Effect.fnUntraced(
	function*(transport: Fetcher, repository: string, commit: string, path: string) {
		if (!shaPattern.test(commit)) return Option.none<string>();
		const bytes = yield* publicBytes(transport, githubRawContentOrigin, 'GET /{owner}/{repo}/{commit}/{path}', {
			...restRepository(repository),
			commit,
			path,
		}, contentsLimit);
		return Option.some(yield* Effect.try(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)));
	},
	Effect.scoped,
	Effect.timeout('10 seconds'),
	Effect.orElseSucceed(() => Option.none<string>()),
);

const refsLimit = 65_536;
const advertisedRef = /^([0-9a-f]{40}) (\S+)(.*)$/;

function packetLine(line: string): string {
	return `${(line.length + 5).toString(16).padStart(4, '0')}${line}\n`;
}

function packetLines(bytes: Uint8Array): string[] {
	const decoder = new TextDecoder();
	const lines: string[] = [];
	for (let at = 0; at + 4 <= bytes.byteLength;) {
		const header = decoder.decode(bytes.subarray(at, at + 4));
		if (!/^[0-9a-f]{4}$/.test(header)) break;
		const size = Math.max(Number.parseInt(header, 16), 4);
		if (at + size > bytes.byteLength) break;
		if (size > 4) lines.push(decoder.decode(bytes.subarray(at + 4, at + size)).replace(/\n$/, ''));
		at += size;
	}
	return lines;
}

const refCommit = Effect.fnUntraced(
	function*(transport: Fetcher, repository: string, ref: string | undefined) {
		if (ref !== undefined && shaPattern.test(ref)) return Option.some(ref);
		const names = ref === undefined ? ['HEAD'] : [`refs/heads/${ref}`, `refs/tags/${ref}`];
		const listed = ref === undefined ? names : [...names, ref, `refs/${ref}`];
		const bytes = yield* publicBytes(transport, githubWebOrigin, 'POST /{owner}/{repo}.git/git-upload-pack', {
			...restRepository(repository),
			headers: {
				'git-protocol': 'version=2',
				'content-type': 'application/x-git-upload-pack-request',
				accept: 'application/x-git-upload-pack-result',
			},
			data: [
				packetLine('command=ls-refs'),
				packetLine('object-format=sha1'),
				'0001',
				packetLine('peel'),
				...listed.map(name => packetLine(`ref-prefix ${name}`)),
				'0000',
			].join(''),
		}, refsLimit);
		const matches = packetLines(bytes).flatMap(line => {
			const [, oid, name = '', attributes = ''] = advertisedRef.exec(line) ?? [];
			if (oid === undefined || !listed.includes(name)) return [];
			return [{ name, commit: / peeled:([0-9a-f]{40})(?: |$)/.exec(attributes)?.[1] ?? oid }];
		});
		const [match] = matches;
		return matches.length === 1 && match !== undefined && names.includes(match.name)
			? Option.some(match.commit)
			: Option.none<string>();
	},
	Effect.scoped,
	Effect.timeout('10 seconds'),
	Effect.orElseSucceed(() => Option.none<string>()),
);

export const rawJsonFile = Effect.fnUntraced(
	function*(transport: Fetcher, repository: string, path: string, ref: string | undefined) {
		const commit = yield* refCommit(transport, repository, ref);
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
