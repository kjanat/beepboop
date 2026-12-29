import { Effect, Schema } from 'effect';
import { nugetDiscoverer, nugetPackageIdPattern } from '@/discovery/domain/managers/nuget.ts';
import { normalizedNugetVersion } from '@/discovery/domain/managers/nuget-version.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import { compareVersions, isPrerelease } from '@/domain/semver.ts';
import { ResponseReadError, responseJson } from '@/kernel/http/body.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { Adapter } from '@/publication/registries/registry.ts';
import {
	checkOutcomes,
	invalidRegistryResponse,
	LookupFailure,
	latestVersion,
	registryRequest,
	unconfirmed,
	unpublished,
} from '@/publication/registries/verification.ts';

const packages = 'https://api.nuget.org/v3/registration5-gz-semver2';
const publishedVersion = Schema.Struct({ listed: Schema.Boolean });
const versions = Schema.Array(Schema.Struct({
	catalogEntry: Schema.Struct({ version: Schema.String, listed: Schema.optional(Schema.Boolean) }),
}));
const versionPage = Schema.Struct({ items: versions });
/** nuget.org moves the versions of a package with a long history to separate pages. */
const versionIndex = Schema.Struct({
	items: Schema.Array(Schema.Struct({ '@id': Schema.String, items: Schema.optional(versions) })),
});

const versionParts = re2(/^(\d+\.\d+\.\d+)(?:\.(\d+))?(-[^+]+)?(?:\+.*)?$/);
/** NuGet versions can have a fourth number, and NuGet ignores the case of prerelease labels. Semver has neither. */
function compareNugetVersions(left: string, right: string): number {
	const [, a = '', aFourth = '0', aPrerelease = ''] = versionParts.exec(left) ?? [];
	const [, b = '', bFourth = '0', bPrerelease = ''] = versionParts.exec(right) ?? [];
	return compareVersions(a, b) || Number(aFourth) - Number(bFourth)
		|| compareVersions(`0.0.0${aPrerelease.toLowerCase()}`, `0.0.0${bPrerelease.toLowerCase()}`);
}
function listedVersions(entries: typeof versions.Type): string[] {
	return entries.flatMap(({ catalogEntry: { version, listed } }) =>
		listed !== false && versionParts.test(version) ? [version] : []
	);
}
/** The newest version. A prerelease counts only when there is no stable version. */
function newest(listed: string[]): string | LookupFailure | typeof unpublished {
	const stable = listed.filter(version => !isPrerelease(version));
	const version = (stable.length ? stable : listed).toSorted(compareNugetVersions).at(-1);
	if (version === undefined) return unpublished;
	return versionParts.exec(version)?.[2] === undefined
		? version
		: new LookupFailure(`unsupported four-number version ${version}`);
}
function invalidResponse(error: unknown): LookupFailure {
	return new LookupFailure(`${invalidRegistryResponse}: ${decodeError(error)}`);
}

export const nugetManager: Adapter<'nuget'> = {
	...nugetDiscoverer,
	latest: Effect.fnUntraced(function*(pkg, request) {
		const listed: string[] = [];
		const separate: string[] = [];
		const index = yield* latestVersion(request, `${packages}/${pkg.name.toLowerCase()}/index.json`, body => {
			const { data, error } = safeDecode(versionIndex, body);
			if (!data) return invalidResponse(error);
			for (const page of data.items) {
				if (page.items) listed.push(...listedVersions(page.items));
				else separate.push(page['@id']);
			}
			return newest(listed);
		});
		let found = index;
		for (const url of separate.toReversed()) {
			if (listed.some(version => !isPrerelease(version))) break;
			let read = false;
			const page = yield* latestVersion(request, url, body => {
				const { data, error } = safeDecode(versionPage, body);
				if (!data) return invalidResponse(error);
				read = true;
				listed.push(...listedVersions(data.items));
				return newest(listed);
			});
			if (read) found = page;
			else if (page._tag === 'LookupFailed') return page;
		}
		return found;
	}),
	verifyPublication(publication, request) {
		const url = `${packages}/${encodeURIComponent(publication.name.toLowerCase())}/${
			encodeURIComponent(normalizedNugetVersion(publication.version).toLowerCase())
		}.json`;
		const result = checkOutcomes(publication, url);
		if (!nugetPackageIdPattern.test(publication.name)) return Effect.succeed(result.rejected());
		return Effect.gen(function*() {
			const response = yield* registryRequest(request, url);
			const missing = unconfirmed(response, url);
			if (missing) return missing;
			const { data, error } = safeDecode(publishedVersion, yield* responseJson(response));
			if (!data) return result.failed(invalidResponse(error).reason);
			return data.listed ? result.published() : result.rejected();
		}).pipe(
			Effect.scoped,
			Effect.catch(error =>
				Effect.succeed(result.failed(decodeError(error instanceof ResponseReadError ? error.cause : error)))
			),
		);
	},
};
