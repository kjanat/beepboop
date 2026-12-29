import { describe, expect, test } from 'bun:test';
import { defined } from '@root/test/support/defined.ts';
import { bearer, field } from '@root/test/support/http.ts';
import { approveRelease, only } from '@root/test/support/releases.ts';
import { passChecks, runWorkflow, widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Result } from 'effect';
import { metadataDiagnostics } from '@/discovery/domain/analysis/package-metadata.ts';
import { discover as discoverRepository } from '@/discovery/domain/discover.ts';
import { discoveryRegistry } from '@/discovery/domain/managers/builtins.ts';
import { nugetDiscoverer } from '@/discovery/domain/managers/nuget.ts';
import { inferReleaseGraph } from '@/discovery/domain/release-graph/graph.ts';
import { fileSource, versionSourceText } from '@/domain/version-tags.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { resolvePublished, verifyPublication } from '@/publication/registries/verify.ts';
import { planRelease } from '@/release/domain/planning/managers.ts';
import { referenceProbe } from '@/release/domain/reference-probe.ts';

function repository(files: Record<string, string>) {
	return {
		repository: { id: 1, name: 'octo/widget', defaultBranch: 'master' },
		sha: 'a'.repeat(40),
		files,
		paths: Object.keys(files),
	};
}
function discover(files: Record<string, string>) {
	return discoveryRegistry.discover(repository(files), ['nuget']);
}
function project(properties: string, rest = '', sdk = 'Microsoft.NET.Sdk') {
	return `<Project Sdk="${sdk}"><PropertyGroup>${properties}</PropertyGroup>${rest}</Project>`;
}
function shared(properties: string, rest = '') {
	return `<Project>${rest}<PropertyGroup>${properties}</PropertyGroup></Project>`;
}
function versions(files: Record<string, string>) {
	return discover(files).packages.map(pkg => [pkg.name, pkg.version, versionSourceText(pkg.versionSource)]);
}

