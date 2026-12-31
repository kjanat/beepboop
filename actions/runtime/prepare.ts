// @bun
import { spawnSync } from "node:child_process";
import { appendFileSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { all, fromResult, gen$1 as gen, succeed$2 as succeed } from "./shared/host-environment-fc8e96b4.js";
import { applyEdits, preparationTarget, preparedLock, readText } from "./shared/preparation-files-574e3b4e.js";
import { attempt, isLockfile, refuse, required, runMain, workflowBeginPlannedEditView } from "./shared/main-60237fd8.js";
import { array, decode, record, sha, strings, text } from "./shared/schema-result-119c92d3.js";
// packages/host/src/git.ts
function git(args, options = {}) {
	const { stderr = "pipe", ...rest } = options;
	const result = spawnSync("git", args, {
		...rest,
		encoding: "utf8",
		stdio: [
			"pipe",
			"pipe",
			stderr
		]
	});
	const stdout = result.stdout ?? "";
	return result.status === 0 && result.error === void 0 ? {
		ok: true,
		stdout: stdout.trim(),
		stderr: result.stderr ?? ""
	} : {
		ok: false,
		stdout,
		stderr: result.stderr ?? "",
		status: result.status,
		signal: result.signal,
		...result.error === void 0 ? {} : { error: result.error.message }
	};
}
function checkoutAt(cwd, sha) {
	const head = git(["rev-parse", "HEAD"], { cwd });
	return head.ok && head.stdout === sha;
}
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
function preparation(source) {
	return gen(function* () {
		const input = yield* record(yield* attempt(() => JSON.parse(source)));
		const contextFile = input.contextFile;
		const context = typeof contextFile === "string" ? yield* record(yield* attempt(() => JSON.parse(readFileSync(contextFile, "utf8")))) : input;
		if (context.operation !== "prepare" || !context.plan || !context.id) return yield* refuse("Expected a preparation execution");
		const plan = yield* record(context.plan);
		return {
			id: yield* text(context.id),
			contextFile: typeof contextFile === "string" ? contextFile : void 0,
			sourceSha: yield* sha(context.sourceSha),
			edits: yield* all((yield* array(plan.edits)).map((edit) => decode(workflowBeginPlannedEditView, edit))),
			lockfiles: plan.lockfiles === void 0 ? void 0 : yield* strings(plan.lockfiles)
		};
	});
}
function prepare(environment) {
	return gen(function* () {
		const { id, sourceSha, edits, lockfiles, contextFile } = yield* preparation(yield* required(environment, "EXECUTION_CONTEXT"));
		const mode = yield* preparationMode(environment.PREPARATION_MODE);
		const workspace = yield* required(environment, "GITHUB_WORKSPACE");
		const root = yield* attempt(() => realpathSync(workspace));
		if (!checkoutAt(root, sourceSha)) return yield* refuse("Checkout must match the planned source commit");
		if (mode !== "submit") {
			yield* attempt(() => applyEdits(root, edits, contextFile));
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
			const planned = new Map(edits.map((edit) => [edit.path, edit]));
			const paths = /* @__PURE__ */ new Set([
				...planned.keys(),
				...lockfiles ?? [],
				...result.stdout.split("\0").filter(Boolean)
			]);
			const files = [];
			let lockBudget = 262144;
			for (const path of paths) {
				if (!planned.has(path) && !(lockfiles?.includes(path) ?? isLockfile(path))) return yield* refuse(`Prepared file is outside the release plan: ${path}`);
				const target = yield* attempt(() => preparationTarget(root, path));
				const splice = planned.get(path)?.splice;
				if (splice) {
					const hash = git([
						"hash-object",
						"--no-filters",
						"--",
						target
					], { cwd: root });
					if (!hash.ok) return yield* refuse(`Cannot hash ${path}: ${hash.error ?? hash.stderr}`);
					if (hash.stdout !== splice.afterOid) return yield* refuse(`${path} differs from the reviewed plan`);
					files.push({
						path,
						oid: hash.stdout
					});
				} else if (!planned.has(path)) {
					const file = yield* attempt(() => preparedLock(root, sourceSha, path, target, lockBudget));
					lockBudget -= Buffer.byteLength(JSON.stringify(file));
					files.push(file);
				} else files.push({
					path,
					content: yield* attempt(() => readText(target))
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