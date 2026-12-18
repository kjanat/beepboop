#!/usr/bin/env bun
// @bun
import { a as parseChecksums, d as readJson, f as readText, h as flag, i as https, m as command, n as checksumOf, o as releaseTag, p as cli, r as expand, s as stableVersion, t as assetName, u as parse } from "./shared/assets-7beb2065.js";
import { $ as Tuple, C as mutableStruct, Ct as mutable, D as strictStruct, N as re2, P as splitFields, Sr as runPromise, T as refined, X as String, Xn as gen, _ as decodeSync, _t as isMinLength, b as matchesPattern, nr as map, nt as Union, r as fromSync, wt as optional, x as mutableArray } from "./shared/host-environment-cd153f10.js";
import { t as writeRendered } from "./shared/rendered-file-893969dd.js";
import { d as textSchema } from "./shared/schema-result-78f62f07.js";
// packages/publication/src/distribution/scoop.ts
const executable = refined(textSchema, (path) => !re2(/^(?:[\\/]|[A-Za-z]:)/).test(path) && !splitFields(path, re2(/[\\/]/)).includes(".."), "Expected a relative path inside the archive");
const alias = refined(textSchema, (name) => !re2(/[\\/:]/).test(name) && name !== "." && name !== "..", "Expected a shim name without a path");
const architectures = [
	"64bit",
	"32bit",
	"arm64"
];
const scoopConfiguration = strictStruct({
	name: String.check(matchesPattern(/^[a-z0-9][a-z0-9._-]*$/)),
	description: textSchema,
	homepage: textSchema,
	license: textSchema,
	url: textSchema,
	architecture: refined(mutableStruct({
		"32bit": optional(textSchema),
		"64bit": optional(textSchema),
		arm64: optional(textSchema)
	}), (assets) => Object.keys(assets).length > 0, "Expected at least one architecture"),
	bin: mutableArray(Union([executable, mutable(Tuple([executable, alias]))])).check(isMinLength(1))
});
function generateManifest(options) {
	return gen(function* () {
		const config = yield* fromSync(() => decodeSync(scoopConfiguration, options.configuration));
		const version = options.version;
		const tag = yield* releaseTag(version, options.tag);
		const checksums = yield* parseChecksums(options.checksums);
		const architecture = {};
		for (const key of architectures) {
			const asset = config.architecture[key];
			if (asset === void 0) continue;
			const name = yield* assetName(asset, { version });
			architecture[key] = {
				url: yield* https(yield* expand(config.url, {
					version,
					tag: encodeURIComponent(tag),
					asset: encodeURIComponent(name)
				})),
				bin: config.bin,
				hash: yield* checksumOf(checksums, name)
			};
		}
		return `${JSON.stringify({
			version,
			architecture,
			homepage: yield* https(config.homepage),
			license: config.license,
			description: config.description
		}, null, 4)}\n`;
	});
}
// packages/publication/src/bins/scoop.ts
const generate = command("generate").description("Write a Scoop manifest for a published release").flag("config", flag.path({ type: "file" }).env().required().describe("Manifest metadata JSON file")).flag("version", flag.string({ pattern: stableVersion }).env().required().describe("Stable release version, MAJOR.MINOR.PATCH")).flag("tag", flag.string().env().describe("Release tag; defaults to v followed by the version")).flag("checksums", flag.path({ type: "file" }).env().required().describe("Release SHA-256 checksums file")).flag("out", flag.path({
	type: "directory",
	create: true
}).env().required().describe("Directory for the generated manifest")).action(({ flags, out }) => runPromise(gen(function* () {
	const configuration = yield* parse(scoopConfiguration, yield* readJson(flags.config));
	const checksums = yield* readText(flags.checksums);
	yield* writeRendered(flags.out, generateManifest({
		configuration,
		version: flags.version,
		tag: flags.tag || void 0,
		checksums
	}).pipe(map((content) => ({
		name: `${configuration.name}.json`,
		content
	}))), (line) => out.log(line));
})));
// packages/actions/src/generate-scoop.ts
await cli("beepboop-scoop").envPrefix("SCOOP_MANIFEST_").help({ flagSpelling: "kebab" }).description("Generate a Scoop manifest from manifest metadata and release checksums").default(generate, { route: true }).run();
export {};

//# sourceMappingURL=generate-scoop.ts.map