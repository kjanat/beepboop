import type { XmlElement } from '@rgrove/parse-xml';
import { Effect, Result } from 'effect';
import type { Properties } from '@/discovery/domain/managers/msbuild.ts';
import {
	conditionHolds,
	editProperty,
	elements,
	ownProperties,
	parseProject,
	projectName,
	projectProperties,
	propertyKey,
} from '@/discovery/domain/managers/msbuild.ts';
import type { DiscovererOf } from '@/discovery/domain/managers/registry.ts';
import { emptyInventory } from '@/discovery/domain/managers/registry.ts';
import { excluded, registry } from '@/domain/package-publication.ts';
import { fileProblem } from '@/domain/problems/diagnostics.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { parsePackageIdentity } from '@/domain/purl/index.ts';
import type { VersionSource } from '@/domain/version-tags.ts';
import { fileSource } from '@/domain/version-tags.ts';
import { re2 } from '@/kernel/text/re2.ts';

export const nugetPackageIdPattern = re2(/^\w+(?:[.-]\w+)*$/);
const projectFile = re2(/\.(?:cs|fs|vb)proj$/);
const versionCarrier = re2(/\.(?:csproj|fsproj|vbproj|props|targets)$/);
const splitVersion = 'VersionPrefix-VersionSuffix';
/** `dotnet pack` refuses these projects unless they set IsPackable. */
const applicationSdk = re2(/^Microsoft\.NET\.Sdk\.(?:Web|Worker)(?:\/|$)/);

/** NuGet drops build metadata, leading zeros and a fourth part of zero, and adds missing parts. */
export function normalizedNugetVersion(version: string): string {
	const [main = ''] = version.split('+');
	const dash = main.indexOf('-');
	const numbers = (dash < 0 ? main : main.slice(0, dash)).split('.');
	if (!numbers.every(part => re2(/^\d+$/).test(part))) return version;
	const parts = numbers.map(part => part.replace(re2(/^0+(\d)/), '$1'));
	while (parts.length < 3) parts.push('0');
	if (parts.length === 4 && parts[3] === '0') parts.pop();
	return parts.join('.') + (dash < 0 ? '' : main.slice(dash));
}

function enabled(properties: Properties, name: string): boolean {
	return properties.value(name)?.toLowerCase() === 'true';
}
function carriedBy(properties: Properties, name: string, manifest: string): VersionSource {
	const property = properties.origin(name);
	return property ? fileSource(property.file, propertyKey(property)) : fileSource(manifest, name);
}
function packageVersion(properties: Properties, manifest: string): { version?: string; versionSource: VersionSource } {
	for (const name of ['PackageVersion', 'Version']) {
		const property = properties.given(name);
		if (!property) continue;
		return {
			...(property.value ? { version: normalizedNugetVersion(property.value) } : {}),
			versionSource: carriedBy(properties, name, manifest),
		};
	}
	const prefix = properties.value('VersionPrefix');
	if (!prefix) return { versionSource: fileSource(manifest, 'Version') };
	const suffix = properties.given('VersionSuffix');
	if (!suffix) {
		return {
			version: normalizedNugetVersion(prefix),
			versionSource: carriedBy(properties, 'VersionPrefix', manifest),
		};
	}
	return {
		...(suffix.value ? { version: normalizedNugetVersion(`${prefix}-${suffix.value}`) } : {}),
		versionSource: fileSource(properties.find('VersionPrefix')?.file ?? manifest, splitVersion),
	};
}

export const nugetDiscoverer: DiscovererOf<'nuget'> = {
	name: 'nuget',
	identity: pkg => parsePackageIdentity({ type: 'nuget', name: pkg.name, version: pkg.version }),
	discover(snapshot) {
		const inventory = emptyInventory();
		const names = new Map<string, string>();
		const references = new Map<string, string[]>();
		const problems = new Map<string, string>();
		for (const [path, source] of Object.entries(snapshot.files).sort(([a], [b]) => a.localeCompare(b))) {
			if (!projectFile.test(path)) continue;
			const parsed = parseProject(source);
			if (Result.isFailure(parsed)) {
				problems.set(path, parsed.failure);
				continue;
			}
			const project = parsed.success;
			const properties = projectProperties(snapshot.files, path);
			for (const [file, problem] of properties.problems) problems.set(file, problem);
			// .NET can pack every library, so only a project that says something about its package counts.
			const requested = ['IsPackable', 'PackAsTool', 'GeneratePackageOnBuild'].some(name => enabled(properties, name));
			const described = ownProperties(project, path).names().some(name => re2(/^Package[A-Z]/i).test(name));
			if (!requested && !described) continue;
			inventory.managers = ['nuget'];
			const id = properties.given('PackageId') ?? properties.given('AssemblyName');
			const name = id ? id.value : projectName(path);
			if (name === undefined || !nugetPackageIdPattern.test(name)) {
				inventory.diagnostics.push(
					fileProblem(path, 'invalid-manifest', `Beepboop cannot read the package ID ${id?.raw}`, 'warning'),
				);
				continue;
			}
			const packable = properties.given('IsPackable')
				? enabled(properties, 'IsPackable')
				: !applicationSdk.test(project.attributes.Sdk ?? '');
			names.set(path, name);
			const used = (element: XmlElement) => conditionHolds(element, properties) !== false;
			references.set(
				name,
				elements(project, 'ItemGroup').filter(used).flatMap(group => elements(group, 'ProjectReference')).filter(used)
					.flatMap(reference => properties.path(reference.attributes.Include ?? '', path) ?? []),
			);
			inventory.packages.push({
				manager: 'nuget',
				name,
				manifest: path,
				...packageVersion(properties, path),
				publication: packable ? registry : excluded('private'),
				dependencies: [],
			});
		}
		for (const [file, problem] of problems) inventory.diagnostics.push(fileProblem(file, 'invalid-manifest', problem));
		for (const pkg of inventory.packages) {
			pkg.dependencies = references.get(pkg.name)?.flatMap(path => names.get(path) ?? []) ?? [];
		}
		return inventory;
	},
	ownsVersionSource: source => source.kind === 'file' && source.key !== undefined && versionCarrier.test(source.file),
	editVersion({ source, before, version }) {
		if (source.kind !== 'file' || !source.key) return Effect.fail(precondition('Invalid version source'));
		if (source.key === splitVersion) {
			return Effect.fail(
				precondition(
					`${source.file} sets VersionPrefix and VersionSuffix. Set Version instead, so Beepboop can edit it.`,
				),
			);
		}
		const after = editProperty(before, source.key, version);
		return after === undefined
			? Effect.fail(precondition(`${source.file} has no fixed ${source.key} that Beepboop can edit`))
			: Effect.succeed(after);
	},
};
