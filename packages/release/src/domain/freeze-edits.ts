import { Effect } from 'effect';
import { compactEdit, maxVersionFileBytes, withinEditBudget } from '@/domain/compact-edit.ts';
import type { Edit } from '@/domain/inventory.ts';
import { precondition } from '@/domain/problems/domain-error.ts';

export const freezeEdits = Effect.fnUntraced(function*(edits: readonly Edit[]) {
	const frozen = edits.map(compactEdit);
	for (const edit of frozen) {
		const s = edit.splice;
		if (
			s
			&& (s.size > maxVersionFileBytes
				|| s.size - s.remove + new TextEncoder().encode(s.insert).byteLength > maxVersionFileBytes)
		) return yield* precondition(`Version file exceeds 4 MiB: ${edit.path}`);
	}
	if (!withinEditBudget(frozen)) return yield* precondition('Release edits exceed 512 KiB after compaction');
	return frozen;
});
