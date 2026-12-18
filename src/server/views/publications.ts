import type { publicationTone } from '@/contract/views.ts';
import type { Package } from '@/domain/inventory.ts';
import { re2 } from '@/kernel/text/re2.ts';

export interface PublicationRow {
	label: string;
	version: string | undefined;
	href: string | undefined;
	required: boolean;
	outcome: keyof typeof publicationTone;
	npmName?: string | undefined;
}

export function platformParents(packages: readonly Pick<Package, 'name' | 'manager' | 'generated' | 'dependencies'>[]) {
	const generated = new Set(
		packages.filter(pkg => pkg.manager === 'npm' && pkg.generated && !pkg.dependencies.length).map(pkg => pkg.name),
	);
	const parents = new Map<string, string | undefined>();
	for (const parent of packages) {
		if (parent.manager !== 'npm' || !parent.generated) continue;
		for (const child of parent.dependencies) {
			if (generated.has(child)) parents.set(child, parents.has(child) ? undefined : parent.name);
		}
	}
	return parents;
}

// Older runs may predate discovery of a repository's generated package map.
const platformSuffix = re2(
	/-(?:android|darwin|freebsd|linux|netbsd|openbsd|sunos|win32|aix|windows|macos)-(?:x64|x86_64|ia32|x86|arm64|aarch64|arm|armv7|riscv64|loong64|ppc64|s390x|mips64el)(?:-(?:gnu|glibc|musl|msvc|gnueabihf|musleabihf|eabi))?$/,
);

export function publicationGroups(
	rows: readonly PublicationRow[],
	parents: ReadonlyMap<string, string | undefined> = new Map(),
) {
	const key = (name: string, row: PublicationRow) => JSON.stringify([name, row.version]);
	const byName = new Map<string, PublicationRow>();
	for (const row of rows) if (row.npmName) byName.set(key(row.npmName, row), row);
	const children = new Map<PublicationRow, PublicationRow[]>();
	const nested = new Set<PublicationRow>();
	for (const row of rows) {
		const name = row.npmName;
		if (!name || !row.version) continue;
		const parent = parents.has(name) ? parents.get(name) : name.replace(platformSuffix, '');
		if (!parent || parent === name) continue;
		const owner = byName.get(key(parent, row));
		if (!owner) continue;
		const group = children.get(owner) ?? [];
		group.push(row);
		children.set(owner, group);
		nested.add(row);
	}
	return rows.filter(row => !nested.has(row) || children.has(row)).map(row => {
		const variants = (children.get(row) ?? []).filter(child => !children.has(child));
		const counts = new Map<PublicationRow['outcome'], number>();
		for (const child of variants) counts.set(child.outcome, (counts.get(child.outcome) ?? 0) + 1);
		return { row, variants, counts };
	});
}
