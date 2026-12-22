// @bun
import { decodeUnknownEffect, mapError } from "./host-environment-edeb2c66.js";
// packages/kernel/src/schema/decode.ts
function decodeWith(schema, value, reject) {
	return decodeUnknownEffect(schema, { errors: "all" })(value).pipe(mapError(reject));
}
function parseWith(reject) {
	return (schema, value) => decodeWith(schema, value, reject);
}
export { decodeWith, parseWith };

//# sourceMappingURL=decode-24b62ddf.js.map