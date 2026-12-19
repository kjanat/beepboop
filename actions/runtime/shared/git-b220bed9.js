// @bun
import { spawnSync } from "node:child_process";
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
export { git as n, checkoutAt as t };

//# sourceMappingURL=git-b220bed9.js.map