// The names and versions in these tests are the output of
// `dotnet msbuild <project> -getProperty:PackageId,PackageVersion` with SDK 8.0.134.
describe('the name and version of a project', () => {
	const id = '<PackageId>Acme</PackageId>';

	test.each([
		['Version', `${id}<Version>1.2.3</Version>`, ['Acme', '1.2.3', 'src/Core.csproj#Version']],
		['VersionPrefix', `${id}<VersionPrefix>1.2.3</VersionPrefix>`, ['Acme', '1.2.3', 'src/Core.csproj#VersionPrefix']],
		[
			'VersionPrefix and VersionSuffix',
			`${id}<VersionPrefix>1.2.3</VersionPrefix><VersionSuffix>beta.1</VersionSuffix>`,
			['Acme', '1.2.3-beta.1', 'src/Core.csproj#VersionPrefix-VersionSuffix'],
		],
		[
			'Version wins from VersionPrefix',
			`${id}<Version>2.0.0</Version><VersionPrefix>1.2.3</VersionPrefix>`,
			['Acme', '2.0.0', 'src/Core.csproj#Version'],
		],
		[
			'PackageVersion wins from Version',
			`${id}<Version>1.0.0</Version><PackageVersion>1.5.0</PackageVersion>`,
			['Acme', '1.5.0', 'src/Core.csproj#PackageVersion'],
		],
		[
			'a version that the command line can replace',
			`${id}<Version Condition="'$(Version)' == ''">0.0.0-dev</Version>`,
			['Acme', '0.0.0-dev', 'src/Core.csproj#Version'],
		],
		['property names in lower case', '<packageid>Lower</packageid><version>5.0.0</version>', [
			'Lower',
			'5.0.0',
			'src/Core.csproj#version',
		]],
		['the assembly name', '<IsPackable>true</IsPackable><AssemblyName>my-asm</AssemblyName><Version>1.0.0</Version>', [
			'my-asm',
			'1.0.0',
			'src/Core.csproj#Version',
		]],
		['the file name', '<IsPackable>true</IsPackable><Version>1.0.0</Version>', [
			'Core',
			'1.0.0',
			'src/Core.csproj#Version',
		]],
		[
			'a name with the project name in it',
			'<PackageId>Acme.$(MSBuildProjectName)</PackageId><Version>1.0.0</Version>',
			[
				'Acme.Core',
				'1.0.0',
				'src/Core.csproj#Version',
			],
		],
	])('%s', (_, properties, expected) => {
		expect(versions({ 'src/Core.csproj': project(properties) })).toEqual([expected]);
	});

	test.each([
		['1.0', '1.0.0'],
		['1.2.3.0', '1.2.3'],
		['1.2.3.4', '1.2.3.4'],
		['1.2.3+build.5', '1.2.3'],
		['01.02.3', '1.2.3'],
		['2.0.0-Beta.1', '2.0.0-Beta.1'],
	])('`dotnet pack` turns %s into %s', (written, packed) => {
		const files = { 'Core.csproj': project(`${id}<Version>${written}</Version>`) };
		expect(discover(files).packages[0]?.version).toBe(packed);
	});

	test('Directory.Build.props supplies the version', () => {
		expect(versions({
			'Directory.Build.props': shared('<Version>3.0.0</Version>'),
			'src/Core/Core.csproj': project(id),
		})).toEqual([['Acme', '3.0.0', 'Directory.Build.props#Version']]);
	});

	test('a project replaces the version of Directory.Build.props', () => {
		expect(versions({
			'Directory.Build.props': shared('<Version>3.0.0</Version>'),
			'src/Core/Core.csproj': project(`${id}<Version>9.0.0</Version>`),
		})).toEqual([['Acme', '9.0.0', 'src/Core/Core.csproj#Version']]);
	});

	test('Directory.Build.targets replaces the version of a project', () => {
		expect(versions({
			'Directory.Build.targets': shared('<Version>7.0.0</Version>'),
			'Core.csproj': project(`${id}<Version>3.0.0</Version>`),
		})).toEqual([['Acme', '7.0.0', 'Directory.Build.targets#Version']]);
	});

	test('only the closest Directory.Build.props counts', () => {
		expect(versions({
			'Directory.Build.props': shared('<Version>3.0.0</Version>'),
			'src/Directory.Build.props': shared('<Authors>Octo</Authors>'),
			'src/Core/Core.csproj': project(id),
		})).toEqual([['Acme', undefined, 'src/Core/Core.csproj#Version']]);
	});

	test.each([
		['a path', '../Directory.Build.props'],
		['a path with backslashes', '..\\Directory.Build.props'],
		[
			'GetPathOfFileAbove',
			"$([MSBuild]::GetPathOfFileAbove('Directory.Build.props', '$(MSBuildThisFileDirectory)../'))",
		],
	])('the closest Directory.Build.props imports the next one with %s', (_, reference) => {
		expect(versions({
			'Directory.Build.props': shared('<Version>3.0.0</Version>'),
			'src/Directory.Build.props': shared('<Authors>Octo</Authors>', `<Import Project="${reference}" />`),
			'src/Core/Core.csproj': project(id),
		})).toEqual([['Acme', '3.0.0', 'Directory.Build.props#Version']]);
	});

	test('a version file next to each project, as Serilog has it', () => {
		const reference = '$(MSBuildProjectDirectory)/Version.props';
		expect(versions({
			'Directory.Build.props': shared('', `<Import Project="${reference}" Condition="Exists('${reference}')" />`),
			'src/Core/Core.csproj': project(id),
			'src/Core/Version.props': shared('<VersionPrefix>4.4.2</VersionPrefix>'),
			'src/Sink/Sink.csproj': project('<PackageId>Sink</PackageId>'),
		})).toEqual([
			['Acme', '4.4.2', 'src/Core/Version.props#VersionPrefix'],
			['Sink', undefined, 'src/Sink/Sink.csproj#Version'],
		]);
	});

	test.each([
		[
			'a condition that replaces it',
			`<Version>$(Empty)</Version><Version Condition="'$(Version)' == ''">1.0.0</Version>`,
			['1.0.0', 'Core.csproj#Version[2]'],
		],
		['Version', '<PackageVersion>$(Empty)</PackageVersion><Version>3.0.0</Version>', ['3.0.0', 'Core.csproj#Version']],
		[
			'VersionPrefix',
			'<Version>$(Empty)</Version><VersionPrefix>4.0.0</VersionPrefix>',
			['4.0.0', 'Core.csproj#VersionPrefix'],
		],
	])('an empty version leaves the version to %s', (_, properties, expected) => {
		expect(versions({ 'Core.csproj': project(`${id}<Empty></Empty>${properties}`) })).toEqual([['Acme', ...expected]]);
	});

	test.each([
		['exists', `Exists('Release.props')`, '9.0.0'],
		[
			'exists, but another condition does not hold',
			`Exists('Release.props') And '$(EnableRelease)' == 'true'`,
			'1.0.0',
		],
		['depends on a file that does not exist', `Exists('Missing.props')`, '1.0.0'],
	])('an imported file that %s', (_, condition, version) => {
		const [pkg] = versions({
			'Release.props': shared('<Version>9.0.0</Version>'),
			'Core.csproj': project(
				`${id}<Version>1.0.0</Version>`,
				`<Import Project="Release.props" Condition="${condition}" />`,
			),
		});
		expect(pkg?.[1]).toBe(version);
	});

	test.each([
		['without a condition', '', '9.0.0'],
		['with a condition that holds', ` Condition="Exists('Release.props')"`, '9.0.0'],
		['with a condition that does not hold', ` Condition="'$(Version)' == ''"`, '1.0.0'],
	])('an import in an ImportGroup %s', (_, condition, version) => {
		const [pkg] = versions({
			'Release.props': shared('<Version>9.0.0</Version>'),
			'Core.csproj': project(
				`${id}<Version>1.0.0</Version>`,
				`<ImportGroup${condition}><Import Project="Release.props" /></ImportGroup>`,
			),
		});
		expect(pkg?.[1]).toBe(version);
	});

	test.each([
		['true', '9.0.0'],
		['False', '1.0.0'],
	])('Directory.Build.targets when ImportDirectoryBuildTargets is %s', (value, version) => {
		const [pkg] = versions({
			'Directory.Build.targets': shared('<Version>9.0.0</Version>'),
			'Core.csproj': project(
				`${id}<Version>1.0.0</Version><ImportDirectoryBuildTargets>${value}</ImportDirectoryBuildTargets>`,
			),
		});
		expect(pkg?.[1]).toBe(version);
	});

	test('a version keeps the value that a property had when the version was set', () => {
		expect(versions({
			'Directory.Build.props': shared('<BaseVersion>1.0.0</BaseVersion><Version>$(BaseVersion)</Version>'),
			'Core.csproj': project(`${id}<BaseVersion>2.0.0</BaseVersion>`),
		})).toEqual([['Acme', '1.0.0', 'Directory.Build.props#BaseVersion']]);
	});

	test('a version file whose folder is in a property', () => {
		const file = '<VersionFile>$(MSBuildThisFileDirectory)Version.props</VersionFile>';
		expect(versions({
			'build/Version.props': shared('<Version>8.0.0</Version>'),
			'build/Shared.props':
				`<Project><PropertyGroup>${file}</PropertyGroup><Import Project="$(VersionFile)" /></Project>`,
			'Core.csproj': project(`${id}<Version>1.0.0</Version>`, '<Import Project="build/Shared.props" />'),
		})).toEqual([['Acme', '8.0.0', 'build/Version.props#Version']]);
	});

	test('a version that refers to another property is edited where the text is', () => {
		expect(versions({
			'Directory.Build.props': shared('<BaseVersion>4.1.0</BaseVersion>'),
			'Core.csproj': project(`${id}<Version>$(BaseVersion)</Version>`),
		})).toEqual([['Acme', '4.1.0', 'Directory.Build.props#BaseVersion']]);
	});
});

