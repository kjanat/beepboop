import { Buffer } from 'node:buffer';
import { Effect } from 'effect';
import {
	compactEdit,
	inlineFileLimit,
	maxLargeFileBytes,
	maxVersionFileBytes,
	withinEditBudget,
} from '@/domain/compact-edit.ts';
import type { Edit } from '@/domain/inventory.ts';
import { precondition } from '@/domain/problems/domain-error.ts';

export interface SnapshotBudget {
	largeFiles?: { path: string; size: number }[];
}

// Keep only sizes for unchanged files that will share the snapshot reader's
// budget with the final edits. A workflow can still add a generated lockfile.
export const snapshotBudget = Effect.fnUntraced(function*(files: Record<string, string>, edits: readonly Edit[]) {
	const changed = new Set(edits.map(edit => edit.path));
	const largeFiles = [];
	for (const [path, text] of Object.entries(files)) {
		if (changed.has(path)) continue;
		const size = Buffer.byteLength(text);
		if (size > inlineFileLimit) largeFiles.push({ path, size });
	}
	yield* checkOutputSizes(edits, largeFiles);
	return largeFiles.length ? { largeFiles } : {};
});

const checkOutputSizes = Effect.fnUntraced(
	function*(edits: readonly Edit[], included: SnapshotBudget['largeFiles'] = []) {
		const sizes = new Map(included.map(file => [file.path, file.size]));
		for (const edit of edits) {
			const s = edit.splice;
			const size = s ? s.size - s.remove + Buffer.byteLength(s.insert) : Buffer.byteLength(edit.after);
			if ((s && s.size > maxVersionFileBytes) || size > maxVersionFileBytes) {
				return yield* precondition(`Version file exceeds 4 MiB: ${edit.path}`);
			}
			sizes.set(edit.path, size);
		}
		let remaining = maxLargeFileBytes;
		for (const size of sizes.values()) {
			if (size > inlineFileLimit) remaining -= size;
		}
		if (remaining < 0) return yield* precondition('Large repository files exceed 8 MiB in total after preparation');
	},
);

export const freezeEdits = Effect.fnUntraced(
	function*(edits: readonly Edit[], included?: SnapshotBudget['largeFiles']) {
		const frozen = edits.map(compactEdit);
		yield* checkOutputSizes(frozen, included);
		if (!withinEditBudget(frozen)) return yield* precondition('Release edits exceed 512 KiB after compaction');
		return frozen;
	},
);
