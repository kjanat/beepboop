// @bun
import { re2, splitFields } from "./host-environment-a011892f.js";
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
export { repositoryRelativePath, unsafeRelativePath };

//# sourceMappingURL=relative-path-9bb85d76.js.map