describe('which projects are packages', () => {
	function publications(properties: string, sdk?: string) {
		return discover({ 'Core.csproj': project(properties, '', sdk) }).packages.map(pkg => pkg.publication.kind);
	}

	test.each([
		['a package ID', '<PackageId>Core</PackageId>'],
		['a package license', '<PackageLicenseExpression>MIT</PackageLicenseExpression>'],
		['a .NET tool', '<PackAsTool>true</PackAsTool>'],
		['IsPackable', '<IsPackable>true</IsPackable>'],
	])('%s makes a project a package', (_, properties) => {
		expect(publications(properties)).toEqual(['registry']);
	});

	test('a project that says nothing about a package is not one', () => {
		expect(publications('<OutputType>Exe</OutputType><Version>1.0.0</Version>')).toEqual([]);
	});

	test('a test project is not a package', () => {
		expect(publications('<IsPackable>false</IsPackable>')).toEqual([]);
	});

	test('a package with IsPackable set to false is private', () => {
		expect(publications('<PackageId>Core</PackageId><IsPackable>false</IsPackable>')).toEqual(['excluded']);
	});

	test('`dotnet pack` skips a web project, so it is private', () => {
		expect(publications('<PackageId>Core</PackageId>', 'Microsoft.NET.Sdk.Web')).toEqual(['excluded']);
	});

	test('a project that is not valid XML is reported, with the place', () => {
		expect(discover({ 'Core.csproj': '<Project><PropertyGroup></Project>' }).diagnostics.map(entry => entry.message))
			.toEqual(['Core.csproj: Missing end tag for element PropertyGroup (line 1, column 25)']);
	});

	test('a shared file that is not valid XML is reported once', () => {
		const broken = {
			'Directory.Build.props': '<Project',
			'A.csproj': project('<PackageId>A</PackageId>'),
			'B.csproj': project('<PackageId>B</PackageId>'),
		};
		expect(discover(broken).diagnostics.map(entry => entry.message))
			.toEqual(['Directory.Build.props: Unclosed start tag for element `Project` (line 1, column 9)']);
	});
});

