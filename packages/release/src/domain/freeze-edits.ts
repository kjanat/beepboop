import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';
import { Effect } from 'effect';
import {
	compactEdit,
	digestText,
	excerpt,
	inlineEditLimit,
	inlineFileLimit,
	maxLargeFileBytes,
	maxVersionFileBytes,
	replacement,
	reviewEdit,
	withinEditBudget,
} from '@/domain/compact-edit.ts';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';

export interface SnapshotBudget {
	largeFiles?: { path: string; size: number }[];
}

// Keep only sizes for unchanged files that will share the snapshot reader's
// budget with the final edits. A workflow can still add a generated lockfile.
export const snapshotBudget = Effect.fnUntraced(function*(
	files: Record<string, string>,
	edits: readonly Edit[],
	versionBlobs?: Snapshot['versionBlobs'],
) {
	const changed = new Set(edits.map(edit => edit.path));
	const largeFiles = [];
	for (const [path, blob] of versionBlobs ?? []) {
		if (!changed.has(path) && blob.size > inlineFileLimit) largeFiles.push({ path, size: blob.size });
	}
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
			const size = s
				? s.size - s.remove + (s.artifact?.size ?? Buffer.byteLength(s.insert))
				: Buffer.byteLength(edit.after);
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

export type PutArtifact = (bytes: Uint8Array) => Effect.Effect<ArtifactRef, DomainError>;

function external(edit: Edit, pending: Map<string, string>): Edit {
	const s = edit.splice;
	if (!s || s.artifact || !s.insert) return edit;
	const digest = createHash('sha256').update(s.insert).digest('hex');
	pending.set(digest, s.insert);
	return {
		...edit,
		splice: { ...s, insert: '', artifact: { digest, size: Buffer.byteLength(s.insert) } },
	};
}

// Preview and enqueue derive the same identity. Only enqueue writes objects,
// once the execution ID is known and before a journal entry can reference them.
export const stageEdits = Effect.fnUntraced(
	function*(edits: readonly Edit[], included?: SnapshotBudget['largeFiles']) {
		const pending = new Map<string, string>();
		const compact = edits.map(compactEdit);
		yield* checkOutputSizes(compact, included);
		let frozen = compact.map(edit =>
			edit.splice && Buffer.byteLength(edit.splice.insert) >= inlineEditLimit ? external(edit, pending) : edit
		);
		if (!withinEditBudget(frozen)) {
			// Many individually small edits can overflow the same row together.
			frozen = frozen.map(edit => {
				if (!edit.splice && edit.before && Buffer.byteLength(edit.before) + Buffer.byteLength(edit.after) > 512) {
					const { path, before, after } = edit;
					return external({
						path,
						before: '',
						after: '',
						splice: {
							beforeOid: digestText(before),
							afterOid: digestText(after),
							size: Buffer.byteLength(before),
							offset: 0,
							remove: Buffer.byteLength(before),
							insert: after,
						},
					}, pending);
				}
				return edit.splice && Buffer.byteLength(edit.splice.insert) > 128 ? external(edit, pending) : edit;
			});
		}
		if (!withinEditBudget(frozen)) return yield* precondition('Release edit metadata exceeds 512 KiB');
		yield* checkArtifactBudget(frozen);
		const persist = Effect.fnUntraced(function*(put?: PutArtifact) {
			for (const [digest, content] of pending) {
				if (!put) return yield* precondition('Large release edits require preparation artifact storage');
				const ref = yield* put(Buffer.from(content));
				if (ref.digest !== digest || ref.size !== Buffer.byteLength(content)) {
					return yield* precondition('Preparation artifact identity changed during storage');
				}
			}
		});
		const uploads = frozen.flatMap(({ path, splice }, index) =>
			splice?.artifact && !compact[index]?.splice?.artifact
				? [{ path, artifact: splice.artifact, afterOid: splice.afterOid }]
				: []
		);
		return { edits: frozen, persist, uploads };
	},
);

export const freezeEdits = Effect.fnUntraced(
	function*(edits: readonly Edit[], included?: SnapshotBudget['largeFiles'], put?: PutArtifact) {
		const staged = yield* stageEdits(edits, included);
		yield* staged.persist(put);
		return staged.edits;
	},
);

export function checkArtifactBudget(
	edits: readonly { path: string; artifact?: ArtifactRef; splice?: Edit['splice']; priorBytes?: number }[],
) {
	let remaining = maxLargeFileBytes;
	for (const edit of edits) {
		if (edit.artifact) remaining -= edit.artifact.size + (edit.priorBytes ?? 0);
		else if ('splice' in edit) remaining -= edit.splice?.artifact?.size ?? 0;
	}
	return remaining < 0 ? Effect.fail(precondition('Preparation artifacts exceed 8 MiB in total')) : Effect.void;
}

function clip(value: string) {
	if (value.length <= 1024) return value;
	return `${value.slice(0, 512).toWellFormed()}\n…\n${value.slice(-512).toWellFormed()}`;
}

// Preview carries the same artifact identities as enqueue, without uploading
// anything or returning the entire changed span in the administrative response.
export const reviewEdits = Effect.fnUntraced(function*(edits: readonly Edit[]) {
	const previews = edits.map(reviewEdit);
	const staged = yield* stageEdits(previews);
	return staged.edits.map((edit, i) => {
		const preview = previews[i];
		if (!edit.splice || !preview) return edit;
		// A group of small edits can turn into whole-file artifacts only at
		// staging time. Center their excerpts on the actual differences.
		if (!preview.splice) {
			const original = Buffer.from(preview.before);
			const change = replacement(original, Buffer.from(preview.after));
			const display = excerpt(original, change);
			return { ...edit, before: clip(display.before), after: clip(display.after) };
		}
		return { ...edit, before: clip(preview.before), after: clip(preview.after) };
	});
});
