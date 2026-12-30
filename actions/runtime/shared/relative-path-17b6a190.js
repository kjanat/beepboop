// @bun
import { re2, splitFields } from "./host-environment-545115b8.js";
// packages/kernel/src/path/relative-path.ts
function hasPathSegment(path, segments) {
	return splitFields(path, re2(/[\\/]/)).some((part) => segments.includes(part));
}
function unsafeRelativePath(path, segments) {
	return re2(/^[\\/]|^[A-Za-z]:/).test(path) || hasPathSegment(path, segments);
}
const invalidRepositoryPathPattern = /^[A-Za-z]:|[\\\0]|(?:^|\/)(?:\.{0,2}|\.[gG][iI][tT])(?:\/|$)/;
function repositoryRelativePath(path) {
	return !re2(invalidRepositoryPathPattern).test(path);
}
export { invalidRepositoryPathPattern, repositoryRelativePath, unsafeRelativePath };

//# sourceMappingURL=relative-path-17b6a190.js.map