describe('missing package information', () => {
	function missing(files: Record<string, string>) {
		return metadataDiagnostics(repository(files), discover(files).packages).map(entry => entry.message);
	}
	const bare = project('<PackageId>Acme</PackageId>');

	test('is reported', () => {
		expect(missing({ 'Core.csproj': bare }))
			.toEqual(['Acme (Core.csproj) lacks README, description, license, repository']);
	});

	test('is not reported when Directory.Build.props has it', () => {
		expect(missing({
			'Directory.Build.props': shared(
				'<Description>Acme</Description><PackageReadmeFile>README.md</PackageReadmeFile><PackageLicenseExpression>MIT</PackageLicenseExpression><PublishRepositoryUrl>true</PublishRepositoryUrl>',
			),
			'Core.csproj': bare,
		})).toEqual([]);
	});

	test('is not reported when it depends on a condition that only a build can answer', () => {
		const license =
			`<PackageLicenseExpression Condition="'$(Configuration)' == 'Release'">MIT</PackageLicenseExpression>`;
		expect(missing({ 'Core.csproj': project(`<PackageId>Acme</PackageId>${license}`) }))
			.toEqual(['Acme (Core.csproj) lacks README, description, repository']);
	});

	test('is not reported when it is in a Choose', () => {
		const license = `<Choose><When Condition="'$(CI)' == 'true'"><PropertyGroup>
			<PackageLicenseExpression>MIT</PackageLicenseExpression>
		</PropertyGroup></When></Choose>`;
		expect(missing({ 'Core.csproj': project('<PackageId>Acme</PackageId>', license) }))
			.toEqual(['Acme (Core.csproj) lacks README, description, repository']);
	});

	const off = `Condition="'$(PackageId)' == ''"`;
	test.each([
		['PublishRepositoryUrl is false', '<PublishRepositoryUrl>false</PublishRepositoryUrl>', ''],
		[
			'it is in a group that is switched off',
			'',
			`<PropertyGroup ${off}><RepositoryUrl>x</RepositoryUrl></PropertyGroup>`,
		],
		['a missing file is switched off', '', `<Import Project="$(Shared)/pack.targets" ${off} />`],
	])('is reported when %s', (_, properties, rest) => {
		expect(missing({ 'Core.csproj': project(`<PackageId>Acme</PackageId>${properties}`, rest) }))
			.toEqual(['Acme (Core.csproj) lacks README, description, license, repository']);
	});

	test('is not reported when the project imports a file that Beepboop cannot find', () => {
		const files = {
			'Core.csproj': project('<PackageId>Acme</PackageId>', '<Import Project="$(Shared)/pack.targets" />'),
		};
		expect(missing(files)).toEqual([]);
	});
});

test('a package comes after the packages of the projects it refers to', () => {
	const inventory = discover({
		'src/App/App.csproj': project(
			'<PackageId>App</PackageId>',
			'<ItemGroup><ProjectReference Include="..\\Core\\Core.csproj" /></ItemGroup>',
		),
		'src/Core/Core.csproj': project('<PackageId>Core</PackageId>'),
	});
	expect(inventory.publicationOrder).toEqual(['pkg:nuget/Core', 'pkg:nuget/App']);
});

test('a reference that is switched off does not count', () => {
	const off = `Condition="'$(UseCore)' == ''"`;
	const reference = (condition = '') => `<ProjectReference Include="../Core/Core.csproj" ${condition} />`;
	const dependencies = (items: string) =>
		discover({
			'Core/Core.csproj': project('<PackageId>Core</PackageId>'),
			'Json/Json.csproj': project('<PackageId>Json</PackageId><UseCore>true</UseCore>', items),
		}).packages.find(pkg => pkg.name === 'Json')?.dependencies;
	expect([
		dependencies(`<ItemGroup>${reference()}</ItemGroup>`),
		dependencies(`<ItemGroup>${reference(off)}</ItemGroup>`),
		dependencies(`<ItemGroup ${off}>${reference()}</ItemGroup>`),
	]).toEqual([['Core'], [], []]);
});

