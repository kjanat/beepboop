import { Effect, Result } from 'effect';
import type { ModuleMove } from '@/discovery/domain/managers/go-module-move.ts';
import { fitsModulePath, moduleMove, moduleMover } from '@/discovery/domain/managers/go-module-move.ts';
import { expandEdit } from '@/domain/compact-edit.ts';
import type { Edit, Package, Snapshot } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { alreadyPrepared } from '@/release/domain/planning/editors.ts';
import { reachableModulePaths } from '@/release/domain/version.ts';

export interface ReleasedModules {
	readonly packages: readonly Package[];
	readonly version: string;
}

const plannedMoves = Effect.fnUntraced(function*(releases: readonly ReleasedModules[]) {
	const moves: ModuleMove[] = [];
	for (const { packages, version } of releases) {
		yield* reachableModulePaths(packages, version);
		moves.push(...packages.flatMap(pkg => fitsModulePath(pkg, version) ? [] : moduleMove(pkg, version) ?? []));
	}
	return moves;
});

/** Take each Go module that a plan releases at a later major to its new path, in the same edits as the version. */
export const withModuleMoves = Effect.fn('withModuleMoves')(function*<
	Plan extends { sourceSha: string; edits: Edit[]; diagnostics: string[] },
>(
	snapshot: Snapshot,
	releases: readonly ReleasedModules[],
	plan: Plan,
): Effect.fn.Return<Plan, DomainError> {
	const moves = yield* plannedMoves(releases);
	if (!moves.length) return plan;
	const search = snapshot.search ?? (() => Effect.succeed({}));
	const known = (path: string) => !!snapshot.files[path];
	const goFile = re2(/(?:^|\/)go\.(?:mod|work)$/);
	const manifests = yield* search(path => !known(path) && goFile.test(path), () => true);
	const files: Record<string, string> = { ...snapshot.files, ...manifests };
	const mover = moduleMover(files, moves);
	const names = moves.flatMap(({ from, local }) => local === undefined ? [from] : [from, local]).map(name =>
		name.toLowerCase()
	);
	const mentions = (text: string) => {
		const lower = text.toLowerCase();
		return names.some(name => lower.includes(name));
	};
	Object.assign(files, yield* search(path => !files[path] && mover.follows(path), mentions));
	const edits = new Map(plan.edits.map(edit => [edit.path, edit]));
	const moved = new Set<string>();
	for (const [path, source] of Object.entries(files)) {
		if (!mover.follows(path) || !mentions(source)) continue;
		const planned = edits.get(path);
		const edit = planned
			? yield* Effect.fromResult(Result.try({
				try: () => expandEdit(planned, source),
				catch: error => precondition(error instanceof Error ? error.message : String(error)),
			}))
			: { path, before: source, after: source };
		const after = mover.rewrite(path, edit.after);
		if (after === edit.after) continue;
		edits.set(path, { path, before: edit.before, after });
		moved.add(path);
	}
	const untouched = new Set(releases.map(({ version }) => alreadyPrepared(version, plan.sourceSha)));
	return {
		...plan,
		edits: [...edits.values()],
		diagnostics: [
			...plan.diagnostics.filter(diagnostic => !untouched.has(diagnostic)),
			...moves.map(({ from, to }) => `The Go module ${from} becomes ${to}. Its old path stays at its last release.`),
			...mover.independent.map(({ manifest, move }) =>
				`${manifest} requires a published version of ${move.from}, so it stays on that version.`
			),
		],
	};
});
