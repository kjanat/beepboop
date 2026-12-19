// @bun
import { N as re2, P as splitFields } from "./host-environment-cd153f10.js";
// packages/kernel/src/path/relative-path.ts
function hasPathSegment(path, segments) {
	return splitFields(path, re2(/[\\/]/)).some((part) => segments.includes(part));
}
function unsafeRelativePath(path, segments) {
	return re2(/^[\\/]|^[A-Za-z]:/).test(path) || hasPathSegment(path, segments);
}
function repositoryRelativePath(path) {
	return path.length > 0 && !re2(/^\/|^[A-Za-z]:|[\\\0]/).test(path) && path.split("/").every((part) => part !== "" && part !== "." && part !== ".." && part.toLowerCase() !== ".git");
}
export { repositoryRelativePath as n, unsafeRelativePath as r, hasPathSegment as t };

//# sourceMappingURL=relative-path-8911a90c.js.map