describe('the packages that a workflow publishes', () => {
	const acme = project('<PackageId>Acme</PackageId><Version>1.0.0</Version>');
	const json = project('<PackageId>Acme.Json</PackageId><Version>1.0.0</Version>');
	const separateFolders = { 'src/Core/Core.csproj': acme, 'src/Json/Json.csproj': json };
	function targets(commands: string[], projects: Record<string, string> = separateFolders) {
		const all: Record<string, string> = {
			...projects,
			'.github/workflows/release.yml': runWorkflow('{ push: { branches: [master] } }', ...commands),
		};
		const snapshot = repository(all);
		return inferReleaseGraph(snapshot, discoverRepository(snapshot)).streams.flatMap(stream => stream.targets);
	}
	function published(commands: string[], projects?: Record<string, string>) {
		return targets(commands, projects).filter(target => target.destination === 'nuget').flatMap(target =>
			target.packages
		);
	}
	const nugetOrg = '--source https://api.nuget.org/v3/index.json';

	test.each([
		['every package', [`dotnet nuget push "dist/*.nupkg" ${nugetOrg}`], ['pkg:nuget/Acme', 'pkg:nuget/Acme.Json']],
		['the package in the file name', [`dotnet nuget push dist/Acme.1.0.0.nupkg ${nugetOrg}`], ['pkg:nuget/Acme']],
		[
			'a file name with a variable',
			[`dotnet nuget push "dist/Acme.Json.$VERSION.nupkg" ${nugetOrg}`],
			['pkg:nuget/Acme.Json'],
		],
		[
			'the packed project',
			['dotnet pack src/Json/Json.csproj -o dist', `dotnet nuget push "dist/*.nupkg" ${nugetOrg}`],
			['pkg:nuget/Acme.Json'],
		],
		[
			'only the package for nuget.org when another one goes to GitHub Packages',
			[
				`dotnet nuget push dist/Acme.1.0.0.nupkg ${nugetOrg}`,
				'dotnet nuget push dist/Acme.Json.1.0.0.nupkg --source https://nuget.pkg.github.com/octo/index.json',
			],
			['pkg:nuget/Acme'],
		],
		[
			'every package when another push sends one of them to GitHub Packages',
			[
				`dotnet nuget push "dist/*.nupkg" ${nugetOrg}`,
				'dotnet nuget push dist/Acme.Json.1.0.0.nupkg --source https://nuget.pkg.github.com/octo/index.json',
			],
			['pkg:nuget/Acme', 'pkg:nuget/Acme.Json'],
		],
		[
			'nuget.org and GitHub Packages in one quoted command',
			[
				`bash -c 'dotnet nuget push dist/Acme.Json.1.0.0.nupkg --source github; dotnet nuget push dist/Acme.1.0.0.nupkg ${nugetOrg}'`,
			],
			['pkg:nuget/Acme'],
		],
		[
			'nuget.org with a port',
			['dotnet nuget push dist/Acme.1.0.0.nupkg --source https://api.nuget.org:443/v3/index.json'],
			['pkg:nuget/Acme'],
		],
		[
			'a source with a variable of the repository in it',
			['dotnet nuget push dist/Acme.1.0.0.nupkg --source "https://${{ vars.NUGET_HOST }}/v3/index.json"'],
			['pkg:nuget/Acme'],
		],
		['nuget.exe', ['nuget push dist/Acme.1.0.0.nupkg -Source nuget.org'], ['pkg:nuget/Acme']],
		['a source in a variable', ['dotnet nuget push dist/Acme.1.0.0.nupkg --source "$SOURCE"'], ['pkg:nuget/Acme']],
		[
			'GitHub Packages, after more than one space',
			['dotnet nuget push dist/Acme.1.0.0.nupkg --source   https://nuget.pkg.github.com/octo/index.json'],
			[],
		],
		[
			'GitHub Packages',
			['dotnet nuget push dist/Acme.1.0.0.nupkg --source https://nuget.pkg.github.com/octo/index.json'],
			[],
		],
		['a named feed', ['dotnet nuget push dist/Acme.1.0.0.nupkg --source github'], []],
		['a folder', ['dotnet nuget push dist/Acme.1.0.0.nupkg -s ./feed'], []],
	])('%s', (_, commands, packages) => {
		expect(published(commands)).toEqual(packages);
	});

	test('the package in the file name, when both projects are in the folder of the push', () => {
		const projects = { 'src/Core.csproj': acme, 'src/Json.csproj': json };
		expect(published([`cd src && dotnet nuget push Acme.1.0.0.nupkg ${nugetOrg}`], projects))
			.toEqual(['pkg:nuget/Acme']);
	});

	test('an npm publication next to a push to GitHub Packages is still found', () => {
		const command = `bash -c 'dotnet nuget push dist/Acme.1.0.0.nupkg --source github; npm publish'`;
		expect(
			targets([command], { ...separateFolders, 'package.json': '{ "name": "widget", "version": "1.0.0" }' })
				.map(target => target.destination),
		).toEqual(['npm']);
	});
});

