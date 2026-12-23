import type { DeltaOp, PackObject } from 'ply';
import {
	createTransport,
	encodeCommit,
	encodeDeltaOps,
	encodeTree,
	fetchObject,
	fromHex,
	hashObject,
	MODE_BLOB,
	MODE_EXEC,
	MODE_TREE,
	parseBranchName,
	parseCommit,
	parseCommitId,
	parseOid,
	parsePath,
	parseTree,
	push,
	spliceDelta,
	TYPE,
	WORKER_LIMITS,
	ZERO_OID,
} from 'ply';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import type { Edit } from '@/domain/inventory.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

interface ThinPackOptions {
	url: string;
	token: string;
	base: string;
	edits: readonly Edit[];
	message: string;
	author: string;
	signal: AbortSignal;
	fetchImpl: Fetcher;
	readArtifact?: ((ref: ArtifactRef) => Promise<Uint8Array>) | undefined;
}

function unwrap<T>(result: { ok: true; value: T } | { ok: false; error: Error }): T {
	if (!result.ok) throw result.error;
	return result.value;
}

const encoder = new TextEncoder();

async function blob(
	edit: Edit,
	oid: string | undefined,
	read: ThinPackOptions['readArtifact'],
): Promise<[string, PackObject]> {
	const { splice } = edit;
	const before = splice ? splice.beforeOid : hashObject('blob', encoder.encode(edit.before));
	if (!oid && (splice || edit.before)) throw new Error(`Missing file: ${edit.path}`);
	if (oid && oid !== before) throw new Error(`Source blob changed for ${edit.path}: expected ${before}, found ${oid}`);
	if (!splice) {
		const data = encoder.encode(edit.after);
		return [hashObject('blob', data), { type: TYPE.BLOB, data }];
	}

	const { size, offset, remove, afterOid } = splice;
	if (splice.artifact && !read) throw new Error(`Missing artifact reader for ${edit.path}`);
	const insert = splice.artifact && read ? await read(splice.artifact) : encoder.encode(splice.insert);
	if (
		![size, offset, remove].every(n => Number.isSafeInteger(n) && n >= 0)
		|| offset + remove > size
		|| size > WORKER_LIMITS.maxObjectSize
		|| size - remove + insert.length > WORKER_LIMITS.maxDeltaResult
		|| afterOid === ZERO_OID
		|| afterOid === oid
	) throw new Error(`Invalid splice for ${edit.path}`);

	// The reviewed edit already includes the resulting blob hash. Git verifies
	// connectivity after applying the delta against the exact source object.
	if (remove === size) {
		if (hashObject('blob', insert) !== afterOid) throw new Error(`Replacement blob mismatch for ${edit.path}`);
		return [afterOid, { type: TYPE.BLOB, data: insert }];
	}
	const { delta } = spliceDelta({ baseLen: size, off: offset, oldLen: remove, insert });
	return [unwrap(parseOid(afterOid)), { type: TYPE.BLOB, data: delta, base: { tag: 'ref', oid: before } }];
}

type Changes = Map<string, Edit | Changes>;

function groupEdits(edits: readonly Edit[]): Changes {
	const changes: Changes = new Map();
	for (const edit of edits) {
		const { components } = unwrap(parsePath(edit.path, WORKER_LIMITS));
		let directory = changes;
		for (const [i, name] of components.entries()) {
			const existing = directory.get(name);
			if (i === components.length - 1) {
				if (existing) throw new Error(`Conflicting edits for ${edit.path}`);
				directory.set(name, edit);
			} else {
				if (existing && !(existing instanceof Map)) throw new Error(`Cannot edit inside ${existing.path}`);
				const child: Changes = existing ?? new Map();
				directory.set(name, child);
				directory = child;
			}
		}
	}
	if (!changes.size) throw new Error('Cannot prepare a commit without edits');
	return changes;
}

