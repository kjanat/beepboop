import { Effect } from 'effect';
import { applyVersionFiles } from '@/discovery/domain/editing/version-files.ts';
import { isLockfile } from '@/domain/catalog.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { parseSemVer } from '@/domain/version.ts';
import type { VersionFile } from '@/domain/version-files.ts';
import type { ReleasePlan } from '@/release/domain/execution/types.ts';
import { snapshotBudget } from '@/release/domain/freeze-edits.ts';
import { planLocks } from '@/release/domain/planning/lockfiles.ts';

export function fileEdits(
	original: Readonly<Record<string, string>>,
	files: Iterable<readonly [string, string]>,
): Effect.Effect<Edit[], DomainError> {
	return Effect.gen(function*() {
		const edits: Edit[] = [];
		for (const [path, after] of files) {
			const before = original[path];
			if (before === undefined) return yield* precondition('Missing planned manifest');
			if (before !== after) edits.push({ path, before, after });
		}
		return edits;
	});
}

export const planVersionFiles = Effect.fn('planVersionFiles')(function*(
	snapshot: Snapshot,
	target: unknown,
	rules: VersionFile[],
): Effect.fn.Return<ReleasePlan, DomainError> {
	const version = yield* Effect.fromResult(parseSemVer(target));
	const files = { ...snapshot.files };
	const streamed = yield* applyVersionFiles(snapshot, files, rules, { release: version });
	const edits = yield* fileEdits(snapshot.files, Object.entries(files));
	const diagnostics: string[] = [];
	edits.push(...streamed);
	const candidates = Object.keys(snapshot.files).filter(isLockfile);
	const { lockfiles, lockfilePreparation } = yield* planLocks(
		snapshot,
		edits,
		candidates,
		message => diagnostics.push(message),
	);
	return {
		_tag: 'Release',
		lockfiles,
		version,
		...(yield* snapshotBudget(snapshot.files, edits, snapshot.versionBlobs)),
		sourceSha: snapshot.sha,
		packages: [],
		...(lockfilePreparation ? { lockfilePreparation } : {}),
		requiresPreparation: !!lockfilePreparation,
		diagnostics: lockfilePreparation
			? ['Preparation workflow must regenerate lockfiles before the release']
			: edits.length
			? diagnostics
			: [alreadyPrepared(version, snapshot.sha)],
		edits,
	};
});
export function alreadyPrepared(version: string, commit: string): string {
	return `Commit ${
		commit.slice(0, 12)
	} already carries ${version}. Preparing creates its release without a pull request.`;
}