describe('a new version', () => {
	function edit(before: string, key: string, file = 'Core.csproj') {
		return Effect.runSync(Effect.result(
			defined(nugetDiscoverer.editVersion)({ source: fileSource(file, key), before, version: '2.0.0', packages: [] }),
		));
	}

	test('changes only the version, and leaves the BOM, comments, tabs and Windows line endings', () => {
		const file = (version: string) =>
			`\uFEFF<Project Sdk="Microsoft.NET.Sdk">\r\n\t<!-- 1.2.3 -->\r\n\t<PropertyGroup>\r\n\t\t<PackageId>Acme</PackageId>\r\n\t\t<Version> ${version} </Version>\r\n\t</PropertyGroup>\r\n\t<ItemGroup>\r\n\t\t<PackageReference Include="Other" Version="1.2.3" />\r\n\t</ItemGroup>\r\n</Project>\r\n`;
		expect(edit(file('1.2.3'), 'Version')).toEqual(Result.succeed(file('2.0.0')));
	});

	/** The project file after a release of 2.0.0. */
	function released(files: Record<string, string>) {
		const [pkg] = discover(files).packages;
		const source = defined(pkg).versionSource;
		if (source.kind !== 'file') throw new Error('The version is not in a file');
		return [source.file, Result.getOrThrow(edit(defined(files[source.file]), defined(source.key), source.file))];
	}

	test('goes to the last of two version lines, because that is the one that .NET uses', () => {
		const file = (version: string) =>
			`<Project><PropertyGroup><PackageId>Acme</PackageId><Version>1.0.0</Version></PropertyGroup><PropertyGroup><Version>${version}</Version></PropertyGroup></Project>`;
		expect(released({ 'Core.csproj': file('1.1.0') })).toEqual(['Core.csproj', file('2.0.0')]);
	});

	test('goes to the first of two version lines when Directory.Build.props rules out the second', () => {
		const file = (version: string) =>
			project(
				`<PackageId>Acme</PackageId><Version>${version}</Version><Version Condition="'$(BaseVersion)' == ''">5.0.0</Version>`,
			);
		const files = { 'Directory.Build.props': shared('<BaseVersion>3.0.0</BaseVersion>'), 'Core.csproj': file('1.0.0') };
		expect(released(files)).toEqual(['Core.csproj', file('2.0.0')]);
	});

	test.each([
		[
			'VersionPrefix-VersionSuffix',
			project('<VersionPrefix>1.0.0</VersionPrefix><VersionSuffix>rc</VersionSuffix>'),
			'Core.csproj sets VersionPrefix and VersionSuffix. Set Version instead, so Beepboop can edit it.',
		],
		[
			'Version',
			project('<Version>$(Major).$(Minor)</Version>'),
			'Core.csproj has no fixed Version that Beepboop can edit',
		],
		['Version', project(''), 'Core.csproj has no fixed Version that Beepboop can edit'],
		[
			'Version',
			project('<Version>1<!-- major -->.0.0</Version>'),
			'Core.csproj has no fixed Version that Beepboop can edit',
		],
	])('is refused with a reason: %s', (key, before, reason) => {
		expect(Result.getOrThrow(Result.flip(edit(before, key))).message).toBe(reason);
	});

	test('is refused when it also changes a package outside the release', () => {
		const files = {
			'Directory.Build.props': shared('<BaseVersion>1.0.0</BaseVersion>'),
			'Core.csproj': project('<PackageId>Acme</PackageId><Version>$(BaseVersion)</Version>'),
			'Json.csproj': project('<PackageId>Acme.Json</PackageId><Version>$(BaseVersion)-beta</Version>'),
		};
		const plan = planRelease(repository(files), discover(files), '2.0.0', ['pkg:nuget/Acme']);
		expect(Effect.runSync(Effect.flip(plan)).message)
			.toBe('The new version would also change packages outside the selection: pkg:nuget/Acme.Json');
	});
});

