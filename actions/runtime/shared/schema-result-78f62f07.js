// @bun
import { Ca as flatMap, E as safeDecode, Oa as succeed, X as String, _t as isMinLength, b as matchesPattern, c as rejectWith, ft as isGreaterThan, j as shaPattern, p as precondition, rt as Unknown, wt as optional, x as mutableArray, xa as all, z as Int } from "./host-environment-cd153f10.js";
// packages/domain/src/parsing/schema-result.ts
const invalid = rejectWith(precondition);
const textSchema = String.check(isMinLength(1));
const stringsSchema = mutableArray(String);
const countSchema = Int.check(isGreaterThan(0));
const shaSchema = String.check(matchesPattern(shaPattern));
optional(Unknown);
function decode(schema, value) {
	const parsed = safeDecode(schema, value);
	return parsed.success ? succeed(parsed.data) : invalid(parsed.error.message);
}
function record(value) {
	return typeof value !== "object" || value === null || Array.isArray(value) ? invalid("Expected object") : succeed(Object.fromEntries(Object.entries(value)));
}
function string(value) {
	return typeof value === "string" ? succeed(value) : invalid("Expected string");
}
function text(value) {
	return typeof value === "string" && value.length > 0 ? succeed(value) : invalid("Expected nonempty string");
}
function array(value) {
	return Array.isArray(value) ? succeed(value) : invalid("Expected array");
}
function strings(value) {
	return array(value).pipe(flatMap((items) => all(items.map(text))));
}
function matches(value, pattern) {
	return text(value).pipe(flatMap((result) => pattern.test(result) ? succeed(result) : invalid("Invalid value format")));
}
function sha(value) {
	return matches(value, shaPattern);
}
export { sha as a, strings as c, textSchema as d, record as i, stringsSchema as l, countSchema as n, shaSchema as o, decode as r, string as s, array as t, text as u };

//# sourceMappingURL=schema-result-78f62f07.js.map