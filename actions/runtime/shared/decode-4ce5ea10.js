// @bun
import { decodeUnknownEffect, mapError } from "./host-environment-ae0de6d0.js";
// packages/kernel/src/schema/decode.ts
function decodeWith(schema, value, reject) {
	return decodeUnknownEffect(schema, { errors: "all" })(value).pipe(mapError(reject));
}
function parseWith(reject) {
	return (schema, value) => decodeWith(schema, value, reject);
}
export { decodeWith, parseWith };

//# sourceMappingURL=decode-4ce5ea10.js.map