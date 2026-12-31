// @bun
import { readFile } from "node:fs/promises";
import { TaggedError$1 as TaggedError, awaitWith, errorMessage } from "./host-environment-fc8e96b4.js";
import { parseWith } from "./decode-37c21145.js";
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

//# sourceMappingURL=files-21b977ae.js.map