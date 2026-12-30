// @bun
import { readFile } from "node:fs/promises";
import { TaggedError$1 as TaggedError, awaitWith, errorMessage } from "./host-environment-4fc41d00.js";
import { parseWith } from "./decode-6c9c6c97.js";
// packages/host/src/files.ts
var HostFailure = class extends TaggedError("HostFailure") {};
function hostFailure(message, cause) {
	return new HostFailure({
		message,
		cause
	});
}
const attemptPromise = awaitWith(hostFailure);
const parse = parseWith((cause) => hostFailure(errorMessage(cause), cause));
function readJson(path) {
	return attemptPromise(() => Bun.file(path).json());
}
function readText(path) {
	return attemptPromise(() => readFile(path, "utf8"));
}
export { HostFailure, attemptPromise, parse, readJson, readText };

//# sourceMappingURL=files-f891ec5c.js.map