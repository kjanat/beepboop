import { Effect, Schema } from 'effect';
import { npmPackageNamePattern } from '@/domain/catalog.ts';
import { DomainError, invalidRequest, precondition, upstream } from '@/domain/problems/domain-error.ts';
import { downloadFailure } from '@/domain/problems/download.ts';
import { bareSemverPattern, compareVersions } from '@/domain/semver.ts';
import { errorMessage } from '@/kernel/errors/refusal.ts';
import { responseJson, responseText } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { decodeWith } from '@/kernel/schema/decode.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { matchesPattern, mutableStruct, refined } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { distTagMatches, registryEntryMatches, registryRequest } from '@/publication/registries/verification.ts';

export const npmVersionEntry = mutableStruct({
	name: Schema.String,
	version: Schema.String,
	dist: mutableStruct({ integrity: Schema.String }),
});
const standaloneVersionEntry = mutableStruct({
	...npmVersionEntry.fields,
	stub: Schema.optional(Schema.Boolean),
});
const packument = mutableStruct({
	name: Schema.String,
	'dist-tags': Schema.Record(Schema.String, Schema.String),
	versions: Schema.Record(Schema.String, Schema.Unknown),
});
type Packument = Decoded<typeof packument>;

const npmPublicationTarget = mutableStruct({
	name: refined(Schema.String, value => npmPackageNamePattern.test(value), 'Invalid npm package name'),
	version: Schema.String.check(matchesPattern(bareSemverPattern)),
	digest: Schema.NonEmptyString,
	distTag: Schema.NonEmptyString,
	backfillTag: Schema.optional(Schema.NonEmptyString),
	allowNewer: Schema.Boolean,
	bootstrap: Schema.optional(Schema.Boolean),
});
export type NpmPublicationTarget = Decoded<typeof npmPublicationTarget>;

export function packageUrl(name: string) {
	return `https://registry.npmjs.org/${encodeURIComponent(name)}`;
}

function npmLookupFailure(name: string, cause: unknown): DomainError {
	return new DomainError({
		problem: { code: 'upstream', service: 'registry', retryable: true },
		message: `Could not read npm registry metadata for ${name}: ${errorMessage(cause)}`,
		cause,
	});
}

const metadata = Effect.fnUntraced(
	function*(name: string, request: Fetcher) {
		const response = yield* registryRequest(request, packageUrl(name), {
			headers: { Accept: 'application/vnd.npm.install-v1+json', 'Cache-Control': 'no-cache' },
		}).pipe(Effect.mapError(error => npmLookupFailure(name, error.cause ?? error)));
		if (response.status === 404) return undefined;
		if (!response.ok) {
			const failure = upstream(
				'registry',
				`Could not read npm registry metadata for ${name} (HTTP ${response.status})`,
			);
			const detail = yield* responseText(response, { maxBytes: 2048 }).pipe(
				Effect.map(body => body.replace(re2(/\bnpm_[A-Za-z0-9]*/g), '[REDACTED]').trim()),
				Effect.catchTag('ResponseReadError', error => Effect.succeed(errorMessage(error.cause))),
			);
			return yield* detail ? downloadFailure(detail, failure) : failure;
		}
		const body = yield* responseJson(response).pipe(Effect.mapError(error => npmLookupFailure(name, error.cause)));
		const decoded = yield* decodeWith(packument, body, error => npmLookupFailure(name, error));
		if (decoded.name !== name) {
			return yield* upstream('registry', `npm registry returned metadata for ${decoded.name}, expected ${name}`);
		}
		return decoded;
	},
	Effect.scoped,
);

export function registryEntry(entry: Decoded<typeof npmVersionEntry>) {
	return { name: entry.name, version: entry.version, digest: entry.dist.integrity, withdrawn: false };
}

function tagVersion(metadata: Packument, tag: string) {
	const tags = metadata['dist-tags'];
	return Object.hasOwn(tags, tag) ? tags[tag] : undefined;
}

