import { Effect, Schema } from 'effect';
import { normalizedNugetVersion, nugetDiscoverer, nugetPackageIdPattern } from '@/discovery/domain/managers/nuget.ts';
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
/** The newest version that nuget.org lists. A prerelease counts only when there is no stable version. */
function newest(entries: typeof versions.Type): string | LookupFailure | typeof unpublished {
	const listed = entries.flatMap(({ catalogEntry: { version, listed } }) =>
		listed !== false && versionParts.test(version) ? [version] : []
	);
	const stable = listed.filter(version => !isPrerelease(version));
	const version = (stable.length ? stable : listed).toSorted(compareNugetVersions).at(-1);
	if (version === undefined) return unpublished;
	return versionParts.exec(version)?.[2] === undefined
		? version
		: new LookupFailure(`unsupported four-number version ${version}`);
}

export const nugetManager: Adapter<'nuget'> = {
	...nugetDiscoverer,
	latest: Effect.fnUntraced(function*(pkg, request) {
		let separate: string[] = [];
		const inline = yield* latestVersion(request, `${packages}/${pkg.name.toLowerCase()}/index.json`, body => {
			const index = safeDecode(versionIndex, body).data;
			if (!index) return new LookupFailure(invalidRegistryResponse);
			separate = index.items.flatMap(page => page.items ? [] : [page['@id']]);
			return newest(index.items.flatMap(page => page.items ?? []));
		});
		if (inline._tag === 'LookupFailed') return inline;
		let found = inline;
		for (const url of separate.toReversed()) {
			if (found._tag === 'Published' && !isPrerelease(found.version)) break;
			const page = yield* latestVersion(request, url, body => {
				const versions = safeDecode(versionPage, body).data?.items;
				return versions ? newest(versions) : new LookupFailure(invalidRegistryResponse);
			});
			if (page._tag === 'LookupFailed') return page;
			if (page._tag === 'Published' && (found._tag !== 'Published' || !isPrerelease(page.version))) found = page;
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
			const found = safeDecode(publishedVersion, yield* responseJson(response)).data;
			if (!found) return result.failed(invalidRegistryResponse);
			return found.listed ? result.published() : result.rejected();
		}).pipe(
			Effect.scoped,
			Effect.catch(error =>
				Effect.succeed(result.failed(decodeError(error instanceof ResponseReadError ? error.cause : error)))
			),
		);
	},
};
