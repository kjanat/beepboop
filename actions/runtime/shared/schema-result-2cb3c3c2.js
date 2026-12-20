// @bun
import { Int, String, Unknown, all, flatMap$2 as flatMap, isGreaterThan, isMinLength, matchesPattern, mutableArray, optional, precondition, rejectWith, safeDecode, shaPattern, succeed$2 as succeed } from "./host-environment-604b0413.js";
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
export { array, countSchema, decode, record, sha, shaSchema, string, strings, stringsSchema, text, textSchema };

//# sourceMappingURL=schema-result-2cb3c3c2.js.map