const advancedTag = Effect.fnUntraced(function*(target: NpmPublicationTarget, found: Packument, tag: string) {
	const current = tagVersion(found, tag);
	if (current === undefined) return undefined;
	if (!bareSemverPattern.test(current)) {
		return yield* upstream(
			'registry',
			`npm dist-tag ${tag} for ${target.name} points to an invalid version: ${current}`,
		);
	}
	return compareVersions(current, target.version) > 0 ? current : undefined;
});

const checkPublishedVersion = Effect.fnUntraced(function*(target: NpmPublicationTarget, metadata: Packument) {
	const id = `${target.name}@${target.version}`;
	if (!Object.hasOwn(metadata.versions, target.version)) return yield* precondition(`${id} is not published`);
	const entry = yield* decodeWith(
		standaloneVersionEntry,
		metadata.versions[target.version],
		error => npmLookupFailure(id, error),
	);
	if (entry.stub === true) return yield* precondition(`${id} is not published (staged placeholder)`);
	if (!registryEntryMatches(target, registryEntry(entry))) {
		return yield* precondition(
			`Published ${id} has a different identity or integrity (expected ${target.digest}, got ${entry.name}@${entry.version} with ${entry.dist.integrity}); publish a new release version`,
		);
	}
	const current = tagVersion(metadata, target.distTag);
	if (!distTagMatches(target.version, current, target.allowNewer)) {
		return yield* precondition(
			`npm dist-tag ${target.distTag} points to ${
				current ?? 'nothing'
			}, expected ${target.version} for ${target.name}; review the tag before promoting explicitly (npm dist-tag add ${id} ${target.distTag})`,
		);
	}
});

/** Plan a standalone npm publication without treating a registry failure as absence. */
export const planNpmPublication = Effect.fnUntraced(
	function*(input: NpmPublicationTarget, request: Fetcher = platformFetch) {
		const target = yield* decodeWith(npmPublicationTarget, input, invalidRequest);
		if (target.backfillTag === target.distTag) {
			return yield* precondition('The backfill dist-tag must differ from the requested dist-tag');
		}
		const found = yield* metadata(target.name, request);
		if (!found) {
			if (!target.bootstrap) {
				return yield* precondition(
					`npm returned 404 for ${target.name}. Check the package name and visibility, or set bootstrap: 'true' for its first public publication.`,
				);
			}
			return { published: false, bootstrap: true, distTag: target.distTag };
		}
		const advanced = yield* advancedTag(target, found, target.distTag);
		if (Object.hasOwn(found.versions, target.version)) {
			// Prefer a completed explicit backfill on retries. Otherwise strict mode
			// checks the backfill channel, while allowNewer accepts an advanced normal
			// release channel without assuming that it used to be a backfill.
			const distTag = advanced && target.backfillTag
					&& (!target.allowNewer || tagVersion(found, target.backfillTag) === target.version)
				? target.backfillTag
				: target.distTag;
			yield* checkPublishedVersion({ ...target, distTag }, found);
			return { published: true, bootstrap: false, distTag };
		}
		if (advanced) {
			if (!target.backfillTag) {
				return yield* precondition(
					`npm dist-tag ${target.distTag} points to newer version ${advanced}; select a backfill dist-tag to publish ${target.version}`,
				);
			}
			const advancedBackfill = yield* advancedTag(target, found, target.backfillTag);
			if (advancedBackfill) {
				return yield* precondition(
					`npm backfill dist-tag ${target.backfillTag} points to newer version ${advancedBackfill}; select a separate backfill dist-tag to publish ${target.version}`,
				);
			}
			return { published: false, bootstrap: false, distTag: target.backfillTag };
		}
		return { published: false, bootstrap: false, distTag: target.distTag };
	},
);

/** Confirm immutable bytes and the requested installation channel independently. */
export const verifyNpmPublication = Effect.fnUntraced(
	function*(input: NpmPublicationTarget, request: Fetcher = platformFetch) {
		const target = yield* decodeWith(npmPublicationTarget, input, invalidRequest);
		const found = yield* metadata(target.name, request);
		if (!found) return yield* precondition(`${target.name}@${target.version} is not published`);
		yield* checkPublishedVersion(target, found);
	},
);
