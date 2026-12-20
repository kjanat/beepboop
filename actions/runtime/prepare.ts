// @bun
import { spawnSync } from "node:child_process";
import { appendFileSync, closeSync, constants, existsSync, lstatSync, openSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { all, flatMap$2 as flatMap, fromResult, gen$1 as gen, succeed$2 as succeed } from "./shared/host-environment-604b0413.js";
import { attempt, refuse, required, runMain } from "./shared/main-e3d620b9.js";
import { array, record, sha, string, strings, text } from "./shared/schema-result-2cb3c3c2.js";
import { checkoutAt } from "./shared/git-af072ceb.js";
import { hasPathSegment } from "./shared/relative-path-94b3325b.js";
// packages/actions/src/prepare.ts
const preparationModes = [
	"apply",
	"submit",
	"combined"
];
function preparationMode(value) {
	const mode = preparationModes.find((candidate) => candidate === value);
	return mode ? succeed(mode) : refuse("Preparation mode must be apply, submit or combined");
}
function plannedEdit(value) {
	return gen(function* () {
		const edit = yield* record(value);
		return {
			path: yield* text(edit.path),
			before: yield* string(edit.before),
			after: yield* string(edit.after)
		};
	});
}
function preparation(source) {
	return gen(function* () {
		const input = yield* record(yield* attempt(() => JSON.parse(source)));
		const contextFile = input.contextFile;
		const context = typeof contextFile === "string" ? yield* record(yield* attempt(() => JSON.parse(readFileSync(contextFile, "utf8")))) : input;
		if (context.operation !== "prepare" || !context.plan || !context.id) return yield* refuse("Expected a preparation execution");
		const plan = yield* record(context.plan);
		return {
			id: yield* text(context.id),
			sourceSha: yield* sha(context.sourceSha),
			edits: yield* all((yield* array(plan.edits)).map(plannedEdit)),
			lockfiles: plan.lockfiles === void 0 ? [] : yield* strings(plan.lockfiles)
		};
	});
}
function safe(root, path) {
	if (isAbsolute(path) || hasPathSegment(path, ["..", ".git"])) return refuse("Unsafe planned edit path");
	return attempt(() => {
		const target = resolve(root, path), parent = realpathSync(dirname(target));
		const part = relative(root, parent);
		return {
			target,
			escapes: part === ".." || part.startsWith("../") || isAbsolute(part) || existsSync(target) && lstatSync(target).isSymbolicLink()
		};
	}).pipe(flatMap(({ target, escapes }) => escapes ? refuse("Planned edit escapes the checkout") : succeed(target)));
}
function overwrite(target, content) {
	return attempt(() => {
		const descriptor = openSync(target, constants.O_WRONLY | constants.O_TRUNC | constants.O_NOFOLLOW);
		try {
			writeFileSync(descriptor, content);
		} finally {
			closeSync(descriptor);
		}
	});
}
function prepare(environment) {
	return gen(function* () {
		const { id, sourceSha, edits, lockfiles } = yield* preparation(yield* required(environment, "EXECUTION_CONTEXT"));
		const mode = yield* preparationMode(environment.PREPARATION_MODE);
		const workspace = yield* required(environment, "GITHUB_WORKSPACE");
		const root = yield* attempt(() => realpathSync(workspace));
		if (!checkoutAt(root, sourceSha)) return yield* refuse("Checkout must match the planned source commit");
		if (mode !== "submit") {
			for (const edit of edits) {
				const target = yield* safe(root, edit.path);
				if ((yield* attempt(() => readFileSync(target, "utf8"))) !== edit.before) return yield* refuse(`${edit.path} changed since planning`);
			}
			for (const edit of edits) yield* overwrite(yield* safe(root, edit.path), edit.after);
			console.log(`Applied ${edits.length} planned edits.`);
		}
		if (mode !== "apply") {
			const result = spawnSync("git", [
				"diff",
				"--name-only",
				"-z",
				"HEAD"
			], {
				cwd: root,
				encoding: "utf8"
			});
			if (result.status !== 0) return yield* refuse("Cannot inspect prepared changes");
			const paths = /* @__PURE__ */ new Set([
				...edits.map((edit) => edit.path),
				...lockfiles,
				...result.stdout.split("\0").filter(Boolean)
			]);
			const files = [];
			for (const path of paths) {
				const target = yield* safe(root, path);
				files.push({
					path,
					content: yield* attempt(() => readFileSync(target, "utf8"))
				});
			}
			const target = join(yield* required(environment, "RUNNER_TEMP"), `prepared-files-${id}.json`);
			const variables = yield* required(environment, "GITHUB_ENV");
			yield* attempt(() => writeFileSync(target, JSON.stringify({
				executionId: id,
				files
			}), { mode: 384 }));
			yield* attempt(() => appendFileSync(variables, `PREPARED_FILE=${target}\n`));
		}
	});
}
if (import.meta.main) await runMain(fromResult(prepare(process.env)));
export { preparationMode };

//# sourceMappingURL=prepare.ts.map