#!/usr/bin/env bun

import { resolve } from 'node:path';
import { Effect } from 'effect';
import { discover } from '@/discovery/domain/discover.ts';
import { inferReleaseGraph } from '@/discovery/domain/release-graph/graph.ts';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { resolvePublished } from '@/publication/registries/verify.ts';
import { adoptionChoices, releaseGraphMarkdown } from '@/setup/adoption.ts';
import { discoverGitHub } from '@/tooling/discover.ts';
import type { ToolFailure } from '@/tooling/runtime.ts';
import { attempt, main, refuse } from '@/tooling/runtime.ts';

function command(args: string[]): Effect.Effect<string, ToolFailure> {
	return attempt(() => Bun.spawnSync(args)).pipe(
		Effect.flatMap(result =>
			result.exitCode === 0
				? Effect.succeed(new TextDecoder().decode(result.stdout))
				: refuse('Could not read repository revision')
		),
	);
}

const options = process.argv.slice(2).filter(value => value !== '--snapshot');
const fromCheckout = Effect.gen(function*() {
	const root = resolve(options[0] ?? '.');
	const git = (...args: string[]) => command(['git', '-C', root, ...args]);
	const sha = (yield* git('rev-parse', 'HEAD')).trim();
	const remote = Bun.spawnSync(['git', '-C', root, 'remote', 'get-url', 'origin']);
	const name =
		re2(/github\.com[:/]([\w.-]+\/[\w.-]+?)(?:\.git)?$/).exec(new TextDecoder().decode(remote.stdout).trim())?.[1]
			?? 'local/inspection';
	const tags = (yield* git('tag', '--list')).split('\n').filter(Boolean);
	const entries = (yield* git('ls-tree', '-r', '-z', sha)).split('\0').filter(Boolean).map(line => {
		const [meta = '', path = ''] = line.split('\t');
		const [mode = '', type = ''] = meta.split(' ');
		return { path, type, mode };
	});
	return yield* buildSnapshot({
		repository: { id: 1, name, defaultBranch: 'HEAD' },
		sha,
		entries,
		read: path => git('show', `${sha}:${path}`).pipe(Effect.mapError(toDomainError)),
		tags: prefixes => Effect.succeed(tags.filter(tag => prefixes.some(prefix => tag.startsWith(prefix)))),
	});
});

await main(
	Effect.gen(function*() {
		const remote = options[0] === '--github'
			? yield* discoverGitHub(options[1] ?? '', process.env, platformFetch)
			: undefined;
		const snapshot = remote?.snapshot ?? (yield* fromCheckout);
		if (process.argv.includes('--snapshot')) {
			console.log(JSON.stringify(snapshot, null, '\t'));
			return;
		}
		const inventory = yield* resolvePublished(
			discover(snapshot),
			fetch,
			remote?.verification,
		);
		const graph = inferReleaseGraph(snapshot, inventory);
		console.log(
			JSON.stringify(
				{
					repository: snapshot.repository,
					sha: snapshot.sha,
					inventory,
					streams: adoptionChoices(graph, inventory),
					releasePlan: releaseGraphMarkdown(graph, snapshot).join('\n'),
				},
				null,
				2,
			),
		);
	}),
);
