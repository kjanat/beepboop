// @bun
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { flatMap, fromResult, gen, hostEnvironment, mapError, sync } from "./host-environment-fc8e96b4.js";
import { HostFailure, attemptPromise } from "./files-21b977ae.js";
import { outputEntry, writeOutput } from "./github-output-da0a23f5.js";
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

//# sourceMappingURL=rendered-file-454b6aa8.js.map