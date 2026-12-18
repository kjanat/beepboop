import { npmPackageNamePattern } from '@/domain/catalog.ts';
import { packageId } from '@/domain/package-identity.ts';
import { re2 } from '@/kernel/text/re2.ts';

const registries = {
	cargo(name: string, version: string) {
		if (!re2(/^[a-zA-Z0-9_-]+$/).test(name)) return;
		const filename = `${name}-${version}.crate`;
		return { filename, url: `https://static.crates.io/crates/${name}/${filename}`, algorithm: 'sha256' } as const;
	},
	npm(name: string, version: string) {
		if (!npmPackageNamePattern.test(name)) return;
		const filename = `${name.slice(name.lastIndexOf('/') + 1)}-${version}.tgz`;
		return { filename, url: `https://registry.npmjs.org/${name}/-/${filename}`, algorithm: 'sha512' } as const;
	},
};

export function supportsReleaseArchive(key: string) {
	return !re2(/[?#]/).test(key) && Object.keys(registries).some(type => key.startsWith(`pkg:${type}/`));
}

export function releaseArchive(manager: string, name: string, version: string, key: string) {
	if (manager !== 'cargo' && manager !== 'npm') return;
	const archive = registries[manager](name, version);
	if (archive && packageId({ manager, name }) === key) return archive;
}
