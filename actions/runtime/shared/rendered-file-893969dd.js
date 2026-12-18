// @bun
import { writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Mr as sync, Xn as gen, Yn as fromResult, ir as mapError, t as hostEnvironment, zn as flatMap } from "./host-environment-cd153f10.js";
import { c as HostFailure, l as attemptPromise } from "./assets-7beb2065.js";
import { n as writeOutput, t as outputEntry } from "./github-output-c24c4998.js";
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
export { writeRendered as t };

//# sourceMappingURL=rendered-file-893969dd.js.map