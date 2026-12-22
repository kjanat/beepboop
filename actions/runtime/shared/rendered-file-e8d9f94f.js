// @bun
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { flatMap, fromResult, gen, hostEnvironment, mapError, sync } from "./host-environment-edeb2c66.js";
import { HostFailure, attemptPromise } from "./assets-82e43d51.js";
import { outputEntry, writeOutput } from "./github-output-1b9835bc.js";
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

//# sourceMappingURL=rendered-file-e8d9f94f.js.map