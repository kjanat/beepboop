// @bun
import { appendFileSync } from "node:fs";
import { TaggedError$1 as TaggedError, fail$3 as fail, fromResult, gen, hostEnvironment, re2, succeed$2 as succeed, suspend, try_ } from "./host-environment-edeb2c66.js";
// packages/host/src/github-output.ts
var OutputFailure = class extends TaggedError("OutputFailure") {};
function outputEntry(name, value) {
	if (!re2(/^[a-zA-Z_][a-zA-Z0-9_-]*$/).test(name)) return fail(new OutputFailure({ message: `Invalid output name: ${name}` }));
	const marker = `value_${crypto.randomUUID()}`;
	return succeed(`${name}<<${marker}\n${value}\n${marker}\n`);
}
function writeOutput(name, value) {
	return suspend(() => writeOutputTo(hostEnvironment().GITHUB_OUTPUT, name, value));
}
function writeOutputTo(file, name, value) {
	return gen(function* () {
		if (!file) return yield* new OutputFailure({ message: "GITHUB_OUTPUT is required" });
		const entry = yield* fromResult(outputEntry(name, value));
		yield* try_({
			try: () => appendFileSync(file, entry),
			catch: (error) => new OutputFailure({ message: error instanceof Error ? error.message : String(error) })
		});
	});
}
export { outputEntry, writeOutput, writeOutputTo };

//# sourceMappingURL=github-output-1b9835bc.js.map