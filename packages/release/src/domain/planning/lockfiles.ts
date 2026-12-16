import { managerNames, managerSpec } from '@/domain/catalog.ts';
import type { Edit } from '@/domain/inventory.ts';

const lockfileManagers = managerNames.map(managerSpec).filter(spec => spec.lockfiles.length > 0);

/** Keep ancestor locks for workspace members, but never use a descendant or sibling project lock. */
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