describe('nuget.org', () => {
	const packages = 'https://api.nuget.org/v3/registration5-gz-semver2';
	function site(pages: Record<string, unknown>): Fetcher {
		return async input => {
			const url = input instanceof Request ? input.url : String(input);
			return pages[url] === undefined ? new Response(null, { status: 404 }) : Response.json(pages[url]);
		};
	}
	const listing = (...entries: [version: string, listed: boolean][]) =>
		entries.map(([version, listed]) => ({ catalogEntry: { version, listed } }));

	async function check(reference: string, pages: Record<string, unknown>) {
		const publication = defined(referenceProbe(reference, '0.6.0'));
		return (await Effect.runPromise(verifyPublication(publication, site(pages))))._tag;
	}
	function published(pages: Record<string, unknown>) {
		const { packages: found } = discover({ 'Acme.csproj': project('<PackageId>Acme</PackageId>') });
		return Effect.runPromise(resolvePublished({
			packages: found,
			workflows: [],
			managers: [],
			diagnostics: [],
			publicationOrder: [],
		}, site(pages)));
	}
	async function latest(pages: Record<string, unknown>) {
		const [pkg] = (await published(pages)).packages;
		return [pkg?.publicationStatus, pkg?.published];
	}

	test('a listed version is published. The address has the name in lower case', async () => {
		const pages = { [`${packages}/kjanat.runny/0.6.0.json`]: { listed: true } };
		expect(await check('pkg:nuget/kjanat.Runny', pages)).toBe('Published');
	});

	test('a version that is not there yet is pending', async () => {
		expect(await check('pkg:nuget/kjanat.Runny', {})).toBe('Pending');
	});

	test('a failed check says why', async () => {
		const publication = defined(referenceProbe('pkg:nuget/kjanat.Runny', '0.6.0'));
		const outcome = await Effect.runPromise(
			verifyPublication(publication, () => Promise.reject(new Error('socket closed'))),
		);
		expect(outcome).toMatchObject({ _tag: 'LookupFailed', reason: 'socket closed' });
	});

	test('an answer without the expected fields says which one', async () => {
		const publication = defined(referenceProbe('pkg:nuget/kjanat.Runny', '0.6.0'));
		const pages = { [`${packages}/kjanat.runny/0.6.0.json`]: {} };
		const outcome = await Effect.runPromise(verifyPublication(publication, site(pages)));
		expect(outcome).toMatchObject({
			_tag: 'LookupFailed',
			reason: 'invalid registry response: Missing key\n  at ["listed"]',
		});
	});

	test('an unlisted version is rejected', async () => {
		const pages = { [`${packages}/kjanat.runny/0.6.0.json`]: { listed: false } };
		expect(await check('pkg:nuget/kjanat.Runny', pages)).toBe('Rejected');
	});

	test('GitHub Packages is not nuget.org', async () => {
		const pages = { [`${packages}/kjanat.runny/0.6.0.json`]: { listed: true } };
		expect(await check('pkg:nuget/kjanat.Runny?repository_url=https://nuget.pkg.github.com', pages))
			.toBe('Unverifiable');
	});

	test('the latest version is the newest stable one that is listed', async () => {
		const items = listing(['1.9.0', true], ['1.10.0', true], ['1.11.0', false], ['2.0.0-rc.1', true]);
		expect(await latest({ [`${packages}/acme/index.json`]: { items: [{ '@id': 'page', items }] } }))
			.toEqual(['published', '1.10.0']);
	});

	test('prerelease labels compare without their case, as NuGet does', async () => {
		const items = listing(['1.0.0-alpha', true], ['1.0.0-BETA', true]);
		expect(await latest({ [`${packages}/acme/index.json`]: { items: [{ '@id': 'page', items }] } }))
			.toEqual(['published', '1.0.0-BETA']);
	});

	test('a newest version with four numbers is reported, because Beepboop cannot release after it', async () => {
		const items = listing(['1.2.3', true], ['1.2.3.4', true], ['1.2.3.10', true], ['1.2.2.99', true]);
		const inventory = await published({ [`${packages}/acme/index.json`]: { items: [{ '@id': 'page', items }] } });
		expect([inventory.packages[0]?.publicationStatus, inventory.diagnostics.map(entry => entry.message)]).toEqual([
			'failed',
			['nuget:Acme: unsupported four-number version 1.2.3.10 from https://api.nuget.org/v3/registration5-gz-semver2/acme/index.json'],
		]);
	});

	test('a package with a long history has its versions on separate pages', async () => {
		const page = (name: string) => `${packages}/acme/page/${name}.json`;
		expect(
			await latest({
				[`${packages}/acme/index.json`]: { items: [{ '@id': page('old') }, { '@id': page('new') }] },
				[page('old')]: { items: listing(['1.0.0', true], ['1.1.0', true]) },
				[page('new')]: { items: listing(['2.0.0-rc.1', true]) },
			}),
		).toEqual(['published', '1.1.0']);
	});

	test('a stable version on an older page counts before a newer prerelease with four numbers', async () => {
		const page = (name: string) => `${packages}/acme/page/${name}.json`;
		expect(
			await latest({
				[`${packages}/acme/index.json`]: { items: [{ '@id': page('old') }, { '@id': page('new') }] },
				[page('old')]: { items: listing(['1.0.0', true]) },
				[page('new')]: { items: listing(['2.0.0.1-alpha', true]) },
			}),
		).toEqual(['published', '1.0.0']);
	});

	test('a package that does not exist is missing', async () => {
		expect(await latest({})).toEqual(['missing', undefined]);
	});
});