/** Prepare a commit from the base commit and touched trees alone. */
export async function prepareThinPack(
	{ url, token, base, edits, message, author, signal, fetchImpl, readArtifact }: ThinPackOptions,
) {
	const changes = groupEdits(edits);
	const transport = (signal: AbortSignal) =>
		unwrap(createTransport(url, { auth: { token }, signal, fetchImpl, limits: WORKER_LIMITS }));
	const reader = transport(signal);
	const get = async (oid: string, expectType: number) => unwrap(await fetchObject(reader, { oid, expectType })).data;
	const objects = new Map<string, PackObject>();

	async function writeBlob(edit: Edit, oid?: string): Promise<string> {
		const [result, object] = await blob(edit, oid, readArtifact);
		if (result !== oid) objects.set(result, object);
		return result;
	}

	async function tree(oid: string | undefined, changes: Changes): Promise<string> {
		const original = oid ? await get(oid, TYPE.TREE) : new Uint8Array();
		const updated = original.slice();
		const ops: DeltaOp[] = [];
		let cursor = 0;
		for (const entry of unwrap(parseTree(original, WORKER_LIMITS))) {
			const change = changes.get(entry.name);
			if (!change) continue;
			changes.delete(entry.name);
			let next: string;
			if (change instanceof Map) {
				if (entry.mode !== MODE_TREE) throw new Error(`Expected directory at ${entry.name}`);
				next = await tree(entry.oid, change);
			} else {
				if (entry.mode !== MODE_BLOB && entry.mode !== MODE_EXEC) {
					throw new Error(`Cannot edit ${change.path} with Git mode ${entry.mode}`);
				}
				next = await writeBlob(change, entry.oid);
			}

			if (next === entry.oid) continue;

			// Replacing only the 20-byte OIDs preserves every name, mode and
			// sibling verbatim. Use the same byte ranges for hashing and sending.
			const off = entry.oidOffset;
			const bytes = fromHex(next);
			updated.set(bytes, off);
			if (off > cursor) ops.push({ tag: 'copy', off: cursor, len: off - cursor });
			ops.push({ tag: 'insert', bytes });
			cursor = off + bytes.length;
		}
		// Adding a lockfile changes entry offsets. Re-encode just this directory
		// with Git's sort order, retaining the updated entries and their modes.
		if (!oid || changes.size) {
			const added = [];
			for (const [name, change] of changes) {
				added.push(
					change instanceof Map
						? { name, mode: MODE_TREE, oid: await tree(undefined, change) }
						: { name, mode: MODE_BLOB, oid: await writeBlob(change) },
				);
			}
			const data = unwrap(encodeTree([...unwrap(parseTree(updated, WORKER_LIMITS)), ...added]));
			const result = hashObject('tree', data);
			objects.set(result, { type: TYPE.TREE, data });
			return result;
		}
		if (!cursor) return oid;
		if (cursor < original.length) ops.push({ tag: 'copy', off: cursor, len: original.length - cursor });
		const result = hashObject('tree', updated);
		const data = encodeDeltaOps(original.length, updated.length, ops);
		objects.set(result, { type: TYPE.TREE, data, base: { tag: 'ref', oid } });
		return result;
	}

	const commit = unwrap(parseCommit(await get(unwrap(parseCommitId(base)), TYPE.COMMIT)));
	const root = await tree(commit.tree, changes);
	const data = unwrap(encodeCommit({ tree: root, parents: [base], author, message }));
	const head = hashObject('commit', data);
	objects.set(head, { type: TYPE.COMMIT, data });

	return {
		head,
		async push(ref: string, oldOid: string, pushSignal = signal) {
			unwrap(parseBranchName(ref));
			if (oldOid !== base && oldOid !== ZERO_OID) throw new Error(`Unexpected old OID for ${ref}: ${oldOid}`);
			unwrap(await push(transport(pushSignal), { ref, oldOid, newOid: head, objects: [...objects.values()] }));
		},
	};
}
