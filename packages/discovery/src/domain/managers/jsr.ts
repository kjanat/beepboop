import type { ParseError } from 'jsonc-parser';
import { applyEdits, modify, parse } from 'jsonc-parser';
import { jsonIndent, object } from '@/discovery/domain/managers/manifest-editing.ts';
import type { DiscovererOf } from '@/discovery/domain/managers/registry.ts';
import { emptyInventory } from '@/discovery/domain/managers/registry.ts';
import { jsrManifest, jsrPackageNamePattern } from '@/domain/catalog.ts';
import { registry } from '@/domain/package-publication.ts';
import { jsonBom, jsonSource } from '@/domain/parsing/json.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import { fileProblem } from '@/domain/problems/diagnostics.ts';
import { fileSource } from '@/domain/version-tags.ts';
import { parentDirectory } from '@/kernel/path/relative-path.ts';
import { re2 } from '@/kernel/text/re2.ts';

const precedence = ['jsr.json', 'jsr.jsonc', 'deno.json', 'deno.jsonc'];
function rank(path: string): number {
	return precedence.indexOf(path.slice(path.lastIndexOf('/') + 1));
}
const licenseTerm = String.raw`\(?(?!UNLICENSED\b|LicenseRef-)[A-Za-z0-9][A-Za-z0-9.+-]*\)?`;
const spdxLicense = new RegExp(`^${licenseTerm}(?: (?:AND|OR|WITH) ${licenseTerm})*$`);

export const jsrDiscoverer: DiscovererOf<'jsr'> = {
	name: 'jsr',
	discover(snapshot) {
		const inventory = emptyInventory();
		const manifests = new Map<string, string>();
		for (const path of Object.keys(snapshot.files).filter(path => jsrManifest.test(path))) {
			const dir = parentDirectory(path);
			const chosen = manifests.get(dir);
			if (!chosen || rank(path) < rank(chosen)) manifests.set(dir, path);
		}
		for (const path of manifests.values()) {
			const source = snapshot.files[path] ?? '';
			const errors: ParseError[] = [];
			const manifest = object(parse(jsonSource(source), errors, { allowTrailingComma: true }));
			const deno = re2(/(?:^|\/)deno\.jsonc?$/).test(path);
			if (deno && !errors.length && manifest.name === undefined) continue;
			inventory.managers = ['jsr'];
			if (errors.length || typeof manifest.name !== 'string' || !jsrPackageNamePattern.test(manifest.name)) {
				inventory.diagnostics.push(fileProblem(path, 'invalid-manifest', `invalid JSR manifest`));
				continue;
			}
			if (
				manifest.license !== undefined
				&& (typeof manifest.license !== 'string' || !spdxLicense.test(manifest.license))
			) {
				inventory.diagnostics.push(
					fileProblem(path, 'license-missing', `JSR requires an SPDX license expression in "license"`),
				);
			}
			inventory.packages.push({
				manager: 'jsr',
				name: manifest.name,
				manifest: path,
				...(typeof manifest.version === 'string' ? { version: manifest.version } : {}),
				versionSource: fileSource(path, 'version'),
				publication: registry,
				dependencies: [],
			});
		}
		return inventory;
	},
	ownsVersionSource: source =>
		source.kind === 'file' && source.key === 'version' && re2(/(?:^|\/)(?:jsr|deno)\.jsonc?$/).test(source.file),
	editVersion({ before, version }) {
		// Inserting a missing property can reformat the whole first line.
		const bom = jsonBom(before);
		const source = before.slice(bom.length);
		const indent = jsonIndent(source);
		return fromSync(() =>
			bom + applyEdits(
				source,
				modify(source, ['version'], version, {
					formattingOptions: { insertSpaces: !indent.startsWith('\t'), tabSize: indent.length },
				}),
			)
		);
	},
};