describe('a release with Beepboop', () => {
	let world: World;
	eachWorld(created => {
		world = created;
	});
	const manifest = (version: string) =>
		project(
			`<PackageId>Acme</PackageId><Version>${version}</Version><Description>A test package</Description><PackageReadmeFile>README.md</PackageReadmeFile><PackageLicenseExpression>MIT</PackageLicenseExpression><RepositoryUrl>https://github.com/octo/widget</RepositoryUrl>`,
		);

	test('a release PR sets the version in the project file, and the release waits for nuget.org', async () => {
		const onNuget = ['1.0.0'];
		world.network.serve('api.nuget.org', request => {
			const { pathname } = new URL(request.url);
			if (pathname.endsWith('/acme/index.json')) {
				return Response.json({
					items: [{ '@id': 'page', items: onNuget.map(version => ({ catalogEntry: { version, listed: true } })) }],
				});
			}
			return onNuget.some(version => pathname.endsWith(`/acme/${version}.json`))
				? Response.json({ listed: true })
				: new Response(null, { status: 404 });
		});
		const repository = widget(world.github);
		world.github.push(repository, {
			'src/Acme.csproj': manifest('1.0.0'),
			'.github/beepboop.json': JSON.stringify({
				managers: ['nuget', 'workflow'],
				streams: {
					main: {
						packages: ['pkg:nuget/Acme'],
						mustPublish: ['pkg:nuget/Acme'],
						prepare: { strategy: 'managed' },
						release: {
							publishWhen: 'approved-in-beepboop',
							workflow: { file: 'publish.yml', publications: ['pkg:nuget/Acme'] },
						},
					},
				},
			}),
		}, 'Publish to NuGet');
		const api = bearer(world, await world.cliSession());
		expect((await api('/api/repositories/discover', { repository: repository.name })).body)
			.toMatchObject({ inventory: { packages: [{ name: 'Acme', version: '1.0.0' }] }, diagnostics: [] });

		const request = { repositoryId: repository.id, stream: 'main', version: '1.1.0' };
		const { body: plan } = await api('/api/releases/plan', request);
		const prepared = await api('/api/releases/prepare', {
			...request,
			sourceSha: field(plan, 'sourceSha'),
			planId: field(plan, 'planId'),
		});
		expect(prepared.status).toBe(200);
		await world.wait(16_000);
		const pull = defined(repository.pulls[0]);
		const merged = world.github.merge(repository, pull.number);
		expect(world.github.file(repository, 'src/Acme.csproj')).toBe(manifest('1.1.0'));

		passChecks(repository, merged.sha);
		await world.push(repository);
		await world.wait(1_000);
		await approveRelease(api, merged.sha);
		await world.wait(16_000);
		const run = defined(repository.runs.at(-1));
		run.status = 'completed';
		run.conclusion = 'success';
		await world.workflowRun(repository, run, 'success', 'workflow_dispatch');
		await world.wait(16_000);
		expect(await only(api, 'release')).toMatchObject({ state: 'verifying', version: '1.1.0' });

		onNuget.push('1.1.0');
		await world.wait(120_000);
		expect(await only(api, 'release')).toMatchObject({ state: 'succeeded' });
	});
});
