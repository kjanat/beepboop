import { statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { Effect, Schema } from 'effect';
import type { Environment } from '@/actions/protocol.ts';
import { attempt, executionIdFrom, fail, required } from '@/actions/protocol.ts';
import { npmPackageNamePattern } from '@/domain/catalog.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { semVer } from '@/domain/version.ts';
import { writeOutputTo } from '@/host/github-output.ts';
import { decodeSync, matchesPattern, mutableStruct } from '@/kernel/schema/structs.ts';
import type { NpmPublicationTarget } from '@/publication/registries/npm-publication.ts';
import { planNpmPublication, verifyNpmPublication } from '@/publication/registries/npm-publication.ts';
import { command, npmPublishCommand } from '@/publication/runner/publish.ts';

const packageName = Schema.String.check(Schema.makeFilter(value => npmPackageNamePattern.test(value), {
	expected: 'an npm package name',
}));
const integrity = Schema.String.check(matchesPattern(/^sha512-[A-Za-z0-9+/]{86}==$/));
const packedPackage = mutableStruct({ name: packageName, version: semVer, integrity });
// npm 11 returns an array; npm 12 keys the same metadata by package name.
const packResult = Schema.Union([Schema.Tuple([packedPackage]), Schema.Record(Schema.String, packedPackage)]);

export const inspectTarball = Effect.fnUntraced(function*(file: string, expected: string) {
	const path = resolve(file);
	const regular = yield* Effect.fromResult(attempt(() => statSync(path).isFile()));
	if (!regular) return yield* fail(`${path} is not a regular file`);
	const result = yield* command(
		[
			'npm',
			'--prefix',
			process.env.RUNNER_TEMP || tmpdir(),
			'pack',
			'--json',
			'--dry-run',
			'--offline',
			'--ignore-scripts',
			path,
		],
		{ cwd: '.' },
	);
	if (result.code !== 0) return yield* fail(`npm pack exited ${result.code}\n${result.output.trim()}`);
	const entries = yield* Effect.fromResult(
		attempt(() => Object.values(decodeSync(packResult, JSON.parse(result.stdout)))),
	);
	const [packed] = entries;
	if (entries.length !== 1 || !packed) {
		return yield* fail(`Expected one package from npm pack for ${path}, got ${entries.length}`);
	}
	if (expected !== packed.integrity) {
		return yield* fail(`${path} has integrity ${packed.integrity}, expected ${expected}`);
	}
	// npm's publisher drops SemVer build metadata from the registry version.
	const [version = packed.version] = packed.version.split('+', 1);
	return { ...packed, version, path };
});

const publicationOptions = mutableStruct({
	INTEGRITY: integrity,
	DIST_TAG: textSchema,
	ALLOW_NEWER: Schema.Literals(['true', 'false']),
});

export const standaloneNpm = Effect.fnUntraced(function*(mode: string | undefined, environment: Environment) {
	if (mode === 'npm-publish') {
		const name = yield* Effect.fromResult(attempt(() => decodeSync(packageName, environment.PACKAGE_NAME)));
		const distTag = yield* Effect.fromResult(attempt(() => decodeSync(textSchema, environment.DIST_TAG)));
		const tarball = yield* Effect.fromResult(required(environment, 'TARBALL'));
		const prefix = environment.RUNNER_TEMP || tmpdir();
		const result = yield* command(npmPublishCommand([tarball], distTag, true, { name, prefix }), { cwd: prefix });
		if (result.code !== 0) return yield* fail(`npm publish exited ${result.code}`);
		return;
	}
	const options = yield* Effect.fromResult(attempt(() => decodeSync(publicationOptions, environment)));
	const distTag = options.DIST_TAG;
	const allowNewer = options.ALLOW_NEWER === 'true';
	if (mode === 'plan') {
		if (executionIdFrom(environment) || environment.NPM_TARBALLS) {
			return yield* fail('tarball cannot be combined with a Beepboop execution or npm-tarballs');
		}
		const tarball = yield* Effect.fromResult(required(environment, 'TARBALL'));
		const packed = yield* inspectTarball(tarball, options.INTEGRITY);
		const bootstrap = yield* Effect.fromResult(
			attempt(() => decodeSync(Schema.Literals(['true', 'false']), environment.BOOTSTRAP ?? 'false')),
		);
		const plan = yield* planNpmPublication({
			name: packed.name,
			version: packed.version,
			digest: packed.integrity,
			distTag,
			allowNewer,
			bootstrap: bootstrap === 'true',
			...(environment.BACKFILL_TAG ? { backfillTag: environment.BACKFILL_TAG } : {}),
		});
		const outputs = {
			name: packed.name,
			version: packed.version,
			tarball: packed.path,
			'dist-tag': plan.distTag,
			published: String(plan.published),
			bootstrap: String(plan.bootstrap),
			registry: JSON.stringify({ ecosystem: 'npm', access: 'write', package: packed.name }),
		};
		for (const [name, value] of Object.entries(outputs)) {
			yield* writeOutputTo(environment.GITHUB_OUTPUT, name, value);
		}
		return;
	}
	if (mode === 'verify') {
		const target = yield* Effect.fromResult(attempt(() =>
			decodeSync(
				mutableStruct({ PACKAGE_NAME: packageName, VERSION: semVer }),
				environment,
			)
		));
		const publication: NpmPublicationTarget = {
			name: target.PACKAGE_NAME,
			version: target.VERSION,
			digest: options.INTEGRITY,
			distTag,
			allowNewer,
		};
		yield* verifyNpmPublication(publication);
		console.log(`Verified ${publication.name}@${publication.version} (${distTag})`);
		return;
	}
	return yield* fail('Expected plan or verify');
});
