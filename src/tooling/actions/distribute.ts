import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { Effect, Schema } from 'effect';
import { executableFileMode, regularFileMode } from '@/domain/git-file-modes.ts';

import { git as runGit } from '@/host/git.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';
import { matchesPattern } from '@/kernel/schema/structs.ts';
import { re2, splitFields } from '@/kernel/text/re2.ts';
import { bundleRuntime } from '@/tooling/actions/runtime-bundle.ts';
import type { ToolFailure } from '@/tooling/runtime.ts';
import { attempt, main, parse, refuse, temporaryDirectory } from '@/tooling/runtime.ts';

const actionsBranch = 'refs/heads/actions';

const git = Effect.fnUntraced(function*(
	cwd: string,
	args: readonly string[],
): Effect.fn.Return<string, ToolFailure> {
	const result = yield* attempt(() => runGit(args, { cwd }));
	if (!result.ok) return yield* refuse(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
	return result.stdout;
});

// The Worker derives the manifests, version and distribution tree from the approved revision.
export const buildDistribution = Effect.fn('buildDistribution')(function*(
	root: string,
	bundles: string,
) {
	const [previous] = splitFields(yield* git(root, ['ls-remote', 'origin', actionsBranch]), re2(/\s/));
	const entries = yield* attempt(() => readdirSync(bundles, { recursive: true, withFileTypes: true }));
	const files = yield* Effect.forEach(
		entries.filter(file => file.isFile()),
		Effect.fnUntraced(function*(file) {
			const path = join(file.parentPath, file.name);
			const name = relative(bundles, path).split(sep).join('/');
			const bytes = yield* attempt(() => readFileSync(path));
			const executable = name.endsWith('.ts') && bytes.subarray(0, 2).toString() === '#!';
			return {
				path: `actions/runtime/${name}`,
				mode: executable ? executableFileMode : regularFileMode,
				content: bytes.toString('base64'),
			};
		}),
	);
	return { previous: previous || null, files };
});

const environmentSchema = Schema.Struct({
	GITHUB_SHA: Schema.String.check(matchesPattern(shaPattern)),
	ACTIONS_ARCHIVE: Schema.NonEmptyString,
});

if (import.meta.main) {
	await main(Effect.scoped(Effect.gen(function*() {
		const root = process.cwd();
		const environment = yield* parse(environmentSchema, process.env);
		const source = environment.GITHUB_SHA;
		if ((yield* git(root, ['rev-parse', 'HEAD'])) !== source) return yield* refuse(`HEAD is not ${source}`);
		const clean = yield* attempt(() => runGit(['diff', '--quiet', 'HEAD'], { cwd: root }));
		if (!clean.ok) return yield* refuse(clean.stderr.trim() || `The checkout differs from ${source}`);
		const bundles = yield* temporaryDirectory('beepboop-actions-runtime-');
		yield* bundleRuntime(bundles);
		const distribution = yield* buildDistribution(root, bundles);
		yield* attempt(() => writeFileSync(environment.ACTIONS_ARCHIVE, JSON.stringify(distribution)));
	})));
}
