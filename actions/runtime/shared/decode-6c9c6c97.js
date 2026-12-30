// @bun
import { decodeUnknownEffect, mapError } from "./host-environment-4fc41d00.js";
// packages/kernel/src/schema/decode.ts
function decodeWith(schema, value, reject) {
	return decodeUnknownEffect(schema, { errors: "all" })(value).pipe(mapError(reject));
}
function parseWith(reject) {
	return (schema, value) => decodeWith(schema, value, reject);
}
export { decodeWith, parseWith };

//# sourceMappingURL=decode-6c9c6c97.js.map