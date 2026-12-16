import { managerNames, managerSpec } from '@/domain/catalog.ts';
import type { Edit, Snapshot } from '@/domain/inventory.ts';
import { cargoVersionChanges, updateCargoLock } from '@/release/domain/planning/cargo-lock.ts';

const lockfileManagers = managerNames.map(managerSpec).filter(spec => spec.lockfiles.length > 0);

/** Keep ancestor locks for workspace members, but leave unrelated project locks out of the directory heuristic. */
export function affectedLockfiles(lockfiles: readonly string[], edits: readonly Edit[]): string[] {
	return lockfiles.filter(lockfile => {
		const separator = lockfile.lastIndexOf('/') + 1;
		const directory = lockfile.slice(0, separator);
		const owner = lockfileManagers.find(spec => spec.lockfiles.includes(lockfile.slice(separator)));
		return edits.some(({ path }) => {
			if (!path.startsWith(directory) || path.endsWith('.md')) return false;
			const manifest = lockfileManagers.find(spec => spec.manifests.some(pattern => pattern.test(path)));
			return manifest === undefined || manifest === owner;
		});
	});
}

export function planLockfileEdits(snapshot: Snapshot, edits: Edit[], lockfiles: readonly string[]): string[] {
	const affected = new Set(affectedLockfiles(lockfiles, edits));
	const cargoLocks = lockfiles.filter(path => /(?:^|\/)Cargo\.lock$/.test(path));
	if (!cargoLocks.length || !edits.some(edit => /(?:^|\/)Cargo\.toml$/.test(edit.path))) return [...affected];

	const cargoOnly = edits.filter(edit => !/(?:^|\/)Cargo\.toml$/.test(edit.path));
	const otherEdits = new Set(affectedLockfiles(cargoLocks, cargoOnly));
	const versions = cargoVersionChanges(snapshot, edits);
	const extra: Edit[] = [];
	for (const path of cargoLocks) {
		const before = snapshot.files[path];
		const after = versions && before !== undefined ? updateCargoLock(before, versions) : undefined;
		if (after === undefined || before === undefined) {
			// A lock rooted elsewhere can still record a local package via a path dependency.
			affected.add(path);
		} else if (after !== before && !otherEdits.has(path)) {
			affected.delete(path);
			extra.push({ path, before, after });
		}
	}
	// If a project needs a resolver, let the delegated workflow own lockfile edits as before.
	if (!affected.size) edits.push(...extra);
	return [...affected];
}
