import { Effect } from 'effect';
import {
	goDiscoverer,
	isGoPseudoVersion,
	previousModulePath,
	splitModulePath,
} from '@/discovery/domain/managers/go.ts';
import { object } from '@/discovery/domain/managers/manifest-editing.ts';
import { responseJson } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import type { CheckOutcome } from '@/publication/registries/outcome.ts';
import type { Adapter } from '@/publication/registries/registry.ts';
import {
	checkOutcomes,
	latestVersion,
	registryRequest,
	unconfirmed,
	unpublished,
	verificationFailure,
} from '@/publication/registries/verification.ts';

export function escapeModule(value: string): string {
	return value.replace(re2(/[A-Z]/g), letter => `!${letter.toLowerCase()}`);
}
function verifyModule(publication: Publication, request: Fetcher): Effect.Effect<CheckOutcome> {
	const version = `v${publication.version.replace(re2(/^v/), '')}`;
	const url = `https://proxy.golang.org/${escapeModule(publication.name)}/@v/${escapeModule(version)}.info`;
	const result = checkOutcomes(publication, url);
	return Effect.gen(function*() {
		const response = yield* registryRequest(request, url);
		if (response.status === 410) return result.pending();
		const missing = unconfirmed(response, url);
		if (missing) return missing;
		const info = object(yield* responseJson(response));
		const hash = object(info.Origin).Hash;
		if (info.Version !== version || (publication.digest && typeof hash === 'string' && hash !== publication.digest)) {
			return result.rejected();
		}
		if (typeof hash !== 'string') return publication.digest ? result.failed('no origin hash') : result.published();
		return result.published(hash);
	}).pipe(Effect.scoped, Effect.orElseSucceed(() => result.failed(verificationFailure)));
}

export const goManager: Adapter<'go'> = {
	...goDiscoverer,
	latest(pkg, request) {
		const split = splitModulePath(pkg.name);
		const previousPath = split && previousModulePath(split);
		const lookup = (name: string) =>
			latestVersion(
				request,
				`https://proxy.golang.org/${escapeModule(name)}/@latest`,
				body => {
					const version = object(body).Version;
					const module = splitModulePath(name);
					// The proxy makes up a version from the last commit for a module without a release.
					if (typeof version === 'string' && isGoPseudoVersion(version)) return unpublished;
					return typeof version === 'string' && re2(/^v\d/).test(version)
							&& module?.majors.includes(Number(version.slice(1).split('.')[0]))
						? version
						: undefined;
				},
			);
		return Effect.all([lookup(pkg.name), previousPath ? lookup(previousPath) : Effect.undefined], {
			concurrency: ioConcurrency,
		}).pipe(Effect.map(([current, previous]) => {
			// Without a release of its own, the module continues from the one before it. So a lookup of
			// that one which failed is a failure of this one, and no first release.
			if (current._tag === 'Missing' && previous?._tag === 'LookupFailed') return previous;
			return previous?._tag === 'Published' && previousPath
				? { ...current, previousModule: { name: previousPath, version: previous.version } }
				: current;
		}));
	},
	verifyPublication: verifyModule,
};
