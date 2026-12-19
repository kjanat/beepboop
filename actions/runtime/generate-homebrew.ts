#!/usr/bin/env bun
// @bun
import { a as parseChecksums, d as readJson, f as readText, h as flag, i as https, m as command, n as checksumOf, o as releaseTag, p as cli, r as expand, s as stableVersion, t as assetName, u as parse } from "./shared/assets-7beb2065.js";
import { D as strictStruct, N as re2, Sr as runPromise, T as refined, V as Literals, X as String, Xn as gen, _ as decodeSync, _t as isMinLength, b as matchesPattern, nr as map, p as precondition, r as fromSync, wt as optional, x as mutableArray } from "./shared/host-environment-cd153f10.js";
import { t as writeRendered } from "./shared/rendered-file-893969dd.js";
import { d as textSchema } from "./shared/schema-result-78f62f07.js";
// packages/publication/src/distribution/homebrew.ts
const stagedPath = refined(textSchema, (path) => !path.startsWith("/") && !path.split("/").some((part) => part === ".." || part === ""), "Expected a relative path inside the staged cask");
const platform = strictStruct({
	arm: textSchema,
	intel: textSchema,
	caveats: optional(textSchema)
});
const shells = [
	"bash",
	"zsh",
	"fish",
	"pwsh"
];
const completionDirectories = {
	bash: "etc/bash_completion.d",
	zsh: "share/zsh/site-functions",
	fish: "share/fish/vendor_completions.d",
	pwsh: "share/pwsh/completions"
};
const homebrewConfiguration = refined(strictStruct({
	token: String.check(matchesPattern(/^[a-z0-9][a-z0-9-]*$/)),
	name: textSchema,
	desc: textSchema,
	homepage: textSchema,
	url: textSchema,
	verified: optional(textSchema),
	macos: optional(platform),
	linux: optional(platform),
	naked: optional(strictStruct({
		glob: textSchema,
		name: stagedPath
	})),
	binaries: mutableArray(strictStruct({
		path: stagedPath,
		target: optional(stagedPath)
	})).check(isMinLength(1)),
	completions: optional(strictStruct({
		executable: stagedPath,
		arguments: mutableArray(textSchema).check(isMinLength(1)),
		shells: mutableArray(Literals(shells)).check(isMinLength(1))
	})),
	caveats: optional(textSchema)
}), (config) => config.macos !== void 0 || config.linux !== void 0, "Expected macos or linux assets");
const symbolicVersion = "#{version}";
function ruby(value) {
	return `"${value.replaceAll("\\", "\\\\").replaceAll("\"", "\\\"").replaceAll("#{", "\\#{")}"`;
}
function nest(lines) {
	return lines.map((line) => line ? `  ${line}` : line);
}
function block(head, body) {
	return [
		`${head} do`,
		...nest(body),
		"end"
	];
}
function sections(...groups) {
	return groups.filter((group) => group.length).flatMap((group, index) => index ? ["", ...group] : [...group]);
}
function escapeRegex(value) {
	return value.replace(re2(/[.*+?^${}()|[\]\\/]/g), "\\$&");
}
function livecheck(version, tag) {
	const [prefix = "", suffix = ""] = tag.split(version);
	return block("livecheck", [
		"url :url",
		...suffix === "" && (prefix === "" || prefix === "v") ? [] : [`regex(/^${escapeRegex(prefix)}(\\d+(?:\\.\\d+)+)${escapeRegex(suffix)}$/i)`],
		"strategy :github_latest"
	]);
}
function variant(config, asset, checksums, version, tag) {
	return gen(function* () {
		const name = yield* assetName(asset, { version });
		const sha256 = yield* checksumOf(checksums, name);
		yield* https(yield* expand(config.url, {
			version,
			tag: encodeURIComponent(tag),
			asset: encodeURIComponent(name)
		}));
		const url = yield* expand(config.url, {
			version: symbolicVersion,
			tag: encodeURIComponent(tag).replaceAll(version, symbolicVersion),
			asset: encodeURIComponent(yield* assetName(asset, { version: symbolicVersion })).replaceAll(encodeURIComponent(symbolicVersion), symbolicVersion)
		});
		return [
			`version ${ruby(version)}`,
			`sha256 ${ruby(sha256)}`,
			...config.verified ? [`url ${ruby(url).replaceAll(`\\${symbolicVersion}`, symbolicVersion)},`, `    verified: ${ruby(config.verified)}`] : [`url ${ruby(url).replaceAll(`\\${symbolicVersion}`, symbolicVersion)}`]
		];
	});
}
function generateCask(options) {
	return gen(function* () {
		const config = yield* fromSync(() => decodeSync(homebrewConfiguration, options.configuration));
		const version = options.version;
		const tag = yield* releaseTag(version, options.tag);
		if (!tag.includes(version)) return yield* precondition(`Release tag ${tag} does not contain ${version}`);
		const checksums = yield* parseChecksums(options.checksums);
		yield* https(config.homepage);
		const platforms = [];
		for (const [os, assets] of [["on_macos", config.macos], ["on_linux", config.linux]]) {
			if (!assets) continue;
			const arm = yield* variant(config, assets.arm, checksums, version, tag);
			const intel = yield* variant(config, assets.intel, checksums, version, tag);
			platforms.push(...block(os, [
				...block("on_arm", arm),
				...block("on_intel", intel),
				...assets.caveats ? [`caveats ${ruby(assets.caveats)}`] : []
			]));
		}
		const completions = config.completions;
		const call = "generate_completions_from_executable";
		const artifacts = [
			...config.naked ? ["container type: :naked"] : [],
			...config.binaries.map((binary) => `binary ${ruby(binary.path)}${binary.target ? `, target: ${ruby(binary.target)}` : ""}`),
			...completions ? [
				`${call} ${[completions.executable, ...completions.arguments].map(ruby).join(", ")},`,
				`${" ".repeat(37)}base_name: ${ruby(completions.executable.split("/").at(-1) ?? "")},`,
				`${" ".repeat(37)}shells:    [${completions.shells.map((shell) => `:${shell}`).join(", ")}]`
			] : []
		];
		const steps = [
			...config.naked ? [`move ${ruby(config.naked.glob)}, ${ruby(config.naked.name)}, source_glob: true`, `set_permissions ${ruby(config.naked.name)}, "755", recursive: false`] : [],
			...(completions?.shells ?? []).map((shell) => `mkdir_p ${ruby(completionDirectories[shell])}, base: :homebrew_prefix`),
			...config.macos ? block("on_macos", ["run \"/usr/bin/xattr\", args: [\"-dr\", \"com.apple.quarantine\", \"{{staged_path}}\"]"]) : []
		];
		const body = sections(platforms, [
			`name ${ruby(config.name)}`,
			`desc ${ruby(config.desc)}`,
			`homepage ${ruby(config.homepage)}`
		], livecheck(version, tag), artifacts, steps.length ? block("preflight_steps", steps) : [], config.caveats ? [`caveats ${ruby(config.caveats)}`] : [], ["zap :not_required"]);
		return [
			"# frozen_string_literal: true",
			"",
			...block(`cask ${ruby(config.token)}`, body),
			""
		].join("\n");
	});
}
// packages/publication/src/bins/homebrew.ts
const generate = command("generate").description("Write a Homebrew cask for a published release").flag("config", flag.path({ type: "file" }).env().required().describe("Cask metadata JSON file")).flag("version", flag.string({ pattern: stableVersion }).env().required().describe("Stable release version, MAJOR.MINOR.PATCH")).flag("tag", flag.string().env().describe("Release tag; defaults to v followed by the version")).flag("checksums", flag.path({ type: "file" }).env().required().describe("Release SHA-256 checksums file")).flag("out", flag.path({
	type: "directory",
	create: true
}).env().required().describe("Directory for the generated cask")).action(({ flags, out }) => runPromise(gen(function* () {
	const configuration = yield* parse(homebrewConfiguration, yield* readJson(flags.config));
	const checksums = yield* readText(flags.checksums);
	yield* writeRendered(flags.out, generateCask({
		configuration,
		version: flags.version,
		tag: flags.tag || void 0,
		checksums
	}).pipe(map((content) => ({
		name: `${configuration.token}.rb`,
		content
	}))), (line) => out.log(line));
})));
// packages/actions/src/generate-homebrew.ts
await cli("beepboop-homebrew").envPrefix("HOMEBREW_CASK_").help({ flagSpelling: "kebab" }).description("Generate a Homebrew cask from cask metadata and release checksums").default(generate, { route: true }).run();
export {};

//# sourceMappingURL=generate-homebrew.ts.map