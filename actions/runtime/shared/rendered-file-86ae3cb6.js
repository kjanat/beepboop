// @bun
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { flatMap, fromResult, gen, hostEnvironment, mapError, sync } from "./host-environment-aee49418.js";
import { HostFailure, attemptPromise } from "./assets-98b17458.js";
import { outputEntry, writeOutput } from "./github-output-1f70c6ad.js";
// packages/host/src/rendered-file.ts
function writeRendered(directory, rendered, log) {
	return gen(function* () {
		const { name, content } = yield* rendered.pipe(mapError((error) => new HostFailure({
			message: error.detail ?? error.message,
			cause: error
		})));
		const path = join(resolve(directory), name);
		yield* attemptPromise(() => writeFile(path, content, { flag: "wx" }));
		log(path);
		yield* (hostEnvironment().GITHUB_OUTPUT ? writeOutput("file", path) : fromResult(outputEntry("file", path)).pipe(flatMap((text) => sync(() => {
			process.stderr.write(text);
		})))).pipe(mapError((error) => new HostFailure({
			message: error.message,
			cause: error
		})));
	});
}
export { writeRendered };

//# sourceMappingURL=rendered-file-86ae3cb6.js.map