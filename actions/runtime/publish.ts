// @bun
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { Clock, mask, runWarning } from "./shared/workflow-commands-e53604ba.js";
import { NullOr, String as String$1, TaggedError$1 as TaggedError, Tuple, TupleWithRest, Union, Unknown, acquireRelease, acquireUseRelease, as, attemptWith, awaitWith, catchDecoding, decodeSync, errorMessage, failWith, flatMap, fnUntraced, forEach, fromResult, gen, getOrUndefined, map, mapError, matchesPattern, mutable, mutableArray, mutableRecord, mutableStruct, optional, promise, re2, result, runSync, scoped, sleep, splitFields, succeed, succeedSome, sync, tap, try_ as try_$1, try_$1 as try_, void_ } from "./shared/host-environment-edeb2c66.js";
import { attempt as attempt$1, claimStep, deprecatedLedgerPackageChannel, executionIdFrom, fail as fail$1, githubSecretNamePattern, nextStep, publishRunnerPaths, registryVariables, releasedState, required, runMain, settledStep } from "./shared/main-ca3b6301.js";
import { call, serviceOrigin } from "./shared/session-96591341.js";
import { textSchema } from "./shared/schema-result-f2e5a047.js";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, resolve } from "node:path";
import { decodeWith } from "./shared/decode-24b62ddf.js";
// packages/kernel/src/crypto/digest.ts
function hex(bytes) {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function digestHex(algorithm, data) {
	const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
	return hex(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)));
}
// packages/discovery/src/domain/analysis/metadata-fields.ts
const readmeFile = re2(/^readme(?:\.[^/]*)?$/i);
const licenseFile = re2(/^(?:licen[cs]e|copying)[^/]*$/i);
function filled(value) {
	return typeof value === "string" && value.trim() !== "";
}
function lacking(fields) {
	return Object.entries(fields).flatMap(([field, present]) => present ? [] : [field]);
}
// packages/host/src/process.ts
function terminate(child) {
	return promise(async () => {
		if (child.exitCode !== null || child.signalCode !== null) return;
		child.kill("SIGTERM");
		const escalation = setTimeout(() => child.kill("SIGKILL"), 1e3);
		try {
			await child.exited;
		} finally {
			clearTimeout(escalation);
		}
	});
}
// packages/kernel/src/crypto/sha256.ts
function sha256Hex(data) {
	return digestHex("SHA-256", data);
}
// packages/publication/src/runner/metadata.ts
const npmManifest = mutableStruct({
	name: Unknown,
	version: Unknown,
	description: Unknown,
	license: Unknown,
	repository: optional(Union([String$1, mutableStruct({ url: Unknown })])).pipe(catchDecoding(() => succeedSome(void 0))),
	main: optional(Unknown),
	module: optional(Unknown),
	types: optional(Unknown),
	typings: optional(Unknown),
	bin: optional(Unknown),
	exports: optional(Unknown),
	dependencies: optional(Unknown),
	optionalDependencies: optional(Unknown),
	peerDependencies: optional(Unknown)
});
function pythonMissing(metadata, licensed) {
	const [head = "", ...body] = metadata.replace(re2(/\r\n/g), "\n").split("\n\n");
	const headers = head.split("\n").flatMap((line) => {
		const match = re2(/^([\w-]+):\s*(.*)$/).exec(line);
		return match?.[1] && filled(match[2]) ? [match[1].toLowerCase()] : [];
	});
	const has = (...keys) => keys.some((key) => headers.includes(key));
	return lacking({
		README: filled(body.join("\n\n")) || has("description"),
		license: has("license", "license-expression", "license-file"),
		"a license file": licensed,
		urls: has("project-url", "home-page", "download-url")
	});
}
function pythonArchiveLicensed(file, entries) {
	if (!file.endsWith(".tar.gz")) return entries.some((entry) => re2(/\.dist-info\/(?:licenses\/[^/]|(?:licen[cs]e|copying)[^/]*$)/i).test(entry));
	return entries.some((entry) => {
		const inner = entry.slice(entry.indexOf("/") + 1);
		return licenseFile.test(inner) || re2(/^LICENSES\/[^/]/).test(inner);
	});
}
const mainProbes = [
	"",
	".js",
	".json",
	".node",
	"/index.js",
	"/index.json",
	"/index.node"
];
const declarationProbes = [
	"",
	".d.ts",
	".ts",
	".tsx",
	"/index.d.ts",
	"/index.ts",
	"/index.tsx"
];
function entryPoints(value) {
	if (typeof value === "string") return [{
		kind: "file",
		path: posix.normalize(value)
	}];
	return value !== null && typeof value === "object" ? Object.values(value).flatMap(entryPoints) : [];
}
function validTarget(value) {
	const forbidden = splitFields(value.slice(2), re2(/[/\\]/)).some((segment) => re2(/^(?:\.{1,2}|node_modules)$/i).test(segment.replace(re2(/%([0-9a-f]{2})/gi), (_, byte) => String.fromCharCode(parseInt(byte, 16)))));
	return value.startsWith("./") && !forbidden && new URL(value, "file:///package/").pathname.startsWith("/package/");
}
function exportTarget(value, pattern) {
	const { href, pathname, search, hash } = new URL(value, "file:///package/");
	const path = posix.normalize(pathname.slice(9));
	if (re2(/%2f|%5c/i).test(href)) return {
		kind: "unusable",
		value
	};
	const decoded = getOrUndefined(try_(() => decodeURIComponent(path)));
	if (pattern && path.includes("*")) return {
		kind: "target",
		entry: {
			kind: "pattern",
			path: decoded ?? path,
			parts: path.split("*"),
			suffix: search + hash
		}
	};
	return decoded === void 0 ? {
		kind: "unusable",
		value
	} : {
		kind: "target",
		entry: {
			kind: "file",
			path: decoded
		}
	};
}
function arrayIndex(key) {
	const index = Number(key);
	return String(index) === key && index >= 0 && index < 0xffffffff;
}
function conditionNames(value, into) {
	if (Array.isArray(value)) for (const fallback of value) conditionNames(fallback, into);
	else if (value !== null && typeof value === "object") for (const [condition, branch] of Object.entries(value)) {
		if (condition !== "default") into.add(condition);
		conditionNames(branch, into);
	}
	return into;
}
function namedLater(outer, later) {
	return conditionNames(later, new Set(outer));
}
function project(world, keep) {
	return {
		active: world.active.filter((name) => keep.has(name)),
		inactive: world.inactive.filter((name) => keep.has(name))
	};
}
function assume(world, condition, active) {
	return active ? {
		active: [...world.active, condition].sort(),
		inactive: world.inactive
	} : {
		active: world.active,
		inactive: [...world.inactive, condition].sort()
	};
}
function distinct(items, key) {
	return [...new Map(items.map((item) => [key(item), item])).values()];
}
const worldKey = (world) => JSON.stringify([world.active, world.inactive]);
function without(world, condition) {
	return {
		active: world.active.filter((name) => name !== condition),
		inactive: world.inactive.filter((name) => name !== condition)
	};
}
function narrower(specific, general) {
	return specific !== general && general.active.every((name) => specific.active.includes(name)) && general.inactive.every((name) => specific.inactive.includes(name));
}
function simplify(worlds) {
	const unique = distinct(worlds, worldKey);
	const keys = new Set(unique.map(worldKey));
	const merged = distinct(unique.map((world) => {
		const condition = [...world.active, ...world.inactive].find((name) => keys.has(worldKey(assume(without(world, name), name, !world.active.includes(name)))));
		return condition === void 0 ? world : without(world, condition);
	}), worldKey);
	const kept = merged.filter((world) => !merged.some((other) => narrower(world, other)));
	return kept.length < unique.length ? simplify(kept) : kept;
}
function simplifyPending(items) {
	const groups = /* @__PURE__ */ new Map();
	for (const item of items) {
		const key = JSON.stringify(item.resolution);
		const group = groups.get(key) ?? {
			resolution: item.resolution,
			worlds: []
		};
		group.worlds.push(item.world);
		groups.set(key, group);
	}
	return [...groups.values()].flatMap((group) => simplify(group.worlds).map((world) => ({
		world,
		resolution: group.resolution
	})));
}
function resolveTargets(value, world, pattern, outer) {
	const settle = (resolution) => ({
		chosen: [],
		pending: [{
			world: project(world, outer),
			resolution
		}]
	});
	if (typeof value === "string") return validTarget(value) ? {
		chosen: [exportTarget(value, pattern)],
		pending: []
	} : settle({
		kind: "invalid",
		value
	});
	if (value === null || Array.isArray(value) && value.length === 0) return settle({ kind: "excluded" });
	if (Array.isArray(value)) {
		const chosen = [];
		const thrown = [];
		let pending = [{
			world: project(world, namedLater(outer, value)),
			resolution: { kind: "unmatched" }
		}];
		for (const [index, fallback] of value.entries()) {
			const keep = namedLater(outer, value.slice(index + 1));
			const next = [];
			for (const previous of pending) {
				const resolved = resolveTargets(fallback, previous.world, pattern, keep);
				chosen.push(...resolved.chosen);
				for (const outcome of resolved.pending) {
					if (outcome.resolution.kind === "malformed") {
						thrown.push({
							world: project(outcome.world, outer),
							resolution: outcome.resolution
						});
						continue;
					}
					const resolution = outcome.resolution.kind === "unmatched" ? previous.resolution : outcome.resolution;
					next.push({
						world: project(outcome.world, keep),
						resolution
					});
				}
			}
			pending = simplifyPending(next);
		}
		return {
			chosen,
			pending: simplifyPending([...thrown, ...pending])
		};
	}
	if (typeof value !== "object") return settle({
		kind: "invalid",
		value
	});
	const numeric = Object.keys(value).find(arrayIndex);
	if (numeric !== void 0) return settle({
		kind: "malformed",
		reason: `numeric key ${JSON.stringify(numeric)}`
	});
	const entries = Object.entries(value);
	const chosen = [];
	const settled = [];
	let unmatched = [project(world, namedLater(outer, value))];
	for (const [index, [condition, branch]] of entries.entries()) {
		const keep = namedLater(outer, Object.fromEntries(entries.slice(index + 1)));
		const next = [];
		for (const current of unmatched) {
			const always = condition === "default" || current.active.includes(condition);
			if (!always && current.inactive.includes(condition)) {
				next.push(project(current, keep));
				continue;
			}
			if (!always) next.push(project(assume(current, condition, false), keep));
			const resolved = resolveTargets(branch, always ? current : assume(current, condition, true), pattern, keep);
			chosen.push(...resolved.chosen);
			for (const outcome of resolved.pending) if (outcome.resolution.kind === "unmatched") next.push(project(outcome.world, keep));
			else settled.push({
				world: project(outcome.world, outer),
				resolution: outcome.resolution
			});
		}
		unmatched = simplify(next);
	}
	return {
		chosen,
		pending: simplifyPending([...settled, ...unmatched.map((current) => ({
			world: project(current, outer),
			resolution: { kind: "unmatched" }
		}))])
	};
}
function exportResolutions(value, pattern) {
	const resolved = resolveTargets(value, {
		active: [],
		inactive: []
	}, pattern, /* @__PURE__ */ new Set());
	return [...resolved.chosen, ...resolved.pending.map((outcome) => outcome.resolution)];
}
function packageExports(field) {
	if (field === void 0) return [];
	if (field === null || typeof field !== "object" || Array.isArray(field)) return exportResolutions(field, false);
	const subpaths = Object.entries(field);
	const subpath = subpaths.find(([key]) => key.startsWith("."));
	const condition = subpaths.find(([key]) => !key.startsWith("."));
	if (subpath && condition) return [{
		kind: "malformed",
		reason: `subpath key ${JSON.stringify(subpath[0])} beside condition key ${JSON.stringify(condition[0])}`
	}];
	return subpath ? subpaths.flatMap(([key, value]) => exportResolutions(value, key.includes("*"))) : exportResolutions(field, false);
}
function urlByteLength(text) {
	return text.length - 2 * (re2(/%/g).match(text)?.length ?? 0);
}
function tripletOffset(length, partial) {
	return 3 * (length + (partial === 1 ? 1 : 0)) + partial;
}
function* wildcardSpellings(raw, partial, suffix) {
	const head = raw.slice(0, partial === 0 ? 0 : 3 - partial);
	const body = raw.slice(head.length).replace(re2(/%([\da-f]{2})/gi), (encoded, hex) => {
		const char = String.fromCharCode(parseInt(hex, 16));
		return re2(/^[\w./~-]$/).test(char) ? char : encoded;
	});
	const first = head.slice(0, 1);
	const second = head.slice(1);
	for (const leading of /* @__PURE__ */ new Set([
		head,
		head.toUpperCase(),
		first.toUpperCase() + second,
		first + second.toUpperCase()
	])) {
		const capture = leading + body;
		yield capture;
		if (suffix.includes("*")) for (const index of [0, 1]) {
			const digit = capture.charAt(index);
			if (re2(/^[\da-f]$/i).test(digit)) yield `${capture.slice(0, index)}%${digit.charCodeAt(0).toString(16)}${capture.slice(index + 1)}`;
		}
	}
}
function patternShipped(files, entry) {
	const [prefix = ""] = entry.parts;
	const [literalPrefix = ""] = prefix.split("%", 1);
	const fixedLength = entry.parts.reduce((sum, part) => sum + urlByteLength(part), 0);
	const prefixLength = urlByteLength(prefix);
	const partial = re2(/%[\da-f]?$/i).exec(prefix)?.[0]?.length ?? 0;
	const start = tripletOffset(prefixLength, partial);
	return [...files].some((file) => {
		if (!file.startsWith(literalPrefix)) return false;
		const bytes = Buffer.from(file);
		const captureLength = (bytes.length - fixedLength) / (entry.parts.length - 1);
		if (!Number.isInteger(captureLength) || start < 0 || start >= bytes.length * 3) return false;
		const triplets = bytes.toString("hex").replace(re2(/../g), "%$&");
		for (const tail of [
			0,
			1,
			2
		]) {
			const end = tripletOffset(prefixLength + captureLength, tail);
			if (end <= start || end > triplets.length) continue;
			for (const capture of wildcardSpellings(triplets.slice(start, end), partial, entry.suffix)) {
				if (!validTarget(`./${capture}`)) continue;
				const path = entry.parts.join(capture);
				if (re2(/%2f|%5c/i).test(path + entry.suffix.replaceAll("*", () => capture))) continue;
				if (getOrUndefined(try_(() => decodeURIComponent(path))) === file) return true;
			}
		}
		return false;
	});
}
function shipped(files, entry, probes) {
	if (entry.kind === "file") return (entry.path.endsWith("/") ? probes.filter((probe) => probe.startsWith("/")) : probes).some((probe) => files.has(posix.normalize(`${entry.path}${probe}`)));
	return patternShipped(files, entry);
}
function unresolved(field) {
	if (field === null || typeof field !== "object") return [];
	return Object.entries(field).flatMap(([name, range]) => typeof range === "string" && re2(/^(?:workspace|catalog):/).test(range) ? [`a published version for ${name} (${range})`] : []);
}
function exportProblem(resolution) {
	switch (resolution.kind) {
		case "invalid": return [`a valid exports target (found ${JSON.stringify(resolution.value)})`];
		case "unusable": return [`a resolvable exports target (found ${JSON.stringify(resolution.value)})`];
		case "malformed": return [`a valid exports map (found ${resolution.reason})`];
		default: return [];
	}
}
function npmMissing(files, manifest) {
	const repository = manifest.repository;
	const packed = new Set(files);
	const main = entryPoints(manifest.main).filter((entry) => !shipped(packed, entry, mainProbes));
	const declarations = [manifest.types, manifest.typings].flatMap((field) => entryPoints(field)).filter((entry) => !shipped(packed, entry, declarationProbes));
	const exports = packageExports(manifest.exports);
	const declared = [...[manifest.module, manifest.bin].flatMap((field) => entryPoints(field)), ...exports.flatMap((resolution) => resolution.kind === "target" ? [resolution.entry] : [])].filter((entry) => !shipped(packed, entry, [""]));
	return [
		...lacking({
			README: files.some((path) => readmeFile.test(path)),
			description: filled(manifest.description),
			license: filled(manifest.license),
			"a license file": files.some((path) => licenseFile.test(path)),
			repository: typeof repository === "string" ? filled(repository) : filled(repository?.url)
		}),
		...new Set([
			...main,
			...declarations,
			...declared
		].map((entry) => entry.path)),
		...new Set(exports.flatMap(exportProblem)),
		...[
			manifest.dependencies,
			manifest.optionalDependencies,
			manifest.peerDependencies
		].flatMap(unresolved)
	];
}
// packages/publication/src/runner/publish.ts
var RunnerFailure = class extends TaggedError("RunnerFailure") {};
function runnerFailure(message) {
	return new RunnerFailure({ message });
}
const fail = failWith(runnerFailure);
const attempt = attemptWith(runnerFailure);
const attemptAsync = awaitWith(runnerFailure);
const longestWait = 18e5;
const workspacePackers = [{
	lockfiles: ["bun.lock", "bun.lockb"],
	command: [
		"bun",
		"pm",
		"pack",
		"--destination"
	]
}, {
	lockfiles: ["pnpm-lock.yaml"],
	command: [
		"pnpm",
		"pack",
		"--pack-destination"
	]
}];
const packageAttempts = 8;
function sha256(path) {
	return fromResult(attempt(() => readFileSync(path))).pipe(flatMap((bytes) => attemptAsync(() => sha256Hex(bytes))));
}
function scratch(name) {
	return acquireRelease(sync(() => attempt(() => mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), `beepboop-${name.replace(re2(/[^\w.-]+/g), "-")}-`)))).pipe(flatMap(fromResult)), (directory) => sync(() => rmSync(directory, {
		recursive: true,
		force: true
	})));
}
const cargoMetadata = mutableStruct({
	target_directory: String$1,
	packages: mutableArray(mutableStruct({
		name: String$1,
		description: optional(NullOr(String$1)),
		license: optional(NullOr(String$1)),
		license_file: optional(NullOr(String$1)),
		repository: optional(NullOr(String$1))
	}))
});
const secretValues = mutableRecord(String$1, String$1);
const tarball = mutableStruct({
	filename: String$1,
	integrity: String$1,
	files: mutableArray(mutableStruct({ path: String$1 }))
});
const packed = mutable(TupleWithRest(Tuple([tarball]), [tarball]));
function checked(runner, command, cwd) {
	return runner.run(command, { cwd }).pipe(flatMap((result) => result.code === 0 ? succeed(result.stdout) : fail(`${command.slice(0, 2).join(" ")} exited ${result.code}\n${result.output.trim()}`)));
}
function packedManifest(runner, file) {
	return checked(runner, [
		"tar",
		"-xzOf",
		file,
		"package/package.json"
	], ".").pipe(flatMap((packaged) => fromResult(attempt(() => decodeSync(npmManifest, JSON.parse(packaged))))));
}
function tarballIndex(runner) {
	return gen(function* () {
		const index = /* @__PURE__ */ new Map();
		if (!runner.tarballs) return index;
		const directory = resolve(runner.tarballs);
		const names = yield* fromResult(attempt(() => readdirSync(directory).filter((name) => name.endsWith(".tgz")).sort()));
		for (const name of names) {
			const file = join(directory, name);
			const manifest = yield* packedManifest(runner, file);
			const key = `${String(manifest.name)}@${String(manifest.version)}`;
			if (index.has(key)) return yield* fail(`${runner.tarballs} holds two tarballs for ${key}`);
			index.set(key, file);
		}
		return index;
	});
}
function prebuilt(runner, file) {
	return gen(function* () {
		const files = (yield* checked(runner, [
			"tar",
			"-tzf",
			file
		], ".")).split("\n").map((line) => line.trim().replace(re2(/^package\//), "")).filter((line) => line !== "" && !line.endsWith("/"));
		const manifest = yield* packedManifest(runner, file);
		const bytes = yield* fromResult(attempt(() => readFileSync(file)));
		return {
			digest: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
			files: [file],
			missing: npmMissing(files, manifest)
		};
	});
}
function build(runner, pkg, toolchain, tarballs) {
	return gen(function* () {
		const dir = dirname(pkg.manifest);
		if (pkg.manager === "cargo") {
			yield* toolchain;
			const metadata = yield* checked(runner, [
				"cargo",
				"metadata",
				"--format-version",
				"1",
				"--no-deps",
				"--manifest-path",
				pkg.manifest
			], ".");
			const target = yield* fromResult(attempt(() => decodeSync(cargoMetadata, JSON.parse(metadata))));
			const listed = yield* checked(runner, [
				"cargo",
				"package",
				"--list",
				"--manifest-path",
				pkg.manifest
			], ".");
			const own = target.packages.find((entry) => entry.name === pkg.name);
			const lines = listed.split("\n").map((line) => line.trim());
			const missing = lacking({
				README: lines.some((line) => readmeFile.test(line)),
				description: filled(own?.description),
				license: filled(own?.license) || filled(own?.license_file),
				"a license file": lines.some((line) => licenseFile.test(line) || own?.license_file && [own.license_file, basename(own.license_file)].includes(line)),
				repository: filled(own?.repository)
			});
			yield* checked(runner, [
				"cargo",
				"package",
				"--manifest-path",
				pkg.manifest,
				"--locked"
			], ".");
			const file = join(target.target_directory, "package", `${pkg.name}-${pkg.version}.crate`);
			return {
				digest: yield* sha256(file),
				files: [file],
				missing
			};
		}
		if (pkg.manager === "pypi") {
			const out = yield* scratch(pkg.name);
			yield* checked(runner, [
				"uv",
				"build",
				"--project",
				dir,
				"--out-dir",
				out
			], ".");
			const files = yield* fromResult(attempt(() => readdirSync(out).sort().map((file) => join(out, file))));
			const sdist = files.find((file) => file.endsWith(".tar.gz")) ?? files[0];
			if (!sdist) return yield* fail(`uv build produced no distribution for ${pkg.name}`);
			const metadata = yield* checked(runner, sdist.endsWith(".tar.gz") ? [
				"tar",
				"-xzOf",
				sdist,
				`${basename(sdist, ".tar.gz")}/PKG-INFO`
			] : [
				"unzip",
				"-p",
				sdist,
				"*.dist-info/METADATA"
			], ".");
			const listings = yield* forEach(files, (file) => checked(runner, file.endsWith(".tar.gz") ? [
				"tar",
				"-tzf",
				file
			] : [
				"unzip",
				"-Z1",
				file
			], ".").pipe(map((listing) => pythonArchiveLicensed(file, listing.split("\n").map((line) => line.trim())))));
			return {
				digest: yield* sha256(sdist),
				files,
				missing: pythonMissing(metadata, listings.includes(true))
			};
		}
		const tarball = tarballs.get(`${pkg.name}@${pkg.version}`);
		if (tarball) return yield* prebuilt(runner, tarball);
		if (pkg.generated) return yield* fail(runner.tarballs ? `${runner.tarballs} holds no tarball for ${pkg.name} ${pkg.version}` : `${pkg.name} is generated; pass its tarball through the npm-tarballs input`);
		const out = yield* scratch(pkg.name);
		const packer = workspacePackers.find(({ lockfiles }) => lockfiles.some((file) => runner.exists(file)));
		if (packer) {
			yield* checked(runner, [...packer.command, out], dir);
			const written = yield* fromResult(attempt(() => readdirSync(out).filter((name) => name.endsWith(".tgz"))));
			const [file, ...extra] = written;
			if (!file || extra.length) return yield* fail(`${packer.command.join(" ")} wrote ${written.length} tarballs for ${pkg.name}`);
			return yield* prebuilt(runner, join(out, file));
		}
		const output = yield* checked(runner, [
			"npm",
			"pack",
			"--json",
			"--pack-destination",
			out
		], dir);
		const start = output.startsWith("[") ? 0 : output.lastIndexOf("\n[") + 1;
		const [first] = yield* fromResult(attempt(() => decodeSync(packed, JSON.parse(output.slice(start)))));
		const file = join(out, first.filename);
		const manifest = yield* packedManifest(runner, file);
		const missing = npmMissing(first.files.map((entry) => entry.path), manifest);
		return {
			digest: first.integrity,
			files: [file],
			missing
		};
	});
}
function publishCommand(pkg, artifact, provenance) {
	if (pkg.manager === "cargo") return {
		command: [
			"cargo",
			"publish",
			"--manifest-path",
			pkg.manifest,
			"--locked",
			"--no-verify"
		],
		cwd: "."
	};
	if (pkg.manager === "pypi") return {
		command: [
			"uv",
			"publish",
			"--check-url",
			"https://pypi.org/simple/",
			...artifact.files
		],
		cwd: "."
	};
	return {
		command: [
			"npm",
			"publish",
			...artifact.files,
			"--access",
			"public",
			...pkg.distTag ? ["--tag", pkg.distTag] : [],
			...provenance ? ["--provenance"] : []
		],
		cwd: dirname(pkg.manifest)
	};
}
const httpDate = String.raw`, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT`;
const retryAfter = re2(`try again after ((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)${httpDate})`, "i");
const retryHeader = re2(String.raw`retry-after:\s*(\d+|[A-Z][a-z]{2}${httpDate})`, "i");
function diagnostic(output) {
	const lines = splitFields(output.trim(), re2(/\r?\n/));
	const start = lines.findIndex((line) => re2(/^npm (?:error|ERR!)\s/i).test(line));
	if (start < 0) return lines.slice(-20).join("\n");
	const errors = lines.slice(start).filter((line) => !re2(/^npm notice\b/i).test(line));
	return (errors.length > 20 ? [
		...errors.slice(0, 10),
		"…",
		...errors.slice(-10)
	] : errors).join("\n");
}
function classify(result) {
	if (result.code === 0) return { outcome: "published" };
	if (re2(/\b429\b|too many requests/i).test(result.output)) {
		const after = retryAfter.exec(result.output)?.[1] ?? retryHeader.exec(result.output)?.[1];
		return {
			outcome: "rate-limited",
			...after ? { retryAfter: after } : {}
		};
	}
	return {
		outcome: "failed",
		message: diagnostic(result.output) || `exited ${result.code}`
	};
}
const registryNames = new Set(Object.values(registryVariables).flat());
function commandEnvironment(argv, ambient, mapped = {}) {
	const env = { ...ambient };
	for (const [manager, names] of Object.entries(registryVariables)) {
		const tool = manager === "pypi" ? "uv" : manager;
		if (argv[0] !== tool || argv[1] !== "publish" || names.some((name) => mapped[name] !== void 0)) for (const name of names) delete env[name];
	}
	return {
		...env,
		...mapped
	};
}
const credentialValues = (response) => decodeWith(secretValues, response, () => runnerFailure("Beepboop returned an invalid credentials response"));
const publicationEnvironment = fnUntraced(function* (runner, pkg) {
	const variables = registryVariables[pkg.manager];
	const mappings = Object.entries(runner.credentials).filter(([name]) => !registryNames.has(name) || variables.some((variable) => variable === name));
	const aliases = [...new Set(mappings.map(([, alias]) => alias))];
	const env = {};
	if (aliases.length) {
		const granted = yield* runner.call(publishRunnerPaths.credentials, {
			executionId: runner.executionId,
			aliases
		});
		const values = yield* credentialValues(granted);
		for (const value of Object.values(values)) yield* mask(value);
		for (const [name, alias] of mappings) {
			const value = values[alias];
			if (value === void 0) return yield* fail(`No credential was returned for ${name}`);
			env[name] = value;
		}
	}
	if (runner.registryAuth !== "job" && pkg.manager !== "pypi" && !variables.some((name) => env[name] !== void 0)) {
		const granted = yield* runner.call(publishRunnerPaths.credentials, {
			executionId: runner.executionId,
			aliases: [],
			purl: pkg.purl,
			registryToken: true
		});
		const { token, bootstrap } = yield* credentialValues(granted);
		const value = token ?? bootstrap;
		if (value) {
			yield* mask(value);
			for (const name of variables) env[name] = value;
		}
	}
	const npm = env.NODE_AUTH_TOKEN ?? env.NPM_TOKEN;
	if (npm) env["npm_config_//registry.npmjs.org/:_authToken"] = npm;
	return env;
});
function publishPackages(runner) {
	const step = (path, schema, body) => runner.call(path, {
		executionId: runner.executionId,
		...body
	}).pipe(tap((value) => sync(() => {
		const deprecated = deprecatedLedgerPackageChannel(value);
		if (deprecated) runner.log(`::warning::${deprecated}`);
	})), flatMap((value) => fromResult(attempt(() => decodeSync(schema, value))).pipe(mapError(() => new RunnerFailure({ message: `Beepboop answered ${path} with an unknown step` })))));
	const next = () => step(publishRunnerPaths.next, nextStep, {});
	const claim = (pkg, digest) => step(publishRunnerPaths.claim, claimStep, {
		purl: pkg.purl,
		digest
	});
	const report = (pkg, outcome) => step(publishRunnerPaths.report, settledStep, {
		purl: pkg.purl,
		...outcome,
		...outcome.outcome === "published" ? { moveOn: true } : {}
	});
	const show = (entry) => `${entry.state}${"error" in entry ? ` (${entry.error})` : ""}`;
	const deadline = runner.now() + longestWait;
	const sleep = (until, reason) => gen(function* () {
		const wait = until - runner.now();
		runner.log(`${reason}; waiting ${Math.ceil(Math.max(0, wait) / 1e3)}s`);
		if (wait > 0) yield* runner.sleep(wait);
	});
	const pause = (until, reason) => until > deadline ? succeed(false) : sleep(until, reason).pipe(as(true));
	let installed = false;
	const toolchain = gen(function* () {
		if (installed || !["rust-toolchain.toml", "rust-toolchain"].some((file) => runner.exists(file))) return;
		yield* checked(runner, [
			"rustup",
			"toolchain",
			"install"
		], ".");
		installed = true;
	});
	const one = (pkg, tarballs) => gen(function* () {
		runner.log(`Building ${pkg.name} ${pkg.version}`);
		const built = yield* result(build(runner, pkg, toolchain, tarballs));
		if (built._tag === "Failure") {
			const reported = yield* report(pkg, {
				outcome: "failed",
				message: built.failure.message
			});
			if (reported.kind === "settled") runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
			return;
		}
		const artifact = built.success;
		if (artifact.missing.length && !pkg.force) {
			const reported = yield* report(pkg, {
				outcome: "failed",
				message: `The ${pkg.name} ${pkg.version} package lacks ${artifact.missing.join(", ")}`
			});
			if (reported.kind === "settled") runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
			return;
		}
		for (;;) {
			const claimed = yield* claim(pkg, artifact.digest);
			if (claimed.kind === "publish") break;
			if (claimed.kind === "settled") {
				runner.log(`${pkg.name} ${pkg.version}: ${show(claimed.entry)}`);
				return;
			}
			if (!(yield* pause(claimed.until, claimed.reason))) return;
		}
		const environment = yield* result(publicationEnvironment(runner, pkg));
		if (environment._tag === "Failure") {
			const reported = yield* report(pkg, {
				outcome: "failed",
				stage: "credentials",
				message: `Could not resolve publication credentials: ${errorMessage(environment.failure)}`
			});
			runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
			return;
		}
		const { command, cwd } = publishCommand(pkg, artifact, runner.provenance);
		runner.log(`Publishing ${pkg.name} ${pkg.version}`);
		const result$1 = yield* result(runner.run(command, {
			cwd,
			env: environment.success
		}));
		const reported = yield* report(pkg, result$1._tag === "Success" ? classify(result$1.success) : {
			outcome: "failed",
			message: result$1.failure.message,
			stage: result$1.failure.stage
		});
		runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
	}).pipe(scoped);
	return gen(function* () {
		const tarballs = yield* tarballIndex(runner);
		const tries = /* @__PURE__ */ new Map();
		for (;;) {
			const handed = yield* next();
			if (handed.kind === "done") {
				for (const entry of handed.entries) if (!entry.required || releasedState(entry.state)) runner.log(`${entry.purl}: ${show(entry)}`);
				return handed.entries;
			}
			if (handed.kind === "wait") {
				if (yield* pause(handed.until, handed.reason)) continue;
				return yield* fail(`${handed.reason}; the next attempt is due after this run`);
			}
			const count = (tries.get(handed.package.purl) ?? 0) + 1;
			if (count > packageAttempts) return yield* fail(`${handed.package.purl} did not settle in this run`);
			tries.set(handed.package.purl, count);
			yield* one(handed.package, tarballs);
		}
	});
}
function requireAll(entries) {
	const missing = entries.filter((entry) => entry.required && !releasedState(entry.state));
	if (!missing.length) return void_;
	const details = missing.map((entry) => `${entry.purl} [${entry.state}]${"error" in entry ? `\n${diagnostic(entry.error)}` : ""}`);
	if (missing.some((entry) => "error" in entry && re2(/npm (?:error|ERR!) code TLOG_CREATE_ENTRY_ERROR/i).test(entry.error))) details.push("npm could not record publish provenance. Check https://status.npmjs.org/ before retrying the failed publish job.");
	return fail([`${missing.length} required publication${missing.length === 1 ? "" : "s"} did not publish:`, ...details].join("\n"));
}
function publicRepository(privateValue) {
	return privateValue === "false";
}
function command(argv, options) {
	return acquireUseRelease(try_$1({
		try: () => Bun.spawn(argv, {
			cwd: options.cwd,
			env: commandEnvironment(argv, process.env, options.env),
			stdout: "pipe",
			stderr: "pipe"
		}),
		catch: (cause) => new RunnerFailure({
			stage: "spawn",
			message: errorMessage(cause)
		})
	}), (child) => attemptAsync(async () => {
		const chunks = [], out = [];
		const drain = async (stream, sink, own) => {
			const decoder = new TextDecoder();
			for await (const chunk of stream) {
				sink.write(chunk);
				const text = decoder.decode(chunk, { stream: true });
				chunks.push(text);
				own?.push(text);
			}
		};
		await Promise.all([drain(child.stdout, process.stdout, out), drain(child.stderr, process.stderr)]);
		return {
			code: await child.exited,
			stdout: out.join(""),
			output: chunks.join("")
		};
	}), terminate);
}
// packages/actions/src/publish.ts
const credentialEnvironment = mutableRecord(String$1.check(matchesPattern(githubSecretNamePattern)), textSchema);
function credentialEnvironmentInput(environment) {
	if (!environment.DEPRECATED_CREDENTIALS) return environment.CREDENTIAL_ENV || "{}";
	runSync(runWarning("The credentials input of actions/publish is deprecated; use credential-env"));
	return environment.CREDENTIAL_ENV && environment.CREDENTIAL_ENV !== "{}" ? environment.CREDENTIAL_ENV : environment.DEPRECATED_CREDENTIALS;
}
const main = gen(function* () {
	const clock = yield* Clock;
	const environment = process.env;
	const origin = yield* serviceOrigin;
	const executionId = yield* fromResult(required({ EXECUTION_ID: executionIdFrom(environment) }, "EXECUTION_ID"));
	const registryAuth = environment.REGISTRY_AUTH || "auto";
	if (registryAuth !== "auto" && registryAuth !== "job") return yield* fail$1("registry-auth must be auto or job");
	yield* requireAll(yield* publishPackages({
		executionId,
		registryAuth,
		credentials: yield* fromResult(attempt$1(() => decodeSync(credentialEnvironment, JSON.parse(credentialEnvironmentInput(environment))))),
		provenance: publicRepository(environment.REPOSITORY_PRIVATE),
		...environment.NPM_TARBALLS ? { tarballs: environment.NPM_TARBALLS } : {},
		call: (path, body) => call(origin, path, body),
		run: command,
		sleep: (milliseconds) => sleep(milliseconds),
		exists: (path) => existsSync(path),
		now: () => clock.currentTimeMillisUnsafe(),
		log: (line) => console.log(line)
	}));
});
if (import.meta.main) await runMain(main);
export { credentialEnvironmentInput, main };

//# sourceMappingURL=publish.ts.map