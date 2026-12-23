// @bun
import { createHash } from "node:crypto";
const maxVersionFileBytes = 4194304;
const inlineEditLimit = 32768;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", {
	fatal: true,
	ignoreBOM: true
});
function blobOid(bytes) {
	return createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
}
function digestText(text) {
	return blobOid(encoder.encode(text));
}
function matchesOutput(edit, actual) {
	return actual !== void 0 && (edit.splice ? digestText(actual) === edit.splice.afterOid : actual === edit.after);
}
function expandEdit(edit, source) {
	const s = edit.splice;
	if (!s) {
		if (edit.before !== source) throw new Error(`${edit.path} changed since planning`);
		return edit;
	}
	if (s.artifact) throw new Error(`Unresolved preparation artifact: ${edit.path}`);
	const bytes = encoder.encode(source);
	if (s.size !== bytes.length || blobOid(bytes) !== s.beforeOid) throw new Error(`${edit.path} changed since planning`);
	const after = decoder.decode(bytes.subarray(0, s.offset)) + s.insert + decoder.decode(bytes.subarray(s.offset + s.remove));
	if (!matchesOutput(edit, after)) throw new Error(`Planned output mismatch: ${edit.path}`);
	return {
		path: edit.path,
		before: source,
		after
	};
}
export { expandEdit, inlineEditLimit, maxVersionFileBytes };

//# sourceMappingURL=compact-edit-56719062.js.map