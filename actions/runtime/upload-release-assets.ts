// @bun
// packages/actions/src/upload-release-assets.ts
import { createHash } from "crypto";
import { constants, createReadStream } from "fs";
import { copyFile, mkdtemp, readFile, realpath, rm, stat } from "fs/promises";
import { tmpdir } from "os";
import { basename as basename2, isAbsolute, join as join3, relative, resolve as resolve3, sep } from "path";
import { pipeline } from "stream/promises";

// node_modules/effect/dist/Pipeable.js
var pipeArguments = (self, args) => {
  let ret = self;
  for (let i = 0;i < args.length; i++)
    ret = args[i](ret);
  return ret;
};
var Prototype = {
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var Class = /* @__PURE__ */ function() {
  function PipeableBase() {}
  PipeableBase.prototype = Prototype;
  return PipeableBase;
}();

// node_modules/effect/dist/Function.js
var dual = function(arity, body) {
  switch (arity) {
    case 0:
    case 1:
      throw new RangeError(`Invalid arity ${arity}`);
    case 2:
      return function(a, b) {
        if (arguments.length >= 2) {
          return body(a, b);
        }
        return function(self) {
          return body(self, a);
        };
      };
    case 3:
      return function(a, b, c) {
        if (arguments.length >= 3) {
          return body(a, b, c);
        }
        return function(self) {
          return body(self, a, b);
        };
      };
  }
  return function() {
    if (typeof arity === "function" ? arity(arguments) : arguments.length >= arity) {
      return body.apply(this, arguments);
    }
    const args = Array.prototype.slice.call(arguments);
    return (self) => body(self, ...args);
  };
};
var identity = (a) => a;
var constant = (value) => () => value;
var constTrue = /* @__PURE__ */ constant(true);
var constFalse = /* @__PURE__ */ constant(false);
var constUndefined = /* @__PURE__ */ constant(undefined);
var constVoid = constUndefined;
function memoize(f) {
  const cache = new WeakMap;
  return (a) => {
    const cached = cache.get(a);
    if (cached !== undefined)
      return cached;
    const result = f(a);
    cache.set(a, result);
    return result;
  };
}
function memoizeIdempotent(f) {
  const cache = new WeakMap;
  return (a) => {
    const cached = cache.get(a);
    if (cached !== undefined)
      return cached;
    const result = f(a);
    cache.set(a, result);
    if (result !== a) {
      cache.set(result, result);
    }
    return result;
  };
}

// node_modules/effect/dist/internal/equal.js
var errorSiteKeys = ["line", "column", "sourceURL", "originalLine", "originalColumn"];
var ownKeys = (obj) => {
  const names = Object.getOwnPropertyNames(obj);
  const syms = Object.getOwnPropertySymbols(obj);
  return syms.length > 0 ? [...names, ...syms] : names;
};
var getAllObjectKeys = (obj) => {
  const own = ownKeys(obj);
  const proto = Object.getPrototypeOf(obj);
  if (proto === Object.prototype || proto === null)
    return own;
  const keys = new Set(own);
  if (obj instanceof Error) {
    keys.delete("stack");
    for (const key of errorSiteKeys) {
      if (!Object.prototype.propertyIsEnumerable.call(obj, key))
        keys.delete(key);
    }
  }
  let current = proto;
  while (current !== null && current !== Object.prototype) {
    for (const key of ownKeys(current))
      keys.add(key);
    current = Object.getPrototypeOf(current);
  }
  if (typeof obj.constructor === "function" && proto === obj.constructor.prototype) {
    keys.delete("constructor");
  }
  return keys;
};
var byReferenceInstances = /* @__PURE__ */ new WeakSet;
var isDomReference = (u) => {
  for (let p = Object.getPrototypeOf(u);p !== null; p = Object.getPrototypeOf(p)) {
    if (Object.hasOwn(p, "DOCUMENT_NODE") && Object.hasOwn(p, "nodeType") || Object.getOwnPropertyDescriptor(p, Symbol.toStringTag)?.value === "AbstractRange" || Object.hasOwn(p, "compareBoundaryPoints") && Object.hasOwn(p, "startOffset"))
      return true;
  }
  return false;
};
var objectKind = (u) => Array.isArray(u) ? 5 : ArrayBuffer.isView(u) ? u instanceof DataView ? 7 : 6 : Object.getPrototypeOf(u) === Object.prototype ? 0 : u instanceof Date ? 1 : u instanceof RegExp ? 2 : u instanceof Map ? 3 : u instanceof Set ? 4 : u instanceof ArrayBuffer ? 8 : typeof SharedArrayBuffer !== "undefined" && u instanceof SharedArrayBuffer ? 9 : 0;
var toBytes = (u, kind) => {
  try {
    return kind === 7 ? new Uint8Array(u.buffer, u.byteOffset, u.byteLength) : new Uint8Array(u);
  } catch {
    return;
  }
};
var backEdges = 0;
var addBackEdge = () => {
  backEdges++;
};
var hashCache = /* @__PURE__ */ new WeakMap;
var mix = (h) => {
  h ^= h >>> 16;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  h = Math.imul(h, 3266489909);
  return h ^ h >>> 16;
};
var combine = (self, b) => mix(Math.imul(self, 2654435761) + Math.imul(b, 2246822507));

// node_modules/effect/dist/internal/predicate.js
var hasProperty = (self, property) => (typeof self === "object" && self !== null || typeof self === "function") && (property in self);

// node_modules/effect/dist/Hash.js
var symbol = "~effect/Hash";
var hash = (self) => {
  switch (typeof self) {
    case "number":
      return number(self);
    case "bigint":
      return string(self.toString(10));
    case "string":
      return string(self);
    case "function":
    case "object": {
      if (self === null) {
        break;
      }
      const kind = objectKind(self);
      if (kind === 1) {
        if (Number.isNaN(self.getTime())) {
          return string("Invalid Date");
        }
        return string(self.toISOString());
      } else if (kind === 2) {
        return string(self.toString());
      } else {
        if (byReferenceInstances.has(self)) {
          return random(self);
        }
        const cached = hashCache.get(self);
        if (cached !== undefined) {
          return cached;
        }
        if (visitedObjects.has(self)) {
          addBackEdge();
          return string("[Circular]");
        }
        visitedObjects.add(self);
        const seen = backEdges;
        let h;
        try {
          if (isHash(self)) {
            h = self[symbol]();
          } else if (typeof self === "function") {
            h = random(self);
          } else if (kind >= 7) {
            const bytes = toBytes(self, kind);
            h = bytes === undefined ? random(self) : hashIndexed(bytes);
          } else if (kind >= 5) {
            h = hashIndexed(self);
          } else if (kind === 3) {
            h = hashUnordered(mapSeed, self, hashMapEntry);
          } else if (kind === 4) {
            h = hashUnordered(setSeed, self, hashSetElement);
          } else {
            h = isDomReference(self) ? random(self) : structure(self);
          }
        } finally {
          visitedObjects.delete(self);
        }
        if (seen === backEdges) {
          hashCache.set(self, h);
        }
        return h;
      }
    }
  }
  return optimize(mix(string(String(self))));
};
var random = (self) => {
  let h = randomHashCache.get(self);
  if (h === undefined) {
    randomHashCache.set(self, h = optimize(Math.random() * 4294967296 | 0));
  }
  return h;
};
var combine2 = /* @__PURE__ */ dual(2, combine);
var optimize = (n) => n & 3221225471 | n >>> 1 & 1073741824;
var isHash = (u) => hasProperty(u, symbol) && typeof u[symbol] === "function";
var float64 = /* @__PURE__ */ new DataView(/* @__PURE__ */ new ArrayBuffer(8));
var number = (n) => {
  const h = n | 0;
  if (h === n) {
    return optimize(h);
  }
  float64.setFloat64(0, n !== n ? NaN : n);
  return optimize(combine(float64.getInt32(0), float64.getInt32(4)));
};
var string = (str) => {
  let h = 5381, i = str.length;
  while (i) {
    h = h * 33 ^ str.charCodeAt(--i);
  }
  return optimize(h);
};
var structureKeys = (o, keys) => hashUnordered(12289, keys, (key) => combine(hash(key), hash(o[key])));
var structure = (o) => structureKeys(o, getAllObjectKeys(o));
var hashUnordered = (seed, iter, f) => {
  let h = seed;
  for (const element of iter) {
    h ^= f(element);
  }
  return optimize(h);
};
var array = (arr) => {
  let h = 6151;
  for (const element of arr) {
    h = combine(h, hash(element));
  }
  return optimize(h);
};
var hashIndexed = (arr) => {
  let h = 6151;
  for (let i = 0;i < arr.length; i++) {
    h = combine(h, hash(arr[i]));
  }
  return optimize(h);
};
var mapSeed = /* @__PURE__ */ string("Map");
var setSeed = /* @__PURE__ */ string("Set");
var hashMapEntry = ([k, v]) => combine(hash(k), hash(v));
var hashSetElement = (element) => combine(setSeed, hash(element));
var randomHashCache = /* @__PURE__ */ new WeakMap;
var visitedObjects = /* @__PURE__ */ new WeakSet;

// node_modules/effect/dist/Equal.js
var symbol2 = "~effect/Equal";
function equals() {
  if (arguments.length === 1) {
    return (self) => compareBoth(self, arguments[0]);
  }
  return compareBoth(arguments[0], arguments[1]);
}
function compareBoth(self, that) {
  if (self == null || that == null)
    return self === that;
  const selfType = typeof self;
  if (selfType !== "object" && selfType !== "function") {
    return self === that || self !== self && that !== that;
  }
  if (self === that) {
    if (pathLeft.length > 0 && !hashCache.has(self))
      hash(self);
    return true;
  }
  if (selfType !== typeof that || byReferenceInstances.has(self) || byReferenceInstances.has(that)) {
    return false;
  }
  return compareObjects(self, that);
}
function compareObjects(self, that) {
  const depth = pathLeft.length;
  const prev = seen.get(self);
  if (prev === that)
    return true;
  let known;
  if (!depth || prev !== undefined) {
    known = results.get(self);
    const cached = known?.get(that);
    if (cached !== undefined)
      return cached;
  }
  let revisited = false;
  for (let i = depth;i-- > 0; ) {
    const sameLeft = pathLeft[i] === self;
    if (sameLeft || pathRight[i] === that) {
      addBackEdge();
      if (sameLeft && pathRight[i] === that)
        return true;
      revisited = true;
    }
  }
  if (revisited && hash(self) !== hash(that))
    return false;
  const seenBack = backEdges;
  pathLeft.push(self);
  pathRight.push(that);
  let result;
  try {
    result = compareStructure(self, that);
  } finally {
    pathLeft.pop();
    pathRight.pop();
    if (!depth)
      seen.clear();
  }
  if (seenBack !== backEdges)
    return result && hash(self) === hash(that);
  if (depth && prev === undefined) {
    if (result)
      seen.set(self, that);
  } else {
    if (!known)
      results.set(self, known = new WeakMap);
    known.set(that, result);
  }
  return result;
}
var pathLeft = [];
var pathRight = [];
var seen = /* @__PURE__ */ new Map;
var results = /* @__PURE__ */ new WeakMap;
function compareStructure(self, that) {
  const selfHash = hashCache.get(self);
  if (selfHash !== undefined && selfHash !== (hashCache.get(that) ?? selfHash))
    return false;
  const kind = objectKind(self);
  if (kind === 1 || kind === 2) {
    if (objectKind(that) !== kind)
      return false;
    if (kind === 2)
      return self.toString() === that.toString();
    if (hash(self) !== hash(that))
      return false;
    const a = self.getTime();
    const b = that.getTime();
    return a === b || a !== a && b !== b;
  }
  const bothEquals = isEqual(self);
  if (bothEquals !== isEqual(that) || typeof self === "function" && !bothEquals) {
    return false;
  }
  if ((bothEquals || isHash(self) || isHash(that)) && hash(self) !== hash(that)) {
    return false;
  }
  if (bothEquals) {
    return self[symbol2](that);
  }
  if (kind !== objectKind(that)) {
    return false;
  }
  if (kind >= 7) {
    const selfBytes = toBytes(self, kind);
    const thatBytes = toBytes(that, kind);
    return selfBytes !== undefined && thatBytes !== undefined && compareTypedArrays(selfBytes, thatBytes);
  } else if (kind === 5) {
    return compareArrays(self, that);
  } else if (kind === 6) {
    return self.byteLength === that.byteLength && compareTypedArrays(self, that);
  } else if (kind === 3) {
    return self.size === that.size && compareHashed(self, that, entryHash, equalEntries);
  } else if (kind === 4) {
    return self.size === that.size && compareHashed(self, that, hash, compareBoth);
  }
  return !isDomReference(self) && !isDomReference(that) && compareRecords(self, that);
}
function compareArrays(self, that) {
  if (self.length !== that.length) {
    return false;
  }
  for (let i = 0;i < self.length; i++) {
    if (!compareBoth(self[i], that[i])) {
      return false;
    }
  }
  return true;
}
function compareTypedArrays(self, that) {
  if (self.length !== that.length) {
    return false;
  }
  for (let i = 0;i < self.length; i++) {
    if (self[i] !== that[i]) {
      return false;
    }
  }
  return true;
}
function compareRecords(self, that) {
  const selfKeys = getAllObjectKeys(self);
  const thatKeys = getAllObjectKeys(that);
  const thatIsSet = thatKeys instanceof Set;
  if ((selfKeys instanceof Set ? selfKeys.size : selfKeys.length) !== (thatIsSet ? thatKeys.size : thatKeys.length)) {
    return false;
  }
  for (const key of selfKeys) {
    if (!(thatIsSet ? thatKeys.has(key) : Object.hasOwn(that, key)) || !compareBoth(self[key], that[key])) {
      return false;
    }
  }
  return true;
}
function compareHashed(self, that, hashOf, equivalent) {
  const groups = new Map;
  let remaining = 0;
  for (const item of that) {
    const h = hashOf(item);
    const group = groups.get(h);
    if (group)
      group.push(item);
    else
      groups.set(h, [item]);
    remaining++;
  }
  outer:
    for (const item of self) {
      const group = groups.get(hashOf(item));
      if (group) {
        for (let i = 0;i < group.length; i++) {
          if (equivalent(item, group[i])) {
            group[i] = group[group.length - 1];
            group.pop();
            remaining--;
            continue outer;
          }
        }
      }
      return false;
    }
  return remaining === 0;
}
var entryHash = (entry) => hash(entry[0]);
var equalEntries = (self, that) => compareBoth(self[0], that[0]) && compareBoth(self[1], that[1]);
var isEqual = (u) => hasProperty(u, symbol2) && typeof u[symbol2] === "function";
var asEquivalence = () => equals;

// node_modules/effect/dist/internal/record.js
function ownEnumerableKeys(self) {
  const keys = Object.keys(self);
  for (const key of Object.getOwnPropertySymbols(self)) {
    if (Object.prototype.propertyIsEnumerable.call(self, key)) {
      keys.push(key);
    }
  }
  return keys;
}
function assignProperty(self, key, value) {
  if (key === "__proto__") {
    Object.defineProperty(self, key, {
      value,
      writable: true,
      enumerable: true,
      configurable: true
    });
  } else {
    self[key] = value;
  }
}
function assignProperties(self, source) {
  if (!Object.hasOwn(source, "__proto__")) {
    Object.assign(self, source);
    return;
  }
  for (const key of ownEnumerableKeys(source)) {
    assignProperty(self, key, source[key]);
  }
}

// node_modules/effect/dist/Predicate.js
function isString(input) {
  return typeof input === "string";
}
function isNumber(input) {
  return typeof input === "number";
}
function isBoolean(input) {
  return typeof input === "boolean";
}
function isSymbol(input) {
  return typeof input === "symbol";
}
function isPropertyKey(u) {
  return isString(u) || isNumber(u) || isSymbol(u);
}
function isFunction(input) {
  return typeof input === "function";
}
function isNotUndefined(input) {
  return input !== undefined;
}
function isNotNullish(input) {
  return input != null;
}
function isNever(_) {
  return false;
}
function isUnknown(_) {
  return true;
}
function isObject(input) {
  return typeof input === "object" && input !== null && !Array.isArray(input);
}
function isObjectKeyword(input) {
  return typeof input === "object" && input !== null || isFunction(input);
}
var hasProperty2 = /* @__PURE__ */ dual(2, hasProperty);
var isTagged = /* @__PURE__ */ dual(2, (self, tag) => hasProperty2(self, "_tag") && self["_tag"] === tag);

// node_modules/effect/dist/Redactable.js
var symbolRedactable = /* @__PURE__ */ Symbol.for("~effect/Redactable");
var isRedactable = (u) => hasProperty2(u, symbolRedactable);
function redact(u) {
  if (isRedactable(u))
    return getRedacted(u);
  return u;
}
function getRedacted(redactable) {
  return redactable[symbolRedactable](globalThis[currentFiberTypeId]?.context ?? emptyContext);
}
var currentFiberTypeId = "~effect/Fiber/currentFiber";
var emptyMap = /* @__PURE__ */ new Map;
var emptyContext = {
  "~effect/Context": {},
  base: emptyMap,
  depth: 0,
  mapUnsafe: emptyMap,
  pipe() {
    return pipeArguments(this, arguments);
  }
};

// node_modules/effect/dist/Formatter.js
function format(input, options) {
  const space = options?.space ?? 0;
  const ancestors = new WeakSet;
  const gap = !space ? "" : typeof space === "number" ? " ".repeat(space) : space;
  const ind = (d) => gap.repeat(d);
  const wrap = (v, body) => {
    const ctor = v?.constructor;
    return ctor && ctor !== Object.prototype.constructor && ctor.name ? `${ctor.name}(${body})` : body;
  };
  const ownKeys = (o) => {
    try {
      return Reflect.ownKeys(o);
    } catch {
      return ["[ownKeys threw]"];
    }
  };
  function recur(v, d = 0) {
    try {
      return recurUnsafe(v, d);
    } catch {
      if (typeof v === "object" && v !== null || typeof v === "function")
        ancestors.delete(v);
      return "[inspection threw]";
    }
  }
  function recurUnsafe(v, d = 0) {
    if (typeof v === "string")
      return JSON.stringify(v);
    if (typeof v === "number" || v == null || typeof v === "boolean" || typeof v === "symbol")
      return String(v);
    if (typeof v === "bigint")
      return String(v) + "n";
    if (typeof v === "object" || typeof v === "function") {
      if (ancestors.has(v))
        return CIRCULAR;
      ancestors.add(v);
      let output;
      if (symbolRedactable in v) {
        output = recur(getRedacted(v), d);
      } else if (Array.isArray(v)) {
        output = !gap || v.length <= 1 ? `[${v.map((x) => recur(x, d)).join(",")}]` : `[
${ind(d + 1)}${v.map((x) => recur(x, d + 1)).join(`,
` + ind(d + 1))}
${ind(d)}]`;
      } else if (v instanceof Date) {
        output = formatDate(v);
      } else if (!options?.ignoreToString && hasProperty(v, "toString") && typeof v["toString"] === "function" && v["toString"] !== Object.prototype.toString && v["toString"] !== Array.prototype.toString) {
        const s = safeToString(v);
        output = v instanceof Error && v.cause !== undefined ? `${s} (cause: ${recur(v.cause, d)})` : s;
      } else if (Symbol.iterator in v) {
        output = `${v.constructor.name}(${recur(Array.from(v), d)})`;
      } else {
        const keys = ownKeys(v);
        if (!gap || keys.length <= 1) {
          const body = `{${keys.map((k) => `${formatPropertyKey(k)}:${recur(safeGet(v, k), d)}`).join(",")}}`;
          output = wrap(v, body);
        } else {
          const body = `{
${keys.map((k) => `${ind(d + 1)}${formatPropertyKey(k)}: ${recur(safeGet(v, k), d + 1)}`).join(`,
`)}
${ind(d)}}`;
          output = wrap(v, body);
        }
      }
      ancestors.delete(v);
      return output;
    }
    return String(v);
  }
  return recur(input, 0);
}
var CIRCULAR = "[Circular]";
function formatPropertyKey(name) {
  return typeof name === "string" ? JSON.stringify(name) : String(name);
}
function formatPath(path) {
  return path.map((key) => `[${formatPropertyKey(key)}]`).join("");
}
function formatDate(date) {
  try {
    return date.toISOString();
  } catch {
    return "Invalid Date";
  }
}
function safeToString(input) {
  try {
    const s = input.toString();
    return typeof s === "string" ? s : String(s);
  } catch {
    return "[toString threw]";
  }
}
function safeGet(input, key) {
  try {
    return input[key];
  } catch {
    return "[property access threw]";
  }
}
function formatJson(input, options) {
  const ancestors = [];
  let sources;
  return JSON.stringify(input, function(key, value) {
    const original = Object.getOwnPropertyDescriptor(sources?.get(this) ?? this, key)?.value;
    const redacted = hasProperty(original, symbolRedactable) ? redact(original) : redact(value);
    if (typeof redacted === "bigint") {
      return format(redacted);
    }
    if (typeof redacted !== "object" || redacted === null) {
      return redacted;
    }
    const current = redacted instanceof Error && !hasProperty(redacted, "toJSON") ? {
      ...redacted,
      name: redacted.name,
      message: redacted.message
    } : redacted;
    while (ancestors.length > 0 && ancestors[ancestors.length - 1] !== this) {
      ancestors.pop();
    }
    if (ancestors.includes(redacted)) {
      return;
    }
    ancestors.push(redacted);
    if (current !== redacted) {
      ancestors.push(current);
    }
    if (!hasGetter(current) || isJsonPrimitiveWrapper(current)) {
      return current;
    }
    const view = redactingView(current);
    (sources ??= new WeakMap).set(view, current);
    ancestors.push(view);
    return view;
  }, options?.space) ?? "null";
}
var lookupGetter = Object.prototype.__lookupGetter__;
function hasGetter(object) {
  const keys = Object.getOwnPropertyNames(object);
  for (let i = 0;i < keys.length; i++) {
    const getter = lookupGetter !== undefined ? lookupGetter.call(object, keys[i]) : Object.getOwnPropertyDescriptor(object, keys[i])?.get;
    if (getter !== undefined) {
      return true;
    }
  }
  return false;
}
function redactingView(object) {
  const view = Array.isArray(object) ? [] : {};
  const keys = Array.isArray(object) ? Array.from({
    length: object.length
  }, (_, i) => String(i)) : Object.keys(object);
  for (const key of keys) {
    Object.defineProperty(view, key, {
      enumerable: true,
      get: () => {
        const value = Reflect.get(object, key);
        return Object.getOwnPropertyDescriptor(object, key)?.get !== undefined ? redact(value) : value;
      }
    });
  }
  return view;
}
function isJsonPrimitiveWrapper(object) {
  for (const valueOf of [Number.prototype.valueOf, Boolean.prototype.valueOf, String.prototype.valueOf]) {
    try {
      Reflect.apply(valueOf, object, []);
      return true;
    } catch {}
  }
  return false;
}

// node_modules/effect/dist/Inspectable.js
var NodeInspectSymbol = /* @__PURE__ */ Symbol.for("nodejs.util.inspect.custom");
var toJson = (input) => {
  try {
    input = redact(input);
    if (hasProperty2(input, "toJSON") && isFunction(input["toJSON"]) && input["toJSON"].length === 0) {
      return input.toJSON();
    } else if (Array.isArray(input)) {
      return input.map(toJson);
    }
    return input;
  } catch {
    return "[toJSON threw]";
  }
};
var toStringUnknown = (u, whitespace = 2) => {
  if (typeof u === "string") {
    return u;
  }
  try {
    return typeof u === "object" ? formatJson(u, {
      space: whitespace
    }) : format(u, {
      space: whitespace
    });
  } catch {
    return String(u);
  }
};
var BaseProto = {
  toJSON() {
    return toJson(this);
  },
  [NodeInspectSymbol]() {
    return this.toJSON();
  },
  toString() {
    return format(this.toJSON());
  }
};

class Class2 {
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
  toString() {
    return format(this.toJSON());
  }
}

// node_modules/effect/dist/internal/stackTraceLimit.js
var isStackTraceLimitWritable = () => {
  const desc = Object.getOwnPropertyDescriptor(Error, "stackTraceLimit");
  if (desc === undefined) {
    return Object.isExtensible(Error);
  }
  return Object.hasOwn(desc, "writable") ? desc.writable === true : desc.set !== undefined;
};
var canWriteStackTraceLimit = /* @__PURE__ */ isStackTraceLimitWritable();
var getStackTraceLimit = () => Error.stackTraceLimit;
var setStackTraceLimit = (value) => {
  if (canWriteStackTraceLimit) {
    Error.stackTraceLimit = value;
  }
};

// node_modules/effect/dist/Utils.js
class SingleShotGen {
  constructor(self) {
    this.value = self;
    this.done = false;
  }
  next(a) {
    if (this.done) {
      this.value = a;
      return this;
    }
    this.done = true;
    return {
      value: this.value,
      done: false
    };
  }
}
var pickInternalCall = () => {
  const InternalTypeId = "~effect/Utils/internal";
  const standard = {
    [InternalTypeId]: (body) => {
      return body();
    }
  };
  const forced = {
    [InternalTypeId]: (body) => {
      try {
        return body();
      } finally {}
    }
  };
  const limit = getStackTraceLimit();
  if (limit === 0)
    return forced[InternalTypeId];
  setStackTraceLimit(2);
  const error = standard[InternalTypeId](() => new Error);
  setStackTraceLimit(limit);
  return error.stack?.includes(InternalTypeId) === true ? standard[InternalTypeId] : forced[InternalTypeId];
};
var internalCall = /* @__PURE__ */ pickInternalCall();

// node_modules/effect/dist/internal/core.js
var EffectTypeId = `~effect/Effect`;
var ExitTypeId = `~effect/Exit`;
var effectVariance = {
  _A: identity,
  _E: identity,
  _R: identity
};
var identifier = `${EffectTypeId}/identifier`;
var args = `${EffectTypeId}/args`;
var evaluate = `${EffectTypeId}/evaluate`;
var contA = `${EffectTypeId}/successCont`;
var contE = `${EffectTypeId}/failureCont`;
var contAll = `${EffectTypeId}/ensureCont`;
var Yield = /* @__PURE__ */ Symbol.for("effect/Effect/Yield");
var PipeInspectableProto = {
  pipe() {
    return pipeArguments(this, arguments);
  },
  toJSON() {
    return {
      ...this
    };
  },
  toString() {
    return format(this.toJSON(), {
      ignoreToString: true,
      space: 2
    });
  },
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
};
var StructuralProto = {
  [symbol]() {
    return structureKeys(this, ownEnumerableKeys(this));
  },
  [symbol2](that) {
    const selfKeys = ownEnumerableKeys(this);
    if (selfKeys.length !== ownEnumerableKeys(that).length)
      return false;
    for (const key of selfKeys) {
      if (!Object.prototype.propertyIsEnumerable.call(that, key) || !equals(this[key], that[key])) {
        return false;
      }
    }
    return true;
  }
};
var EffectProto = {
  [EffectTypeId]: effectVariance,
  ...PipeInspectableProto,
  [Symbol.iterator]() {
    return new SingleShotGen(this);
  }
};
var isEffect = (u) => hasProperty(u, EffectTypeId);
var isExit = (u) => hasProperty(u, ExitTypeId);
var CauseTypeId = "~effect/Cause";
var CauseReasonTypeId = "~effect/Cause/Reason";
var isCause = (self) => hasProperty(self, CauseTypeId);
class CauseImpl {
  constructor(failures) {
    this[CauseTypeId] = CauseTypeId;
    this.reasons = failures;
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
  toJSON() {
    return {
      _id: "Cause",
      reasons: this.reasons.map((f) => f.toJSON())
    };
  }
  toString() {
    return `Cause(${format(this.reasons)})`;
  }
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
  [symbol2](that) {
    return isCause(that) && this.reasons.length === that.reasons.length && this.reasons.every((e, i) => equals(e, that.reasons[i]));
  }
  [symbol]() {
    return array(this.reasons);
  }
}
var annotationsMap = /* @__PURE__ */ new WeakMap;
var annotateReasonMap = (reason, annotations, options) => {
  if (annotations.size === 0)
    return reason;
  const overwrite = options?.overwrite === true;
  const newAnnotations = new Map(reason.annotations);
  for (const [key, value] of annotations) {
    if (overwrite || !newAnnotations.has(key)) {
      newAnnotations.set(key, value);
    }
  }
  if (!overwrite && newAnnotations.size === reason.annotations.size)
    return reason;
  const self = Object.assign(Object.create(Object.getPrototypeOf(reason)), reason);
  self.annotations = newAnnotations;
  return self;
};

class ReasonBase {
  constructor(_tag, annotations, originalError) {
    if (annotations !== constEmptyAnnotations && typeof originalError === "object" && originalError !== null && annotations.size > 0) {
      const prevAnnotations = annotationsMap.get(originalError);
      if (prevAnnotations) {
        annotations = new Map([...prevAnnotations, ...annotations]);
      }
      annotationsMap.set(originalError, annotations);
    }
    this[CauseReasonTypeId] = CauseReasonTypeId;
    this.annotations = annotations;
    this._tag = _tag;
  }
  annotate(annotations, options) {
    return annotateReasonMap(this, annotations.mapUnsafe, options);
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
  [NodeInspectSymbol]() {
    return this.toString();
  }
}
var constEmptyAnnotations = /* @__PURE__ */ new Map;

class Fail extends ReasonBase {
  constructor(error, annotations = constEmptyAnnotations) {
    super("Fail", annotations, error);
    this.error = error;
  }
  toString() {
    return `Fail(${format(this.error)})`;
  }
  toJSON() {
    return {
      _tag: "Fail",
      error: this.error
    };
  }
  [symbol2](that) {
    return isFailReason(that) && equals(this.error, that.error) && equals(this.annotations, that.annotations);
  }
  [symbol]() {
    const error = hash(this.error);
    return combine(combine(hash(this.annotations), error), string(this._tag));
  }
}
var causeFromReasons = (reasons) => new CauseImpl(reasons);
var dedupeReasons = (self, that) => {
  const buckets = new Map;
  const out = [];
  for (const reason of self.concat(that)) {
    const hash2 = hash(reason);
    const bucket = buckets.get(hash2);
    if (bucket === undefined) {
      buckets.set(hash2, [reason]);
    } else if (bucket.some((previous) => equals(previous, reason))) {
      continue;
    } else {
      bucket.push(reason);
    }
    out.push(reason);
  }
  return out;
};
var causeCombine = /* @__PURE__ */ dual(2, (self, that) => {
  if (self.reasons.length === 0) {
    return that;
  } else if (that.reasons.length === 0) {
    return self;
  }
  const reasons = dedupeReasons(self.reasons, that.reasons);
  return reasons.length === self.reasons.length && reasons.every((reason, i) => reason === self.reasons[i]) ? self : new CauseImpl(reasons);
});
var causeAddInterrupts = (self, interrupts) => {
  const reasons = self.reasons.slice();
  for (const reason of interrupts.reasons) {
    if (isInterruptReason(reason) && !reasons.some((r) => isInterruptReason(r) && r.fiberId === reason.fiberId && r.annotations === reason.annotations)) {
      reasons.push(reason);
    }
  }
  return reasons.length === self.reasons.length ? self : new CauseImpl(reasons);
};
var causeEmpty = /* @__PURE__ */ new CauseImpl([]);
var causeFail = (error) => new CauseImpl([new Fail(error)]);

class Die extends ReasonBase {
  constructor(defect, annotations = constEmptyAnnotations) {
    super("Die", annotations, defect);
    this.defect = defect;
  }
  toString() {
    return `Die(${format(this.defect)})`;
  }
  toJSON() {
    return {
      _tag: "Die",
      defect: this.defect
    };
  }
  [symbol2](that) {
    return isDieReason(that) && equals(this.defect, that.defect) && equals(this.annotations, that.annotations);
  }
  [symbol]() {
    const defect = hash(this.defect);
    return combine(combine(hash(this.annotations), defect), string(this._tag));
  }
}
var causeDie = (defect) => new CauseImpl([new Die(defect)]);
var causeAnnotateMap = (self, annotations, options) => {
  if (annotations.size === 0)
    return self;
  return new CauseImpl(self.reasons.map((f) => annotateReasonMap(f, annotations, options)));
};
var isFailReason = (self) => self._tag === "Fail";
var isDieReason = (self) => self._tag === "Die";
var isInterruptReason = (self) => self._tag === "Interrupt";
function defaultEvaluate(_fiber) {
  return exitDie(`Effect.evaluate: Not implemented`);
}
var makePrimitiveProto = (options) => ({
  ...EffectProto,
  toJSON() {
    return {
      _id: "Effect",
      op: this[identifier],
      ...args in this ? {
        args: this[args]
      } : undefined
    };
  },
  [identifier]: options.op,
  [evaluate]: options[evaluate] ?? defaultEvaluate,
  [contA]: options[contA],
  [contE]: options[contE],
  [contAll]: options[contAll]
});
var makePrimitive = (options) => {
  const Proto = makePrimitiveProto(options);
  const PrimitiveImpl = function(value) {
    this[args] = value;
  };
  PrimitiveImpl.prototype = Proto;
  return function(value) {
    return new PrimitiveImpl(value);
  };
};
var makeExit = (options) => {
  const opHash = string(options.op);
  const Proto = {
    [ExitTypeId]: ExitTypeId,
    _tag: options.op,
    get [options.prop]() {
      return this[args];
    },
    ...EffectProto,
    [identifier]: options.op,
    [evaluate]: options[evaluate],
    toString() {
      return `${options.op}(${format(this[args])})`;
    },
    toJSON() {
      return {
        _id: "Exit",
        _tag: options.op,
        [options.prop]: this[args]
      };
    },
    [symbol2](that) {
      return isExit(that) && that._tag === this._tag && equals(this[args], that[args]);
    },
    [symbol]() {
      return combine(opHash, hash(this[args]));
    }
  };
  const ExitPrimitive = function(value) {
    this[args] = value;
  };
  ExitPrimitive.prototype = Proto;
  return function(value) {
    return new ExitPrimitive(value);
  };
};
var exitSucceed = /* @__PURE__ */ makeExit({
  op: "Success",
  prop: "value",
  [evaluate](fiber) {
    const cont = fiber.getCont(contA);
    return cont ? cont[contA](this[args], fiber, this) : fiber.yieldWith(this);
  }
});
var StackTraceKey = "effect/Cause/StackTrace";
var InterruptorStackTrace = {
  key: "effect/Cause/InterruptorStackTrace"
};
var needsStackFrame = (cause) => {
  for (let i = 0;i < cause.reasons.length; i++) {
    if (!cause.reasons[i].annotations.has(StackTraceKey))
      return true;
  }
  return false;
};
var exitFailCause = /* @__PURE__ */ makeExit({
  op: "Failure",
  prop: "cause",
  [evaluate](fiber) {
    let cause = this[args];
    let annotated = false;
    if (fiber.cache.stackFrame && needsStackFrame(cause)) {
      cause = causeAnnotateMap(cause, new Map([[StackTraceKey, fiber.cache.stackFrame]]));
      annotated = true;
    }
    let cont = fiber.getCont(contE);
    const interruptedCause = fiber._interruptedCause;
    if (interruptedCause && fiber.interruptible) {
      let skippedHandler = false;
      while (cont && fiber.interruptible) {
        skippedHandler ||= identifier in cont;
        cont = fiber.getCont(contE);
      }
      if (skippedHandler) {
        cause = causeFromReasons(cause.reasons.filter((reason) => reason._tag !== "Fail"));
      }
      cause = causeAddInterrupts(cause, interruptedCause);
      annotated = true;
    }
    return cont ? cont[contE](cause, fiber, annotated ? undefined : this) : fiber.yieldWith(annotated ? exitFailCause(cause) : this);
  }
});
var exitFail = (e) => exitFailCause(causeFail(e));
var exitDie = (defect) => exitFailCause(causeDie(defect));
var withFiber = /* @__PURE__ */ makePrimitive({
  op: "WithFiber",
  [evaluate](fiber) {
    return this[args](fiber);
  }
});
var withFiberSucceed = /* @__PURE__ */ makePrimitive({
  op: "WithFiberSucceed",
  [evaluate](fiber) {
    const value = this[args](fiber);
    const cont = fiber.getCont(contA);
    return cont ? cont[contA](value, fiber) : fiber.yieldWith(exitSucceed(value));
  }
});
var YieldableError = /* @__PURE__ */ function() {

  class YieldableError extends globalThis.Error {
  }
  const proto = /* @__PURE__ */ makePrimitiveProto({
    op: "YieldableError",
    [evaluate]() {
      return exitFail(this);
    }
  });
  delete proto.toString;
  Object.assign(YieldableError.prototype, proto);
  return YieldableError;
}();
var Error2 = /* @__PURE__ */ function() {
  const plainArgsSymbol = /* @__PURE__ */ Symbol.for("effect/Data/Error/plainArgs");
  return class Base extends YieldableError {
    constructor(args) {
      super(args?.message, args?.cause ? {
        cause: args.cause
      } : undefined);
      if (args) {
        assignProperties(this, args);
        Object.defineProperty(this, plainArgsSymbol, {
          value: args,
          enumerable: false
        });
      }
    }
    toJSON() {
      return {
        ...this[plainArgsSymbol],
        ...this
      };
    }
  };
}();
var TaggedError = (tag) => {

  class Base extends Error2 {
    _tag = tag;
  }
  Base.prototype.name = tag;
  return Base;
};
var NoSuchElementErrorTypeId = "~effect/Cause/NoSuchElementError";
class NoSuchElementError extends (/* @__PURE__ */ TaggedError("NoSuchElementError")) {
  [NoSuchElementErrorTypeId] = NoSuchElementErrorTypeId;
  constructor(message) {
    super({
      message
    });
  }
}
var DoneTypeId = "~effect/Cause/Done";
var isDone = (u) => hasProperty(u, DoneTypeId);
var DoneVoid = {
  [DoneTypeId]: DoneTypeId,
  _tag: "Done",
  value: undefined
};
var Done = (value) => {
  if (value === undefined)
    return DoneVoid;
  return {
    [DoneTypeId]: DoneTypeId,
    _tag: "Done",
    value
  };
};
var doneVoid = /* @__PURE__ */ exitFail(DoneVoid);
var done = (value) => {
  if (value === undefined)
    return doneVoid;
  return exitFail(Done(value));
};

// node_modules/effect/dist/Effectable.js
var Prototype2 = (options) => makePrimitiveProto({
  op: options.label,
  [evaluate]: options.evaluate
});

// node_modules/effect/dist/internal/fiberCachedKeys.js
var SchedulerKey = "effect/Scheduler";
var MaxOpsBeforeYieldKey = "effect/Scheduler/MaxOpsBeforeYield";
var PreventSchedulerYieldKey = "effect/Scheduler/PreventSchedulerYield";
var TracerKey = "effect/Tracer";
var ParentSpanKey = "effect/Tracer/ParentSpan";
var TracerEnabledKey = "effect/References/TracerEnabled";
var CurrentStackFrameKey = "effect/References/CurrentStackFrame";
var CurrentLogLevelKey = "effect/References/CurrentLogLevel";
var MinimumLogLevelKey = "effect/References/MinimumLogLevel";
var FiberRuntimeMetricsKey = "effect/Metric/FiberRuntimeMetrics";
var SupervisorKey = "effect/Supervisor";
var defaultMaxOpsBeforeYield = 2048;
var defaultPreventSchedulerYield = false;
var defaultTracerEnabled = true;
var defaultCurrentLogLevel = "Info";
var defaultMinimumLogLevel = "Info";
var runtimeKeys = [SchedulerKey, TracerKey, TracerEnabledKey, ParentSpanKey, CurrentLogLevelKey, MinimumLogLevelKey, CurrentStackFrameKey, FiberRuntimeMetricsKey, SupervisorKey, MaxOpsBeforeYieldKey, PreventSchedulerYieldKey];
var fiberCachedKeys = /* @__PURE__ */ new Set(runtimeKeys);

// node_modules/effect/dist/Equivalence.js
var make = (isEquivalent) => (self, that) => self === that || isEquivalent(self, that);
var isStrictEquivalent = (x, y) => x === y;
var strictEqual = () => isStrictEquivalent;
function Tuple(elements) {
  return make((self, that) => {
    if (self.length !== that.length) {
      return false;
    }
    for (let i = 0;i < self.length; i++) {
      if (!elements[i](self[i], that[i])) {
        return false;
      }
    }
    return true;
  });
}
function Array_(item) {
  return make((self, that) => {
    if (self.length !== that.length)
      return false;
    for (let i = 0;i < self.length; i++) {
      if (!item(self[i], that[i]))
        return false;
    }
    return true;
  });
}

// node_modules/effect/dist/internal/option.js
var TypeId = "~effect/Option";
var CommonProto = {
  [TypeId]: {
    _A: (_) => _
  },
  ...PipeInspectableProto,
  [Symbol.iterator]() {
    return new SingleShotGen(this);
  }
};
var SomeProto = /* @__PURE__ */ Object.defineProperty(/* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto), {
  _tag: "Some",
  _op: "Some",
  [symbol2](that) {
    return isOption(that) && isSome(that) && equals(this.value, that.value);
  },
  [symbol]() {
    return combine2(hash(this._tag))(hash(this.value));
  },
  toString() {
    return `some(${format(this.value)})`;
  },
  toJSON() {
    return {
      _id: "Option",
      _tag: this._tag,
      value: toJson(this.value)
    };
  }
}), "valueOrUndefined", {
  get() {
    return this.value;
  }
});
var NoneHash = /* @__PURE__ */ hash("None");
var NoneProto = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto), {
  _tag: "None",
  _op: "None",
  valueOrUndefined: undefined,
  [symbol2](that) {
    return isOption(that) && isNone(that);
  },
  [symbol]() {
    return NoneHash;
  },
  toString() {
    return `none()`;
  },
  toJSON() {
    return {
      _id: "Option",
      _tag: this._tag
    };
  }
});
var isOption = (input) => hasProperty2(input, TypeId);
var isNone = (fa) => fa._tag === "None";
var isSome = (fa) => fa._tag === "Some";
var none = /* @__PURE__ */ Object.create(NoneProto);
var SomeImpl = function(value) {
  this.value = value;
};
SomeImpl.prototype = SomeProto;
var some = (value) => new SomeImpl(value);

// node_modules/effect/dist/internal/result.js
var TypeId2 = "~effect/Result";
var CommonProto2 = {
  [TypeId2]: {
    _A: (_) => _,
    _E: (_) => _
  },
  ...PipeInspectableProto,
  [Symbol.iterator]() {
    return new SingleShotGen(this);
  }
};
var SuccessProto = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto2), {
  _tag: "Success",
  _op: "Success",
  [symbol2](that) {
    return isResult(that) && isSuccess(that) && equals(this.success, that.success);
  },
  [symbol]() {
    return combine2(hash(this._tag))(hash(this.success));
  },
  toString() {
    return `success(${format(this.success)})`;
  },
  toJSON() {
    return {
      _id: "Result",
      _tag: this._tag,
      success: toJson(this.success)
    };
  }
});
var FailureProto = /* @__PURE__ */ Object.assign(/* @__PURE__ */ Object.create(CommonProto2), {
  _tag: "Failure",
  _op: "Failure",
  [symbol2](that) {
    return isResult(that) && isFailure(that) && equals(this.failure, that.failure);
  },
  [symbol]() {
    return combine2(hash(this._tag))(hash(this.failure));
  },
  toString() {
    return `failure(${format(this.failure)})`;
  },
  toJSON() {
    return {
      _id: "Result",
      _tag: this._tag,
      failure: toJson(this.failure)
    };
  }
});
var isResult = (input) => hasProperty2(input, TypeId2);
var isFailure = (result) => result._tag === "Failure";
var isSuccess = (result) => result._tag === "Success";
var FailureImpl = function(failure) {
  this.failure = failure;
};
FailureImpl.prototype = FailureProto;
var fail = (failure) => new FailureImpl(failure);
var SuccessImpl = function(success) {
  this.success = success;
};
SuccessImpl.prototype = SuccessProto;
var succeed = (success) => new SuccessImpl(success);

// node_modules/effect/dist/Order.js
function make2(compare) {
  return (self, that) => self === that ? 0 : compare(self, that);
}
var Number2 = /* @__PURE__ */ make2((self, that) => {
  if (globalThis.Number.isNaN(self) && globalThis.Number.isNaN(that))
    return 0;
  if (globalThis.Number.isNaN(self))
    return -1;
  if (globalThis.Number.isNaN(that))
    return 1;
  return self < that ? -1 : 1;
});
var mapInput = /* @__PURE__ */ dual(2, (self, f) => make2((b1, b2) => self(f(b1), f(b2))));
var isLessThan = (O) => dual(2, (self, that) => O(self, that) === -1);
var isGreaterThan = (O) => dual(2, (self, that) => O(self, that) === 1);
var isLessThanOrEqualTo = (O) => dual(2, (self, that) => O(self, that) !== 1);
var isGreaterThanOrEqualTo = (O) => dual(2, (self, that) => O(self, that) !== -1);

// node_modules/effect/dist/Option.js
var none2 = () => none;
var some2 = some;
var isNone2 = isNone;
var isSome2 = isSome;
var match = /* @__PURE__ */ dual(2, (self, {
  onNone,
  onSome
}) => isNone2(self) ? onNone() : onSome(self.value));
var getOrElse = /* @__PURE__ */ dual(2, (self, onNone) => isNone2(self) ? onNone() : self.value);
var fromNullishOr = (a) => a == null ? none2() : some2(a);
var getOrUndefined = /* @__PURE__ */ getOrElse(constUndefined);
var liftThrowable = (f) => (...a) => {
  try {
    return some2(f(...a));
  } catch {
    return none2();
  }
};
var filter = /* @__PURE__ */ dual(2, (self, predicate) => isNone2(self) ? none2() : predicate(self.value) ? some2(self.value) : none2());

// node_modules/effect/dist/Context.js
var ServiceTypeId = "~effect/Context/Service";
var Service = function() {
  function KeyClass() {}
  const self = KeyClass;
  Object.setPrototypeOf(self, ServiceProto);
  const init = (key, options) => {
    self.key = key;
    if (options?.defaultValue) {
      self[ReferenceTypeId] = ReferenceTypeId;
      self.defaultValue = options.defaultValue;
    }
    if (options?.make) {
      self.make = options.make;
    }
    if (options?.fiberCached) {
      fiberCachedKeys.add(key);
    }
    return self;
  };
  return arguments.length > 0 ? init(arguments[0], arguments[1]) : init;
};
var ServiceProto = /* @__PURE__ */ Object.assign({
  [ServiceTypeId]: ServiceTypeId
}, /* @__PURE__ */ Prototype2({
  label: "Service",
  evaluate(fiber) {
    return exitSucceed(get(fiber.context, this));
  }
}), {
  toJSON() {
    return {
      _id: "Service",
      key: this.key
    };
  },
  of(self) {
    return self;
  },
  context(self) {
    return make3(this, self);
  },
  use(f) {
    return withFiber((fiber) => f(get(fiber.context, this)));
  },
  useSync(f) {
    return withFiber((fiber) => exitSucceed(f(get(fiber.context, this))));
  }
});
var ReferenceTypeId = "~effect/Context/Reference";
var TypeId3 = "~effect/Context";
var FlattenAfterBaseHits = 8;
var makeFlat = (cacheRoot, base, maxDepth) => {
  const self = Object.create(Proto);
  self.cacheRoot = cacheRoot ?? {};
  self.base = base;
  self.depth = 0;
  self.maxDepth = maxDepth;
  return self;
};
var makeOverlay = (cacheRoot, base, overlay, depth, maxDepth) => {
  const self = Object.create(OverlayProto);
  self.cacheRoot = cacheRoot ?? {};
  self.base = base;
  self.overlay = overlay;
  self.depth = depth;
  self._flat = undefined;
  self.baseHits = 0;
  self.maxDepth = maxDepth;
  return self;
};
var applyOverlays = (map, overlay) => {
  if (!overlay)
    return;
  applyOverlays(map, overlay.parent);
  map.set(overlay.key, overlay.value);
};
var replaceOverlay = (overlay, key, value) => {
  let target = overlay;
  while (target !== undefined && target.key !== key)
    target = target.parent;
  if (target === undefined)
    return;
  const replaced = {
    key,
    value,
    parent: target.parent
  };
  let head;
  let tail;
  for (let node = overlay;node !== target; node = node.parent) {
    const copy = {
      key: node.key,
      value: node.value,
      parent: replaced
    };
    if (tail === undefined)
      head = copy;
    else
      tail.parent = copy;
    tail = copy;
  }
  return head ?? replaced;
};
var flatten = (self) => {
  if (self._flat)
    return self._flat;
  if (!self.overlay)
    return self._flat = self.base;
  const map = new Map(self.base);
  applyOverlays(map, self.overlay);
  return self._flat = map;
};
var copyMap = (self) => {
  const map = new Map(self._flat ?? self.base);
  if (!self._flat)
    applyOverlays(map, self.overlay);
  return map;
};
var notFound = /* @__PURE__ */ Symbol();
var lookup = (self, key) => {
  const impl = self;
  if (impl.overlay !== undefined)
    return overlayLookup(impl, key);
  const value = impl.base.get(key);
  return value === undefined && !impl.base.has(key) ? notFound : value;
};
var overlayLookup = (self, key) => {
  for (let overlay = self.overlay;overlay; overlay = overlay.parent) {
    if (overlay.key === key)
      return overlay.value;
  }
  const value = self.base.get(key);
  if (value === undefined && !self.base.has(key))
    return notFound;
  if (++self.baseHits >= self.base.size && self.baseHits >= FlattenAfterBaseHits) {
    self.base = self.mapUnsafe;
    self.overlay = undefined;
    self.depth = 0;
  }
  return value;
};
var makeUnsafe = (mapUnsafe, options) => {
  const maxDepth = options?.maxDepth;
  return makeFlat(undefined, mapUnsafe, Number.isInteger(maxDepth) && maxDepth >= 0 ? maxDepth : 8);
};
var Proto = {
  get mapUnsafe() {
    return this.base;
  },
  ...PipeInspectableProto,
  [TypeId3]: {
    _Services: identity
  },
  toJSON() {
    return {
      _id: "Context",
      services: Array.from(this.mapUnsafe, ([key, value]) => ({
        key,
        value
      }))
    };
  },
  [symbol2](that) {
    if (!isContext(that))
      return false;
    const self = this.mapUnsafe;
    const other = that.mapUnsafe;
    if (self.size !== other.size)
      return false;
    for (const [key, value] of self) {
      if (!other.has(key) || !equals(value, other.get(key)))
        return false;
    }
    return true;
  },
  [symbol]() {
    return number(this.mapUnsafe.size);
  }
};
var OverlayProto = /* @__PURE__ */ Object.create(Proto, {
  mapUnsafe: {
    get() {
      return flatten(this);
    },
    enumerable: true,
    configurable: true
  }
});
var hasSameCache = (self, that) => self.cacheRoot === that.cacheRoot;
var isContext = (u) => hasProperty(u, TypeId3);
var isReference = (u) => !!u[ReferenceTypeId];
var empty = () => emptyContext2;
var emptyContext2 = /* @__PURE__ */ makeUnsafe(/* @__PURE__ */ new Map);
var make3 = (key, service) => makeUnsafe(new Map([[key.key, service]]));
var add = /* @__PURE__ */ dual(3, (self, key, service) => addUnsafe(self, key.key, service));
var addUnsafe = (self, key, service) => {
  const impl = self;
  const cacheRoot = fiberCachedKeys.has(key) ? undefined : impl.cacheRoot;
  const overlay = replaceOverlay(impl.overlay, key, service);
  if (overlay !== undefined) {
    return makeOverlay(cacheRoot, impl.base, overlay, impl.depth, impl.maxDepth);
  }
  if (impl.depth >= impl.maxDepth) {
    const map = copyMap(impl);
    map.set(key, service);
    return makeFlat(cacheRoot, map, impl.maxDepth);
  }
  return makeOverlay(cacheRoot, impl.base, {
    key,
    value: service,
    parent: impl.overlay
  }, impl.depth + 1, impl.maxDepth);
};
var getOrUndefined2 = /* @__PURE__ */ dual(2, (self, key) => getOrUndefinedUnsafe(self, key.key));
var getOrUndefinedUnsafe = (self, key) => {
  const value = lookup(self, key);
  return value === notFound ? undefined : value;
};
var getUnsafe = /* @__PURE__ */ dual(2, (self, service) => {
  const value = lookup(self, service.key);
  if (value === notFound) {
    if (isReference(service))
      return getDefaultValue(service);
    throw serviceNotFoundError(service);
  }
  return value;
});
var get = getUnsafe;
var defaultValueCacheKey = "~effect/Context/defaultValue";
var getDefaultValue = (ref) => {
  if (defaultValueCacheKey in ref) {
    return ref[defaultValueCacheKey];
  }
  return ref[defaultValueCacheKey] = ref.defaultValue();
};
var getReferenceUnsafe = (self, ref) => {
  const value = lookup(self, ref.key);
  return value === notFound ? getDefaultValue(ref) : value;
};
var ServiceNotFoundErrorTypeId = "~effect/Context/ServiceNotFoundError";
var serviceNotFoundError = (service) => {
  const error = Object.assign(new Error(`Service not found${service.key ? `: ${service.key}` : ""}`), {
    key: service.key
  });
  Object.defineProperty(error, ServiceNotFoundErrorTypeId, {
    value: ServiceNotFoundErrorTypeId
  });
  if (error.stack) {
    const lines = error.stack.split(`
`);
    lines.splice(1, 3);
    error.stack = lines.join(`
`);
  }
  return error;
};
var getOption = /* @__PURE__ */ dual(2, (self, service) => {
  const value = lookup(self, service.key);
  if (value !== notFound)
    return some2(value);
  return isReference(service) ? some2(getDefaultValue(service)) : none2();
});
var merge = /* @__PURE__ */ dual(2, (self, that) => {
  const impl = self;
  if (impl.overlay === undefined && impl.base.size === 0)
    return that;
  const right = that.mapUnsafe;
  if (right.size === 0)
    return self;
  let cacheRoot = isContext(impl.cacheRoot) ? undefined : impl.cacheRoot;
  right.forEach((_, key) => {
    if (fiberCachedKeys.has(key))
      cacheRoot = undefined;
  });
  if (right.size <= impl.maxDepth) {
    const entries = new Map;
    applyOverlays(entries, impl.overlay);
    right.forEach((value, key) => entries.set(key, value));
    let overlay;
    for (const [key, value] of entries) {
      if (entries.size > impl.maxDepth || impl.base.has(key)) {
        overlay = undefined;
        break;
      }
      overlay = {
        key,
        value,
        parent: overlay
      };
    }
    if (overlay)
      return makeOverlay(cacheRoot, impl.base, overlay, entries.size, impl.maxDepth);
  }
  const map = copyMap(impl);
  right.forEach((value, key) => map.set(key, value));
  return makeFlat(cacheRoot, map, impl.maxDepth);
});
var mergeAll = (...ctxs) => {
  const map = new Map;
  for (let i = 0;i < ctxs.length; i++) {
    ctxs[i].mapUnsafe.forEach((value, key) => {
      map.set(key, value);
    });
  }
  return makeUnsafe(map);
};
var Reference = Service;

// node_modules/effect/dist/internal/array.js
var isArrayNonEmpty = (self) => self.length > 0;

// node_modules/effect/dist/internal/count.js
var normalize = (n) => n > 0 ? Math.floor(n) : 0;
var normalizeNonEmpty = (n) => Math.max(1, normalize(n));

// node_modules/effect/dist/Result.js
var succeed2 = succeed;
var fail2 = fail;
var try_ = (evaluate) => {
  if (isFunction(evaluate)) {
    try {
      return succeed2(evaluate());
    } catch (e) {
      return fail2(e);
    }
  } else {
    try {
      return succeed2(evaluate.try());
    } catch (e) {
      return fail2(evaluate.catch(e));
    }
  }
};
var isFailure2 = isFailure;
var isSuccess2 = isSuccess;
var mapError = /* @__PURE__ */ dual(2, (self, f) => isFailure2(self) ? fail2(f(self.failure)) : self);
var match2 = /* @__PURE__ */ dual(2, (self, {
  onFailure,
  onSuccess
}) => isFailure2(self) ? onFailure(self.failure) : onSuccess(self.success));
var getOrElse2 = /* @__PURE__ */ dual(2, (self, onFailure) => isFailure2(self) ? onFailure(self.failure) : self.success);
var getOrUndefined3 = /* @__PURE__ */ getOrElse2(constUndefined);
var flatMap = /* @__PURE__ */ dual(2, (self, f) => isFailure2(self) ? fail2(self.failure) : f(self.success));
var all = (input) => {
  if (Symbol.iterator in input) {
    const out = [];
    for (const e of input) {
      if (isFailure2(e)) {
        return e;
      }
      out.push(e.success);
    }
    return succeed2(out);
  }
  const fields = input;
  const out = {};
  for (const key of ownEnumerableKeys(fields)) {
    const e = fields[key];
    if (isFailure2(e)) {
      return e;
    }
    assignProperty(out, key, e.success);
  }
  return succeed2(out);
};
var gen = (...args) => {
  const f = args.length === 1 ? args[0] : args[1].bind(args[0]);
  const iterator = f();
  let state = iterator.next();
  while (!state.done) {
    const current = state.value;
    if (isFailure2(current)) {
      return current;
    }
    state = iterator.next(current.success);
  }
  return succeed2(state.value);
};

// node_modules/effect/dist/Tuple.js
var makeEquivalence = Tuple;

// node_modules/effect/dist/Iterable.js
var headUnsafe = (self) => {
  const iterator = self[Symbol.iterator]();
  const result = iterator.next();
  if (result.done)
    throw new Error("headUnsafe: empty iterable");
  return result.value;
};
var constEmpty = {
  [Symbol.iterator]() {
    return constEmptyIterator;
  }
};
var constEmptyIterator = {
  next() {
    return {
      done: true,
      value: undefined
    };
  }
};

// node_modules/effect/dist/Record.js
var has = /* @__PURE__ */ dual(2, (self, key) => Object.hasOwn(self, key));
var keys = (self) => Object.keys(self);
var isSubrecordBy = (equivalence) => dual(2, (self, that) => {
  for (const key of keys(self)) {
    if (!has(that, key) || !equivalence(self[key], that[key])) {
      return false;
    }
  }
  return true;
});
var makeEquivalence2 = (equivalence) => {
  const is = isSubrecordBy(equivalence);
  return (self, that) => is(self, that) && is(that, self);
};

// node_modules/effect/dist/Array.js
var Array2 = globalThis.Array;
var fromIterable = (collection) => Array2.isArray(collection) ? collection : Array2.from(collection);
var isArray = Array2.isArray;
var isArrayNonEmpty2 = isArrayNonEmpty;
var isReadonlyArrayNonEmpty = isArrayNonEmpty;
function isCanonicalArrayIndex(key) {
  const index = Number(key);
  return String(index) === key && Number.isInteger(index) && index >= 0 && index < 2 ** 32 - 1;
}
var empty2 = () => [];
var of = (a) => [a];
var map = /* @__PURE__ */ dual(2, (self, f) => self.map(f));
var makeEquivalence3 = Array_;

// node_modules/effect/dist/Duration.js
var TypeId4 = "~effect/Duration";
var bigint0 = /* @__PURE__ */ BigInt(0);
var bigint1 = /* @__PURE__ */ BigInt(1);
var bigint2 = /* @__PURE__ */ BigInt(2);
var bigint10 = /* @__PURE__ */ BigInt(10);
var bigint24 = /* @__PURE__ */ BigInt(24);
var bigint60 = /* @__PURE__ */ BigInt(60);
var bigint1e3 = /* @__PURE__ */ BigInt(1000);
var bigint1e6 = /* @__PURE__ */ BigInt(1e6);
var bigint1e9 = /* @__PURE__ */ BigInt(1e9);
var bigintNanosPerMinute = /* @__PURE__ */ BigInt(60000000000);
var bigintNanosPerHour = /* @__PURE__ */ BigInt(3600000000000);
var bigintNanosPerDay = /* @__PURE__ */ BigInt(86400000000000);
var bigintNanosPerWeek = /* @__PURE__ */ BigInt(604800000000000);
var roundTiesAwayFromZero = (input) => BigInt(Math.sign(input) * Math.round(Math.abs(input)));
var roundMillisToNanos = (millis) => Number.isInteger(millis) ? BigInt(millis) * bigint1e6 : roundTiesAwayFromZero(millis * 1e6);
var fromNanosNumber = (nanos) => make4(Number.isFinite(nanos) ? roundTiesAwayFromZero(nanos) : nanos);
var nanosToUnit = (nanos, divisor) => {
  const value = Number(nanos);
  if (Number.isFinite(value))
    return value / divisor;
  const scale = BigInt(divisor);
  return Number(nanos / scale) + Number(nanos % scale) / divisor;
};
var parseNanos = (input, scale) => {
  const decimalIndex = input.indexOf(".");
  if (decimalIndex === -1)
    return BigInt(input) * scale;
  const isNegative = input[0] === "-";
  const fractional = input.slice(decimalIndex + 1);
  const fractionalScale = bigint10 ** BigInt(fractional.length);
  const scaled = (BigInt(input.slice(isNegative ? 1 : 0, decimalIndex)) * fractionalScale + BigInt(fractional)) * scale;
  return divideTiesAwayFromZero(isNegative ? -scaled : scaled, fractionalScale);
};
var divideTiesAwayFromZero = (numerator, denominator) => {
  const absolute = numerator < bigint0 ? -numerator : numerator;
  const rounded = absolute / denominator + (absolute % denominator * bigint2 >= denominator ? bigint1 : bigint0);
  return numerator < bigint0 ? -rounded : rounded;
};
var fromMillisString = (input, scale) => {
  const millis = Number(input) * scale;
  if (!Number.isFinite(millis))
    return make4(millis);
  const nanos = parseNanos(input, BigInt(scale) * bigint1e6);
  return make4(Number.isInteger(millis) && BigInt(millis) * bigint1e6 === nanos ? millis : nanos);
};
var DURATION_REGEXP = /^(-?\d+(?:\.\d+)?)\s+(nanos?|micros?|millis?|seconds?|minutes?|hours?|days?|weeks?)$/;
var fromInputUnsafe = (input) => {
  switch (typeof input) {
    case "number":
      return millis(input);
    case "bigint":
      return nanos(input);
    case "string": {
      if (input === "Infinity") {
        return infinity;
      }
      if (input === "-Infinity") {
        return negativeInfinity;
      }
      const match = DURATION_REGEXP.exec(input);
      if (!match)
        break;
      const [_, valueStr, unit] = match;
      if (unit === "nano" || unit === "nanos") {
        return nanos(parseNanos(valueStr, bigint1));
      }
      if (unit === "micro" || unit === "micros") {
        return nanos(parseNanos(valueStr, bigint1e3));
      }
      switch (unit) {
        case "milli":
        case "millis":
          return fromMillisString(valueStr, 1);
        case "second":
        case "seconds":
          return fromMillisString(valueStr, 1000);
        case "minute":
        case "minutes":
          return fromMillisString(valueStr, 60000);
        case "hour":
        case "hours":
          return fromMillisString(valueStr, 3600000);
        case "day":
        case "days":
          return fromMillisString(valueStr, 86400000);
        case "week":
        case "weeks":
          return fromMillisString(valueStr, 604800000);
      }
      break;
    }
    case "object": {
      if (input === null)
        break;
      if (TypeId4 in input)
        return input;
      if (Array.isArray(input)) {
        if (input.length !== 2 || !input.every(isNumber)) {
          return invalid(input);
        }
        if (Number.isNaN(input[0]) || Number.isNaN(input[1])) {
          return zero;
        }
        if (input[0] === -Infinity || input[1] === -Infinity) {
          return negativeInfinity;
        }
        if (input[0] === Infinity || input[1] === Infinity) {
          return infinity;
        }
        const nanos = input[0] * 1e9 + input[1];
        return Number.isFinite(nanos) && Number.isInteger(input[0]) && Number.isInteger(input[1]) ? make4(BigInt(input[0]) * bigint1e9 + BigInt(input[1])) : fromNanosNumber(nanos);
      }
      const obj = input;
      let millis = 0;
      if (obj.weeks)
        millis += obj.weeks * 604800000;
      if (obj.days)
        millis += obj.days * 86400000;
      if (obj.hours)
        millis += obj.hours * 3600000;
      if (obj.minutes)
        millis += obj.minutes * 60000;
      if (obj.seconds)
        millis += obj.seconds * 1000;
      if (obj.milliseconds)
        millis += obj.milliseconds;
      if (!obj.microseconds && !obj.nanoseconds) {
        if (!Number.isFinite(millis))
          return make4(millis);
        const exact = sumObjectNanos(obj);
        return exact === undefined || BigInt(millis) * bigint1e6 === exact ? make4(millis) : make4(exact);
      }
      const nanos = millis * 1e6 + (obj.microseconds ?? 0) * 1000 + (obj.nanoseconds ?? 0);
      const exact = Number.isFinite(nanos) ? sumObjectNanos(obj) : undefined;
      return exact === undefined ? fromNanosNumber(nanos) : make4(exact);
    }
  }
  return invalid(input);
};
var isIntegerOrUnset = (n) => !n || Number.isInteger(n);
var sumObjectNanos = (obj) => {
  if (!isIntegerOrUnset(obj.weeks) || !isIntegerOrUnset(obj.days) || !isIntegerOrUnset(obj.hours) || !isIntegerOrUnset(obj.minutes) || !isIntegerOrUnset(obj.seconds) || !isIntegerOrUnset(obj.milliseconds) || !isIntegerOrUnset(obj.microseconds) || !isIntegerOrUnset(obj.nanoseconds))
    return;
  let nanos = bigint0;
  if (obj.weeks)
    nanos += BigInt(obj.weeks) * bigintNanosPerWeek;
  if (obj.days)
    nanos += BigInt(obj.days) * bigintNanosPerDay;
  if (obj.hours)
    nanos += BigInt(obj.hours) * bigintNanosPerHour;
  if (obj.minutes)
    nanos += BigInt(obj.minutes) * bigintNanosPerMinute;
  if (obj.seconds)
    nanos += BigInt(obj.seconds) * bigint1e9;
  if (obj.milliseconds)
    nanos += BigInt(obj.milliseconds) * bigint1e6;
  if (obj.microseconds)
    nanos += BigInt(obj.microseconds) * bigint1e3;
  if (obj.nanoseconds)
    nanos += BigInt(obj.nanoseconds);
  return nanos;
};
var invalid = (input) => {
  throw new Error(`Invalid Input: ${input}`);
};
var zeroDurationValue = {
  _tag: "Millis",
  millis: 0
};
var infinityDurationValue = {
  _tag: "Infinity"
};
var negativeInfinityDurationValue = {
  _tag: "NegativeInfinity"
};
var DurationProto = {
  [TypeId4]: TypeId4,
  [symbol]() {
    switch (this.value._tag) {
      case "Millis":
        return hash(roundMillisToNanos(this.value.millis));
      case "Nanos":
        return hash(this.value.nanos);
      default:
        return structure(this.value);
    }
  },
  [symbol2](that) {
    return isDuration(that) && equals2(this, that);
  },
  toString() {
    switch (this.value._tag) {
      case "Infinity":
        return "Infinity";
      case "NegativeInfinity":
        return "-Infinity";
      case "Nanos":
        return `${this.value.nanos} nanos`;
      case "Millis":
        return `${this.value.millis} millis`;
    }
  },
  toJSON() {
    switch (this.value._tag) {
      case "Millis":
        return {
          _id: "Duration",
          _tag: "Millis",
          millis: this.value.millis
        };
      case "Nanos":
        return {
          _id: "Duration",
          _tag: "Nanos",
          nanos: String(this.value.nanos)
        };
      case "Infinity":
        return {
          _id: "Duration",
          _tag: "Infinity"
        };
      case "NegativeInfinity":
        return {
          _id: "Duration",
          _tag: "NegativeInfinity"
        };
    }
  },
  [NodeInspectSymbol]() {
    return this.toJSON();
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var make4 = (input) => {
  const duration = Object.create(DurationProto);
  if (typeof input === "number") {
    if (isNaN(input) || input === 0 || Object.is(input, -0)) {
      duration.value = zeroDurationValue;
    } else if (!Number.isFinite(input)) {
      duration.value = input > 0 ? infinityDurationValue : negativeInfinityDurationValue;
    } else if (!Number.isInteger(input)) {
      duration.value = {
        _tag: "Nanos",
        nanos: roundMillisToNanos(input)
      };
    } else {
      duration.value = {
        _tag: "Millis",
        millis: input
      };
    }
  } else if (input === bigint0) {
    duration.value = zeroDurationValue;
  } else {
    duration.value = {
      _tag: "Nanos",
      nanos: input
    };
  }
  return duration;
};
var isDuration = (u) => hasProperty2(u, TypeId4);
var isFinite = (self) => self.value._tag !== "Infinity" && self.value._tag !== "NegativeInfinity";
var isZero = (self) => {
  switch (self.value._tag) {
    case "Millis":
      return self.value.millis === 0;
    case "Nanos":
      return self.value.nanos === bigint0;
    case "Infinity":
    case "NegativeInfinity":
      return false;
  }
};
var isNegative = (self) => {
  switch (self.value._tag) {
    case "Millis":
      return self.value.millis < 0;
    case "Nanos":
      return self.value.nanos < bigint0;
    case "NegativeInfinity":
      return true;
    case "Infinity":
      return false;
  }
};
var abs = (self) => {
  switch (self.value._tag) {
    case "Infinity":
    case "NegativeInfinity":
      return infinity;
    case "Millis":
      return self.value.millis < 0 ? make4(-self.value.millis) : self;
    case "Nanos":
      return self.value.nanos < bigint0 ? make4(-self.value.nanos) : self;
  }
};
var zero = /* @__PURE__ */ make4(0);
var infinity = /* @__PURE__ */ make4(Infinity);
var negativeInfinity = /* @__PURE__ */ make4(-Infinity);
var nanos = (nanos) => make4(nanos);
var millis = (millis) => make4(millis);
var seconds = (seconds) => make4(seconds * 1000);
var toMillis = (self) => match3(fromInputUnsafe(self), {
  onMillis: identity,
  onNanos: (nanos) => nanosToUnit(nanos, 1e6),
  onInfinity: () => Infinity,
  onNegativeInfinity: () => -Infinity
});
var toNanosUnsafe = (input) => {
  const self = fromInputUnsafe(input);
  switch (self.value._tag) {
    case "Infinity":
    case "NegativeInfinity":
      throw new Error("Cannot convert infinite duration to nanos");
    case "Nanos":
      return self.value.nanos;
    case "Millis":
      return roundMillisToNanos(self.value.millis);
  }
};
var match3 = /* @__PURE__ */ dual(2, (self, options) => {
  switch (self.value._tag) {
    case "Millis":
      return options.onMillis(self.value.millis);
    case "Nanos":
      return options.onNanos(self.value.nanos);
    case "Infinity":
      return options.onInfinity();
    case "NegativeInfinity":
      return (options.onNegativeInfinity ?? options.onInfinity)();
  }
});
var matchPair = /* @__PURE__ */ dual(3, (self, that, options) => {
  if (self.value._tag === "Infinity" || self.value._tag === "NegativeInfinity" || that.value._tag === "Infinity" || that.value._tag === "NegativeInfinity")
    return options.onInfinity(self, that);
  if (self.value._tag === "Millis") {
    return that.value._tag === "Millis" ? options.onMillis(self.value.millis, that.value.millis) : options.onNanos(toNanosUnsafe(self), that.value.nanos);
  } else {
    return options.onNanos(self.value.nanos, toNanosUnsafe(that));
  }
});
var Order = /* @__PURE__ */ make2((self, that) => matchPair(self, that, {
  onMillis: (self, that) => self < that ? -1 : self > that ? 1 : 0,
  onNanos: (self, that) => self < that ? -1 : self > that ? 1 : 0,
  onInfinity: (self, that) => {
    if (self.value._tag === that.value._tag)
      return 0;
    if (self.value._tag === "Infinity")
      return 1;
    if (self.value._tag === "NegativeInfinity")
      return -1;
    if (that.value._tag === "Infinity")
      return -1;
    return 1;
  }
}));
var Equivalence = (self, that) => matchPair(self, that, {
  onMillis: (self, that) => self === that,
  onNanos: (self, that) => self === that,
  onInfinity: (self, that) => self.value._tag === that.value._tag
});
var isLessThanOrEqualTo2 = /* @__PURE__ */ isLessThanOrEqualTo(Order);
var equals2 = /* @__PURE__ */ dual(2, (self, that) => Equivalence(self, that));
var parts = (self) => {
  if (self.value._tag === "Infinity") {
    return {
      days: Infinity,
      hours: Infinity,
      minutes: Infinity,
      seconds: Infinity,
      millis: Infinity,
      nanos: Infinity
    };
  }
  if (self.value._tag === "NegativeInfinity") {
    return {
      days: -Infinity,
      hours: -Infinity,
      minutes: -Infinity,
      seconds: -Infinity,
      millis: -Infinity,
      nanos: -Infinity
    };
  }
  const n = toNanosUnsafe(self);
  const neg = n < bigint0;
  const a = neg ? -n : n;
  const ms = a / bigint1e6;
  const sec = ms / bigint1e3;
  const min = sec / bigint60;
  const hr = min / bigint60;
  const d = hr / bigint24;
  const sign = neg ? -1 : 1;
  return {
    days: sign * Number(d),
    hours: sign * Number(hr % bigint24),
    minutes: sign * Number(min % bigint60),
    seconds: sign * Number(sec % bigint60),
    millis: sign * Number(ms % bigint1e3),
    nanos: sign * Number(a % bigint1e6)
  };
};
var format2 = (self) => {
  if (self.value._tag === "Infinity") {
    return "Infinity";
  }
  if (self.value._tag === "NegativeInfinity") {
    return "-Infinity";
  }
  if (isZero(self)) {
    return "0";
  }
  if (isNegative(self)) {
    return "-" + format2(abs(self));
  }
  const fragments = parts(self);
  const pieces = [];
  if (fragments.days !== 0) {
    pieces.push(`${fragments.days}d`);
  }
  if (fragments.hours !== 0) {
    pieces.push(`${fragments.hours}h`);
  }
  if (fragments.minutes !== 0) {
    pieces.push(`${fragments.minutes}m`);
  }
  if (fragments.seconds !== 0) {
    pieces.push(`${fragments.seconds}s`);
  }
  if (fragments.millis !== 0) {
    pieces.push(`${fragments.millis}ms`);
  }
  if (fragments.nanos !== 0) {
    pieces.push(`${fragments.nanos}ns`);
  }
  return pieces.join(" ");
};

// node_modules/effect/dist/Scheduler.js
var defaultScheduler;
var getDefaultScheduler = () => defaultScheduler ??= new MixedScheduler;
var setMicrotask = (f) => {
  let cancelled = false;
  Promise.resolve().then(() => {
    if (!cancelled)
      f();
  });
  return () => {
    cancelled = true;
  };
};
var postTask = (scheduler, f) => {
  let cancelled = false;
  scheduler.postTask(() => {
    if (cancelled)
      return;
    try {
      f();
    } catch (error) {
      setTimeout(() => {
        throw error;
      }, 0);
    }
  });
  return () => {
    cancelled = true;
  };
};
var channel;
var makeChannel = () => {
  const tasks = [];
  const {
    port1,
    port2
  } = new MessageChannel;
  port1.onmessage = () => tasks.shift()();
  return {
    postTask(task) {
      port2.postMessage(0);
      tasks.push(task);
    }
  };
};
var setTimer = typeof globalThis.setImmediate === "function" ? (f) => {
  const timer = globalThis.setImmediate(f);
  return () => globalThis.clearImmediate(timer);
} : (f) => {
  const scheduler = globalThis.scheduler;
  if (typeof scheduler?.postTask === "function")
    return postTask(scheduler, f);
  if ("onmessage" in globalThis && typeof MessageChannel === "function") {
    return postTask(channel ??= makeChannel(), f);
  }
  const timer = setTimeout(f, 0);
  return () => clearTimeout(timer);
};
var setImmediate = (f) => {
  try {
    return setTimer(f);
  } catch {
    return setMicrotask(f);
  }
};

class MixedScheduler {
  executionMode;
  setImmediate;
  constructor(executionMode = "async", setImmediateFn) {
    this.executionMode = executionMode;
    this.setImmediate = setImmediateFn ?? (executionMode === "sync" ? setMicrotask : setImmediate);
  }
  shouldYield(fiber) {
    return fiber.currentOpCount >= fiber.cache.maxOpsBeforeYield;
  }
  makeDispatcher() {
    return new MixedSchedulerDispatcher(this.setImmediate);
  }
}

class MixedSchedulerDispatcher {
  buckets = [];
  running = undefined;
  setImmediate;
  constructor(setImmediateFn) {
    this.setImmediate = setImmediateFn;
  }
  scheduleTask(task, priority) {
    const buckets = this.buckets;
    let index = 0;
    while (index < buckets.length && buckets[index][0] < priority)
      index++;
    if (index === buckets.length) {
      buckets.push([priority, [task]]);
    } else if (buckets[index][0] === priority) {
      buckets[index][1].push(task);
    } else {
      buckets.splice(index, 0, [priority, [task]]);
    }
    this.running ??= this.setImmediate(this.afterScheduled);
  }
  afterScheduled = () => {
    this.running = undefined;
    this.runTasks();
  };
  runTasks() {
    const buckets = this.buckets;
    this.buckets = [];
    for (let i = 0;i < buckets.length; i++) {
      const toRun = buckets[i][1];
      for (let j = 0;j < toRun.length; j++) {
        toRun[j]();
      }
    }
  }
  flush() {
    while (this.buckets.length > 0) {
      this.running?.();
      this.running = undefined;
      this.runTasks();
    }
  }
}

// node_modules/effect/dist/Data.js
var TaggedError2 = TaggedError;

// node_modules/effect/dist/encoding/EncodingError.js
var EncodingErrorTypeId = "~effect/encoding/EncodingError";

class EncodingError extends (/* @__PURE__ */ TaggedError2("EncodingError")) {
  [EncodingErrorTypeId] = EncodingErrorTypeId;
}

// node_modules/effect/dist/encoding/Hex.js
var random2 = (length) => {
  switch (length) {
    case 16:
      return random16();
    case 32:
      return random32();
    default: {
      let result = "";
      for (let i = length >>> 3;i > 0; i--) {
        result += random8();
      }
      return result;
    }
  }
};
var hexCharCodes = /* @__PURE__ */ Uint8Array.from("0123456789abcdef", (c) => c.charCodeAt(0));
var randomWord = () => Math.random() * 4294967296 >>> 0;
var random8 = () => {
  const a = randomWord();
  return String.fromCharCode(hexCharCodes[a >>> 28], hexCharCodes[a >>> 24 & 15], hexCharCodes[a >>> 20 & 15], hexCharCodes[a >>> 16 & 15], hexCharCodes[a >>> 12 & 15], hexCharCodes[a >>> 8 & 15], hexCharCodes[a >>> 4 & 15], hexCharCodes[a & 15]);
};
var random16 = () => {
  const a = randomWord();
  const b = randomWord();
  return String.fromCharCode(hexCharCodes[a >>> 28], hexCharCodes[a >>> 24 & 15], hexCharCodes[a >>> 20 & 15], hexCharCodes[a >>> 16 & 15], hexCharCodes[a >>> 12 & 15], hexCharCodes[a >>> 8 & 15], hexCharCodes[a >>> 4 & 15], hexCharCodes[a & 15], hexCharCodes[b >>> 28], hexCharCodes[b >>> 24 & 15], hexCharCodes[b >>> 20 & 15], hexCharCodes[b >>> 16 & 15], hexCharCodes[b >>> 12 & 15], hexCharCodes[b >>> 8 & 15], hexCharCodes[b >>> 4 & 15], hexCharCodes[b & 15]);
};
var random32 = () => {
  const a = randomWord();
  const b = randomWord();
  const c = randomWord();
  const d = randomWord();
  return String.fromCharCode(hexCharCodes[a >>> 28], hexCharCodes[a >>> 24 & 15], hexCharCodes[a >>> 20 & 15], hexCharCodes[a >>> 16 & 15], hexCharCodes[a >>> 12 & 15], hexCharCodes[a >>> 8 & 15], hexCharCodes[a >>> 4 & 15], hexCharCodes[a & 15], hexCharCodes[b >>> 28], hexCharCodes[b >>> 24 & 15], hexCharCodes[b >>> 20 & 15], hexCharCodes[b >>> 16 & 15], hexCharCodes[b >>> 12 & 15], hexCharCodes[b >>> 8 & 15], hexCharCodes[b >>> 4 & 15], hexCharCodes[b & 15], hexCharCodes[c >>> 28], hexCharCodes[c >>> 24 & 15], hexCharCodes[c >>> 20 & 15], hexCharCodes[c >>> 16 & 15], hexCharCodes[c >>> 12 & 15], hexCharCodes[c >>> 8 & 15], hexCharCodes[c >>> 4 & 15], hexCharCodes[c & 15], hexCharCodes[d >>> 28], hexCharCodes[d >>> 24 & 15], hexCharCodes[d >>> 20 & 15], hexCharCodes[d >>> 16 & 15], hexCharCodes[d >>> 12 & 15], hexCharCodes[d >>> 8 & 15], hexCharCodes[d >>> 4 & 15], hexCharCodes[d & 15]);
};

// node_modules/effect/dist/Tracer.js
var ParentSpanKey2 = "effect/Tracer/ParentSpan";

class ParentSpan extends (/* @__PURE__ */ Service()(ParentSpanKey2)) {
}
var make5 = (options) => options;
var DisablePropagation = /* @__PURE__ */ Reference("effect/Tracer/DisablePropagation", {
  defaultValue: constFalse
});
var CurrentTraceLevel = /* @__PURE__ */ Reference("effect/Tracer/CurrentTraceLevel", {
  defaultValue: () => "Info"
});
var MinimumTraceLevel = /* @__PURE__ */ Reference("effect/Tracer/MinimumTraceLevel", {
  defaultValue: () => "All"
});
var nativeTracer = /* @__PURE__ */ make5({
  span: (options) => new NativeSpan(options)
});

class NativeSpan {
  _tag = "Span";
  sampled;
  name;
  parent;
  annotations;
  links;
  startTime;
  kind;
  status;
  _traceId = undefined;
  _spanId = undefined;
  _attributes = undefined;
  _events = undefined;
  constructor(options) {
    this.name = options.name;
    this.parent = options.parent;
    this.annotations = options.annotations;
    this.links = options.links;
    this.startTime = options.startTime;
    this.kind = options.kind;
    this.sampled = options.sampled;
    this.status = {
      _tag: "Started",
      startTime: options.startTime
    };
  }
  get traceId() {
    return this._traceId ??= getOrUndefined(this.parent)?.traceId ?? random2(32);
  }
  get spanId() {
    return this._spanId ??= random2(16);
  }
  get attributes() {
    return this._attributes ??= new Map;
  }
  get events() {
    return this._events ??= [];
  }
  end(endTime, exit) {
    if (this.status._tag === "Ended")
      return;
    this.status = {
      _tag: "Ended",
      endTime,
      exit,
      startTime: this.status.startTime
    };
  }
  attribute(key, value) {
    if (this.status._tag === "Ended")
      return;
    this.attributes.set(key, value);
  }
  event(name, startTime, attributes) {
    if (this.status._tag === "Ended")
      return;
    this.events.push([name, startTime, attributes ?? {}]);
  }
  addLinks(links) {
    if (this.status._tag === "Ended")
      return;
    this.links.push(...links);
  }
}

// node_modules/effect/dist/internal/references.js
var CurrentStackFrame = /* @__PURE__ */ Reference(CurrentStackFrameKey, {
  defaultValue: constUndefined
});
var TracerEnabled = /* @__PURE__ */ Reference(TracerEnabledKey, {
  defaultValue: () => defaultTracerEnabled
});
var TracerTimingEnabled = /* @__PURE__ */ Reference("effect/References/TracerTimingEnabled", {
  defaultValue: constTrue
});
var TracerSpanAnnotations = /* @__PURE__ */ Reference("effect/References/TracerSpanAnnotations", {
  defaultValue: () => ({})
});
var TracerSpanLinks = /* @__PURE__ */ Reference("effect/References/TracerSpanLinks", {
  defaultValue: () => []
});
var CurrentLogAnnotations = /* @__PURE__ */ Reference("effect/References/CurrentLogAnnotations", {
  defaultValue: () => ({})
});
var UnhandledLogLevel = /* @__PURE__ */ Reference("effect/References/UnhandledLogLevel", {
  defaultValue: () => "Error"
});
var CurrentLogSpans = /* @__PURE__ */ Reference("effect/References/CurrentLogSpans", {
  defaultValue: () => []
});

// node_modules/effect/dist/internal/tracer.js
var addSpanStackTrace = (options) => {
  if (options?.captureStackTrace === false) {
    return options;
  } else if (options?.captureStackTrace !== undefined && typeof options.captureStackTrace !== "boolean") {
    return options;
  }
  const limit = getStackTraceLimit();
  if (limit === 0 && options?.captureStackTrace !== true) {
    return {
      ...options,
      captureStackTrace: false
    };
  }
  setStackTraceLimit(3);
  const traceError = new Error;
  setStackTraceLimit(limit);
  return {
    ...options,
    captureStackTrace: spanCleaner(() => traceError.stack)
  };
};
var makeStackCleaner = (line) => (stack) => {
  let cache;
  return () => {
    if (cache !== undefined)
      return cache;
    const trace = stack();
    if (!trace)
      return;
    const lines = trace.split(`
`);
    if (lines[line] !== undefined) {
      cache = lines[line].trim();
      return cache;
    }
  };
};
var spanCleaner = /* @__PURE__ */ makeStackCleaner(3);

// node_modules/effect/dist/internal/effect.js
class Interrupt extends ReasonBase {
  constructor(fiberId, annotations = constEmptyAnnotations) {
    super("Interrupt", annotations, "Interrupted");
    this.fiberId = fiberId;
  }
  toString() {
    return `Interrupt(${this.fiberId})`;
  }
  toJSON() {
    return {
      _tag: "Interrupt",
      fiberId: this.fiberId
    };
  }
  [symbol2](that) {
    return isInterruptReason(that) && this.fiberId === that.fiberId && this.annotations === that.annotations;
  }
  [symbol]() {
    return string(`${this._tag}:${this.fiberId}`);
  }
}
var causeInterrupt = (fiberId) => new CauseImpl([new Interrupt(fiberId)]);
var hasFails = (self) => self.reasons.some(isFailReason);
var findError = (self) => {
  for (let i = 0;i < self.reasons.length; i++) {
    const reason = self.reasons[i];
    if (reason._tag === "Fail") {
      return succeed2(reason.error);
    }
  }
  return fail2(self);
};
var hasDies = (self) => self.reasons.some(isDieReason);
var causeElectDefects = (self) => hasDies(self) && hasFails(self) ? causeFromReasons(self.reasons.map((reason) => reason._tag === "Fail" && !isDone(reason.error) ? new Die(reason.error, reason.annotations) : reason)) : self;
var findRecoverableError = (self) => hasDies(self) ? fail2(causeElectDefects(self)) : findError(self);
var hasInterrupts = (self) => self.reasons.some(isInterruptReason);
var causeFilterInterruptors = (self) => {
  let interruptors;
  for (let i = 0;i < self.reasons.length; i++) {
    const f = self.reasons[i];
    if (f._tag !== "Interrupt")
      continue;
    interruptors ??= new Set;
    if (f.fiberId !== undefined) {
      interruptors.add(f.fiberId);
    }
  }
  return interruptors ? succeed2(interruptors) : fail2(self);
};
var hasInterruptsOnly = (self) => self.reasons.length > 0 && self.reasons.every(isInterruptReason);
var reasonAnnotations = (self) => makeUnsafe(self.annotations);
var causeMap = /* @__PURE__ */ dual(2, (self, f) => {
  let hasFail = false;
  const failures = self.reasons.map((failure) => {
    if (isFailReason(failure)) {
      hasFail = true;
      return new Fail(f(failure.error), failure.annotations);
    }
    return failure;
  });
  return hasFail ? causeFromReasons(failures) : self;
});
var causeSquash = (self) => {
  let die;
  for (const reason of self.reasons) {
    if (reason._tag === "Fail")
      return reason.error;
    if (reason._tag === "Die")
      die ??= reason;
  }
  if (die !== undefined)
    return die.defect;
  if (self.reasons.length > 0)
    return new globalThis.Error("All fibers interrupted without error");
  return new globalThis.Error("Empty cause");
};
var causePrettyErrors = (self, options) => {
  const errors = [];
  const interrupts = [];
  if (self.reasons.length === 0)
    return errors;
  const prevStackLimit = getStackTraceLimit();
  if (prevStackLimit !== 0)
    setStackTraceLimit(1);
  try {
    for (const failure of self.reasons) {
      if (failure._tag === "Interrupt") {
        interrupts.push(failure);
        continue;
      }
      errors.push(causePrettyError(failure._tag === "Die" ? failure.defect : failure.error, failure.annotations, options));
    }
    if (errors.length === 0) {
      const cause = new Error("The fiber was interrupted by:");
      cause.name = "InterruptCause";
      cause.stack = interruptCauseStack(cause, interrupts);
      const error = new globalThis.Error("All fibers interrupted without error", {
        cause
      });
      error.name = "InterruptError";
      error.stack = `${error.name}: ${error.message}`;
      errors.push(causePrettyError(error, interrupts[0].annotations, options));
    }
  } finally {
    if (prevStackLimit !== 0)
      setStackTraceLimit(prevStackLimit);
  }
  return errors;
};
var causePrettyError = (original, annotations, options, seen = new Set) => {
  const kind = typeof original;
  let error;
  if (original && kind === "object") {
    seen.add(original);
    const cause = original.cause;
    error = new globalThis.Error(causePrettyMessage(original), {
      cause: cause !== undefined && !seen.has(cause) ? causePrettyError(cause, undefined, undefined, seen) : undefined
    });
    if (typeof original.name === "string") {
      error.name = original.name;
    }
    if (typeof original.stack === "string") {
      error.stack = cleanErrorStack(original.stack, error, annotations);
    } else {
      const stack = `${error.name}: ${error.message}`;
      error.stack = annotations ? addStackAnnotations(stack, annotations) : stack;
    }
    if (options?.includeCauseInStack) {
      error.stack = renderPrettyError(error);
    }
    for (const key of Object.keys(original)) {
      if (!(key in error)) {
        error[key] = original[key];
      }
    }
  } else {
    error = new globalThis.Error(!original ? `Unknown error: ${original}` : kind === "string" ? original : formatJson(original));
    const stack = `${error.name}: ${error.message}`;
    error.stack = annotations ? addStackAnnotations(stack, annotations) : stack;
  }
  return error;
};
var causePrettyMessage = (u) => {
  if (typeof u.message === "string") {
    return u.message;
  } else if (typeof u.toString === "function" && u.toString !== Object.prototype.toString && u.toString !== Array.prototype.toString) {
    try {
      return u.toString();
    } catch {}
  }
  return formatJson(u);
};
var locationRegExp = /\((.*)\)/g;
var cleanErrorStack = (stack, error, annotations) => {
  const message = `${error.name}: ${error.message}`;
  const lines = (stack.startsWith(message) ? stack.slice(message.length) : stack).split(`
`);
  const out = [message];
  for (let i = 1;i < lines.length; i++) {
    if (/Generator\.next|~effect\/(?:Effect|Utils)/.test(lines[i])) {
      break;
    }
    out.push(lines[i]);
  }
  return annotations ? addStackAnnotations(out.join(`
`), annotations) : out.join(`
`);
};
var addStackAnnotations = (stack, annotations) => {
  const frame = annotations?.get(StackTraceKey);
  if (frame) {
    stack = `${stack}
${currentStackTrace(frame)}`;
  }
  return stack;
};
var interruptCauseStack = (error, interrupts) => {
  const out = [`${error.name}: ${error.message}`];
  for (const current of interrupts) {
    const fiberId = current.fiberId !== undefined ? `#${current.fiberId}` : "unknown";
    const frame = current.annotations.get(InterruptorStackTrace.key);
    out.push(`    at fiber (${fiberId})`);
    if (frame)
      out.push(currentStackTrace(frame));
  }
  return out.join(`
`);
};
var currentStackTrace = (frame) => {
  const out = [];
  let current = frame;
  let i = 0;
  while (current && i < 10) {
    const stack = current.stack();
    if (stack) {
      const locationMatchAll = stack.matchAll(locationRegExp);
      let match = false;
      for (const [, location2] of locationMatchAll) {
        match = true;
        out.push(`    at ${current.name} (${location2})`);
      }
      if (!match) {
        out.push(`    at ${current.name} (${stack.replace(/^at /, "")})`);
      }
    } else {
      out.push(`    at ${current.name}`);
    }
    current = current.parent;
    i++;
  }
  return out.join(`
`);
};
var causePretty = (cause) => causePrettyErrors(cause).map(renderPrettyError).join(`
`);
var renderPrettyError = (e) => e.cause ? `${e.stack} {
${renderErrorCause(e.cause, "  ")}
}` : e.stack;
var renderErrorCause = (cause, prefix) => {
  const lines = cause.stack.split(`
`);
  let stack = `${prefix}[cause]: ${lines[0]}`;
  for (let i = 1, len = lines.length;i < len; i++) {
    stack += `
${prefix}${lines[i]}`;
  }
  if (cause.cause) {
    stack += ` {
${renderErrorCause(cause.cause, `${prefix}  `)}
${prefix}}`;
  }
  return stack;
};
var FiberTypeId = "~effect/Fiber";
var fiberVariance = {
  _A: identity,
  _E: identity
};
var nextFiberId = 0;
var AsyncResource = /* @__PURE__ */ (() => {
  try {
    return globalThis.process?.getBuiltinModule?.("node:async_hooks")?.AsyncResource;
  } catch {
    return;
  }
})();
var captureAsyncContext = () => AsyncResource === undefined ? undefined : new AsyncResource("effect/Fiber");
var getCurrentFiber = () => globalThis[currentFiberTypeId];

class FiberImpl {
  constructor(context, interruptible = true, parent) {
    this.setContext(context);
    this.id = ++nextFiberId;
    this.currentOpCount = 0;
    this.interruptible = interruptible;
    this._stack = [];
    this._observers = undefined;
    this._exit = undefined;
    this._children = undefined;
    this._interruptedCause = undefined;
    this._yielded = undefined;
    this._autoYielded = false;
    this._running = false;
    this._deferredInterrupt = false;
    this._parent = undefined;
    this._asyncContext = undefined;
    this.cache.runtimeMetrics?.recordFiberStart(this.context);
    this.supervisor = this.cache.supervisor;
    this.supervisor?.onStart(this, parent);
  }
  get [FiberTypeId]() {
    return fiberVariance;
  }
  get currentDispatcher() {
    return this._dispatcher ??= this.cache.scheduler.makeDispatcher();
  }
  getRef(ref) {
    return getReferenceUnsafe(this.context, ref);
  }
  addObserver(cb) {
    if (this._exit) {
      cb(this._exit);
      return constVoid;
    }
    (this._observers ??= []).push(cb);
    return () => this.removeObserver(cb);
  }
  removeObserver(cb) {
    if (this._exit || this._observers === undefined)
      return;
    const index = this._observers.indexOf(cb);
    if (index >= 0) {
      this._observers.splice(index, 1);
    }
  }
  interruptUnsafe(fiberId, annotations) {
    if (this._exit) {
      return;
    }
    let cause = causeInterrupt(fiberId);
    if (this.cache.stackFrame) {
      cause = causeAnnotateMap(cause, new Map([[StackTraceKey, this.cache.stackFrame]]));
    }
    if (annotations) {
      cause = causeAnnotateMap(cause, annotations.mapUnsafe);
    }
    this._interruptedCause = this._interruptedCause ? causeAddInterrupts(this._interruptedCause, cause) : cause;
    if (this.interruptible) {
      if (this._running) {
        this._deferredInterrupt = true;
      } else {
        this.evaluate(failCause(this._interruptedCause));
      }
    }
  }
  pollUnsafe() {
    return this._exit;
  }
  evaluate(effect) {
    if (this._exit) {
      return;
    } else if (this._asyncContext !== undefined) {
      const asyncContext = this._asyncContext;
      this._asyncContext = undefined;
      let entered = false;
      try {
        return asyncContext.runInAsyncScope(() => {
          entered = true;
          return this.evaluate(effect);
        });
      } catch (error) {
        if (entered)
          throw error;
      } finally {
        asyncContext.emitDestroy();
      }
      return this.evaluate(effect);
    } else if (this._yielded !== undefined) {
      const yielded = this._yielded;
      this._yielded = undefined;
      yielded();
    }
    const exit = this.runLoop(effect);
    if (exit === Yield) {
      this._asyncContext = captureAsyncContext();
      return;
    }
    const interruptChildren = fiberMiddleware.interruptChildren && fiberMiddleware.interruptChildren(this, exit);
    if (interruptChildren !== undefined) {
      this.interruptible = false;
      return this.evaluate(interruptChildren);
    }
    this._exit = exit;
    this.cache.runtimeMetrics?.recordFiberEnd(this.context, exit);
    if (this._parent) {
      this._parent._children?.delete(this);
      this._parent = undefined;
    }
    this.supervisor?.onEnd(this, exit);
    if (this._observers !== undefined) {
      const observers = this._observers;
      this._observers = undefined;
      for (let i = 0;i < observers.length; i++) {
        observers[i](exit);
      }
    }
    this._children = undefined;
    this.context = empty();
    const cache = this.cache;
    if (cache.span !== undefined || cache.stackFrame !== undefined) {
      this.cache = {
        ...cache,
        span: undefined,
        stackFrame: undefined
      };
    }
  }
  runLoop(effect) {
    const prevFiber = globalThis[currentFiberTypeId];
    globalThis[currentFiberTypeId] = this;
    const prevRunning = this._running;
    this._running = true;
    let yielding = false;
    let resuming = this._autoYielded;
    this._autoYielded = false;
    let current = effect;
    this.currentOpCount = resuming ? 1 : 0;
    try {
      while (true) {
        try {
          if (this._deferredInterrupt) {
            this._deferredInterrupt = false;
            current = failCause(this._interruptedCause);
          }
          this.currentOpCount++;
          const cache = this.cache;
          if (!resuming && !yielding && !cache.preventYield && cache.scheduler.shouldYield(this)) {
            yielding = true;
            current = this.yieldNow(current, 0, true);
          } else {
            resuming = false;
            current = cache.tracerContext ? cache.tracerContext(current, this) : current[evaluate](this);
          }
          if (current === Yield) {
            const yielded = this._yielded;
            if (ExitTypeId in yielded) {
              this._deferredInterrupt = false;
              this._yielded = undefined;
              return yielded;
            } else if (this._deferredInterrupt) {
              this._yielded = undefined;
              yielded();
              continue;
            }
            return Yield;
          }
        } catch (error) {
          if (!hasProperty(current, evaluate)) {
            this._stack.length = 0;
            return exitDie(`Fiber.runLoop: Not a valid effect: ${String(current)}`);
          }
          current = exitDie(error);
        }
      }
    } finally {
      this._running = prevRunning;
      globalThis[currentFiberTypeId] = prevFiber;
    }
  }
  getCont(symbol) {
    if (this._deferredInterrupt) {
      this._deferredInterrupt = false;
      return deferredInterruptCont;
    }
    while (true) {
      const op = this._stack.pop();
      if (!op)
        return;
      const all = op[contAll];
      if (all !== undefined) {
        const cont = all.call(op, this);
        if (cont) {
          cont[symbol] = cont;
          return cont;
        }
      }
      if (op[symbol])
        return op;
    }
  }
  succeedWith(value) {
    if ((++this.currentOpCount & maxInlineSteps - 1) === 0) {
      return exitSucceed(value);
    }
    const cont = this.getCont(contA);
    return cont ? cont[contA](value, this) : this.yieldWith(exitSucceed(value));
  }
  yieldWith(value) {
    this._yielded = value;
    return Yield;
  }
  yieldNow(effect, priority = 0, automatic = false, dispatcher = this.currentDispatcher) {
    let resumed = false;
    dispatcher.scheduleTask(() => {
      if (resumed)
        return;
      this._autoYielded = automatic;
      this.evaluate(effect);
    }, priority);
    return this.yieldWith(() => {
      resumed = true;
    });
  }
  children() {
    return this._children ??= new Set;
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
  setContext(context) {
    const previous = this.context;
    this.context = context;
    if (previous !== undefined && hasSameCache(previous, context))
      return;
    const root = context.cacheRoot;
    const cache = root._fiberCache ??= deriveFiberContextCache(previous, context) ?? makeFiberContextCache(context);
    if (this.cache?.scheduler !== cache.scheduler) {
      this._dispatcher = undefined;
    }
    this.cache = cache;
  }
  get currentSpanLocal() {
    const span = this.cache.span;
    return span?._tag === "Span" ? span : undefined;
  }
}
var deriveFiberContextCache = (previous, context) => {
  const overlay = context.overlay;
  const cache = previous?.cacheRoot._fiberCache;
  if (cache === undefined || overlay === undefined || overlay.parent !== previous.overlay || context.base !== previous.base)
    return;
  if (overlay.key === ParentSpanKey)
    return {
      ...cache,
      span: overlay.value
    };
  if (overlay.key === CurrentStackFrameKey)
    return {
      ...cache,
      stackFrame: overlay.value
    };
};
var makeFiberContextCache = (context) => {
  const get = (key) => getOrUndefinedUnsafe(context, key);
  const currentTracer = get(TracerKey);
  return {
    scheduler: get(SchedulerKey) ?? getDefaultScheduler(),
    tracer: currentTracer,
    tracerContext: currentTracer?.["context"],
    tracerEnabled: get(TracerEnabledKey) ?? defaultTracerEnabled,
    span: get(ParentSpanKey),
    logLevel: get(CurrentLogLevelKey) ?? defaultCurrentLogLevel,
    minimumLogLevel: get(MinimumLogLevelKey) ?? defaultMinimumLogLevel,
    stackFrame: get(CurrentStackFrameKey),
    runtimeMetrics: get(FiberRuntimeMetricsKey),
    supervisor: get(SupervisorKey),
    maxOpsBeforeYield: get(MaxOpsBeforeYieldKey) ?? defaultMaxOpsBeforeYield,
    preventYield: get(PreventSchedulerYieldKey) ?? defaultPreventSchedulerYield
  };
};
var deferredInterruptCont = {
  [contA](_value, fiber) {
    return failCause(fiber._interruptedCause);
  },
  [contE](_cause, fiber) {
    return failCause(fiber._interruptedCause);
  }
};
var maxInlineSteps = 32;
var fiberMiddleware = {
  interruptChildren: undefined
};
var fiberStackAnnotations = (fiber) => {
  if (!fiber.cache.stackFrame)
    return;
  const annotations = new Map;
  annotations.set(InterruptorStackTrace.key, fiber.cache.stackFrame);
  return makeUnsafe(annotations);
};
var fiberInterruptChildren = (fiber, exit) => {
  if (fiber._children === undefined || fiber._children.size === 0) {
    return;
  }
  return flatMap2(fiberInterruptAll(fiber._children), () => exit);
};
var fiberAwait = (self) => {
  const impl = self;
  if (impl._exit)
    return succeed3(impl._exit);
  return callbackNoSignal((resume) => {
    if (impl._exit)
      return resume(succeed3(impl._exit));
    return sync(self.addObserver((exit) => resume(succeed3(exit))));
  }, impl);
};
var fiberAwaitAll = (self) => suspend(() => {
  const fibers = Array.from(self);
  return callbackNoSignal((resume) => {
    const exits = [];
    let cancel = undefined;
    function loop() {
      while (exits.length < fibers.length) {
        const fiber = fibers[exits.length];
        if (fiber._exit) {
          exits.push(fiber._exit);
          continue;
        }
        cancel = fiber.addObserver((exit) => {
          exits.push(exit);
          loop();
        });
        return;
      }
      resume(succeed3(exits));
    }
    loop();
    return sync(() => cancel?.());
  }, fibers);
});
var fiberJoin = (self) => {
  const impl = self;
  if (impl._exit)
    return impl._exit;
  return callbackNoSignal((resume) => {
    if (impl._exit)
      return resume(impl._exit);
    return sync(self.addObserver(resume));
  }, impl);
};
var fiberInterrupt = (self) => withFiber((fiber) => fiberInterruptAs(self, fiber.id));
var fiberInterruptAs = /* @__PURE__ */ dual((args) => hasProperty(args[0], FiberTypeId), (self, fiberId, annotations) => withFiber((parent) => {
  let ann = fiberStackAnnotations(parent);
  ann = ann && annotations ? merge(ann, annotations) : ann ?? annotations;
  self.interruptUnsafe(fiberId, ann);
  return asVoid(fiberAwait(self));
}));
var fiberInterruptAll = (fibers) => withFiber((parent) => {
  const annotations = fiberStackAnnotations(parent);
  let fiberArr = empty2();
  for (const fiber of fibers) {
    fiber.interruptUnsafe(parent.id, annotations);
    fiberArr.push(fiber);
  }
  return asVoid(fiberAwaitAll(fiberArr));
});
var succeed3 = exitSucceed;
var failCause = exitFailCause;
var fail3 = exitFail;
var sync = /* @__PURE__ */ makePrimitive({
  op: "Sync",
  [evaluate](fiber) {
    const thunk = this[args];
    const value = thunk();
    const cont = fiber.getCont(contA);
    return cont ? cont[contA](value, fiber) : fiber.yieldWith(exitSucceed(value));
  }
});
var suspend = /* @__PURE__ */ makePrimitive({
  op: "Suspend",
  [evaluate](_fiber) {
    const thunk = this[args];
    return thunk();
  }
});
var fromResult = /* @__PURE__ */ match2({
  onFailure: fail3,
  onSuccess: succeed3
});
var yieldNowWith = /* @__PURE__ */ makePrimitive({
  op: "Yield",
  [evaluate](fiber) {
    return fiber.yieldNow(exitVoid, this[args] ?? 0);
  }
});
var yieldNow = /* @__PURE__ */ yieldNowWith(0);
var succeedSome = (a) => succeed3(some2(a));
var succeedNone = /* @__PURE__ */ succeed3(/* @__PURE__ */ none2());
var failCauseSync = (evaluate) => suspend(() => failCause(evaluate()));
var die = (defect) => exitDie(defect);
var void_ = /* @__PURE__ */ succeed3(undefined);
var try_2 = (options) => {
  const evaluate = typeof options === "function" ? options : options.try;
  const catcher = typeof options === "function" ? (cause) => new UnknownError(cause, "An error occurred in Effect.try") : options.catch;
  return suspend(() => {
    try {
      return succeed3(evaluate());
    } catch (err) {
      return fail3(catcher(err));
    }
  });
};
var promise = (evaluate) => callbackOptions(function(resume, signal) {
  evaluate(signal).then((a) => resume(succeed3(a)), (e) => resume(die(e)));
}, evaluate.length !== 0);
var tryPromise = (options) => {
  const f = typeof options === "function" ? options : options.try;
  const catcher = typeof options === "function" ? (cause) => new UnknownError(cause, "An error occurred in Effect.tryPromise") : options.catch;
  return callbackOptions(function(resume, signal) {
    const failWithCatch = (cause) => suspend(() => {
      try {
        return fail3(internalCall(() => catcher(cause)));
      } catch (err) {
        return die(err);
      }
    });
    try {
      f(signal).then((a) => resume(succeed3(a)), (e) => resume(failWithCatch(e)));
    } catch (err) {
      resume(failWithCatch(err));
    }
  }, f.length !== 0);
};
var callbackOptions = /* @__PURE__ */ function() {
  const Proto = /* @__PURE__ */ makePrimitiveProto({
    op: "Async",
    [evaluate](fiber) {
      let resumed = false;
      let yielded = false;
      const controller = this.withSignal ? new AbortController : undefined;
      const onCancel = this.register.call(fiber.cache.scheduler, (effect) => {
        if (resumed)
          return;
        resumed = true;
        if (yielded) {
          fiber.evaluate(effect);
        } else {
          yielded = effect;
        }
      }, controller?.signal);
      if (yielded !== false)
        return yielded;
      yielded = true;
      fiber.supervisor?.onBlock(fiber, this.blockedOn);
      fiber.yieldWith(() => {
        resumed = true;
        fiber.supervisor?.onUnblock(fiber);
      });
      const cancel = controller === undefined ? onCancel : suspend(() => {
        controller.abort();
        return onCancel ?? exitVoid;
      });
      if (cancel !== undefined)
        fiber._stack.push(asyncFinalizer(cancel));
      return Yield;
    }
  });
  const AsyncImpl = function(register, withSignal, blockedOn) {
    this.register = register;
    this.withSignal = withSignal;
    this.blockedOn = blockedOn;
  };
  AsyncImpl.prototype = Proto;
  return function(register, withSignal, blockedOn) {
    return new AsyncImpl(register, withSignal, blockedOn);
  };
}();
var asyncFinalizer = /* @__PURE__ */ makePrimitive({
  op: "AsyncFinalizer",
  [contAll](fiber) {
    if (fiber.interruptible) {
      fiber.interruptible = false;
      fiber._stack.push(setInterruptibleTrue);
    }
  },
  [contE](cause, _fiber) {
    return hasInterrupts(cause) ? new ContImpl(combineFinalizerCause(exitFailCause(cause), this[args]), returnPayload, failCause(cause)) : failCause(cause);
  }
});
var callback = (register, options) => callbackOptions(register, register.length >= 2, options?.blockedOn);
var callbackNoSignal = (register, blockedOn) => callbackOptions(register, false, blockedOn);
var never = /* @__PURE__ */ (() => {
  const self = /* @__PURE__ */ callback(constVoid);
  self.blockedOn = self;
  return self;
})();
var gen2 = (...args) => {
  if (args.length === 1) {
    const body = args[0];
    return suspend(() => fromIteratorUnsafe(body()));
  }
  const [options, body] = args;
  return suspend(() => fromIteratorUnsafe(body.call(options.self)));
};
var fnBody = (bodyOrOptions, pipeables) => typeof bodyOrOptions === "function" ? bodyOrOptions : pipeables.shift().bind(bodyOrOptions.self);
var fnUntraced = (bodyOrOptions, ...pipeables) => {
  const body = fnBody(bodyOrOptions, pipeables);
  const fn = pipeables.length === 0 ? function() {
    return suspend(() => fromIteratorUnsafe(body.apply(this, arguments)));
  } : function(...args) {
    let effect = suspend(() => fromIteratorUnsafe(body.apply(this, args)));
    for (let i = 0;i < pipeables.length; i++) {
      effect = pipeables[i](effect, ...args);
    }
    return effect;
  };
  return defineFunctionLength(body.length, fn);
};
var defineFunctionLength = (length, fn) => Object.defineProperty(fn, "length", {
  value: length,
  configurable: true
});
var fnStackCleaner = /* @__PURE__ */ makeStackCleaner(2);
var fn = function() {
  const nameFirst = typeof arguments[0] === "string";
  const curried = nameFirst || arguments.length === 1 && typeof arguments[0] === "object";
  const name = nameFirst ? arguments[0] : "Effect.fn";
  const options = nameFirst ? arguments[1] : curried ? arguments[0] : undefined;
  const prevLimit = getStackTraceLimit();
  let defError;
  if (prevLimit !== 0) {
    setStackTraceLimit(2);
    defError = new globalThis.Error;
    setStackTraceLimit(prevLimit);
  }
  if (curried) {
    return (body, ...pipeables) => makeFn(name, body, defError, pipeables, nameFirst, options);
  }
  return makeFn(name, arguments[0], defError, Array.prototype.slice.call(arguments, 1), nameFirst, options);
};
var makeFn = (name, bodyOrOptions, defError, pipeables, addSpan, options) => {
  const body = fnBody(bodyOrOptions, pipeables);
  const definitionName = `${name} (definition)`;
  const definitionStack = defError ? fnStackCleaner(() => defError.stack) : constUndefined;
  const definitionFrame = (prev) => ({
    name: definitionName,
    stack: definitionStack,
    parent: prev
  });
  const makeCallFrame = (callError) => (prev) => ({
    name,
    stack: callError ? fnStackCleaner(() => callError.stack) : constUndefined,
    parent: definitionFrame(prev)
  });
  const captureCallSite = options?.captureStackTrace !== false;
  return defineFunctionLength(body.length, function(...args) {
    let result = suspend(() => {
      const iter = body.apply(this, args);
      return isEffect(iter) ? iter : fromIteratorUnsafe(iter);
    });
    for (let i = 0;i < pipeables.length; i++) {
      result = pipeables[i](result, ...args);
    }
    if (!isEffect(result)) {
      return result;
    }
    let frame = definitionFrame;
    if (captureCallSite) {
      const prevLimit = getStackTraceLimit();
      let callError;
      if (prevLimit !== 0) {
        setStackTraceLimit(2);
        callError = new globalThis.Error;
        setStackTraceLimit(prevLimit);
      }
      frame = makeCallFrame(callError);
    }
    return addSpan ? withSpanAndFrame(result, name, options, frame) : updateService(result, CurrentStackFrame, frame);
  });
};
var fnUntracedEager = (bodyOrOptions, ...pipeables) => {
  const body = fnBody(bodyOrOptions, pipeables);
  return defineFunctionLength(body.length, pipeables.length === 0 ? function() {
    return fromIteratorEagerUnsafe(() => body.apply(this, arguments));
  } : function(...args) {
    let effect = fromIteratorEagerUnsafe(() => body.apply(this, args));
    for (const pipeable of pipeables) {
      effect = pipeable(effect, ...args);
    }
    return effect;
  });
};
var fromIteratorEagerUnsafe = (evaluate) => {
  try {
    const iterator = evaluate();
    let value = undefined;
    while (true) {
      const state = iterator.next(value);
      if (state.done) {
        return succeed3(state.value);
      }
      const primitive = state.value;
      if (primitive && primitive._tag === "Success") {
        value = primitive.value;
        continue;
      } else if (primitive && primitive._tag === "Failure") {
        return state.value;
      } else {
        let isFirstExecution = true;
        return suspend(() => {
          if (isFirstExecution) {
            isFirstExecution = false;
            return flatMap2(state.value, (value) => fromIteratorUnsafe(iterator, value));
          } else {
            return suspend(() => fromIteratorUnsafe(evaluate()));
          }
        });
      }
    }
  } catch (error) {
    return die(error);
  }
};
var fromIteratorUnsafe = /* @__PURE__ */ function() {
  const Proto = /* @__PURE__ */ makePrimitiveProto({
    op: "Iterator",
    [contA](value, fiber) {
      const iter = this.iterator;
      while (true) {
        const state = iter.next(value);
        if (state.done)
          return fiber.succeedWith(state.value);
        if (!effectIsExit(state.value)) {
          fiber._stack.push(this);
          return state.value;
        } else if (state.value._tag === "Failure") {
          return state.value;
        }
        value = state.value.value;
      }
    },
    [evaluate](fiber) {
      return this[contA](this.initial, fiber);
    }
  });
  const IteratorImpl = function(iterator, initial) {
    this.iterator = iterator;
    this.initial = initial;
  };
  IteratorImpl.prototype = Proto;
  return function(iterator, initial) {
    return new IteratorImpl(iterator, initial);
  };
}();
var as = /* @__PURE__ */ dual(2, (self, value) => new ContImpl(self, returnPayload, succeed3(value)));
var evaluateCont = function(fiber) {
  fiber._stack.push(this);
  return this[args];
};
var OnSuccessProto = /* @__PURE__ */ makePrimitiveProto({
  op: "OnSuccess",
  [evaluate]: evaluateCont
});
var ContImpl = function(self, cont, payload) {
  this[args] = self;
  this[contA] = cont;
  this.payload = payload;
};
ContImpl.prototype = OnSuccessProto;
var returnPayload = function() {
  return this.payload;
};
var succeedPayload = function(_value, fiber) {
  return fiber.succeedWith(this.payload);
};
var continuationMarksStack = /* @__PURE__ */ (() => {
  const limit = /* @__PURE__ */ getStackTraceLimit();
  if (limit === 0)
    return false;
  const marker = "~effect/Effect/stackProbe";
  const probe = {
    [marker]: function stackProbe() {
      return new Error;
    }
  };
  setStackTraceLimit(1);
  const error = /* @__PURE__ */ probe[marker]();
  setStackTraceLimit(limit);
  return error.stack?.includes("[as " + marker + "]") === true;
})();
var mapCont = function(value, fiber) {
  const f = this.payload;
  return fiber.succeedWith(continuationMarksStack ? f(value) : internalCall(() => f(value)));
};
var andThenCont = function(value) {
  const f = this.payload;
  return f(value);
};
var tapCont = function(value) {
  const f = this.payload;
  return new ContImpl(f(value), succeedPayload, value);
};
var tapEffectCont = function(value) {
  return new ContImpl(this.payload, succeedPayload, value);
};
var asSome = (self) => map2(self, some2);
var andThen = /* @__PURE__ */ dual(2, (self, f) => new ContImpl(self, isEffect(f) ? returnPayload : andThenCont, f));
var tap = /* @__PURE__ */ dual(2, (self, f) => new ContImpl(self, isEffect(f) ? tapEffectCont : tapCont, f));
var asVoid = (self) => new ContImpl(self, returnPayload, exitVoid);
var raceAllFirst = (all, options) => withFiber((parent) => {
  const fibers = new Set;
  onExitUnsafe(parent, () => fibers.size === 0 ? undefined : fiberInterruptAll(fibers));
  return callbackNoSignal((resume) => {
    let done = false;
    let i = 0;
    for (const effect of all) {
      if (done)
        break;
      const index = i++;
      const fiber = new FiberImpl(parent.context);
      fibers.add(fiber);
      fiber.addObserver((exit) => {
        fibers.delete(fiber);
        const isWinner = !done;
        done = true;
        resume(exit);
        if (isWinner) {
          interruptRaceLosers(fibers, parent);
          options?.onWinner?.({
            fiber,
            index,
            parentFiber: parent
          });
        }
      });
      if (done)
        fiber.interruptUnsafe(parent.id, fiberStackAnnotations(parent));
      else
        fiber.evaluate(effect);
      if (done)
        break;
    }
  }, fibers);
});
var interruptRaceLosers = (fibers, parent) => {
  const annotations = fiberStackAnnotations(parent);
  for (const fiber of fibers) {
    fiber.interruptUnsafe(parent.id, annotations);
  }
};
var raceFirst = /* @__PURE__ */ dual((args) => isEffect(args[1]), (self, that, options) => raceAllFirst([self, that], options));
var flatMap2 = /* @__PURE__ */ dual(2, (self, f) => new ContImpl(self, andThenCont, f));
var effectIsExit = (effect) => effect[ExitTypeId] !== undefined;
var flatMapEager = /* @__PURE__ */ dual(2, (self, f) => {
  if (effectIsExit(self)) {
    return self._tag === "Success" ? f(self.value) : self;
  }
  return flatMap2(self, f);
});
var flatten2 = (self) => flatMap2(self, identity);
var map2 = /* @__PURE__ */ dual(2, (self, f) => new ContImpl(self, mapCont, f));
var mapEager = /* @__PURE__ */ dual(2, (self, f) => effectIsExit(self) ? exitMap(self, f) : map2(self, f));
var mapErrorEager = /* @__PURE__ */ dual(2, (self, f) => effectIsExit(self) ? exitMapError(self, f) : mapError2(self, f));
var mapBothEager = /* @__PURE__ */ dual(2, (self, options) => effectIsExit(self) ? exitMapBoth(self, options) : mapBoth(self, options));
var catchEager = /* @__PURE__ */ dual(2, (self, f) => {
  if (effectIsExit(self)) {
    if (self._tag === "Success")
      return self;
    const error = findRecoverableError(self.cause);
    if (isFailure2(error))
      return exitFailCause(error.failure);
    return f(error.success);
  }
  return catch_(self, f);
});
var exitInterrupt = (fiberId) => exitFailCause(causeInterrupt(fiberId));
var exitIsSuccess = (self) => self._tag === "Success";
var exitIsFailure = (self) => self._tag === "Failure";
var exitFilterCause = (self) => self._tag === "Failure" ? succeed2(self.cause) : fail2(self);
var exitHasInterrupts = (self) => self._tag === "Failure" && hasInterrupts(self.cause);
var exitVoid = /* @__PURE__ */ exitSucceed(undefined);
var exitMap = /* @__PURE__ */ dual(2, (self, f) => self._tag === "Success" ? exitSucceed(f(self.value)) : self);
var exitMapError = /* @__PURE__ */ dual(2, (self, f) => {
  if (self._tag === "Success")
    return self;
  return exitFailCause(causeMap(self.cause, f));
});
var exitMapBoth = /* @__PURE__ */ dual(2, (self, options) => {
  if (self._tag === "Success")
    return exitSucceed(options.onSuccess(self.value));
  return exitFailCause(causeMap(self.cause, options.onFailure));
});
var exitZipRight = /* @__PURE__ */ dual(2, (self, that) => exitIsSuccess(self) ? that : self);
var exitAsVoidAll = (exits) => {
  const failures = [];
  for (const exit of exits) {
    if (exit._tag === "Failure") {
      failures.push(...exit.cause.reasons);
    }
  }
  return failures.length === 0 ? exitVoid : exitFailCause(causeFromReasons(failures));
};
var serviceOption = (service) => withFiber((fiber) => succeed3(getOption(fiber.context, service)));
var updateContext = /* @__PURE__ */ dual(2, (self, f) => withFiber((fiber) => {
  const prevContext = fiber.context;
  const nextContext = f(prevContext);
  if (prevContext === nextContext)
    return self;
  fiber.setContext(nextContext);
  onExitUnsafe(fiber, () => {
    fiber.setContext(prevContext);
    return;
  });
  return self;
}));
var updateService = /* @__PURE__ */ dual(3, (self, service, f) => updateContext(self, (s) => {
  const prev = getUnsafe(s, service);
  const next = f(prev);
  if (prev === next)
    return s;
  return add(s, service, next);
}));
var context = () => getContext;
var getContext = /* @__PURE__ */ withFiber((fiber) => succeed3(fiber.context));
var contextWith = (f) => withFiber((fiber) => f(fiber.context));
var provideContext = /* @__PURE__ */ dual(2, (self, context) => {
  if (effectIsExit(self))
    return self;
  return updateContext(self, merge(context));
});
var provideService = function(first, second, third) {
  switch (arguments.length) {
    case 1:
      return dual(2, (self, implementation) => provideServiceImpl(self, first, implementation));
    case 2:
      return (self) => provideServiceImpl(self, first, second);
  }
  return provideServiceImpl(first, second, third);
};
var provideServiceImpl = (self, service, implementation) => updateContext(self, add(service, implementation));
var provideServiceEffect = /* @__PURE__ */ dual(3, (self, service, acquire) => flatMap2(acquire, (implementation) => provideServiceImpl(self, service, implementation)));
var filterOrFail = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, predicate, orFailWith) => filterOrElse(self, predicate, orFailWith ? (a) => fail3(orFailWith(a)) : () => fail3(new NoSuchElementError)));
var forever = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, options) => whileLoop({
  while: constTrue,
  body: constant(options?.disableYield ? self : flatMap2(self, (_) => yieldNow)),
  step: constVoid
}));
var catchCause = /* @__PURE__ */ dual(2, (self, f) => catchCauseUnary(self, f.length !== 1 ? (cause) => f(cause) : f));
var catchCauseUnary = (self, f) => new OnFailureImpl(self, f);
var OnFailureProto = /* @__PURE__ */ makePrimitiveProto({
  op: "OnFailure",
  [evaluate]: evaluateCont
});
var OnFailureImpl = function(self, f) {
  this[args] = self;
  this[contE] = f;
};
OnFailureImpl.prototype = OnFailureProto;
var catchCauseFilter = /* @__PURE__ */ dual(3, (self, filter, f) => catchCauseUnary(self, (cause) => {
  const eb = filter(cause);
  return isFailure2(eb) ? failCause(eb.failure) : f(eb.success, cause);
}));
var catch_ = /* @__PURE__ */ dual(2, (self, f) => catchCauseFilter(self, findRecoverableError, (e) => f(e)));
var catchIf = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, predicate, f, orElse) => catchCauseUnary(self, (cause) => {
  const error = findRecoverableError(cause);
  if (isFailure2(error))
    return failCause(error.failure);
  if (!predicate(error.success)) {
    return orElse ? orElse(error.success) : failCause(cause);
  }
  return f(error.success);
}));
var catchFilter = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, filter, f, orElse) => catchCauseUnary(self, (cause) => {
  const error = findRecoverableError(cause);
  if (isFailure2(error))
    return failCause(error.failure);
  const result = filter(error.success);
  if (isFailure2(result)) {
    return orElse ? orElse(result.failure) : failCause(cause);
  }
  return f(result.success);
}));
var catchTag = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, k, f, orElse) => {
  const pred = Array.isArray(k) ? (e) => hasProperty(e, "_tag") && k.includes(e._tag) : isTagged(k);
  return catchIf(self, pred, f, orElse);
});
var catchTags = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, cases, orElse) => {
  let keys;
  return catchFilter(self, (e) => {
    keys ??= Object.keys(cases);
    return hasProperty(e, "_tag") && isString(e["_tag"]) && keys.includes(e["_tag"]) ? succeed2(e) : fail2(e);
  }, (e) => cases[e["_tag"]](e), orElse);
});
var mapError2 = /* @__PURE__ */ dual(2, (self, f) => catchCauseUnary(self, (cause) => failCause(causeMap(cause, f))));
var mapBoth = /* @__PURE__ */ dual(2, (self, options) => matchCauseEffect(self, {
  onFailure: (cause) => failCause(causeMap(cause, options.onFailure)),
  onSuccess: (a) => sync(() => options.onSuccess(a))
}));
var orElseSucceed = /* @__PURE__ */ dual(2, (self, f) => catch_(self, (error) => sync(() => f(error))));
var ignoreCauseLogger = (log) => log === "Unhandled" ? (...message) => withFiber((fiber) => {
  const level = fiber.getRef(UnhandledLogLevel);
  return level === undefined ? void_ : logWithLevel(level)(...message);
}) : logWithLevel(log === true ? undefined : log);
var ignore = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, options) => {
  if (!options?.log) {
    return matchEffect(self, {
      onFailure: (_) => void_,
      onSuccess: (_) => void_
    });
  }
  const logEffect = ignoreCauseLogger(options.log);
  return matchCauseEffect(self, {
    onFailure(cause) {
      const error = findRecoverableError(cause);
      return isFailure2(error) ? failCause(error.failure) : options.message === undefined ? logEffect(cause) : logEffect(options.message, cause);
    },
    onSuccess: (_) => void_
  });
});
var ignoreCause = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, options) => {
  if (!options?.log) {
    return matchCauseEffect(self, {
      onFailure: (_) => void_,
      onSuccess: (_) => void_
    });
  }
  const logEffect = ignoreCauseLogger(options.log);
  return matchCauseEffect(self, {
    onFailure: (cause) => options.message === undefined ? logEffect(cause) : logEffect(options.message, cause),
    onSuccess: (_) => void_
  });
});
var result = (self) => matchEager(self, {
  onFailure: fail2,
  onSuccess: succeed2
});
var matchCauseEffect = /* @__PURE__ */ dual(2, (self, options) => new OnSuccessAndFailureImpl(self, options.onSuccess.length !== 1 ? (a) => options.onSuccess(a) : options.onSuccess, options.onFailure.length !== 1 ? (cause) => options.onFailure(cause) : options.onFailure));
var OnSuccessAndFailureProto = /* @__PURE__ */ makePrimitiveProto({
  op: "OnSuccessAndFailure",
  [evaluate]: evaluateCont
});
var OnSuccessAndFailureImpl = function(self, onSuccess, onFailure) {
  this[args] = self;
  this[contA] = onSuccess;
  this[contE] = onFailure;
};
OnSuccessAndFailureImpl.prototype = OnSuccessAndFailureProto;
var matchSuccess = function(value, fiber) {
  const handlers = this.payload;
  return fiber.succeedWith(continuationMarksStack ? handlers.onSuccess(value) : internalCall(() => handlers.onSuccess(value)));
};
var makeMatch = (op, onFailure) => {
  const Proto = makePrimitiveProto({
    op,
    [evaluate]: evaluateCont,
    [contA]: matchSuccess,
    [contE]: onFailure
  });
  const MatchImpl = function(self, handlers) {
    this[args] = self;
    this.payload = handlers;
  };
  MatchImpl.prototype = Proto;
  return MatchImpl;
};
var MatchImpl = /* @__PURE__ */ makeMatch("Match", function(cause, fiber) {
  const error = findRecoverableError(cause);
  if (isFailure2(error))
    return failCause(error.failure);
  const handlers = this.payload;
  return fiber.succeedWith(continuationMarksStack ? handlers.onFailure(error.success) : internalCall(() => handlers.onFailure(error.success)));
});
var matchEffect = /* @__PURE__ */ dual(2, (self, options) => matchCauseEffect(self, {
  onFailure: (cause) => {
    const error = findRecoverableError(cause);
    return isFailure2(error) ? failCause(error.failure) : options.onFailure(error.success);
  },
  onSuccess: options.onSuccess
}));
var match4 = /* @__PURE__ */ dual(2, (self, options) => new MatchImpl(self, options));
var matchEager = /* @__PURE__ */ dual(2, (self, options) => {
  if (effectIsExit(self)) {
    if (self._tag === "Success")
      return exitSucceed(options.onSuccess(self.value));
    const error = findRecoverableError(self.cause);
    if (isFailure2(error))
      return exitFailCause(error.failure);
    return exitSucceed(options.onFailure(error.success));
  }
  return match4(self, options);
});
var exit = (self) => effectIsExit(self) ? exitSucceed(self) : exitPrimitive(self);
var exitPrimitive = /* @__PURE__ */ makePrimitive({
  op: "Exit",
  [evaluate](fiber) {
    fiber._stack.push(this);
    return this[args];
  },
  [contA](value, fiber, exit) {
    return fiber.succeedWith(exit ?? exitSucceed(value));
  },
  [contE](cause, fiber, exit) {
    return fiber.succeedWith(exit ?? exitFailCause(cause));
  }
});
var timeoutOrElse = /* @__PURE__ */ dual(2, (self, options) => flatMap2(timeoutOption(self, options.duration), (option) => isNone2(option) ? options.orElse() : succeed3(option.value)));
var timeoutErrorFromDuration = (duration) => new TimeoutError(`Operation timed out after '${format2(duration)}'`);
var timeout = /* @__PURE__ */ dual(2, (self, duration) => {
  const decoded = fromInputUnsafe(duration);
  return timeoutOrElse(self, {
    duration: decoded,
    orElse: () => fail3(timeoutErrorFromDuration(decoded))
  });
});
var timeoutOption = /* @__PURE__ */ dual(2, (self, duration) => raceFirst(asSome(self), as(sleep(duration), none2())));
var ScopeTypeId = "~effect/Scope";
var ScopeCloseableTypeId = "~effect/Scope/Closeable";
var scopeTag = /* @__PURE__ */ Service("effect/Scope");
var scopeClose = (self, exit_) => withFiber((fiber) => {
  fiberEnterUninterruptibleUnsafe(fiber);
  return scopeCloseUnsafe(self, exit_) ?? void_;
});
var scopeCloseUnsafe = (self, exit_) => {
  const state = self.state;
  if (state._tag === "Closed")
    return;
  self.state = {
    _tag: "Closed",
    exit: exit_
  };
  if (self.parent !== undefined) {
    scopeRemoveFinalizerUnsafe(self.parent, self);
  }
  if (state._tag === "Empty")
    return;
  if (state.finalizer !== undefined) {
    return runFinalizer(state.finalizer, exit_);
  }
  const finalizers = state.finalizers;
  if (finalizers.size === 1) {
    return runFinalizer(finalizers.values().next().value, exit_);
  }
  return scopeCloseFinalizers(self, finalizers, exit_);
};
var runFinalizer = (finalizer, exit_) => {
  try {
    return finalizer(exit_);
  } catch (defect) {
    return exitDie(defect);
  }
};
var combineFinalizerCause = (exit_, finalizer) => exitIsSuccess(exit_) ? finalizer : catchCauseUnary(finalizer, (cause) => failCause(causeElectDefects(causeCombine(exit_.cause, cause))));
var scopeCloseFinalizers = /* @__PURE__ */ fnUntraced(function* (self, finalizers, exit_) {
  let exits = [];
  const fibers = [];
  const arr = Array.from(finalizers);
  const parent = getCurrentFiber();
  for (let i = arr.length - 1;i >= 0; i--) {
    const [key, finalizer] = arr[i];
    if (self.strategy === "sequential") {
      exits.push(yield* exit(runFinalizer(finalizer, exit_)));
    } else if (key !== parent) {
      fibers.push(forkUnsafe(parent, runFinalizer(finalizer, exit_), true, true, "inherit"));
    }
  }
  if (fibers.length > 0) {
    exits = yield* fiberAwaitAll(fibers);
  }
  return yield* exitAsVoidAll(exits);
});
var scopeForkUnsafe = (scope, finalizerStrategy) => {
  const child = makeScope(finalizerStrategy, scope);
  if (scope.state._tag === "Closed") {
    child.state = scope.state;
    return child;
  }
  scopeAddFinalizerUnsafe(scope, child, (exit) => scopeClose(child, exit));
  return child;
};
var scopeAddFinalizerExit = (scope, finalizer) => {
  return suspend(() => {
    if (scope.state._tag === "Closed") {
      return finalizer(scope.state.exit);
    }
    scopeAddFinalizerUnsafe(scope, {}, finalizer);
    return void_;
  });
};
var scopeAddFinalizer = (scope, finalizer) => scopeAddFinalizerExit(scope, constant(finalizer));
var scopeAddFinalizerUnsafe = (scope, key, finalizer) => {
  if (scope.state._tag === "Empty") {
    scope.state = {
      _tag: "Open",
      finalizerKey: key,
      finalizer,
      finalizers: undefined
    };
  } else if (scope.state._tag === "Open") {
    const state = scope.state;
    if (state.finalizer !== undefined) {
      state.finalizers = new Map([[state.finalizerKey, state.finalizer]]);
      state.finalizerKey = undefined;
      state.finalizer = undefined;
      state.finalizers.set(key, finalizer);
    } else {
      state.finalizers.set(key, finalizer);
    }
  }
};
var scopeRemoveFinalizerUnsafe = (scope, key) => {
  if (scope.state._tag !== "Open")
    return;
  const state = scope.state;
  if (state.finalizerKey === key) {
    scope.state = constScopeEmpty;
  } else if (state.finalizers !== undefined) {
    state.finalizers.delete(key);
    if (state.finalizers.size === 0) {
      scope.state = constScopeEmpty;
    }
  }
};
var scopeMakeUnsafe = (finalizerStrategy) => makeScope(finalizerStrategy, undefined);
var makeScope = (finalizerStrategy = "sequential", parent) => ({
  [ScopeCloseableTypeId]: ScopeCloseableTypeId,
  [ScopeTypeId]: ScopeTypeId,
  strategy: finalizerStrategy,
  parent,
  state: constScopeEmpty
});
var constScopeEmpty = {
  _tag: "Empty"
};
var scopeMake = (finalizerStrategy) => sync(() => scopeMakeUnsafe(finalizerStrategy));
var scope = scopeTag;
var provideScope = /* @__PURE__ */ provideService(scopeTag);
var scoped = (self) => withFiber((fiber) => {
  const prev = fiber.context;
  const scope = scopeMakeUnsafe();
  fiber.setContext(add(fiber.context, scopeTag, scope));
  onExitUnsafe(fiber, (exit) => {
    fiber.setContext(prev);
    return scopeCloseUnsafe(scope, exit);
  });
  return self;
});
var scopedWith = (f) => suspend(() => {
  const scope = scopeMakeUnsafe();
  return onExit(f(scope), (exit) => suspend(() => scopeCloseUnsafe(scope, exit) ?? void_));
});
var acquireRelease = (acquire, release, options) => contextWith((context) => uninterruptibleMask((restore) => flatMap2(scope, (scope) => tap(options?.interruptible ? restore(acquire) : acquire, (a) => scopeAddFinalizerExit(scope, (exit) => provideContext(release(a, exit), context))))));
var addFinalizer = (finalizer) => flatMap2(scope, (scope) => contextWith((context) => scopeAddFinalizerExit(scope, (exit) => provideContext(finalizer(exit), context))));
var OnExitImpl = /* @__PURE__ */ function() {
  const Proto = /* @__PURE__ */ makePrimitiveProto({
    op: "OnExit",
    [evaluate](fiber) {
      fiber._stack.push(this);
      return this.effect;
    },
    [contAll](fiber) {
      if (fiber.interruptible && this.interruptible !== true) {
        fiber._stack.push(setInterruptibleTrue);
        fiber.interruptible = false;
      }
    },
    [contA](value, _, exit) {
      exit ??= exitSucceed(value);
      let eff;
      try {
        eff = this.onExit(exit);
      } catch (defect) {
        eff = exitDie(defect);
      }
      return eff ? new ContImpl(eff, returnPayload, exit) : exit;
    },
    [contE](cause, _, exit) {
      exit ??= exitFailCause(cause);
      let eff;
      try {
        eff = this.onExit(exit);
      } catch (defect) {
        eff = exitDie(defect);
      }
      return eff ? new ContImpl(combineFinalizerCause(exit, eff), returnPayload, exit) : exit;
    }
  });
  const OnExitImpl = function(effect, onExit, interruptible) {
    this.effect = effect;
    this.onExit = onExit;
    this.interruptible = interruptible;
  };
  OnExitImpl.prototype = Proto;
  return OnExitImpl;
}();
var onExitPrimitive = (effect, onExit, interruptible) => new OnExitImpl(effect, onExit, interruptible);
var onExitUnsafe = (fiber, f) => {
  fiber._stack.push(new OnExitImpl(undefined, f, undefined));
};
var onExit = /* @__PURE__ */ dual(2, onExitPrimitive);
var ensuring = /* @__PURE__ */ dual(2, (self, finalizer) => onExit(self, (_) => finalizer));
var onExitFilter = /* @__PURE__ */ dual(3, (self, filter, f) => onExit(self, (exit) => {
  const b = filter(exit);
  return isFailure2(b) ? void_ : f(b.success, exit);
}));
var onError = /* @__PURE__ */ dual(2, (self, f) => onExitFilter(self, exitFilterCause, f));
var onErrorFilter = /* @__PURE__ */ dual(3, (self, filter, f) => onExit(self, (exit) => {
  if (exit._tag !== "Failure") {
    return void_;
  }
  const result = filter(exit.cause);
  return isFailure2(result) ? void_ : f(result.success, exit.cause);
}));
var onInterrupt = /* @__PURE__ */ dual(2, (self, finalizer) => onErrorFilter(causeFilterInterruptors, finalizer)(self));
var acquireUseRelease = (acquire, use, release) => uninterruptibleMask((restore) => flatMap2(acquire, (a) => onExitPrimitive(suspend(() => restore(use(a))), (exit) => release(a, exit), true)));
var infiniteTTL = /* @__PURE__ */ constant(Infinity);
var makeCachedUnsafe = (self, ttlMillis) => {
  let expiresAt = 0;
  let exit;
  let current;
  const join = (fiber, run) => {
    run.awaiters++;
    onExitUnsafe(fiber, () => {
      if (--run.awaiters > 0 || run.done)
        return;
      if (current === run)
        current = undefined;
      return fiberInterrupt(run.fiber);
    });
    return fiberJoin(run.fiber);
  };
  return [withFiber((fiber) => {
    if (current !== undefined) {
      return fiber === current.fiber ? fiberJoin(current.fiber) : join(fiber, current);
    }
    if (exit !== undefined && (expiresAt === Infinity || fiber.getRef(ClockRef).currentTimeMillisUnsafe() < expiresAt)) {
      return exit;
    }
    exit = undefined;
    const clock = fiber.getRef(ClockRef);
    const run = {
      fiber: new FiberImpl(fiber.context, true, fiber),
      awaiters: 0,
      done: false
    };
    current = run;
    const joined = join(fiber, run);
    run.fiber.evaluate(onExitPrimitive(self, (exit_) => {
      run.done = true;
      if (current !== run)
        return;
      current = undefined;
      if (exitHasInterrupts(exit_))
        return;
      const duration = ttlMillis(exit_);
      expiresAt = duration === Infinity ? Infinity : clock.currentTimeMillisUnsafe() + duration;
      exit = exit_;
    }));
    return run.fiber._exit ?? joined;
  }), sync(() => {
    current = undefined;
    exit = undefined;
  })];
};
var cached = (self) => sync(() => makeCachedUnsafe(self, infiniteTTL)[0]);
var interrupt = /* @__PURE__ */ withFiber((fiber) => failCause(causeInterrupt(fiber.id)));
var uninterruptible = (self) => withFiber((fiber) => {
  if (!fiber.interruptible)
    return self;
  fiber.interruptible = false;
  fiber._stack.push(setInterruptibleTrue);
  return self;
});
var setInterruptible = /* @__PURE__ */ makePrimitive({
  op: "SetInterruptible",
  [contAll](fiber) {
    fiber.interruptible = this[args];
    if (fiber._interruptedCause && fiber.interruptible) {
      return () => failCause(fiber._interruptedCause);
    }
  }
});
var setInterruptibleTrue = /* @__PURE__ */ setInterruptible(true);
var setInterruptibleFalse = /* @__PURE__ */ setInterruptible(false);
var setFiberInterruptible = (fiber) => {
  fiber.interruptible = true;
  fiber._stack.push(setInterruptibleFalse);
  if (fiber._interruptedCause)
    return failCause(fiber._interruptedCause);
};
var fiberEnterUninterruptibleUnsafe = (fiber) => {
  const impl = fiber;
  if (!impl.interruptible)
    return;
  impl.interruptible = false;
  impl._stack.push(setInterruptibleTrue);
};
var interruptible = (self) => withFiber((fiber) => {
  if (fiber.interruptible)
    return self;
  return setFiberInterruptible(fiber) ?? self;
});
var uninterruptibleMask = (f) => withFiber((fiber) => {
  if (!fiber.interruptible)
    return f(identity);
  fiber.interruptible = false;
  fiber._stack.push(setInterruptibleTrue);
  return f(interruptible);
});
var whileLoop = /* @__PURE__ */ makePrimitive({
  op: "While",
  [contA](value, fiber) {
    this[args].step(value);
    if (this[args].while()) {
      fiber._stack.push(this);
      return this[args].body();
    }
    return exitVoid;
  },
  [evaluate](fiber) {
    if (this[args].while()) {
      fiber._stack.push(this);
      return this[args].body();
    }
    return exitVoid;
  }
});
var forEach = /* @__PURE__ */ dual((args) => typeof args[1] === "function", (iterable, f, options) => suspend(() => {
  const concurrency = resolveConcurrency(options?.concurrency);
  if (concurrency === 1) {
    return forEachSequential(iterable, f, options);
  }
  const items = fromIterable(iterable);
  let length = items.length;
  if (length === 0) {
    return options?.discard ? void_ : succeed3([]);
  }
  const out = options?.discard ? undefined : new Array(length);
  const eff = forEachConcurrent({
    f,
    out
  }, items, {
    concurrency
  });
  return eff ? as(eff, out) : succeed3(out);
}));
var arrayValues = Array.prototype[Symbol.iterator];
var noArgs = [];
var forEachSequential = (iterable, f, options) => {
  const out = options?.discard ? undefined : [];
  const iterate = iterable[Symbol.iterator];
  let index = 0;
  let loop;
  if (iterate === arrayValues && Array.isArray(iterable)) {
    const items = iterable;
    let length = Math.trunc(items.length);
    if (!(length > 0))
      return out ? succeed3(out) : void_;
    loop = whileLoop({
      while: () => index < length,
      body: () => f(items[index], index++),
      step: (b) => {
        if (out)
          out.push(b);
        length = Math.trunc(items.length);
      }
    });
  } else {
    const iterator = Reflect.apply(iterate, iterable, noArgs);
    let state = iterator.next();
    loop = whileLoop({
      while: () => !state.done,
      body: () => f(state.value, index++),
      step: (b) => {
        if (out)
          out.push(b);
        state = iterator.next();
      }
    });
  }
  return out ? as(loop, out) : loop;
};
var resolveConcurrency = (concurrency) => concurrency === "unbounded" ? Number.POSITIVE_INFINITY : Math.max(1, concurrency ?? 1);
var iterateEager = () => (options) => {
  const onItem = options.onItem;
  const step = options.step;
  const resumeSequential = (state, items, index, end, effect) => flatMap2(exit(effect), (itemExit) => step(state, items[index], itemExit, index) ?? runSequential(state, items, index + 1, end) ?? void_);
  const runSequential = (state, items, index = 0, end = items.length) => {
    for (;index < end; index++) {
      const item = items[index];
      const effect = onItem(state, item, index);
      if (!effectIsExit(effect)) {
        return resumeSequential(state, items, index, end, effect);
      }
      const terminal = step(state, item, effect, index);
      if (terminal)
        return terminal._tag === "Failure" ? terminal : undefined;
    }
  };
  return runSequential;
};
var iterateConcurrentImpl = (options) => {
  const onItem = options.onItem;
  const step = options.step;
  return (state, items, opts) => {
    let index = 0;
    const end = opts.end ?? items.length;
    const concurrency = opts.concurrency;
    let done = false;
    let parentFiber;
    let fibers;
    let resume;
    let terminal;
    let effect;
    const failDefect = (error) => {
      const defect = exitDie(error);
      terminal = defect;
      done = true;
      return fibers && fibers.size > 0 ? flatMap2(uninterruptible(fiberInterruptAll(Array.from(fibers))), () => terminal ?? defect) : defect;
    };
    const go = () => {
      let paused = false;
      for (;!terminal && index < end; index++) {
        const item = items[index];
        const eff = effect ?? onItem(state, item, index);
        if (effectIsExit(eff)) {
          terminal = step(state, item, eff, index);
          if (terminal)
            break;
        } else if (!parentFiber) {
          fibers = new Set;
          return callbackNoSignal((cb) => {
            parentFiber = getCurrentFiber();
            effect = eff;
            resume = cb;
            let result;
            try {
              result = go();
            } catch (error) {
              return cb(failDefect(error));
            }
            if (result)
              return cb(result);
            return suspend(() => {
              terminal ??= exitVoid;
              return flatMap2(fibers ? fiberInterruptAll(fibers) : void_, () => terminal?._tag === "Failure" ? terminal : void_);
            });
          }, fibers);
        } else {
          effect = undefined;
          const fiber = forkUnsafe(parentFiber, eff, true, true, "inherit");
          if (fiber._exit) {
            terminal = step(state, item, fiber._exit, index);
            if (terminal)
              break;
            continue;
          }
          fibers.add(fiber);
          const currentIndex = index;
          fiber.addObserver((exit) => {
            fibers.delete(fiber);
            try {
              if (terminal) {
                if (exit._tag === "Failure") {
                  const reasons = exit.cause.reasons.filter((reason) => reason._tag !== "Interrupt");
                  if (reasons.length > 0) {
                    const cause = causeFromReasons(reasons);
                    terminal = exitFailCause(terminal._tag === "Failure" ? causeElectDefects(causeCombine(terminal.cause, cause)) : cause);
                  }
                }
              } else {
                const result = step(state, item, exit, currentIndex);
                if (result) {
                  terminal = result;
                  go();
                }
              }
              if (paused) {
                const eff = go();
                if (eff)
                  resume(eff);
              } else if (done && fibers.size === 0) {
                resume(terminal ?? void_);
              }
            } catch (error) {
              resume(failDefect(error));
            }
          });
          if (fibers.size < concurrency)
            continue;
          paused = true;
          index++;
          return;
        }
      }
      done = true;
      if (terminal) {
        if (fibers && fibers.size > 0) {
          const annotations = fiberStackAnnotations(parentFiber);
          fibers.forEach((f) => f.interruptUnsafe(parentFiber.id, annotations));
          return;
        }
        if (resume || terminal._tag === "Failure") {
          return terminal;
        }
      } else if (resume) {
        if (!fibers) {
          return exitVoid;
        } else if (fibers.size === 0) {
          resume(void_);
        }
      }
    };
    return go();
  };
};
var iterateConcurrent = () => (options) => iterateConcurrentImpl(options);
var forEachConcurrent = /* @__PURE__ */ iterateConcurrentImpl({
  onItem(state, item, index) {
    return state.f(item, index);
  },
  step(state, _, exit, index) {
    if (exit._tag === "Failure")
      return exit;
    else if (state.out) {
      state.out[index] = exit.value;
    }
  }
});
var filterOrElse = /* @__PURE__ */ dual(3, (self, predicate, orElse) => flatMap2(self, (a) => predicate(a) ? succeed3(a) : orElse(a)));
var forkChild = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, options) => withFiberSucceed((fiber) => {
  interruptChildrenPatch();
  return forkUnsafe(fiber, self, options?.startImmediately, false, options?.uninterruptible ?? false);
}));
var forkUnsafe = (parent, effect, immediate = false, daemon = false, uninterruptible = false) => {
  const parentRuntime = parent;
  const interruptible = uninterruptible === "inherit" ? parentRuntime.interruptible : !uninterruptible;
  const child = new FiberImpl(parentRuntime.context, interruptible, parentRuntime);
  if (!daemon) {
    parentRuntime.children().add(child);
    child._parent = parentRuntime;
  }
  if (immediate) {
    child.evaluate(effect);
  } else {
    child._asyncContext = captureAsyncContext();
    child.yieldNow(effect, 0, false, parentRuntime.currentDispatcher);
  }
  return child;
};
var forkDetach = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, options) => withFiberSucceed((fiber) => forkUnsafe(fiber, self, options?.startImmediately, true, options?.uninterruptible)));
var fiberScopeFinalizer = (fiber) => () => withFiber((current) => current === fiber ? void_ : fiberInterrupt(fiber));
var forkIn = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, scope, options) => withFiber((parent) => {
  const fiber = scope.state._tag === "Closed" ? new FiberImpl(parent.context, true, parent) : forkUnsafe(parent, self, options?.startImmediately, true, options?.uninterruptible);
  if (!fiber._exit) {
    if (scope.state._tag !== "Closed") {
      scopeAddFinalizerUnsafe(scope, fiber, fiberScopeFinalizer(fiber));
      fiber.addObserver(() => scopeRemoveFinalizerUnsafe(scope, fiber));
    } else {
      fiber.interruptUnsafe(parent.id, fiberStackAnnotations(parent));
    }
  }
  return succeed3(fiber);
}));
var runFiber = (context, effect, options) => {
  const fiber = new FiberImpl(context, options?.uninterruptible !== true);
  fiber.evaluate(effect);
  if (!fiber._exit) {
    const signal = options?.signal;
    if (signal) {
      if (signal.aborted) {
        fiber.interruptUnsafe();
      } else {
        const abort = () => fiber.interruptUnsafe();
        signal.addEventListener("abort", abort, {
          once: true
        });
        fiber.addObserver(() => signal.removeEventListener("abort", abort));
      }
    }
    options?.onFiberStart?.(fiber);
  }
  return fiber;
};
var runForkWith = (context) => (effect, options) => runFiber(options?.scheduler ? addUnsafe(context, SchedulerKey, options.scheduler) : context, effect, options);
var fiberRunIn = /* @__PURE__ */ dual(2, (self, scope) => {
  if (self._exit) {
    return self;
  } else if (scope.state._tag === "Closed") {
    self.interruptUnsafe(self.id);
    return self;
  }
  scopeRemoveFinalizerUnsafe(scope, self);
  scopeAddFinalizerUnsafe(scope, self, fiberScopeFinalizer(self));
  self.addObserver(() => scopeRemoveFinalizerUnsafe(scope, self));
  return self;
});
var runFork = (effect, options) => runFiber(options?.scheduler ? makeUnsafe(new Map([[SchedulerKey, options.scheduler]])) : empty(), effect, options);
var runPromiseExitWith = (context) => {
  const runFork = runForkWith(context);
  return (effect, options) => {
    const fiber = runFork(effect, options);
    return new Promise((resolve) => {
      fiber.addObserver((exit) => resolve(exit));
    });
  };
};
var runPromiseExit = /* @__PURE__ */ runPromiseExitWith(/* @__PURE__ */ empty());
var runPromiseWith = (context) => {
  const runPromiseExit = runPromiseExitWith(context);
  return (effect, options) => runPromiseExit(effect, options).then((exit) => {
    if (exit._tag === "Failure") {
      throw causeSquash(exit.cause);
    }
    return exit.value;
  });
};
var runPromise = /* @__PURE__ */ runPromiseWith(/* @__PURE__ */ empty());
var runSyncExitWith = (context) => {
  const runFork = runForkWith(context);
  return (effect) => {
    if (effectIsExit(effect))
      return effect;
    const scheduler = new MixedScheduler("sync");
    const fiber = runFork(effect, {
      scheduler
    });
    fiber._dispatcher?.flush();
    return fiber._exit ?? exitDie(new AsyncFiberError(fiber));
  };
};
var runSyncExit = /* @__PURE__ */ runSyncExitWith(/* @__PURE__ */ empty());
var runSyncWith = (context) => {
  const runSyncExit = runSyncExitWith(context);
  return (effect) => {
    const exit = runSyncExit(effect);
    if (exit._tag === "Failure")
      throw causeSquash(exit.cause);
    return exit.value;
  };
};
var runSync = /* @__PURE__ */ runSyncWith(/* @__PURE__ */ empty());
var succeedTrue = /* @__PURE__ */ succeed3(true);
var succeedFalse = /* @__PURE__ */ succeed3(false);
var LatchTypeId = "~effect/Latch";

class Latch {
  [LatchTypeId] = LatchTypeId;
  waiters = [];
  scheduled = undefined;
  _isOpen;
  constructor(isOpen) {
    this._isOpen = isOpen;
  }
  scheduleUnsafe(fiber) {
    if (this.waiters.length === 0) {
      return succeedTrue;
    }
    if (this.scheduled === undefined) {
      this.scheduled = this.waiters;
      fiber.currentDispatcher.scheduleTask(this.flushScheduled, 0);
    } else {
      for (let i = 0;i < this.waiters.length; i++) {
        this.scheduled.push(this.waiters[i]);
      }
    }
    this.waiters = [];
    return succeedTrue;
  }
  flushScheduled = () => {
    if (this.scheduled === undefined)
      return;
    const waiters = this.scheduled;
    this.scheduled = undefined;
    for (let i = 0;i < waiters.length; i++) {
      waiters[i](exitVoid);
    }
  };
  flushWaiters() {
    const waiters = this.waiters;
    this.waiters = [];
    this.flushScheduled();
    for (let i = 0;i < waiters.length; i++) {
      waiters[i](exitVoid);
    }
  }
  open = /* @__PURE__ */ withFiber((fiber) => {
    if (this._isOpen)
      return succeedFalse;
    this._isOpen = true;
    return this.scheduleUnsafe(fiber);
  });
  release = /* @__PURE__ */ withFiber((fiber) => this._isOpen ? succeedFalse : this.scheduleUnsafe(fiber));
  openUnsafe() {
    if (this._isOpen)
      return false;
    this._isOpen = true;
    this.flushWaiters();
    return true;
  }
  await = /* @__PURE__ */ callbackNoSignal((resume) => {
    if (this._isOpen) {
      return resume(void_);
    }
    this.waiters.push(resume);
    return sync(() => {
      let index = this.waiters.indexOf(resume);
      if (index !== -1) {
        this.waiters.splice(index, 1);
      } else if (this.scheduled !== undefined) {
        index = this.scheduled.indexOf(resume);
        if (index !== -1) {
          this.scheduled.splice(index, 1);
        }
      }
    });
  }, this);
  closeUnsafe() {
    if (!this._isOpen)
      return false;
    this._isOpen = false;
    return true;
  }
  close = /* @__PURE__ */ sync(() => this.closeUnsafe());
  whenOpen = (self) => flatMap2(this.await, () => self);
  isOpen() {
    return this._isOpen;
  }
}
var makeLatchUnsafe = (open) => new Latch(open ?? false);
var makeLatch = (open) => sync(() => makeLatchUnsafe(open));
var bigint02 = /* @__PURE__ */ BigInt(0);
var NoopSpanProto = {
  _tag: "Span",
  spanId: "noop",
  traceId: "noop",
  sampled: false,
  status: {
    _tag: "Ended",
    startTime: bigint02,
    endTime: bigint02,
    exit: exitVoid
  },
  attributes: /* @__PURE__ */ new Map,
  links: [],
  kind: "internal",
  attribute() {},
  event() {},
  end() {},
  addLinks() {}
};
var noopSpan = (options) => Object.assign(Object.create(NoopSpanProto), options);
var filterDisablePropagation = (span) => {
  if (!span)
    return none2();
  return get(span.annotations, DisablePropagation) ? span._tag === "Span" ? filterDisablePropagation(getOrUndefined(span.parent)) : none2() : some2(span);
};
var makeSpanUnsafe = (fiber, name, options) => {
  const disablePropagation = !fiber.cache.tracerEnabled || options?.annotations && get(options.annotations, DisablePropagation);
  const parent = options?.parent !== undefined ? some2(options.parent) : options?.root ? none2() : filterDisablePropagation(fiber.cache.span);
  let span;
  if (disablePropagation) {
    span = noopSpan({
      name,
      parent,
      annotations: add(options?.annotations ?? empty(), DisablePropagation, true)
    });
  } else {
    const tracer = fiber.cache.tracer ?? nativeTracer;
    const clock = fiber.getRef(ClockRef);
    const timingEnabled = fiber.getRef(TracerTimingEnabled);
    const annotationsFromEnv = fiber.getRef(TracerSpanAnnotations);
    const linksFromEnv = fiber.getRef(TracerSpanLinks);
    const level = options?.level ?? fiber.getRef(CurrentTraceLevel);
    const links = options?.links !== undefined ? [...linksFromEnv, ...options.links] : linksFromEnv.length === 0 ? [] : linksFromEnv.slice();
    span = tracer.span({
      name,
      parent,
      annotations: options?.annotations ?? empty(),
      links,
      startTime: timingEnabled ? clock.currentTimeNanosUnsafe() : bigint02,
      kind: options?.kind ?? "internal",
      root: options?.root ?? false,
      sampled: options?.sampled ?? (isSome2(parent) && parent.value.sampled === false ? false : !isLogLevelGreaterThan(fiber.getRef(MinimumTraceLevel), level))
    });
    for (const key in annotationsFromEnv) {
      span.attribute(key, annotationsFromEnv[key]);
    }
    if (options?.attributes !== undefined) {
      for (const key in options.attributes) {
        span.attribute(key, options.attributes[key]);
      }
    }
  }
  return span;
};
var makeSpan = (name, options) => withFiber((fiber) => succeed3(makeSpanUnsafe(fiber, name, options)));
var provideSpanStackFrame = (name, stack) => {
  stack = typeof stack === "function" ? stack : constUndefined;
  return updateService(CurrentStackFrame, (parent) => ({
    name,
    stack,
    parent
  }));
};
var endSpanUnsafe = (span, exit, clock, timingEnabled) => {
  if (span.status._tag === "Ended")
    return;
  span.end(timingEnabled ? clock.currentTimeNanosUnsafe() : bigint02, exit);
};
var endSpan = (span, exit, clock, timingEnabled) => sync(() => endSpanUnsafe(span, exit, clock, timingEnabled));
var useSpan = (name, ...args) => {
  const options = args.length === 1 ? undefined : args[0];
  const evaluate = args[args.length - 1];
  return withFiber((fiber) => {
    const span = makeSpanUnsafe(fiber, name, options);
    const clock = fiber.getRef(ClockRef);
    const timingEnabled = fiber.getRef(TracerTimingEnabled);
    onExitUnsafe(fiber, (exit) => endSpan(span, exit, clock, timingEnabled));
    return evaluate(span);
  });
};
var provideParentSpan = /* @__PURE__ */ provideService(ParentSpan);
var withParentSpan = function() {
  const dataFirst = isEffect(arguments[0]);
  const span = dataFirst ? arguments[1] : arguments[0];
  let options = dataFirst ? arguments[2] : arguments[1];
  let provideStackFrame = identity;
  if (span._tag === "Span") {
    options = addSpanStackTrace(options);
    provideStackFrame = provideSpanStackFrame(span.name, options?.captureStackTrace);
  }
  if (dataFirst) {
    return provideParentSpan(provideStackFrame(arguments[0]), span);
  }
  return (self) => provideParentSpan(provideStackFrame(self), span);
};
var withSpanAndFrame = (self, name, options, frame) => withFiber((fiber) => {
  const span = makeSpanUnsafe(fiber, name, options);
  const clock = fiber.getRef(ClockRef);
  const timingEnabled = fiber.getRef(TracerTimingEnabled);
  const context = fiber.context;
  onExitUnsafe(fiber, (exit) => {
    fiber.setContext(context);
    if (fiber.cache.tracerContext)
      return endSpan(span, exit, clock, timingEnabled);
    endSpanUnsafe(span, exit, clock, timingEnabled);
  });
  fiber.setContext(add(add(context, ParentSpan, span), CurrentStackFrame, frame(fiber.cache.stackFrame, span)));
  return self;
});
var ClockRef = /* @__PURE__ */ Reference("effect/Clock", {
  defaultValue: () => new ClockImpl
});
var MAX_TIMER_MILLIS = 2 ** 31 - 1;

class ClockImpl {
  currentTimeMillisUnsafe() {
    return Date.now();
  }
  currentTimeMillis = /* @__PURE__ */ sync(() => this.currentTimeMillisUnsafe());
  currentTimeNanosUnsafe() {
    return wallTimeNanos();
  }
  currentTimeNanos = /* @__PURE__ */ sync(() => this.currentTimeNanosUnsafe());
  monotonicTimeNanosUnsafe() {
    return monotonicNowNanos();
  }
  monotonicTimeNanos = /* @__PURE__ */ sync(() => this.monotonicTimeNanosUnsafe());
  sleep(duration) {
    return this.sleepMillis(toMillis(duration));
  }
  sleepMillis(millis) {
    if (millis <= 0)
      return yieldNow;
    else if (!Number.isFinite(millis))
      return never;
    return callbackNoSignal((resume) => {
      const continuation = millis > MAX_TIMER_MILLIS ? this.sleepMillis(millis - MAX_TIMER_MILLIS) : void_;
      const handle = setTimeout(() => resume(continuation), Math.min(millis, MAX_TIMER_MILLIS));
      return sync(() => clearTimeout(handle));
    });
  }
}
var nanosPerMilli = /* @__PURE__ */ BigInt(1e6);
var monotonicNowNanos = /* @__PURE__ */ function() {
  const processHrtime = globalThis.process?.hrtime;
  if (typeof processHrtime?.bigint === "function") {
    return () => processHrtime.bigint();
  }
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return () => BigInt(Math.round(performance.now() * 1e6));
  }
  let previous = /* @__PURE__ */ BigInt(0);
  return () => {
    const current = BigInt(Date.now()) * nanosPerMilli;
    if (current > previous) {
      previous = current;
    }
    return previous;
  };
}();
var wallTimeNanos = /* @__PURE__ */ function() {
  const reanchorThresholdNanos = /* @__PURE__ */ BigInt(1e9);
  let origin;
  return () => {
    const monotonic = monotonicNowNanos();
    const wall = BigInt(Date.now()) * nanosPerMilli;
    if (origin === undefined) {
      origin = wall - monotonic;
    } else {
      const projected = origin + monotonic;
      const skew = wall > projected ? wall - projected : projected - wall;
      if (skew > reanchorThresholdNanos) {
        origin = wall - monotonic;
      }
    }
    return origin + monotonic;
  };
}();
var clockWith = (f) => withFiber((fiber) => f(fiber.getRef(ClockRef)));
var sleep = (duration) => clockWith((clock) => clock.sleep(fromInputUnsafe(duration)));
var currentTimeMillis = /* @__PURE__ */ clockWith((clock) => clock.currentTimeMillis);
var TimeoutErrorTypeId = "~effect/Cause/TimeoutError";
class TimeoutError extends (/* @__PURE__ */ TaggedError("TimeoutError")) {
  [TimeoutErrorTypeId] = TimeoutErrorTypeId;
  constructor(message) {
    super({
      message
    });
  }
}
var IllegalArgumentErrorTypeId = "~effect/Cause/IllegalArgumentError";
class IllegalArgumentError extends (/* @__PURE__ */ TaggedError("IllegalArgumentError")) {
  [IllegalArgumentErrorTypeId] = IllegalArgumentErrorTypeId;
  constructor(message) {
    super({
      message
    });
  }
}
var AsyncFiberErrorTypeId = "~effect/Cause/AsyncFiberError";
class AsyncFiberError extends (/* @__PURE__ */ TaggedError("AsyncFiberError")) {
  [AsyncFiberErrorTypeId] = AsyncFiberErrorTypeId;
  constructor(fiber) {
    super({
      message: "An asynchronous Effect was executed with Effect.runSync",
      fiber
    });
  }
}
var UnknownErrorTypeId = "~effect/Cause/UnknownError";
class UnknownError extends (/* @__PURE__ */ TaggedError("UnknownError")) {
  [UnknownErrorTypeId] = UnknownErrorTypeId;
  constructor(cause, message) {
    super({
      message,
      cause
    });
  }
}
var ConsoleRef = /* @__PURE__ */ Reference("effect/Console", {
  defaultValue: () => globalThis.console
});
var logLevelToOrder = (level) => {
  switch (level) {
    case "All":
      return Number.MIN_SAFE_INTEGER;
    case "Fatal":
      return 50000;
    case "Error":
      return 40000;
    case "Warn":
      return 30000;
    case "Info":
      return 20000;
    case "Debug":
      return 1e4;
    case "Trace":
      return 0;
    case "None":
      return Number.MAX_SAFE_INTEGER;
  }
};
var LogLevelOrder = /* @__PURE__ */ mapInput(Number2, logLevelToOrder);
var isLogLevelGreaterThan = /* @__PURE__ */ isGreaterThan(LogLevelOrder);
var CurrentLoggers = /* @__PURE__ */ Reference("effect/Logger/CurrentLoggers", {
  defaultValue: () => new Set([defaultLogger, tracerLogger])
});
var LogToStderr = /* @__PURE__ */ Reference("effect/Logger/LogToStderr", {
  defaultValue: constFalse
});
var LoggerTypeId = "~effect/Logger";
var LoggerProto = {
  [LoggerTypeId]: {
    _Message: identity,
    _Output: identity
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var loggerMake = (log) => {
  const self = Object.create(LoggerProto);
  self.log = log;
  return self;
};
var formatLabel = (key) => key.replace(/[\s="]/g, "_");
var formatLogSpan = (self, now) => {
  const label = formatLabel(self[0]);
  return `${label}=${now - self[1]}ms`;
};
var logWithLevel = (level) => (...message) => {
  let cause = undefined;
  for (let i = 0, len = message.length;i < len; i++) {
    const msg = message[i];
    if (isCause(msg)) {
      if (cause) {
        message.splice(i, 1);
      } else {
        message = message.slice(0, i).concat(message.slice(i + 1));
      }
      cause = cause ? causeFromReasons(cause.reasons.concat(msg.reasons)) : msg;
      i--;
    }
  }
  if (cause === undefined) {
    cause = causeEmpty;
  }
  return withFiber((fiber) => {
    const logLevel = level ?? fiber.cache.logLevel;
    if (isLogLevelGreaterThan(fiber.cache.minimumLogLevel, logLevel)) {
      return void_;
    }
    const clock = fiber.getRef(ClockRef);
    const loggers = fiber.getRef(CurrentLoggers);
    if (loggers.size > 0) {
      const date = new Date(clock.currentTimeMillisUnsafe());
      for (const logger of loggers) {
        logger.log({
          cause,
          fiber,
          date,
          logLevel,
          message
        });
      }
    }
    return void_;
  });
};
var colors = {
  bold: "1",
  red: "31",
  green: "32",
  yellow: "33",
  blue: "34",
  cyan: "36",
  white: "37",
  gray: "90",
  black: "30",
  bgBrightRed: "101"
};
var logLevelColors = {
  None: [],
  All: [],
  Trace: [colors.gray],
  Debug: [colors.blue],
  Info: [colors.green],
  Warn: [colors.yellow],
  Error: [colors.red],
  Fatal: [colors.bgBrightRed, colors.black]
};
var defaultDateFormat = (date) => `${date.getHours().toString().padStart(2, "0")}:${date.getMinutes().toString().padStart(2, "0")}:${date.getSeconds().toString().padStart(2, "0")}.${date.getMilliseconds().toString().padStart(3, "0")}`;
var defaultLogger = /* @__PURE__ */ loggerMake(({
  cause,
  date,
  fiber,
  logLevel,
  message
}) => {
  const message_ = Array.isArray(message) ? message.slice() : [message];
  if (cause.reasons.length > 0) {
    message_.push(causePretty(cause));
  }
  const now = date.getTime();
  const spans = fiber.getRef(CurrentLogSpans);
  let spanString = "";
  for (const span of spans) {
    spanString += ` ${formatLogSpan(span, now)}`;
  }
  const annotations = fiber.getRef(CurrentLogAnnotations);
  if (Object.keys(annotations).length > 0) {
    message_.push(annotations);
  }
  const console2 = fiber.getRef(ConsoleRef);
  const log = fiber.getRef(LogToStderr) ? console2.error : console2.log;
  log(`[${defaultDateFormat(date)}] ${logLevel.toUpperCase()} (#${fiber.id})${spanString}:`, ...message_);
});
var tracerLogger = /* @__PURE__ */ loggerMake(({
  cause,
  fiber,
  logLevel,
  message
}) => {
  const clock = fiber.getRef(ClockRef);
  const annotations = fiber.getRef(CurrentLogAnnotations);
  const span = fiber.cache.span;
  if (span === undefined || span._tag === "ExternalSpan" || span.status._tag === "Ended")
    return;
  const attributes = {};
  for (const [key, value] of Object.entries(annotations)) {
    assignProperty(attributes, key, value);
  }
  attributes["effect.fiberId"] = fiber.id;
  attributes["effect.logLevel"] = logLevel.toUpperCase();
  if (cause.reasons.length > 0) {
    attributes["effect.cause"] = causePretty(cause);
  }
  span.event(toStringUnknown(Array.isArray(message) && message.length === 1 ? message[0] : message), clock.currentTimeNanosUnsafe(), attributes);
});
function interruptChildrenPatch() {
  fiberMiddleware.interruptChildren ??= fiberInterruptChildren;
}
var undefined_ = /* @__PURE__ */ succeed3(undefined);

// node_modules/effect/dist/Cause.js
var isFailReason2 = isFailReason;
var isDieReason2 = isDieReason;
var fromReasons = causeFromReasons;
var fail4 = causeFail;
var die2 = causeDie;
var makeFailReason = (error) => new Fail(error);
var makeDieReason = (defect) => new Die(defect);
var hasInterruptsOnly2 = hasInterruptsOnly;
var map3 = causeMap;
var squash = causeSquash;
var hasDies2 = hasDies;
var hasInterrupts2 = hasInterrupts;
var pretty = causePretty;
var isDone2 = isDone;
var done2 = done;
var IllegalArgumentError2 = IllegalArgumentError;
var reasonAnnotations2 = reasonAnnotations;

// node_modules/effect/dist/Exit.js
var succeed4 = exitSucceed;
var failCause2 = exitFailCause;
var fail5 = exitFail;
var interrupt2 = exitInterrupt;
var void_2 = exitVoid;
var isSuccess3 = exitIsSuccess;
var isFailure3 = exitIsFailure;
var asVoidAll = exitAsVoidAll;

// node_modules/effect/dist/Deferred.js
var TypeId5 = "~effect/Deferred";
var DeferredProto = {
  [TypeId5]: {
    _A: identity,
    _E: identity
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var DeferredImpl = function() {
  this.resumes = undefined;
  this.effect = undefined;
};
DeferredImpl.prototype = DeferredProto;
var makeUnsafe2 = () => new DeferredImpl;
var _await = (self) => callbackNoSignal((resume) => {
  if (self.effect)
    return resume(self.effect);
  self.resumes ??= [];
  self.resumes.push(resume);
  return sync(() => {
    const resumes = self.resumes;
    if (resumes === undefined)
      return;
    const index = resumes.indexOf(resume);
    if (index >= 0)
      resumes.splice(index, 1);
  });
}, self);
var doneUnsafe = (self, effect) => {
  if (self.effect)
    return false;
  self.effect = effect;
  if (self.resumes) {
    const resumes = self.resumes;
    self.resumes = undefined;
    for (let i = 0;i < resumes.length; i++) {
      resumes[i](effect);
    }
  }
  return true;
};

// node_modules/effect/dist/References.js
var TracerEnabled2 = TracerEnabled;
var TracerTimingEnabled2 = TracerTimingEnabled;

// node_modules/effect/dist/Scope.js
var Scope = scopeTag;
var make6 = scopeMake;
var makeUnsafe3 = scopeMakeUnsafe;
var provide = provideScope;
var addFinalizerExit = scopeAddFinalizerExit;
var addFinalizer2 = scopeAddFinalizer;
var forkUnsafe2 = scopeForkUnsafe;
var close = scopeClose;

// node_modules/effect/dist/Layer.js
var TypeId6 = "~effect/Layer";
var MemoMapTypeId = "~effect/Layer/MemoMap";
var makeMemoMapEntry = (memoMap, layer) => {
  const entry = {
    observers: 0,
    deferred: makeUnsafe2(),
    scope: makeUnsafe3(),
    finalizer: (exit) => suspend(() => {
      if (--entry.observers > 0)
        return void_;
      memoMap.map.delete(layer);
      return close(entry.scope, exit);
    })
  };
  return entry;
};
var memoMapObserve = (entry, scope) => {
  if (scope.state._tag === "Closed")
    return false;
  entry.observers++;
  scopeAddFinalizerUnsafe(scope, {}, entry.finalizer);
  return true;
};
var LayerProto = {
  [TypeId6]: {
    _ROut: identity,
    _E: identity,
    _RIn: identity
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var fromBuildUnsafe = (build) => {
  const self = Object.create(LayerProto);
  self.build = build;
  return self;
};
var fromBuild = (build) => fromBuildUnsafe((memoMap, scope) => {
  const layerScope = forkUnsafe2(scope);
  return onExit(build(memoMap, layerScope), (exit) => exit._tag === "Failure" ? close(layerScope, exit) : void_);
});
var fromBuildMemo = (build) => {
  const self = fromBuild((memoMap, scope) => memoMap.getOrElseMemoize(self, scope, build));
  return self;
};

class MemoMapImpl {
  get [MemoMapTypeId]() {
    return MemoMapTypeId;
  }
  parent;
  fresh;
  constructor(parent, fresh) {
    this.parent = parent;
    this.fresh = fresh;
  }
  map = /* @__PURE__ */ new Map;
  get(layer, scope) {
    const local = this.map.get(layer);
    if (local) {
      memoMapObserve(local, scope);
      return local.deferred.effect ?? _await(local.deferred);
    }
    if (this.fresh?.has(layer))
      return;
    return this.parent?.get(layer, scope);
  }
  getOrElseMemoize(layer, scope, build) {
    return suspend(() => {
      let deferred;
      return onExitPrimitive(suspend(() => {
        const existing = this.get(layer, scope);
        if (existing)
          return existing;
        const entry = makeMemoMapEntry(this, layer);
        if (!memoMapObserve(entry, scope))
          return build(this, scope);
        deferred = entry.deferred;
        this.map.set(layer, entry);
        return build(this, entry.scope);
      }), (exit) => {
        if (deferred)
          doneUnsafe(deferred, exit);
      });
    });
  }
}
var makeMemoMapUnsafe = () => new MemoMapImpl;
var forkMemoMapUnsafe = (parent, options) => new MemoMapImpl(parent, options?.fresh ? new Set(options.fresh) : undefined);
class CurrentMemoMap extends (/* @__PURE__ */ Service()("effect/Layer/CurrentMemoMap")) {
  static forkOrCreate(self, options) {
    const current = getOrUndefined2(self, CurrentMemoMap);
    return current ? forkMemoMapUnsafe(current, options) : makeMemoMapUnsafe();
  }
}
var buildWithMemoMap = /* @__PURE__ */ dual(3, (self, memoMap, scope) => provideService(map2(suspend(() => self.build(memoMap, scope)), add(CurrentMemoMap, memoMap)), CurrentMemoMap, memoMap));
var buildWithScope = /* @__PURE__ */ dual(2, (self, scope) => withFiber((fiber) => buildWithMemoMap(self, CurrentMemoMap.forkOrCreate(fiber.context), scope)));
var effect = function() {
  if (arguments.length === 1) {
    return (effect) => effectImpl(arguments[0], effect);
  }
  return effectImpl(arguments[0], arguments[1]);
};
var effectImpl = (service, effect) => effectContext(map2(effect, (value) => make3(service, value)));
var effectContext = (effect) => fromBuildMemo((_, scope) => provide(effect, scope));
var mergeAllEffect = (layers, memoMap, scope) => {
  const parentScope = forkUnsafe2(scope, "parallel");
  return forEach(layers, (layer) => layer.build(memoMap, forkUnsafe2(parentScope, "sequential")), {
    concurrency: layers.length
  }).pipe(map2((context) => mergeAll(...context)));
};
var mergeAll2 = (...layers) => fromBuildMemo((memoMap, scope) => mergeAllEffect(layers, memoMap, scope));

// node_modules/effect/dist/Clock.js
var Clock = ClockRef;
var currentTimeMillis2 = currentTimeMillis;

// node_modules/effect/dist/internal/dateTime.js
var TypeId7 = "~effect/DateTime";
var TimeZoneTypeId = "~effect/DateTime/TimeZone";
var Proto2 = {
  [TypeId7]: TypeId7,
  pipe() {
    return pipeArguments(this, arguments);
  },
  [NodeInspectSymbol]() {
    return this.toString();
  },
  toJSON() {
    return toDateUtc(this).toJSON();
  }
};
var ProtoUtc = {
  ...Proto2,
  _tag: "Utc",
  [symbol]() {
    return number(this.epochMilliseconds);
  },
  [symbol2](that) {
    return isDateTime(that) && that._tag === "Utc" && this.epochMilliseconds === that.epochMilliseconds;
  },
  toString() {
    return `DateTime.Utc(${toDateUtc(this).toJSON()})`;
  }
};
var ProtoZoned = {
  ...Proto2,
  _tag: "Zoned",
  [symbol]() {
    return combine2(number(this.epochMilliseconds))(hash(this.zone));
  },
  [symbol2](that) {
    return isDateTime(that) && that._tag === "Zoned" && this.epochMilliseconds === that.epochMilliseconds && equals(this.zone, that.zone);
  },
  toString() {
    return `DateTime.Zoned(${formatIsoZoned(this)})`;
  }
};
var ProtoTimeZone = {
  [TimeZoneTypeId]: TimeZoneTypeId,
  [NodeInspectSymbol]() {
    return this.toString();
  }
};
var ProtoTimeZoneNamed = {
  ...ProtoTimeZone,
  _tag: "Named",
  [symbol]() {
    return string(`Named:${this.resolvedId}`);
  },
  [symbol2](that) {
    return isTimeZone(that) && that._tag === "Named" && this.resolvedId === (that.resolvedId ?? that.id);
  },
  toString() {
    return `TimeZone.Named(${this.id})`;
  },
  toJSON() {
    return {
      _id: "TimeZone",
      _tag: "Named",
      id: this.id
    };
  }
};
var ProtoTimeZoneOffset = {
  ...ProtoTimeZone,
  _tag: "Offset",
  [symbol]() {
    return string(`Offset:${this.offset}`);
  },
  [symbol2](that) {
    return isTimeZone(that) && that._tag === "Offset" && this.offset === that.offset;
  },
  toString() {
    return `TimeZone.Offset(${offsetToString(this.offset)})`;
  },
  toJSON() {
    return {
      _id: "TimeZone",
      _tag: "Offset",
      offset: this.offset
    };
  }
};
var cacheSlot = {
  value: undefined,
  enumerable: false,
  writable: true
};
var sealedCaches = /* @__PURE__ */ new WeakMap;
var cacheAccessor = (key, slots) => ({
  get() {
    return Object.isExtensible(this) ? undefined : sealedCaches.get(this)?.[key];
  },
  set(value) {
    if (Object.isExtensible(this)) {
      for (const slot of slots) {
        Object.defineProperty(this, slot, cacheSlot);
      }
      this[key] = value;
    } else {
      let caches = sealedCaches.get(this);
      if (caches === undefined) {
        caches = {};
        sealedCaches.set(this, caches);
      }
      caches[key] = value;
    }
  }
});
var zonedSlots = ["partsUtc", "adjustedEpochMilliseconds", "partsAdjusted"];
Object.defineProperty(ProtoUtc, "partsUtc", cacheAccessor("partsUtc", ["partsUtc"]));
Object.defineProperties(ProtoZoned, {
  partsUtc: cacheAccessor("partsUtc", zonedSlots),
  adjustedEpochMilliseconds: cacheAccessor("adjustedEpochMilliseconds", zonedSlots),
  partsAdjusted: cacheAccessor("partsAdjusted", zonedSlots)
});
var isDateTime = (u) => hasProperty2(u, TypeId7);
var isTimeZone = (u) => hasProperty2(u, TimeZoneTypeId);
var isUtc = (self) => self._tag === "Utc";
var makeUtc = (epochMillis) => {
  const self = Object.create(ProtoUtc);
  self.epochMilliseconds = epochMillis;
  return self;
};
var fromDateUnsafe = (date) => {
  const epochMillis = date.getTime();
  if (Number.isNaN(epochMillis)) {
    throw new IllegalArgumentError2("Invalid date");
  }
  return makeUtc(epochMillis);
};
var makeUnsafe4 = (input) => {
  if (isDateTime(input)) {
    return input;
  } else if (input instanceof Date) {
    return fromDateUnsafe(input);
  } else if (typeof input === "object") {
    if ("epochMilliseconds" in input) {
      return fromDateUnsafe(new Date(input.epochMilliseconds));
    }
    const date = new Date(0);
    setPartsDate(date, input);
    return fromDateUnsafe(date);
  } else if (typeof input === "string" && !hasZone(input) && !dateOnlyRegExp.test(input)) {
    const date = new Date(input + "Z");
    const utc = isNaN(date.getTime()) ? new Date(input + " UTC") : date;
    return fromDateUnsafe(utc);
  }
  return fromDateUnsafe(new Date(input));
};
var dateOnlyRegExp = /^(?:[+-]\d{6}|\d{4})(?:-\d{2}(?:-\d{2})?)?$/;
var withoutComments = (input) => {
  const first = input.indexOf("(");
  if (first === -1)
    return input;
  let result = input.slice(0, first) + " ";
  let depth = 1;
  for (let i = first + 1;i < input.length; i++) {
    const c = input[i];
    if (c === "(") {
      if (depth++ === 0)
        result += " ";
    } else if (depth === 0)
      result += c;
    else if (c === ")")
      depth--;
  }
  return result;
};
var offsetSignRegExp = /\+|(?<![a-z\d])-|[ap]m-|\d:\D*\d+(?:\.\d+)?-/i;
var hasZone = (input) => {
  const text = withoutComments(input).trimEnd();
  if (text.endsWith("]"))
    return true;
  const firstNumber = text.search(/\d/);
  if (firstNumber === -1)
    return false;
  const date = text.slice(firstNumber);
  return offsetSignRegExp.test(date) || /(?:^|[^a-z])(?:z|gmt|utc?|[ecmp][sd]t)(?![a-z])/i.test(date);
};
var minEpochMillis = -8640000000000000 + 12 * 60 * 60 * 1000;
var maxEpochMillis = 8640000000000000 - 14 * 60 * 60 * 1000;
var make7 = /* @__PURE__ */ liftThrowable(makeUnsafe4);
var toUtc = (self) => makeUtc(self.epochMilliseconds);
var toDateUtc = (self) => new Date(self.epochMilliseconds);
var toDate = (self) => {
  if (self._tag === "Utc") {
    return new Date(self.epochMilliseconds);
  } else if (self.zone._tag === "Offset") {
    return new Date(self.epochMilliseconds + self.zone.offset);
  } else if (self.adjustedEpochMilliseconds !== undefined) {
    return new Date(self.adjustedEpochMilliseconds);
  }
  let bc = false;
  const parts = self.zone.format.formatToParts(self.epochMilliseconds).filter((_) => {
    if (_.type === "era") {
      bc = _.value === "BC";
      return false;
    }
    return _.type !== "literal";
  });
  const year = Number(parts[2].value);
  const date = new Date(0);
  date.setUTCFullYear(bc ? 1 - year : year, Number(parts[0].value) - 1, Number(parts[1].value));
  date.setUTCHours(Number(parts[3].value), Number(parts[4].value), Number(parts[5].value), parts[6]?.type === "fractionalSecond" ? Number(parts[6].value) : (self.epochMilliseconds % 1000 + 1000) % 1000);
  self.adjustedEpochMilliseconds = date.getTime();
  return date;
};
var zonedOffset = (self) => {
  const date = toDate(self);
  return date.getTime() - toEpochMillis(self);
};
var offsetToString = (offset) => {
  const abs = Math.abs(offset);
  let hours = Math.floor(abs / (60 * 60 * 1000));
  let minutes = Math.round(abs % (60 * 60 * 1000) / (60 * 1000));
  if (minutes === 60) {
    hours += 1;
    minutes = 0;
  }
  return `${offset < 0 ? "-" : "+"}${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
};
var zonedOffsetIso = (self) => offsetToString(zonedOffset(self));
var toEpochMillis = (self) => self.epochMilliseconds;
var setPartsDate = (date, parts) => {
  if (parts.year !== undefined || parts.month !== undefined || parts.day !== undefined) {
    date.setUTCFullYear(parts.year ?? date.getUTCFullYear(), parts.month !== undefined ? parts.month - 1 : date.getUTCMonth(), parts.day ?? date.getUTCDate());
  }
  if (parts.weekDay !== undefined) {
    const diff = parts.weekDay - date.getUTCDay();
    date.setUTCDate(date.getUTCDate() + diff);
  }
  if (parts.hour !== undefined) {
    date.setUTCHours(parts.hour);
  }
  if (parts.minute !== undefined) {
    date.setUTCMinutes(parts.minute);
  }
  if (parts.second !== undefined) {
    date.setUTCSeconds(parts.second);
  }
  if (parts.millisecond !== undefined) {
    date.setUTCMilliseconds(parts.millisecond);
  }
};
var constDayMillis = 24 * 60 * 60 * 1000;
var formatIso = (self) => toDateUtc(self).toISOString();
var formatIsoOffset = (self) => {
  const date = toDate(self);
  return self._tag === "Utc" ? date.toISOString() : `${date.toISOString().slice(0, -1)}${zonedOffsetIso(self)}`;
};
var formatIsoZoned = (self) => self.zone._tag === "Offset" ? formatIsoOffset(self) : `${formatIsoOffset(self)}[${self.zone.id}]`;

// node_modules/effect/dist/String.js
var String2 = globalThis.String;
var loneSurrogate = /[\uD800-\uDFFF]/u;
var isWellFormed = (self) => self.isWellFormed?.() ?? !loneSurrogate.test(self);

// node_modules/effect/dist/Pull.js
var catchDone = /* @__PURE__ */ dual(2, (effect, f) => catchCauseFilter(effect, filterDoneLeftover, (l) => f(l)));
var isDoneCause = (cause) => cause.reasons.some(isDoneFailure);
var isDoneFailure = (failure) => failure._tag === "Fail" && isDone2(failure.error);
var filterDone = (cause) => {
  let done;
  let hasFailure = false;
  for (const reason of cause.reasons) {
    if (isDoneFailure(reason)) {
      done ??= reason.error;
    } else if (reason._tag !== "Interrupt") {
      hasFailure = true;
    }
  }
  if (done === undefined)
    return fail2(cause);
  return hasFailure ? fail2(fromReasons(cause.reasons.filter((reason) => !isDoneFailure(reason)))) : succeed2(done);
};
var filterDoneLeftover = (cause) => {
  const done = filterDone(cause);
  return isFailure2(done) ? done : succeed2(done.success.value);
};
var doneExitFromCause = (cause) => {
  const halt = filterDone(cause);
  return !isFailure2(halt) ? succeed4(halt.success.value) : failCause2(halt.failure);
};
var matchEffect2 = /* @__PURE__ */ dual(2, (self, options) => matchCauseEffect(self, {
  onSuccess: options.onSuccess,
  onFailure: (cause) => {
    const halt = filterDone(cause);
    return !isFailure2(halt) ? options.onDone(halt.success.value) : options.onFailure(halt.failure);
  }
}));

// node_modules/effect/dist/Schedule.js
var TypeId8 = "~effect/Schedule";
var CurrentMetadata = /* @__PURE__ */ Reference("effect/Schedule/CurrentMetadata", {
  defaultValue: /* @__PURE__ */ constant({
    input: undefined,
    output: undefined,
    duration: zero,
    attempt: 0,
    start: 0,
    now: 0,
    elapsed: 0,
    elapsedSincePrevious: 0
  })
});
var ScheduleProto = {
  [TypeId8]: {
    _Out: identity,
    _In: identity,
    _Env: identity
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var isSchedule = (u) => hasProperty2(u, TypeId8);
var fromStep = (step) => {
  const self = Object.create(ScheduleProto);
  self.step = step;
  return self;
};
var metadataFn = () => {
  let n = 0;
  let previous;
  let start;
  return (now, input) => {
    if (start === undefined)
      start = now;
    const elapsed = now - start;
    const elapsedSincePrevious = previous === undefined ? 0 : now - previous;
    previous = now;
    return {
      input,
      attempt: ++n,
      start,
      now,
      elapsed,
      elapsedSincePrevious
    };
  };
};
var fromStepWithMetadata = (step) => fromStep(map2(step, (f) => {
  const meta = metadataFn();
  return (now, input) => f(meta(now, input));
}));
var toStep = (schedule) => catchCause(schedule.step, (cause) => succeed3(() => failCause(cause)));
var toStepWithMetadata = (schedule) => clockWith((clock) => map2(toStep(schedule), (step) => {
  const metaFn = metadataFn();
  return (input) => suspend(() => {
    const now = clock.currentTimeMillisUnsafe();
    return flatMap2(step(now, input), ([output, duration]) => {
      const meta = metaFn(now, input);
      meta.output = output;
      meta.duration = duration;
      return as(sleep(duration), meta);
    });
  });
}));
var exponential = (base, factor = 2) => {
  const baseMillis = toMillis(fromInputUnsafe(base));
  return fromStepWithMetadata(succeed3((meta) => {
    const duration = millis(baseMillis * Math.pow(factor, meta.attempt - 1));
    return succeed3([duration, duration]);
  }));
};
var modifyDelay = /* @__PURE__ */ dual(2, (self, f) => fromStep(map2(toStep(self), (step) => {
  const meta = metadataFn();
  return (now, input) => flatMap2(step(now, input), ([output, duration]) => map2(f({
    ...meta(now, input),
    output,
    duration
  }), (replacement) => [output, fromInputUnsafe(replacement)]));
})));
var passthrough = (self) => fromStep(map2(toStep(self), (step) => (now, input) => matchEffect2(step(now, input), {
  onSuccess: (result) => succeed3([input, result[1]]),
  onFailure: failCause,
  onDone: () => done2(input)
})));
var recurs = (times) => while_(forever2, ({
  attempt
}) => succeed3(attempt <= times));
var spaced = (duration) => {
  const decoded = fromInputUnsafe(duration);
  return fromStepWithMetadata(succeed3((meta) => succeed3([meta.attempt - 1, decoded])));
};
var upTo = /* @__PURE__ */ dual(2, (self, options) => {
  const duration = options.duration === undefined ? undefined : fromInputUnsafe(options.duration);
  return while_(self, ({
    attempt,
    elapsed
  }) => succeed3((options.times === undefined || attempt <= options.times) && (duration === undefined || isLessThanOrEqualTo2(millis(elapsed), duration))));
});
var while_ = /* @__PURE__ */ dual(2, (self, predicate) => fromStep(map2(toStep(self), (step) => {
  const meta = metadataFn();
  return (now, input) => flatMap2(step(now, input), (result) => {
    const [output, duration] = result;
    const eff = predicate({
      ...meta(now, input),
      output,
      duration
    });
    return flatMap2(isEffect(eff) ? eff : succeed3(eff), (check) => check ? succeed3(result) : done2(output));
  });
})));
var forever2 = /* @__PURE__ */ spaced(zero);

// node_modules/effect/dist/internal/layer.js
var provideLayer = (self, layer, options) => scopedWith((scope) => flatMap2(options?.local ? buildWithMemoMap(layer, makeMemoMapUnsafe(), scope) : buildWithScope(layer, scope), (context) => provideContext(self, context)));
var provide2 = /* @__PURE__ */ dual((args) => isEffect(args[0]), (self, source, options) => isContext(source) ? provideContext(self, source) : provideLayer(self, Array.isArray(source) ? mergeAll2(...source) : source, options));

// node_modules/effect/dist/internal/schedule.js
var retryOrElse = /* @__PURE__ */ dual(3, (self, policy, orElse) => flatMap2(toStepWithMetadata(policy), (step) => {
  let meta = CurrentMetadata.defaultValue();
  let lastError;
  const loop = catchCauseFilter(suspend(() => provideService(self, CurrentMetadata, meta)), findRecoverableError, (error) => {
    lastError = error;
    return flatMap2(step(error), (meta_) => {
      meta = meta_;
      return loop;
    });
  });
  return catchDone(loop, (out) => internalCall(() => orElse(lastError, out)));
}));
var retry = /* @__PURE__ */ dual(2, (self, options) => {
  const schedule = typeof options === "function" ? options(identity) : isSchedule(options) ? options : buildFromOptions(options);
  return retryOrElse(self, schedule, fail3);
});
var passthroughForever = /* @__PURE__ */ passthrough(forever2);
var buildFromOptions = (options) => {
  let schedule = options.schedule ? passthrough(options.schedule) : passthroughForever;
  if (options.while) {
    schedule = while_(schedule, ({
      input
    }) => {
      const applied = options.while(input);
      return isEffect(applied) ? applied : succeed3(applied);
    });
  }
  if (options.until) {
    schedule = while_(schedule, ({
      input
    }) => {
      const applied = options.until(input);
      return isEffect(applied) ? map2(applied, (b) => !b) : succeed3(!applied);
    });
  }
  if (options.times !== undefined) {
    schedule = while_(schedule, ({
      attempt
    }) => succeed3(attempt <= options.times));
  }
  return schedule;
};

// node_modules/effect/dist/MutableHashMap.js
var TypeId9 = "~effect/MutableHashMap";
var MutableHashMapProto = {
  [TypeId9]: TypeId9,
  [Symbol.iterator]() {
    return this.backing[Symbol.iterator]();
  },
  toString() {
    return `MutableHashMap(${format(Array.from(this))})`;
  },
  toJSON() {
    return {
      _id: "MutableHashMap",
      values: toJson(Array.from(this))
    };
  },
  [NodeInspectSymbol]() {
    return this.toJSON();
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var empty3 = () => {
  const self = Object.create(MutableHashMapProto);
  self.backing = new Map;
  self.buckets = new Map;
  return self;
};
var make8 = (...entries) => fromIterable2(entries);
var fromIterable2 = (entries) => {
  const self = empty3();
  for (const [key, value] of entries) {
    set(self, key, value);
  }
  return self;
};
var get2 = /* @__PURE__ */ dual(2, (self, key) => {
  if (self.backing.has(key)) {
    return some2(self.backing.get(key));
  } else if (isSimpleKey(key)) {
    return none2();
  }
  const hash2 = hash(key);
  const bucket = self.buckets.get(hash2);
  if (bucket === undefined) {
    return none2();
  }
  return getFromBucket(self, bucket, key);
});
var isSimpleKey = (u) => typeof u !== "object" && typeof u !== "function";
var getFromBucket = (self, bucket, key) => {
  for (let i = 0, len = bucket.length;i < len; i++) {
    if (equals(key, bucket[i])) {
      const refKey = bucket[i];
      return some2(self.backing.get(refKey));
    }
  }
  return none2();
};
var set = /* @__PURE__ */ dual(3, (self, key, value) => {
  if (self.backing.has(key) || isSimpleKey(key)) {
    self.backing.set(key, value);
    return self;
  }
  const hash2 = hash(key);
  const bucket = self.buckets.get(hash2);
  if (bucket === undefined) {
    self.buckets.set(hash2, [key]);
    self.backing.set(key, value);
    return self;
  }
  let refKey = getRefKey(bucket, key);
  if (refKey === undefined) {
    bucket.push(key);
    refKey = key;
  }
  self.backing.set(refKey, value);
  return self;
});
var getRefKey = (bucket, key) => {
  for (let i = 0, len = bucket.length;i < len; i++) {
    if (equals(key, bucket[i])) {
      return bucket[i];
    }
  }
};
var remove = /* @__PURE__ */ dual(2, (self, key_) => {
  if (isSimpleKey(key_)) {
    self.backing.delete(key_);
    return self;
  }
  const hash2 = hash(key_);
  const bucket = self.buckets.get(hash2);
  if (bucket === undefined) {
    return self;
  }
  for (let i = 0, len = bucket.length;i < len; i++) {
    const bkey = bucket[i];
    if (bkey === key_ || equals(key_, bkey)) {
      self.backing.delete(bkey);
      bucket.splice(i, 1);
      break;
    }
  }
  if (bucket.length === 0) {
    self.buckets.delete(hash2);
  }
  return self;
});
var size = (self) => self.backing.size;

// node_modules/effect/dist/Effect.js
var forEach2 = forEach;
var whileLoop2 = whileLoop;
var promise2 = promise;
var tryPromise2 = tryPromise;
var succeed5 = succeed3;
var succeedSome2 = succeedSome;
var suspend2 = suspend;
var sync2 = sync;
var void_3 = void_;
var undefined_2 = undefined_;
var callback2 = callback;
var never2 = never;
var gen3 = gen2;
var fail6 = fail3;
var failCause3 = failCause;
var failCauseSync2 = failCauseSync;
var die3 = die;
var try_3 = try_2;
var yieldNow2 = yieldNow;
var withFiber2 = withFiber;
var fromResult2 = fromResult;
var flatMap3 = flatMap2;
var flatten3 = flatten2;
var andThen2 = andThen;
var tap2 = tap;
var result2 = result;
var exit2 = exit;
var map5 = map2;
var as2 = as;
var asVoid2 = asVoid;
var catch_2 = catch_;
var catchTag2 = catchTag;
var catchTags2 = catchTags;
var catchCause2 = catchCause;
var catchIf2 = catchIf;
var mapError3 = mapError2;
var retry2 = retry;
var ignore2 = ignore;
var ignoreCause2 = ignoreCause;
var orElseSucceed2 = orElseSucceed;
var timeout2 = timeout;
var sleep2 = sleep;
var raceFirst2 = raceFirst;
var filterOrFail2 = filterOrFail;
var matchCauseEffect2 = matchCauseEffect;
var context2 = context;
var contextWith2 = contextWith;
var provide3 = provide2;
var provideContext2 = provideContext;
var serviceOption2 = serviceOption;
var updateContext2 = updateContext;
var updateService2 = updateService;
var provideService2 = provideService;
var provideServiceEffect2 = provideServiceEffect;
var scope2 = scope;
var scoped2 = scoped;
var acquireRelease2 = acquireRelease;
var acquireUseRelease2 = acquireUseRelease;
var addFinalizer3 = addFinalizer;
var ensuring2 = ensuring;
var onError2 = onError;
var onExitPrimitive2 = onExitPrimitive;
var onExit2 = onExit;
var cached2 = cached;
var interrupt3 = interrupt;
var interruptible2 = interruptible;
var onInterrupt2 = onInterrupt;
var uninterruptible2 = uninterruptible;
var uninterruptibleMask2 = uninterruptibleMask;
var forever3 = forever;
var makeSpan2 = makeSpan;
var useSpan2 = useSpan;
var withParentSpan2 = withParentSpan;
var forkChild2 = forkChild;
var forkIn2 = forkIn;
var forkDetach2 = forkDetach;
var runFork2 = runFork;
var runForkWith2 = runForkWith;
var runPromise2 = runPromise;
var runPromiseExit2 = runPromiseExit;
var runSync2 = runSync;
var runSyncExit2 = runSyncExit;
var fnUntraced2 = fnUntraced;
var fn2 = fn;
var clockWith2 = clockWith;
var mapEager2 = mapEager;
var mapErrorEager2 = mapErrorEager;
var mapBothEager2 = mapBothEager;
var flatMapEager2 = flatMapEager;
var catchEager2 = catchEager;
var fnUntracedEager2 = fnUntracedEager;

// node_modules/effect/dist/Fiber.js
var join = fiberJoin;
var interrupt4 = fiberInterrupt;
var runIn = fiberRunIn;

// node_modules/effect/dist/MutableList.js
var Empty = /* @__PURE__ */ Symbol.for("effect/MutableList/Empty");
var make9 = () => ({
  head: undefined,
  tail: undefined,
  length: 0
});
var compactHead = (self) => {
  const head = self.head;
  if (head.offset >= 1024 && head === self.tail && head.mutable && (head.array.length - head.offset) * 8 <= head.offset) {
    self.head = self.tail = {
      array: head.array.slice(head.offset),
      mutable: true,
      offset: 0,
      next: undefined
    };
  }
};
var emptyBucket = () => ({
  array: [],
  mutable: true,
  offset: 0,
  next: undefined
});
var append = (self, message) => {
  if (!self.tail) {
    self.head = self.tail = emptyBucket();
  } else if (!self.tail.mutable) {
    self.tail.next = emptyBucket();
    self.tail = self.tail.next;
  }
  self.tail.array.push(message);
  self.length++;
};
var clear = (self) => {
  self.head = self.tail = undefined;
  self.length = 0;
};
var takeNVoid = (self, n) => {
  n = normalize(n);
  if (n <= 0 || !self.head)
    return;
  n = Math.min(n, self.length);
  if (n === self.length && self.head?.offset === 0 && !self.head.next) {
    clear(self);
    return;
  }
  let count = 0;
  let chunk = self.head;
  while (chunk) {
    const size = chunk.array.length - chunk.offset;
    if (count + size > n) {
      chunk.offset += n - count;
      self.head = chunk;
      self.length -= n;
      compactHead(self);
      return;
    }
    count += size;
    chunk = chunk.next;
  }
  clear(self);
  return;
};
var take = (self) => {
  if (!self.head)
    return Empty;
  const message = self.head.array[self.head.offset];
  if (self.head.mutable)
    self.head.array[self.head.offset] = undefined;
  self.head.offset++;
  self.length--;
  if (self.head.offset === self.head.array.length) {
    if (self.head.next) {
      self.head = self.head.next;
    } else {
      clear(self);
    }
  } else {
    compactHead(self);
  }
  return message;
};

// node_modules/effect/dist/Queue.js
var TypeId10 = "~effect/Queue";
var EnqueueTypeId = "~effect/Queue/Enqueue";
var DequeueTypeId = "~effect/Queue/Dequeue";
var variance = {
  _A: identity,
  _E: identity
};
var QueueProto = {
  [TypeId10]: variance,
  [EnqueueTypeId]: variance,
  [DequeueTypeId]: variance,
  ...PipeInspectableProto,
  toJSON() {
    return {
      _id: "effect/Queue",
      state: this.state._tag,
      size: sizeUnsafe(this)
    };
  }
};
var make10 = (options) => withFiber((fiber) => {
  const self = Object.create(QueueProto);
  self.dispatcher = fiber.currentDispatcher;
  self.capacity = options?.capacity ?? Number.POSITIVE_INFINITY;
  self.strategy = options?.strategy ?? "suspend";
  self.messages = make9();
  self.scheduleRunning = false;
  self.state = {
    _tag: "Open",
    takers: new Set,
    offers: new Set,
    awaiters: new Set
  };
  return succeed3(self);
});
var bounded = (capacity) => make10({
  capacity
});
var offer = /* @__PURE__ */ dual(2, (self, message) => self.strategy === "suspend" ? offerOrWait(self, message) : suspend(() => offerUnsafe(self, message) ? exitTrue : exitFalse));
var offerUnsafe = (self, message) => {
  if (self.state._tag !== "Open") {
    return false;
  } else if (self.messages.length >= self.capacity) {
    if (self.capacity <= 0 && self.state.takers.size > (self.strategy === "sliding" ? 0 : self.messages.length)) {
      append(self.messages, message);
      if (self.strategy === "sliding") {
        takeNVoid(self.messages, self.messages.length - self.state.takers.size);
      }
      releaseTakers(self);
      return true;
    } else if (self.strategy === "sliding") {
      if (self.capacity > 0) {
        take(self.messages);
        append(self.messages, message);
      }
      return true;
    }
    return false;
  }
  append(self.messages, message);
  scheduleReleaseTaker(self);
  return true;
};
var failCause4 = /* @__PURE__ */ dual(2, (self, cause) => sync(() => failCauseUnsafe(self, cause)));
var failCauseUnsafe = (self, cause) => {
  if (self.state._tag !== "Open") {
    return false;
  }
  const exit = exitFailCause(cause);
  const fail = exitZipRight(exit, exitFailDone);
  if (self.state.offers.size === 0 && self.messages.length === 0) {
    finalize(self, fail);
    return true;
  }
  self.state = {
    ...self.state,
    _tag: "Closing",
    exit: fail
  };
  scheduleReleaseTaker(self);
  return true;
};
var shutdown = (self) => sync(() => shutdownUnsafe(self));
var shutdownUnsafe = (self) => {
  if (self.state._tag === "Done") {
    return false;
  }
  clear(self.messages);
  const offers = self.state.offers;
  finalize(self, self.state._tag === "Open" ? exitInterrupt2 : self.state.exit);
  for (const entry of offers) {
    resumeUnoffered(entry);
  }
  return true;
};
var take2 = /* @__PURE__ */ makePrimitive({
  op: "QueueTake",
  [evaluate](fiber) {
    const self = this[args];
    const exit = takeUnsafe(self);
    return exit !== undefined ? exit[evaluate](fiber) : andThen(awaitTake(self, () => canTake(self, 1)), take2(self));
  }
});
var takeUnsafe = (self) => {
  if (self.state._tag === "Done") {
    return self.state.exit;
  }
  if (self.messages.length > 0) {
    const message = take(self.messages);
    releaseCapacity(self);
    return exitSucceed(message);
  } else if (self.capacity <= 0 && self.state.offers.size > 0) {
    const message = takeOfferUnsafe(self.state.offers);
    releaseCapacity(self);
    return exitSucceed(message);
  }
  return;
};
var sizeUnsafe = (self) => self.state._tag === "Done" ? 0 : self.messages.length;
var exitFalse = /* @__PURE__ */ exitSucceed(false);
var exitTrue = /* @__PURE__ */ exitSucceed(true);
var exitFailDone = /* @__PURE__ */ exitFail(/* @__PURE__ */ Done());
var exitInterrupt2 = /* @__PURE__ */ exitInterrupt();
var releaseTakers = (self) => {
  if (self.state._tag === "Done" || self.state.takers.size === 0) {
    return;
  }
  for (const taker of self.state.takers) {
    if (!taker.ready())
      continue;
    self.state.takers.delete(taker);
    taker.resume(exitVoid);
    if (self.messages.length === 0) {
      break;
    }
  }
};
var scheduleReleaseTaker = (self) => {
  if (self.scheduleRunning || self.state._tag === "Done" || self.state.takers.size === 0) {
    return;
  }
  self.scheduleRunning = true;
  self.dispatcher.scheduleTask(() => {
    self.scheduleRunning = false;
    releaseTakers(self);
  }, 0);
};
var suspendTake = /* @__PURE__ */ makePrimitive({
  op: "QueueTake",
  [evaluate](fiber) {
    const effect = this[args]();
    return isExit(effect) ? effect[evaluate](fiber) : effect;
  }
});
var canTake = (self, min) => self.messages.length >= (self.state._tag === "Closing" ? 1 : Math.min(min, self.capacity || 1)) || self.capacity <= 0 && self.state._tag !== "Done" && self.state.offers.size > 0;
var awaitTake = (self, ready) => callbackNoSignal((resume) => {
  if (self.state._tag === "Done")
    return resume(self.state.exit);
  if (ready())
    return resume(exitVoid);
  const taker = {
    ready,
    resume
  };
  self.state.takers.add(taker);
  return sync(() => {
    if (self.state._tag !== "Done")
      self.state.takers.delete(taker);
  });
}, self);
var offerOrWait = (self, message) => callbackNoSignal((resume) => offerUnsafe(self, message) ? resume(exitTrue) : waitToOffer(self, {
  _tag: "Single",
  message,
  resume
}), self);
var waitToOffer = (self, entry) => {
  if (self.state._tag !== "Open")
    return resumeUnoffered(entry);
  const offers = self.state.offers;
  offers.add(entry);
  return sync(() => {
    if (self.state._tag === "Done")
      return;
    offers.delete(entry);
    if (self.state._tag === "Closing" && offers.size === 0 && self.messages.length === 0) {
      finalize(self, self.state.exit);
    }
  });
};
var resumeUnoffered = (entry) => entry._tag === "Single" ? entry.resume(exitFalse) : entry.resume(exitSucceed(entry.remaining.slice(entry.offset)));
var takeOfferUnsafe = (offers) => {
  const entry = offers.values().next().value;
  if (entry._tag === "Single") {
    offers.delete(entry);
    entry.resume(exitTrue);
    return entry.message;
  }
  const message = entry.remaining[entry.offset++];
  if (entry.offset === entry.remaining.length) {
    offers.delete(entry);
    entry.resume(exitSucceed([]));
  }
  return message;
};
var releaseCapacity = (self) => {
  if (self.state._tag === "Done") {
    return isDoneCause(self.state.exit.cause);
  } else if (self.state.offers.size === 0) {
    if (self.state._tag === "Closing" && self.messages.length === 0) {
      finalize(self, self.state.exit, true);
      return isDoneCause(self.state.exit.cause);
    }
    return false;
  }
  for (const entry of self.state.offers) {
    let n = self.capacity - self.messages.length;
    if (n <= 0)
      break;
    else if (entry._tag === "Single") {
      append(self.messages, entry.message);
      self.state.offers.delete(entry);
      entry.resume(exitTrue);
    } else {
      for (;entry.offset < entry.remaining.length; entry.offset++) {
        if (n === 0)
          return false;
        append(self.messages, entry.remaining[entry.offset]);
        n--;
      }
      self.state.offers.delete(entry);
      entry.resume(exitSucceed([]));
    }
    const state = self.state;
    if (state._tag === "Done") {
      return isDoneCause(state.exit.cause);
    }
  }
  return false;
};
var finalize = (self, exit, deferNotify = false) => {
  if (self.state._tag === "Done") {
    return;
  }
  const openState = self.state;
  self.state = {
    _tag: "Done",
    exit
  };
  if (openState.takers.size === 0 && openState.awaiters.size === 0)
    return;
  const notify = () => {
    for (const taker of openState.takers) {
      taker.resume(exit);
    }
    openState.takers.clear();
    for (const awaiter of openState.awaiters) {
      awaiter(exit);
    }
    openState.awaiters.clear();
  };
  if (deferNotify)
    self.dispatcher.scheduleTask(notify, 0);
  else
    notify();
};

// node_modules/effect/dist/Semaphore.js
var makeUnsafe5 = (permits) => new SemaphoreImpl(permits);
var firstAvailableWaiter = (self) => {
  if (self.free < self.waiterPermitsLowerBound)
    return;
  for (const waiter of self.waiters) {
    if (waiter.permits <= self.free)
      return waiter;
  }
};
var takePermits = (self, n, onAcquire, restore = identity, spanName, options) => withFiber((fiber) => {
  if (self.free >= n && firstAvailableWaiter(self) === undefined) {
    self.taken += n;
    return onAcquire(fiber);
  }
  const span = spanName === undefined ? undefined : makeSpanUnsafe(fiber, spanName, options);
  const waiter = {
    permits: n,
    resume: undefined
  };
  const remove = (exit) => {
    if (self.waiters.delete(waiter)) {
      if (self.waiters.size === 0)
        self.waiterPermitsLowerBound = Infinity;
      self.releaseUnsafe(fiber, 0);
      if (span) {
        endSpanUnsafe(span, exit, fiber.getRef(ClockRef), fiber.getRef(TracerTimingEnabled));
      }
    }
    return;
  };
  self.waiters.add(waiter);
  if (n < self.waiterPermitsLowerBound)
    self.waiterPermitsLowerBound = n;
  onExitUnsafe(fiber, remove);
  const wait = restore(callbackNoSignal((resume) => {
    if (firstAvailableWaiter(self) === waiter) {
      resume(void_);
    } else {
      waiter.resume = resume;
    }
  }, self));
  const claim = withFiber(() => {
    if (firstAvailableWaiter(self) !== waiter)
      return loop;
    self.taken += n;
    const acquired = onAcquire(fiber);
    remove(exitVoid);
    return acquired;
  });
  const loop = flatMap2(wait, () => claim);
  return loop;
});
var TypeId11 = "~effect/Semaphore";
var withPermitsImpl = (self, n, spanName, options) => (effect) => uninterruptibleMask((restore) => takePermits(self, n, (fiber) => {
  onExitUnsafe(fiber, () => {
    self.releaseUnsafe(fiber, n);
    return;
  });
  return restore(effect);
}, restore, spanName, options));

class SemaphoreImpl {
  [TypeId11] = TypeId11;
  waiters = /* @__PURE__ */ new Set;
  waiterPermitsLowerBound = Infinity;
  taken = 0;
  permits;
  constructor(permits) {
    this.permits = permits;
  }
  get free() {
    return this.permits - this.taken;
  }
  take(n) {
    return takePermits(this, n, () => succeed3(n));
  }
  takeScoped(n) {
    return uninterruptibleMask((restore) => flatMap2(scope, (scope) => takePermits(this, n, () => scopeAddFinalizer(scope, this.release(n)), restore)));
  }
  takeIfAvailable(n) {
    return suspend(() => {
      if (this.free < n)
        return succeed3(false);
      this.taken += n;
      return succeed3(true);
    });
  }
  releaseUnsafe(fiber, n) {
    this.taken -= n;
    if (this.waiters.size > 0) {
      fiber.currentDispatcher.scheduleTask(() => {
        let remaining = this.free;
        const woken = [];
        for (const waiter of this.waiters) {
          if (remaining < this.waiterPermitsLowerBound)
            break;
          if (waiter.permits > remaining)
            continue;
          remaining -= waiter.permits;
          woken.push(waiter);
        }
        for (const waiter of woken) {
          if (!this.waiters.has(waiter))
            continue;
          const resume = waiter.resume;
          waiter.resume = undefined;
          resume?.(void_);
        }
      }, 0);
    }
    return this.free;
  }
  resize(permits) {
    return withFiber((fiber) => {
      this.permits = permits;
      if (this.free < 0)
        return void_;
      this.releaseUnsafe(fiber, 0);
      return void_;
    });
  }
  release(n) {
    return withFiber((fiber) => succeed3(this.releaseUnsafe(fiber, n)));
  }
  get releaseAll() {
    return withFiber((fiber) => succeed3(this.releaseUnsafe(fiber, this.taken)));
  }
  withPermits(n) {
    return withPermitsImpl(this, n);
  }
  withPermit = /* @__PURE__ */ this.withPermits(1);
  withPermitsIfAvailable(n) {
    return (self) => uninterruptibleMask((restore) => {
      if (this.free < n)
        return succeedNone;
      this.taken += n;
      return onExitPrimitive(restore(asSome(self)), () => {
        this.releaseUnsafe(getCurrentFiber(), n);
        return;
      }, true);
    });
  }
}

// node_modules/effect/dist/internal/base64.js
var decodeNative = (str, decodedLength, options) => {
  if (str.length < 128)
    return;
  const NativeUint8Array = Uint8Array;
  if (typeof NativeUint8Array.fromBase64 !== "function") {
    const Buffer2 = getBuffer();
    if (Buffer2 === undefined)
      return;
    const encoding = options?.alphabet ?? "base64";
    const bytes = new Uint8Array(decodedLength);
    const buffer = Buffer2.from(bytes.buffer);
    const canonical = options !== undefined && str.endsWith("=") ? str.slice(0, str.indexOf("=")) : str;
    return buffer.write(str, encoding) === decodedLength && buffer.toString(encoding) === canonical ? bytes : null;
  }
  try {
    const bytes = NativeUint8Array.fromBase64(str, options);
    return bytes.length === decodedLength ? bytes : null;
  } catch {
    return null;
  }
};
var typedArrayPrototype = /* @__PURE__ */ Object.getPrototypeOf(Uint8Array.prototype);
var typedArrayBuffer = Object.getOwnPropertyDescriptor(typedArrayPrototype, "buffer").get;
var typedArrayByteOffset = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteOffset").get;
var typedArrayByteLength = Object.getOwnPropertyDescriptor(typedArrayPrototype, "byteLength").get;
var getBuffer = () => {
  const global = globalThis;
  return typeof global.process?.versions?.node === "string" && typeof global.Buffer === "function" ? global.Buffer : undefined;
};
var encodeBuffer = (bytes, encoding) => {
  const Buffer2 = getBuffer();
  if (Buffer2 === undefined)
    return;
  const byteLength = typedArrayByteLength.call(bytes);
  if (byteLength < 32)
    return;
  return Buffer2.from(typedArrayBuffer.call(bytes), typedArrayByteOffset.call(bytes), byteLength).toString(encoding);
};
var stripCrlf = (str) => str.indexOf(`
`) === -1 && str.indexOf("\r") === -1 ? str : str.replace(/[\n\r]/g, "");

// node_modules/effect/dist/encoding/Base64Url.js
var encode = (input) => encodeBytes(toBytes2(input), false);
var encoder = /* @__PURE__ */ new TextEncoder;
var toBytes2 = (input) => typeof input === "string" ? encoder.encode(input) : input;
var unpaddedOptions = {
  alphabet: "base64url",
  omitPadding: true
};
var paddedOptions = {
  alphabet: "base64url",
  omitPadding: false
};
var encodeBytes = (bytes, pad) => {
  const length = bytes.length;
  const toBase64 = Uint8Array.prototype.toBase64;
  if (length >= 32) {
    if (typeof toBase64 === "function")
      return toBase64.call(bytes, pad ? paddedOptions : unpaddedOptions);
    const encoded = encodeBuffer(bytes, "base64url");
    if (encoded !== undefined)
      return pad ? encoded + padding[encoded.length & 3] : encoded;
  }
  return length < 128 ? encodeShort(bytes, pad) : encodeLong(bytes, pad);
};
var encodeShort = (bytes, pad) => {
  const length = bytes.length;
  let result = "";
  let i;
  for (i = 2;i < length; i += 3) {
    result += alphabet[bytes[i - 2] >> 2];
    result += alphabet[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result += alphabet[(bytes[i - 1] & 15) << 2 | bytes[i] >> 6];
    result += alphabet[bytes[i] & 63];
  }
  if (i === length + 1) {
    result += alphabet[bytes[i - 2] >> 2];
    result += alphabet[(bytes[i - 2] & 3) << 4];
    if (pad)
      result += "==";
  }
  if (i === length) {
    result += alphabet[bytes[i - 2] >> 2];
    result += alphabet[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result += alphabet[(bytes[i - 1] & 15) << 2];
    if (pad)
      result += "=";
  }
  return result;
};
var encodeLong = (bytes, pad) => {
  const length = bytes.length;
  const rest = length % 3;
  const result = new Uint8Array((length - rest) / 3 * 4 + (rest === 0 ? 0 : pad ? 4 : rest + 1));
  let i;
  let j = 0;
  for (i = 2;i < length; i += 3, j += 4) {
    result[j] = alphabetCodes[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result[j + 2] = alphabetCodes[(bytes[i - 1] & 15) << 2 | bytes[i] >> 6];
    result[j + 3] = alphabetCodes[bytes[i] & 63];
  }
  if (i === length + 1) {
    result[j] = alphabetCodes[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes[(bytes[i - 2] & 3) << 4];
    if (pad) {
      result[j + 2] = paddingCode;
      result[j + 3] = paddingCode;
    }
  }
  if (i === length) {
    result[j] = alphabetCodes[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result[j + 2] = alphabetCodes[(bytes[i - 1] & 15) << 2];
    if (pad)
      result[j + 3] = paddingCode;
  }
  return decoder.decode(result);
};
var alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
var alphabetCodes = /* @__PURE__ */ encoder.encode(alphabet);
var paddingCode = 61;
var padding = ["", "", "==", "="];
var codes = /* @__PURE__ */ new Uint8Array(128);
for (let i = 0;i < alphabet.length; i++)
  codes[/* @__PURE__ */ alphabet.charCodeAt(i)] = i;
var decoder = /* @__PURE__ */ new TextDecoder("utf-8", {
  ignoreBOM: true
});

// node_modules/effect/dist/encoding/Base64.js
var encode2 = (input) => encodeBytes2(typeof input === "string" ? encoder2.encode(input) : input);
var decode = (str) => {
  const stripped = stripCrlf(str);
  const length = stripped.length;
  if (length % 4 !== 0) {
    return fail2(new EncodingError({
      kind: "Decode",
      module: "Base64",
      input: stripped,
      message: `Length must be a multiple of 4, but is ${length}`
    }));
  }
  const index = stripped.indexOf("=");
  if (index !== -1 && (index < length - 2 || index === length - 2 && stripped[length - 1] !== "=")) {
    return fail2(new EncodingError({
      kind: "Decode",
      module: "Base64",
      input: stripped,
      message: "Found a '=' character, but it is not at the end"
    }));
  }
  const missingOctets = stripped.endsWith("==") ? 2 : stripped.endsWith("=") ? 1 : 0;
  const decodedLength = 3 * (length / 4) - missingOctets;
  const native = decodeNative(stripped, decodedLength, undefined);
  if (native)
    return succeed2(native);
  if (native === null) {
    const invalid = invalidCharacter.exec(stripped);
    if (invalid !== null) {
      return fail2(new EncodingError({
        kind: "Decode",
        module: "Base64",
        input: stripped,
        message: `Invalid character ${invalid[0]}`
      }));
    }
  }
  try {
    const result = new Uint8Array(decodedLength);
    for (let i = 0, j = 0;i < length; i += 4, j += 3) {
      const buffer = getCode(stripped.charCodeAt(i)) << 18 | getCode(stripped.charCodeAt(i + 1)) << 12 | getCode(stripped.charCodeAt(i + 2)) << 6 | getCode(stripped.charCodeAt(i + 3));
      result[j] = buffer >> 16;
      result[j + 1] = buffer >> 8 & 255;
      result[j + 2] = buffer & 255;
    }
    return succeed2(result);
  } catch (cause) {
    return fail2(new EncodingError({
      kind: "Decode",
      module: "Base64",
      input: stripped,
      message: cause instanceof Error ? cause.message : "Invalid input"
    }));
  }
};
var encodeBytes2 = (bytes) => {
  const length = bytes.length;
  const toBase64 = Uint8Array.prototype.toBase64;
  if (length >= 32) {
    if (typeof toBase64 === "function")
      return toBase64.call(bytes);
    const encoded = encodeBuffer(bytes, "base64");
    if (encoded !== undefined)
      return encoded;
  }
  return length < 128 ? encodeShort2(bytes) : encodeLong2(bytes);
};
var encodeShort2 = (bytes) => {
  const length = bytes.length;
  let result = "";
  let i;
  for (i = 2;i < length; i += 3) {
    result += alphabet2[bytes[i - 2] >> 2];
    result += alphabet2[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result += alphabet2[(bytes[i - 1] & 15) << 2 | bytes[i] >> 6];
    result += alphabet2[bytes[i] & 63];
  }
  if (i === length + 1) {
    result += alphabet2[bytes[i - 2] >> 2];
    result += alphabet2[(bytes[i - 2] & 3) << 4];
    result += "==";
  }
  if (i === length) {
    result += alphabet2[bytes[i - 2] >> 2];
    result += alphabet2[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result += alphabet2[(bytes[i - 1] & 15) << 2];
    result += "=";
  }
  return result;
};
var encodeLong2 = (bytes) => {
  const length = bytes.length;
  const result = new Uint8Array(Math.ceil(length / 3) * 4);
  let i;
  let j = 0;
  for (i = 2;i < length; i += 3, j += 4) {
    result[j] = alphabetCodes2[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes2[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result[j + 2] = alphabetCodes2[(bytes[i - 1] & 15) << 2 | bytes[i] >> 6];
    result[j + 3] = alphabetCodes2[bytes[i] & 63];
  }
  if (i === length + 1) {
    result[j] = alphabetCodes2[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes2[(bytes[i - 2] & 3) << 4];
    result[j + 2] = paddingCode2;
    result[j + 3] = paddingCode2;
  }
  if (i === length) {
    result[j] = alphabetCodes2[bytes[i - 2] >> 2];
    result[j + 1] = alphabetCodes2[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
    result[j + 2] = alphabetCodes2[(bytes[i - 1] & 15) << 2];
    result[j + 3] = paddingCode2;
  }
  return decoder2.decode(result);
};
var encoder2 = /* @__PURE__ */ new TextEncoder;
var decoder2 = /* @__PURE__ */ new TextDecoder("utf-8", {
  ignoreBOM: true
});
var alphabet2 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
var alphabetCodes2 = /* @__PURE__ */ encoder2.encode(alphabet2);
var paddingCode2 = 61;
var invalidCharacter = /[^A-Za-z0-9+/=]/;
var codes2 = /* @__PURE__ */ new Uint8Array(123).fill(255);
for (let i = 0;i < alphabet2.length; i++)
  codes2[/* @__PURE__ */ alphabet2.charCodeAt(i)] = i;
codes2[61] = 0;
var getCode = (charCode) => {
  if (charCode >= codes2.length || codes2[charCode] === 255) {
    throw new TypeError(`Invalid character ${String.fromCharCode(charCode)}`);
  }
  return codes2[charCode];
};

// node_modules/effect/dist/DateTime.js
var isDateTime2 = isDateTime;
var isUtc2 = isUtc;
var makeUnsafe6 = makeUnsafe4;
var make11 = make7;
var toUtc2 = toUtc;
var toEpochMillis2 = toEpochMillis;
var formatIso2 = formatIso;

// node_modules/effect/dist/http/Cookies.js
var TypeId12 = "~effect/http/Cookies";
var CookieTypeId = "~effect/http/Cookies/Cookie";
var Proto3 = {
  [TypeId12]: TypeId12,
  ...BaseProto,
  toJSON() {
    return {
      _id: "effect/Cookies",
      cookies: this.cookies.map((cookie) => cookie.toJSON())
    };
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var make12 = (cookies) => {
  const self = Object.create(Proto3);
  self.cookies = cookies;
  return self;
};
var fromIterable3 = (cookies) => setAllCookie(empty4, cookies);
var fromSetCookie = (headers) => {
  const arrayHeaders = typeof headers === "string" ? [headers] : headers;
  const cookies = [];
  for (const header of arrayHeaders) {
    const cookie = parseSetCookie(header.trim());
    if (cookie) {
      cookies.push(cookie);
    }
  }
  return fromIterable3(cookies);
};
var cookieDomain = (cookie) => cookie.options?.domain?.replace(/^\./, "").toLowerCase() || undefined;
function parseSetCookie(header) {
  const parts = header.split(";").map((_) => _.trim()).filter((_) => _ !== "");
  if (parts.length === 0) {
    return;
  }
  const firstEqual = parts[0].indexOf("=");
  if (firstEqual === -1) {
    return;
  }
  const name = parts[0].slice(0, firstEqual).replace(cookieWhitespaceRegExp, "");
  if (!cookieNameRegExp.test(name)) {
    return;
  }
  const valueEncoded = parts[0].slice(firstEqual + 1).replace(cookieWhitespaceRegExp, "");
  const value = tryDecodeURIComponent(valueEncoded);
  if (parts.length === 1) {
    return Object.assign(Object.create(CookieProto), {
      name,
      value,
      valueEncoded
    });
  }
  const options = {};
  for (let i = 1;i < parts.length; i++) {
    const part = parts[i];
    const equalIndex = part.indexOf("=");
    const key = equalIndex === -1 ? part : part.slice(0, equalIndex).trim();
    const value = equalIndex === -1 ? undefined : part.slice(equalIndex + 1).trim();
    switch (key.toLowerCase()) {
      case "domain": {
        if (value === undefined) {
          break;
        }
        const domain = value.trim().replace(/^\./, "");
        if (domain) {
          options.domain = domain;
        }
        break;
      }
      case "expires": {
        if (value === undefined) {
          break;
        }
        const date = new Date(value);
        if (!isNaN(date.getTime())) {
          options.expires = date;
        }
        break;
      }
      case "max-age": {
        if (value === undefined || !maxAgeRegExp.test(value)) {
          break;
        }
        options.maxAge = seconds(parseInt(value, 10));
        break;
      }
      case "path": {
        if (value === undefined) {
          break;
        }
        if (value[0] === "/") {
          options.path = value;
        }
        break;
      }
      case "priority": {
        if (value === undefined) {
          break;
        }
        switch (value.toLowerCase()) {
          case "low":
            options.priority = "low";
            break;
          case "medium":
            options.priority = "medium";
            break;
          case "high":
            options.priority = "high";
            break;
        }
        break;
      }
      case "httponly": {
        options.httpOnly = true;
        break;
      }
      case "secure": {
        options.secure = true;
        break;
      }
      case "partitioned": {
        options.partitioned = true;
        break;
      }
      case "samesite": {
        if (value === undefined) {
          break;
        }
        switch (value.toLowerCase()) {
          case "lax":
            options.sameSite = "lax";
            break;
          case "strict":
            options.sameSite = "strict";
            break;
          case "none":
            options.sameSite = "none";
            break;
        }
        break;
      }
    }
  }
  return Object.assign(Object.create(CookieProto), {
    name,
    value,
    valueEncoded,
    options: Object.keys(options).length > 0 ? options : undefined
  });
}
var empty4 = /* @__PURE__ */ make12([]);
var cookieNameRegExp = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
var cookieWhitespaceRegExp = /^[\t ]+|[\t ]+$/g;
var maxAgeRegExp = /^-?[0-9]+$/;
var CookieProto = {
  [CookieTypeId]: CookieTypeId,
  ...BaseProto,
  toJSON() {
    return {
      _id: "effect/Cookies/Cookie",
      name: this.name,
      value: this.value,
      options: this.options
    };
  }
};
var setAllCookie = /* @__PURE__ */ dual(2, (self, cookies) => {
  const result = self.cookies.slice();
  for (const cookie of cookies) {
    const domain = cookieDomain(cookie);
    const path = cookie.options?.path;
    const index = result.findIndex((existing) => existing.name === cookie.name && existing.options?.path === path && cookieDomain(existing) === domain);
    if (index !== -1)
      result.splice(index, 1);
    result.push(cookie);
  }
  return make12(result);
});
var tryDecodeURIComponent = (str) => {
  try {
    return decodeURIComponent(str);
  } catch (_) {
    return str;
  }
};

// node_modules/effect/dist/internal/redacted.js
var redactedRegistry = /* @__PURE__ */ new WeakMap;
var value = (self) => {
  if (redactedRegistry.has(self)) {
    return redactedRegistry.get(self);
  } else {
    throw new Error("Unable to get redacted value" + (self.label ? ` with label: "${self.label}"` : ""));
  }
};
var stringOrRedacted = (val) => typeof val === "string" ? val : value(val);

// node_modules/effect/dist/Redacted.js
var TypeId13 = "~effect/Redacted";
var isRedacted = (u) => hasProperty2(u, TypeId13);
var make13 = (value, options) => {
  const self = Object.create(Proto4);
  if (options?.label) {
    self.label = options.label;
  }
  redactedRegistry.set(self, value);
  return self;
};
var Proto4 = {
  [TypeId13]: {
    _A: (_) => _
  },
  label: undefined,
  ...PipeInspectableProto,
  toJSON() {
    return this.toString();
  },
  toString() {
    return `<redacted${isString(this.label) ? ":" + this.label : ""}>`;
  },
  [symbol]() {
    return hash(redactedRegistry.get(this));
  },
  [symbol2](that) {
    return isRedacted(that) && equals(redactedRegistry.get(this), redactedRegistry.get(that));
  }
};
var value2 = value;
var makeEquivalence4 = (isEquivalent) => make((x, y) => isEquivalent(value2(x), value2(y)));

// node_modules/effect/dist/http/Headers.js
var TypeId14 = /* @__PURE__ */ Symbol.for("~effect/http/Headers");
var Proto5 = /* @__PURE__ */ Object.defineProperties(/* @__PURE__ */ Object.create(null), {
  [TypeId14]: {
    value: TypeId14
  },
  [symbolRedactable]: {
    value(context) {
      return redact2(this, get(context, CurrentRedactedNames));
    }
  },
  toJSON: {
    value() {
      return redact(this);
    }
  },
  [symbol2]: {
    value(that) {
      return Equivalence3(this, that);
    }
  },
  [symbol]: {
    value() {
      return structure(this);
    }
  },
  toString: {
    value: BaseProto.toString
  },
  [NodeInspectSymbol]: {
    value: BaseProto[NodeInspectSymbol]
  }
});
var make14 = (input) => Object.assign(Object.create(Proto5), input);
var Equivalence3 = /* @__PURE__ */ makeEquivalence2(/* @__PURE__ */ strictEqual());
var empty5 = /* @__PURE__ */ Object.create(Proto5);
var fromInput = (input) => {
  if (input === undefined) {
    return empty5;
  } else if (Symbol.iterator in input) {
    const out = Object.create(Proto5);
    for (const [k, v] of input) {
      const key = k.toLowerCase();
      out[key] = key in out ? `${out[key]}, ${v}` : v;
    }
    return out;
  }
  const out = Object.create(Proto5);
  for (const [k, v] of Object.entries(input)) {
    if (Array.isArray(v)) {
      out[k.toLowerCase()] = v.join(", ");
    } else if (v !== undefined) {
      out[k.toLowerCase()] = v;
    }
  }
  return out;
};
var fromRecordUnsafe = (input) => Object.setPrototypeOf(input, Proto5);
var set2 = /* @__PURE__ */ dual(3, (self, key, value) => {
  const out = make14(self);
  out[key.toLowerCase()] = value;
  return out;
});
var setAll = /* @__PURE__ */ dual(2, (self, headers) => make14({
  ...self,
  ...fromInput(headers)
}));
var merge2 = /* @__PURE__ */ dual(2, (self, headers) => {
  const out = make14(self);
  Object.assign(out, headers);
  return out;
});
var remove2 = /* @__PURE__ */ dual(2, (self, key) => {
  const out = make14(self);
  delete out[key.toLowerCase()];
  return out;
});
var removeMany = /* @__PURE__ */ dual(2, (self, keys) => {
  const out = make14(self);
  for (const key of keys) {
    delete out[key.toLowerCase()];
  }
  return out;
});
var redact2 = /* @__PURE__ */ dual(2, (self, key) => {
  const out = {
    ...self
  };
  const modify = (key) => {
    if (typeof key === "string") {
      const k = key.toLowerCase();
      if (k in self) {
        out[k] = make13(self[k]);
      }
    } else {
      for (const name in self) {
        if (name.search(key) !== -1) {
          out[name] = make13(self[name]);
        }
      }
    }
  };
  if (Array.isArray(key)) {
    for (let i = 0;i < key.length; i++) {
      modify(key[i]);
    }
  } else {
    modify(key);
  }
  return out;
});
var isRedactedName = (name, patterns) => {
  for (let i = 0;i < patterns.length; i++) {
    const pattern = patterns[i];
    if (typeof pattern === "string" ? equalsIgnoreCase(pattern, name) : name.search(pattern) !== -1) {
      return true;
    }
  }
  return false;
};
var equalsIgnoreCase = (a, b) => {
  const length = Math.min(a.length, b.length);
  for (let i = 0;i < length; i++) {
    const x = a.charCodeAt(i);
    const y = b.charCodeAt(i);
    if (x !== y) {
      if ((x | y) > 127)
        return a.toLowerCase() === b.toLowerCase();
      const lower = x | 32;
      if (lower !== (y | 32) || lower < 97 || lower > 122)
        return false;
    }
  }
  return a.length === b.length;
};
var CurrentRedactedNames = /* @__PURE__ */ Reference("effect/Headers/CurrentRedactedNames", {
  defaultValue: () => ["authorization", "cookie", "set-cookie", "x-api-key"]
});

// node_modules/effect/dist/http/internal/urlParams.js
var unwrap = (value) => typeof value === "string" ? value : value2(value);
var stripSearchAndHash = (url) => {
  const queryIndex = url.indexOf("?");
  const hashIndex = url.indexOf("#");
  if (queryIndex === -1) {
    return hashIndex === -1 ? url : url.slice(0, hashIndex);
  }
  if (hashIndex === -1) {
    return url.slice(0, queryIndex);
  }
  return url.slice(0, Math.min(queryIndex, hashIndex));
};
var bodyDecoder = /* @__PURE__ */ new TextDecoder("utf-8", {
  ignoreBOM: true
});
var fromBody = (bytes) => new URLSearchParams(bodyDecoder.decode(bytes).replace(/^\?/, "%3F"));

// node_modules/effect/dist/http/UrlParams.js
var TypeId15 = "~effect/http/UrlParams";
var isUrlParams = (u) => hasProperty2(u, TypeId15);
var Proto6 = {
  ...PipeInspectableProto,
  [TypeId15]: TypeId15,
  [Symbol.iterator]() {
    return this.params[Symbol.iterator]();
  },
  [symbolRedactable](context) {
    return {
      _id: "UrlParams",
      params: Object.fromEntries(redact3(this, get(context, CurrentRedactedNames2)))
    };
  },
  toJSON() {
    return redact(this);
  },
  [symbol2](that) {
    return Equivalence4(this, that);
  },
  [symbol]() {
    return array(this.params.flat());
  }
};
var make15 = (params) => {
  const self = Object.create(Proto6);
  self.params = params;
  return self;
};
var fromInput2 = (input) => {
  if (isUrlParams(input)) {
    return input;
  }
  const parsed = fromInputNested(input);
  const out = [];
  for (let i = 0;i < parsed.length; i++) {
    if (Array.isArray(parsed[i][0])) {
      const [keys, value] = parsed[i];
      out.push([`${keys[0]}[${keys.slice(1).join("][")}]`, value]);
    } else {
      out.push(parsed[i]);
    }
  }
  return make15(out);
};
var fromInputNested = (input) => {
  const entries = typeof input[Symbol.iterator] === "function" ? fromIterable(input) : Object.entries(input);
  const out = [];
  for (const [key, value] of entries) {
    if (Array.isArray(value)) {
      for (let i = 0;i < value.length; i++) {
        if (value[i] !== undefined) {
          out.push([key, coerce(value[i])]);
        }
      }
    } else if (value !== null && typeof value === "object" && !isRedacted(value)) {
      const nested = fromInputNested(value);
      for (const [k, v] of nested) {
        out.push([[key, ...typeof k === "string" ? [k] : k], v]);
      }
    } else if (value !== undefined) {
      out.push([key, coerce(value)]);
    }
  }
  return out;
};
var coerce = (value) => isRedacted(value) ? value : String(value);
var Equivalence4 = /* @__PURE__ */ make((a, b) => arrayEquivalence(a.params, b.params));
var arrayEquivalence = /* @__PURE__ */ makeEquivalence3(/* @__PURE__ */ makeEquivalence([/* @__PURE__ */ strictEqual(), /* @__PURE__ */ asEquivalence()]));
var empty6 = /* @__PURE__ */ make15([]);
var setAll2 = /* @__PURE__ */ dual(2, (self, input) => {
  const params = fromInput2(input).params.slice();
  const keys = new Set;
  for (let i = 0;i < params.length; i++) {
    keys.add(params[i][0]);
  }
  for (let i = 0;i < self.params.length; i++) {
    if (keys.has(self.params[i][0]))
      continue;
    params.push(self.params[i]);
  }
  return make15(params);
});
var redact3 = /* @__PURE__ */ dual(2, (self, key) => {
  const patterns = Array.isArray(key) ? key : [key];
  return self.params.map(([name, value]) => [name, typeof value === "string" && isRedactedName2(name, patterns) ? make13(value) : value]);
});
var isRedactedName2 = isRedactedName;
var redactUrl = (url, redactedNames = currentRedactedNames()) => {
  if (url.includes("@"))
    url = redactUserinfo(url);
  const queryStart = url.indexOf("?");
  if (queryStart === -1 || redactedNames.length === 0)
    return url;
  const hashStart = url.indexOf("#");
  if (hashStart !== -1 && hashStart < queryStart)
    return url;
  const queryEnd = hashStart === -1 ? url.length : hashStart;
  return url.slice(0, queryStart + 1) + redactQuery(url.slice(queryStart + 1, queryEnd), redactedNames) + url.slice(queryEnd);
};
var authorityStart = /^(?:(https?|ftp|wss?):[/\\]*|[a-z][a-z\d+.-]*:\/\/|[/\\]{2,})/i;
var specialAuthorityEnd = /[/\\?#]/;
var authorityEnd = /[/?#]/;
var redactUserinfo = (url) => {
  let normalized = "";
  const offsets = [];
  for (let i = 0;i < url.length; i++) {
    const code = url.charCodeAt(i);
    if (code === 9 || code === 10 || code === 13 || normalized === "" && code <= 32)
      continue;
    normalized += url[i];
    offsets.push(i);
  }
  const authority = authorityStart.exec(normalized);
  if (authority === null)
    return url;
  const start = authority[0].length;
  const special = authority[1] !== undefined || !authority[0].includes(":");
  const rest = normalized.slice(start);
  const end = rest.search(special ? specialAuthorityEnd : authorityEnd);
  const userinfoEnd = (end === -1 ? rest : rest.slice(0, end)).lastIndexOf("@");
  return userinfoEnd === -1 ? url : url.slice(0, offsets[start]) + "REDACTED:REDACTED" + url.slice(offsets[start + userinfoEnd]);
};
var redactQuery = (query, redactedNames) => query.split("&").map((part) => {
  const index = part.indexOf("=");
  return index !== -1 && isRedactedName2(decodeQueryKey(part.slice(0, index)), redactedNames) ? part.slice(0, index + 1) + "REDACTED" : part;
}).join("&");
var decodeQueryKey = (key) => {
  if (!key.includes("%") && !key.includes("+"))
    return key;
  try {
    return decodeURIComponent(key.replace(/\+/g, " "));
  } catch {
    return key;
  }
};
var currentRedactedNames = () => get(globalThis[currentFiberTypeId]?.context ?? empty(), CurrentRedactedNames2);
var CurrentRedactedNames2 = /* @__PURE__ */ Reference("effect/http/UrlParams/CurrentRedactedNames", {
  defaultValue: () => ["X-Amz-Signature", "X-Amz-Credential", "X-Amz-Security-Token", "AWSAccessKeyId", "Signature", "sig", "X-Goog-Signature"]
});

// node_modules/effect/dist/internal/schema/annotations.js
function resolve(ast) {
  return ast.checks ? ast.checks[ast.checks.length - 1].annotations : ast.annotations;
}
function resolveAt(key) {
  return (ast) => resolve(ast)?.[key];
}
var STRUCTURAL_ANNOTATION_KEY = "~structural";
var IDENTIFIER_FALLBACK_KEY = "~identifier";
var SENTINELS_ANNOTATION_KEY = "~sentinels";
var CONSTRUCTOR_ANNOTATION_KEY = "~constructor";
var jsonSchemaAnnotationKeys = ["title", "description", "default", "examples", "readOnly", "writeOnly", "format", "contentEncoding", "contentMediaType", "contentSchema"];
var resolveIdentifier = /* @__PURE__ */ resolveAt("identifier");
var resolveIdentifierFallback = /* @__PURE__ */ resolveAt(IDENTIFIER_FALLBACK_KEY);
var getExpected = /* @__PURE__ */ memoize((ast) => {
  const identifier = resolve(ast)?.identifier;
  if (typeof identifier === "string")
    return identifier;
  return ast.getExpected(getExpected);
});
var annotationExcludedKeys = /* @__PURE__ */ new Set([SENTINELS_ANNOTATION_KEY, STRUCTURAL_ANNOTATION_KEY, "representation", "arbitraryConstraint", "toJsonSchema", "toCode", "toEquivalence", "toFormatter", "toCodec", "toCodecJson", "toCodecStringTree", "toCodecIso", "toCodecArbitrary"]);

// node_modules/effect/dist/internal/schema/parser.js
var missing = /* @__PURE__ */ Symbol.for("effect/schema/parser/missing");
var succeed6 = succeed4;
var missingExit = /* @__PURE__ */ succeed6(missing);
var sameExit = /* @__PURE__ */ Object.assign(/* @__PURE__ */ succeed6(missing), {
  [missing]: true
});
var isSameExit = (result) => result[missing] === true;
var toOption = (value) => value === missing ? none2() : some2(value);
var fromOptionExit = (option) => option._tag === "None" ? missingExit : succeed6(option.value);

// node_modules/effect/dist/SchemaIssue.js
var TypeId16 = "~effect/SchemaIssue/Issue";
function isIssue(u) {
  return hasProperty2(u, TypeId16) && u[TypeId16] === TypeId16;
}
function hasInput(issue) {
  return Object.hasOwn(issue, "input");
}

class IssueNodeImpl {
  [TypeId16] = TypeId16;
  constructor(input, options) {
    if (options?.reportInput === true && input !== missing) {
      this.input = input;
    }
  }
}
var Filter = class extends IssueNodeImpl {
  _tag = "Filter";
  filter;
  issue;
  constructor(filter, issue, input, options) {
    super(input, options);
    this.filter = filter;
    this.issue = issue;
  }
};
var Encoding = class extends IssueNodeImpl {
  _tag = "Encoding";
  ast;
  issue;
  constructor(ast, issue, input, options) {
    super(input, options);
    this.ast = ast;
    this.issue = issue;
  }
};
var Pointer = class extends IssueNodeImpl {
  _tag = "Pointer";
  path;
  issue;
  constructor(path, issue) {
    super();
    this.path = path;
    this.issue = issue;
  }
};
var MissingKey = class extends IssueNodeImpl {
  _tag = "MissingKey";
  annotations;
  constructor(annotations) {
    super();
    this.annotations = annotations;
  }
};
var UnexpectedKey = class extends IssueNodeImpl {
  _tag = "UnexpectedKey";
  ast;
  constructor(ast, input, options) {
    super(input, options);
    this.ast = ast;
  }
};
var Composite = class extends IssueNodeImpl {
  _tag = "Composite";
  ast;
  issues;
  constructor(ast, issues, input, options) {
    super(input, options);
    this.ast = ast;
    this.issues = issues;
  }
};
var InvalidType = class extends IssueNodeImpl {
  _tag = "InvalidType";
  ast;
  constructor(ast, input, options) {
    super(input, options);
    this.ast = ast;
  }
};
var InvalidValue = class extends IssueNodeImpl {
  _tag = "InvalidValue";
  annotations;
  constructor(annotations, input, options) {
    super(input, options);
    this.annotations = annotations;
  }
};
var Forbidden = class extends IssueNodeImpl {
  _tag = "Forbidden";
  annotations;
  constructor(annotations, input, options) {
    super(input, options);
    this.annotations = annotations;
  }
};
var AnyOf = class extends IssueNodeImpl {
  _tag = "AnyOf";
  ast;
  issues;
  constructor(ast, issues, input, options) {
    super(input, options);
    this.ast = ast;
    this.issues = issues;
  }
};
var OneOf = class extends IssueNodeImpl {
  _tag = "OneOf";
  ast;
  successes;
  constructor(ast, successes, input, options) {
    super(input, options);
    this.ast = ast;
    this.successes = successes;
  }
};
function makeFilterIssue(entry, input, options) {
  if (isIssue(entry)) {
    return entry;
  }
  if (typeof entry === "string") {
    return new InvalidValue({
      message: entry
    }, input, options);
  }
  const inner = typeof entry.issue === "string" ? new InvalidValue({
    message: entry.issue
  }, input, options) : entry.issue;
  return new Pointer(entry.path, inner);
}
function makeSingle(out, input, options) {
  if (out === undefined) {
    return;
  }
  if (typeof out === "boolean") {
    return out ? undefined : new InvalidValue(undefined, input, options);
  }
  return makeFilterIssue(out, input, options);
}
function normalizeFilterOutput(ast, out, input, options) {
  if (Array.isArray(out)) {
    if (!isReadonlyArrayNonEmpty(out)) {
      return;
    }
    return out.length === 1 ? makeFilterIssue(out[0], input, options) : new Composite(ast, map(out, (entry) => makeFilterIssue(entry, input, options)), input, options);
  }
  return makeSingle(out, input, options);
}
var defaultLeafHook = (issue) => {
  const message = findMessage(issue);
  if (message !== undefined)
    return message;
  switch (issue._tag) {
    case "InvalidType":
      return getExpectedMessage(getExpected(issue.ast), issue);
    case "InvalidValue": {
      const expected = findExpected(issue);
      if (expected !== undefined)
        return getExpectedMessage(expected, issue);
      const input = formatInput(issue);
      return input === undefined ? "Expected a valid value" : `Invalid data ${input}`;
    }
    case "MissingKey":
      return "Missing key";
    case "UnexpectedKey": {
      const input = formatInput(issue);
      return input === undefined ? "Expected no excess property" : `Unexpected key with value ${input}`;
    }
    case "Forbidden":
      return "Forbidden operation";
    case "OneOf": {
      const input = formatInput(issue);
      return input === undefined ? "Expected exactly one member to match" : `Expected exactly one member to match the input ${input}`;
    }
  }
};
var defaultCheckHook = (issue) => findMessage(issue) ?? findMessage(issue.issue);
function formatInput(issue) {
  return hasInput(issue) ? format(issue.input) : undefined;
}
function findExpected(issue) {
  const expected = issue.annotations?.expected;
  return typeof expected === "string" ? expected : undefined;
}
function getExpectedMessage(expected, issue) {
  const input = formatInput(issue);
  return input === undefined ? `Expected ${expected}` : `Expected ${expected}, got ${input}`;
}
function getFilterMessage(issue, checkHook) {
  const message = checkHook(issue);
  if (message !== undefined || issue.issue._tag !== "InvalidValue")
    return message;
  const expected = findExpected(issue.issue);
  return expected === undefined ? getExpectedMessage(formatCheck(issue.filter), issue) : getExpectedMessage(expected, issue.issue);
}
function formatCheck(check) {
  const expected = check.annotations?.expected;
  if (typeof expected === "string")
    return expected;
  switch (check._tag) {
    case "Filter":
      return "<filter>";
    case "FilterGroup":
      return check.checks.map((check) => formatCheck(check)).join(" & ");
  }
}
function makeFormatterDefault() {
  return (issue) => formatIssue(issue, "");
}
var defaultFormatter = /* @__PURE__ */ makeFormatterDefault();
function formatIssue(issue, path, messageOverride) {
  let message;
  switch (issue._tag) {
    case "Filter":
      return formatIssue(issue.issue, path, messageOverride ?? getFilterMessage(issue, defaultCheckHook));
    case "Encoding":
      return formatIssue(issue.issue, path, messageOverride);
    case "Pointer":
      return formatIssue(issue.issue, path + formatPath(issue.path), messageOverride);
    case "Composite":
    case "AnyOf": {
      if (issue._tag === "Composite" || issue.issues.length > 0) {
        return issue.issues.map((issue) => formatIssue(issue, path, messageOverride)).join(`
`);
      }
      message = messageOverride ?? findMessage(issue) ?? getExpectedMessage(getExpected(issue.ast), issue);
      break;
    }
    default:
      message = messageOverride ?? defaultLeafHook(issue);
      break;
  }
  return path ? `${message}
  at ${path}` : message;
}
function findMessage(issue) {
  if (issue._tag === "Pointer" || issue._tag === "Composite")
    return;
  if (issue._tag === "Encoding")
    return findMessage(issue.issue);
  const annotations = issue._tag === "Filter" ? issue.filter.annotations : ("annotations" in issue) ? issue.annotations : issue.ast.annotations;
  const message = annotations?.[issue._tag === "MissingKey" ? "messageMissingKey" : issue._tag === "UnexpectedKey" ? "messageUnexpectedKey" : "message"];
  if (typeof message === "string")
    return message;
}

// node_modules/effect/dist/internal/schema/cause.js
function getSchemaIssue(cause) {
  let issue;
  for (const reason of cause.reasons) {
    if (!isFailReason2(reason) || !isIssue(reason.error)) {
      return;
    }
    issue ??= reason.error;
  }
  return issue;
}
function getSchemaIssueOrThrow(cause, message) {
  const issue = getSchemaIssue(cause);
  if (issue === undefined) {
    throw new Error(message, {
      cause
    });
  }
  return issue;
}

// node_modules/effect/dist/SchemaGetter.js
var makeGetter = (fields) => Object.assign(Object.create(Prototype), fields);
function fail7(f) {
  return transformOptionalEffect((oe, options) => fail6(f(oe, options)));
}
function forbidden(message) {
  return fail7((oe, options) => {
    const annotations = {
      message: message(oe)
    };
    return isSome2(oe) ? new Forbidden(annotations, oe.value, options) : new Forbidden(annotations);
  });
}
var forbiddenEncoding = /* @__PURE__ */ forbidden(() => "Encoding is not supported");
var passthrough_ = /* @__PURE__ */ makeGetter({
  _tag: "Passthrough"
});
function passthrough2() {
  return passthrough_;
}
function transform(f) {
  return makeGetter({
    _tag: "Transform",
    transform: f
  });
}
function transformEffect(f) {
  return makeGetter({
    _tag: "TransformEffect",
    transform: f
  });
}
function transformOptional(f) {
  return makeGetter({
    _tag: "TransformOptional",
    transform: f
  });
}
function transformOptionalEffect(f) {
  return makeGetter({
    _tag: "TransformOptionalEffect",
    transform: f
  });
}
function omit() {
  return transformOptional(() => none2());
}
function withDefault(defaultValue) {
  return transformOptionalEffect((o) => {
    const filtered = filter(o, isNotUndefined);
    return isSome2(filtered) ? succeed5(filtered) : mapEager2(defaultValue, some2);
  });
}
function String3() {
  return transform(globalThis.String);
}
function Number3() {
  return transform(globalThis.Number);
}
function parseJson(options) {
  return transformEffect((input, parseOptions) => try_3({
    try: () => JSON.parse(input, options?.reviver),
    catch: () => new InvalidValue({
      expected: "a valid JSON string"
    }, input, parseOptions)
  }));
}
function stringifyJson(options) {
  return transformEffect((input, parseOptions) => try_3({
    try: () => {
      const output = JSON.stringify(input, options?.replacer, options?.space);
      if (output === undefined) {
        throw new TypeError("Value cannot be represented as JSON");
      }
      return output;
    },
    catch: () => new InvalidValue({
      expected: "a JSON-serializable value"
    }, input, parseOptions)
  }));
}
function split(options) {
  const separator = options?.separator ?? ",";
  return transform((input) => input === "" ? [] : input.split(separator));
}
function encodeWithWellFormedString(encode) {
  return transformEffect((input, options) => typeof input === "string" && !isWellFormed(input) ? fail6(new InvalidValue({
    expected: "a well-formed Unicode string"
  }, input, options)) : succeed5(encode(input)));
}
function encodeBase64() {
  return encodeWithWellFormedString(encode2);
}
function decodeBase64() {
  return transformEffect((input, options) => mapErrorEager2(fromResult2(decode(input)), () => new InvalidValue({
    expected: "a valid Base64 string"
  }, input, options)));
}

// node_modules/effect/dist/internal/schema/content.js
var ContentTypeId = /* @__PURE__ */ Symbol.for("~effect/Schema/content");
function setContent(operation, content) {
  Object.defineProperty(operation, ContentTypeId, {
    value: content
  });
  return operation;
}
function getContent(operation) {
  return operation[ContentTypeId];
}

// node_modules/effect/dist/SchemaTransformation.js
var Middleware = class extends Class {
  _tag = "Middleware";
  decode;
  encode;
  constructor(decode, encode) {
    super();
    this.decode = decode;
    this.encode = encode;
  }
  flip() {
    return new Middleware(this.encode, this.decode);
  }
};
var TypeId17 = "~effect/SchemaTransformation/Transformation";
var Transformation = class extends Class {
  [TypeId17] = TypeId17;
  _tag = "Transformation";
  decode;
  encode;
  constructor(decode, encode) {
    super();
    this.decode = decode;
    this.encode = encode;
  }
  flip() {
    return new Transformation(this.encode, this.decode);
  }
};
function isTransformation(u) {
  return hasProperty2(u, TypeId17) && u[TypeId17] === TypeId17;
}
var makeTransformation = (options) => {
  if (isTransformation(options)) {
    return options;
  }
  return new Transformation(options.decode, options.encode);
};
function transformEffect2(options) {
  return new Transformation(transformEffect(options.decode), transformEffect(options.encode));
}
function transform2(options) {
  return new Transformation(transform(options.decode), transform(options.encode));
}
var passthrough_2 = /* @__PURE__ */ new Transformation(/* @__PURE__ */ passthrough2(), /* @__PURE__ */ passthrough2());
function passthrough3() {
  return passthrough_2;
}
function passthroughSupertype() {
  return passthrough_2;
}
var numberFromString = /* @__PURE__ */ new Transformation(/* @__PURE__ */ Number3(), /* @__PURE__ */ transform((n) => Object.is(n, -0) ? "-0" : globalThis.String(n)));
var urlFromString = /* @__PURE__ */ transformEffect2({
  decode: (s, options) => URL.canParse(s) ? succeed5(new URL(s)) : fail6(new InvalidValue({
    expected: "a valid URL string"
  }, s, options)),
  encode: (url) => succeed5(url.href)
});
var uint8ArrayFromBase64String = /* @__PURE__ */ new Transformation(/* @__PURE__ */ decodeBase64(), /* @__PURE__ */ encodeBase64());
function fromJsonString(options) {
  return new Transformation(parseJson(options ?? {}), setContent(stringifyJson(options), {
    mediaType: "application/json",
    preserveSchema: options?.reviver === undefined && options?.replacer === undefined
  }));
}

// node_modules/effect/dist/SchemaAST.js
function makeGuard(tag) {
  return (ast) => ast._tag === tag;
}
var isDeclaration = /* @__PURE__ */ makeGuard("Declaration");
var isNever2 = /* @__PURE__ */ makeGuard("Never");
var isLiteral = /* @__PURE__ */ makeGuard("Literal");
var isUniqueSymbol = /* @__PURE__ */ makeGuard("UniqueSymbol");
var isArrays = /* @__PURE__ */ makeGuard("Arrays");
var isObjects = /* @__PURE__ */ makeGuard("Objects");
var isSuspend = /* @__PURE__ */ makeGuard("Suspend");
var Link = class {
  to;
  transformation;
  constructor(to, transformation) {
    this.to = to;
    this.transformation = transformation;
  }
};
var defaultParseOptions = {};
var Context = class {
  isOptional;
  isMutable;
  constructorDefault;
  annotations;
  constructor(isOptional, isMutable, constructorDefault = undefined, annotations = undefined) {
    this.isOptional = isOptional;
    this.isMutable = isMutable;
    this.constructorDefault = constructorDefault;
    this.annotations = annotations;
  }
};
var TypeId18 = "~effect/Schema";

class ASTNodeImpl {
  [TypeId18] = TypeId18;
  annotations;
  checks;
  encoding;
  context;
  constructor(annotations = undefined, checks = undefined, encoding = undefined, context = undefined) {
    this.annotations = annotations;
    this.checks = checks;
    this.encoding = encoding;
    this.context = context;
  }
  toString() {
    return `<${this._tag}>`;
  }
}
function flipChecks(ast) {
  return ast.checks === ast.encodingChecks ? ast : copy(ast, {
    checks: ast.encodingChecks,
    encodingChecks: ast.checks,
    encoding: undefined
  });
}
var Declaration = class extends ASTNodeImpl {
  _tag = "Declaration";
  typeParameters;
  run;
  encodingChecks;
  encodingRun;
  constructor(typeParameters, run, annotations, checks, encoding, context, encodingChecks, encodingRun) {
    super(annotations, checks, encoding, context);
    this.typeParameters = typeParameters;
    this.run = run;
    this.encodingChecks = encodingChecks;
    this.encodingRun = encodingRun;
  }
  getParser() {
    let run;
    return (input, options) => {
      if (input === missing)
        return missingExit;
      run ??= this.run(this.typeParameters);
      try {
        return run(input, this, options);
      } catch (error) {
        return die3(error);
      }
    };
  }
  recur(recur) {
    const typeParameters = mapOrSame(this.typeParameters, recur);
    return typeParameters === this.typeParameters ? this : copy(this, {
      typeParameters,
      encoding: undefined
    });
  }
  flip(recur) {
    const out = flipChecks(this.recur(recur));
    return this.run === this.encodingRun ? out : copy(out, {
      run: this.encodingRun ?? this.run,
      encodingRun: this.run,
      encoding: undefined
    });
  }
  getExpected() {
    const expected = this.annotations?.expected;
    if (typeof expected === "string")
      return expected;
    return "<Declaration>";
  }
};
var Null = class extends ASTNodeImpl {
  _tag = "Null";
  getParser() {
    return fromConst(this, null);
  }
  getExpected() {
    return "null";
  }
};
var null_ = /* @__PURE__ */ new Null;
var Undefined = class extends ASTNodeImpl {
  _tag = "Undefined";
  getParser() {
    return fromConst(this, undefined);
  }
  toCodecJson() {
    return replaceEncoding(this, [undefinedToNull]);
  }
  getExpected() {
    return "undefined";
  }
};
var undefinedToNull = /* @__PURE__ */ new Link(null_, /* @__PURE__ */ new Transformation(/* @__PURE__ */ transform(() => {
  return;
}), /* @__PURE__ */ transform(() => null)));
var undefined_3 = /* @__PURE__ */ new Undefined;
var Never = class extends ASTNodeImpl {
  _tag = "Never";
  getParser() {
    return fromRefinement(this, isNever);
  }
  getExpected() {
    return "never";
  }
};
var never3 = /* @__PURE__ */ new Never;
var Unknown = class extends ASTNodeImpl {
  _tag = "Unknown";
  getParser() {
    return fromRefinement(this, isUnknown);
  }
  getExpected() {
    return "unknown";
  }
};
var unknown = /* @__PURE__ */ new Unknown;
var Literal = class extends ASTNodeImpl {
  _tag = "Literal";
  constructor(literal, annotations, checks, encoding, context) {
    super(annotations, checks, encoding, context);
    if (typeof literal === "number" && !globalThis.Number.isFinite(literal)) {
      throw new Error(`A numeric literal must be finite, got ${format(literal)}`);
    }
    this.literal = literal;
  }
  getParser() {
    const literal = this.literal;
    return fromRefinement(this, (input) => input === literal);
  }
  matchPart(s, _options) {
    return s === globalThis.String(this.literal) ? this.literal : undefined;
  }
  toCodecJson() {
    return typeof this.literal === "bigint" ? literalToString(this) : this;
  }
  toCodecStringTree() {
    return typeof this.literal === "string" ? this : literalToString(this);
  }
  getExpected() {
    return typeof this.literal === "string" ? JSON.stringify(this.literal) : globalThis.String(this.literal);
  }
};
function literalToString(ast) {
  const literalAsString = globalThis.String(ast.literal);
  return replaceEncoding(ast, [new Link(new Literal(literalAsString), new Transformation(transform(() => ast.literal), transform(() => literalAsString)))]);
}
var String4 = class extends ASTNodeImpl {
  _tag = "String";
  getParser() {
    return fromRefinement(this, isString);
  }
  matchPart(s, options) {
    const checks = this.checks;
    return checks && !options.disableChecks && collectIssues(checks, s, undefined, this, options) ? undefined : s;
  }
  getExpected() {
    return "string";
  }
};
var string2 = /* @__PURE__ */ new String4;
var Number4 = class extends ASTNodeImpl {
  _tag = "Number";
  getParser() {
    return fromRefinement(this, isNumber);
  }
  matchKey(s, options) {
    return this._match(isStringNumberRegExp, s, options);
  }
  matchPart(s, options) {
    return this._match(isStringFiniteRegExp, s, options);
  }
  getPrefixEnd(input, pos) {
    templateNumberPrefix.lastIndex = pos;
    return templateNumberPrefix.test(input) ? templateNumberPrefix.lastIndex : pos - 1;
  }
  _match(regexp, s, options) {
    if (!regexp.test(s))
      return;
    const value = globalThis.Number(s);
    if (options.disableChecks || !this.checks)
      return value;
    return collectIssues(this.checks, value, undefined, this, options) ? undefined : value;
  }
  toCodecJson() {
    if (this.checks && (hasCheck(this.checks, "effect/schema/isFinite") || hasCheck(this.checks, "effect/schema/isInt"))) {
      return this;
    }
    return replaceEncoding(this, [numberToJson]);
  }
  toCodecStringTree() {
    if (this.toCodecJson() === this) {
      return replaceEncoding(this, [finiteToString]);
    }
    return replaceEncoding(this, [numberToString]);
  }
  getExpected() {
    return "number";
  }
};
function hasCheck(checks, id) {
  return checks.some((check) => check.annotations?.representation?.id === id || check._tag === "FilterGroup" && hasCheck(check.checks, id));
}
var number2 = /* @__PURE__ */ new Number4;
var Boolean2 = class extends ASTNodeImpl {
  _tag = "Boolean";
  getParser() {
    return fromRefinement(this, isBoolean);
  }
  getExpected() {
    return "boolean";
  }
};
var boolean = /* @__PURE__ */ new Boolean2;
var Arrays = class extends ASTNodeImpl {
  _tag = "Arrays";
  isMutable;
  elements;
  rest;
  encodingChecks;
  constructor(isMutable, elements, rest, annotations, checks, encoding, context, encodingChecks) {
    super(annotations, checks, encoding, context);
    this.isMutable = isMutable;
    this.elements = elements;
    this.rest = rest;
    this.encodingChecks = encodingChecks;
    let hasOptional = false;
    for (let i = 0;i < elements.length; i++) {
      if (isOptional(elements[i])) {
        hasOptional = true;
      } else if (hasOptional) {
        throw new Error("A required element cannot follow an optional element. ts(1257)");
      }
    }
    if (hasOptional && rest.length > 1) {
      throw new Error("A required element cannot follow an optional element. ts(1257)");
    }
    for (let i = 1;i < rest.length; i++) {
      if (isOptional(rest[i])) {
        throw new Error("An optional element cannot follow a rest element. ts(1266)");
      }
    }
  }
  getParser(compile, compileField = compile) {
    const ast = this;
    let elements;
    let rest;
    let itemRefinement;
    const elementLen = ast.elements.length;
    const tailLen = Math.max(0, ast.rest.length - 1);
    function getParser(tailThreshold, index) {
      if (index < elementLen) {
        return elements[index];
      } else if (index >= tailThreshold) {
        return rest[index - tailThreshold + 1];
      }
      return rest[0];
    }
    const finish = (state) => {
      const {
        input,
        len,
        options
      } = state;
      if (ast.rest.length === 0 && len > elementLen) {
        for (let i = elementLen;i < len; i++) {
          const unexpected = new UnexpectedKey(ast, input[i], options);
          const failure = addIssue(state, ast, new Pointer([i], unexpected));
          if (failure)
            return failure;
        }
      }
      if (state.issues) {
        return fail6(new Composite(ast, state.issues, input, options));
      }
      return succeed6(state.output);
    };
    const parse = (input, options) => {
      const len = input.length;
      const concurrency = options.concurrency === undefined ? 1 : resolveConcurrency(options.concurrency);
      const output = [];
      const refinement = concurrency === 1 ? itemRefinement : undefined;
      let start = 0;
      let item;
      if (refinement !== undefined) {
        while (start < len && refinement(item = input[start]))
          output[start++] = item;
        if (start === len)
          return succeed6(output);
      }
      const state = {
        ast,
        getParser,
        input,
        len,
        tailThreshold: Math.max(elementLen, len - tailLen),
        output,
        issues: undefined,
        options
      };
      if (refinement !== undefined) {
        const exit = rest[0].parser(item, options);
        const terminal = stepArray(state, item, exit, start++);
        if (terminal)
          return terminal;
      }
      const end = ast.rest.length === 0 ? elementLen : Math.max(len, elementLen + tailLen);
      const eff = concurrency === 1 ? parseArray(state, input, start, end) : parseArrayConcurrent(state, input, {
        concurrency,
        end
      });
      if (!eff)
        return finish(state);
      if (effectIsExit(eff))
        return flatMapEager2(eff, () => finish(state));
      let first = true;
      return suspend2(() => {
        if (!first)
          return parse(input, options);
        first = false;
        return flatMap3(eff, () => finish(state));
      });
    };
    return (input, options) => {
      if (input === missing)
        return missingExit;
      try {
        if (!Array.isArray(input)) {
          return fail6(new InvalidType(ast, input, options));
        }
        if (!elements) {
          elements = ast.elements.map((ast) => ({
            ast,
            parser: compileField(ast)
          }));
          rest = ast.rest.map((ast) => ({
            ast,
            parser: compileField(ast)
          }));
          if (elementLen === 0 && rest.length === 1)
            itemRefinement = refinements.get(rest[0].parser);
        }
        return parse(input, options);
      } catch (error) {
        return die3(error);
      }
    };
  }
  recur(recur) {
    const elements = mapOrSame(this.elements, recur);
    const rest = mapOrSame(this.rest, recur);
    return elements === this.elements && rest === this.rest ? this : new Arrays(this.isMutable, elements, rest, this.annotations, this.checks, undefined, this.context, this.encodingChecks);
  }
  flip(recur) {
    return flipChecks(this.recur(recur));
  }
  getExpected() {
    return "array";
  }
};
function stepArray(s, item, exit, i) {
  if (exit._tag === "Failure") {
    return wrapPropertyKeyIssue(s, s.ast, i, exit);
  }
  const value = isSameExit(exit) ? item : exit[args];
  if (value !== missing) {
    s.output[i] = value;
  } else {
    const p = s.getParser(s.tailThreshold, i);
    if (isOptional(p.ast))
      return;
    return addIssue(s, s.ast, new Pointer([i], new MissingKey(p.ast.context?.annotations)));
  }
}
var parseArrayOptions = {
  onItem(s, item, i) {
    const value = i < s.len ? item : missing;
    return s.getParser(s.tailThreshold, i).parser(value, s.options);
  },
  step: stepArray
};
var parseArray = /* @__PURE__ */ iterateEager()(parseArrayOptions);
var parseArrayConcurrent = /* @__PURE__ */ iterateConcurrent()(parseArrayOptions);
var wrapPropertyKeyIssue = (s, ast, key, exit) => {
  if (exit.cause.reasons.length === 0) {
    return exit;
  }
  const issue = getSchemaIssue(exit.cause);
  if (issue === undefined) {
    return failCause2(map3(exit.cause, (issue) => new Composite(ast, [new Pointer([key], issue)], s.input, s.options)));
  }
  return addIssue(s, ast, new Pointer([key], issue));
};
var addIssue = (s, ast, issue) => {
  if (s.options.errors !== "all") {
    return fail5(new Composite(ast, [issue], s.input, s.options));
  }
  if (s.issues)
    s.issues.push(issue);
  else
    s.issues = [issue];
};
var FINITE_PATTERN = "[+-]?(?:\\d+(?:\\.\\d+)?|\\.\\d+)(?:[Ee][+-]?\\d+)?";
function getIndexSignatureKeys(input, parameter, options = defaultParseOptions) {
  let stringKeys;
  let symbolKeys;
  function go(parameter) {
    switch (parameter._tag) {
      case "String":
      case "TemplateLiteral":
        return (stringKeys ??= Object.keys(input)).filter((k) => parameter.matchPart(k, options) !== undefined);
      case "Number":
        return (stringKeys ??= Object.keys(input)).filter((k) => parameter.matchKey(k, options) !== undefined);
      case "Symbol":
        return (symbolKeys ??= Object.getOwnPropertySymbols(input)).filter((k) => Object.prototype.propertyIsEnumerable.call(input, k) && parameter.matchKey(k, options) !== undefined);
      case "Union":
        return [...new Set(parameter.types.flatMap(go))];
      default:
        return [];
    }
  }
  return go(parameterFromPropertyKey(toEncoded(parameter)));
}
var PropertySignature = class {
  name;
  type;
  constructor(name, type) {
    this.name = name;
    this.type = type;
  }
};
function isIndexSignatureParameterSide(ast) {
  switch (ast._tag) {
    case "String":
    case "Number":
    case "Symbol":
    case "TemplateLiteral":
      return true;
    case "Union":
      return ast.types.every(isIndexSignatureParameterSide);
    default:
      return false;
  }
}
function isIndexSignatureParameterEncodedSide(ast) {
  const encoded = getLastEncoding(ast);
  switch (encoded._tag) {
    case "String":
    case "Number":
    case "Symbol":
    case "TemplateLiteral":
      return true;
    case "Union":
      return encoded.types.every(isIndexSignatureParameterEncodedSide);
    default:
      return false;
  }
}
function isIndexSignatureParameter(ast) {
  return isIndexSignatureParameterSide(ast) && isIndexSignatureParameterEncodedSide(ast);
}
var IndexSignature = class {
  parameter;
  type;
  constructor(parameter, type) {
    if (!isIndexSignatureParameter(parameter)) {
      throw new Error(`Invalid index signature parameter ${parameter._tag}`);
    }
    this.parameter = parameter;
    this.type = type;
    if (isOptional(type) || type.encoding !== undefined && isOptional(toEncoded(type))) {
      throw new Error("Cannot use `Schema.optionalKey` or `Schema.optional` with index signatures. Index signatures already allow keys to be absent; use `Schema.UndefinedOr` to allow `undefined` values.");
    }
  }
};
var Objects = class extends ASTNodeImpl {
  _tag = "Objects";
  propertySignatures;
  indexSignatures;
  encodingChecks;
  constructor(propertySignatures, indexSignatures, annotations, checks, encoding, context, encodingChecks) {
    super(annotations, checks, encoding, context);
    this.propertySignatures = propertySignatures;
    this.indexSignatures = indexSignatures;
    this.encodingChecks = encodingChecks;
  }
  getParser(compile, compileField = compile) {
    const ast = this;
    const hasProperties = ast.propertySignatures.length;
    const indexCount = ast.indexSignatures.length;
    if (!hasProperties && !indexCount) {
      return fromRefinement(ast, isNotNullish);
    }
    let properties;
    let indexes;
    const compileMembers = () => {
      if (!properties) {
        properties = ast.propertySignatures.map((ps) => ({
          parser: compileField(ps.type),
          name: ps.name,
          type: ps.type,
          ownOnly: requiresOwnProperty(ps.name)
        }));
        indexes = indexCount ? ast.indexSignatures.map((is) => ({
          is,
          parserKey: compile(parameterFromPropertyKey(is.parameter)),
          parserValue: compileField(is.type)
        })) : undefined;
      }
      return properties;
    };
    const makeFallback = () => {
      const expectedKeys = new Set(ast.propertySignatures.map((ps) => typeof ps.name === "number" ? globalThis.String(ps.name) : ps.name));
      const finishIndex = (s, key, k2, inputValue, exitValue) => {
        if (exitValue._tag === "Failure") {
          return wrapPropertyKeyIssue(s, ast, key, exitValue) ?? void_2;
        }
        const value = isSameExit(exitValue) ? inputValue : exitValue[args];
        if (k2 !== missing && value !== missing) {
          if (hasProperties && (expectedKeys.has(key) || expectedKeys.has(typeof k2 === "number" ? globalThis.String(k2) : k2)))
            return void_2;
          assignProperty(s.out, k2, value);
        }
        return void_2;
      };
      const parseIndex = (s, key, index, exitKey) => {
        if (!exitKey) {
          const eff = index.parserKey(key, s.options);
          if (!effectIsExit(eff)) {
            return flatMap3(exit2(eff), (exit) => parseIndex(s, key, index, exit));
          }
          exitKey = eff;
        }
        if (exitKey._tag === "Failure") {
          return wrapPropertyKeyIssue(s, ast, key, exitKey) ?? void_2;
        }
        const k2 = isSameExit(exitKey) ? key : exitKey[args];
        const inputValue = s.input[key];
        const result = index.parserValue(inputValue, s.options);
        return effectIsExit(result) ? finishIndex(s, key, k2, inputValue, result) : flatMap3(exit2(result), (exit) => finishIndex(s, key, k2, inputValue, exit));
      };
      const parseStringIndex = (s, key, index) => {
        const inputValue = s.input[key];
        const result = index.parserValue(inputValue, s.options);
        return effectIsExit(result) ? finishIndex(s, key, key, inputValue, result) : flatMap3(exit2(result), (exit) => finishIndex(s, key, key, inputValue, exit));
      };
      const parseIndexes = indexCount ? iterateConcurrent()({
        onItem: (s, [key, index]) => index.is.parameter === string2 ? parseStringIndex(s, key, index) : parseIndex(s, key, index),
        step: (_s, _item, exit) => exit._tag === "Failure" ? exit : undefined
      }) : undefined;
      return fnUntracedEager2(function* (input, options) {
        if (input === missing) {
          return missing;
        }
        if (!(typeof input === "object" && input !== null && !Array.isArray(input))) {
          return yield* fail6(new InvalidType(ast, input, options));
        }
        compileMembers();
        const record = input;
        const out = {};
        const state = {
          ast,
          input: record,
          out,
          issues: undefined,
          options
        };
        const onExcessPropertyError = options.onExcessProperty === "error";
        const concurrency = options.concurrency === undefined ? 1 : resolveConcurrency(options.concurrency);
        const indexKeys = indexCount && onExcessPropertyError ? ast.indexSignatures.map((index) => getIndexSignatureKeys(record, index.parameter, options)) : undefined;
        if (onExcessPropertyError) {
          const coveredKeys = indexKeys ? new Set(expectedKeys) : expectedKeys;
          if (indexKeys) {
            for (const keys of indexKeys) {
              for (const key of keys)
                coveredKeys.add(key);
            }
          }
          const inputKeys = ownEnumerableKeys(record);
          for (let i = 0;i < inputKeys.length; i++) {
            const key = inputKeys[i];
            if (!coveredKeys.has(key)) {
              const unexpected = new UnexpectedKey(ast, record[key], options);
              const failure = addIssue(state, ast, new Pointer([key], unexpected));
              if (failure)
                return yield* failure;
            }
          }
        }
        if (hasProperties) {
          const eff = concurrency === 1 ? parseProperties(state, properties) : parsePropertiesConcurrent(state, properties, {
            concurrency
          });
          if (eff)
            yield* eff;
        }
        if (indexCount && concurrency === 1) {
          for (let i = 0;i < indexCount; i++) {
            const index = indexes[i];
            const parse = index.is.parameter === string2 ? parseStringIndex : parseIndex;
            const keys = indexKeys?.[i] ?? (index.is.parameter === string2 ? Object.keys(record) : getIndexSignatureKeys(record, index.is.parameter, options));
            for (let j = 0;j < keys.length; j++) {
              const eff = parse(state, keys[j], index);
              if (!effectIsExit(eff))
                yield* eff;
              else if (eff._tag === "Failure")
                return yield* eff;
            }
          }
        } else if (parseIndexes) {
          const keyPairs = empty2();
          for (let i = 0;i < indexCount; i++) {
            const index = indexes[i];
            const keys = indexKeys?.[i] ?? (index.is.parameter === string2 ? Object.keys(record) : getIndexSignatureKeys(record, index.is.parameter, options));
            for (let j = 0;j < keys.length; j++) {
              keyPairs.push([keys[j], index]);
            }
          }
          const eff = parseIndexes(state, keyPairs, {
            concurrency
          });
          if (eff)
            yield* eff;
        }
        if (state.issues) {
          return yield* fail6(new Composite(ast, state.issues, input, options));
        }
        return out;
      });
    };
    if (indexCount)
      return makeFallback();
    let fallback;
    const resume = (snapshot, index, pending) => {
      const property = properties[index];
      return flatMap3(exit2(pending), (exit) => {
        const state = {
          ...snapshot,
          out: {
            ...snapshot.out
          }
        };
        const terminal = stepProperty(state, property, exit);
        if (terminal)
          return terminal;
        const done = () => succeed6(state.out);
        const eff = parseProperties(state, properties.slice(index + 1));
        return eff ? flatMapEager2(eff, done) : done();
      });
    };
    return (input, options) => {
      if (input === missing)
        return missingExit;
      if (options.errors === "all" || options.onExcessProperty !== undefined || options.concurrency !== undefined && resolveConcurrency(options.concurrency) !== 1) {
        return (fallback ??= makeFallback())(input, options);
      }
      if (!(typeof input === "object" && input !== null && !Array.isArray(input))) {
        return fail6(new InvalidType(ast, input, options));
      }
      const props = compileMembers();
      const record = input;
      const out = {};
      const state = {
        ast,
        input: record,
        out,
        issues: undefined,
        options
      };
      try {
        for (let index = 0;index < props.length; index++) {
          const property = props[index];
          const name = property.name;
          const hasKey = property.ownOnly ? Object.hasOwn(record, name) : (name in record);
          const value = hasKey ? record[name] : missing;
          const exit = property.parser(value, options);
          if (!effectIsExit(exit)) {
            return resume(state, index, exit);
          }
          if (isSameExit(exit)) {
            if (hasKey)
              assignProperty(out, name, value);
            continue;
          }
          const terminal = stepProperty(state, property, exit);
          if (terminal)
            return terminal;
        }
      } catch (error) {
        return die3(error);
      }
      return succeed6(out);
    };
  }
  recur(recur, recurParameter = recur) {
    const props = mapOrSame(this.propertySignatures, (ps) => {
      const t = recur(ps.type);
      return t === ps.type ? ps : new PropertySignature(ps.name, t);
    });
    const indexes = mapOrSame(this.indexSignatures, (is) => {
      const p = recurParameter(is.parameter);
      const t = recur(is.type);
      return p === is.parameter && t === is.type ? is : new IndexSignature(p, t);
    });
    return props === this.propertySignatures && indexes === this.indexSignatures ? this : copy(this, {
      propertySignatures: props,
      indexSignatures: indexes,
      encoding: undefined
    });
  }
  flip(recur) {
    return flipChecks(this.recur(recur));
  }
  getExpected() {
    if (this.propertySignatures.length === 0 && this.indexSignatures.length === 0)
      return "object | array";
    return "object";
  }
};
function stepProperty(s, p, exit) {
  if (exit._tag === "Failure") {
    return wrapPropertyKeyIssue(s, s.ast, p.name, exit);
  }
  if (isSameExit(exit))
    return;
  const value = exit[args];
  if (value !== missing) {
    assignProperty(s.out, p.name, value);
    return;
  }
  delete s.out[p.name];
  if (!isOptional(p.type)) {
    return addIssue(s, s.ast, new Pointer([p.name], new MissingKey(p.type.context?.annotations)));
  }
}
var parsePropertiesOptions = {
  onItem(s, p) {
    if (!(p.ownOnly ? Object.hasOwn(s.input, p.name) : (p.name in s.input))) {
      return p.parser(missing, s.options);
    }
    const value = s.input[p.name];
    assignProperty(s.out, p.name, value);
    return p.parser(value, s.options);
  },
  step: stepProperty
};
var parseProperties = /* @__PURE__ */ iterateEager()(parsePropertiesOptions);
var parsePropertiesConcurrent = /* @__PURE__ */ iterateConcurrent()(parsePropertiesOptions);
function combineChecks(a, b) {
  if (!a)
    return b;
  if (!b)
    return a;
  return [...a, ...b];
}
function struct(fields, checks, annotations) {
  return new Objects(ownEnumerableKeys(fields).map((key) => {
    return new PropertySignature(key, fields[key].ast);
  }), [], annotations, checks);
}
function getAST(self) {
  return self.ast;
}
function tuple(elements, checks = undefined) {
  return new Arrays(false, elements.map((e) => e.ast), [], undefined, checks);
}
function union(members, options, checks) {
  return new Union(members.map(getAST), options, undefined, checks);
}
function structWithRest(ast, records) {
  if (ast.encoding || records.some((r) => r.encoding)) {
    throw new Error("StructWithRest does not support encodings");
  }
  let propertySignatures = ast.propertySignatures;
  let indexSignatures = ast.indexSignatures;
  let checks = ast.checks;
  for (const record of records) {
    for (const propertySignature of record.propertySignatures) {
      if (propertySignatures.some((ps) => ps.name === propertySignature.name)) {
        throw new Error(`Duplicate identifier: ${JSON.stringify(propertySignature.name)}. ts(2300)`);
      }
    }
    propertySignatures = propertySignatures.concat(record.propertySignatures);
    indexSignatures = indexSignatures.concat(record.indexSignatures);
    checks = combineChecks(checks, record.checks);
  }
  return new Objects(propertySignatures, indexSignatures, undefined, checks);
}
function tupleWithRest(ast, rest) {
  if (ast.encoding) {
    throw new Error("TupleWithRest does not support encodings");
  }
  return new Arrays(ast.isMutable, ast.elements, rest, undefined, ast.checks);
}
function mutable(ast) {
  if (ast.encoding) {
    throw new Error("mutable does not support encodings");
  }
  return new Arrays(true, ast.elements, ast.rest, ast.annotations, ast.checks, undefined, ast.context, ast.encodingChecks);
}
var toCandidate = /* @__PURE__ */ memoizeIdempotent((ast) => {
  while (true) {
    if (isSuspend(ast))
      return unknown;
    const encoding = ast.encoding;
    if (!encoding) {
      return ast.recur?.(toCandidate, identity) ?? ast;
    }
    if (encoding.some((link) => link.transformation._tag === "Middleware" && link.transformation.decode !== identity))
      return unknown;
    ast = encoding[encoding.length - 1].to;
  }
});
function getCandidateTypes(ast) {
  switch (ast._tag) {
    case "Null":
      return ["null"];
    case "Undefined":
      return ["undefined"];
    case "String":
    case "TemplateLiteral":
      return ["string"];
    case "Number":
      return ["number"];
    case "Boolean":
      return ["boolean"];
    case "Symbol":
    case "UniqueSymbol":
      return ["symbol"];
    case "BigInt":
      return ["bigint"];
    case "Arrays":
      return ["array"];
    case "ObjectKeyword":
      return ["object", "array", "function"];
    case "Objects":
      return ast.propertySignatures.length || ast.indexSignatures.length ? ["object"] : ["string", "number", "boolean", "symbol", "bigint", "object", "array", "function"];
    case "Enum":
      return Array.from(new Set(ast.enums.map(([, v]) => typeof v)));
    case "Literal":
      return [typeof ast.literal];
    case "Union":
      return Array.from(new Set(ast.types.flatMap(getCandidateTypes)));
    default:
      return ["null", "undefined", "string", "number", "boolean", "symbol", "bigint", "object", "array", "function"];
  }
}
function collectSentinels(ast) {
  switch (ast._tag) {
    default:
      return [];
    case "Declaration": {
      const s = ast.annotations?.[SENTINELS_ANNOTATION_KEY];
      return Array.isArray(s) ? s : [];
    }
    case "Objects":
      return ast.propertySignatures.flatMap((ps) => {
        const type = ps.type;
        if (!isOptional(type)) {
          if (isLiteral(type)) {
            return [{
              key: ps.name,
              literal: type.literal
            }];
          }
          if (isUniqueSymbol(type)) {
            return [{
              key: ps.name,
              literal: type.symbol
            }];
          }
        }
        return [];
      });
    case "Arrays":
      return ast.elements.flatMap((e, i) => {
        if (!isOptional(e)) {
          if (isLiteral(e)) {
            return [{
              key: i,
              literal: e.literal
            }];
          }
          if (isUniqueSymbol(e)) {
            return [{
              key: i,
              literal: e.symbol
            }];
          }
        }
        return [];
      });
    case "Union": {
      if (ast.types.length === 0)
        return [];
      const members = ast.types.map((type) => collectSentinels(toCandidate(type)));
      return members[0].filter((s) => members.every((sentinels) => sentinels.some((o) => o.key === s.key && o.literal === s.literal)));
    }
    case "Suspend":
      return collectSentinels(ast.thunk());
  }
}
var candidateIndexCache = /* @__PURE__ */ new WeakMap;
var emptyCandidates = /* @__PURE__ */ Object.freeze([]);
var getRuntimeType = (input) => input === null ? "null" : Array.isArray(input) ? "array" : typeof input;
var objectPrototypeKeys = /* @__PURE__ */ new Set(Reflect.ownKeys(Object.prototype)).add("__proto__");
var requiresOwnProperty = (key) => objectPrototypeKeys.has(typeof key === "number" ? globalThis.String(key) : key);
var hasPropertySignature = (input, key) => Object.hasOwn(input, key) || (key in input) && !requiresOwnProperty(key);
function getCandidateIndex(types) {
  let index = candidateIndexCache.get(types);
  if (index)
    return index;
  let bySentinel;
  let sentinelCandidateCount = 0;
  let otherwise;
  let literalCandidates;
  let onlyLiterals = true;
  const literalOf = [];
  for (let i = 0;i < types.length; i++) {
    const a = types[i];
    const encoded = toCandidate(a);
    if (isNever2(encoded))
      continue;
    if (isLiteral(encoded) || isUniqueSymbol(encoded)) {
      literalCandidates ??= new Map;
      const literal = isLiteral(encoded) ? encoded.literal : encoded.symbol;
      literalOf[i] = literal;
      let arr = literalCandidates.get(literal);
      if (!arr)
        literalCandidates.set(literal, arr = []);
      arr.push(i);
    } else {
      onlyLiterals = false;
    }
    const sentinels = collectSentinels(encoded);
    if (sentinels.length) {
      bySentinel ??= new Map;
      sentinelCandidateCount++;
      for (const {
        key,
        literal
      } of sentinels) {
        let entry = bySentinel.get(key);
        if (!entry)
          bySentinel.set(key, entry = [new Map, new Set]);
        entry[1].add(i);
        let indexes = entry[0].get(literal);
        if (!indexes)
          entry[0].set(literal, indexes = new Set);
        indexes.add(i);
      }
    } else {
      otherwise ??= {};
      const candidateTypes = getCandidateTypes(encoded);
      for (const t of candidateTypes)
        (otherwise[t] ??= []).push(i);
    }
  }
  const fallbacks = {};
  const getFallback = (type) => fallbacks[type] ??= Object.freeze(otherwise?.[type] ?? emptyCandidates);
  if (onlyLiterals && literalCandidates) {
    literalCandidates.forEach(Object.freeze);
    index = (input) => literalCandidates.get(input) ?? emptyCandidates;
  } else if (bySentinel?.size === 1 && !otherwise) {
    const [key, [byValue]] = bySentinel.entries().next().value;
    const candidates = new Map;
    for (const [literal, indexes] of byValue) {
      candidates.set(literal, Object.freeze(Array.from(indexes)));
    }
    const all = Object.freeze(types.map((_, i) => i));
    index = (input, isConstructor) => {
      if (isObjectKeyword(input)) {
        const value = hasPropertySignature(input, key) ? input[key] : undefined;
        if (value !== undefined)
          return candidates.get(value) ?? emptyCandidates;
        if (isConstructor)
          return all;
      }
      return emptyCandidates;
    };
  } else if (bySentinel) {
    let commonSentinel;
    for (const entry of bySentinel) {
      if ((!commonSentinel || entry[1][0].size > commonSentinel[1][0].size) && entry[1][1].size === sentinelCandidateCount) {
        commonSentinel = entry;
      }
    }
    index = (input, isConstructor) => {
      const runtimeType = getRuntimeType(input);
      if (!isObjectKeyword(input))
        return getFallback(runtimeType);
      const selected = new Set(otherwise?.[runtimeType]);
      let directKey;
      if (commonSentinel) {
        const [key, [byValue]] = commonSentinel;
        const hasKey = hasPropertySignature(input, key);
        const value = hasKey ? input[key] : undefined;
        if (hasKey && (!isConstructor || value !== undefined)) {
          const match = byValue.get(value);
          if (!match)
            return getFallback(runtimeType);
          for (const i of match)
            selected.add(i);
          directKey = key;
        }
      }
      if (directKey === undefined) {
        for (const [key, [byValue, all]] of bySentinel) {
          const hasKey = hasPropertySignature(input, key);
          const value = hasKey ? input[key] : undefined;
          if (hasKey && (!isConstructor || value !== undefined)) {
            const match = byValue.get(value);
            if (match) {
              for (const i of match)
                selected.add(i);
            }
          } else if (isConstructor) {
            for (const i of all)
              selected.add(i);
          }
        }
      }
      for (const [key, [byValue, all]] of bySentinel) {
        if (key === directKey)
          continue;
        const hasKey = hasPropertySignature(input, key);
        const value = hasKey ? input[key] : undefined;
        if (hasKey && (!isConstructor || value !== undefined)) {
          const match = byValue.get(value);
          for (const i of selected) {
            if (all.has(i) && !match?.has(i))
              selected.delete(i);
          }
        }
      }
      return Array.from(selected).sort((a, b) => a - b);
    };
  } else {
    index = (input) => {
      const fallback = getFallback(getRuntimeType(input));
      return literalCandidates ? fallback.filter((i) => literalOf[i] === undefined || literalOf[i] === input) : fallback;
    };
  }
  candidateIndexCache.set(types, index);
  return index;
}
var Union = class extends ASTNodeImpl {
  _tag = "Union";
  types;
  options;
  encodingChecks;
  constructor(types, options, annotations, checks, encoding, context, encodingChecks) {
    super(annotations, checks, encoding, context);
    this.types = types;
    this.options = options;
    this.encodingChecks = encodingChecks;
  }
  getParser(compile, compileField) {
    const ast = this;
    const isConstructor = compileField !== undefined;
    const parsers = [];
    const parser = (i) => parsers[i] ??= compile(ast.types[i]);
    let index;
    return (input, options) => {
      if (input === missing) {
        return missingExit;
      }
      const candidates = (index ??= getCandidateIndex(ast.types))(input, isConstructor);
      if (candidates.length === 0) {
        return fail6(new AnyOf(ast, [], input, options));
      }
      if (candidates.length === 1) {
        const result = parser(candidates[0])(input, options);
        if (result._tag === "Success")
          return result;
        return effectIsExit(result) ? failSingleUnionCandidate(ast, result.cause, input, options) : catchSingleUnionCandidate(ast, result, input, options);
      }
      return parseUnionCandidates(ast, parser, candidates, input, options);
    };
  }
  recur(recur) {
    const types = mapOrSame(this.types, recur);
    return types === this.types ? this : copy(this, {
      types,
      encoding: undefined
    });
  }
  flip(recur) {
    return flipChecks(this.recur(recur));
  }
  matchPart(s, options) {
    for (const type of this.types) {
      const out = type.matchPart(s, options);
      if (out !== undefined)
        return out;
    }
    return;
  }
  getExpected(getExpected) {
    const expected = this.annotations?.expected;
    if (typeof expected === "string")
      return expected;
    if (this.types.length === 0)
      return "never";
    const types = this.types.map((type) => {
      const encoded = toEncoded(type);
      switch (encoded._tag) {
        case "Arrays": {
          const literals = encoded.elements.filter(isLiteral);
          if (literals.length > 0) {
            return `${formatIsMutable(encoded.isMutable)}[ ${literals.map((e) => getExpected(e) + formatIsOptional(e.context?.isOptional)).join(", ")}, ... ]`;
          }
          break;
        }
        case "Objects": {
          const literals = encoded.propertySignatures.filter((ps) => isLiteral(ps.type));
          if (literals.length > 0) {
            return `{ ${literals.map((ps) => `${formatIsMutable(ps.type.context?.isMutable)}${formatPropertyKey(ps.name)}${formatIsOptional(ps.type.context?.isOptional)}: ${getExpected(ps.type)}`).join(", ")}, ... }`;
          }
          break;
        }
      }
      return getExpected(encoded);
    });
    return Array.from(new Set(types)).join(" | ");
  }
};
function failSingleUnionCandidate(ast, cause, input, options) {
  const issue = getSchemaIssue(cause);
  if (!issue)
    return failCause2(cause);
  return fail5(new AnyOf(ast, [issue], input, options));
}
function catchSingleUnionCandidate(ast, result, input, options) {
  return catchCause2(result, (cause) => failSingleUnionCandidate(ast, cause, input, options));
}
function parseUnionCandidates(ast, parser, candidates, input, options) {
  const state = {
    ast,
    parser,
    input,
    out: undefined,
    successes: ast.options?.mode === "oneOf" ? [] : undefined,
    issues: undefined,
    options
  };
  const eff = parseUnion(state, candidates);
  if (!eff) {
    if (state.out)
      return state.out;
    return fail6(new AnyOf(ast, state.issues ?? [], input, options));
  }
  if (effectIsExit(eff))
    return resumeUnion(eff, state);
  let first = true;
  return suspend2(() => {
    if (!first)
      return parseUnionCandidates(ast, parser, candidates, input, options);
    first = false;
    return resumeUnion(eff, state);
  });
}
function resumeUnion(eff, state) {
  return flatMapEager2(eff, (_) => {
    if (state.out)
      return isSameExit(state.out) ? succeed5(state.input) : state.out;
    return fail6(new AnyOf(state.ast, state.issues ?? [], state.input, state.options));
  });
}
var parseUnion = /* @__PURE__ */ iterateEager()({
  onItem(s, i) {
    return s.parser(i)(s.input, s.options);
  },
  step(s, i, exit) {
    if (exit._tag === "Failure") {
      const issue = getSchemaIssue(exit.cause);
      if (issue === undefined) {
        return exit;
      }
      if (s.issues)
        s.issues.push(issue);
      else
        s.issues = [issue];
    } else {
      if (s.out && s.successes) {
        s.successes.push(s.ast.types[i]);
        return fail5(new OneOf(s.ast, s.successes, s.input, s.options));
      }
      s.out = exit;
      if (s.successes) {
        s.successes.push(s.ast.types[i]);
      } else {
        return void_2;
      }
    }
  }
});
var nonFiniteLiterals = /* @__PURE__ */ new Union([/* @__PURE__ */ new Literal("Infinity"), /* @__PURE__ */ new Literal("-Infinity"), /* @__PURE__ */ new Literal("NaN")]);
function formatIsMutable(isMutable) {
  return isMutable ? "" : "readonly ";
}
function formatIsOptional(isOptional) {
  return isOptional ? "?" : "";
}
function memoizeThunk(thunk) {
  let ast;
  return () => ast ??= thunk();
}
var Filter2 = class extends Class {
  _tag = "Filter";
  run;
  annotations;
  aborted;
  constructor(run, annotations = undefined, aborted = false) {
    super();
    this.run = run;
    this.annotations = annotations;
    this.aborted = aborted;
  }
  annotate(annotations) {
    return new Filter2(this.run, {
      ...this.annotations,
      ...annotations
    }, this.aborted);
  }
  abort() {
    return new Filter2(this.run, this.annotations, true);
  }
  and(other, annotations) {
    return new FilterGroup([this, other], annotations);
  }
};
var FilterGroup = class extends Class {
  _tag = "FilterGroup";
  checks;
  annotations;
  constructor(checks, annotations = undefined) {
    super();
    this.checks = checks;
    this.annotations = annotations;
  }
  annotate(annotations) {
    return new FilterGroup(this.checks, {
      ...this.annotations,
      ...annotations
    });
  }
  and(other, annotations) {
    return new FilterGroup([this, other], annotations);
  }
};
function makeFilter(filter, annotations, aborted = false) {
  return new Filter2((input, ast, options) => normalizeFilterOutput(ast, filter(input, ast, options), input, options), annotations, aborted);
}
function isFinite2(annotations) {
  return makeFilter((n) => globalThis.Number.isFinite(n), {
    expected: "a finite number",
    representation: {
      id: "effect/schema/isFinite",
      payload: null
    },
    toJsonSchema: () => ({
      type: "number"
    }),
    arbitraryConstraint: {
      number: "finite"
    },
    ...annotations
  });
}
var finite = /* @__PURE__ */ appendChecks(number2, [/* @__PURE__ */ isFinite2()]);
var numberToJson = /* @__PURE__ */ new Link(/* @__PURE__ */ new Union([finite, nonFiniteLiterals]), /* @__PURE__ */ new Transformation(/* @__PURE__ */ Number3(), /* @__PURE__ */ transform((n) => globalThis.Number.isFinite(n) ? n : globalThis.String(n))));
function isPattern(regExp, annotations) {
  const copy = new globalThis.RegExp(regExp);
  const payload = {
    source: copy.source,
    flags: copy.flags
  };
  return makeFilter((s) => {
    copy.lastIndex = 0;
    return copy.test(s);
  }, {
    expected: `a string matching the RegExp ${payload.source}`,
    representation: {
      id: "effect/schema/isPattern",
      payload
    },
    toJsonSchema: () => [{}, true],
    arbitraryConstraint: {
      patterns: [payload]
    },
    ...annotations
  });
}
var bodyOwners = /* @__PURE__ */ new WeakMap;
function copy(ast, changes) {
  return Object.assign(Object.create(Object.getPrototypeOf(ast)), ast, changes);
}
function copyBody(ast, changes) {
  const out = copy(ast, changes);
  bodyOwners.set(out, getContextOwner(ast));
  return out;
}
function getContextOwner(ast) {
  const existing = bodyOwners.get(ast);
  if (existing !== undefined)
    return existing;
  if (ast.encoding === undefined)
    return ast;
  const owner = copy(ast, {
    encoding: undefined
  });
  bodyOwners.set(ast, owner);
  return owner;
}
function replaceEncoding(ast, encoding) {
  return ast.encoding === encoding ? ast : copyBody(ast, {
    encoding
  });
}
function replaceContext(ast, context) {
  if (ast.context === context) {
    return ast;
  }
  const owner = getContextOwner(ast);
  if (owner.context === context && owner.encoding === ast.encoding) {
    return owner;
  }
  return copyBody(ast, {
    context
  });
}
function getLastEncoding(ast) {
  return ast.encoding ? getLastEncoding(ast.encoding[ast.encoding.length - 1].to) : ast;
}
function annotate(ast, annotations) {
  if (ast.checks) {
    return replaceChecks(ast, mapLast(ast.checks, (check) => check.annotate(annotations)));
  }
  return copy(ast, {
    annotations: {
      ...ast.annotations,
      ...annotations
    }
  });
}
function replaceChecks(ast, checks) {
  if (ast._tag === "Suspend" && checks) {
    throw new Error("Cannot add checks to Suspend");
  }
  if (ast.checks === checks) {
    return ast;
  }
  return copy(ast, {
    checks
  });
}
function appendChecks(ast, checks) {
  return replaceChecks(ast, combineChecks(ast.checks, checks));
}
function mapLink(link, f) {
  const to = f(link.to);
  return to === link.to ? link : new Link(to, link.transformation);
}
function mapLast(items, f) {
  const last = items[items.length - 1];
  const out = f(last);
  if (last === out)
    return items;
  const copy = [...items];
  copy[copy.length - 1] = out;
  return copy;
}
function updateLastLink(encoding, f) {
  return mapLast(encoding, (link) => mapLink(link, f));
}
function applyToLastLink(f) {
  return (ast) => ast.encoding ? replaceEncoding(ast, updateLastLink(ast.encoding, f)) : ast;
}
function replaceContextLastLink(ast, context) {
  return applyToLastLink((ast) => replaceContext(ast, context))(ast);
}
function applyToSelfOrLastLinkEncoding(f) {
  function out(ast) {
    return ast.encoding ? replaceEncoding(ast, updateLastLink(ast.encoding, out)) : f(ast);
  }
  return memoize(out);
}
function applyToSelfOrLastLinkEncodingIdempotent(f, options) {
  function out(ast) {
    if (ast.encoding) {
      const last = ast.encoding[ast.encoding.length - 1];
      return options?.stopAt?.(last) ? ast : replaceEncoding(ast, updateLastLink(ast.encoding, out));
    }
    return f(ast);
  }
  return memoizeIdempotent(out);
}
function middlewareDecoding(ast, middleware) {
  return appendTransformation(ast, middleware, toType(ast));
}
function appendTransformation(from, transformation, to) {
  const link = new Link(from, transformation);
  return replaceEncoding(to, to.encoding ? [...to.encoding, link] : [link]);
}
function mapOrSame(as, f) {
  let out;
  for (let i = 0;i < as.length; i++) {
    const a = as[i];
    const fa = f(a);
    if (out) {
      out[i] = fa;
    } else if (fa !== a) {
      out = new Array(as.length);
      for (let j = 0;j < i; j++) {
        out[j] = as[j];
      }
      out[i] = fa;
    }
  }
  return out ?? as;
}
function updateContext3(ast, optional = isOptional(ast), mutable = isMutable(ast), constructorDefault = ast.context?.constructorDefault, annotations = ast.context?.annotations) {
  return replaceContext(ast, new Context(optional, mutable, constructorDefault, annotations));
}
function setContextFlag(key) {
  const optional = key === "isOptional" ? true : undefined;
  const mutable = key === "isMutable" ? true : undefined;
  const set = memoizeIdempotent((ast) => last(ast.context?.[key] ? ast : updateContext3(ast, optional, mutable)));
  const last = applyToLastLink(set);
  return set;
}
function annotateKey(ast, annotations) {
  return updateContext3(ast, undefined, undefined, undefined, ast.context ? {
    ...ast.context.annotations,
    ...annotations
  } : annotations);
}
var optionalKey = /* @__PURE__ */ setContextFlag("isOptional");
var optional = /* @__PURE__ */ memoize((ast) => optionalKey(new Union([ast, undefined_3])));
var mutableKey = /* @__PURE__ */ setContextFlag("isMutable");
function withConstructorDefault(ast, defaultValue) {
  return updateContext3(ast, undefined, undefined, defaultValue);
}
function decodeTo(from, to, transformation) {
  return appendTransformation(from, transformation, to);
}
function parseParameter(ast) {
  const literals = [];
  const parameters = [];
  function addLiteral(literal) {
    if (!literals.includes(literal)) {
      literals.push(literal);
    }
  }
  function go(ast) {
    switch (ast._tag) {
      case "Literal":
        if (isPropertyKey(ast.literal)) {
          addLiteral(ast.literal);
        }
        return;
      case "UniqueSymbol":
        addLiteral(ast.symbol);
        return;
      case "Enum":
        for (const [, value] of ast.enums) {
          addLiteral(value);
        }
        return;
      case "Never":
        return;
      case "Union":
        for (let i = 0;i < ast.types.length; i++) {
          go(ast.types[i]);
        }
        return;
      default:
        parameters.push(ast);
    }
  }
  go(ast);
  return {
    literals,
    parameters
  };
}
function record(key, value) {
  const {
    literals,
    parameters: indexSignatures
  } = parseParameter(key);
  return new Objects(literals.map((literal) => new PropertySignature(literal, value)), indexSignatures.map((parameter) => new IndexSignature(parameter, value)));
}
function isOptional(ast) {
  return ast.context?.isOptional ?? false;
}
function isMutable(ast) {
  return ast.context?.isMutable ?? false;
}
function isStructuralCheck(check) {
  return check.annotations?.[STRUCTURAL_ANNOTATION_KEY] === true || check._tag === "FilterGroup" && check.checks.every(isStructuralCheck);
}
function extractStructuralChecks(checks) {
  function extract(check) {
    if (isStructuralCheck(check))
      return [check];
    return check._tag === "FilterGroup" ? check.checks.flatMap(extract) : [];
  }
  const out = checks.flatMap(extract);
  return isArrayNonEmpty2(out) ? out : undefined;
}
function everyNode(root, predicate, proven) {
  const nodes = new Set([root]);
  for (const ast of nodes) {
    if (proven?.has(ast))
      continue;
    if (!predicate(ast))
      return false;
    if (!isSuspend(ast) && "recur" in ast)
      ast.recur(visit);
  }
  if (proven) {
    for (const ast of nodes) {
      proven.add(ast);
    }
  }
  return true;
  function visit(child) {
    nodes.add(child);
    return child;
  }
}
var preservesShape = /* @__PURE__ */ new WeakSet;
function projectChecks(ast, checks) {
  const structural = isArrays(ast) || isObjects(ast) || isDeclaration(ast) && ast.typeParameters.length > 0;
  if (structural && checks.every(isStructuralCheck) || everyNode(ast, (node) => !node.encoding && !isSuspend(node), preservesShape)) {
    return checks;
  }
  if (structural)
    return extractStructuralChecks(checks);
}
function hasDirectionalParser(ast) {
  return isDeclaration(ast) && ast.encodingRun !== undefined && ast.encodingRun !== ast.run;
}
function canReuse(root, edge) {
  function same(ast) {
    if (isSuspend(ast))
      return ast.thunk === edge;
    return !hasDirectionalParser(ast) && !(("encodingChecks" in ast) && ast.checks && projectChecks(ast, ast.checks) !== ast.checks);
  }
  return everyNode(root, same);
}
var types = /* @__PURE__ */ new WeakMap;
var reversed = /* @__PURE__ */ new WeakMap;
var encoded = /* @__PURE__ */ new WeakSet;
var reprojected = /* @__PURE__ */ new WeakSet;
var flippedFrom = /* @__PURE__ */ new WeakMap;
var flippedThunks = /* @__PURE__ */ new WeakMap;
var toType = (ast) => flippedFrom.has(ast) ? toFlippedType(ast) : stripEncoding(ast);
var toFlippedType = /* @__PURE__ */ memoize((ast) => {
  const source = flippedFrom.get(ast);
  if (source && encoded.has(source))
    return source;
  const out = stripEncoding(ast);
  if (source)
    encoded.add(out);
  return out;
});
function stripEncoding(ast) {
  const cached = types.get(ast);
  if (cached)
    return cached;
  const source = flippedFrom.get(ast);
  const wasProjected = source && types.get(source) === source;
  const out = source && reversed.get(source) || projectType(ast);
  if (wasProjected)
    reversed.set(source, out);
  types.set(ast, out);
  if (out !== ast)
    types.set(out, out);
  return out;
}
function projectOwner(ast, project) {
  const owner = getContextOwner(ast);
  if (owner !== ast) {
    const out = project(owner);
    return out === owner && !ast.encoding ? ast : replaceContext(out, ast.context);
  }
}
function projectType(ast) {
  const owned = projectOwner(ast, stripEncoding);
  if (owned)
    return owned;
  if (isSuspend(ast))
    return flippedThunks.get(ast.thunk)?.project(ast) ?? ast.recur(stripEncoding);
  const type = "recur" in ast ? ast.recur(stripEncoding) : ast;
  if ("encodingChecks" in type && type.encodingChecks) {
    return copy(type, {
      encodingChecks: undefined,
      checks: combineChecks(projectChecks(ast, type.encodingChecks), type.checks)
    });
  }
  return type === ast && hasDirectionalParser(type) && flippedFrom.has(ast) ? copy(type, {}) : type;
}
var toEncoded = (ast) => toType(flip2(ast));
function flipEncoding(ast, encoding) {
  let from = replaceEncoding(ast, undefined);
  const reversed = encoding.map((link) => {
    const out = new Link(flip2(from), link.transformation.flip());
    from = link.to;
    return out;
  }).reverse();
  const to = flip2(from);
  return replaceEncoding(to, to.encoding ? [...to.encoding, ...reversed] : reversed);
}
var flip2 = /* @__PURE__ */ memoize((ast) => {
  const out = flipAST(ast);
  if (out !== ast)
    flippedFrom.set(out, ast);
  return out;
});
function flipAST(ast) {
  if (ast.encoding) {
    return flipEncoding(ast, ast.encoding);
  }
  const owned = projectOwner(ast, flip2);
  if (owned)
    return owned;
  if (isSuspend(ast)) {
    const previous = flippedThunks.get(ast.thunk);
    if (previous)
      return copy(ast, {
        thunk: previous.source.thunk
      });
    const flipped = ast.recur(flip2);
    flippedThunks.set(flipped.thunk, {
      source: ast,
      project(node) {
        const thunk = memoizeThunk(() => reverseBody(ast.thunk(), thunk));
        return copy(node, {
          thunk
        });
      }
    });
    return flipped;
  }
  return "flip" in ast ? ast.flip(flip2) : ast;
}
function reverseBody(body, edge) {
  if (types.get(body) !== body)
    return stripEncoding(flip2(body));
  const existing = reversed.get(body);
  if (existing)
    return existing;
  if (canReuse(body, edge)) {
    reversed.set(body, body);
    return body;
  }
  const out = stripEncoding(flip2(body));
  if (reprojected.has(body) && !reversed.has(out))
    reversed.set(out, body);
  reprojected.add(out);
  return out;
}
function fromConst(ast, value) {
  const succeed = value === 0 ? sameExit : succeed6(value);
  return (input, options) => {
    if (input === missing)
      return missingExit;
    if (input === value)
      return succeed;
    return fail6(new InvalidType(ast, input, options));
  };
}
var refinements = /* @__PURE__ */ new WeakMap;
function fromRefinement(ast, refinement) {
  const parser = (input, options) => {
    if (input === missing)
      return missingExit;
    if (refinement(input))
      return sameExit;
    return fail6(new InvalidType(ast, input, options));
  };
  refinements.set(parser, refinement);
  return parser;
}
var templateNumberPrefix = /* @__PURE__ */ new globalThis.RegExp(FINITE_PATTERN, "y");
var parameterFromPropertyKey = /* @__PURE__ */ applyToSelfOrLastLinkEncodingIdempotent((ast) => {
  switch (ast._tag) {
    default:
      return ast;
    case "Number":
      return ast.toCodecStringTree();
    case "Union":
      return ast.recur(parameterFromPropertyKey);
  }
});
var parameterFromString = /* @__PURE__ */ applyToSelfOrLastLinkEncodingIdempotent((ast) => {
  switch (ast._tag) {
    default:
      return ast;
    case "Symbol":
    case "UniqueSymbol":
      return ast.toCodecStringTree();
    case "Union":
      return ast.recur(parameterFromString);
  }
});
var STRING_PATTERN = "[\\s\\S]*?";
var isStringFiniteRegExp = /* @__PURE__ */ new globalThis.RegExp(`^${FINITE_PATTERN}$`);
var isStringNumberRegExp = /* @__PURE__ */ new globalThis.RegExp(`^(?:${FINITE_PATTERN}|Infinity|-Infinity|NaN)$`);
function isStringFinite(annotations) {
  return isPattern(isStringFiniteRegExp, {
    expected: "a string representing a finite number",
    representation: {
      id: "effect/schema/isStringFinite",
      payload: null
    },
    toJsonSchema: () => ({
      pattern: isStringFiniteRegExp.source
    }),
    ...annotations
  });
}
var finiteString = /* @__PURE__ */ appendChecks(string2, [/* @__PURE__ */ isStringFinite()]);
var finiteToString = /* @__PURE__ */ new Link(finiteString, numberFromString);
var numberToString = /* @__PURE__ */ new Link(/* @__PURE__ */ new Union([finiteString, nonFiniteLiterals]), numberFromString);
var BIGINT_PATTERN = "-?\\d+";
var isStringBigIntRegExp = /* @__PURE__ */ new globalThis.RegExp(`^${BIGINT_PATTERN}$`);
var REGEXP_PATTERN = "Symbol\\(([\\s\\S]*)\\)";
var isStringSymbolRegExp = /* @__PURE__ */ new globalThis.RegExp(`^${REGEXP_PATTERN}$`);
function collectIssues(checks, value, issues, ast, options) {
  for (let i = 0;i < checks.length; i++) {
    const check = checks[i];
    if (check._tag === "FilterGroup") {
      issues = collectIssues(check.checks, value, issues, ast, options);
      if (issues && (options.errors !== "all" || issues[issues.length - 1].filter.aborted)) {
        return issues;
      }
    } else {
      const issue = check.run(value, ast, options);
      if (issue) {
        const filter = new Filter(check, issue, value, options);
        if (issues)
          issues.push(filter);
        else
          issues = [filter];
        if (options.errors !== "all" || check.aborted) {
          return issues;
        }
      }
    }
  }
  return issues;
}
function getConstructorDescriptor(ast) {
  if (!isDeclaration(ast))
    return;
  const getDescriptor = ast.annotations?.[CONSTRUCTOR_ANNOTATION_KEY];
  return isFunction(getDescriptor) ? getDescriptor(ast.typeParameters) : undefined;
}
function isJsonLeaf(u) {
  return u === null || typeof u === "string" || typeof u === "boolean" || typeof u === "number" && globalThis.Number.isFinite(u);
}
function isStringTreeLeaf(u) {
  return u === undefined || typeof u === "string";
}
function isTree(u, isLeaf) {
  const cache = new WeakMap;
  const stack = [];
  outer:
    while (true) {
      if (typeof u !== "object" || u === null) {
        if (!isLeaf(u)) {
          return false;
        }
      } else {
        const value = u;
        const cached = cache.get(value);
        if (cached === false) {
          return false;
        }
        if (cached === undefined) {
          const isArray = Array.isArray(value);
          if (!isArray) {
            const prototype = Object.getPrototypeOf(value);
            if (prototype !== null && prototype !== Object.prototype && Object.getPrototypeOf(prototype) !== null) {
              return false;
            }
          }
          cache.set(value, false);
          stack.push({
            value,
            keys: isArray ? value.length : Object.keys(value),
            index: 0
          });
        }
      }
      while (stack.length > 0) {
        const frame = stack[stack.length - 1];
        const keys = frame.keys;
        if (typeof keys === "number") {
          if (frame.index < keys) {
            u = frame.value[frame.index++];
            continue outer;
          }
        } else if (frame.index < keys.length) {
          u = frame.value[keys[frame.index++]];
          continue outer;
        }
        cache.set(frame.value, true);
        stack.pop();
      }
      return true;
    }
}
function isJson(u) {
  return isTree(u, isJsonLeaf);
}
var Json = /* @__PURE__ */ new Declaration([], () => (input, ast, options) => isJson(input) ? sameExit : fail6(new InvalidType(ast, input, options)), {
  representation: {
    id: "effect/schema/Json",
    payload: null
  },
  expected: "JSON value",
  toCodecJson: () => {
    return;
  },
  toCodecStringTree: () => unknownToStringTree
});
var unknownToJson = /* @__PURE__ */ new Link(Json, /* @__PURE__ */ passthrough3());
var objectKeywordToJson = /* @__PURE__ */ new Link(/* @__PURE__ */ new Union([/* @__PURE__ */ new Arrays(false, [], [Json]), /* @__PURE__ */ new Objects([], [/* @__PURE__ */ new IndexSignature(string2, Json)])]), /* @__PURE__ */ passthrough3());
function isStringTree(u) {
  return isTree(u, isStringTreeLeaf);
}
var StringTree = /* @__PURE__ */ new Declaration([], () => (input, ast, options) => isStringTree(input) ? sameExit : fail6(new InvalidType(ast, input, options)), {
  expected: "StringTree",
  toCodecStringTree: () => {
    return;
  }
});
var unknownToStringTree = /* @__PURE__ */ new Link(StringTree, /* @__PURE__ */ passthrough3());

// node_modules/effect/dist/internal/schema/interpreter.js
var flatMapTransformation = (result, current, f) => isSameExit(result) ? f(current) : flatMapEager2(result, f);
function compileTransformation(transformation) {
  const apply = compileTransformationUnsafe(transformation);
  return (result, current, options) => {
    try {
      return apply(result, current, options);
    } catch (error) {
      return die3(error);
    }
  };
}
function compileTransformationUnsafe(transformation) {
  if (transformation._tag === "Middleware") {
    return (result, current, options) => {
      const transformed = isSameExit(result) ? transformation.decode(succeed6(toOption(current)), options) : transformation.decode(mapEager2(result, toOption), options);
      return fromOptionalEffect(transformed);
    };
  }
  const getter = transformation.decode;
  switch (getter._tag) {
    case "Passthrough":
      return (result, current) => isSameExit(result) ? succeed6(current) : result;
    case "Transform": {
      const transform = (value) => value === missing ? missingExit : succeed6(getter.transform(value));
      return (result, current) => flatMapTransformation(result, current, transform);
    }
    case "TransformOptional": {
      const transform = (value) => fromOptionExit(getter.transform(toOption(value)));
      return (result, current) => flatMapTransformation(result, current, transform);
    }
    case "TransformEffect":
      return (result, current, options) => flatMapTransformation(result, current, (value) => value === missing ? missingExit : getter.transform(value, options));
    case "TransformOptionalEffect":
      return (result, current, options) => flatMapTransformation(result, current, (value) => fromOptionalEffect(getter.transform(toOption(value), options)));
  }
}
var fromOptionalEffect = (effect) => flatMapEager2(effect, fromOptionExit);
var wrapEncoding = (ast, input, options, effect) => catchCause2(effect, (cause) => failCauseSync2(() => map3(cause, (issue) => new Encoding(ast, issue, input, options))));
function makeConstructorParser(descriptor, compile) {
  const transform = compileTransformation(descriptor.link.transformation);
  let sourceParser;
  return (input, options) => {
    if (input === missing)
      return missingExit;
    if (descriptor.isConstructed(input))
      return sameExit;
    const result = (sourceParser ??= compile(descriptor.link.to))(input, options);
    return transform(result, input, options);
  };
}
function withDefault2(ast, parser) {
  const defaultValue = ast.context.constructorDefault;
  return (input, options) => {
    if (input !== missing && input !== undefined)
      return parser(input, options);
    const result = defaultValue;
    if (effectIsExit(result) && result._tag === "Success") {
      const local = parser(result[args], options);
      return isSameExit(local) ? result : local;
    }
    return flatMapEager2(wrapEncoding(ast, input, options, result), (value) => {
      const local = parser(value, options);
      return isSameExit(local) ? succeed6(value) : local;
    });
  };
}
function compileField(ast, compile) {
  const parser = compile(ast);
  return ast.context?.constructorDefault === undefined ? parser : withDefault2(ast, parser);
}
function compile(ast, compile, compileField, base, specialize) {
  if (ast._tag === "Declaration") {
    for (const parameter of ast.typeParameters)
      compile(parameter);
  }
  const descriptor = compileField ? getConstructorDescriptor(ast) : undefined;
  const parser = descriptor ? makeConstructorParser(descriptor, compile) : base ?? ast.getParser(compile, compileField);
  const checks = ast.checks;
  const links = ast.encoding;
  const transformations = links?.map((link) => compileTransformation(link.transformation));
  const encodingChecks = ast.encodingChecks;
  if (!links && !checks && !encodingChecks) {
    return parser;
  }
  let encodingParsers;
  const parseChecks = (input, options) => {
    let result = parser(input, options);
    try {
      if (encodingChecks && !options.disableChecks) {
        if (effectIsExit(result)) {
          if (result._tag === "Success") {
            const output = isSameExit(result) ? input : result[args];
            if (input !== missing && output !== missing) {
              const issues = collectIssues(encodingChecks, input, undefined, ast, options);
              if (issues) {
                result = fail6(new Composite(ast, issues, input, options));
              }
            }
          }
        } else {
          result = flatMap3(result, (value) => {
            if (input !== missing && value !== missing) {
              const issues = collectIssues(encodingChecks, input, undefined, ast, options);
              if (issues) {
                return fail6(new Composite(ast, issues, input, options));
              }
            }
            return succeed5(value);
          });
        }
      }
      if (checks && !options.disableChecks) {
        if (effectIsExit(result)) {
          if (result._tag === "Success") {
            const value = isSameExit(result) ? input : result[args];
            if (value === missing)
              return result;
            const issues = collectIssues(checks, value, undefined, ast, options);
            if (issues) {
              result = fail6(new Composite(ast, issues, value, options));
            }
          }
        } else {
          result = flatMap3(result, (value) => {
            if (value !== missing) {
              const issues = collectIssues(checks, value, undefined, ast, options);
              if (issues) {
                return fail6(new Composite(ast, issues, value, options));
              }
            }
            return succeed5(value);
          });
        }
      }
      return result;
    } catch (error) {
      return die3(error);
    }
  };
  const parseLocal = specialize === undefined ? parseChecks : specialize(parseChecks);
  if (!links) {
    return parseLocal;
  }
  return (input, options) => {
    const parsers = encodingParsers ??= links.map((link) => compile(link.to));
    let current = input;
    let result = parsers[parsers.length - 1](input, options);
    for (let i = links.length - 1;i >= 0; i--) {
      result = transformations[i](result, current, options);
      if (i !== 0) {
        const next = parsers[i - 1];
        if (result._tag === "Success") {
          current = result[args];
          result = next(current, options);
        } else {
          result = flatMapEager2(result, (value) => {
            const nextResult = next(value, options);
            return isSameExit(nextResult) ? succeed6(value) : nextResult;
          });
        }
      }
    }
    if (result._tag === "Success") {
      const value = result[args];
      const local = parseLocal(value, options);
      return isSameExit(local) ? result : local;
    }
    result = wrapEncoding(ast, input, options, result);
    return flatMapEager2(result, (value) => {
      const local = parseLocal(value, options);
      return isSameExit(local) ? succeed6(value) : local;
    });
  };
}

// node_modules/effect/dist/internal/schema/compilerRegistry.js
var invalid2 = /* @__PURE__ */ Symbol();
var cache = /* @__PURE__ */ new WeakMap;
var compiler;
var compilerAdaptersEnabled = false;
var decodeChild = (ast) => compilerAdaptersEnabled ? lazyParser(resolve2, ast, "parser") : resolve2(ast).parser;
var makeChild = (ast) => compilerAdaptersEnabled ? lazyParser(resolve2, ast, "makeEffect") : resolve2(ast).makeEffect;
var makeField = (ast) => compileField(ast, makeChild);

class InterpretedEntry {
  ast;
  constructor(ast) {
    this.ast = ast;
  }
  get decodeEffect() {
    return this.cachedDecodeEffect ??= compile(this.ast, decodeChild);
  }
  get parser() {
    return this.decodeEffect;
  }
  get makeEffect() {
    return this.cachedMakeEffect ??= compile(this.ast, makeChild, makeField);
  }
}

class CompilerEntry extends InterpretedEntry {
  compiled;
  resolve;
  constructor(ast, compiled, resolve) {
    super(ast);
    this.compiled = compiled;
    this.resolve = resolve;
  }
  save(key, value) {
    Object.defineProperty(this, key, {
      value
    });
    return value;
  }
  operation(key) {
    const compiled = this.compiled;
    return typeof compiled === "function" ? compiled(this.ast, this.resolve, key) : compiled?.[key];
  }
  get is() {
    return this.save("is", this.operation("is"));
  }
  get decode() {
    return this.save("decode", this.operation("decode"));
  }
  get make() {
    return this.save("make", this.operation("make"));
  }
  get compiledMakeEffect() {
    return this.save("compiledMakeEffect", this.operation("makeEffect"));
  }
  get decodeEffect() {
    return this.save("decodeEffect", this.operation("decodeEffect") ?? compile(this.ast, (ast) => lazyParser(this.resolve, ast, "parser")));
  }
  get parser() {
    const decode = this.decode;
    return decode === undefined ? this.decodeEffect : this.save("parser", withDecode(decode, () => this.decodeEffect));
  }
  get makeEffect() {
    const makeEffect = this.compiledMakeEffect;
    if (makeEffect !== undefined)
      return this.save("makeEffect", makeEffect);
    const child = (ast) => lazyParser(this.resolve, ast, "makeEffect");
    return this.save("makeEffect", compile(this.ast, child, (ast) => compileField(ast, child)));
  }
}
function withDecode(fastDecode, decodeEffect) {
  let detailed;
  return (input, options) => {
    if (input !== missing) {
      try {
        const value = fastDecode(input, options);
        if (value !== invalid2)
          return value === input ? sameExit : succeed6(value);
      } catch (error) {
        return die3(error);
      }
    }
    return (detailed ??= decodeEffect())(input, options);
  };
}
function lazyParser(resolve, ast, operation) {
  const entry = resolve(ast);
  if (entry.compiled === undefined || Object.hasOwn(entry, operation)) {
    return entry[operation];
  }
  let parser;
  return (input, options) => (parser ??= entry[operation])(input, options);
}
function resolve2(ast) {
  const cached = cache.get(ast);
  if (cached !== undefined)
    return cached;
  const entry = compiler === undefined ? new InterpretedEntry(ast) : new CompilerEntry(ast, compiler(ast, resolve2), resolve2);
  cache.set(ast, entry);
  return entry;
}

// node_modules/effect/dist/SchemaParser.js
function makeEffect(schema) {
  const ast = schema.ast;
  let entry;
  return (input, options) => constructEffect(entry ??= resolve2(toType(ast)), input, constructorParseOptions(options));
}
function makeOption(schema) {
  const parser = makeEffect(schema);
  return (input, options) => exitToOption(runSyncExit2(parser(input, options)));
}
function make16(schema) {
  return makeConstructorSync(toType(schema.ast));
}
function is(schema) {
  return _is(schema.ast);
}
function makeIs(ast) {
  if (!compilerAdaptersEnabled) {
    const parser = asExit(run(ast));
    return (input) => {
      const exit = parser(input, defaultParseOptions);
      if (isSuccess3(exit))
        return true;
      getSchemaIssueOrThrow(exit.cause, "Type guard adapter can only return false for schema issues");
      return false;
    };
  }
  const entry = resolve2(ast);
  const guard = entry.is;
  if (guard !== undefined) {
    return (input) => {
      try {
        return guard(input, defaultParseOptions);
      } catch (error) {
        getSchemaIssueOrThrow(die2(error), "Type guard adapter can only return false for schema issues");
        return false;
      }
    };
  }
  const parser = entry.parser;
  return (input) => {
    const exit = runSyncExit2(parserResult(parser(input, defaultParseOptions), input));
    if (isSuccess3(exit))
      return true;
    getSchemaIssueOrThrow(exit.cause, "Type guard adapter can only return false for schema issues");
    return false;
  };
}
function _is(ast) {
  const typeAST = toType(ast);
  let guard = (input) => {
    guard = makeIs(typeAST);
    return guard(input);
  };
  return (input) => {
    return guard(input);
  };
}
function decodeUnknownEffect(schema, options) {
  const parser = run(schema.ast);
  return withParseOptions(parser, options);
}
function decodeUnknownOption(schema, options) {
  return asOption(decodeUnknownEffect(schema, options));
}
function decodeUnknownResult(schema, options) {
  return asResult(decodeUnknownEffect(schema, options));
}
function encodeUnknownEffect(schema, options) {
  const parser = run(flip2(schema.ast));
  return withParseOptions(parser, options);
}
function withParseOptions(parse, options) {
  return options === undefined ? parse : (input, overrides) => parse(input, overrides ? {
    ...options,
    ...overrides
  } : options);
}
var getValue = (value) => {
  if (value === missing) {
    return fail6(new InvalidValue);
  }
  return succeed5(value);
};
function run(ast) {
  return runWithCompiler(normalCompiler, ast);
}
function parserResult(result, input) {
  if (isSameExit(result)) {
    return succeed5(input);
  }
  if (!effectIsExit(result)) {
    return flatMapEager2(result, getValue);
  }
  return result[args] === missing ? getValue(missing) : result;
}
function runWithCompiler(compiler, ast) {
  let parser;
  return (input, options) => {
    return parserResult((parser ??= compiler(ast))(input, options ?? defaultParseOptions), input);
  };
}
function asExit(parser) {
  return (input, options) => runSyncExit2(parser(input, options));
}
function asOption(parser) {
  const parserExit = asExit(parser);
  return (input, options) => {
    const exit = parserExit(input, options);
    if (isSuccess3(exit)) {
      return some2(exit.value);
    }
    getSchemaIssueOrThrow(exit.cause, "Option adapter can only return none for schema issues");
    return none2();
  };
}
function exitToOption(exit) {
  if (isSuccess3(exit))
    return some2(exit.value);
  getSchemaIssueOrThrow(exit.cause, "Option adapter can only return none for schema issues");
  return none2();
}
function asResult(parser) {
  const parserExit = asExit(parser);
  return (input, options) => {
    const exit = parserExit(input, options);
    if (isSuccess3(exit)) {
      return succeed2(exit.value);
    }
    return fail2(getSchemaIssueOrThrow(exit.cause, "Result adapter can only return schema issues"));
  };
}
function runSync3(effect, message) {
  const exit = runSyncExit2(effect);
  if (isSuccess3(exit)) {
    return exit.value;
  }
  const issue = getSchemaIssueOrThrow(exit.cause, message);
  throw new Error("Schema validation failed", {
    cause: issue
  });
}
var constructorDefectMessage = "Constructor adapter can only throw schema issues";
function throwConstructorDefect(error) {
  throw new Error(constructorDefectMessage, {
    cause: die2(error)
  });
}
function makeConstructorSync(ast) {
  let entry;
  return (input, options) => constructSync(entry ??= resolve2(ast), input, options);
}
function constructorParseOptions(options) {
  return options?.disableChecks ? {
    ...options.parseOptions,
    disableChecks: true
  } : options?.parseOptions ?? defaultParseOptions;
}
function constructEffect(entry, input, options) {
  return parserResult(entry.makeEffect(input, options), input);
}
function constructSync(entry, input, options) {
  const parseOptions = constructorParseOptions(options);
  const make = compilerAdaptersEnabled ? entry.make : undefined;
  if (make !== undefined && input !== missing) {
    let output;
    try {
      output = make(input, parseOptions);
    } catch (error) {
      throwConstructorDefect(error);
    }
    if (output !== invalid2 && output !== missing)
      return output;
  }
  return runSync3(constructEffect(entry, input, parseOptions), constructorDefectMessage);
}
function makeClassSync(ast, input, options, construct) {
  const entry = resolve2(ast);
  const descriptor = getConstructorDescriptor(ast);
  if (descriptor === undefined || entry.make !== undefined || entry.compiledMakeEffect !== undefined) {
    return constructSync(entry, input, options);
  }
  if (descriptor.isConstructed(input))
    return input;
  const fields = constructSync((entry.resolve ?? resolve2)(descriptor.link.to), input, options);
  try {
    return construct(fields);
  } catch (error) {
    throwConstructorDefect(error);
  }
}
var normalCompiler = (ast) => resolve2(ast).parser;

// node_modules/effect/dist/internal/schema/make.js
var TypeId19 = "~effect/Schema/Schema";
var RebuildOptions = /* @__PURE__ */ Symbol();
var SchemaProto = {
  [TypeId19]: TypeId19,
  get make() {
    const value = make16(this);
    Object.defineProperty(this, "make", {
      value,
      enumerable: true
    });
    return value;
  },
  get makeEffect() {
    const value = makeEffect(this);
    Object.defineProperty(this, "makeEffect", {
      value,
      enumerable: true
    });
    return value;
  },
  get makeOption() {
    const value = makeOption(this);
    Object.defineProperty(this, "makeOption", {
      value,
      enumerable: true
    });
    return value;
  },
  pipe() {
    return pipeArguments(this, arguments);
  },
  annotate(annotations) {
    return this.rebuild(annotate(this.ast, annotations));
  },
  annotateKey(annotations) {
    return this.rebuild(annotateKey(this.ast, annotations));
  },
  check(...checks) {
    return this.rebuild(appendChecks(this.ast, checks));
  },
  rebuild(ast) {
    return make17(ast, this[RebuildOptions]);
  }
};
function make17(ast, options) {
  function Schema() {}
  const self = Object.setPrototypeOf(Schema, SchemaProto);
  if (options && (Object.hasOwn(options, "name") || Object.hasOwn(options, "length") || Object.hasOwn(options, "__proto__"))) {
    Object.defineProperties(self, Object.getOwnPropertyDescriptors({
      ...options
    }));
  } else {
    Object.assign(self, options);
  }
  self[RebuildOptions] = options;
  self.ast = ast;
  return self;
}

// node_modules/effect/dist/internal/jsonSchema.js
function getSubschemaKind(keyword) {
  switch (keyword) {
    case "$defs":
    case "properties":
    case "patternProperties":
    case "dependentSchemas":
      return "map";
    case "allOf":
    case "anyOf":
    case "oneOf":
    case "prefixItems":
      return "array";
    case "not":
    case "additionalProperties":
    case "propertyNames":
    case "unevaluatedProperties":
    case "items":
    case "contains":
    case "unevaluatedItems":
    case "if":
    case "then":
    case "else":
    case "contentSchema":
      return "schema";
  }
}

// node_modules/effect/dist/JsonPointer.js
function escapeToken(token) {
  return token.replace(/~/g, "~0").replace(/\//g, "~1");
}
function unescapeToken(token) {
  return token.replace(/~1/g, "/").replace(/~0/g, "~");
}
function formatUriFragmentToken(token) {
  return encodeURI(escapeToken(token)).replace(/#/g, "%23");
}
function decodeUriFragment(fragment) {
  if (fragment.length === 0 || fragment === "#")
    return "";
  if (!fragment.startsWith("#"))
    return;
  const encoded = fragment.slice(1);
  try {
    if (encodeURI(encoded).replace(/%25/g, "%").replace(/#/g, "%23") !== encoded)
      return;
    const pointer = decodeURIComponent(encoded);
    return pointer.startsWith("/") && !/~(?:[^01]|$)/.test(pointer) ? pointer : undefined;
  } catch {
    return;
  }
}

// node_modules/effect/dist/JsonSchema.js
function transformSchema(node, transform) {
  return walk(node, false, true);
  function walk(node, inheritedResource, isRoot = false) {
    if (!isObject(node))
      return node;
    const inEmbeddedResource = inheritedResource || !isRoot && createsResource(node.$id);
    const out = {};
    for (const key of Object.keys(node)) {
      const value = node[key];
      let transformed = value;
      switch (getSubschemaKind(key)) {
        case "map":
          transformed = mapObject(value, (value) => walk(value, inEmbeddedResource)) ?? value;
          break;
        case "array":
          transformed = Array.isArray(value) ? value.map((value) => walk(value, inEmbeddedResource)) : value;
          break;
        case "schema":
          transformed = walk(value, inEmbeddedResource);
      }
      assignProperty(out, key, transformed);
    }
    transform(out, inEmbeddedResource);
    return out;
  }
}
function rewriteRefs(schema, rewrite) {
  return transformSchema(schema, (schema) => {
    rewriteSchemaRef(schema, rewrite);
  });
}
function rewriteSchemaRef(schema, rewrite) {
  if (typeof schema.$ref === "string") {
    assignProperty(schema, "$ref", rewrite(schema.$ref, "$ref"));
  }
  if (typeof schema.$dynamicRef === "string") {
    assignProperty(schema, "$dynamicRef", rewrite(schema.$dynamicRef, "$dynamicRef"));
  }
}
function mapObject(value, f) {
  if (!isObject(value))
    return;
  const out = {};
  for (const key of Object.keys(value)) {
    assignProperty(out, key, f(value[key], key));
  }
  return out;
}
function createsResource(id) {
  return typeof id === "string" && id.length > 0 && id[0] !== "#";
}
var PRE_2020_TO_2020_COLLISIONS = ["$anchor", "$defs", "$dynamicAnchor", "$dynamicRef", "$vocabulary", "contentSchema", "dependentRequired", "dependentSchemas", "maxContains", "minContains", "prefixItems", "unevaluatedItems", "unevaluatedProperties"];
var DRAFT_07_TO_2020_COLLISIONS = [...PRE_2020_TO_2020_COLLISIONS, "deprecated"];
var OPEN_API_30_TO_2020_COLLISIONS = [...PRE_2020_TO_2020_COLLISIONS, "$comment", "$id", "$schema", "const", "contains", "contentEncoding", "contentMediaType", "else", "examples", "if", "patternProperties", "propertyNames", "then"];

// node_modules/effect/dist/internal/schema/toCodec.js
var toCodecJsonAST = /* @__PURE__ */ makeCodecDerivation(toCodecJsonASTStep);
function makeCodecDerivation(step, options) {
  const deriveBody = memoize((owner) => {
    const body = replaceContext(owner, undefined);
    const out = step(body, recur);
    return out === body ? null : out;
  });
  const recur = applyToSelfOrLastLinkEncodingIdempotent((ast) => {
    const derived = deriveBody(getContextOwner(ast));
    if (derived === null)
      return ast;
    const out = replaceContext(derived, ast.context);
    return ast.context === undefined ? out : replaceContextLastLink(out, withoutConstructorDefault(ast.context));
  }, options);
  return recur;
}
function withoutConstructorDefault(context) {
  return context.constructorDefault === undefined ? context : new Context(context.isOptional, context.isMutable, undefined, context.annotations);
}
function validateCanonicalObjectPropertyNames(ast) {
  if (ast.propertySignatures.some((ps) => typeof ps.name !== "string")) {
    throw new globalThis.Error("Objects property names must be strings", {
      cause: ast
    });
  }
}
function makeReorder(getPriority) {
  return (types) => {
    const sortedTypes = [...types].sort((a, b) => getPriority(toEncoded(a)) - getPriority(toEncoded(b)));
    const orderChanged = sortedTypes.some((ast, index) => ast !== types[index]);
    if (!orderChanged)
      return types;
    return sortedTypes;
  };
}
var toCodecJsonReorder = /* @__PURE__ */ makeReorder((ast) => {
  switch (ast._tag) {
    case "BigInt":
    case "Symbol":
    case "UniqueSymbol":
      return 0;
    default:
      return 1;
  }
});
function toCodecJsonASTStep(ast, recur) {
  switch (ast._tag) {
    case "Declaration": {
      const getLink = ast.annotations?.toCodecJson ?? ast.annotations?.toCodec;
      if (!isFunction(getLink)) {
        return replaceEncoding(ast, [unknownToJson]);
      }
      const typeParameters = ast.typeParameters.map((tp) => make17(toEncoded(tp)));
      const link = getLink(typeParameters);
      return link === undefined ? ast : replaceEncoding(ast, [mapLink(link, recur)]);
    }
    case "Unknown":
      return replaceEncoding(ast, [unknownToJson]);
    case "ObjectKeyword":
      return replaceEncoding(ast, [objectKeywordToJson]);
    case "Undefined":
    case "Void":
    case "Literal":
    case "Number":
      return ast.toCodecJson();
    case "UniqueSymbol":
    case "Symbol":
    case "BigInt":
      return ast.toCodecStringTree();
    case "Objects": {
      validateCanonicalObjectPropertyNames(ast);
      return ast.recur(recur, parameterFromString);
    }
    case "Union": {
      const sortedTypes = toCodecJsonReorder(ast.types);
      if (sortedTypes !== ast.types) {
        return new Union(sortedTypes, ast.options, ast.annotations, ast.checks, ast.encoding, ast.context, ast.encodingChecks).recur(recur);
      }
      return ast.recur(recur);
    }
    case "Arrays":
    case "Suspend":
      return ast.recur(recur);
  }
  return ast;
}
function toCodecStringTree(schema) {
  return make17(toCodecStringTreeAST(schema.ast), {
    schema
  });
}
var toStringTreeReorder = /* @__PURE__ */ makeReorder((ast) => {
  switch (ast._tag) {
    case "Null":
    case "Boolean":
    case "Number":
    case "BigInt":
    case "Symbol":
    case "UniqueSymbol":
      return 0;
    default:
      return 1;
  }
});
function toCodecStringTreeASTStep(ast, recur, onMissingAnnotation) {
  switch (ast._tag) {
    case "Declaration": {
      const typeParameters = ast.typeParameters.map((tp) => make17(recur(toEncoded(tp))));
      const getStringTreeLink = ast.annotations?.toCodecStringTree;
      if (isFunction(getStringTreeLink)) {
        const link = getStringTreeLink(typeParameters);
        if (link === undefined)
          return ast;
        return replaceEncoding(ast, [mapLink(link, recur)]);
      }
      const getJsonLink = ast.annotations?.toCodecJson;
      const jsonLink = isFunction(getJsonLink) ? getJsonLink(typeParameters) : undefined;
      const getLink = jsonLink === undefined ? ast.annotations?.toCodec : undefined;
      const link = jsonLink ?? (isFunction(getLink) ? getLink(typeParameters) : undefined);
      return link === undefined ? onMissingAnnotation(ast) : replaceEncoding(ast, [mapLink(link, recur)]);
    }
    case "Null":
      return replaceEncoding(ast, [nullToString]);
    case "Boolean":
      return replaceEncoding(ast, [booleanToString]);
    case "Unknown":
    case "ObjectKeyword":
      return replaceEncoding(ast, [unknownToStringTree]);
    case "Enum":
    case "Number":
    case "Literal":
    case "UniqueSymbol":
    case "Symbol":
    case "BigInt":
      return ast.toCodecStringTree();
    case "Objects": {
      validateCanonicalObjectPropertyNames(ast);
      return ast.recur(recur, parameterFromString);
    }
    case "Union": {
      const sortedTypes = toStringTreeReorder(ast.types);
      if (sortedTypes !== ast.types) {
        return new Union(sortedTypes, ast.options, ast.annotations, ast.checks, ast.encoding, ast.context, ast.encodingChecks).recur(recur);
      }
      return ast.recur(recur);
    }
    case "Arrays":
    case "Suspend":
      return ast.recur(recur);
  }
  return ast;
}
var nullToString = /* @__PURE__ */ new Link(/* @__PURE__ */ new Literal("null"), /* @__PURE__ */ new Transformation(/* @__PURE__ */ transform(() => null), /* @__PURE__ */ transform(() => "null")));
var booleanToString = /* @__PURE__ */ new Link(/* @__PURE__ */ new Union([/* @__PURE__ */ new Literal("true"), /* @__PURE__ */ new Literal("false")]), /* @__PURE__ */ new Transformation(/* @__PURE__ */ transform((s) => s === "true"), /* @__PURE__ */ String3()));
var arrayFromSingleTransformation = /* @__PURE__ */ new Transformation(/* @__PURE__ */ transform((input) => typeof input === "string" ? [input] : input), /* @__PURE__ */ passthrough2());
var isCodecArrayFromSingleLink = (link) => link.transformation === arrayFromSingleTransformation;
var toCodecStringTreeAST = /* @__PURE__ */ makeCodecDerivation((ast, recur) => toCodecStringTreeASTStep(ast, recur, (ast) => {
  throw new globalThis.Error("Missing structural codec for StringTree", {
    cause: ast
  });
}), {
  stopAt: isCodecArrayFromSingleLink
});

// node_modules/effect/dist/RegExp.js
var RegExp2 = globalThis.RegExp;
var escape = (string) => string.replace(/[/\\^$*+?.()|[\]{}]/g, "\\$&");

// node_modules/effect/dist/internal/errors.js
function errorWithPath(message, path) {
  if (path.length > 0) {
    message += `
  at ${formatPath(path)}`;
  }
  return new Error(message);
}

// node_modules/effect/dist/internal/schema/toJsonSchemaDocument.js
function formatDefinitionReference(key) {
  return `#/$defs/${formatUriFragmentToken(key)}`;
}
var jsonSchemaAnnotationExcludedKeys = /* @__PURE__ */ new Set([...annotationExcludedKeys, IDENTIFIER_FALLBACK_KEY, ...jsonSchemaAnnotationKeys]);
function collectJsonSchemaAnnotations(annotations, options) {
  if (annotations === undefined)
    return;
  const out = {};
  for (const key of ["title", "description", "format", "contentEncoding", "contentMediaType"]) {
    const value = annotations[key];
    if (typeof value === "string")
      out[key] = value;
  }
  for (const key of ["readOnly", "writeOnly"]) {
    const value = annotations[key];
    if (typeof value === "boolean")
      out[key] = value;
  }
  const expected = annotations.expected;
  if (out.description === undefined && options?.generateDescriptions === true && typeof expected === "string") {
    out.description = expected;
  }
  const defaultValue = annotations.default;
  if (isJson(defaultValue))
    out.default = defaultValue;
  const examples = annotations.examples;
  if (Array.isArray(examples) && isJson(examples))
    out.examples = examples;
  const contentSchema = annotations.contentSchema;
  if (isJson(contentSchema))
    out.contentSchema = contentSchema;
  if (options?.includeAnnotationKey !== undefined) {
    for (const [key, value] of Object.entries(annotations)) {
      if (jsonSchemaAnnotationExcludedKeys.has(key) || !options.includeAnnotationKey(key)) {
        continue;
      }
      if (isJson(value))
        assignProperty(out, key, value);
    }
  }
  return Object.keys(out).length === 0 ? undefined : out;
}
function extractJsonSchemaNumberType(schema) {
  let type = schema.type === "number" || schema.type === "integer" ? schema.type : undefined;
  let out = schema;
  if (type !== undefined) {
    out = {
      ...schema
    };
    delete out.type;
  }
  if (Array.isArray(out.allOf)) {
    const members = [];
    let changed = false;
    for (const member of out.allOf) {
      const extracted = extractJsonSchemaNumberType(member);
      if (extracted.type !== undefined) {
        changed = true;
        if (type === undefined || extracted.type === "integer")
          type = extracted.type;
      }
      if (Object.keys(extracted.schema).length > 0)
        members.push(extracted.schema);
    }
    if (changed) {
      const {
        allOf: _,
        ...rest
      } = out;
      out = members.length === 0 ? rest : {
        ...rest,
        allOf: members
      };
    }
  }
  return {
    type,
    schema: out
  };
}
function isJsonSchemaNumberEncoding(schema) {
  if (!Array.isArray(schema.anyOf) || schema.anyOf.length !== 2 || schema.anyOf[0]?.type !== "number")
    return false;
  const special = schema.anyOf[1];
  return special?.type === "string" && Array.isArray(special.enum) && special.enum.length === 3 && special.enum.includes("NaN") && special.enum.includes("Infinity") && special.enum.includes("-Infinity");
}
var inlineableCheckKeywords = "|type|format|pattern|multipleOf|minimum|maximum|exclusiveMinimum|exclusiveMaximum|minLength|maxLength|minItems|maxItems|uniqueItems|minProperties|maxProperties|propertyNames|";
function hasOnlyKeywords(schema, allowed) {
  return Object.keys(schema).every((key) => allowed.includes(`|${key}|`));
}
function hasNoCollisions(left, rightKeys) {
  return typeof left.$ref !== "string" && rightKeys.every((key) => !Object.hasOwn(left, key));
}
var lowerBoundKeywords = "|minimum|exclusiveMinimum|minLength|minItems|minProperties|";
var upperBoundKeywords = "|maximum|exclusiveMaximum|maxLength|maxItems|maxProperties|";
function mergeInlineCheck(left, right, rightKeys) {
  if (typeof left.$ref === "string")
    return;
  const out = {
    ...left,
    ...right
  };
  for (const key of rightKeys) {
    if (!Object.hasOwn(left, key))
      continue;
    const a = left[key];
    const b = right[key];
    if (typeof a !== "number" || typeof b !== "number")
      return;
    if (lowerBoundKeywords.includes(`|${key}|`))
      out[key] = Math.max(a, b);
    else if (upperBoundKeywords.includes(`|${key}|`))
      out[key] = Math.min(a, b);
    else
      return;
  }
  if (typeof out.minimum === "number" && typeof out.exclusiveMinimum === "number") {
    delete out[out.exclusiveMinimum >= out.minimum ? "minimum" : "exclusiveMinimum"];
  }
  if (typeof out.maximum === "number" && typeof out.exclusiveMaximum === "number") {
    delete out[out.exclusiveMaximum <= out.maximum ? "maximum" : "exclusiveMaximum"];
  }
  return out;
}
var promotableAnnotationKeywords = "|title|description|default|examples|readOnly|writeOnly|";
var inlineableAnnotatedCheckKeywords = inlineableCheckKeywords + promotableAnnotationKeywords;
function appendJsonSchema(left, right, inlineCheck) {
  if (Object.keys(left).length === 0)
    return right;
  const rightKeys = Object.keys(right);
  if (rightKeys.length === 0)
    return left;
  const leftType = left.type === "number" || left.type === "integer" ? left.type : undefined;
  const isNumberEncoding = isJsonSchemaNumberEncoding(left);
  if (leftType !== undefined || isNumberEncoding) {
    const extracted = extractJsonSchemaNumberType(right);
    if (extracted.type !== undefined) {
      const type = leftType === "integer" || extracted.type === "integer" ? "integer" : "number";
      const base = {
        ...left,
        type
      };
      if (isNumberEncoding)
        delete base.anyOf;
      const extractedKeys = Object.keys(extracted.schema);
      if (extractedKeys.length === 0)
        return base;
      return hasOnlyKeywords(extracted.schema, promotableAnnotationKeywords) && hasNoCollisions(base, extractedKeys) ? {
        ...base,
        ...extracted.schema
      } : appendJsonSchema(base, extracted.schema, inlineCheck);
    }
  }
  if (inlineCheck) {
    const merged = mergeInlineCheck(left, right, rightKeys);
    if (merged !== undefined)
      return merged;
  }
  const members = Array.isArray(right.allOf) && rightKeys.length === 1 ? right.allOf : [right];
  if (Array.isArray(left.allOf)) {
    return {
      ...left,
      allOf: [...left.allOf, ...members]
    };
  }
  if (typeof left.$ref === "string") {
    return {
      allOf: [left, ...members]
    };
  }
  return {
    ...left,
    allOf: members
  };
}
function isExact(exactness, seen = new Set) {
  if (typeof exactness === "boolean")
    return exactness;
  if (seen.has(exactness))
    return true;
  seen.add(exactness);
  return exactness.every((dependency) => isExact(dependency, seen));
}
function isApproximateCheckOutput(output) {
  return Array.isArray(output);
}
function compileJsonSchema(representations, rootPaths, references, options) {
  const numberKeyPattern = `^(?:${FINITE_PATTERN}|Infinity|-Infinity|NaN)$`;
  const compiledDefinitions = new Map;
  const definitionAliases = new Map;
  const compiledRepresentations = new WeakMap;
  const pendingOneOf = new Map;
  const fallbackDefinitions = new Map;
  const referenceKeys = Object.keys(references);
  for (const key of referenceKeys) {
    compileDefinition(key, ["references", key]);
  }
  const compiledSchemas = map(representations, (representation, index) => recur(representation, rootPaths[index], []));
  for (const {
    branches,
    schemas
  } of pendingOneOf.values()) {
    if (!isExact(branches)) {
      for (const schema of schemas) {
        if (Array.isArray(schema.oneOf)) {
          schema.anyOf = schema.oneOf;
          delete schema.oneOf;
        }
      }
    }
  }
  for (const key of referenceKeys) {
    const representation = references[key];
    const fallback = getIdentifierFallback(representation);
    if (fallback === undefined)
      continue;
    const schema = compiledDefinitions.get(key).schema;
    const candidates = fallbackDefinitions.get(fallback);
    const match = candidates?.find((candidate) => equals(compiledDefinitions.get(candidate).schema, schema));
    if (match === undefined) {
      if (candidates === undefined)
        fallbackDefinitions.set(fallback, [key]);
      else
        candidates.push(key);
    } else {
      definitionAliases.set(key, match);
    }
  }
  const schemas = map(compiledSchemas, finalizeJsonSchema);
  const definitions = {};
  for (const key of referenceKeys) {
    if (!definitionAliases.has(key)) {
      assignProperty(definitions, key, finalizeJsonSchema(compiledDefinitions.get(key).schema));
    }
  }
  return {
    dialect: "draft-2020-12",
    schemas,
    definitions
  };
  function registerPendingOneOf(schema) {
    if (Array.isArray(schema.oneOf))
      pendingOneOf.get(schema.oneOf)?.schemas.push(schema);
    return schema;
  }
  function compileAnnotatedMember(member, path, dependencies) {
    const schema = recur(member.type, [...path, "type"], dependencies);
    const annotations = collectJsonSchemaAnnotations(member.annotations, options);
    return annotations === undefined ? schema : registerPendingOneOf(appendJsonSchema(schema, annotations));
  }
  function compileDefinition(key, path) {
    if (!Object.hasOwn(references, key)) {
      throw errorWithPath(`Invalid reference ${key}`, [...path, "$ref"]);
    }
    const cached = compiledDefinitions.get(key);
    if (cached !== undefined)
      return cached;
    const result = {
      schema: {},
      dependencies: []
    };
    compiledDefinitions.set(key, result);
    result.schema = recur(references[key], ["references", key], result.dependencies);
    return result;
  }
  function finalizeJsonSchema(schema) {
    return rewriteRefs(schema, ($ref) => {
      const pointer = decodeUriFragment($ref);
      if (pointer === undefined) {
        if (/^#(?:\/|%2f)/i.test($ref)) {
          throw new Error(`Invalid JSON Pointer URI fragment ${JSON.stringify($ref)}`);
        }
        return $ref;
      }
      if (!pointer.startsWith("/$defs/"))
        return $ref;
      const separator = pointer.indexOf("/", 7);
      const canonical = definitionAliases.get(unescapeToken(pointer.slice(7, separator < 0 ? undefined : separator)));
      if (canonical === undefined)
        return $ref;
      return $ref.replace(/^#(?:\/|%2f).*?(?:\/|%2f).*?(?=\/|%2f|$)/i, formatDefinitionReference(canonical));
    });
  }
  function getIdentifierFallback(representation) {
    if (representation._tag === "Reference")
      return;
    const annotations = representation.checks.length === 0 ? representation.annotations : representation.checks[representation.checks.length - 1].annotations;
    return typeof annotations?.identifier !== "string" && typeof annotations?.[IDENTIFIER_FALLBACK_KEY] === "string" ? annotations[IDENTIFIER_FALLBACK_KEY] : undefined;
  }
  function compileCheck(check, type, path, dependencies) {
    const annotations = check.annotations;
    const callback = annotations?.toJsonSchema;
    if (callback !== undefined) {
      const schemas = check.representation?.schemas?.map((schema, index) => recur(schema, [...path, "representation", "schemas", index], dependencies)) ?? [];
      const result = callback({
        type,
        schemas
      });
      const approximate = isApproximateCheckOutput(result);
      if (approximate) {
        dependencies.push(false);
      }
      const fragment = approximate ? result[0] : result;
      const ordinary = collectJsonSchemaAnnotations(annotations, options);
      const schema = ordinary === undefined ? fragment : {
        ...fragment,
        ...ordinary
      };
      const allowed = ordinary === undefined ? inlineableCheckKeywords : inlineableAnnotatedCheckKeywords;
      return [schema, check._tag === "Filter" && hasOnlyKeywords(schema, allowed) && (ordinary === undefined || hasOnlyKeywords(ordinary, promotableAnnotationKeywords)) ? true : undefined];
    }
    if (check._tag === "Filter") {
      dependencies.push(false);
      return;
    }
    const schemas = check.checks.flatMap((child, index) => {
      const result = compileCheck(child, type, [...path, "checks", index], dependencies);
      return result === undefined ? [] : [result[0]];
    });
    if (schemas.length === 0)
      return;
    const ordinary = collectJsonSchemaAnnotations(annotations, options);
    const schema = {
      allOf: schemas
    };
    return [ordinary === undefined ? schema : {
      ...schema,
      ...ordinary
    }];
  }
  function recur(representation, path, dependencies) {
    if (representation._tag === "Reference") {
      dependencies.push(compileDefinition(representation.$ref, path).dependencies);
      return {
        $ref: formatDefinitionReference(representation.$ref)
      };
    }
    const cached = compiledRepresentations.get(representation);
    if (cached !== undefined) {
      dependencies.push(cached.dependencies);
      return cached.schema;
    }
    const local = [];
    dependencies.push(local);
    let output = {
      ...on(representation, path, local),
      ...collectJsonSchemaAnnotations(representation.annotations, options)
    };
    if (representation._tag === "String" && representation.content !== undefined) {
      const content = representation.content;
      output.contentMediaType = content.mediaType;
      delete output.contentSchema;
      if (content.schema !== undefined) {
        output.contentSchema = recur(content.schema, [...path, "content", "schema"], []);
      }
    }
    for (let index = 0;index < representation.checks.length; index++) {
      const type = typeof output.type === "string" && isJsonSchemaType(output.type) ? output.type : undefined;
      const check = compileCheck(representation.checks[index], type, [...path, "checks", index], local);
      if (check !== undefined)
        output = appendJsonSchema(output, ...check);
    }
    compiledRepresentations.set(representation, {
      schema: output,
      dependencies: local
    });
    return registerPendingOneOf(output);
  }
  function on(representation, path, dependencies) {
    switch (representation._tag) {
      case "Any":
      case "Unknown":
        return {};
      case "ObjectKeyword":
        return {
          anyOf: [{
            type: "object"
          }, {
            type: "array"
          }]
        };
      case "Void":
      case "Undefined":
      case "Null":
        return {
          type: "null"
        };
      case "BigInt":
        return {
          type: "string",
          allOf: [{
            pattern: "^-?\\d+$"
          }]
        };
      case "Symbol":
        return {
          type: "string",
          allOf: [{
            pattern: "^Symbol\\(([\\s\\S]*)\\)$"
          }]
        };
      case "UniqueSymbol":
        return globalThis.Symbol.keyFor(representation.symbol) === undefined ? {
          not: {}
        } : {
          type: "string",
          enum: [globalThis.String(representation.symbol)]
        };
      case "Declaration":
        dependencies.push(false);
        return {};
      case "Suspend":
        return recur(representation.thunk, [...path, "thunk"], dependencies);
      case "Never":
        return {
          not: {}
        };
      case "String":
        return {
          type: "string"
        };
      case "Number":
        return {
          anyOf: [{
            type: "number"
          }, {
            type: "string",
            enum: ["NaN", "Infinity", "-Infinity"]
          }]
        };
      case "Boolean":
        return {
          type: "boolean"
        };
      case "Literal": {
        const literal = representation.literal;
        return typeof literal === "bigint" ? {
          type: "string",
          enum: [globalThis.String(literal)]
        } : {
          type: typeof literal,
          enum: [literal]
        };
      }
      case "Enum": {
        const types = representation.enums.map(([title, literal]) => ({
          type: typeof literal,
          enum: [literal],
          title
        }));
        return types.length === 0 ? {
          not: {}
        } : {
          anyOf: types
        };
      }
      case "TemplateLiteral": {
        const {
          exact,
          pattern
        } = getTemplateLiteralPattern(representation.parts);
        if (!exact)
          dependencies.push(false);
        return {
          type: "string",
          pattern
        };
      }
      case "Arrays": {
        const out = {
          type: "array"
        };
        let minItems = representation.elements.length;
        const prefixItems = representation.elements.map((element, index) => {
          if (element.isOptional)
            minItems--;
          return compileAnnotatedMember(element, [...path, "elements", index], dependencies);
        });
        if (prefixItems.length > 0) {
          out.prefixItems = prefixItems;
          out.maxItems = representation.elements.length;
          if (minItems > 0)
            out.minItems = minItems;
        } else {
          out.items = false;
        }
        if (representation.rest.length === 1) {
          delete out.maxItems;
          const rest = recur(representation.rest[0], [...path, "rest", 0], dependencies);
          if (Object.keys(rest).length > 0)
            out.items = rest;
          else
            delete out.items;
        } else if (representation.rest.length > 1) {
          delete out.maxItems;
          delete out.items;
          out.minItems = minItems + representation.rest.length - 1;
          dependencies.push(false);
        }
        return out;
      }
      case "Objects":
        return compileObjects(representation, path, dependencies);
      case "Union": {
        const branches = [];
        const types = representation.types.map((type, index) => recur(type, [...path, "types", index], branches));
        dependencies.push(branches);
        if (types.length === 0)
          return {
            not: {}
          };
        if (representation.options?.mode === "oneOf") {
          pendingOneOf.set(types, {
            branches,
            schemas: []
          });
          return {
            oneOf: types
          };
        }
        if (types.length > 1) {
          const compacted = compactEnums(types);
          if (compacted !== undefined)
            return compacted;
        }
        return {
          anyOf: types.flatMap((type) => Array.isArray(type.anyOf) && Object.keys(type).length === 1 ? type.anyOf : [type])
        };
      }
    }
  }
  function compileObjects(representation, path, dependencies) {
    const {
      indexSignatures,
      propertySignatures
    } = representation;
    if (propertySignatures.length === 0 && indexSignatures.length === 0)
      return {
        not: {
          type: "null"
        }
      };
    const out = {
      type: "object"
    };
    const properties = {};
    const required = [];
    for (const [index, property] of propertySignatures.entries()) {
      const propertyPath = [...path, "propertySignatures", index];
      if (typeof property.name !== "string") {
        throw errorWithPath("Objects property names must be strings", [...propertyPath, "name"]);
      }
      assignProperty(properties, property.name, compileAnnotatedMember(property, propertyPath, dependencies));
      if (!property.isOptional)
        required.push(property.name);
    }
    if (propertySignatures.length > 0)
      out.properties = properties;
    if (required.length > 0)
      out.required = required;
    const indexes = indexSignatures.map((signature, index) => {
      const indexPath = [...path, "indexSignatures", index];
      const schema = recur(signature.type, [...indexPath, "type"], dependencies);
      const type = equals(schema, {
        not: {}
      }) ? false : schema;
      const patterns = getParameterPatterns(signature.parameter, [...indexPath, "parameter"], new Set);
      if (patterns === undefined)
        dependencies.push(false);
      return {
        type,
        patterns
      };
    });
    const patternProperties = {};
    for (const {
      patterns,
      type
    } of indexes) {
      for (const pattern of patterns ?? []) {
        const previous = patternProperties[pattern];
        assignProperty(patternProperties, pattern, previous === undefined ? type : previous === false || type === false ? false : registerPendingOneOf(appendJsonSchema(previous, type)));
      }
    }
    const hasPatternProperties = Object.keys(patternProperties).length > 0;
    if (hasPatternProperties)
      out.patternProperties = patternProperties;
    const additionalPropertySchemas = indexes.filter(({
      patterns
    }) => patterns?.length === 0).map(({
      type
    }) => type);
    const hasUnrepresentableIndexPattern = indexes.some(({
      patterns
    }) => patterns === undefined);
    if (hasUnrepresentableIndexPattern && options?.onExcessProperty === "error") {
      const propertyNames = [];
      if (propertySignatures.length > 0)
        propertyNames.push({
          enum: Object.keys(properties)
        });
      for (const [index, signature] of indexSignatures.entries()) {
        propertyNames.push(getPropertyNameSchema(signature.parameter, [...path, "indexSignatures", index, "parameter"], dependencies, new Set));
      }
      out.propertyNames = propertyNames.length === 1 ? propertyNames[0] : {
        anyOf: propertyNames
      };
      const values = indexes.map(({
        type
      }) => type);
      out.additionalProperties = values.length === 1 ? values[0] : {
        anyOf: values
      };
      if (additionalPropertySchemas.length > 0) {
        out.allOf = additionalPropertySchemas.map((type) => ({
          type: "object",
          additionalProperties: type
        }));
      }
    } else if (additionalPropertySchemas.length === 0) {
      out.additionalProperties = hasUnrepresentableIndexPattern || options?.onExcessProperty !== "error";
    } else if (additionalPropertySchemas.length === 1 && propertySignatures.length === 0 && !hasPatternProperties) {
      out.additionalProperties = additionalPropertySchemas[0];
    } else {
      out.allOf = additionalPropertySchemas.map((type) => ({
        type: "object",
        additionalProperties: type
      }));
    }
    if (typeof out.additionalProperties === "object" && out.additionalProperties !== null && Object.keys(out.additionalProperties).length === 0) {
      delete out.additionalProperties;
    }
    return out;
  }
  function getPropertyNameSchema(parameter, path, dependencies, seenReferences) {
    switch (parameter._tag) {
      case "Number":
        return {
          type: "string",
          pattern: numberKeyPattern
        };
      case "Reference": {
        if (seenReferences.has(parameter.$ref))
          return {
            type: "string"
          };
        return getPropertyNameSchema(references[parameter.$ref], ["references", parameter.$ref], dependencies, new Set(seenReferences).add(parameter.$ref));
      }
      case "Union":
        return {
          anyOf: parameter.types.map((type) => getPropertyNameSchema(type, path, dependencies, seenReferences))
        };
      default:
        return recur(parameter, path, dependencies);
    }
  }
  function getParameterPatterns(parameter, path, seenReferences) {
    switch (parameter._tag) {
      case "Reference": {
        compileDefinition(parameter.$ref, path);
        if (seenReferences.has(parameter.$ref))
          return;
        const next = new Set(seenReferences).add(parameter.$ref);
        return getParameterPatterns(references[parameter.$ref], ["references", parameter.$ref], next);
      }
      case "String": {
        if (parameter.checks.length === 0)
          return [];
        if (parameter.checks.length !== 1 || parameter.checks[0]._tag !== "Filter" || parameter.checks[0].annotations?.toJsonSchema === undefined) {
          return;
        }
        const dependencies = [];
        const schema = recur(parameter, path, dependencies);
        if (!isExact(dependencies))
          return;
        return schema.type === "string" && typeof schema.pattern === "string" && hasOnlyKeywords(schema, "|type|pattern|title|description|default|examples|readOnly|writeOnly|") ? [schema.pattern] : undefined;
      }
      case "TemplateLiteral": {
        if (parameter.checks.length > 0)
          return;
        const {
          exact,
          pattern
        } = getTemplateLiteralPattern(parameter.parts);
        return exact ? [pattern] : undefined;
      }
      case "Union": {
        if (parameter.types.length === 0 || parameter.checks.length > 0 || parameter.options?.mode === "oneOf") {
          return;
        }
        const patterns = [];
        for (let index = 0;index < parameter.types.length; index++) {
          const memberPatterns = getParameterPatterns(parameter.types[index], [...path, "types", index], seenReferences);
          if (memberPatterns === undefined)
            return;
          if (memberPatterns.length === 0)
            return [];
          patterns.push(...memberPatterns);
        }
        return patterns;
      }
      case "Number":
        return parameter.checks.length === 0 ? [numberKeyPattern] : undefined;
      default:
        throw errorWithPath(`Invalid index signature parameter ${parameter._tag}`, path);
    }
  }
  function getTemplateLiteralPattern(parts) {
    const activeReferences = new Set;
    let exact = true;
    const pattern = `^${parts.map(getPartPattern).join("")}$`;
    return {
      pattern,
      exact
    };
    function getPartPattern(part) {
      if (part._tag !== "Reference" && part.checks.length > 0)
        exact = false;
      switch (part._tag) {
        case "Reference": {
          if (!Object.hasOwn(references, part.$ref)) {
            throw errorWithPath(`Invalid reference ${part.$ref}`, []);
          }
          if (activeReferences.has(part.$ref)) {
            throw errorWithPath(`Invalid recursive TemplateLiteral part ${part.$ref}`, []);
          }
          activeReferences.add(part.$ref);
          const pattern = getPartPattern(references[part.$ref]);
          activeReferences.delete(part.$ref);
          return pattern;
        }
        case "Literal":
          return getLiteralPattern(part.literal);
        case "Enum":
          return getAlternationPattern(part.enums.map(([_, value]) => getLiteralPattern(value)));
        case "String":
          return STRING_PATTERN;
        case "Number":
          return FINITE_PATTERN;
        case "BigInt":
          return "-?\\d+";
        case "TemplateLiteral":
          return part.parts.map(getPartPattern).join("");
        case "Union":
          if (part.types.length > 0 && part.options?.mode === "oneOf")
            exact = false;
          return getAlternationPattern(part.types.map(getPartPattern));
        default:
          throw errorWithPath(`Invalid TemplateLiteral part ${part._tag}`, []);
      }
    }
  }
}
function getLiteralPattern(value) {
  return escape(globalThis.String(value));
}
function getAlternationPattern(patterns) {
  return patterns.length === 0 ? "(?!)" : `(?:${patterns.join("|")})`;
}
function isJsonSchemaType(input) {
  return input === "string" || input === "number" || input === "boolean" || input === "array" || input === "object" || input === "null" || input === "integer";
}
function compactEnums(schemas) {
  let sharedType = undefined;
  const values = [];
  for (const schema of schemas) {
    const keys = Object.keys(schema);
    if (keys.length !== 2 || schema.type === undefined || !Array.isArray(schema.enum) || schema.enum.length === 0) {
      return;
    }
    if (sharedType === undefined)
      sharedType = schema.type;
    else if (schema.type !== sharedType)
      return;
    for (const value of schema.enum) {
      if (values.includes(value))
        return;
      values.push(value);
    }
  }
  return {
    type: sharedType,
    enum: values
  };
}
function toJsonSchemaDocument(document, options) {
  const output = compileJsonSchema([document.representation], [["representation"]], document.references, options);
  return {
    dialect: output.dialect,
    schema: output.schemas[0],
    definitions: output.definitions
  };
}

// node_modules/effect/dist/internal/schema/toRepresentation.js
var defaultReferencePolicy = ({
  identifier
}) => identifier;
function annotationsField(annotations) {
  return annotations === undefined ? undefined : {
    annotations
  };
}
function toRepresentation(ast, options) {
  const {
    references,
    representations
  } = toRepresentations([ast], options);
  return {
    representation: representations[0],
    references
  };
}
function toRepresentations(asts, options) {
  const references = {};
  const usedReferences = new Set;
  const candidates = new Map;
  for (const ast of asts)
    visit(ast);
  const referencePolicy = options?.referencePolicy ?? defaultReferencePolicy;
  for (const variants of candidates.values()) {
    for (const candidate of variants) {
      const requestedReference = referencePolicy({
        ast: candidate.ast,
        occurrences: candidate.occurrences,
        identifier: candidate.identifier
      });
      if (requestedReference !== undefined) {
        const separator = requestedReference === candidate.identifier || !requestedReference.endsWith("_") ? "_" : "";
        candidate.reference = getReference(requestedReference, separator);
      } else if (candidate.isRecursive) {
        candidate.reference = getReference(`${candidate.ast._tag}_`, "");
      }
    }
  }
  const representations = map(asts, recur);
  return {
    representations,
    references
  };
  function getReference(prefix, separator) {
    let candidate = prefix;
    let suffix = 0;
    while (usedReferences.has(candidate)) {
      candidate = `${prefix}${separator}${++suffix}`;
    }
    usedReferences.add(candidate);
    return candidate;
  }
  function annotateReference(ast, candidate, reference) {
    const fallback = candidate.fallback;
    if (fallback !== undefined) {
      return resolveIdentifierFallback(ast) === fallback ? ast : annotate(ast, {
        [IDENTIFIER_FALLBACK_KEY]: fallback
      });
    }
    return reference === candidate.identifier ? ast : annotate(ast, {
      identifier: reference
    });
  }
  function getCandidate(input, encodingLength = input.encoding?.length ?? 0) {
    let ast = input;
    let content;
    while (ast.encoding !== undefined && encodingLength > 0) {
      const last = ast.encoding[encodingLength - 1];
      if (last.to.encoding === undefined && last.to._tag === "String") {
        const metadata = getContent(last.transformation.encode);
        if (metadata !== undefined) {
          content = {
            mediaType: metadata.mediaType,
            schema: metadata.preserveSchema ? getCandidate(ast, encodingLength - 1) : undefined
          };
        }
      }
      ast = last.to;
      encodingLength = ast.encoding?.length ?? 0;
    }
    const owner = getContextOwner(ast);
    let identifier = resolveIdentifier(ast);
    const fallback = identifier === undefined ? (ast !== input ? resolveIdentifier(input) : undefined) ?? resolveIdentifierFallback(ast) : undefined;
    if (fallback !== undefined)
      identifier = `${fallback}Encoded`;
    let variants = candidates.get(owner);
    if (variants === undefined) {
      variants = [];
      candidates.set(owner, variants);
    }
    let candidate = variants.find((candidate) => candidate.identifier === identifier && candidate.content?.mediaType === content?.mediaType && candidate.content?.schema === content?.schema);
    if (candidate === undefined) {
      candidate = {
        ast: owner,
        identifier,
        fallback,
        content,
        occurrences: 0
      };
      variants.push(candidate);
    }
    return candidate;
  }
  function visit(input) {
    visitCandidate(getCandidate(input));
    return input;
  }
  function visitCandidate(candidate) {
    const ast = candidate.ast;
    candidate.occurrences++;
    if (candidate.visiting) {
      candidate.isRecursive = true;
      return;
    }
    if (candidate.occurrences > 1)
      return;
    candidate.visiting = true;
    if (candidate.content?.schema !== undefined)
      visitCandidate(candidate.content.schema);
    visitChecks(ast.checks);
    switch (ast._tag) {
      default:
        if ("recur" in ast)
          ast.recur(visit);
        break;
      case "TemplateLiteral":
        ast.parts.forEach(visit);
        break;
      case "Suspend":
        visit(ast.thunk());
        break;
    }
    candidate.visiting = false;
  }
  function visitChecks(checks) {
    checks?.forEach((check) => {
      check.annotations?.representation?.schemas?.forEach((schema) => visit(toType(schema)));
      if (check._tag === "FilterGroup")
        visitChecks(check.checks);
    });
  }
  function recur(input) {
    return recurCandidate(getCandidate(input));
  }
  function recurCandidate(candidate) {
    const ast = candidate.ast;
    const reference = candidate.reference;
    if (reference !== undefined) {
      if (!candidate.emitted) {
        candidate.emitted = true;
        const annotated = candidate.identifier === undefined ? ast : annotateReference(ast, candidate, reference);
        const representation = on(annotated, candidate.content);
        assignProperty(references, reference, representation);
      }
      return {
        _tag: "Reference",
        $ref: reference
      };
    }
    return on(ast, candidate.content);
  }
  function on(ast, content) {
    const common = {
      checks: ast.checks?.map(fromCheck) ?? [],
      ...ast._tag === "Declaration" ? fromAnnotations(ast.annotations) : annotationsField(ast.annotations)
    };
    switch (ast._tag) {
      case "Declaration":
        return {
          _tag: ast._tag,
          typeParameters: ast.typeParameters.map(recur),
          ...common
        };
      default:
        return {
          _tag: ast._tag,
          ...content === undefined ? undefined : {
            content: {
              mediaType: content.mediaType,
              ...content.schema === undefined ? undefined : {
                schema: recurCandidate(content.schema)
              }
            }
          },
          ...common
        };
      case "Literal":
        return {
          _tag: ast._tag,
          literal: ast.literal,
          ...common
        };
      case "UniqueSymbol":
        return {
          _tag: ast._tag,
          symbol: ast.symbol,
          ...common
        };
      case "Enum":
        return {
          _tag: ast._tag,
          enums: ast.enums,
          ...common
        };
      case "TemplateLiteral":
        return {
          _tag: ast._tag,
          parts: ast.parts.map(recur),
          ...common
        };
      case "Arrays":
        return {
          _tag: ast._tag,
          elements: ast.elements.map((element) => {
            const projected = getLastEncoding(element);
            const annotations = projected.context?.annotations;
            return {
              isOptional: isOptional(projected),
              type: recur(element),
              ...annotationsField(annotations)
            };
          }),
          rest: ast.rest.map(recur),
          ...common
        };
      case "Objects":
        return {
          _tag: ast._tag,
          propertySignatures: ast.propertySignatures.map((property) => {
            const projected = getLastEncoding(property.type);
            const annotations = projected.context?.annotations;
            return {
              name: property.name,
              type: recur(property.type),
              isOptional: isOptional(projected),
              isMutable: isMutable(projected),
              ...annotationsField(annotations)
            };
          }),
          indexSignatures: ast.indexSignatures.map((index) => ({
            parameter: recur(index.parameter),
            type: recur(index.type)
          })),
          ...common
        };
      case "Union":
        return {
          _tag: ast._tag,
          types: ast.types.map(recur),
          ...ast.options === undefined ? {} : {
            options: ast.options
          },
          ...common
        };
      case "Suspend":
        return {
          _tag: ast._tag,
          ...common,
          checks: [],
          thunk: recur(ast.thunk())
        };
    }
  }
  function fromCheck(check) {
    return {
      ...check._tag === "Filter" ? {
        _tag: check._tag,
        aborted: check.aborted
      } : {
        _tag: check._tag,
        checks: map(check.checks, fromCheck)
      },
      ...fromAnnotations(check.annotations, true)
    };
  }
  function fromAnnotations(annotations, projectSchemas = false) {
    if (annotations === undefined)
      return;
    const {
      representation,
      ...ordinary
    } = annotations;
    const projected = projectSchemas && representation?.schemas !== undefined ? {
      ...representation,
      schemas: representation.schemas.map((schema) => recur(toType(schema)))
    } : representation;
    return {
      ...projected === undefined ? undefined : {
        representation: projected
      },
      ...Object.keys(ordinary).length === 0 ? undefined : {
        annotations: ordinary
      }
    };
  }
}

// node_modules/effect/dist/Struct.js
var omit2 = /* @__PURE__ */ dual(2, (self, keys) => {
  return buildStruct(self, (k, v) => !hasPropertyKey(keys, k) ? [k, v] : undefined);
});
var lambda = (f) => f;
var map7 = /* @__PURE__ */ dual(2, (self, lambda) => {
  return buildStruct(self, (k, v) => [k, lambda(v)]);
});
function hasPropertyKey(keys, key) {
  return keys.some((candidate) => candidate === key || typeof candidate === "number" && String(candidate) === key);
}
function buildStruct(source, f) {
  const out = {};
  for (const k of ownEnumerableKeys(source)) {
    const res = f(k, source[k]);
    if (res) {
      const [nk, nv] = res;
      assignProperty(out, nk, nv);
    }
  }
  return out;
}

// node_modules/effect/dist/internal/schemaError.js
var SchemaErrorTypeId = "~effect/Schema/SchemaError";
function isSchemaError(u) {
  return hasProperty2(u, SchemaErrorTypeId) && u[SchemaErrorTypeId] === SchemaErrorTypeId;
}

// node_modules/effect/dist/Schema.js
var TypeId20 = TypeId19;
function declareConstructor() {
  return (typeParameters, run, annotations) => {
    return make18(new Declaration(typeParameters.map(getAST), (typeParameters) => run(typeParameters.map((ast) => make18(ast))), annotations));
  };
}
function declare(is, annotations) {
  return declareConstructor()([], () => (input, ast, options) => is(input) ? succeed5(input) : fail6(new InvalidType(ast, input, options)), annotations);
}
class SchemaError extends (/* @__PURE__ */ TaggedError2("SchemaError")) {
  [SchemaErrorTypeId] = SchemaErrorTypeId;
  constructor(issue) {
    const stackTraceLimit = getStackTraceLimit();
    setStackTraceLimit(0);
    try {
      super({
        issue
      });
    } finally {
      setStackTraceLimit(stackTraceLimit);
    }
  }
  get message() {
    return defaultFormatter(this.issue);
  }
  toJSON() {
    return {
      _tag: this._tag,
      message: this.message
    };
  }
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
  toString() {
    return `SchemaError(${this.message})`;
  }
}
function isSchemaError2(u) {
  return isSchemaError(u);
}
function fromIssueEffect(self) {
  if (effectIsExit(self)) {
    return fromIssueExit(self);
  }
  return catchCause2(self, (cause) => failCauseSync2(() => map3(cause, (issue) => new SchemaError(issue))));
}
function fromIssueExit(exit) {
  return isSuccess3(exit) ? exit : failCause2(map3(exit.cause, (issue) => new SchemaError(issue)));
}
function getSchemaErrorOrThrow(cause, message) {
  let schemaError;
  for (const reason of cause.reasons) {
    if (!isFailReason2(reason) || !isSchemaError2(reason.error)) {
      throw new globalThis.Error(message, {
        cause
      });
    }
    schemaError ??= reason.error;
  }
  if (schemaError === undefined) {
    throw new globalThis.Error(message, {
      cause
    });
  }
  return schemaError;
}
function runSchemaErrorSync(self) {
  const exit = runSyncExit2(self);
  if (isSuccess3(exit)) {
    return exit.value;
  }
  throw getSchemaErrorOrThrow(exit.cause, "Sync adapter can only throw schema errors");
}
var is2 = is;
function decodeUnknownEffect2(schema, options) {
  const parser = decodeUnknownEffect(schema, options);
  return (input, options) => {
    return fromIssueEffect(parser(input, options));
  };
}
var decodeUnknownOption2 = decodeUnknownOption;
function decodeUnknownResult2(schema, options) {
  const parser = decodeUnknownResult(schema, options);
  return (input, options) => {
    return mapError(parser(input, options), (issue) => new SchemaError(issue));
  };
}
function decodeUnknownSync(schema, options) {
  const parser = decodeUnknownEffect2(schema, options);
  return (input, options) => {
    return runSchemaErrorSync(parser(input, options));
  };
}
function encodeUnknownEffect2(schema, options) {
  const parser = encodeUnknownEffect(schema, options);
  return (input, options) => {
    return fromIssueEffect(parser(input, options));
  };
}
var make18 = make17;
function isSchema(u) {
  return hasProperty2(u, TypeId20) && u[TypeId20] === TypeId20;
}
var optionalKey2 = /* @__PURE__ */ lambda((schema) => make18(optionalKey(schema.ast), {
  schema
}));
var optional2 = /* @__PURE__ */ lambda((self) => {
  const schema = UndefinedOr(self);
  return make18(optional(self.ast), {
    schema
  });
});
var mutableKey2 = /* @__PURE__ */ lambda((schema) => make18(mutableKey(schema.ast), {
  schema
}));
var toType2 = /* @__PURE__ */ lambda((schema) => make18(toType(schema.ast), {
  schema
}));
var toEncoded2 = /* @__PURE__ */ lambda((schema) => make18(toEncoded(schema.ast), {
  schema
}));
function Literal2(literal) {
  const out = make18(new Literal(literal), {
    literal,
    transform(to) {
      return out.pipe(decodeTo2(Literal2(to), {
        decode: transform(() => to),
        encode: transform(() => literal)
      }));
    }
  });
  return out;
}
var Never2 = /* @__PURE__ */ make18(never3);
var Unknown2 = /* @__PURE__ */ make18(unknown);
var Null2 = /* @__PURE__ */ make18(null_);
var Undefined2 = /* @__PURE__ */ make18(undefined_3);
var String5 = /* @__PURE__ */ make18(string2);
var Number5 = /* @__PURE__ */ make18(number2);
var Boolean3 = /* @__PURE__ */ make18(boolean);
function makeStruct(ast, fields) {
  return make18(ast, {
    fields,
    mapFields(f, options) {
      const fields = f(this.fields);
      return makeStruct(struct(fields, options?.unsafePreserveChecks ? this.ast.checks : undefined), fields);
    }
  });
}
function Struct(fields) {
  return makeStruct(struct(fields, undefined), fields);
}
function Record(key, value) {
  return make18(record(key.ast, value.ast), {
    key,
    value
  });
}
function StructWithRest(schema, records) {
  return make18(structWithRest(schema.ast, records.map(getAST)), {
    schema,
    records
  });
}
function makeTuple(ast, elements) {
  return make18(ast, {
    elements,
    mapElements(f, options) {
      const elements = f(this.elements);
      return makeTuple(tuple(elements, options?.unsafePreserveChecks ? this.ast.checks : undefined), elements);
    }
  });
}
function Tuple2(elements) {
  return makeTuple(tuple(elements), elements);
}
function TupleWithRest(schema, rest) {
  return make18(tupleWithRest(schema.ast, rest.map(getAST)), {
    schema,
    rest
  });
}
var ArraySchema = /* @__PURE__ */ lambda((schema) => make18(new Arrays(false, [], [schema.ast]), {
  value: schema
}));
var mutable2 = /* @__PURE__ */ lambda((schema) => make18(mutable(schema.ast), {
  schema
}));
function makeUnion(ast, members) {
  return make18(ast, {
    members,
    mapMembers(f, options) {
      const members = f(this.members);
      return makeUnion(union(members, this.ast.options, options?.unsafePreserveChecks ? this.ast.checks : undefined), members);
    }
  });
}
function Union2(members, options) {
  return makeUnion(union(members, options, undefined), members);
}
function Literals(literals) {
  const members = literals.map(Literal2);
  return make18(union(members, undefined, undefined), {
    literals,
    members,
    mapMembers(f) {
      return Union2(f(this.members));
    },
    pick(literals) {
      return Literals(literals);
    },
    transform(to) {
      return Union2(members.map((member, index) => member.transform(to[index])));
    }
  });
}
var NullOr = /* @__PURE__ */ lambda((self) => Union2([self, Null2]));
var UndefinedOr = /* @__PURE__ */ lambda((self) => Union2([self, Undefined2]));
function brand(identifier) {
  return (schema) => make18(schema.ast, {
    schema,
    identifier
  });
}
function middlewareDecoding2(decode) {
  return (schema) => make18(middlewareDecoding(schema.ast, new Middleware(decode, identity)), {
    schema
  });
}
function catchDecoding(f) {
  return catchDecodingWithContext(f);
}
function catchDecodingWithContext(f) {
  return (self) => middlewareDecoding2(catchEager2(f))(self);
}
function decodeTo2(to, transformation) {
  return (from) => {
    return make18(decodeTo(from.ast, to.ast, transformation ? makeTransformation(transformation) : passthrough3()), {
      from,
      to
    });
  };
}
function linkDecoding() {
  return (to, decode) => link()(to, {
    decode,
    encode: forbiddenEncoding
  });
}
function withConstructorDefault2(defaultValue) {
  return (schema) => make18(withConstructorDefault(schema.ast, defaultValue), {
    schema
  });
}
function toIssueEffect(self) {
  if (effectIsExit(self) && self._tag === "Success") {
    return self;
  }
  return catchCause2(self, (cause) => failCauseSync2(() => map3(cause, (error) => error.issue)));
}
function withDecodingDefault(defaultValue, options) {
  const encode = options?.encodingStrategy === "omit" ? omit() : passthrough2();
  return (self) => {
    return optional2(toEncoded2(self)).pipe(decodeTo2(self, {
      decode: withDefault(toIssueEffect(defaultValue)),
      encode
    }));
  };
}
function tag(literal) {
  return Literal2(literal).pipe(withConstructorDefault2(succeed5(literal)));
}
function TaggedStruct(value, fields) {
  return Struct({
    _tag: tag(value),
    ...fields
  });
}
function instanceOf(constructor, annotations) {
  return declare((u) => u instanceof constructor, annotations);
}
function link() {
  return (encodeTo, transformation) => {
    return new Link(encodeTo.ast, makeTransformation(transformation));
  };
}
var makeFilter2 = makeFilter;
function isPattern2(regExp, annotations) {
  const source = regExp.source;
  const flags = regExp.flags;
  const canExport = /^[dg]*uy?$/.test(flags);
  return isPattern(regExp, {
    toJsonSchema: () => canExport ? {
      pattern: flags.endsWith("y") ? `^(?:${source})` : source
    } : [{}, true],
    ...annotations
  });
}
function isBase64(annotations) {
  const pattern = "^([0-9a-zA-Z+/]{4})*(([0-9a-zA-Z+/]{2}==)|([0-9a-zA-Z+/]{3}=))?$";
  const regExp = /^[0-9a-zA-Z+/]*={0,2}$/;
  return makeFilter2((s) => s.length % 4 === 0 && regExp.test(s), {
    expected: "a base64 encoded string",
    representation: {
      id: "effect/schema/isBase64",
      payload: null
    },
    toJsonSchema: () => ({
      pattern
    }),
    arbitraryConstraint: {
      patterns: [{
        source: pattern,
        flags: ""
      }]
    },
    ...annotations
  });
}
function literalToJsonSchema(literal, original, pattern) {
  if (literal.length === 0)
    return original.length === 0 ? {} : [{}, true];
  const constraint = {
    pattern: new globalThis.RegExp(pattern).source
  };
  return literal === original ? constraint : [constraint, true];
}
function isStartingWith(startsWith, annotations) {
  const formatted = JSON.stringify(startsWith);
  const regExp = new globalThis.RegExp(`^${escape(startsWith)}`);
  const jsonSchemaLiteral = startsWith.replace(/[\uD800-\uDBFF]$/, "");
  return makeFilter2((s) => s.startsWith(startsWith), {
    expected: `a string starting with ${formatted}`,
    representation: {
      id: "effect/schema/isStartingWith",
      payload: {
        startsWith
      }
    },
    toJsonSchema: () => literalToJsonSchema(jsonSchemaLiteral, startsWith, `^${escape(jsonSchemaLiteral)}`),
    arbitraryConstraint: {
      patterns: [{
        source: regExp.source,
        flags: regExp.flags
      }]
    },
    ...annotations
  });
}
var Finite = /* @__PURE__ */ make18(finite);
function makeIsGreaterThan(options) {
  const gt = isGreaterThan(options.order);
  const formatter = options.formatter ?? format;
  return (exclusiveMinimum, annotations) => {
    return makeFilter2((input) => gt(input, exclusiveMinimum), {
      expected: `a value greater than ${formatter(exclusiveMinimum)}`,
      arbitraryConstraint: {
        order: options.order,
        minimum: exclusiveMinimum,
        exclusiveMinimum: true
      },
      ...options.annotate?.(exclusiveMinimum),
      ...annotations
    });
  };
}
function makeIsGreaterThanOrEqualTo(options) {
  const gte = isGreaterThanOrEqualTo(options.order);
  const formatter = options.formatter ?? format;
  return (minimum, annotations) => {
    return makeFilter2((input) => gte(input, minimum), {
      expected: `a value greater than or equal to ${formatter(minimum)}`,
      arbitraryConstraint: {
        order: options.order,
        minimum
      },
      ...options.annotate?.(minimum),
      ...annotations
    });
  };
}
function makeIsLessThanOrEqualTo(options) {
  const lte = isLessThanOrEqualTo(options.order);
  const formatter = options.formatter ?? format;
  return (maximum, annotations) => {
    return makeFilter2((input) => lte(input, maximum), {
      expected: `a value less than or equal to ${formatter(maximum)}`,
      arbitraryConstraint: {
        order: options.order,
        maximum
      },
      ...options.annotate?.(maximum),
      ...annotations
    });
  };
}
function makeIsBetween(deriveOptions) {
  const greaterThanOrEqualTo = isGreaterThanOrEqualTo(deriveOptions.order);
  const greaterThan = isGreaterThan(deriveOptions.order);
  const lessThanOrEqualTo = isLessThanOrEqualTo(deriveOptions.order);
  const lessThan = isLessThan(deriveOptions.order);
  const formatter = deriveOptions.formatter ?? format;
  return (options, annotations) => {
    const gte = options.exclusiveMinimum ? greaterThan : greaterThanOrEqualTo;
    const lte = options.exclusiveMaximum ? lessThan : lessThanOrEqualTo;
    return makeFilter2((input) => gte(input, options.minimum) && lte(input, options.maximum), {
      expected: `a value between ${formatter(options.minimum)}${options.exclusiveMinimum ? " (excluded)" : ""} and ${formatter(options.maximum)}${options.exclusiveMaximum ? " (excluded)" : ""}`,
      arbitraryConstraint: {
        order: deriveOptions.order,
        minimum: options.minimum,
        maximum: options.maximum,
        ...options.exclusiveMinimum && {
          exclusiveMinimum: true
        },
        ...options.exclusiveMaximum && {
          exclusiveMaximum: true
        }
      },
      ...deriveOptions.annotate?.(options),
      ...annotations
    });
  };
}
function encodeNumberPayload(number) {
  if (!globalThis.Number.isFinite(number)) {
    throw new globalThis.RangeError(`Expected a finite number, got ${format(number)}`);
  }
  return number;
}
var isGreaterThan3 = /* @__PURE__ */ makeIsGreaterThan({
  order: Number2,
  annotate: (exclusiveMinimum) => ({
    representation: {
      id: "effect/schema/isGreaterThan",
      payload: {
        exclusiveMinimum: encodeNumberPayload(exclusiveMinimum)
      }
    },
    toJsonSchema: () => ({
      exclusiveMinimum
    })
  })
});
var isGreaterThanOrEqualTo3 = /* @__PURE__ */ makeIsGreaterThanOrEqualTo({
  order: Number2,
  annotate: (minimum) => ({
    representation: {
      id: "effect/schema/isGreaterThanOrEqualTo",
      payload: {
        minimum: encodeNumberPayload(minimum)
      }
    },
    toJsonSchema: () => ({
      minimum
    })
  })
});
var isLessThanOrEqualTo4 = /* @__PURE__ */ makeIsLessThanOrEqualTo({
  order: Number2,
  annotate: (maximum) => ({
    representation: {
      id: "effect/schema/isLessThanOrEqualTo",
      payload: {
        maximum: encodeNumberPayload(maximum)
      }
    },
    toJsonSchema: () => ({
      maximum
    })
  })
});
var isBetween2 = /* @__PURE__ */ makeIsBetween({
  order: Number2,
  annotate: (options) => {
    const exclusiveMinimum = options.exclusiveMinimum ? true : undefined;
    const exclusiveMaximum = options.exclusiveMaximum ? true : undefined;
    const payload = {
      minimum: encodeNumberPayload(options.minimum),
      maximum: encodeNumberPayload(options.maximum),
      ...exclusiveMinimum && {
        exclusiveMinimum
      },
      ...exclusiveMaximum && {
        exclusiveMaximum
      }
    };
    return {
      representation: {
        id: "effect/schema/isBetween",
        payload
      },
      toJsonSchema: () => ({
        [exclusiveMinimum ? "exclusiveMinimum" : "minimum"]: options.minimum,
        [exclusiveMaximum ? "exclusiveMaximum" : "maximum"]: options.maximum
      })
    };
  }
});
function isInt(annotations) {
  return makeFilter2((n) => globalThis.Number.isSafeInteger(n), {
    expected: "an integer",
    representation: {
      id: "effect/schema/isInt",
      payload: null
    },
    toJsonSchema: () => ({
      type: "integer",
      minimum: globalThis.Number.MIN_SAFE_INTEGER,
      maximum: globalThis.Number.MAX_SAFE_INTEGER
    }),
    arbitraryConstraint: {
      number: "integer"
    },
    ...annotations
  });
}
var Int = /* @__PURE__ */ Number5.check(/* @__PURE__ */ isInt());
function isMinLength(minLength, annotations) {
  minLength = normalizeCardinality(minLength);
  return makeIsMinLength(minLength, Math.ceil(minLength / 2), annotations);
}
function makeIsMinLength(minLength, minCodePoints, annotations) {
  return makeFilter2((input) => input.length >= minLength, {
    expected: `a value with a length of at least ${minLength}`,
    representation: {
      id: "effect/schema/isMinLength",
      payload: {
        minLength
      }
    },
    toJsonSchema: ({
      type
    }) => type === "string" ? minLength <= 1 ? {
      minLength: minCodePoints
    } : [{
      minLength: minCodePoints
    }, true] : type === "array" ? {
      minItems: minLength
    } : type === undefined ? [{
      minLength: minCodePoints,
      minItems: minLength
    }, true] : [{}, true],
    [STRUCTURAL_ANNOTATION_KEY]: true,
    arbitraryConstraint: {
      minLength
    },
    ...annotations
  });
}
function isNonEmpty(annotations) {
  return makeIsMinLength(1, 1, annotations);
}
function isMaxLength(maxLength, annotations) {
  maxLength = normalizeCardinality(maxLength);
  return makeFilter2((input) => input.length <= maxLength, {
    expected: `a value with a length of at most ${maxLength}`,
    representation: {
      id: "effect/schema/isMaxLength",
      payload: {
        maxLength
      }
    },
    toJsonSchema: ({
      type
    }) => type === "string" ? maxLength === 0 ? {
      maxLength
    } : [{
      maxLength
    }, true] : type === "array" ? {
      maxItems: maxLength
    } : type === undefined ? [{
      maxLength,
      maxItems: maxLength
    }, true] : [{}, true],
    [STRUCTURAL_ANNOTATION_KEY]: true,
    arbitraryConstraint: {
      maxLength
    },
    ...annotations
  });
}
function normalizeCardinality(value) {
  if (!globalThis.Number.isFinite(value)) {
    throw new globalThis.RangeError(`Expected a finite number, got ${value}`);
  }
  return Math.max(0, Math.floor(value));
}
var NonEmptyString = /* @__PURE__ */ String5.check(/* @__PURE__ */ isNonEmpty());
var RegExp3 = /* @__PURE__ */ instanceOf(globalThis.RegExp, {
  representation: {
    id: "effect/schema/RegExp",
    payload: null
  },
  expected: "RegExp",
  toCodecJson: () => link()(Struct({
    source: String5,
    flags: String5
  }), transformEffect2({
    decode: (e, options) => try_3({
      try: () => new globalThis.RegExp(e.source, e.flags),
      catch: () => new InvalidValue({
        expected: "valid RegExp source and flags"
      }, e, options)
    }),
    encode: (regExp) => succeed5({
      source: regExp.source,
      flags: regExp.flags
    })
  }))
});
var URLString = /* @__PURE__ */ String5.annotate({
  expected: "a string that will be decoded as a URL"
});
var URL2 = /* @__PURE__ */ instanceOf(globalThis.URL, {
  representation: {
    id: "effect/schema/URL",
    payload: null
  },
  expected: "URL",
  toCodecJson: () => link()(URLString, urlFromString)
});
var JsonString = /* @__PURE__ */ String5.annotate({
  expected: "a string that will be decoded as JSON"
});
function fromJsonString2(schema, options) {
  return JsonString.pipe(decodeTo2(schema, fromJsonString(options)));
}
var File = /* @__PURE__ */ instanceOf(globalThis.File, {
  representation: {
    id: "effect/schema/File",
    payload: null
  },
  expected: "File",
  toCodecJson: () => link()(Struct({
    data: String5.check(isBase64()),
    type: String5,
    name: String5,
    lastModified: Int
  }), transformEffect2({
    decode: (e, options) => match2(decode(e.data), {
      onFailure: () => fail6(new InvalidValue({
        expected: "a valid Base64 string"
      }, e.data, options)),
      onSuccess: (bytes) => {
        const buffer = new globalThis.Uint8Array(bytes);
        return succeed5(new globalThis.File([buffer], e.name, {
          type: e.type,
          lastModified: e.lastModified
        }));
      }
    }),
    encode: (file, options) => tryPromise2({
      try: async () => {
        const bytes = new globalThis.Uint8Array(await file.arrayBuffer());
        return {
          data: encode2(bytes),
          type: file.type,
          name: file.name,
          lastModified: file.lastModified
        };
      },
      catch: () => new InvalidValue({
        expected: "a readable File"
      }, file, options)
    })
  }))
});
var URLSearchParams2 = /* @__PURE__ */ instanceOf(globalThis.URLSearchParams, {
  representation: {
    id: "effect/schema/URLSearchParams",
    payload: null
  },
  expected: "URLSearchParams",
  toCodecJson: () => link()(String5.annotate({
    expected: "a query string that will be decoded as URLSearchParams"
  }), transform2({
    decode: (e) => new globalThis.URLSearchParams(e),
    encode: (params) => params.toString()
  }))
});
var Base64String = /* @__PURE__ */ String5.annotate({
  expected: "a base64 encoded string that will be decoded as Uint8Array",
  format: "byte",
  contentEncoding: "base64"
});
var Uint8Array2 = /* @__PURE__ */ instanceOf(globalThis.Uint8Array, {
  representation: {
    id: "effect/schema/Uint8Array",
    payload: null
  },
  expected: "Uint8Array",
  toCodecJson: () => link()(Base64String, uint8ArrayFromBase64String)
});
var dateTimeUtcFromString = /* @__PURE__ */ transformEffect2({
  decode: (s, options) => {
    return match(make11(s), {
      onNone: () => fail6(new InvalidValue({
        expected: "a valid UTC DateTime string"
      }, s, options)),
      onSome: (result) => succeed5(toUtc2(result))
    });
  },
  encode: (utc) => succeed5(formatIso2(utc))
});
var arbitraryMinimumDateTimestamp = -8640000000000000;
var arbitraryMaximumDateTimestamp = 8640000000000000;
var arbitraryMinimumZonedDateTimeTimestamp = arbitraryMinimumDateTimestamp + 14 * 60 * 60 * 1000;
var arbitraryMaximumZonedDateTimeTimestamp = arbitraryMaximumDateTimestamp - 14 * 60 * 60 * 1000;
var arbitraryMinimumTimeZoneOffset = -12 * 60 * 60 * 1000;
var arbitraryMaximumTimeZoneOffset = 14 * 60 * 60 * 1000;
function dateTimeArbitraryBounds(constraint, domainMinimum, domainMaximum) {
  const minimum = Math.max(domainMinimum, constraint?.minimum === undefined ? domainMinimum : constraint.minimum.epochMilliseconds + (constraint.exclusiveMinimum === true ? 1 : 0));
  const maximum = Math.min(domainMaximum, constraint?.maximum === undefined ? domainMaximum : constraint.maximum.epochMilliseconds - (constraint.exclusiveMaximum === true ? 1 : 0));
  return minimum <= maximum ? [minimum, maximum] : [domainMinimum, domainMaximum];
}
function dateTimeArbitraryInteger(minimum, maximum) {
  return Int.check(isBetween2({
    minimum,
    maximum
  }));
}
var DateTimeUtc = /* @__PURE__ */ declare((u) => isDateTime2(u) && isUtc2(u), {
  representation: {
    id: "effect/schema/DateTimeUtc",
    payload: null
  },
  expected: "DateTime.Utc",
  toCodecArbitrary: ({
    constraint
  }) => {
    const [minimum, maximum] = dateTimeArbitraryBounds(constraint, arbitraryMinimumDateTimestamp, arbitraryMaximumDateTimestamp);
    return linkDecoding()(dateTimeArbitraryInteger(minimum, maximum), transform(makeUnsafe6));
  },
  toCodecJson: () => link()(String5, dateTimeUtcFromString),
  toFormatter: () => (utc) => utc.toString()
});
var DateTimeUtcFromString = /* @__PURE__ */ String5.annotate({
  expected: "a string that will be decoded as a DateTime.Utc"
}).pipe(/* @__PURE__ */ decodeTo2(DateTimeUtc, dateTimeUtcFromString));
function Redacted(value, options) {
  const label = typeof options?.label === "string" ? options.label : undefined;
  const disallowJsonEncode = options?.disallowJsonEncode === true;
  const normalizedOptions = label !== undefined ? disallowJsonEncode ? {
    label,
    disallowJsonEncode: true
  } : {
    label
  } : disallowJsonEncode ? {
    disallowJsonEncode: true
  } : undefined;
  const decodeLabel = label !== undefined ? decodeUnknownEffect(Literal2(label)) : undefined;
  const schema = declareConstructor()([value], ([value]) => (input, ast, poptions) => {
    if (isRedacted(input)) {
      const label = decodeLabel !== undefined ? mapErrorEager2(decodeLabel(input.label, poptions), (issue) => new Pointer(["label"], issue)) : void_3;
      return flatMapEager2(label, () => mapBothEager2(decodeUnknownEffect(value)(value2(input), poptions), {
        onSuccess: (value) => make13(value, {
          label: input.label
        }),
        onFailure: () => {
          return new Composite(ast, [new Pointer(["value"], new InvalidValue(undefined, input, poptions))], input, poptions);
        }
      }));
    }
    return fail6(new InvalidType(ast, input, poptions));
  }, {
    representation: {
      id: "effect/schema/Redacted",
      payload: normalizedOptions ?? null
    },
    expected: "Redacted",
    toCodecJson: ([value]) => link()(value, {
      decode: transform((e) => make13(e, {
        label
      })),
      encode: disallowJsonEncode ? forbidden((oe) => "Cannot serialize Redacted" + (isSome2(oe) && typeof oe.value.label === "string" ? ` with label: "${oe.value.label}"` : "")) : transform(value2)
    }),
    toEquivalence: ([value]) => makeEquivalence4(value)
  });
  return make18(schema.ast, {
    value
  });
}
function RedactedFromValue(value, options) {
  return decodeTo2(Redacted(toType2(value), {
    label: options?.label,
    disallowJsonEncode: options?.disallowEncode
  }), {
    decode: transform((t) => make13(t, {
      label: options?.label
    })),
    encode: options?.disallowEncode ? forbidden((oe) => "Cannot encode Redacted" + (isSome2(oe) && typeof oe.value.label === "string" ? ` with label: "${oe.value.label}"` : "")) : transform(value2)
  })(value);
}
var immerable = /* @__PURE__ */ globalThis.Symbol.for("immer-draftable");
var payloadToken = {};
function makeClass(Inherited, identifier, struct2, annotations, proto) {
  const getClassSchema = getClassSchemaFactory(struct2, identifier, annotations);
  const ClassTypeId = getClassTypeId(identifier);
  const out = class extends Inherited {
    constructor(...[input, options]) {
      const internalOptions = options;
      const payload = internalOptions?.["~payload"];
      const value = payload?.token === payloadToken ? payload.value : struct2.make(input ?? {}, options);
      super(value, {
        ...options,
        disableChecks: true,
        "~payload": {
          token: payloadToken,
          value
        }
      });
    }
    static [TypeId20] = TypeId20;
    get [ClassTypeId]() {
      return ClassTypeId;
    }
    static [immerable] = true;
    static identifier = identifier;
    static fields = struct2.fields;
    static get ast() {
      return getClassSchema(this).ast;
    }
    static pipe() {
      return pipeArguments(this, arguments);
    }
    static rebuild(ast) {
      return getClassSchema(this).rebuild(ast);
    }
    static make(input, options) {
      return makeClassSync(toType(getClassSchema(this).ast), input ?? {}, options, (fields) => makeClassTrusted(this, fields));
    }
    static makeOption(input, options) {
      return makeOption(getClassSchema(this))(input ?? {}, options);
    }
    static makeEffect(input, options) {
      return getClassSchema(this).makeEffect(input ?? {}, options);
    }
    static annotate(annotations) {
      return this.rebuild(annotate(this.ast, annotations));
    }
    static annotateKey(annotations) {
      return this.rebuild(annotateKey(this.ast, annotations));
    }
    static check(...checks) {
      return this.rebuild(appendChecks(this.ast, checks));
    }
    static extend(identifier2) {
      return (schema, annotations) => {
        const extension = isStruct(schema) ? schema : Struct(schema);
        const fields = {
          ...struct2.fields,
          ...extension.fields
        };
        const ast = struct(fields, struct2.ast.checks, {
          identifier: identifier2
        });
        return makeClass(this, identifier2, makeStruct(appendChecks(ast, extension.ast.checks), fields), annotations, proto);
      };
    }
    static mapFields(f, options) {
      return struct2.mapFields(f, options);
    }
  };
  if (proto !== undefined) {
    Object.assign(out.prototype, proto(identifier));
  }
  return out;
}
function makeClassTrusted(self, fields) {
  return new self(fields, {
    "~payload": {
      token: payloadToken,
      value: fields
    }
  });
}
function getClassTransformation(self) {
  return new Transformation(transform((input) => makeClassTrusted(self, input)), passthrough2());
}
function getClassTypeId(identifier) {
  return `~effect/Schema/Class/${identifier}`;
}
function getClassSchemaFactory(from, identifier, annotations) {
  let memo;
  return (self) => {
    if (memo !== undefined) {
      return memo;
    }
    const ClassTypeId = getClassTypeId(identifier);
    const isClassValue = (input) => input instanceof self || hasProperty2(input, ClassTypeId);
    const transformation = getClassTransformation(self);
    const to = make18(new Declaration([from.ast], () => (input, ast, options) => {
      return isClassValue(input) ? succeed5(input) : fail6(new InvalidType(ast, input, options));
    }, {
      identifier,
      [CONSTRUCTOR_ANNOTATION_KEY]: ([from]) => ({
        isConstructed: isClassValue,
        link: new Link(from, transformation)
      }),
      toCodec: ([from]) => new Link(from.ast, transformation),
      toEquivalence: ([from]) => from,
      toFormatter: ([from]) => (t) => `${self.identifier}(${from(t)})`,
      [SENTINELS_ANNOTATION_KEY]: collectSentinels(from.ast),
      ...annotations
    }));
    return memo = decodeTo2(to, transformation)(from);
  };
}
function isStruct(schema) {
  return isSchema(schema);
}
var Error3 = (identifier) => (schema, annotations) => {
  const struct = isStruct(schema) ? schema : Struct(schema);
  const self = makeClass(Error2, identifier, struct, annotations, (identifier) => ({
    name: identifier
  }));
  return self;
};
var TaggedError3 = (identifier) => {
  return (tagValue, schema, annotations) => {
    const struct = isStruct(schema) ? schema.mapFields((fields) => ({
      _tag: tag(tagValue),
      ...fields
    }), {
      unsafePreserveChecks: true
    }) : TaggedStruct(tagValue, schema);
    return Error3(identifier ?? tagValue)(struct, annotations);
  };
};
function toJsonSchemaDocument2(schema, options) {
  const document = toRepresentation(toCodecJsonAST(schema.ast), options);
  return toJsonSchemaDocument(document, options);
}
var toCodecStringTree2 = toCodecStringTree;
// node_modules/effect/dist/Cache.js
var TypeId21 = "~effect/Cache";
var makeWith = (lookup, options) => contextWith((context) => {
  const self = Object.create(Proto7);
  self.lookup = (key) => updateContext(lookup(key), (input) => merge(context, input));
  self.map = make8();
  self.capacity = options.capacity;
  self.timeToLive = options.timeToLive ? (exit, key) => fromInputUnsafe(options.timeToLive(exit, key)) : defaultTimeToLive;
  return succeed3(self);
});
var Proto7 = {
  ...PipeInspectableProto,
  [TypeId21]: TypeId21,
  toJSON() {
    return {
      _id: "Cache",
      capacity: this.capacity,
      map: this.map
    };
  }
};
var defaultTimeToLive = (_, _key) => infinity;
var get3 = /* @__PURE__ */ dual(2, (self, key) => withFiber((fiber) => {
  const entry = getImpl(self, key, fiber);
  if (entry !== undefined) {
    return entry.await(fiber);
  }
  return runLookup(self, key, fiber, false);
}));
var runLookup = (self, key, fiber, existing) => {
  const clock = fiber.getRef(ClockRef);
  const entry = new EntryImpl(fiber);
  entry.onInterrupt = () => removeEntry(self, key, entry);
  let ttl;
  entry.fiber.addObserver(() => {
    entry.onInterrupt = undefined;
    if (ttl === undefined) {
      removeEntry(self, key, entry);
    } else if (isZero(ttl)) {
      if (existing)
        remove(self.map, key);
      else
        removeEntry(self, key, entry);
    } else {
      if (isFinite(ttl)) {
        entry.expiresAt = clock.currentTimeMillisUnsafe() + toMillis(ttl);
      }
      if (existing) {
        set(self.map, key, entry);
        checkCapacity(self);
      }
    }
  });
  if (!existing) {
    set(self.map, key, entry);
  }
  const joined = entry.await(fiber);
  let lookup;
  try {
    lookup = onExitPrimitive(self.lookup(key), (exit) => {
      if (!exitHasInterrupts(exit))
        ttl = self.timeToLive(exit, key);
      return;
    });
  } catch (error) {
    lookup = exitDie(error);
  }
  entry.fiber.evaluate(lookup);
  if (!existing) {
    checkCapacity(self);
  }
  return entry.fiber.pollUnsafe() ?? joined;
};

class EntryImpl {
  expiresAt;
  awaiters;
  fiber;
  onInterrupt;
  constructor(parent) {
    this.fiber = new FiberImpl(parent.context, true, parent);
    this.awaiters = 0;
    this.expiresAt = undefined;
  }
  await(fiber) {
    if (fiber === undefined)
      return withFiber((fiber) => this.await(fiber));
    const exit = this.fiber.pollUnsafe();
    if (exit)
      return exit;
    if (fiber === this.fiber)
      return fiberJoin(this.fiber);
    this.awaiters++;
    onExitUnsafe(fiber, () => {
      this.awaiters--;
      if (this.awaiters > 0 || this.fiber.pollUnsafe())
        return void_;
      this.onInterrupt?.();
      return fiberInterrupt(this.fiber);
    });
    return fiberJoin(this.fiber);
  }
}
var removeEntry = (self, key, entry) => {
  const current = get2(self.map, key);
  if (isSome2(current) && current.value === entry) {
    remove(self.map, key);
  }
};
var hasExpired = (entry, fiber) => {
  if (entry.expiresAt === undefined) {
    return false;
  }
  return fiber.getRef(ClockRef).currentTimeMillisUnsafe() >= entry.expiresAt;
};
var checkCapacity = (self) => {
  let diff = size(self.map) - self.capacity;
  if (diff <= 0)
    return;
  for (const [key] of self.map) {
    remove(self.map, key);
    diff--;
    if (diff === 0)
      return;
  }
};
var getImpl = (self, key, fiber, isRead = true) => {
  const oentry = get2(self.map, key);
  if (isNone2(oentry)) {
    return;
  } else if (hasExpired(oentry.value, fiber)) {
    remove(self.map, key);
    return;
  } else if (isRead) {
    remove(self.map, key);
    set(self.map, key, oentry.value);
  }
  return oentry.value;
};
var invalidate = /* @__PURE__ */ dual(2, (self, key) => sync(() => {
  remove(self.map, key);
}));
// node_modules/effect/dist/Latch.js
var makeUnsafe7 = makeLatchUnsafe;
var make19 = makeLatch;

// node_modules/effect/dist/MutableRef.js
var TypeId22 = "~effect/MutableRef";
var MutableRefProto = {
  [TypeId22]: TypeId22,
  ...PipeInspectableProto,
  toJSON() {
    return {
      _id: "MutableRef",
      current: toJson(this.current)
    };
  }
};
var make20 = (value) => {
  const ref = Object.create(MutableRefProto);
  ref.current = value;
  return ref;
};

// node_modules/effect/dist/Channel.js
var TypeId23 = "~effect/Channel";
var isChannel = (u) => hasProperty2(u, TypeId23);
var ChannelProto = {
  [TypeId23]: {
    _Env: identity,
    _InErr: identity,
    _InElem: identity,
    _OutErr: identity,
    _OutElem: identity
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var fromTransform = (transform) => {
  const self = Object.create(ChannelProto);
  self.transform = (upstream, scope) => catchCause2(transform(upstream, scope), (cause) => succeed5(failCause3(cause)));
  return self;
};
var transformPull = (self, f) => fromTransform((upstream, scope) => flatMap3(toTransform(self)(upstream, scope), (pull) => f(pull, scope)));
var fromPull = (effect) => fromTransform((_, __) => effect);
var fromTransformBracket = (f) => fromTransform(fnUntraced2(function* (upstream, scope) {
  const closableScope = forkUnsafe2(scope);
  const onCause = (cause) => close(closableScope, doneExitFromCause(cause));
  const pull = yield* onError2(f(upstream, scope, closableScope), onCause);
  return onError2(pull, onCause);
}));
var toTransform = (channel) => channel.transform;
var DefaultChunkSize = 4096;
var suspend3 = (evaluate) => fromTransform((upstream, scope) => suspend2(() => toTransform(evaluate())(upstream, scope)));
var fromIteratorArray = (iterator, chunkSize = DefaultChunkSize) => {
  const size = normalizeNonEmpty(chunkSize);
  return fromPull(sync2(() => {
    const iter = iterator();
    let done = none2();
    return suspend2(() => {
      if (done._tag === "Some")
        return done2(done.value);
      const buffer = [];
      while (buffer.length < size) {
        const state = iter.next();
        if (state.done) {
          if (buffer.length === 0) {
            return done2(state.value);
          }
          done = some2(state.value);
          break;
        }
        buffer.push(state.value);
      }
      return succeed5(buffer);
    });
  }));
};
var fromIterableArray = (iterable, chunkSize = DefaultChunkSize) => fromIteratorArray(() => iterable[Symbol.iterator](), chunkSize);
var succeed7 = (value) => fromEffect(succeed5(value));
var empty7 = /* @__PURE__ */ fromPull(/* @__PURE__ */ succeed5(/* @__PURE__ */ done2()));
var fail8 = (error) => fromPull(succeed5(fail6(error)));
var failCause5 = (cause) => fromPull(failCause3(cause));
var fromEffect = (effect) => fromPull(sync2(() => {
  let done = false;
  return suspend2(() => {
    if (done)
      return done2();
    done = true;
    return effect;
  });
}));
var fromReadableStream = (options) => fromTransform((_, scope) => readableStreamToPullUnsafe({
  scope,
  readable: options.evaluate(),
  onError: options.onError,
  releaseLockOnEnd: options.releaseLockOnEnd
}));
var readableStreamToPullUnsafe = (options) => {
  const reader = options.readable.getReader();
  const exit = options.exit ?? make20(undefined);
  const pull = suspend2(() => {
    if (exit.current)
      return exit.current;
    return matchCauseEffect2(tryPromise2({
      try: () => reader.read(),
      catch: options.onError
    }), {
      onFailure: (cause) => exit.current ?? failCause3(cause),
      onSuccess: ({
        done,
        value
      }) => {
        if (exit.current)
          return exit.current;
        return done ? done2() : succeed5(of(value));
      }
    });
  });
  return as2(addFinalizer2(options.scope, options.releaseLockOnEnd ? sync2(() => reader.releaseLock()) : promise2(() => reader.cancel().catch((error) => reader.closed.then(() => Promise.reject(error), constVoid))).pipe(ensuring2(sync2(() => reader.releaseLock())))), pull);
};
var map8 = /* @__PURE__ */ dual(2, (self, f) => transformPull(self, (pull) => sync2(() => {
  let i = 0;
  return map5(pull, (o) => f(o, i++));
})));
var concurrencyIsSequential = (concurrency) => concurrency === undefined || concurrency !== "unbounded" && concurrency <= 1;
var mapEffect = /* @__PURE__ */ dual((args) => isChannel(args[0]), (self, f, options) => concurrencyIsSequential(options?.concurrency) ? mapEffectSequential(self, f) : mapEffectConcurrent(self, f, options));
var mapEffectSequential = (self, f) => fromTransform((upstream, scope) => {
  let i = 0;
  return map5(toTransform(self)(upstream, scope), flatMap3((o) => f(o, i++)));
});
var mapEffectConcurrent = (self, f, options) => fromTransformBracket(fnUntraced2(function* (upstream, scope, forkedScope) {
  let i = 0;
  const pull = yield* toTransform(self)(upstream, scope);
  const concurrencyN = options.concurrency === "unbounded" ? Number.MAX_SAFE_INTEGER : Math.min(options.concurrency, Number.MAX_SAFE_INTEGER);
  const queue = yield* bounded(0);
  yield* addFinalizer2(forkedScope, shutdown(queue));
  const runFork = runForkWith2(yield* context2());
  const trackFiber = runIn(forkedScope);
  if (options.unordered) {
    const semaphore = makeUnsafe5(concurrencyN);
    const release = constant(semaphore.release(1));
    const handle = matchCauseEffect2({
      onFailure: (cause) => flatMap3(failCause4(queue, cause), release),
      onSuccess: (value) => flatMap3(offer(queue, value), release)
    });
    yield* semaphore.take(1).pipe(flatMap3(() => pull), flatMap3((value) => {
      const index = i++;
      trackFiber(runFork(handle(suspend2(() => f(value, index)))));
      return void_3;
    }), forever3({
      disableYield: true
    }), catchCause2((cause) => semaphore.withPermits(concurrencyN - 1)(failCause4(queue, cause))), forkIn2(forkedScope));
  } else {
    const effects = yield* bounded(concurrencyN - 2);
    yield* addFinalizer2(forkedScope, shutdown(effects));
    yield* take2(effects).pipe(flatten3, flatMap3((value) => offer(queue, value)), forever3({
      disableYield: true
    }), catchCause2((cause) => failCause4(queue, cause)), forkIn2(forkedScope));
    let errorCause;
    const onExit = (exit) => {
      if (exit._tag === "Success")
        return;
      errorCause = exit.cause;
      failCauseUnsafe(queue, exit.cause);
    };
    yield* pull.pipe(flatMap3((value) => {
      if (errorCause)
        return failCause3(errorCause);
      const index = i++;
      const fiber = runFork(suspend2(() => f(value, index)));
      trackFiber(fiber);
      fiber.addObserver(onExit);
      return offer(effects, join(fiber));
    }), forever3({
      disableYield: true
    }), catchCause2((cause) => offer(effects, failCause2(cause)).pipe(andThen2(failCause4(effects, cause)))), forkIn2(forkedScope));
  }
  return take2(queue);
}));
var flatMap4 = /* @__PURE__ */ dual((args) => isChannel(args[0]), (self, f, options) => concurrencyIsSequential(options?.concurrency) ? flatMapSequential(self, f) : flatMapConcurrent(self, f, options));
var flatMapSequential = (self, f) => fromTransform((upstream, scope) => map5(toTransform(self)(upstream, scope), (pull) => {
  let childPull;
  let childScope;
  const makePull = flatMap3(pull, (value) => {
    childScope ??= forkUnsafe2(scope);
    return flatMapEager2(toTransform(f(value))(upstream, childScope), (pull) => {
      childPull = catchHalt(pull);
      return childPull;
    });
  });
  const catchHalt = catchDone((_) => {
    childPull = undefined;
    if (childScope.state._tag === "Empty") {
      return makePull;
    }
    const close2 = close(childScope, void_2);
    childScope = undefined;
    return flatMap3(close2, () => makePull);
  });
  return suspend2(() => childPull ?? makePull);
}));
var flatMapConcurrent = (self, f, options) => self.pipe(map8(f), mergeAll3(options));
var flattenArray = (self) => transformPull(self, (pull) => {
  let array;
  let index = 0;
  const pump = suspend2(function loop() {
    if (array === undefined) {
      return flatMap3(pull, (array_) => {
        switch (array_.length) {
          case 0:
            return loop();
          case 1:
            return succeed5(array_[0]);
          default: {
            array = array_;
            return succeed5(array_[index++]);
          }
        }
      });
    }
    const next = array[index++];
    if (index >= array.length) {
      array = undefined;
      index = 0;
    }
    return succeed5(next);
  });
  return succeed5(pump);
});
var catchCause3 = /* @__PURE__ */ dual(2, (self, f) => fromTransform((upstream, scope) => {
  let forkedScope = forkUnsafe2(scope);
  return map5(toTransform(self)(upstream, forkedScope), (pull) => {
    let currentPull = pull.pipe(catchCause2((cause) => {
      if (isDoneCause(cause)) {
        return failCause3(cause);
      }
      const toClose = forkedScope;
      forkedScope = forkUnsafe2(scope);
      return close(toClose, failCause2(cause)).pipe(andThen2(toTransform(f(cause))(upstream, forkedScope)), flatMap3((childPull) => {
        currentPull = childPull;
        return childPull;
      }));
    }));
    return suspend2(() => currentPull);
  });
}));
var catchCauseFilter2 = /* @__PURE__ */ dual(3, (self, filter, f) => catchCause3(self, (cause) => {
  const result = filter(cause);
  return isFailure2(result) ? failCause5(result.failure) : f(result.success, cause);
}));
var catch_3 = /* @__PURE__ */ dual(2, (self, f) => catchCauseFilter2(self, findRecoverableError, (e) => f(e)));
var catchIf3 = /* @__PURE__ */ dual((args) => isChannel(args[0]), (self, predicate, f, orElse) => catch_3(self, (err) => {
  return predicate(err) ? f(err) : orElse ? orElse(err) : fail8(err);
}));
var mapError4 = /* @__PURE__ */ dual(2, (self, f) => transformPull(self, (pull) => succeed5(mapError3(pull, (err) => isDone2(err) ? err : f(err)))));
var mergeAll3 = /* @__PURE__ */ dual(2, (channels, {
  bufferSize = 16,
  concurrency,
  switch: switch_ = false
}) => fromTransformBracket(fnUntraced2(function* (upstream, scope, forkedScope) {
  const concurrencyN = concurrency === "unbounded" ? Number.MAX_SAFE_INTEGER : Math.max(1, concurrency);
  const semaphore = switch_ ? undefined : makeUnsafe5(concurrencyN);
  const doneLatch = yield* make19(true);
  const fibers = new Map;
  const queue = yield* bounded(bufferSize);
  yield* addFinalizer2(forkedScope, shutdown(queue));
  const pull = yield* toTransform(channels)(upstream, scope);
  yield* gen3(function* () {
    while (true) {
      let pullFiber;
      if (semaphore) {
        if (fibers.size < concurrencyN) {
          yield* semaphore.take(1);
        } else {
          pullFiber = yield* forkChild2(pull);
          yield* raceFirst2(semaphore.take(1), andThen2(join(pullFiber), never2));
        }
      }
      const channel = pullFiber === undefined ? yield* pull : yield* join(pullFiber);
      const childScope = forkUnsafe2(forkedScope);
      const childPull = yield* toTransform(channel)(upstream, childScope);
      while (fibers.size >= concurrencyN) {
        const [fiber, fiberScope] = headUnsafe(fibers);
        fibers.delete(fiber);
        if (fibers.size === 0)
          yield* doneLatch.open;
        yield* interrupt4(fiber);
        yield* ignoreCause2(close(fiberScope, interrupt2()));
      }
      const fiber = yield* childPull.pipe(tap2(() => yieldNow2), flatMap3((value) => offer(queue, value)), forever3({
        disableYield: true
      }), onError2(fnUntraced2(function* (cause) {
        const exit = doneExitFromCause(cause);
        const closeExit = yield* exit2(close(childScope, exit));
        if (!fibers.has(fiber))
          return;
        const failure = asVoidAll([exit, closeExit]);
        if (isFailure3(failure))
          yield* failCause4(queue, failure.cause);
        fibers.delete(fiber);
        if (semaphore)
          yield* semaphore.release(1);
        if (fibers.size === 0)
          yield* doneLatch.open;
      })), forkChild2);
      doneLatch.closeUnsafe();
      fibers.set(fiber, childScope);
    }
  }).pipe(catchCause2((cause) => {
    const halt = filterDone(cause);
    if (isSuccess2(halt)) {
      return doneLatch.whenOpen(failCause4(queue, cause));
    }
    return failCause4(queue, cause);
  }), forkIn2(forkedScope));
  return take2(queue);
})));
var merge3 = /* @__PURE__ */ dual((args) => isChannel(args[0]) && isChannel(args[1]), (left, right, options) => fromTransformBracket(fnUntraced2(function* (upstream, _scope, forkedScope) {
  const strategy = options?.haltStrategy ?? "both";
  const queue = yield* bounded(0);
  yield* addFinalizer2(forkedScope, shutdown(queue));
  let done = 0;
  function onExit(side, cause) {
    done++;
    if (!isDoneCause(cause)) {
      return failCause4(queue, cause);
    }
    switch (strategy) {
      case "both": {
        return done === 2 ? failCause4(queue, cause) : void_3;
      }
      case "left":
      case "right": {
        return side === strategy ? failCause4(queue, cause) : void_3;
      }
      case "either": {
        return failCause4(queue, cause);
      }
    }
  }
  const runSide = (side, channel, scope) => toTransform(channel)(upstream, scope).pipe(flatMap3((pull) => pull.pipe(flatMap3((value) => offer(queue, value)), forever3)), onError2((cause) => onExitPrimitive2(doneExitFromCause(cause), (exit) => close(scope, exit)).pipe(matchCauseEffect2({
    onFailure: (cause) => onExit(side, cause),
    onSuccess: () => onExit(side, cause)
  }))), forkIn2(forkedScope, {
    startImmediately: true
  }));
  yield* runSide("left", left, forkUnsafe2(forkedScope));
  yield* runSide("right", right, forkUnsafe2(forkedScope));
  return take2(queue);
})));
var unwrap2 = (channel) => fromTransform((upstream, scope) => {
  let pull;
  return succeed5(suspend2(() => {
    if (pull)
      return pull;
    return channel.pipe(provide(scope), flatMap3((channel) => toTransform(channel)(upstream, scope)), flatMap3((pull_) => pull = pull_));
  }));
});
var interruptWhen = /* @__PURE__ */ dual(2, (self, effect) => merge3(self, fromPull(succeed5(flatMap3(effect, done2))), {
  haltStrategy: "either"
}));
var onExit3 = /* @__PURE__ */ dual(2, (self, finalizer) => fromTransformBracket((upstream, scope, forkedScope) => addFinalizerExit(forkedScope, finalizer).pipe(andThen2(toTransform(self)(upstream, scope)))));
var ensuring3 = /* @__PURE__ */ dual(2, (self, finalizer) => onExit3(self, (_) => finalizer));
var runWith = (self, f, onHalt) => suspend2(() => {
  const scope = makeUnsafe3();
  const makePull = toTransform(self)(done2(), scope);
  return catchDone(flatMap3(makePull, f), onHalt ? onHalt : succeed5).pipe(onExit2((exit) => close(scope, exit)));
});
var runForEach = /* @__PURE__ */ dual(2, (self, f) => runWith(self, (pull) => forever3(flatMap3(pull, f), {
  disableYield: true
})));
var mkUint8Array = (self) => map5(runFold(self, () => ({
  bytes: 0,
  arrays: []
}), (acc, chunk) => {
  for (let i = 0;i < chunk.length; i++) {
    acc.bytes += chunk[i].length;
    acc.arrays.push(chunk[i]);
  }
  return acc;
}), ({
  arrays,
  bytes
}) => {
  const result = new Uint8Array(bytes);
  let offset = 0;
  for (let i = 0;i < arrays.length; i++) {
    const array = arrays[i];
    result.set(array, offset);
    offset += array.length;
  }
  return result;
});
var runFold = /* @__PURE__ */ dual(3, (self, initial, f) => suspend2(() => {
  let state = initial();
  return runWith(self, (pull) => whileLoop2({
    while: constTrue,
    body: () => pull,
    step: (value) => {
      state = f(state, value);
    }
  }), () => succeed5(state));
}));
var toPull = /* @__PURE__ */ fnUntraced2(function* (self) {
  const semaphore = makeUnsafe5(1);
  const context = yield* context2();
  const scope = get(context, Scope);
  const pull = yield* toTransform(self)(done2(), scope);
  return pull.pipe(provideContext2(context), semaphore.withPermits(1));
}, /* @__PURE__ */ catchCause2((cause) => succeed5(failCause3(cause))));
// node_modules/effect/dist/internal/stream.js
var TypeId24 = "~effect/Stream";
var streamVariance = {
  _R: identity,
  _E: identity,
  _A: identity
};
var Stream = function(channel) {
  this.channel = channel;
};
Stream.prototype = {
  [TypeId24]: streamVariance,
  pipe() {
    return pipeArguments(this, arguments);
  }
};
var fromChannel = (channel) => new Stream(channel);

// node_modules/effect/dist/Stream.js
var TypeId25 = "~effect/Stream";
var isStream = (u) => hasProperty2(u, TypeId25);
var fromChannel2 = fromChannel;
var fromEffect2 = (effect) => fromChannel2(fromEffect(map5(effect, of)));
var fromPull2 = (pull) => fromChannel2(fromPull(pull));
var toChannel = (stream) => stream.channel;
var empty8 = /* @__PURE__ */ fromChannel2(empty7);
var suspend4 = (stream) => {
  const suspended = fromChannel2(suspend3(() => stream().channel));
  suspendedStreams.set(suspended, stream);
  return suspended;
};
var suspendedStreams = /* @__PURE__ */ new WeakMap;
var fail9 = (error) => fromChannel2(fail8(error));
var fromIterable4 = (iterable, options) => Array.isArray(iterable) && options?.chunkSize === undefined ? fromArray2(iterable) : fromChannel2(fromIterableArray(iterable, options?.chunkSize));
var fromArray2 = (array) => isReadonlyArrayNonEmpty(array) ? fromChannel2(succeed7(array)) : empty8;
var fromReadableStream2 = (options) => fromChannel2(fromReadableStream(options));
var paginate = (s, f) => fromPull2(sync2(() => {
  let state = s;
  let done = false;
  return suspend2(function loop() {
    if (done)
      return done2();
    return flatMap3(f(state), ([a, s]) => {
      if (isNone2(s)) {
        done = true;
      } else {
        state = s.value;
      }
      if (!isReadonlyArrayNonEmpty(a))
        return loop();
      return succeed5(a);
    });
  });
}));
var unwrap3 = (effect) => fromChannel2(unwrap2(map5(effect, toChannel)));
var map9 = /* @__PURE__ */ dual(2, (self, f) => suspend4(() => {
  let i = 0;
  return fromChannel2(map8(self.channel, map((o) => f(o, i++))));
}));
var mapEffect2 = /* @__PURE__ */ dual((args) => isStream(args[0]), (self, f, options) => self.channel.pipe(flattenArray, mapEffect(f, options), map8(of), fromChannel2));
var flatMap5 = /* @__PURE__ */ dual((args) => isStream(args[0]), (self, f, options) => self.channel.pipe(flattenArray, flatMap4((a) => f(a).channel, options), fromChannel2));
var catchIf4 = /* @__PURE__ */ dual((args) => isStream(args[0]), (self, predicate, f, orElse) => fromChannel2(catchIf3(toChannel(self), predicate, (e) => f(e).channel, orElse && ((e) => orElse(e).channel))));
var mapError5 = /* @__PURE__ */ dual(2, (self, f) => fromChannel2(mapError4(self.channel, f)));
var interruptWhen2 = /* @__PURE__ */ dual(2, (self, effect) => fromChannel2(interruptWhen(self.channel, effect)));
var ensuring4 = /* @__PURE__ */ dual(2, (self, finalizer) => fromChannel2(ensuring3(self.channel, finalizer)));
var toPull2 = (self) => toPull(self.channel);
var mkArrayBuffer = (self) => map5(mkUint8Array(self.channel), (bytes) => bytes.buffer);
var toReadableStreamWith = /* @__PURE__ */ dual((args) => isStream(args[0]), (self, context, options) => {
  let currentResolve = undefined;
  let fiber = undefined;
  let cancelled = false;
  const latch = makeUnsafe7(false);
  const signal = options?.signal;
  const onAbort = () => fiber.interruptUnsafe();
  return new ReadableStream({
    start(controller) {
      fiber = runFork2(provideContext2(runForEach(transformPull(self.channel, (pull) => succeed5(latch.whenOpen(pull))), (chunk) => sync2(() => {
        latch.closeUnsafe();
        for (let i = 0;i < chunk.length; i++) {
          controller.enqueue(chunk[i]);
        }
        currentResolve();
        currentResolve = undefined;
      })), context));
      fiber.addObserver((exit) => {
        signal?.removeEventListener("abort", onAbort);
        if (cancelled)
          return;
        if (exit._tag === "Failure" && signal?.aborted !== true) {
          controller.error(squash(exit.cause));
        } else {
          controller.close();
        }
      });
      if (signal !== undefined && fiber.pollUnsafe() === undefined) {
        if (signal.aborted)
          onAbort();
        else
          signal.addEventListener("abort", onAbort, {
            once: true
          });
      }
    },
    pull() {
      return new Promise((resolve) => {
        currentResolve = resolve;
        latch.openUnsafe();
      });
    },
    cancel() {
      if (!fiber)
        return;
      cancelled = true;
      return runPromise2(asVoid2(interrupt4(fiber)));
    }
  }, options?.strategy);
});
var toReadableStreamEffect = /* @__PURE__ */ dual((args) => isStream(args[0]), (self, options) => map5(context2(), (context) => toReadableStreamWith(self, context, options)));

// node_modules/effect/dist/ConfigProvider.js
function makeValue(value) {
  return {
    _tag: "Value",
    value
  };
}
function makeRecord(keys, value) {
  return {
    _tag: "Record",
    keys,
    value
  };
}
function makeArray(length, value) {
  return {
    _tag: "Array",
    length,
    value
  };
}
var ConfigProvider = /* @__PURE__ */ Reference("effect/ConfigProvider", {
  defaultValue: () => fromEnv()
});
var Proto8 = {
  ...PipeInspectableProto,
  toJSON() {
    return {
      _id: "ConfigProvider"
    };
  }
};
var identityPath = (path) => path;
function makeProvider(load, mapInput) {
  const self = Object.create(Proto8);
  self.load = load;
  self.mapInput = mapInput;
  return self;
}
function makeSource(get, transform) {
  return makeProvider((path) => get(transform(path)), (f) => makeSource(get, (path) => f(transform(path))));
}
function make21(get) {
  return makeSource(get, identityPath);
}
function emptyStringAsMissing(value, preserveEmptyStrings) {
  return value === "" && !preserveEmptyStrings ? undefined : value;
}
function fromEnvRecord(env, options) {
  const preserveEmptyStrings = options?.preserveEmptyStrings === true;
  const trie = buildEnvTrie(env);
  return make21((path) => succeed5(nodeAtEnv(trie, env, path, preserveEmptyStrings)));
}
function fromEnv(options) {
  if (options?.env !== undefined) {
    return fromEnvRecord(options.env, options);
  }
  let provider;
  return make21((path) => suspend2(() => (provider ??= fromEnvRecord({
    ...globalThis.process?.env,
    ...import.meta?.env
  }, options)).load(path)));
}
function buildEnvTrie(env) {
  const trie = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined)
      continue;
    const segments = name.split("_");
    let node = trie;
    for (const seg of segments) {
      const children = node.children ??= Object.create(null);
      node = children[seg] ??= {};
    }
  }
  return trie;
}
function nodeAtEnv(trie, env, path, preserveEmptyStrings) {
  const key = path.map(String).join("_");
  const leafValue = emptyStringAsMissing(Object.hasOwn(env, key) ? env[key] : undefined, preserveEmptyStrings);
  const trieNode = trieNodeAt(trie, path);
  const children = trieNode?.children ? Object.keys(trieNode.children) : [];
  if (children.length === 0) {
    return leafValue === undefined ? undefined : makeValue(leafValue);
  }
  const allNumeric = children.every(isCanonicalArrayIndex);
  if (allNumeric) {
    const length = Math.max(...children.map((k) => parseInt(k, 10))) + 1;
    return makeArray(length, leafValue);
  }
  return makeRecord(new Set(children), leafValue);
}
function trieNodeAt(root, path) {
  if (path.length === 0)
    return root;
  let node = root;
  for (const seg of path) {
    node = node?.children?.[String(seg)];
    if (!node)
      return;
  }
  return node;
}

// node_modules/effect/dist/Config.js
var TypeId26 = "~effect/Config";
class ConfigError {
  _tag = "ConfigError";
  name = "ConfigError";
  cause;
  constructor(cause) {
    this.cause = cause;
    Object.defineProperty(this, "message", {
      value: cause.toString(),
      enumerable: false,
      configurable: true
    });
  }
  toString() {
    return `ConfigError(${this.message})`;
  }
}
var Proto9 = {
  .../* @__PURE__ */ Prototype2({
    label: "Config",
    evaluate(fiber) {
      return this.parse(fiber.getRef(ConfigProvider));
    }
  }),
  [TypeId26]: TypeId26,
  toJSON() {
    return {
      _id: "Config"
    };
  }
};
function make22(evaluator) {
  const self = Object.create(Proto9);
  self.evaluator = evaluator;
  self.parse = (provider) => flatMapEager2(evaluator(provider, []), fromResult2);
  return self;
}
var isSourceError = (u) => isTagged(u, "SourceError");
var cursorToString = () => "<configuration>";
var mapReasons = (f) => (self) => catchCause2(self, (cause) => failCause3(fromReasons(cause.reasons.map(f))));
var loadCursor = (provider, path) => provider.load(path).pipe(mapReasons((reason) => isFailReason2(reason) ? makeDieReason(reason.error).annotate(reasonAnnotations2(reason)) : reason), mapEager2((node) => ({
  provider,
  path,
  node,
  toString: cursorToString
})));
var loadChildCursor = (cursor, segment) => loadCursor(cursor.provider, [...cursor.path, segment]);
var decodeFromCursor = (ast, decode) => decodeTo(unknown, ast, new Transformation(transformEffect((input) => decode(input)), passthrough2()));
var isScalarInput = (ast) => {
  switch (ast._tag) {
    case "Union":
      return ast.types.every(isScalarInput);
    case "Objects":
    case "Arrays":
    case "Suspend":
      return false;
    default:
      return true;
  }
};
var hasProviderInput = (ast, node) => {
  switch (ast._tag) {
    case "Objects":
      return node?._tag === "Record";
    case "Arrays":
      return node?._tag === "Array";
    case "Union":
      return ast.types.some((ast) => hasProviderInput(ast, node));
    case "Suspend":
      return hasProviderInput(ast.thunk(), node);
    default:
      return node?.value !== undefined;
  }
};
var toConfigCursorAST = /* @__PURE__ */ memoize((root) => {
  const seen = new WeakSet;
  const recur = applyToSelfOrLastLinkEncoding((ast) => {
    seen.add(ast);
    switch (ast._tag) {
      case "Objects": {
        const materialize = fnUntraced2(function* (cursor) {
          if (cursor.node?._tag !== "Record") {
            return;
          }
          const node = cursor.node;
          const keys = new Set;
          for (const property of ast.propertySignatures) {
            if (typeof property.name === "string")
              keys.add(property.name);
          }
          if (ast.indexSignatures.length > 0) {
            const input = {};
            for (const key of node.keys) {
              assignProperty(input, key, undefined);
            }
            for (const is of ast.indexSignatures) {
              for (const key of getIndexSignatureKeys(input, is.parameter)) {
                if (typeof key === "string")
                  keys.add(key);
              }
            }
          }
          const out = {};
          for (const key of keys) {
            const child = yield* loadChildCursor(cursor, key);
            if (child.node !== undefined)
              assignProperty(out, key, child);
          }
          return out;
        });
        return decodeFromCursor(ast.recur(recur, (ast) => ast), materialize);
      }
      case "Arrays": {
        const materialize = fnUntraced2(function* (cursor) {
          if (cursor.node?._tag !== "Array") {
            return;
          }
          const out = [];
          for (let i = 0;i < cursor.node.length; i++) {
            out.push(yield* loadChildCursor(cursor, i));
          }
          return out;
        });
        return decodeFromCursor(ast.recur(recur), materialize);
      }
      case "Union":
        for (const member of ast.types) {
          recur(member);
        }
        if (!isScalarInput(ast))
          return ast.recur(recur);
        break;
      case "Suspend": {
        const target = ast.thunk();
        if (!seen.has(target))
          recur(target);
        return ast.recur(recur);
      }
      case "Declaration":
      case "Any":
        throw new globalThis.Error("Config.schema does not support opaque StringTree encodings", {
          cause: ast
        });
    }
    return decodeFromCursor(ast, (cursor) => succeed5(cursor.node?.value));
  });
  return recur(root);
});
function schema(codec, path) {
  const codecStringTree = toCodecStringTree2(codec);
  const encodedAst = toEncoded(codecStringTree.ast);
  const decodeCursor = decodeUnknownEffect(make18(toConfigCursorAST(codecStringTree.ast)));
  const localPath = typeof path === "string" ? [path] : path ?? [];
  return make22((provider, pathPrefix) => {
    const fullPath = [...pathPrefix, ...localPath];
    return loadCursor(provider, fullPath).pipe(flatMapEager2((cursor) => decodeCursor(cursor).pipe(mapEager2(succeed2), catchEager2((issue) => {
      const error = new ConfigError(new SchemaError(fullPath.length > 0 ? new Pointer(fullPath, issue) : issue));
      return hasProviderInput(encodedAst, cursor.node) ? fail6(error) : succeed5(fail2(error));
    }))), mapReasons((reason) => isDieReason2(reason) && isSourceError(reason.defect) ? makeFailReason(new ConfigError(reason.defect)).annotate(reasonAnnotations2(reason)) : reason));
  });
}
function Redacted2(name) {
  return schema(Redacted(String5), name);
}
// node_modules/effect/dist/Ref.js
var TypeId27 = "~effect/Ref";
var RefProto = {
  [TypeId27]: {
    _A: identity
  },
  ...PipeInspectableProto,
  toJSON() {
    return {
      _id: "Ref",
      ref: this.ref
    };
  }
};
var makeUnsafe8 = (value) => {
  const self = Object.create(RefProto);
  self.ref = make20(value);
  return self;
};
// node_modules/effect/dist/SynchronizedRef.js
var TypeId28 = "~effect/SynchronizedRef";
var Proto10 = {
  ...PipeInspectableProto,
  [TypeId28]: TypeId28,
  toJSON() {
    return {
      _id: "SynchronizedRef",
      value: this.backing.ref.current
    };
  }
};
var makeUnsafe9 = (value) => {
  const self = Object.create(Proto10);
  self.semaphore = makeUnsafe5(1);
  self.backing = makeUnsafe8(value);
  return self;
};
var make23 = (value) => sync2(() => makeUnsafe9(value));
var getUnsafe3 = (self) => self.backing.ref.current;
var updateEffect = /* @__PURE__ */ dual(2, (self, f) => self.semaphore.withPermit(suspend2(() => {
  const value = getUnsafe3(self);
  return map5(f(value), (newValue) => {
    self.backing.ref.current = newValue;
  });
})));
// packages/actions/src/asset-manifest.ts
import { basename, extname } from "path";

// node_modules/csv-parse/lib/api/CsvError.js
class CsvError extends Error {
  constructor(code, message, options, ...contexts) {
    if (Array.isArray(message))
      message = message.join(" ").trim();
    super(message);
    if (Error.captureStackTrace !== undefined) {
      Error.captureStackTrace(this, CsvError);
    }
    this.code = code;
    for (const context of contexts) {
      for (const key in context) {
        const value = context[key];
        this[key] = Buffer.isBuffer(value) ? value.toString(options.encoding) : value == null ? value : JSON.parse(JSON.stringify(value));
      }
    }
  }
}

// node_modules/csv-parse/lib/utils/is_object.js
var is_object = function(obj) {
  return typeof obj === "object" && obj !== null && !Array.isArray(obj);
};

// node_modules/csv-parse/lib/api/normalize_columns_array.js
var normalize_columns_array = function(columns) {
  const normalizedColumns = [];
  for (let i = 0, l = columns.length;i < l; i++) {
    const column = columns[i];
    if (column === undefined || column === null || column === false) {
      normalizedColumns[i] = { disabled: true };
    } else if (typeof column === "string" || typeof column === "number") {
      normalizedColumns[i] = { name: `${column}` };
    } else if (is_object(column)) {
      if (typeof column.name !== "string") {
        throw new CsvError("CSV_OPTION_COLUMNS_MISSING_NAME", [
          "Option columns missing name:",
          `property "name" is required at position ${i}`,
          "when column is an object literal"
        ]);
      }
      normalizedColumns[i] = column;
    } else {
      throw new CsvError("CSV_INVALID_COLUMN_DEFINITION", [
        "Invalid column definition:",
        "expect a string or a literal object,",
        `got ${JSON.stringify(column)} at position ${i}`
      ]);
    }
  }
  return normalizedColumns;
};

// node_modules/csv-parse/lib/utils/ResizeableBuffer.js
class ResizeableBuffer {
  constructor(size = 100) {
    this.size = size;
    this.length = 0;
    this.buf = Buffer.allocUnsafe(size);
  }
  prepend(val) {
    if (Buffer.isBuffer(val)) {
      const length = this.length + val.length;
      if (length >= this.size) {
        this.resize();
        if (length >= this.size) {
          throw Error("INVALID_BUFFER_STATE");
        }
      }
      const buf = this.buf;
      this.buf = Buffer.allocUnsafe(this.size);
      val.copy(this.buf, 0);
      buf.copy(this.buf, val.length);
      this.length += val.length;
    } else {
      const length = this.length++;
      if (length === this.size) {
        this.resize();
      }
      const buf = this.clone();
      this.buf[0] = val;
      buf.copy(this.buf, 1, 0, length);
    }
  }
  append(val) {
    const length = this.length++;
    if (length === this.size) {
      this.resize();
    }
    this.buf[length] = val;
  }
  clone() {
    return Buffer.from(this.buf.slice(0, this.length));
  }
  resize() {
    const length = this.length;
    this.size = this.size * 2;
    const buf = Buffer.allocUnsafe(this.size);
    this.buf.copy(buf, 0, 0, length);
    this.buf = buf;
  }
  toString(encoding) {
    if (encoding) {
      return this.buf.toString(encoding, 0, this.length);
    } else {
      return Uint8Array.prototype.slice.call(this.buf.slice(0, this.length));
    }
  }
  toJSON() {
    return this.toString("utf8");
  }
  reset() {
    this.length = 0;
  }
}
var ResizeableBuffer_default = ResizeableBuffer;

// node_modules/csv-parse/lib/api/init_state.js
var init_state = function(options) {
  const timchars = [
    32,
    9,
    10,
    13,
    12,
    11,
    160,
    5760,
    8192,
    8193,
    8194,
    8195,
    8196,
    8197,
    8198,
    8199,
    8200,
    8201,
    8202,
    8232,
    8233,
    8239,
    8287,
    12288,
    65279
  ].reduce((acc, codepoint) => {
    const encoded = Buffer.from(String.fromCharCode(codepoint), options.encoding);
    if (codepoint !== 63 && encoded.length === 1 && encoded[0] === 63) {
      return acc;
    }
    acc.push(encoded);
    return acc;
  }, []);
  const timcharFirstBytes = new Uint8Array(256);
  for (const t of timchars)
    timcharFirstBytes[t[0]] = 1;
  return {
    bomSkipped: false,
    bufBytesStart: 0,
    castField: options.cast_function,
    commenting: false,
    delimiterBufPrevious: undefined,
    delimiterDiscovered: false,
    error: undefined,
    enabled: options.from_line === 1,
    escaping: false,
    escapeIsQuote: Buffer.isBuffer(options.escape) && Buffer.isBuffer(options.quote) && Buffer.compare(options.escape, options.quote) === 0,
    expectedRecordLength: Array.isArray(options.columns) ? options.columns.length : undefined,
    field: new ResizeableBuffer_default(20),
    firstLineToHeaders: options.cast_first_line_to_header,
    needMoreDataSize: Math.max(options.comment !== null ? options.comment.length : 0, ...options.delimiter ? options.delimiter.map((delimiter) => delimiter.length) : [], options.delimiter_auto ? 1 : 0, options.quote !== null ? options.quote.length : 0, ...timchars.map((t) => t.length)),
    previousBuf: undefined,
    quoting: false,
    stop: false,
    rawBuffer: new ResizeableBuffer_default(100),
    record: [],
    recordHasError: false,
    record_length: 0,
    recordDelimiterMaxLength: options.record_delimiter.length === 0 ? 0 : Math.max(...options.record_delimiter.map((v) => v.length)),
    trimChars: [
      Buffer.from(" ", options.encoding)[0],
      Buffer.from("\t", options.encoding)[0]
    ],
    wasQuoting: false,
    wasRowDelimiter: false,
    timchars,
    timcharFirstBytes
  };
};

// node_modules/csv-parse/lib/utils/underscore.js
var underscore = function(str) {
  return str.replace(/([A-Z])/g, function(_, match) {
    return "_" + match.toLowerCase();
  });
};

// node_modules/csv-parse/lib/api/normalize_options.js
var normalize_options = function(opts) {
  const options = {};
  for (const opt in opts) {
    options[underscore(opt)] = opts[opt];
  }
  if (options.encoding === undefined || options.encoding === true) {
    options.encoding = "utf8";
  } else if (options.encoding === null || options.encoding === false) {
    options.encoding = null;
  } else if (typeof options.encoding !== "string" && options.encoding !== null) {
    throw new CsvError("CSV_INVALID_OPTION_ENCODING", [
      "Invalid option encoding:",
      "encoding must be a string or null to return a buffer,",
      `got ${JSON.stringify(options.encoding)}`
    ], options);
  }
  if (options.bom === undefined || options.bom === null || options.bom === false) {
    options.bom = false;
  } else if (options.bom !== true) {
    throw new CsvError("CSV_INVALID_OPTION_BOM", [
      "Invalid option bom:",
      "bom must be true,",
      `got ${JSON.stringify(options.bom)}`
    ], options);
  }
  options.cast_function = null;
  if (options.cast === undefined || options.cast === null || options.cast === false || options.cast === "") {
    options.cast = undefined;
  } else if (typeof options.cast === "function") {
    options.cast_function = options.cast;
    options.cast = true;
  } else if (options.cast !== true) {
    throw new CsvError("CSV_INVALID_OPTION_CAST", [
      "Invalid option cast:",
      "cast must be true or a function,",
      `got ${JSON.stringify(options.cast)}`
    ], options);
  }
  if (options.cast_date === undefined || options.cast_date === null || options.cast_date === false || options.cast_date === "") {
    options.cast_date = false;
  } else if (options.cast_date === true) {
    options.cast_date = function(value) {
      const date = Date.parse(value);
      return !isNaN(date) ? new Date(date) : value;
    };
  } else if (typeof options.cast_date !== "function") {
    throw new CsvError("CSV_INVALID_OPTION_CAST_DATE", [
      "Invalid option cast_date:",
      "cast_date must be true or a function,",
      `got ${JSON.stringify(options.cast_date)}`
    ], options);
  }
  options.cast_first_line_to_header = undefined;
  if (options.columns === true) {
    options.cast_first_line_to_header = undefined;
  } else if (typeof options.columns === "function") {
    options.cast_first_line_to_header = options.columns;
    options.columns = true;
  } else if (Array.isArray(options.columns)) {
    options.columns = normalize_columns_array(options.columns);
  } else if (options.columns === undefined || options.columns === null || options.columns === false) {
    options.columns = false;
  } else {
    throw new CsvError("CSV_INVALID_OPTION_COLUMNS", [
      "Invalid option columns:",
      "expect an array, a function or true,",
      `got ${JSON.stringify(options.columns)}`
    ], options);
  }
  if (options.group_columns_by_name === undefined || options.group_columns_by_name === null || options.group_columns_by_name === false) {
    options.group_columns_by_name = false;
  } else if (options.group_columns_by_name !== true) {
    throw new CsvError("CSV_INVALID_OPTION_GROUP_COLUMNS_BY_NAME", [
      "Invalid option group_columns_by_name:",
      "expect an boolean,",
      `got ${JSON.stringify(options.group_columns_by_name)}`
    ], options);
  } else if (options.columns === false) {
    throw new CsvError("CSV_INVALID_OPTION_GROUP_COLUMNS_BY_NAME", [
      "Invalid option group_columns_by_name:",
      "the `columns` mode must be activated."
    ], options);
  }
  if (options.comment === undefined || options.comment === null || options.comment === false || options.comment === "") {
    options.comment = null;
  } else {
    if (typeof options.comment === "string") {
      options.comment = Buffer.from(options.comment, options.encoding);
    }
    if (!Buffer.isBuffer(options.comment)) {
      throw new CsvError("CSV_INVALID_OPTION_COMMENT", [
        "Invalid option comment:",
        "comment must be a buffer or a string,",
        `got ${JSON.stringify(options.comment)}`
      ], options);
    }
  }
  if (options.comment_no_infix === undefined || options.comment_no_infix === null || options.comment_no_infix === false) {
    options.comment_no_infix = false;
  } else if (options.comment_no_infix !== true) {
    throw new CsvError("CSV_INVALID_OPTION_COMMENT", [
      "Invalid option comment_no_infix:",
      "value must be a boolean,",
      `got ${JSON.stringify(options.comment_no_infix)}`
    ], options);
  }
  if (options.delimiter_auto === undefined || options.delimiter_auto === null || options.delimiter_auto === false) {
    options.delimiter_auto = false;
  } else if (options.delimiter_auto === true) {
    options.delimiter_auto = {};
  } else if (!is_object(options.delimiter_auto)) {
    throw new CsvError("CSV_INVALID_OPTION_DELIMITER_AUTO", [
      "Invalid option delimiter_auto:",
      "delimiter_auto must be a boolean or a configuration object,",
      `got ${JSON.stringify(options.delimiter_auto)}`
    ], options);
  }
  if (options.delimiter_auto) {
    if (options.delimiter_auto.preferred === undefined)
      options.delimiter_auto.preferred = {
        [44]: 1.8,
        [9]: 1.8,
        [59]: 1.6,
        [32]: 1.6,
        [58]: 1.5,
        [46]: 1.4,
        [47]: 1.4
      };
    else if (!is_object(options.delimiter_auto.preferred)) {
      throw new CsvError("CSV_INVALID_OPTION_DELIMITER_AUTO", [
        "Invalid option delimiter_auto:",
        "preferred must be an object,",
        `got ${JSON.stringify(options.delimiter_auto.preferred)}`
      ], options);
    }
    if (options.delimiter_auto.score === undefined)
      options.delimiter_auto.score = (info, options) => {
        return (info.total - info.std) * (options.preferred[info.char_code] || 1);
      };
    else if (typeof options.delimiter_auto.score !== "function") {
      throw new CsvError("CSV_INVALID_OPTION_DELIMITER_AUTO", [
        "Invalid option delimiter_auto:",
        "score must be a function,",
        `got ${JSON.stringify(options.delimiter_auto.score)}`
      ], options);
    }
    if (options.delimiter_auto.size === undefined)
      options.delimiter_auto.size = 2048;
    else if (typeof options.delimiter_auto.size !== "number") {
      throw new CsvError("CSV_INVALID_OPTION_DELIMITER_AUTO", [
        "Invalid option delimiter_auto:",
        "size must be a number,",
        `got ${JSON.stringify(options.delimiter_auto.size)}`
      ], options);
    }
  }
  const delimiter_json = JSON.stringify(options.delimiter);
  if (options.delimiter_auto !== false) {
    options.delimiter = [];
  }
  if (!Array.isArray(options.delimiter)) {
    if (options.delimiter === undefined || options.delimiter === null || options.delimiter === false) {
      options.delimiter = Buffer.from(",", options.encoding);
    }
    options.delimiter = [options.delimiter];
  }
  options.delimiter = options.delimiter.map(function(delimiter) {
    if (typeof delimiter === "string") {
      delimiter = Buffer.from(delimiter, options.encoding);
    }
    if (!Buffer.isBuffer(delimiter) || delimiter.length === 0) {
      throw new CsvError("CSV_INVALID_OPTION_DELIMITER", [
        "Invalid option delimiter:",
        "delimiter must be a non empty string or buffer or array of string|buffer,",
        `got ${delimiter_json}`
      ], options);
    }
    return delimiter;
  });
  if (options.escape === undefined || options.escape === true) {
    options.escape = Buffer.from('"', options.encoding);
  } else if (typeof options.escape === "string") {
    options.escape = Buffer.from(options.escape, options.encoding);
  } else if (options.escape === null || options.escape === false) {
    options.escape = null;
  }
  if (options.escape !== null) {
    if (!Buffer.isBuffer(options.escape)) {
      throw new Error(`Invalid Option: escape must be a buffer, a string or a boolean, got ${JSON.stringify(options.escape)}`);
    }
  }
  if (options.from === undefined || options.from === null) {
    options.from = 1;
  } else {
    if (typeof options.from === "string" && /\d+/.test(options.from)) {
      options.from = parseInt(options.from);
    }
    if (Number.isInteger(options.from)) {
      if (options.from < 0) {
        throw new Error(`Invalid Option: from must be a positive integer, got ${JSON.stringify(opts.from)}`);
      }
    } else {
      throw new Error(`Invalid Option: from must be an integer, got ${JSON.stringify(options.from)}`);
    }
  }
  if (options.from_line === undefined || options.from_line === null) {
    options.from_line = 1;
  } else {
    if (typeof options.from_line === "string" && /\d+/.test(options.from_line)) {
      options.from_line = parseInt(options.from_line);
    }
    if (Number.isInteger(options.from_line)) {
      if (options.from_line <= 0) {
        throw new Error(`Invalid Option: from_line must be a positive integer greater than 0, got ${JSON.stringify(opts.from_line)}`);
      }
    } else {
      throw new Error(`Invalid Option: from_line must be an integer, got ${JSON.stringify(opts.from_line)}`);
    }
  }
  if (options.ignore_last_delimiters === undefined || options.ignore_last_delimiters === null) {
    options.ignore_last_delimiters = false;
  } else if (typeof options.ignore_last_delimiters === "number") {
    options.ignore_last_delimiters = Math.floor(options.ignore_last_delimiters);
    if (options.ignore_last_delimiters === 0) {
      options.ignore_last_delimiters = false;
    }
  } else if (typeof options.ignore_last_delimiters !== "boolean") {
    throw new CsvError("CSV_INVALID_OPTION_IGNORE_LAST_DELIMITERS", [
      "Invalid option `ignore_last_delimiters`:",
      "the value must be a boolean value or an integer,",
      `got ${JSON.stringify(options.ignore_last_delimiters)}`
    ], options);
  }
  if (options.ignore_last_delimiters === true && options.columns === false) {
    throw new CsvError("CSV_IGNORE_LAST_DELIMITERS_REQUIRES_COLUMNS", [
      "The option `ignore_last_delimiters`",
      "requires the activation of the `columns` option"
    ], options);
  }
  if (options.info === undefined || options.info === null || options.info === false) {
    options.info = false;
  } else if (options.info !== true) {
    throw new Error(`Invalid Option: info must be true, got ${JSON.stringify(options.info)}`);
  }
  if (options.max_record_size === undefined || options.max_record_size === null || options.max_record_size === false) {
    options.max_record_size = 0;
  } else if (Number.isInteger(options.max_record_size) && options.max_record_size >= 0) {} else if (typeof options.max_record_size === "string" && /\d+/.test(options.max_record_size)) {
    options.max_record_size = parseInt(options.max_record_size);
  } else {
    throw new Error(`Invalid Option: max_record_size must be a positive integer, got ${JSON.stringify(options.max_record_size)}`);
  }
  if (options.objname === undefined || options.objname === null || options.objname === false) {
    options.objname = undefined;
  } else if (Buffer.isBuffer(options.objname)) {
    if (options.objname.length === 0) {
      throw new Error(`Invalid Option: objname must be a non empty buffer`);
    }
    if (options.encoding === null) {} else {
      options.objname = options.objname.toString(options.encoding);
    }
  } else if (typeof options.objname === "string") {
    if (options.objname.length === 0) {
      throw new Error(`Invalid Option: objname must be a non empty string`);
    }
  } else if (typeof options.objname === "number") {} else {
    throw new Error(`Invalid Option: objname must be a string or a buffer, got ${options.objname}`);
  }
  if (options.objname !== undefined) {
    if (typeof options.objname === "number") {
      if (options.columns !== false) {
        throw Error("Invalid Option: objname index cannot be combined with columns or be defined as a field");
      }
    } else {
      if (options.columns === false) {
        throw Error("Invalid Option: objname field must be combined with columns or be defined as an index");
      }
    }
  }
  if (options.on_record === undefined || options.on_record === null) {
    options.on_record = undefined;
  } else if (typeof options.on_record !== "function") {
    throw new CsvError("CSV_INVALID_OPTION_ON_RECORD", [
      "Invalid option `on_record`:",
      "expect a function,",
      `got ${JSON.stringify(options.on_record)}`
    ], options);
  }
  if (options.on_skip !== undefined && options.on_skip !== null && typeof options.on_skip !== "function") {
    throw new Error(`Invalid Option: on_skip must be a function, got ${JSON.stringify(options.on_skip)}`);
  }
  if (options.quote === null || options.quote === false || options.quote === "") {
    options.quote = null;
  } else {
    if (options.quote === undefined || options.quote === true) {
      options.quote = Buffer.from('"', options.encoding);
    } else if (typeof options.quote === "string") {
      options.quote = Buffer.from(options.quote, options.encoding);
    }
    if (!Buffer.isBuffer(options.quote)) {
      throw new Error(`Invalid Option: quote must be a buffer or a string, got ${JSON.stringify(options.quote)}`);
    }
  }
  if (options.raw === undefined || options.raw === null || options.raw === false) {
    options.raw = false;
  } else if (options.raw !== true) {
    throw new Error(`Invalid Option: raw must be true, got ${JSON.stringify(options.raw)}`);
  }
  if (options.record_delimiter === undefined) {
    options.record_delimiter = [];
  } else if (typeof options.record_delimiter === "string" || Buffer.isBuffer(options.record_delimiter)) {
    if (options.record_delimiter.length === 0) {
      throw new CsvError("CSV_INVALID_OPTION_RECORD_DELIMITER", [
        "Invalid option `record_delimiter`:",
        "value must be a non empty string or buffer,",
        `got ${JSON.stringify(options.record_delimiter)}`
      ], options);
    }
    options.record_delimiter = [options.record_delimiter];
  } else if (!Array.isArray(options.record_delimiter)) {
    throw new CsvError("CSV_INVALID_OPTION_RECORD_DELIMITER", [
      "Invalid option `record_delimiter`:",
      "value must be a string, a buffer or array of string|buffer,",
      `got ${JSON.stringify(options.record_delimiter)}`
    ], options);
  }
  options.record_delimiter = options.record_delimiter.map(function(rd, i) {
    if (typeof rd !== "string" && !Buffer.isBuffer(rd)) {
      throw new CsvError("CSV_INVALID_OPTION_RECORD_DELIMITER", [
        "Invalid option `record_delimiter`:",
        "value must be a string, a buffer or array of string|buffer",
        `at index ${i},`,
        `got ${JSON.stringify(rd)}`
      ], options);
    } else if (rd.length === 0) {
      throw new CsvError("CSV_INVALID_OPTION_RECORD_DELIMITER", [
        "Invalid option `record_delimiter`:",
        "value must be a non empty string or buffer",
        `at index ${i},`,
        `got ${JSON.stringify(rd)}`
      ], options);
    }
    if (typeof rd === "string") {
      rd = Buffer.from(rd, options.encoding);
    }
    return rd;
  });
  if (typeof options.relax_column_count === "boolean") {} else if (options.relax_column_count === undefined || options.relax_column_count === null) {
    options.relax_column_count = false;
  } else {
    throw new Error(`Invalid Option: relax_column_count must be a boolean, got ${JSON.stringify(options.relax_column_count)}`);
  }
  if (typeof options.relax_column_count_less === "boolean") {} else if (options.relax_column_count_less === undefined || options.relax_column_count_less === null) {
    options.relax_column_count_less = false;
  } else {
    throw new Error(`Invalid Option: relax_column_count_less must be a boolean, got ${JSON.stringify(options.relax_column_count_less)}`);
  }
  if (typeof options.relax_column_count_more === "boolean") {} else if (options.relax_column_count_more === undefined || options.relax_column_count_more === null) {
    options.relax_column_count_more = false;
  } else {
    throw new Error(`Invalid Option: relax_column_count_more must be a boolean, got ${JSON.stringify(options.relax_column_count_more)}`);
  }
  if (typeof options.relax_quotes === "boolean") {} else if (options.relax_quotes === undefined || options.relax_quotes === null) {
    options.relax_quotes = false;
  } else {
    throw new Error(`Invalid Option: relax_quotes must be a boolean, got ${JSON.stringify(options.relax_quotes)}`);
  }
  if (typeof options.skip_empty_lines === "boolean") {} else if (options.skip_empty_lines === undefined || options.skip_empty_lines === null) {
    options.skip_empty_lines = false;
  } else {
    throw new Error(`Invalid Option: skip_empty_lines must be a boolean, got ${JSON.stringify(options.skip_empty_lines)}`);
  }
  if (typeof options.skip_records_with_empty_values === "boolean") {} else if (options.skip_records_with_empty_values === undefined || options.skip_records_with_empty_values === null) {
    options.skip_records_with_empty_values = false;
  } else {
    throw new Error(`Invalid Option: skip_records_with_empty_values must be a boolean, got ${JSON.stringify(options.skip_records_with_empty_values)}`);
  }
  if (typeof options.skip_records_with_error === "boolean") {} else if (options.skip_records_with_error === undefined || options.skip_records_with_error === null) {
    options.skip_records_with_error = false;
  } else {
    throw new Error(`Invalid Option: skip_records_with_error must be a boolean, got ${JSON.stringify(options.skip_records_with_error)}`);
  }
  if (options.rtrim === undefined || options.rtrim === null || options.rtrim === false) {
    options.rtrim = false;
  } else if (options.rtrim !== true) {
    throw new Error(`Invalid Option: rtrim must be a boolean, got ${JSON.stringify(options.rtrim)}`);
  }
  if (options.ltrim === undefined || options.ltrim === null || options.ltrim === false) {
    options.ltrim = false;
  } else if (options.ltrim !== true) {
    throw new Error(`Invalid Option: ltrim must be a boolean, got ${JSON.stringify(options.ltrim)}`);
  }
  if (options.trim === undefined || options.trim === null || options.trim === false) {
    options.trim = false;
  } else if (options.trim !== true) {
    throw new Error(`Invalid Option: trim must be a boolean, got ${JSON.stringify(options.trim)}`);
  }
  if (options.trim === true && opts.ltrim !== false) {
    options.ltrim = true;
  } else if (options.ltrim !== true) {
    options.ltrim = false;
  }
  if (options.trim === true && opts.rtrim !== false) {
    options.rtrim = true;
  } else if (options.rtrim !== true) {
    options.rtrim = false;
  }
  if (options.to === undefined || options.to === null) {
    options.to = -1;
  } else if (options.to !== -1) {
    if (typeof options.to === "string" && /\d+/.test(options.to)) {
      options.to = parseInt(options.to);
    }
    if (Number.isInteger(options.to)) {
      if (options.to <= 0) {
        throw new Error(`Invalid Option: to must be a positive integer greater than 0, got ${JSON.stringify(opts.to)}`);
      }
    } else {
      throw new Error(`Invalid Option: to must be an integer, got ${JSON.stringify(opts.to)}`);
    }
  }
  if (options.to_line === undefined || options.to_line === null) {
    options.to_line = -1;
  } else if (options.to_line !== -1) {
    if (typeof options.to_line === "string" && /\d+/.test(options.to_line)) {
      options.to_line = parseInt(options.to_line);
    }
    if (Number.isInteger(options.to_line)) {
      if (options.to_line <= 0) {
        throw new Error(`Invalid Option: to_line must be a positive integer greater than 0, got ${JSON.stringify(opts.to_line)}`);
      }
    } else {
      throw new Error(`Invalid Option: to_line must be an integer, got ${JSON.stringify(opts.to_line)}`);
    }
  }
  return options;
};

// node_modules/csv-parse/lib/utils/delimiter_discover.js
var delimiter_discover = function(records, options) {
  if (!options) {
    ({ delimiter_auto: options } = normalize_options({ delimiter_auto: true }));
  }
  if (typeof records === "string") {
    records = Buffer.from(records);
  }
  if (Buffer.isBuffer(records)) {
    records = ((data) => {
      const records = [];
      const parser = transform3({ delimiter: [] });
      const push = (record) => records.push(record);
      const close = () => {};
      const error = parser.parse(data, true, push, close);
      if (error !== undefined)
        throw error;
      return records;
    })(records);
  }
  const info = Array(127).fill().map(() => ({ lines: [] }));
  records.map(([record], line) => {
    for (let i = 0, l = record.length;i < l; i++) {
      const code = record.charCodeAt(i);
      if (info[code].lines[line] === undefined)
        info[code].lines[line] = 0;
      info[code].lines[line]++;
    }
  });
  info.map((info, i) => {
    info.char_code = i;
    info.std = std(info.lines);
    info.total = info.lines.reduce((acc, val) => acc + val, 0);
    info.preferred = !!options.preferred[i];
    info.score = options.score(info, options);
  });
  const result = info.reduce((acc, info) => acc.score > info.score ? acc : info, {});
  return String.fromCharCode(result.char_code);
};
var std = function(array) {
  const n = array.length;
  if (n === 0)
    return 0;
  const mean = array.reduce((a, b) => a + b) / n;
  return Math.sqrt(array.map((x) => Math.pow(x - mean, 2)).reduce((a, b) => a + b) / n);
};

// node_modules/csv-parse/lib/api/index.js
var isRecordEmpty = function(record) {
  return record.every((field) => field == null || field.toString && field.toString().trim() === "");
};
var cr = 13;
var nl = 10;
var boms = {
  utf8: Buffer.from([239, 187, 191]),
  utf16le: Buffer.from([255, 254])
};
var transform3 = function(original_options = {}) {
  const info = {
    bytes: 0,
    bytes_records: 0,
    comment_lines: 0,
    empty_lines: 0,
    invalid_field_length: 0,
    lines: 1,
    records: 0
  };
  const options = normalize_options(original_options);
  return {
    info,
    original_options,
    options,
    state: init_state(options),
    __needMoreData: function(i, bufLen, end) {
      if (end)
        return false;
      const { encoding, escape, quote } = this.options;
      const { quoting, needMoreDataSize, recordDelimiterMaxLength } = this.state;
      const numOfCharLeft = bufLen - i - 1;
      const requiredLength = Math.max(needMoreDataSize, recordDelimiterMaxLength === 0 ? Buffer.from(`\r
`, encoding).length : recordDelimiterMaxLength, quoting ? (escape === null ? 0 : escape.length) + quote.length : 0, quoting ? quote.length + recordDelimiterMaxLength : 0);
      return numOfCharLeft < requiredLength;
    },
    parse: function(nextBuf, end, push, close) {
      const {
        bom,
        comment_no_infix,
        delimiter_auto,
        encoding,
        from_line,
        ltrim,
        max_record_size,
        raw,
        relax_quotes,
        rtrim,
        skip_empty_lines,
        to,
        to_line
      } = this.options;
      let { comment, escape, quote, record_delimiter } = this.options;
      const {
        bomSkipped,
        delimiterDiscovered,
        delimiterBufPrevious,
        rawBuffer,
        escapeIsQuote
      } = this.state;
      if (!delimiterDiscovered && delimiter_auto) {
        let delimiterBuf;
        if (delimiterBufPrevious === undefined) {
          delimiterBuf = nextBuf;
        } else if (delimiterBufPrevious !== undefined && nextBuf === undefined) {
          delimiterBuf = delimiterBufPrevious;
        } else {
          delimiterBuf = Buffer.concat([delimiterBufPrevious, nextBuf]);
        }
        nextBuf = undefined;
        if (end || delimiterBuf.length > delimiter_auto.size) {
          this.options.delimiter = [
            Buffer.from(delimiter_discover(delimiterBuf, this.options.delimiter_auto))
          ];
          this.state.previousBuf = delimiterBuf;
          this.state.delimiterBufPrevious = undefined;
          this.state.delimiterDiscovered = true;
        } else {
          this.state.delimiterBufPrevious = delimiterBuf;
          return;
        }
      }
      const { previousBuf } = this.state;
      let buf;
      if (previousBuf === undefined) {
        if (nextBuf === undefined) {
          close();
          return;
        } else {
          buf = nextBuf;
        }
      } else if (previousBuf !== undefined && nextBuf === undefined) {
        buf = previousBuf;
      } else {
        buf = Buffer.concat([previousBuf, nextBuf]);
      }
      if (bomSkipped === false) {
        if (bom === false) {
          this.state.bomSkipped = true;
        } else if (buf.length < 3) {
          if (end === false) {
            this.state.previousBuf = buf;
            return;
          }
        } else {
          for (const encoding in boms) {
            if (boms[encoding].compare(buf, 0, boms[encoding].length) === 0) {
              const bomLength = boms[encoding].length;
              this.state.bufBytesStart += bomLength;
              buf = buf.slice(bomLength);
              const options = normalize_options({
                ...this.original_options,
                encoding
              });
              for (const key in options) {
                this.options[key] = options[key];
              }
              ({ comment, escape, quote } = this.options);
              break;
            }
          }
          this.state.bomSkipped = true;
        }
      }
      const bufLen = buf.length;
      let pos;
      for (pos = 0;pos < bufLen; pos++) {
        if (this.__needMoreData(pos, bufLen, end)) {
          break;
        }
        if (this.state.wasRowDelimiter === true) {
          this.info.lines++;
          this.state.wasRowDelimiter = false;
        }
        if (to_line !== -1 && this.info.lines > to_line) {
          this.state.stop = true;
          close();
          return;
        }
        if (this.state.quoting === false && record_delimiter.length === 0) {
          const record_delimiterCount = this.__autoDiscoverRecordDelimiter(buf, pos);
          if (record_delimiterCount) {
            record_delimiter = this.options.record_delimiter;
          }
        }
        const chr = buf[pos];
        if (raw === true) {
          rawBuffer.append(chr);
        }
        if ((chr === cr || chr === nl) && this.state.wasRowDelimiter === false) {
          this.state.wasRowDelimiter = true;
        }
        if (this.state.escaping === true) {
          this.state.escaping = false;
        } else {
          if (escape !== null && this.state.quoting === true && this.__isEscape(buf, pos, chr) && pos + escape.length < bufLen) {
            if (escapeIsQuote) {
              if (this.__isQuote(buf, pos + escape.length)) {
                this.state.escaping = true;
                pos += escape.length - 1;
                continue;
              }
            } else {
              this.state.escaping = true;
              pos += escape.length - 1;
              continue;
            }
          }
          if (this.state.commenting === false && this.__isQuote(buf, pos)) {
            if (this.state.quoting === true) {
              const nextChr = buf[pos + quote.length];
              const isNextChrTrimable = rtrim && this.__isCharTrimable(buf, pos + quote.length);
              const isNextChrComment = comment !== null && this.__compareBytes(comment, buf, pos + quote.length, nextChr);
              const isNextChrDelimiter = this.__isDelimiter(buf, pos + quote.length, nextChr);
              const isNextChrRecordDelimiter = record_delimiter.length === 0 ? this.__autoDiscoverRecordDelimiter(buf, pos + quote.length) : this.__isRecordDelimiter(nextChr, buf, pos + quote.length);
              if (escape !== null && this.__isEscape(buf, pos, chr) && this.__isQuote(buf, pos + escape.length)) {
                pos += escape.length - 1;
              } else if (!nextChr || isNextChrDelimiter || isNextChrRecordDelimiter || isNextChrComment || isNextChrTrimable) {
                this.state.quoting = false;
                this.state.wasQuoting = true;
                pos += quote.length - 1;
                continue;
              } else if (relax_quotes === false) {
                const err = this.__error(new CsvError("CSV_INVALID_CLOSING_QUOTE", [
                  "Invalid Closing Quote:",
                  `got "${String.fromCharCode(nextChr)}"`,
                  `at line ${this.info.lines}`,
                  "instead of delimiter, record delimiter, trimable character",
                  "(if activated) or comment"
                ], this.options, this.__infoField()));
                if (err !== undefined)
                  return err;
              } else {
                this.state.quoting = false;
                this.state.wasQuoting = true;
                this.state.field.prepend(quote);
                pos += quote.length - 1;
              }
            } else {
              if (this.state.field.length !== 0) {
                if (relax_quotes === false) {
                  const info = this.__infoField();
                  const bom = Object.keys(boms).map((b) => boms[b].equals(this.state.field.toString()) ? b : false).filter(Boolean)[0];
                  const err = this.__error(new CsvError("INVALID_OPENING_QUOTE", [
                    "Invalid Opening Quote:",
                    `a quote is found on field ${JSON.stringify(info.column)} at line ${info.lines}, value is ${JSON.stringify(this.state.field.toString(encoding))}`,
                    bom ? `(${bom} bom)` : undefined
                  ], this.options, info, {
                    field: this.state.field
                  }));
                  if (err !== undefined)
                    return err;
                }
              } else {
                this.state.quoting = true;
                pos += quote.length - 1;
                continue;
              }
            }
          }
          if (this.state.quoting === false) {
            const recordDelimiterLength = this.__isRecordDelimiter(chr, buf, pos);
            if (recordDelimiterLength !== 0) {
              const skipCommentLine = this.state.commenting && this.state.wasQuoting === false && this.state.record.length === 0 && this.state.field.length === 0;
              if (skipCommentLine) {
                this.info.comment_lines++;
              } else {
                if (this.state.enabled === false && this.info.lines + (this.state.wasRowDelimiter === true ? 1 : 0) >= from_line) {
                  this.state.enabled = true;
                  this.__resetField();
                  this.__resetRecord();
                  pos += recordDelimiterLength - 1;
                  continue;
                }
                if (skip_empty_lines === true && this.state.wasQuoting === false && this.state.record.length === 0 && this.state.field.length === 0) {
                  this.info.empty_lines++;
                  pos += recordDelimiterLength - 1;
                  continue;
                }
                this.info.bytes = this.state.bufBytesStart + pos;
                const errField = this.__onField();
                if (errField !== undefined)
                  return errField;
                this.info.bytes = this.state.bufBytesStart + pos + recordDelimiterLength;
                const errRecord = this.__onRecord(push);
                if (errRecord !== undefined)
                  return errRecord;
                if (to !== -1 && this.info.records >= to) {
                  this.state.stop = true;
                  close();
                  return;
                }
              }
              this.state.commenting = false;
              pos += recordDelimiterLength - 1;
              continue;
            }
            if (this.state.commenting) {
              continue;
            }
            if (comment !== null && (comment_no_infix === false || this.state.record.length === 0 && this.state.field.length === 0)) {
              const commentCount = this.__compareBytes(comment, buf, pos, chr);
              if (commentCount !== 0) {
                this.state.commenting = true;
                continue;
              }
            }
            const delimiterLength = this.__isDelimiter(buf, pos, chr);
            if (delimiterLength !== 0) {
              this.info.bytes = this.state.bufBytesStart + pos;
              const errField = this.__onField();
              if (errField !== undefined)
                return errField;
              pos += delimiterLength - 1;
              continue;
            }
          }
        }
        if (this.state.commenting === false) {
          if (max_record_size !== 0 && this.state.record_length + this.state.field.length > max_record_size) {
            return this.__error(new CsvError("CSV_MAX_RECORD_SIZE", [
              "Max Record Size:",
              "record exceed the maximum number of tolerated bytes",
              `of ${max_record_size}`,
              `at line ${this.info.lines}`
            ], this.options, this.__infoField()));
          }
        }
        const lappend = ltrim === false || this.state.quoting === true || this.state.field.length !== 0 || !this.__isCharTrimable(buf, pos);
        const rappend = rtrim === false || this.state.wasQuoting === false;
        if (lappend === true && rappend === true) {
          this.state.field.append(chr);
        } else if (rtrim === true && !this.__isCharTrimable(buf, pos)) {
          return this.__error(new CsvError("CSV_NON_TRIMABLE_CHAR_AFTER_CLOSING_QUOTE", [
            "Invalid Closing Quote:",
            "found non trimable byte after quote",
            `at line ${this.info.lines}`
          ], this.options, this.__infoField()));
        } else {
          if (lappend === false) {
            pos += this.__isCharTrimable(buf, pos) - 1;
          }
          continue;
        }
      }
      if (end === true) {
        if (this.state.quoting === true) {
          const err = this.__error(new CsvError("CSV_QUOTE_NOT_CLOSED", [
            "Quote Not Closed:",
            `the parsing is finished with an opening quote at line ${this.info.lines}`
          ], this.options, this.__infoField()));
          if (err !== undefined)
            return err;
        } else {
          if (this.state.wasQuoting === true || this.state.record.length !== 0 || this.state.field.length !== 0) {
            this.info.bytes = this.state.bufBytesStart + pos;
            const errField = this.__onField();
            if (errField !== undefined)
              return errField;
            const errRecord = this.__onRecord(push);
            if (errRecord !== undefined)
              return errRecord;
          } else if (this.state.wasRowDelimiter === true) {
            this.info.empty_lines++;
          } else if (this.state.commenting === true) {
            this.info.comment_lines++;
          }
        }
      } else {
        this.state.bufBytesStart += pos;
        this.state.previousBuf = buf.slice(pos);
      }
      if (this.state.wasRowDelimiter === true) {
        this.info.lines++;
        this.state.wasRowDelimiter = false;
      }
    },
    __onRecord: function(push) {
      const {
        columns,
        group_columns_by_name,
        encoding,
        info,
        from,
        relax_column_count,
        relax_column_count_less,
        relax_column_count_more,
        raw,
        skip_records_with_empty_values
      } = this.options;
      const { enabled, record } = this.state;
      if (enabled === false) {
        return this.__resetRecord();
      }
      const recordLength = record.length;
      if (columns === true) {
        if (skip_records_with_empty_values === true && isRecordEmpty(record)) {
          this.__resetRecord();
          return;
        }
        return this.__firstLineToColumns(record);
      }
      if (columns === false && this.info.records === 0) {
        this.state.expectedRecordLength = recordLength;
      }
      if (recordLength !== this.state.expectedRecordLength) {
        const err = columns === false ? new CsvError("CSV_RECORD_INCONSISTENT_FIELDS_LENGTH", [
          "Invalid Record Length:",
          `expect ${this.state.expectedRecordLength},`,
          `got ${recordLength} on line ${this.info.lines}`
        ], this.options, this.__infoField(), {
          record
        }) : new CsvError("CSV_RECORD_INCONSISTENT_COLUMNS", [
          "Invalid Record Length:",
          `columns length is ${columns.length},`,
          `got ${recordLength} on line ${this.info.lines}`
        ], this.options, this.__infoField(), {
          record
        });
        if (relax_column_count === true || relax_column_count_less === true && recordLength < this.state.expectedRecordLength || relax_column_count_more === true && recordLength > this.state.expectedRecordLength) {
          this.info.invalid_field_length++;
          this.state.error = err;
        } else {
          const finalErr = this.__error(err);
          if (finalErr)
            return finalErr;
        }
      }
      if (skip_records_with_empty_values === true && isRecordEmpty(record)) {
        this.__resetRecord();
        return;
      }
      if (this.state.recordHasError === true) {
        this.__resetRecord();
        this.state.recordHasError = false;
        return;
      }
      this.info.records++;
      if (from === 1 || this.info.records >= from) {
        const { objname } = this.options;
        if (columns !== false) {
          const obj = {};
          for (let i = 0, l = record.length;i < l; i++) {
            if (columns[i] === undefined || columns[i].disabled)
              continue;
            if (group_columns_by_name === true && Object.hasOwn(obj, columns[i].name)) {
              if (Array.isArray(obj[columns[i].name])) {
                obj[columns[i].name] = obj[columns[i].name].concat(record[i]);
              } else {
                obj[columns[i].name] = [obj[columns[i].name], record[i]];
              }
            } else {
              Object.defineProperty(obj, columns[i].name, {
                value: record[i],
                enumerable: true,
                writable: true,
                configurable: true
              });
            }
          }
          if (raw === true || info === true) {
            const extRecord = Object.assign({ record: obj }, raw === true ? { raw: this.state.rawBuffer.toString(encoding) } : {}, info === true ? { info: this.__infoRecord() } : {});
            const err = this.__push(objname === undefined ? extRecord : [obj[objname], extRecord], push);
            if (err) {
              return err;
            }
          } else {
            const err = this.__push(objname === undefined ? obj : [obj[objname], obj], push);
            if (err) {
              return err;
            }
          }
        } else {
          if (raw === true || info === true) {
            const extRecord = Object.assign({ record }, raw === true ? { raw: this.state.rawBuffer.toString(encoding) } : {}, info === true ? { info: this.__infoRecord() } : {});
            const err = this.__push(objname === undefined ? extRecord : [record[objname], extRecord], push);
            if (err) {
              return err;
            }
          } else {
            const err = this.__push(objname === undefined ? record : [record[objname], record], push);
            if (err) {
              return err;
            }
          }
        }
      }
      this.__resetRecord();
    },
    __firstLineToColumns: function(record) {
      const { firstLineToHeaders } = this.state;
      try {
        const headers = firstLineToHeaders === undefined ? record : firstLineToHeaders.call(null, record);
        if (!Array.isArray(headers)) {
          return this.__error(new CsvError("CSV_INVALID_COLUMN_MAPPING", [
            "Invalid Column Mapping:",
            "expect an array from column function,",
            `got ${JSON.stringify(headers)}`
          ], this.options, this.__infoField(), {
            headers
          }));
        }
        const normalizedHeaders = normalize_columns_array(headers);
        this.state.expectedRecordLength = normalizedHeaders.length;
        this.options.columns = normalizedHeaders;
        this.__resetRecord();
        return;
      } catch (err) {
        return err;
      }
    },
    __resetRecord: function() {
      if (this.options.raw === true) {
        this.state.rawBuffer.reset();
      }
      this.state.error = undefined;
      this.state.record = [];
      this.state.record_length = 0;
    },
    __onField: function() {
      const { cast, encoding, rtrim, max_record_size } = this.options;
      const { enabled, wasQuoting } = this.state;
      if (enabled === false) {
        return this.__resetField();
      }
      let field = this.state.field.toString(encoding);
      if (rtrim === true && wasQuoting === false) {
        field = field.trimRight();
      }
      if (cast === true) {
        const [err, f] = this.__cast(field);
        if (err !== undefined)
          return err;
        field = f;
      }
      this.state.record.push(field);
      if (max_record_size !== 0 && typeof field === "string") {
        this.state.record_length += field.length;
      }
      this.__resetField();
    },
    __resetField: function() {
      this.state.field.reset();
      this.state.wasQuoting = false;
    },
    __push: function(record, push) {
      const { on_record } = this.options;
      if (on_record !== undefined) {
        const info = this.__infoRecord();
        try {
          record = on_record.call(null, record, info);
        } catch (err) {
          return err;
        }
        if (record === undefined || record === null) {
          return;
        }
      }
      this.info.bytes_records += this.info.bytes;
      push(record);
    },
    __cast: function(field) {
      const { columns, relax_column_count } = this.options;
      const isColumns = Array.isArray(columns);
      if (isColumns === true && relax_column_count && this.options.columns.length <= this.state.record.length) {
        return [undefined, undefined];
      }
      if (this.state.castField !== null) {
        try {
          const info = this.__infoField();
          return [undefined, this.state.castField.call(null, field, info)];
        } catch (err) {
          return [err];
        }
      }
      if (this.__isFloat(field)) {
        return [undefined, parseFloat(field)];
      } else if (this.options.cast_date !== false) {
        const info = this.__infoField();
        return [undefined, this.options.cast_date.call(null, field, info)];
      }
      return [undefined, field];
    },
    __compareBytes: function(sourceBuf, targetBuf, targetPos, firstByte) {
      if (sourceBuf[0] !== firstByte)
        return 0;
      const sourceLength = sourceBuf.length;
      for (let i = 1;i < sourceLength; i++) {
        if (sourceBuf[i] !== targetBuf[targetPos + i])
          return 0;
      }
      return sourceLength;
    },
    __isCharTrimable: function(buf, pos) {
      const { timchars, timcharFirstBytes } = this.state;
      const first = buf[pos];
      if (first === undefined || timcharFirstBytes[first] === 0)
        return 0;
      loop1:
        for (let i = 0;i < timchars.length; i++) {
          const timchar = timchars[i];
          for (let j = 0;j < timchar.length; j++) {
            if (timchar[j] !== buf[pos + j])
              continue loop1;
          }
          return timchar.length;
        }
      return 0;
    },
    __isDelimiter: function(buf, pos, chr) {
      const { delimiter, ignore_last_delimiters } = this.options;
      if (ignore_last_delimiters === true && this.state.record.length === this.options.columns.length - 1) {
        return 0;
      } else if (ignore_last_delimiters !== false && typeof ignore_last_delimiters === "number" && this.state.record.length === ignore_last_delimiters - 1) {
        return 0;
      }
      loop1:
        for (let i = 0;i < delimiter.length; i++) {
          const del = delimiter[i];
          if (del[0] === chr) {
            for (let j = 1;j < del.length; j++) {
              if (del[j] !== buf[pos + j])
                continue loop1;
            }
            return del.length;
          }
        }
      return 0;
    },
    __isEscape: function(buf, pos, chr) {
      const { escape } = this.options;
      if (escape === null)
        return false;
      const l = escape.length;
      if (escape[0] === chr) {
        for (let i = 0;i < l; i++) {
          if (escape[i] !== buf[pos + i]) {
            return false;
          }
        }
        return true;
      }
      return false;
    },
    __isFloat: function(value) {
      return value - parseFloat(value) + 1 >= 0;
    },
    __isQuote: function(buf, pos) {
      const { quote } = this.options;
      if (quote === null)
        return false;
      const l = quote.length;
      for (let i = 0;i < l; i++) {
        if (quote[i] !== buf[pos + i]) {
          return false;
        }
      }
      return true;
    },
    __isRecordDelimiter: function(chr, buf, pos) {
      const { record_delimiter } = this.options;
      const recordDelimiterLength = record_delimiter.length;
      loop1:
        for (let i = 0;i < recordDelimiterLength; i++) {
          const rd = record_delimiter[i];
          const rdLength = rd.length;
          if (rd[0] !== chr) {
            continue;
          }
          for (let j = 1;j < rdLength; j++) {
            if (rd[j] !== buf[pos + j]) {
              continue loop1;
            }
          }
          return rd.length;
        }
      return 0;
    },
    __autoDiscoverRecordDelimiter: function(buf, pos) {
      const { encoding } = this.options;
      const rds = [
        Buffer.from(`\r
`, encoding),
        Buffer.from(`
`, encoding),
        Buffer.from("\r", encoding)
      ];
      loop:
        for (let i = 0;i < rds.length; i++) {
          const l = rds[i].length;
          for (let j = 0;j < l; j++) {
            if (rds[i][j] !== buf[pos + j]) {
              continue loop;
            }
          }
          this.options.record_delimiter.push(rds[i]);
          this.state.recordDelimiterMaxLength = rds[i].length;
          return rds[i].length;
        }
      return 0;
    },
    __error: function(msg) {
      const { encoding, raw, skip_records_with_error } = this.options;
      const err = typeof msg === "string" ? new Error(msg) : msg;
      if (skip_records_with_error) {
        this.state.recordHasError = true;
        if (this.options.on_skip !== undefined) {
          try {
            this.options.on_skip(err, raw ? this.state.rawBuffer.toString(encoding) : undefined);
          } catch (err) {
            return err;
          }
        }
        return;
      } else {
        return err;
      }
    },
    __infoDataSet: function() {
      return {
        ...this.info,
        columns: this.options.columns
      };
    },
    __infoRecord: function() {
      const { columns, raw, encoding } = this.options;
      return {
        ...this.__infoDataSet(),
        bytes_records: this.info.bytes,
        error: this.state.error,
        header: columns === true,
        index: this.state.record.length,
        raw: raw ? this.state.rawBuffer.toString(encoding) : undefined
      };
    },
    __infoField: function() {
      const { columns } = this.options;
      const isColumns = Array.isArray(columns);
      const bytes_records = this.info.bytes_records;
      return {
        ...this.__infoRecord(),
        bytes_records,
        column: isColumns === true ? columns.length > this.state.record.length ? columns[this.state.record.length].name : null : this.state.record.length,
        quoting: this.state.wasQuoting
      };
    }
  };
};

// node_modules/csv-parse/lib/sync.js
var parse = function(data, opts = {}) {
  if (typeof data === "string") {
    data = Buffer.from(data);
  }
  const records = opts && opts.objname ? Object.create(null) : [];
  const parser = transform3(opts);
  const push = (record) => {
    if (parser.options.objname === undefined)
      records.push(record);
    else {
      records[record[0]] = record[1];
    }
  };
  const close = () => {};
  const error = parser.parse(data, true, push, close);
  if (error !== undefined)
    throw error;
  return records;
};

// packages/host/src/workflow-commands.ts
function escapedData(value) {
  return value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll(`
`, "%0A");
}
function escapedProperty(value) {
  return escapedData(value).replaceAll(":", "%3A").replaceAll(",", "%2C");
}
function warning(message, file) {
  return sync2(() => console.log(`::warning file=${escapedProperty(file)}::${escapedData(message)}`));
}
function runWarning(message) {
  return sync2(() => console.log(`::warning::${escapedData(message)}`));
}
function mask(value) {
  return sync2(() => console.log(`::add-mask::${value.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll(`
`, "%0A")}`));
}

// packages/kernel/src/schema/structs.ts
function mutableStruct(fields) {
  return Struct(fields).mapFields(map7(mutableKey2));
}
function strictStruct(fields) {
  const structure = mutableStruct(fields);
  const kept = StructWithRest(structure.mapFields(map7(toEncoded2)), [
    Record(String5, mutableKey2(Unknown2))
  ]);
  const schema = kept.check(makeFilter2((value) => {
    const extra = Object.keys(value).filter((key) => !Object.hasOwn(fields, key));
    return extra.length ? extra.map((key) => ({ path: [key], issue: new UnexpectedKey(structure.ast) })) : true;
  }, { toJsonSchema: () => ({ propertyNames: { enum: Object.keys(fields) } }) })).pipe(decodeTo2(structure));
  return Object.assign(schema, { fields: structure.fields });
}
function looseStruct(fields) {
  return StructWithRest(mutableStruct(fields), [
    Record(otherKeys(fields), mutableKey2(Unknown2))
  ]);
}
function otherKeys(fields) {
  const excluded = Object.keys(fields).map((key) => key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");
  return String5.check(matchesPattern(new RegExp(`^(?!(?:${excluded})$)[\\s\\S]*$`, "u")));
}
function mutableArray(item) {
  return mutable2(ArraySchema(item));
}
function decodeSync(schema, value) {
  return decodeUnknownSync(schema, { errors: "all" })(value);
}
function safeDecode(schema, value) {
  return match2(decodeUnknownResult2(schema, { errors: "all" })(value), {
    onSuccess: (data) => ({ success: true, data, error: undefined }),
    onFailure: (error) => ({
      success: false,
      data: undefined,
      error: Object.assign(error, { issues: schemaIssues(error) })
    })
  });
}
var issueDetails = new WeakMap;
function issueOf(issue) {
  const value = new InvalidValue({ message: issue.message });
  issueDetails.set(value, issue);
  return issue.path?.length ? new Pointer(issue.path, value) : value;
}
function withValidation(schema, check) {
  return schema.check(makeFilter2((value) => {
    const issues = [];
    check(value, { addIssue: (issue) => issues.push(issueOf(issue)) });
    return issues.length ? issues : true;
  }));
}
function refined(schema, check, message = "Invalid value") {
  return schema.check(makeFilter2((value) => Boolean(check(value)) || (typeof message === "string" ? message : issueOf(message))));
}
function mapped(schema, output, map, encode) {
  return schema.pipe(decodeTo2(output, {
    decode: transformEffect((value) => suspend2(() => {
      const issues = [];
      const result = map(value, { addIssue: (issue) => issues.push(issueOf(issue)) });
      const [first, ...rest] = issues;
      return first ? fail6(new Composite(schema.ast, [first, ...rest])) : succeed5(result);
    })),
    encode: transform(encode)
  }));
}
function schemaIssues(error) {
  const output = [];
  function visit(issue, path) {
    if (issue._tag === "Pointer") {
      visit(issue.issue, [...path, ...issue.path]);
      return;
    }
    if ("issues" in issue && issue.issues.length) {
      for (const child of issue.issues)
        visit(child, path);
      return;
    }
    if ("issue" in issue) {
      visit(issue.issue, path);
      return;
    }
    const detail = issueDetails.get(issue);
    if (issue._tag === "UnexpectedKey") {
      const key = String(path.at(-1));
      output.push({
        code: "unrecognized_keys",
        keys: [key],
        path: path.slice(0, -1),
        message: `Unrecognized key: "${key}"`
      });
    } else {
      output.push({
        code: detail?.code ?? "invalid",
        path,
        message: makeFormatterDefault()(issue),
        ...detail?.params ? { params: detail.params } : {}
      });
    }
  }
  visit(error.issue, []);
  return output;
}
function mutableRecord(key, value) {
  const record = Record(key, mutableKey2(value));
  const kept = StructWithRest(Record(key, mutableKey2(toEncoded2(value))), [
    Record(String5, mutableKey2(Unknown2))
  ]);
  const validKey = is2(toType2(key));
  return kept.check(makeFilter2((values) => {
    const issues = Object.keys(values).filter((name) => !validKey(name)).map((name) => new Pointer([name], new InvalidValue({ message: "Invalid record key" })));
    return issues.length ? issues : true;
  }, { toJsonSchema: () => ({ propertyNames: toJsonSchemaDocument2(key).schema }) })).pipe(decodeTo2(record));
}
var numberFromInput = mapped(Unknown2, Finite, (value) => Number(value), (value) => value);
function matchesPattern(pattern, annotations) {
  return isPattern2(pattern, { ...annotations, toJsonSchema: () => ({ pattern: pattern.source }) });
}

// packages/actions/src/asset-manifest.ts
var assetManifestFormats = ["auto", "nl-sv", "csv", "tsv", "json", "ndjson"];
function assetManifestFormat(value) {
  if (value === undefined || value === "")
    return "auto";
  const format = assetManifestFormats.find((candidate) => candidate === value);
  if (format === undefined)
    throw new Error(`Unknown asset manifest format: ${value}`);
  return format;
}
var nonblank = refined(String5, (value) => value.trim().length > 0 && !value.includes("\x00"), "Expected nonblank text");
var filename = refined(nonblank, (value) => !/[\\/]/.test(value) && value !== "." && value !== "..", "Expected a filename");
var entry = strictStruct({
  asset: nonblank,
  sha256: optionalKey2(String5.check(matchesPattern(/^(?:sha256:)?[a-f\d]{64}$/i))),
  label: optionalKey2(nonblank),
  displayname: optionalKey2(nonblank),
  name: optionalKey2(filename)
});
var manifest = mutableArray(entry).check(isMinLength(1));
var columns = ["asset", "sha256", "label", "name"];
var deprecatedLabelColumn = "displayname";
function delimited(input, delimiter) {
  const rows = parse(input, { delimiter, skip_empty_lines: true, relax_column_count: true });
  const first = rows[0] ?? [];
  let keys = columns;
  const known = (key) => columns.includes(key) || key === deprecatedLabelColumn;
  if (first.includes("asset") && (first[0] === "asset" || first.every(known))) {
    const unknown = first.find((key) => !known(key));
    if (unknown !== undefined)
      throw new Error(`Unknown asset manifest column: ${unknown}`);
    if (new Set(first).size !== first.length)
      throw new Error("Asset manifest has duplicate column names");
    keys = first;
    rows.shift();
  }
  return rows.map((row, index) => {
    if (row.length > keys.length)
      throw new Error(`Too many fields in asset manifest record ${index + 1}`);
    return Object.fromEntries(row.flatMap((value, i) => value === "" ? [] : [[keys[i], value]]));
  });
}
function records(input, format) {
  switch (format) {
    case "csv":
    case "tsv":
      return delimited(input, format === "csv" ? "," : "\t");
    case "json":
      return JSON.parse(input);
    case "ndjson":
      return input.split(/\r?\n/).filter((line) => line.trim()).map((line) => JSON.parse(line));
    case "nl-sv":
      return input.split(/\r?\n/).filter((line) => line.trim()).map((asset) => ({ asset }));
  }
}
function detectFormat(input, manifestPath) {
  const extension = extname(manifestPath).slice(1).toLowerCase();
  const named = assetManifestFormats.find((format) => format !== "auto" && format === extension);
  if (named !== undefined && named !== "auto")
    return named;
  if (extension === "jsonl")
    return "ndjson";
  const text = input.trimStart();
  if (text.startsWith("["))
    return "json";
  if (text.startsWith("{"))
    return "ndjson";
  const delimiter = text.replace(/"(?:[^"]|"")*"/g, "").match(/[,\t]/)?.[0];
  if (delimiter === "\t")
    return "tsv";
  if (delimiter === "," || /^"/m.test(text))
    return "csv";
  return "nl-sv";
}
function parseAssetManifest(input, format = "auto", manifestPath = "") {
  const source = input.replace(/^\uFEFF/, "");
  const entries = decodeSync(manifest, records(source, format === "auto" ? detectFormat(source, manifestPath) : format));
  const names = new Set;
  const parsed = [];
  for (const item of entries) {
    const name = decodeSync(filename, item.name ?? basename(item.asset));
    if (names.has(name))
      throw new Error(`Duplicate release asset name: ${name}`);
    names.add(name);
    if (item.displayname !== undefined) {
      if (item.label !== undefined)
        throw new Error(`Set either label or ${deprecatedLabelColumn} for ${item.asset}`);
      runSync2(runWarning(`The asset manifest field ${deprecatedLabelColumn} is deprecated; use label`));
    }
    const label = item.label ?? item.displayname;
    parsed.push({
      asset: item.asset,
      ...item.sha256 === undefined ? {} : { sha256: item.sha256.toLowerCase().replace(/^sha256:/, "") },
      ...label === undefined ? {} : { label },
      ...item.name === undefined ? {} : { name: item.name }
    });
  }
  return parsed;
}

// packages/actions/src/protocol.ts
import { spawnSync } from "child_process";
import { lstatSync, readFileSync } from "fs";
import { join as join2 } from "path";

// packages/kernel/src/schema/ids.ts
var shaPattern = /^[0-9a-f]{40}$/;
var sha256HexPattern = /^[a-f0-9]{64}$/;
var identifierPattern = /^[a-z][a-z0-9-]{0,63}$/;

// packages/domain/src/stream-name.ts
var streamNameSchema = String5.check(matchesPattern(identifierPattern)).pipe(brand("StreamName"));
var isStreamName = is2(streamNameSchema);
var defaultStreamName = decodeSync(streamNameSchema, "main");

// packages/domain/src/problems/diagnostics.ts
var diagnosticCodes = [
  "invalid-manifest",
  "unsupported",
  "cycle",
  "duplicate-identity",
  "unknown-reference",
  "versioned-reference",
  "binding-missing",
  "binding-not-dispatchable",
  "wildcard-ref",
  "each-package-input",
  "required-uncovered",
  "version-file-missing",
  "reserved-operation",
  "credential-undeclared",
  "grant-missing",
  "registry-setup",
  "license-missing",
  "package-metadata",
  "legacy",
  "unclassified-precondition",
  "invalid-configuration",
  "configuration-drift",
  "lookup-failed",
  "unconfigured",
  "version-tagged",
  "release-unchecked",
  "companion-module",
  "package-tag",
  "deprecated-key",
  "deprecated-begin-operation"
];
var diagnosticSubject = Union2([
  mutableStruct({ kind: Literal2("file"), path: String5 }),
  mutableStruct({ kind: Literal2("package"), key: String5 }),
  mutableStruct({ kind: Literal2("stream"), name: streamNameSchema }),
  mutableStruct({ kind: Literal2("binding"), stream: streamNameSchema, operation: String5 }),
  mutableStruct({ kind: Literal2("credential"), alias: String5 })
]);
var diagnostic = mutableStruct({
  code: Literals(diagnosticCodes),
  severity: Literals(["blocking", "warning"]),
  subject: optional2(diagnosticSubject),
  message: String5
});
function preconditionDiagnostic(message) {
  return { code: "unclassified-precondition", severity: "blocking", message };
}

// packages/kernel/src/schema/decode.ts
function decodeWith(schema, value, reject) {
  return decodeUnknownEffect2(schema, { errors: "all" })(value).pipe(mapError3(reject));
}
function parseWith(reject) {
  return (schema, value) => decodeWith(schema, value, reject);
}

// packages/domain/src/problems/domain-error.ts
var resources = [
  "repository",
  "execution",
  "credential",
  "grant",
  "route",
  "authenticator",
  "release-event",
  "destination",
  "stream",
  "workflow"
];
var conflictKinds = [
  "stale-plan",
  "stale-revision",
  "stale-version",
  "override-digest",
  "release-tag",
  "protocol"
];
var identityIssuers = ["github-actions", "openauth"];
var services = ["github", "registry", "d1", ...identityIssuers];
var issue = mutableStruct({
  path: mutableArray(Union2([String5, Finite])),
  message: String5
});
var apiError = Union2([
  mutableStruct({ code: Literal2("unauthenticated") }),
  mutableStruct({ code: Literal2("forbidden"), reason: String5 }),
  mutableStruct({ code: Literal2("security-key-required") }),
  mutableStruct({
    code: Literal2("not-found"),
    resource: Literals(resources),
    id: optional2(String5)
  }),
  mutableStruct({
    code: Literal2("method-not-allowed"),
    allowed: mutableArray(Literals(["GET", "POST"]))
  }),
  mutableStruct({ code: Literal2("invalid"), issues: mutableArray(issue) }),
  mutableStruct({
    code: Literal2("conflict"),
    kind: Literals(conflictKinds),
    expected: optional2(String5),
    actual: optional2(String5),
    tagConflict: optional2(mutableStruct({
      tags: mutableArray(mutableStruct({ name: String5, commit: String5 })),
      repository: String5,
      commit: String5,
      distribution: Boolean3
    }))
  }),
  mutableStruct({ code: Literal2("precondition"), diagnostics: mutableArray(diagnostic) }),
  mutableStruct({
    code: Literal2("upstream"),
    service: Literals(services),
    retryable: Literal2(true),
    reason: optional2(Literal2("release-workflow-running"))
  }),
  mutableStruct({ code: Literal2("internal"), incident: String5 })
]);
var errorEnvelope = mutableStruct({ error: String5, problem: optional2(apiError) });
var resourceLabels = {
  repository: "Repository",
  execution: "Execution",
  credential: "Stored value",
  grant: "Grant",
  route: "Route",
  authenticator: "Authenticator",
  "release-event": "Release event",
  destination: "Destination",
  stream: "Release stream",
  workflow: "Workflow"
};
function messageOf(problem) {
  switch (problem.code) {
    case "unauthenticated":
      return "Authentication required";
    case "forbidden":
      return problem.reason;
    case "security-key-required":
      return "This action needs a security-key touch; upgrade the beepboop CLI";
    case "not-found":
      return `${resourceLabels[problem.resource]} not found`;
    case "method-not-allowed":
      return "Method not allowed";
    case "invalid":
      return problem.issues.map((entry) => entry.path.length ? `${entry.path.join(".")}: ${entry.message}` : entry.message).join("; ") || "Invalid request";
    case "conflict":
      return `Request conflicts with current state (${problem.kind})`;
    case "precondition":
      return problem.diagnostics.map((entry) => entry.message).join(`
`) || "Precondition failed";
    case "upstream":
      return `${problem.service} is unavailable; try again`;
    case "internal":
      return `Internal error ${problem.incident}`;
  }
}

class DomainError extends TaggedError2("DomainError") {
}
function domainError(problem, message = messageOf(problem)) {
  return new DomainError({ problem, message });
}
function precondition(message) {
  return domainError({ code: "precondition", diagnostics: [preconditionDiagnostic(message)] });
}
function invalid3(message, path = []) {
  return domainError({ code: "invalid", issues: [{ path, message }] }, message);
}
function upstream(service, message) {
  return domainError({ code: "upstream", service, retryable: true }, message);
}
function invalidRequest(error) {
  return domainError({
    code: "invalid",
    issues: schemaIssues(error).map((entry) => ({
      path: entry.path.flatMap((part) => typeof part === "symbol" ? [] : [part]),
      message: entry.message
    }))
  });
}

// packages/kernel/src/errors/refusal.ts
function errorMessage(error) {
  if (error instanceof AggregateError)
    return [error.message, ...error.errors.map(errorMessage)].join(`
`);
  return error instanceof Error ? error.message : String(error);
}
function failWith(refusal) {
  return (message) => fail6(refusal(message));
}
function rejectWith(refusal) {
  return (message) => fail2(refusal(message));
}
function attemptWith(refusal) {
  return (run) => try_({ try: run, catch: (error) => refusal(errorMessage(error)) });
}
function awaitWith(refusal) {
  return (run) => tryPromise2({ try: run, catch: (error) => refusal(errorMessage(error), error) });
}

// packages/domain/src/parsing/schema-result.ts
var invalid4 = rejectWith(precondition);
var textSchema = String5.check(isMinLength(1));
var stringsSchema = mutableArray(String5);
var countSchema = Int.check(isGreaterThan3(0));
var shaSchema = String5.check(matchesPattern(shaPattern));
var looseSchema = optional2(Unknown2);
function decode2(schema, value) {
  const parsed = safeDecode(schema, value);
  return parsed.success ? succeed2(parsed.data) : invalid4(parsed.error.message);
}
function record2(value) {
  return typeof value !== "object" || value === null || Array.isArray(value) ? invalid4("Expected object") : succeed2(Object.fromEntries(Object.entries(value)));
}
function string3(value) {
  return typeof value === "string" ? succeed2(value) : invalid4("Expected string");
}
function text(value) {
  return typeof value === "string" && value.length > 0 ? succeed2(value) : invalid4("Expected nonempty string");
}
function array2(value) {
  return Array.isArray(value) ? succeed2(value) : invalid4("Expected array");
}
function strings(value) {
  return array2(value).pipe(flatMap((items) => all(items.map(text))));
}
function matches(value, pattern) {
  return text(value).pipe(flatMap((result) => pattern.test(result) ? succeed2(result) : invalid4("Invalid value format")));
}
function sha(value) {
  return matches(value, shaPattern);
}

// packages/domain/src/approval-readiness.ts
var approvalCheck = mutableStruct({
  message: String5,
  runId: optional2(countSchema),
  checkName: optional2(String5),
  checkSource: optional2(textSchema)
});
var approvalReadinessFields = {
  pending: mutableArray(approvalCheck),
  failed: mutableArray(approvalCheck),
  blocked: mutableArray(String5)
};
var approvalReadinessSchema = strictStruct(approvalReadinessFields);

// packages/domain/src/repository-name.ts
var repositoryNameText = String.raw`[\w.-]+\/[\w.-]+`;
var repositoryNamePattern = new RegExp(`^${repositoryNameText}$`);
function validRepository(repository) {
  return repositoryNamePattern.test(repository) && repository.split("/").every((part) => part !== "." && part !== "..");
}
function repositoryNameParts(fullName) {
  if (!validRepository(fullName))
    return;
  const [owner, repository] = fullName.split("/");
  return owner && repository ? { owner, repository } : undefined;
}

// packages/domain/src/audit.ts
var systemComponents = ["beepboop", "winget"];
var actorSchema = Union2([
  mutableStruct({ kind: Literal2("admin"), subject: String5 }),
  mutableStruct({
    kind: Literal2("run"),
    runId: Finite,
    repositoryId: Finite,
    runAttempt: Finite
  }),
  mutableStruct({
    kind: Literal2("run"),
    runId: Finite,
    repositoryId: optional2(Never2),
    runAttempt: optional2(Never2)
  }),
  mutableStruct({ kind: Literal2("system"), component: Literals(systemComponents) }),
  mutableStruct({ kind: Literal2("setup"), execution: String5 }),
  mutableStruct({ kind: Literal2("setup-publishing") }),
  mutableStruct({ kind: Literal2("merge"), login: String5 }),
  mutableStruct({ kind: Literal2("notification"), destination: String5 }),
  mutableStruct({ kind: Literal2("action-start"), repository: String5, runId: Finite })
]);
var setupPublishingActor = "beepboop:setup-publishing";
function identifier2(digits) {
  const value = Number(digits);
  return digits !== undefined && Number.isSafeInteger(value) ? value : undefined;
}
function parseRun(value) {
  const run = /^run:(?:([1-9][0-9]*):)?([1-9][0-9]*)(?::([1-9][0-9]*))?$/.exec(value);
  const runId = identifier2(run?.[2]);
  if (runId === undefined)
    return;
  if (run?.[1] === undefined && run?.[3] === undefined)
    return { kind: "run", runId };
  const repositoryId = identifier2(run?.[1]);
  const runAttempt = identifier2(run?.[3]);
  return repositoryId === undefined || runAttempt === undefined ? undefined : { kind: "run", runId, repositoryId, runAttempt };
}
var actionStartPattern = new RegExp(`^github-actions:(${repositoryNameText})#([1-9][0-9]*)$`);
function parseActionStart(value) {
  const start = actionStartPattern.exec(value);
  const runId = identifier2(start?.[2]);
  return start?.[1] === undefined || runId === undefined ? undefined : { kind: "action-start", repository: start[1], runId };
}
function parseActor(value) {
  const run = parseRun(value) ?? parseActionStart(value);
  if (run)
    return run;
  const setup = /^setup:(.+)$/.exec(value)?.[1];
  if (setup)
    return { kind: "setup", execution: setup };
  if (value === setupPublishingActor)
    return { kind: "setup-publishing" };
  const login = /^merge:([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\[bot\])?)$/.exec(value)?.[1];
  if (login)
    return { kind: "merge", login };
  const destination = /^notify:(.+)$/.exec(value)?.[1];
  if (destination)
    return { kind: "notification", destination };
  const component = systemComponents.find((name) => name === value);
  return component ? { kind: "system", component } : { kind: "admin", subject: value };
}
function formatActor(actor) {
  switch (actor.kind) {
    case "admin":
      return actor.subject;
    case "run":
      return actor.repositoryId === undefined ? `run:${actor.runId}` : `run:${actor.repositoryId}:${actor.runId}:${actor.runAttempt}`;
    case "system":
      return actor.component;
    case "setup":
      return `setup:${actor.execution}`;
    case "setup-publishing":
      return setupPublishingActor;
    case "merge":
      return `merge:${actor.login}`;
    case "notification":
      return `notify:${actor.destination}`;
    case "action-start":
      return `github-actions:${actor.repository}#${actor.runId}`;
  }
}

// packages/domain/src/catalog.ts
var managerNames = [
  "pre-commit",
  "cargo",
  "npm",
  "jsr",
  "pypi",
  "github-release",
  "oci",
  "goreleaser",
  "go",
  "vscode",
  "manifest",
  "workflow"
];
var workflowFilePattern = /^[\w-][\w.-]*\.ya?ml$/;
var jobKeyPattern = /^[A-Za-z_][A-Za-z0-9_-]*$/;
var tagPrefixPattern = /^(?:[A-Za-z0-9._-]+\/)*[A-Za-z0-9._-]*$/;
function validTagPrefix(value) {
  return tagPrefixPattern.test(value) && !value.includes("..");
}
var refPattern = /^(?:refs\/(?:heads|tags)\/)?[A-Za-z0-9][A-Za-z0-9._/-]*\*?$/;
function validRef(value) {
  return refPattern.test(value) && !value.includes("..") && !value.includes("//");
}
var reportableManagerNames = managerNames.filter((name) => name !== "pre-commit");
var managerDestinationIds = [
  "npm",
  "crates-io",
  "jsr",
  "pypi",
  "go-proxy",
  "github-release",
  "oci",
  "vscode-marketplace",
  "open-vsx"
];
var downstreamManifestDestinationIds = ["homebrew", "scoop", "aur"];
var registryDestinationIds = [...managerDestinationIds, ...downstreamManifestDestinationIds];
var manifestDestinationIds = ["winget"];
var destinationIds = [...registryDestinationIds, ...manifestDestinationIds];
var destinationLabels = {
  npm: "npm",
  "crates-io": "crates.io",
  jsr: "JSR",
  pypi: "PyPI",
  "go-proxy": "Go module proxy",
  "github-release": "GitHub release",
  oci: "Container registry",
  "vscode-marketplace": "Visual Studio Marketplace",
  "open-vsx": "Open VSX",
  homebrew: "Homebrew",
  scoop: "Scoop",
  aur: "AUR",
  winget: "WinGet"
};
var goreleaserConfig = /^(?:\.config\/)?\.?goreleaser[^/]*\.ya?ml$/;
var hookConfig = /(?:^|\/)\.pre-commit-config\.ya?ml$/;
var packageJson = /(?:^|\/)package\.json$/;
var jsrManifest = /(?:^|\/)(?:jsr|deno)\.jsonc?$/;
var jsrPackageNamePattern = /^@[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/;
var npmPackageNamePattern = /^(?:@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;
var npmTargets = /(?:^|\/)(?:targets?|platforms|build-matrix)\.json$/;
var managerCatalog = {
  "pre-commit": {
    manifests: [hookConfig],
    markers: [],
    lockfiles: [],
    purlType: undefined,
    destinations: undefined,
    versionPolicy: "free",
    verifiable: false
  },
  cargo: {
    manifests: [/(?:^|\/)Cargo\.toml$/],
    markers: [],
    lockfiles: ["Cargo.lock"],
    purlType: "cargo",
    destinations: { primary: "crates-io", secondary: [] },
    versionPolicy: "equals-execution",
    verifiable: true
  },
  npm: {
    manifests: [packageJson, npmTargets],
    markers: [],
    lockfiles: ["package-lock.json", "bun.lock", "pnpm-lock.yaml", "yarn.lock"],
    purlType: "npm",
    destinations: { primary: "npm", secondary: [] },
    versionPolicy: "equals-execution",
    verifiable: true
  },
  jsr: {
    manifests: [jsrManifest],
    markers: [],
    lockfiles: [],
    purlType: "jsr",
    destinations: { primary: "jsr", secondary: [] },
    versionPolicy: "equals-execution",
    verifiable: true
  },
  pypi: {
    manifests: [/(?:^|\/)pyproject\.toml$/],
    markers: [],
    lockfiles: ["uv.lock"],
    purlType: "pypi",
    destinations: { primary: "pypi", secondary: [] },
    versionPolicy: "equals-execution",
    verifiable: true
  },
  "github-release": {
    manifests: [],
    markers: [],
    lockfiles: [],
    purlType: "github",
    destinations: { primary: "github-release", secondary: [] },
    versionPolicy: "free",
    verifiable: false
  },
  oci: {
    manifests: [],
    markers: [],
    lockfiles: [],
    purlType: undefined,
    destinations: { primary: "oci", secondary: [] },
    versionPolicy: "free",
    verifiable: true
  },
  goreleaser: {
    manifests: [goreleaserConfig],
    markers: [],
    lockfiles: [],
    purlType: "github",
    destinations: { primary: "github-release", secondary: [] },
    versionPolicy: "free",
    verifiable: true
  },
  go: {
    manifests: [/(?:^|\/)go\.mod$/],
    markers: [],
    lockfiles: [],
    purlType: "golang",
    destinations: { primary: "go-proxy", secondary: [] },
    versionPolicy: "free",
    verifiable: true
  },
  vscode: {
    manifests: [packageJson],
    markers: [],
    lockfiles: [],
    purlType: "vscode-extension",
    destinations: { primary: "vscode-marketplace", secondary: ["open-vsx"] },
    versionPolicy: "equals-execution",
    verifiable: true
  },
  manifest: {
    manifests: [],
    markers: [/(?:^|\/)(?:Casks|Formula|bucket)\/[^/]+\.(?:rb|json)$/],
    lockfiles: [],
    purlType: undefined,
    destinations: undefined,
    versionPolicy: "free",
    verifiable: false
  },
  workflow: {
    manifests: [/^\.github\/workflows\/[^/]+\.ya?ml$/],
    markers: [],
    lockfiles: [],
    purlType: undefined,
    destinations: undefined,
    versionPolicy: "free",
    verifiable: false
  }
};
var lockfileNames = new Set(managerNames.flatMap((name) => managerSpec(name).lockfiles));
function managerSpec(name) {
  return managerCatalog[name];
}
var identifiedManagers = managerNames.filter((name) => managerSpec(name).purlType !== undefined);

// packages/domain/src/credential-names.ts
var credentialAliasPattern = /^[\w:\x2d]{1,64}$/;
var credentialAlias = String5.check(matchesPattern(credentialAliasPattern));
var githubSecretNamePattern = /^[A-Z_][A-Z0-9_]*$/;

// packages/domain/src/release-operation.ts
var prepareOperation = "prepare";
var releaseOperation = "release";
var reservedOperations = [prepareOperation, releaseOperation];
var observedWorkflowPrefix = "observe-";
var observedReleaseWorkflowName = `${observedWorkflowPrefix}${releaseOperation}`;
var observedReleaseWorkflowWithSuffix = new RegExp(`^${observedReleaseWorkflowName}-[0-9]+$`);
var configuredOperation = String5.check(matchesPattern(identifierPattern)).pipe(brand("ConfiguredOperation"));
var operationName = Union2([Literals(reservedOperations), configuredOperation]);
var isConfiguredOperation = is2(configuredOperation);

// packages/domain/src/credential-grants.ts
var grantDeliveries = ["runtime", "repository", "environment"];
var unresolvedLegacyReleaseGrantOperation = "legacy:release";
var grantFields = {
  id: textSchema,
  alias: credentialAlias,
  repositoryId: Finite.check(isInt()).check(isGreaterThan3(0)),
  repository: String5.check(matchesPattern(repositoryNamePattern)),
  operation: Union2([operationName, Literal2(unresolvedLegacyReleaseGrantOperation)]),
  workflow: String5.check(matchesPattern(workflowFilePattern)),
  ref: String5.check(isStartingWith("refs/"))
};
var secretName = String5.check(matchesPattern(githubSecretNamePattern, { message: "Secret name required" })).annotateKey({ messageMissingKey: "Secret name required" });
var environment = String5.check(isMinLength(1, { message: "Environment required" }));
var registryManager = Literals(["npm", "cargo"]);
var bootstrapScope = mutableStruct({
  manager: registryManager,
  stream: streamNameSchema,
  packages: mutableArray(textSchema).check(isMinLength(1))
});
var Grant = Union2([
  mutableStruct({
    ...grantFields,
    delivery: Literal2("runtime"),
    bootstrap: optional2(bootstrapScope),
    environment: optional2(textSchema)
  }),
  mutableStruct({
    ...grantFields,
    delivery: Literal2("repository"),
    environment: optional2(textSchema),
    secretName
  }),
  mutableStruct({ ...grantFields, delivery: Literal2("environment"), environment, secretName })
]);
var GrantSelection = mutableStruct({
  stream: streamNameSchema,
  operation: operationName,
  alias: credentialAlias,
  delivery: Literals(grantDeliveries),
  bootstrap: optional2(registryManager),
  environment: optional2(String5),
  secretName: optional2(String5)
});
var secretDeliveryStates = ["succeeded", "failed"];

// packages/domain/src/execution-approvers.ts
var startApprover = "start";
var mergeApprover = "merge";
var executionApprovers = [mergeApprover, startApprover];

// packages/domain/src/execution-id.ts
var executionIdentifier = String5.check(isMinLength(1)).pipe(brand("ExecutionId"));

// packages/domain/src/stored-actor.ts
var actorText = mapped(String5, actorSchema, (value) => parseActor(value), formatActor);
var storedActor = Union2([actorSchema, actorText]);

// packages/domain/src/execution-state-groups.ts
var runningStates = ["dispatching", "running", "uncertain"];
var statesAfterDispatch = [...runningStates, "verifying", "succeeded"];
var approvalRequest = mutableStruct({ actor: storedActor, sourceSha: String5 });

// packages/domain/src/execution-states.ts
var executionStates = [
  "pending",
  "awaiting-approval",
  "blocked",
  "ready",
  "dispatching",
  "running",
  "verifying",
  "succeeded",
  "failed",
  "cancelled",
  "uncertain"
];

// packages/domain/src/github-run-state.ts
var githubJobKinds = [
  "waiting",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "skipped",
  "neutral",
  "timed-out",
  "action-required",
  "startup-failure",
  "stale",
  "unknown"
];
var githubRunKinds = [...githubJobKinds, "runner-unassigned"];
var githubRunState = mutableStruct({
  kind: Literals(githubRunKinds),
  status: NullOr(String5),
  conclusion: NullOr(String5),
  completed: Boolean3
});

// packages/domain/src/publication-outcomes.ts
var outcomes = ["pending", "succeeded", "failed", "cancelled", "uncertain", "skipped"];

// packages/domain/src/recovery-actions.ts
var recoveryActions = ["retry", "reconcile", "redispatch", "redispatch-anyway", "redispatch-retag"];

// packages/domain/src/release-gates.ts
var releaseGate = Union2([
  mutableStruct({ kind: Literals(["signature", "status", "metadata"]) }),
  mutableStruct({ kind: Literal2("check"), name: textSchema })
]);
var gateSkip = mutableStruct({ gate: releaseGate, actor: storedActor, at: Finite });
var checkChoices = ["rerun", "skip", "always"];
var names = mutableArray(String5);
var gateFinding = Union2([
  mutableStruct({
    kind: Literals([
      "signature-unverified",
      "no-checks-yet",
      "no-verification-check-yet",
      "too-many-check-runs"
    ])
  }),
  mutableStruct({ kind: Literals(["checks-failed", "checks-running"]), checks: names }),
  mutableStruct({ kind: Literal2("commit-status"), state: String5, waiting: Boolean3 }),
  mutableStruct({ kind: Literal2("metadata-incomplete"), problems: names }),
  mutableStruct({ kind: Literal2("manifest-problem"), problem: String5 })
]);
var gateFindings = mutableArray(gateFinding);

// packages/domain/src/outputs.ts
var nameSchema = String5.check(matchesPattern(/^[A-Za-z0-9][A-Za-z0-9._-]*$/));
var outputSchema = strictStruct({
  id: nameSchema,
  kind: Literals(["archive", "binary", "manifest", "package", "checksums"])
});
var inputSchema = strictStruct({ operation: nameSchema, output: nameSchema });
var platformSchema = strictStruct({ os: nameSchema, arch: nameSchema, abi: optional2(nameSchema) });

// packages/domain/src/semver.ts
var numeric = "0|[1-9][0-9]*";
var identifier3 = `${numeric}|[0-9]*[A-Za-z-][0-9A-Za-z-]*`;
var grammar = `(${numeric})\\.(${numeric})\\.(${numeric})(?:-((?:${identifier3})(?:\\.(?:${identifier3}))*))?(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?`;
var semverPattern = new RegExp(`^v?${grammar}$`);
var bareSemverPattern = new RegExp(`^${grammar}$`);

// packages/domain/src/version.ts
var semVer = mapped(String5, String5.check(matchesPattern(bareSemverPattern)), (value) => value.replace(/^v/, ""), (value) => value).pipe(brand("SemVer"));

// packages/domain/src/version-request.ts
var semanticVersionIncrements = ["patch", "minor", "major"];
var plainBumps = [...semanticVersionIncrements, "next", "stable"];
var prereleaseIdentifierPattern = /^[A-Za-z][A-Za-z0-9-]*$/;
var increment = Literals(semanticVersionIncrements);
var versionRequest = Union2([
  strictStruct({ version: semVer }),
  strictStruct({ bump: increment }),
  strictStruct({
    bump: Literal2("prerelease"),
    base: increment,
    identifier: String5.check(matchesPattern(prereleaseIdentifierPattern))
  }),
  strictStruct({ bump: Literals(["next", "stable"]) })
]);
var versionInput = Union2([semVer, versionRequest]);

// packages/domain/src/release-set-request.ts
var plannedOperation = strictStruct({
  id: nameSchema,
  group: nameSchema,
  needs: mutableArray(nameSchema).pipe(withDecodingDefault(succeed5([]))),
  platform: optional2(platformSchema),
  inputs: mutableArray(inputSchema).pipe(withDecodingDefault(succeed5([]))),
  outputs: mutableArray(outputSchema).pipe(withDecodingDefault(succeed5([])))
});
var plannedGroup = mutableStruct({
  id: String5,
  packages: mutableArray(String5),
  version: String5
});
var releaseSetRequest = strictStruct({
  groups: mutableArray(strictStruct({
    id: nameSchema,
    packages: mutableArray(String5.check(isMinLength(1))).check(isMinLength(1)),
    version: versionInput
  })).check(isMinLength(1)),
  operations: mutableArray(plannedOperation).check(isMaxLength(100)).pipe(withDecodingDefault(succeed5([])))
});

// packages/domain/src/release-start.ts
var startOrigins = ["action", "dashboard", "cli"];
var startOriginSchema = Literals(startOrigins);
var configurableStarts = ["action"];
var releaseStart = strictStruct({
  via: Literal2("action"),
  workflow: String5.check(matchesPattern(workflowFilePattern))
});
var releaseStartInput = Union2([
  releaseStart,
  strictStruct({ via: Literal2("dashboard") }),
  strictStruct({ via: Literal2("cli") })
]);
function configurableStartsOnly(starts) {
  return starts.flatMap((start) => start.via === "action" ? [start] : []);
}
var storedReleaseStarts = mapped(mutableArray(releaseStartInput), mutableArray(releaseStart), configurableStartsOnly, (starts) => starts);
var releaseStarts = refined(mutableArray(releaseStartInput), (starts) => new Set(starts.map((start) => start.via)).size === starts.length, "List each start origin once").annotate({
  identifier: "releaseStarts",
  description: "Where a release of this stream starts. Starting a release also publishes it: the version bump, publication, binaries, tags and the GitHub release run, and nothing asks again."
});
var startWorkflowFile = "start-release.yml";
var approvalShaPattern = /^[0-9a-f]{7,40}$/;

// packages/domain/src/release-stop.ts
var releaseStopProgress = Union2([
  mutableStruct({
    phase: Literal2("unconfirmed"),
    unknownRuns: mutableArray(Finite),
    githubRuns: mutableArray(Finite),
    preparationId: optional2(String5)
  }),
  mutableStruct({
    phase: Literal2("waiting-for-overlapping-release"),
    released: mutableArray(String5),
    blockers: mutableArray(mutableStruct({ version: String5, owners: mutableArray(String5) }))
  })
]);

// packages/domain/src/setup-terms.ts
var legacyVersionLandings = ["commit", "pr"];
var legacyVersionLandingSchema = Literals(legacyVersionLandings).annotate({
  identifier: "versionBump",
  description: "Earlier name of versionLands: commit pushes a signed bot commit to the default branch, pr opens a version PR."
});
var legacyApprovalPolicies = ["required", "merge", "push"];
var legacyVersionings = ["workspace", "independent", "none"];
var legacyWorkflowTriggers = ["review", "dispatchOnly", "preserve"];
var publishWhens = ["approved-in-beepboop", "version-pr-merged", "version-commit-pushed"];
var publishWhenOfLegacyApproval = {
  required: "approved-in-beepboop",
  merge: "version-pr-merged",
  push: "version-commit-pushed"
};
var publishWhenSentences = {
  "approved-in-beepboop": "You publish it: the Publish button in Beepboop or `beepboop executions publish`. Approving or merging the version PR on GitHub does not publish.",
  "version-pr-merged": "Merging the version PR publishes it once the checks pass. Nobody publishes it in Beepboop.",
  "version-commit-pushed": "A signed commit that raises the version publishes it once the checks pass, with no review."
};
var publishWhenQuestion = "When a version on the default branch publishes";
var versionLandings = ["via-version-pr", "via-direct-commit"];
var versionLandingOfLegacyBump = {
  pr: "via-version-pr",
  commit: "via-direct-commit"
};
var versionLandsSentences = {
  "via-version-pr": "Beepboop opens a version PR, and merging it puts the new version on the default branch.",
  "via-direct-commit": "Beepboop pushes a signed commit with the new version straight to the default branch."
};
var versionLandsQuestion = "How a new version reaches the default branch";
var autoMergeMethods = ["squash", "merge", "rebase"];
var versionPrMerges = ["manual", ...autoMergeMethods];
var versionPrMergeWarning = "With `publishWhen: version-pr-merged`, the release then publishes with nobody touching it.";
var versionPrMergeSentences = {
  manual: "You merge the version PR yourself.",
  squash: `Beepboop turns on GitHub auto-merge, and GitHub squashes the version PR into one commit once its checks pass. ${versionPrMergeWarning}`,
  merge: `Beepboop turns on GitHub auto-merge, and GitHub merges the version PR with a merge commit once its checks pass. ${versionPrMergeWarning}`,
  rebase: `Beepboop turns on GitHub auto-merge, and GitHub rebases the version PR onto the default branch once its checks pass. ${versionPrMergeWarning}`
};
var versionPrMergeQuestion = "Who merges the version PR";
var startFromSentences = {
  action: `The Start release workflow in GitHub Actions (${startWorkflowFile}) starts the release.`
};
var versionScopes = ["one-for-stream", "per-package", "none"];
var defaultVersionScope = "one-for-stream";
var versionScopeOfLegacyVersioning = {
  workspace: "one-for-stream",
  independent: "per-package",
  none: "none"
};
var versionScopeSentences = {
  "one-for-stream": "Every package in the release stream gets the same version.",
  "per-package": "Each package gets its own version.",
  none: "The release stream carries no version."
};
var versionScopeQuestion = "Which packages share a version";
var existingTriggersChoices = [
  "keep-and-report",
  "replace-with-dispatch",
  "keep-and-block-conflicts"
];
var defaultExistingTriggers = "keep-and-report";
var existingTriggersOfLegacyTriggers = {
  review: "keep-and-report",
  dispatchOnly: "replace-with-dispatch",
  preserve: "keep-and-block-conflicts"
};
var existingTriggersSentences = {
  "keep-and-report": "The workflow keeps its existing triggers. Beepboop reports a trigger that conflicts with its dispatch.",
  "replace-with-dispatch": "Beepboop replaces the workflow's existing triggers with its own dispatch.",
  "keep-and-block-conflicts": "The workflow keeps its existing triggers. Beepboop blocks the setup when a trigger cannot work with its dispatch."
};
var existingTriggersQuestion = "What happens to the existing triggers of a workflow Beepboop runs";
var publishWhenSchema = Literals(publishWhens);
var versionLandingSchema = Literals(versionLandings);
var versionScopeSchema = Literals(versionScopes);
var versionPrMergeSchema = Literals(versionPrMerges);
var existingTriggersSchema = Literals(existingTriggersChoices);
function described(question, values, sentences) {
  return [`${question}.`, ...values.map((value) => `${value}: ${sentences[value]}`)].join(" ");
}
var publishWhenDescription = described(publishWhenQuestion, publishWhens, publishWhenSentences);
var versionLandsDescription = described(versionLandsQuestion, versionLandings, versionLandsSentences);
var versionScopeDescription = described(versionScopeQuestion, versionScopes, versionScopeSentences);
var versionPrMergeDescription = described(versionPrMergeQuestion, versionPrMerges, versionPrMergeSentences);
var existingTriggersDescription = described(existingTriggersQuestion, existingTriggersChoices, existingTriggersSentences);
var preparationResultFields = {
  url: String5,
  head: String5,
  kind: versionLandingSchema
};

// packages/domain/src/workflow-begin-views.ts
var workflowBeginPlannedEditView = mutableStruct({
  path: String5,
  before: String5,
  after: String5
});
var workflowBeginPlannedPackageView = looseStruct({
  manager: Literals(managerNames),
  name: String5,
  version: optional2(String5)
});
var workflowBeginReleasePlanView = looseStruct({
  _tag: Literal2("Release"),
  lockfiles: optional2(stringsSchema),
  version: String5,
  sourceSha: String5,
  edits: mutableArray(workflowBeginPlannedEditView),
  packages: mutableArray(workflowBeginPlannedPackageView),
  diagnostics: stringsSchema,
  requiresPreparation: Boolean3
});
var workflowBeginReleaseSetPlanView = looseStruct({
  _tag: Literal2("ReleaseSet"),
  lockfiles: stringsSchema,
  sourceSha: String5,
  groups: mutableArray(looseStruct({ id: String5, packages: stringsSchema, version: String5 })),
  operations: mutableArray(looseStruct({ id: String5, group: String5, needs: stringsSchema, version: String5 })),
  publicationOrder: stringsSchema,
  edits: mutableArray(workflowBeginPlannedEditView),
  diagnostics: stringsSchema,
  requiresPreparation: Boolean3
});
var workflowBeginPreparationPlanView = Union2([
  workflowBeginReleasePlanView,
  workflowBeginReleaseSetPlanView
]);
var workflowBeginArtifactView = looseStruct({
  id: Finite,
  runId: Finite,
  name: String5,
  digest: String5,
  expiresAt: String5
});
var workflowBeginResolvedInputView = looseStruct({
  ...inputSchema.fields,
  executionId: String5,
  sourceSha: String5,
  version: optional2(String5),
  kind: outputSchema.fields.kind,
  artifact: workflowBeginArtifactView
});
var workflowBeginReleaseReferenceView = looseStruct({
  id: String5,
  group: optional2(String5),
  repository: looseStruct({ id: Finite, name: String5 }),
  stream: streamNameSchema,
  commit: String5,
  version: String5,
  tag: optional2(String5),
  releaseId: optional2(Finite),
  publications: mutableArray(looseStruct({
    id: String5,
    manager: Literals(managerNames),
    name: String5,
    version: String5
  })),
  artifacts: mutableArray(workflowBeginArtifactView)
});

// packages/domain/src/package-tag-page.ts
var packageTagOutcomes = ["exists", "conflict", "unpublished", "publishable", "created", "failed"];
var packageTagView = mutableStruct({
  tag: String5,
  version: String5,
  commit: String5,
  outcome: Literals(packageTagOutcomes),
  reason: optional2(String5)
});
var packageTagPage = mutableStruct({
  results: mutableArray(packageTagView),
  next: optional2(String5)
});
// packages/contract/src/views.ts
var publicationOutcomes = [...outcomes, "rate-limited"];
var executionPublicationView = mutableStruct({
  id: String5,
  name: String5,
  manager: Literals(managerNames),
  version: String5,
  outcome: Literals(publicationOutcomes)
});
var executionView = mutableStruct({
  stopProgress: optional2(releaseStopProgress),
  id: executionIdentifier,
  repositoryId: Finite,
  repository: String5,
  stream: streamNameSchema,
  operation: operationName,
  state: Literals(executionStates),
  version: optional2(String5),
  sourceSha: String5,
  updatedAt: Finite,
  reason: optional2(String5),
  approvalRequest: optional2(approvalRequest),
  approvedBy: optional2(Literals(executionApprovers)),
  started: optional2(mutableStruct({ via: startOriginSchema, force: optional2(Literal2(true)) })),
  gateFindings: optional2(gateFindings),
  runId: optional2(Finite),
  runUrl: optional2(String5),
  releaseUrl: optional2(String5),
  workflowFile: optional2(String5),
  preparationResult: optional2(mutableStruct(preparationResultFields)),
  publications: mutableArray(executionPublicationView),
  requiredPublications: Finite.check(isInt()).check(isGreaterThanOrEqualTo3(0))
});
var workflowBeginView = mutableStruct({
  ...executionView.fields,
  configurationWarnings: mutableArray(String5),
  configurationWarningAnnotations: optional2(mutableArray(mutableStruct({ file: String5, message: String5 }))),
  publicationUrls: mutableRecord(String5, String5),
  publicationUrl: optional2(String5),
  plan: optional2(workflowBeginPreparationPlanView),
  resolvedInputs: optional2(mutableArray(workflowBeginResolvedInputView)),
  package: optional2(mutableStruct({ id: String5, manager: Literals(managerNames) })),
  draftRelease: optional2(mutableStruct({ id: Finite, tag: String5 })),
  upstreamRelease: optional2(workflowBeginReleaseReferenceView),
  force: Boolean3
});
var hookUpdateReply = Union2([
  mutableStruct({
    kind: Literal2("preview"),
    sourceSha: String5,
    upstreamRelease: workflowBeginReleaseReferenceView,
    edits: mutableArray(workflowBeginPlannedEditView)
  }),
  mutableStruct({ kind: Literal2("pull-request"), url: String5, head: String5 })
]);
var binaryLegStates = ["waiting", "running", "succeeded", "failed", "skipped"];
var binaryProgress = mutableStruct({
  legs: mutableArray(mutableStruct({
    build: String5,
    target: String5,
    job: String5,
    state: Literals(binaryLegStates),
    kind: optional2(Literals(githubJobKinds)),
    status: optional2(String5),
    conclusion: optional2(NullOr(String5)),
    startedAt: optional2(String5),
    completedAt: optional2(String5)
  })),
  assets: mutableArray(mutableStruct({ build: String5, target: String5, name: String5, uploaded: Boolean3 }))
});
var planReview = looseStruct({
  sourceSha: String5,
  planId: String5,
  version: optional2(String5),
  edits: mutableArray(mutableStruct({ path: String5, before: String5, after: String5 })),
  groups: optional2(mutableArray(plannedGroup)),
  diagnostics: optional2(mutableArray(String5)),
  requiresPreparation: Boolean3,
  starts: Boolean3
});
var credentialVersionView = looseStruct({
  alias: String5,
  version: Finite,
  keyId: String5,
  active: Boolean3,
  createdAt: Finite
});
var secretDeliveryView = looseStruct({
  grantId: String5,
  version: Finite,
  state: Literals(secretDeliveryStates),
  updatedAt: Finite
});
var credentialsView = looseStruct({
  credentials: mutableArray(credentialVersionView),
  grants: mutableArray(Grant),
  deliveries: mutableArray(secretDeliveryView)
});
var approvalReadiness = looseStruct(approvalReadinessFields);
var gateStates = ["passed", "waiting", "failed", "absent"];
var gateView = mutableStruct({
  gate: releaseGate,
  checkSource: optional2(String5),
  state: Literals(gateStates),
  fact: String5,
  detail: optional2(String5),
  skipped: optional2(mutableStruct({ actor: actorSchema, at: Finite }))
});
var streamGates = mutableStruct({
  stream: streamNameSchema,
  commit: String5,
  version: optional2(String5),
  gates: mutableArray(gateView)
});
var securityChallenge = looseStruct({ id: String5, options: Unknown2 });
var securityProof = looseStruct({ proof: optional2(String5) });
var acknowledged = looseStruct({ ok: Boolean3 });

// packages/domain/src/change-feed.ts
var projectedEntities = ["execution", "release-set", "release"];
var change = mutableStruct({
  seq: Finite.check(isInt()).check(isGreaterThan3(0)),
  repositoryId: Finite.check(isInt()).check(isGreaterThan3(0)),
  entity: Literals(projectedEntities),
  id: String5,
  revision: Finite.check(isInt()).check(isGreaterThan3(0))
});
var changesResponse = mutableStruct({
  cursor: Finite.check(isInt()).check(isGreaterThanOrEqualTo3(0)),
  changes: mutableArray(change)
});

// packages/domain/src/git-file-modes.ts
var regularFileMode = "100644";
var executableFileMode = "100755";
var gitFileModes = [regularFileMode, executableFileMode];
function gitFileModeOf(permissions) {
  return permissions & 73 ? executableFileMode : regularFileMode;
}

// packages/domain/src/github-app-permissions.ts
var permissionLevels = ["read", "write"];
var requestedPermissions = Record(String5, Literals(permissionLevels));

// packages/domain/src/destinations.ts
var winget = { kind: "manifest", id: "winget", label: destinationLabels.winget };
var notificationDestinationIdPattern = /^[\w-]{1,64}$/;

// packages/domain/src/automation-events.ts
var packageVersionChangedEvent = "package.version.changed";

// packages/domain/src/watched-registries.ts
var watchedRegistries = ["npm", "jsr"];
var watchedPackagePattern = new RegExp(`^(?:${watchedRegistries.join("|")}):.+$`);

// packages/domain/src/notification-delivery-payloads.ts
var fixedDeliveryProblems = [
  "invalid-payload",
  "destination-unavailable",
  "destination-removed",
  "destination-changed",
  "credential-unavailable",
  "credential-not-https-url",
  "credential-not-slack-webhook",
  "request-failed",
  "attempts-exhausted",
  "staged-before-queued-delivery"
];
var deliveryProblem = Union2([
  mutableStruct({ kind: Literals(fixedDeliveryProblems) }),
  mutableStruct({ kind: Literal2("http-status"), status: Int })
]);
var versionChangedPayload = mutableStruct({
  id: String5,
  type: Literal2(packageVersionChangedEvent),
  package: mutableStruct({ registry: Literals(watchedRegistries), name: String5 }),
  version: mutableStruct({ previous: NullOr(String5), current: String5 }),
  url: String5
});

// packages/domain/src/notification-kinds.ts
var notificationKinds = ["slack", "http"];

// packages/domain/src/notification-request-and-view-schemas.ts
var packageNames = {
  npm: npmPackageNamePattern,
  jsr: jsrPackageNamePattern
};
var watchInput = refined(mutableStruct({
  registry: Literals(watchedRegistries),
  name: mapped(String5, String5, (value) => value.trim(), (value) => value).check(isMinLength(1)).check(isMaxLength(214))
}), (input) => packageNames[input.registry].test(input.name), { message: "Invalid package name", path: ["name"] });
var destinationInput = mutableStruct({
  id: optional2(String5.check(matchesPattern(notificationDestinationIdPattern))),
  name: mapped(String5, String5, (value) => value.trim(), (value) => value).check(isMinLength(1)).check(isMaxLength(80)),
  kind: Literals(notificationKinds),
  credential: credentialAlias,
  subscribeNew: Boolean3,
  enabled: Boolean3
});
var subscriptionInput = mutableStruct({
  destinationId: String5.check(isMinLength(1)),
  registry: Literals(watchedRegistries),
  name: String5.check(isMinLength(1)),
  subscribed: Boolean3
});
var destinationView = looseStruct({
  id: String5,
  name: String5,
  kind: Literals(notificationKinds),
  credential: String5,
  subscribeNew: Boolean3,
  enabled: Boolean3
});
var deliveryViewFields = {
  id: String5,
  eventId: String5,
  destinationId: String5,
  payload: NullOr(versionChangedPayload),
  payloadError: optional2(String5),
  attempts: Finite,
  updatedAt: Finite
};
var notificationDeliveryView = Union2([
  looseStruct({ ...deliveryViewFields, state: Literal2("pending"), problem: optional2(deliveryProblem) }),
  looseStruct({ ...deliveryViewFields, state: Literal2("delivered") }),
  looseStruct({ ...deliveryViewFields, state: Literal2("failed"), problem: deliveryProblem })
]);
var notificationsView = looseStruct({
  destinations: mutableArray(destinationView),
  subscriptions: mutableArray(looseStruct({
    destinationId: String5,
    registry: Literals(watchedRegistries),
    name: String5
  })),
  deliveries: mutableArray(notificationDeliveryView)
});

// packages/domain/src/preparation-result.ts
var autoMergeMethod = Literals(autoMergeMethods);
var autoMergeSchema = Union2([
  mutableStruct({ method: autoMergeMethod, state: Literal2("enabled") }),
  mutableStruct({ method: autoMergeMethod, state: Literal2("refused"), note: String5 })
]);
var preparationResultSchema = Union2([
  mutableStruct({
    kind: Literal2("pull-request"),
    url: String5,
    head: String5,
    autoMerge: optional2(autoMergeSchema)
  }),
  mutableStruct({ kind: Literal2("commit"), url: String5, head: String5 })
]);

// packages/kernel/src/collections/records.ts
function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// packages/domain/src/publication-ledger-protocol.ts
var ledgerManagers = ["cargo", "pypi", "npm"];
var publishWaitMinutes = 30;
var releasedLedgerStates = ["uploaded", "published", "reused"];
var failedLedgerStates = ["failed-retryable", "failed-permanent"];
var openLedgerStates = ["planned", "claimed", ...releasedLedgerStates, "rate-limited"];
var ledgerStates = [...openLedgerStates, ...failedLedgerStates];
function releasedState(state) {
  return releasedLedgerStates.some((released) => released === state);
}
var ledgerPackageFields = {
  purl: textSchema,
  id: textSchema,
  manager: Literals(ledgerManagers),
  name: textSchema,
  version: textSchema,
  manifest: textSchema,
  required: Boolean3,
  generated: optional2(Boolean3),
  distTag: optional2(textSchema),
  force: optional2(Boolean3)
};
var ledgerPackage = mapped(mutableStruct({ ...ledgerPackageFields, channel: optional2(textSchema).annotate({ deprecated: true }) }), mutableStruct(ledgerPackageFields), ({ channel, ...pkg }) => {
  const distTag = pkg.distTag ?? channel;
  return distTag === undefined ? pkg : { ...pkg, distTag };
}, (pkg) => pkg);
function deprecatedLedgerPackageChannel(step) {
  if (!isRecord(step) || !isRecord(step.package))
    return;
  const { package: pkg } = step;
  return typeof pkg.channel === "string" && pkg.distTag === undefined && typeof pkg.purl === "string" ? `Beepboop sent the dist tag of ${pkg.purl} as the deprecated channel field. Update the Beepboop server.` : undefined;
}
var ledgerEntry = Union2([
  mutableStruct({ purl: textSchema, required: Boolean3, state: Literals(openLedgerStates) }),
  mutableStruct({ purl: textSchema, required: Boolean3, state: Literals(failedLedgerStates), error: textSchema })
]);
var publish = mutableStruct({ kind: Literal2("publish"), package: ledgerPackage });
var wait = mutableStruct({ kind: Literal2("wait"), until: Finite, reason: textSchema });
var settled = mutableStruct({
  kind: Literal2("settled"),
  entry: ledgerEntry,
  until: optional2(Finite)
});
var done3 = mutableStruct({ kind: Literal2("done"), entries: mutableArray(ledgerEntry) });
var nextStep = Union2([publish, wait, done3]);
var claimStep = Union2([publish, wait, settled]);
var settledStep = settled;
var reportStep = Union2([wait, settled]);
var publishRunnerPaths = {
  next: "/api/workflow/publish/next",
  claim: "/api/workflow/publish/claim",
  report: "/api/workflow/publish/report",
  credentials: "/api/workflow/credentials"
};
var publishNextRequest = mutableStruct({ executionId: executionIdentifier });
var publishClaimRequest = mutableStruct({ executionId: executionIdentifier, purl: textSchema, digest: textSchema });
var publishReportRequest = Union2([
  mutableStruct({
    executionId: executionIdentifier,
    purl: textSchema,
    outcome: Literal2("published"),
    moveOn: optional2(Literal2(true))
  }),
  mutableStruct({ executionId: executionIdentifier, purl: textSchema, outcome: Literal2("failed"), message: textSchema }),
  mutableStruct({
    executionId: executionIdentifier,
    purl: textSchema,
    outcome: Literal2("rate-limited"),
    retryAfter: optional2(textSchema)
  })
]);

// packages/domain/src/problems/classify.ts
var rpcDomainError = TaggedStruct("DomainError", {
  problem: apiError,
  message: String5
});
function classify(error, incident) {
  if (error instanceof DomainError)
    return { problem: error.problem, message: error.message };
  if (error instanceof Error) {
    const decoded = safeDecode(rpcDomainError, error);
    if (decoded.success)
      return { problem: decoded.data.problem, message: decoded.data.message };
  }
  if (error instanceof SchemaError) {
    const problem = { code: "internal", incident };
    return { problem, message: messageOf(problem) };
  }
  if (error instanceof SyntaxError) {
    const message = "Invalid JSON in request or configuration";
    return { problem: { code: "invalid", issues: [{ path: [], message }] }, message };
  }
  const problem = { code: "internal", incident };
  return { problem, message: messageOf(problem) };
}
function toDomainError(error) {
  if (error instanceof DomainError)
    return error;
  const { problem, message } = classify(error, crypto.randomUUID());
  const detail = error instanceof SchemaError ? error.message : error instanceof Error ? error.message : String(error);
  return new DomainError({ problem, message, detail, cause: error });
}
function fromSync(run) {
  return suspend2(() => match2(try_(run), {
    onSuccess: succeed5,
    onFailure: (error) => error instanceof DomainError || error instanceof SchemaError || error instanceof SyntaxError ? fail6(toDomainError(error)) : die3(error)
  }));
}

// packages/kernel/src/crypto/digest.ts
function hex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function digestHex(algorithm, data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return hex(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)));
}

// packages/domain/src/refs.ts
var refPolicyValue = refined(mutableStruct({
  phase: Literals(["version", "aliases"]),
  prefix: String5,
  aliases: mutableArray(Literals(["major", "minor"])),
  signed: Boolean3,
  immutable: optional2(Boolean3),
  distribution: optional2(mutableStruct({ files: stringsSchema, ancestry: Literal2("ours") }))
}), (value) => !value.distribution || value.phase === "version" && value.signed && value.immutable === true, "Distribution publication requires signed version refs and immutable Releases");
var refPlanSchema = mutableStruct({
  distribution: optional2(mutableStruct({
    sourceSha: String5,
    commit: String5,
    tree: String5,
    ancestryCommit: String5,
    branch: String5,
    expected: String5
  })),
  repository: String5,
  executionId: String5,
  version: String5,
  changes: mutableArray(mutableStruct({
    name: String5,
    expected: NullOr(String5),
    commit: String5,
    annotated: Boolean3,
    signed: Boolean3,
    object: optional2(String5),
    replaces: optional2(Boolean3)
  })),
  publicKey: optional2(String5)
});
var refStateSchema = mutableStruct({ name: String5, oid: String5, commit: String5 });

// packages/domain/src/repository-release-view.ts
var preparationRouteKinds = ["workflow", "manifests", "files"];
var streamRelease = Union2([
  mutableStruct({ kind: Literals(["observes", "unpublishable", "releases"]), summary: String5 }),
  mutableStruct({
    kind: Literal2("prepares"),
    summary: String5,
    lands: versionLandingSchema,
    through: Literals(preparationRouteKinds)
  })
]);
var repositoryView = looseStruct({
  id: Finite,
  name: String5,
  defaultBranch: String5,
  sha: String5,
  suspended: optional2(Boolean3),
  diagnostics: mutableArray(String5),
  findings: optional2(mutableArray(looseStruct({ severity: String5, message: String5 }))),
  configuration: optional2(looseStruct({ streams: mutableRecord(streamNameSchema, Unknown2) })),
  releases: mutableRecord(streamNameSchema, streamRelease)
});

// packages/domain/src/configuration/actions-revision.ts
var actionsRevisionPattern = /^(?:[a-f0-9]{40}|v\d+(?:\.\d+){0,2})$/;

// packages/domain/src/workflow-path.ts
var workflowDirectory = ".github/workflows/";
function isWorkflowPath(path) {
  return path.startsWith(workflowDirectory);
}

// packages/kernel/src/path/relative-path.ts
function hasPathSegment(path, segments) {
  return path.split(/[\\/]/).some((part) => segments.includes(part));
}
function unsafeRelativePath(path, segments) {
  return /^[\\/]|^[A-Za-z]:/.test(path) || hasPathSegment(path, segments);
}
function repositoryRelativePath(path) {
  return path.length > 0 && !/^\/|^[A-Za-z]:|[\\\0]/.test(path) && path.split("/").every((part) => part !== "" && part !== "." && part !== ".." && part.toLowerCase() !== ".git");
}

// packages/domain/src/distribution-validation.ts
function validDistributionPath(path) {
  return repositoryRelativePath(path) && path.toLowerCase() !== ".github" && path.toLowerCase() !== workflowDirectory.slice(0, -1) && !isWorkflowPath(path.toLowerCase());
}
function distributionPathProblem(paths) {
  if (!paths.length || new Set(paths).size !== paths.length || paths.some((path) => !validDistributionPath(path))) {
    return "Distribution paths must be unique exact file paths outside Git and workflows";
  }
  if (paths.some((path) => paths.some((other) => other !== path && path.startsWith(`${other}/`)))) {
    return "Distribution paths must name files rather than overlapping directories";
  }
}
function validDistributionArtifact(id, digest) {
  return Number.isSafeInteger(id) && id > 0 && sha256HexPattern.test(digest);
}

// packages/domain/src/version-file-rules.ts
var maximumTextVersionPatternLength = 4096;
var location2 = {
  path: refined(String5, repositoryRelativePath, "Expected a repository-relative path"),
  group: optional2(String5.check(isMinLength(1)))
};
var common = {
  ...location2,
  template: String5.check(isMaxLength(1000)).pipe(withDecodingDefault(succeed5("{version}")))
};
var manifestKey = mutableArray(Union2([
  String5.check(isMinLength(1)),
  Finite.check(isInt()).check(isGreaterThanOrEqualTo3(0))
])).check(isMinLength(1));
function versionFileRulesWithPattern(pattern) {
  return Union2([
    strictStruct({ ...location2, format: Literal2("keep-a-changelog") }),
    strictStruct({ ...common, format: Literal2("json"), key: manifestKey }),
    strictStruct({ ...common, format: Literal2("yaml"), key: manifestKey }),
    strictStruct({
      ...common,
      format: Literal2("toml"),
      key: mutableArray(String5.check(matchesPattern(/^[A-Za-z0-9_-]+$/))).check(isMinLength(1))
    }),
    strictStruct({
      ...common,
      format: Literal2("text"),
      prefix: String5.check(isMinLength(1)),
      suffix: String5.check(isMinLength(1))
    }),
    strictStruct({ ...common, format: Literal2("text"), pattern })
  ]);
}
var versionFileRuleSchema = versionFileRulesWithPattern(String5.check(isMinLength(1)).check(isMaxLength(maximumTextVersionPatternLength)));

// packages/domain/src/runners.ts
var hostedRunners = {
  linux: "ubuntu-26.04",
  linuxArm64: "ubuntu-26.04-arm",
  macos: "macos-26",
  macosIntel: "macos-26-intel",
  windows: "windows-2025-vs2026",
  windowsArm64: "windows-11-vs2026-arm"
};

// packages/domain/src/binary-platforms.ts
var defaultBinaryTargets = [
  "linux-amd64",
  "linux-arm64",
  "darwin-amd64",
  "darwin-arm64",
  "windows-amd64",
  "windows-arm64"
];
var binaryTargets = [
  ...defaultBinaryTargets,
  "android-amd64",
  "android-arm64",
  "android-arm",
  "android-386",
  "freebsd-amd64",
  "freebsd-386",
  "freebsd-arm64",
  "netbsd-amd64",
  "netbsd-arm64",
  "openbsd-amd64",
  "openbsd-arm64",
  "dragonfly-amd64",
  "solaris-amd64",
  "illumos-amd64",
  "aix-ppc64"
];
var directory = refined(String5.check(matchesPattern(/^(?:\.|[\w.-]+(?:\/[\w.-]+)*)$/)), (value) => !value.split("/").includes(".."), "Invalid directory");
var binaryName = String5.check(matchesPattern(/^[A-Za-z0-9][\w.-]*$/));
var assetPlaceholders = [
  "name",
  "version",
  "ext",
  "go.os",
  "go.arch",
  "rust.target",
  "node.platform",
  "node.arch",
  "uname.os",
  "uname.arch"
];
var asset = refined(String5.check(matchesPattern(/^(?:[\w.-]|\{[\w.]+\})+$/)), (value) => [...value.matchAll(/\{([\w.]+)\}/g)].every(([, key]) => assetPlaceholders.some((placeholder) => placeholder === key)), "Unknown asset placeholder");
var binaryBuild = Union2([
  strictStruct(mutableStruct({
    toolchain: Literal2("go"),
    name: binaryName,
    module: directory,
    package: refined(String5.check(matchesPattern(/^\.(?:\/[\w.-]+)*$/)), (value) => !value.split("/").includes(".."), "Invalid package").pipe(withDecodingDefault(succeed5("."))),
    asset: asset.pipe(withDecodingDefault(succeed5("{name}-{go.os}-{go.arch}{ext}")))
  }).fields),
  strictStruct(mutableStruct({
    toolchain: Literal2("cargo"),
    name: binaryName,
    manifest: refined(String5.check(matchesPattern(/^(?:[\w.-]+\/)*Cargo\.toml$/)), (value) => !value.split("/").includes(".."), "Invalid manifest"),
    asset: asset.pipe(withDecodingDefault(succeed5("{name}-{rust.target}{ext}")))
  }).fields)
]);
var binaries = withValidation(strictStruct(mutableStruct({
  builds: refined(mutableArray(binaryBuild).check(isMinLength(1)), (builds) => new Set(builds.map((build) => build.name)).size === builds.length, "Binary names must be unique"),
  targets: refined(mutableArray(Literals(binaryTargets)).check(isMinLength(1)), (targets) => new Set(targets).size === targets.length, "Targets must be unique").pipe(withDecodingDefault(succeed5([...defaultBinaryTargets])))
}).fields), (binaries, context) => {
  for (const build of binaries.builds) {
    for (const target of binaries.targets) {
      if (!supportedTargets(build.toolchain).includes(target)) {
        context.addIssue({
          code: "custom",
          path: ["targets"],
          message: `${build.toolchain} has no build recipe for ${target}`
        });
      }
    }
  }
});
function platform(go, rust, node, uname, runner) {
  return {
    names: {
      ext: go[0] === "windows" ? ".exe" : "",
      "go.os": go[0],
      "go.arch": go[1],
      "rust.target": rust,
      "node.platform": node[0],
      "node.arch": node[1],
      "uname.os": uname[0],
      "uname.arch": uname[1]
    },
    runner,
    cargo: "native",
    go: true
  };
}
var platforms = {
  "linux-amd64": platform(["linux", "amd64"], "x86_64-unknown-linux-gnu", ["linux", "x64"], ["Linux", "x86_64"], hostedRunners.linux),
  "linux-arm64": platform(["linux", "arm64"], "aarch64-unknown-linux-gnu", ["linux", "arm64"], ["Linux", "aarch64"], hostedRunners.linuxArm64),
  "darwin-amd64": platform(["darwin", "amd64"], "x86_64-apple-darwin", ["darwin", "x64"], ["Darwin", "x86_64"], hostedRunners.macosIntel),
  "darwin-arm64": platform(["darwin", "arm64"], "aarch64-apple-darwin", ["darwin", "arm64"], ["Darwin", "arm64"], hostedRunners.macos),
  "windows-amd64": platform(["windows", "amd64"], "x86_64-pc-windows-msvc", ["win32", "x64"], ["Windows", "x86_64"], hostedRunners.windows),
  "windows-arm64": platform(["windows", "arm64"], "aarch64-pc-windows-msvc", ["win32", "arm64"], ["Windows", "aarch64"], hostedRunners.windowsArm64),
  "android-amd64": {
    ...platform(["android", "amd64"], "x86_64-linux-android", ["android", "x64"], ["Linux", "x86_64"], hostedRunners.linux),
    cargo: "cross",
    go: false
  },
  "android-arm64": {
    ...platform(["android", "arm64"], "aarch64-linux-android", ["android", "arm64"], ["Linux", "aarch64"], hostedRunners.linux),
    cargo: "cross",
    go: false
  },
  "android-arm": {
    ...platform(["android", "arm"], "armv7-linux-androideabi", ["android", "arm"], ["Linux", "arm"], hostedRunners.linux),
    cargo: "cross",
    go: false
  },
  "android-386": {
    ...platform(["android", "386"], "i686-linux-android", ["android", "ia32"], ["Linux", "386"], hostedRunners.linux),
    cargo: "cross",
    go: false
  },
  "freebsd-amd64": {
    ...platform(["freebsd", "amd64"], "x86_64-unknown-freebsd", ["freebsd", "x64"], ["FreeBSD", "x86_64"], hostedRunners.linux),
    cargo: "cross",
    go: true
  },
  "freebsd-386": {
    ...platform(["freebsd", "386"], "i686-unknown-freebsd", ["freebsd", "ia32"], ["FreeBSD", "386"], hostedRunners.linux),
    cargo: "cross",
    go: true
  },
  "freebsd-arm64": {
    ...platform(["freebsd", "arm64"], "", ["freebsd", "arm64"], ["FreeBSD", "aarch64"], hostedRunners.linux),
    cargo: false,
    go: true
  },
  "netbsd-amd64": {
    ...platform(["netbsd", "amd64"], "x86_64-unknown-netbsd", ["netbsd", "x64"], ["NetBSD", "x86_64"], hostedRunners.linux),
    cargo: "cross",
    go: true
  },
  "netbsd-arm64": {
    ...platform(["netbsd", "arm64"], "", ["netbsd", "arm64"], ["NetBSD", "aarch64"], hostedRunners.linux),
    cargo: false,
    go: true
  },
  "openbsd-amd64": {
    ...platform(["openbsd", "amd64"], "", ["openbsd", "x64"], ["OpenBSD", "x86_64"], hostedRunners.linux),
    cargo: false,
    go: true
  },
  "openbsd-arm64": {
    ...platform(["openbsd", "arm64"], "", ["openbsd", "arm64"], ["OpenBSD", "aarch64"], hostedRunners.linux),
    cargo: false,
    go: true
  },
  "dragonfly-amd64": {
    ...platform(["dragonfly", "amd64"], "", ["dragonfly", "x64"], ["DragonFly", "x86_64"], hostedRunners.linux),
    cargo: false,
    go: true
  },
  "solaris-amd64": {
    ...platform(["solaris", "amd64"], "", ["sunos", "x64"], ["SunOS", "x86_64"], hostedRunners.linux),
    cargo: false,
    go: true
  },
  "illumos-amd64": {
    ...platform(["illumos", "amd64"], "", ["sunos", "x64"], ["SunOS", "x86_64"], hostedRunners.linux),
    cargo: false,
    go: true
  },
  "aix-ppc64": {
    ...platform(["aix", "ppc64"], "", ["aix", "ppc64"], ["AIX", "ppc64"], hostedRunners.linux),
    cargo: false,
    go: true
  }
};
function supportedTargets(toolchain) {
  return binaryTargets.filter((target) => platforms[target][toolchain] !== false);
}

// packages/domain/src/workflow-setup.ts
var tagPrefixSchema = refined(String5.check(matchesPattern(tagPrefixPattern)), validTagPrefix, "Invalid tag prefix");
var workflowRefSchema = refined(String5.check(matchesPattern(refPattern, { message: "Invalid workflow ref" })), validRef, "Invalid workflow ref");
var workflow = strictStruct(mutableStruct({
  file: String5.check(matchesPattern(workflowFilePattern)),
  job: optional2(String5),
  existingTriggers: existingTriggersSchema.pipe(withDecodingDefault(succeed5(defaultExistingTriggers))),
  commands: String5.pipe(withDecodingDefault(succeed5(""))),
  publicationSteps: mutableRecord(String5, String5).pipe(withDecodingDefault(succeed5({}))),
  credentials: optional2(mutableRecord(String5.check(matchesPattern(githubSecretNamePattern)), String5.check(matchesPattern(credentialAliasPattern)))),
  tagPrefix: optional2(tagPrefixSchema),
  binaries: optional2(binaries)
}).fields);
var workflowSetupFields = omit2(workflow.fields, ["file", "existingTriggers"]);
var workflowSetupValue = toType2(strictStruct({
  ...workflowSetupFields,
  existingTriggers: existingTriggersSchema
}));
var workflowSetup = mapped(strictStruct({
  ...workflowSetupFields,
  ...{
    existingTriggers: optional2(existingTriggersSchema).annotate({ description: existingTriggersDescription }),
    triggers: optional2(Literals(legacyWorkflowTriggers)).annotate({ deprecated: true })
  }
}), workflowSetupValue, ({ existingTriggers, triggers, ...rest }) => ({
  ...rest,
  existingTriggers: existingTriggers ?? (triggers ? existingTriggersOfLegacyTriggers[triggers] : defaultExistingTriggers)
}), (value) => value).annotate({
  identifier: "workflowSetup",
  description: "Setup input that generates this workflow file. Change it through a setup update PR."
});
var generatedWorkflow = workflow;
var releaseOnlyWorkflowFields = ["tagPrefix", "binaries"];
var generatedPreparationWorkflow = strictStruct(omit2(workflow.fields, releaseOnlyWorkflowFields));

// packages/domain/src/setup-choices-and-requests.ts
var identifier4 = String5.check(matchesPattern(identifierPattern));
var observed = strictStruct(mutableStruct({
  name: identifier4,
  file: String5.check(matchesPattern(workflowFilePattern)),
  ref: optional2(workflowRefSchema),
  publications: mutableArray(String5).pipe(withDecodingDefault(succeed5([]))),
  needs: optional2(mutableArray(identifier4))
}).fields);
var operationFields = {
  ...generatedWorkflow.fields,
  ...{
    name: refined(configuredOperation, (name) => !reservedOperations.some((reserved) => reserved === name), "prepare and release are reserved operation names"),
    backfill: optional2(Literal2(true)),
    needs: mutableArray(identifier4),
    needsJobs: optional2(mutableRecord(identifier4, mutableArray(String5.check(matchesPattern(jobKeyPattern))).check(isMinLength(1)))),
    publications: mutableArray(String5).pipe(withDecodingDefault(succeed5([])))
  }
};
function operationDependencyProblem(operation) {
  if (operation.backfill) {
    return operation.needs.length === 0 && !operation.needsJobs ? undefined : "A backfill cannot depend on release operations";
  }
  return operation.needs.length > 0 ? undefined : "Select a dependency or enable backfill";
}
var operation = strictStruct(mutableStruct(operationFields).fields).check(makeFilter2(operationDependencyProblem));
var actionAliasesOperation = decodeSync(configuredOperation, "aliases");
var actionReleaseKinds = ["source", "distribution"];
var actionReleaseKind = Literals(actionReleaseKinds);
var actionRelease = Union2([
  strictStruct({ kind: Literal2("source") }),
  strictStruct({
    kind: Literal2("distribution"),
    files: refined(mutableArray(String5.check(matchesPattern(/^(?:[\w.-]+\/)*[\w.-]+$/))).check(isMinLength(1)), (files) => distributionPathProblem(files) === undefined, "Use distinct, non-overlapping repository-relative distribution file paths outside Git and workflows")
  })
]);
var setupBootstrap = strictStruct(mutableStruct({
  operation: operationName,
  manager: Literals(["npm", "cargo"]),
  alias: credentialAlias
}).fields);
var sharedStreamFields = {
  bootstrap: optional2(mutableArray(setupBootstrap)),
  name: streamNameSchema,
  packages: mutableArray(String5),
  versionPrMerge: optional2(versionPrMergeSchema),
  actionRelease: optional2(actionRelease),
  versionSource: optional2(strictStruct(mutableStruct({
    kind: Literal2("tags"),
    prefix: tagPrefixSchema
  }).fields)),
  versionFiles: optional2(mutableArray(versionFileRuleSchema)),
  companionModules: optional2(mutableArray(String5)),
  observe: optional2(mutableArray(observed)),
  publicationNeeds: optional2(mutableRecord(String5, mutableArray(String5)))
};
var setupStreamFields = {
  ...sharedStreamFields,
  versionScope: versionScopeSchema,
  publishWhen: optional2(publishWhenSchema),
  startFrom: optional2(mutableArray(Literals(configurableStarts))),
  versionLands: optional2(versionLandingSchema),
  mustPublish: mutableArray(String5),
  prepare: optional2(generatedPreparationWorkflow),
  release: optional2(generatedWorkflow),
  operations: optional2(mutableArray(operation))
};
var setupStream = strictStruct(mutableStruct(setupStreamFields).fields);
var actionsRevisionField = optional2(String5.check(matchesPattern(actionsRevisionPattern)));
var setupChoicesSchema = strictStruct(mutableStruct({
  streams: mutableArray(setupStream),
  actionsRevision: actionsRevisionField
}).fields);
var legacyTriggerFields = {
  existingTriggers: optional2(existingTriggersSchema),
  triggers: optional2(Literals(legacyWorkflowTriggers))
};
function upgradedTriggers({ existingTriggers, triggers, ...rest }) {
  return {
    ...rest,
    existingTriggers: existingTriggers ?? (triggers ? existingTriggersOfLegacyTriggers[triggers] : defaultExistingTriggers)
  };
}
var workflowFieldsWithoutTriggers = omit2(generatedWorkflow.fields, ["existingTriggers"]);
var preparationWorkflowFieldsWithoutTriggers = omit2(generatedPreparationWorkflow.fields, ["existingTriggers"]);
var releaseOnlyWorkflowFieldsOnEarlierPreparation = {
  tagPrefix: optional2(Unknown2),
  binaries: optional2(Unknown2)
};
var operationFieldsWithoutTriggers = omit2(operationFields, ["existingTriggers"]);
var setupWorkflowLegacyCodec = mapped(strictStruct({ ...workflowFieldsWithoutTriggers, ...legacyTriggerFields }), toType2(generatedWorkflow), upgradedTriggers, (workflow) => workflow);
var setupPreparationWorkflowLegacyCodec = mapped(strictStruct({
  ...preparationWorkflowFieldsWithoutTriggers,
  ...legacyTriggerFields,
  ...releaseOnlyWorkflowFieldsOnEarlierPreparation
}), toType2(generatedPreparationWorkflow), ({ tagPrefix: _tagPrefix, binaries: _binaries, ...preparation }) => upgradedTriggers(preparation), (preparation) => preparation);
var setupOperationLegacyCodec = mapped(strictStruct({ ...operationFieldsWithoutTriggers, ...legacyTriggerFields }).check(makeFilter2(operationDependencyProblem)), toType2(operation), upgradedTriggers, (entry) => entry);
var readableStream = strictStruct({
  ...setupStreamFields,
  startFrom: optional2(mutableArray(startOriginSchema))
});
var legacyStream = strictStruct({
  ...readableStream.fields,
  versionScope: optional2(versionScopeSchema),
  versioning: optional2(Literals(legacyVersionings)),
  approval: optional2(Literals(legacyApprovalPolicies)),
  start: optional2(mutableArray(startOriginSchema)),
  bump: optional2(legacyVersionLandingSchema),
  mustPublish: optional2(mutableArray(String5)),
  required: optional2(mutableArray(String5)),
  needs: optional2(mutableRecord(String5, mutableArray(String5))),
  prepare: optional2(setupPreparationWorkflowLegacyCodec),
  release: optional2(setupWorkflowLegacyCodec),
  operations: optional2(mutableArray(setupOperationLegacyCodec))
});
function configurableStartsOf(origins) {
  return configurableStarts.filter((start) => origins.includes(start));
}
function internalStream({ startFrom, ...rest }) {
  return { ...rest, ...startFrom ? { startFrom: configurableStartsOf(startFrom) } : {} };
}
function upgradedStream(stream, context) {
  const { versionScope: scope, versioning, approval, start, bump, mustPublish, required, needs, ...rest } = stream;
  const chosenScope = scope ?? (versioning && versionScopeOfLegacyVersioning[versioning]);
  const chosenMustPublish = mustPublish ?? required;
  if (!chosenScope)
    context.addIssue({ path: ["versionScope"], message: "Missing key: versionScope" });
  if (!chosenMustPublish)
    context.addIssue({ path: ["mustPublish"], message: "Missing key: mustPublish" });
  const publishWhen = rest.publishWhen ?? (approval && publishWhenOfLegacyApproval[approval]);
  const startFrom = rest.startFrom ?? start;
  const versionLands = rest.versionLands ?? (bump && versionLandingOfLegacyBump[bump]);
  const publicationNeeds = rest.publicationNeeds ?? needs;
  return internalStream({
    ...rest,
    versionScope: chosenScope ?? defaultVersionScope,
    mustPublish: chosenMustPublish ?? [],
    ...publishWhen ? { publishWhen } : {},
    ...startFrom ? { startFrom } : {},
    ...versionLands ? { versionLands } : {},
    ...publicationNeeds ? { publicationNeeds } : {}
  });
}
var setupStreamReadableCodec = mapped(readableStream, toType2(setupStream), internalStream, (stream) => stream);
var setupStreamLegacyCodec = mapped(legacyStream, toType2(setupStream), upgradedStream, (stream) => stream);
var setupChoicesReadableCodec = strictStruct({
  streams: mutableArray(setupStreamReadableCodec),
  actionsRevision: actionsRevisionField
});
var setupChoicesLegacyCodec = strictStruct({
  streams: mutableArray(setupStreamLegacyCodec),
  actionsRevision: actionsRevisionField
});
var deprecatedStreamKeys = [
  { key: "versioning", replacement: "versionScope" },
  { key: "approval", replacement: "publishWhen" },
  { key: "start", replacement: "startFrom" },
  { key: "bump", replacement: "versionLands" },
  { key: "required", replacement: "mustPublish" },
  { key: "needs", replacement: "publicationNeeds" }
];
function deprecatedWorkflowKeys(value, path) {
  return isRecord(value) && Object.hasOwn(value, "triggers") ? [{ key: `${path}.triggers`, replacement: `${path}.existingTriggers` }] : [];
}
function releaseOnlyKeysOnPreparation(value, path) {
  if (!isRecord(value))
    return [];
  return Object.keys(releaseOnlyWorkflowFieldsOnEarlierPreparation).flatMap((key) => Object.hasOwn(value, key) ? [{ key: `${path}.prepare.${key}`, replacement: `${path}.release.${key}` }] : []);
}
function deprecatedStreamKeysOf(stream, path) {
  if (!isRecord(stream))
    return [];
  const operations = Array.isArray(stream.operations) ? stream.operations : [];
  return [
    ...deprecatedStreamKeys.flatMap((entry) => Object.hasOwn(stream, entry.key) ? [{ key: `${path}.${entry.key}`, replacement: `${path}.${entry.replacement}` }] : []),
    ...deprecatedWorkflowKeys(stream.prepare, `${path}.prepare`),
    ...releaseOnlyKeysOnPreparation(stream.prepare, path),
    ...deprecatedWorkflowKeys(stream.release, `${path}.release`),
    ...operations.flatMap((entry, index) => deprecatedWorkflowKeys(entry, `${path}.operations[${index}]`))
  ];
}
function deprecatedSetupChoiceKeys(choices) {
  if (!isRecord(choices) || !Array.isArray(choices.streams))
    return [];
  return choices.streams.flatMap((stream, index) => deprecatedStreamKeysOf(stream, `streams[${index}]`));
}
var deprecatedKey = mutableStruct({ key: String5, replacement: String5 });
var setupChoicesInputCodec = mapped(toEncoded2(setupChoicesLegacyCodec), mutableStruct({ choices: setupChoicesLegacyCodec, deprecatedKeys: mutableArray(deprecatedKey) }), (choices) => ({ choices, deprecatedKeys: deprecatedSetupChoiceKeys(choices) }), ({ choices }) => choices);
var setupPreviewRequest = mutableStruct({
  repository: textSchema,
  choices: optional2(setupChoicesReadableCodec)
});
var setupPreviewRequestInput = mutableStruct({
  ...setupPreviewRequest.fields,
  choices: optional2(setupChoicesInputCodec)
});
var setupApplyRequest = mutableStruct({
  repository: textSchema,
  choices: optional2(setupChoicesReadableCodec),
  planId: String5,
  sourceSha: String5,
  setupHead: NullOr(String5),
  takeOver: optional2(Boolean3)
});
var setupApplyRequestInput = mutableStruct({
  ...setupApplyRequest.fields,
  choices: optional2(setupChoicesInputCodec)
});
var setupApplyResponse = mutableStruct({
  url: String5,
  warnings: optional2(mutableArray(String5))
});

// packages/domain/src/package-publication.ts
var exclusionReasons = [
  "private",
  "vscode-extension",
  "publish-disabled",
  "other-registry",
  "upstream-patch",
  "unlocated-module",
  "unrecorded"
];
function publicationSchema(errors = {}) {
  return Union2([
    mutableStruct({ kind: Literal2("registry") }),
    mutableStruct({
      kind: Literal2("excluded"),
      reason: Literals(exclusionReasons).annotate({ message: errors.reason })
    })
  ]);
}

// packages/domain/src/version-tags.ts
var tagVersionSourceSchema = Struct({ kind: Literal2("tags"), prefix: String5 });
var fileVersionSourceSchema = Struct({
  kind: Literal2("file"),
  file: String5,
  key: UndefinedOr(String5)
});
var versionSourceSchema = Union2([tagVersionSourceSchema, fileVersionSourceSchema]);
function tagSource(prefix) {
  return { kind: "tags", prefix };
}
function fileSource(file, key) {
  return { kind: "file", file, key };
}
function parseVersionSource(source) {
  if (source.startsWith("tags:"))
    return tagSource(source.slice("tags:".length));
  const separator = source.indexOf("#");
  return separator < 0 ? fileSource(source) : fileSource(source.slice(0, separator), source.slice(separator + 1));
}
function versionSourceText(source) {
  if (source.kind === "tags")
    return `tags:${source.prefix}`;
  return source.key === undefined ? source.file : `${source.file}#${source.key}`;
}
var versionSourceFromTextSchema = String5.pipe(decodeTo2(versionSourceSchema, {
  decode: transform(parseVersionSource),
  encode: transform(versionSourceText)
}));
var versionSourceReadingStoredTextSchema = Union2([versionSourceSchema, versionSourceFromTextSchema]);
var versionSourceWrittenAsTextSchema = Union2([
  versionSourceFromTextSchema,
  versionSourceSchema
]);

// packages/domain/src/setup-plan.ts
var publication = publicationSchema({
  publication: "Invalid package publication",
  reason: "Invalid exclusion reason"
});
var evidence = mutableStruct({
  tagPatterns: optional2(stringsSchema),
  file: String5,
  jobs: stringsSchema,
  steps: mutableArray(mutableStruct({ job: String5, id: String5, label: String5 })),
  events: stringsSchema,
  roles: mutableArray(mutableStruct({ job: String5, stream: streamNameSchema, operation: String5 })),
  preparationJobs: stringsSchema,
  reportingJobs: stringsSchema,
  jobObstacles: optional2(Record(String5, stringsSchema)),
  prepares: Boolean3,
  reports: Boolean3,
  publishes: Boolean3
});
var actionReleaseOffer = mutableStruct({
  manifests: stringsSchema,
  files: stringsSchema,
  missing: stringsSchema,
  commands: String5
});
var setupPlan = mutableStruct({
  actionReleaseOffer: optional2(actionReleaseOffer),
  bootstrapOffers: optional2(mutableArray(mutableStruct({
    ...setupBootstrap.fields,
    stream: streamNameSchema,
    file: String5,
    packages: stringsSchema,
    packageIds: stringsSchema,
    stored: Boolean3
  }))),
  publishingChecks: optional2(mutableArray(mutableStruct({
    file: String5,
    subject: String5,
    status: Literals(["passed", "action-required", "failed"]),
    message: String5
  }))),
  repository: String5,
  sourceSha: String5,
  planId: String5,
  setupHead: NullOr(String5),
  choices: setupChoicesReadableCodec,
  repositoryPolicies: optional2(Record(String5, mutableStruct({
    versionLands: versionLandingSchema,
    versionPrMerge: versionPrMergeSchema,
    startFrom: mutableArray(Literals(configurableStarts)),
    publishWhen: publishWhenSchema
  }))),
  inventory: mutableStruct({
    packages: mutableArray(mutableStruct({
      name: String5,
      manifest: String5,
      publication,
      versionSource: optional2(versionSourceWrittenAsTextSchema),
      manager: optional2(Literals(managerNames))
    })),
    publicationOrder: optional2(stringsSchema)
  }),
  preparation: optional2(mutableStruct({ lockfiles: stringsSchema, versionFileStreams: stringsSchema, workflowStreams: stringsSchema })),
  packageIds: stringsSchema,
  releasePublications: optional2(Record(String5, stringsSchema)),
  workflows: mutableArray(evidence),
  edits: mutableArray(mutableStruct({ path: String5, before: String5, after: String5 })),
  blockers: stringsSchema,
  notes: stringsSchema,
  releasePlanMarkdownLines: optional2(stringsSchema),
  binaryCandidates: optional2(mutableArray(mutableStruct({
    package: String5,
    build: binaryBuild,
    targets: mutableArray(Literals(binaryTargets)),
    reason: optional2(String5),
    unsettableVersion: optional2(Union2([
      mutableStruct({ file: String5, kind: Literal2("const") }),
      mutableStruct({ file: String5, kind: Literal2("var"), type: String5 })
    ]))
  }))),
  branchConflict: mapped(Unknown2, Boolean3, (value) => value === true, (value) => value),
  prior: optional2(mutableStruct({ url: String5, superseded: Boolean3 }))
});
var setupPlanInput = mutableStruct({
  ...setupPlan.fields,
  choices: setupChoicesInputCodec,
  actionRelease: optional2(actionReleaseOffer),
  adoption: optional2(stringsSchema)
});

// packages/domain/src/winget-submission.ts
var winGetSubmissionStates = ["pending", "open", "merged", "closed", "failed"];
var [pendingState, openState, mergedState, closedState, failedState] = winGetSubmissionStates;
var pullRequestWinGetSubmissionStates = [openState, mergedState, closedState];
var winGetSubmissionCheckOutcomes = ["pending", "failed", "passed"];
var winGetSubmissionReviewOutcomes = ["changes-requested", "awaiting-review"];
var winGetPlanSchema = mutableStruct({
  id: String5,
  repositoryId: Finite,
  repository: String5,
  releaseId: Finite,
  tag: String5,
  version: String5,
  packageIdentifier: String5,
  sourceSha: String5,
  configurationSha: String5,
  files: mutableRecord(String5, String5),
  releaseUrl: String5,
  digest: String5
});
var winGetSubmissionPullRequestFields = { number: Finite, url: String5, head: String5 };
var winGetSubmissionSchema = Union2([
  mutableStruct({ plan: winGetPlanSchema, state: Literal2(pendingState), updatedAt: Finite }),
  mutableStruct({
    plan: winGetPlanSchema,
    state: Literals(pullRequestWinGetSubmissionStates),
    ...winGetSubmissionPullRequestFields,
    checks: optional2(Literals(winGetSubmissionCheckOutcomes)),
    reviews: optional2(Literals(winGetSubmissionReviewOutcomes)),
    updatedAt: Finite
  }),
  mutableStruct({
    plan: winGetPlanSchema,
    state: Literal2(failedState),
    ...winGetSubmissionPullRequestFields,
    reason: String5,
    updatedAt: Finite
  }),
  mutableStruct({
    plan: winGetPlanSchema,
    state: Literal2(failedState),
    reason: String5,
    updatedAt: Finite
  })
]);

// packages/kernel/src/schema/timestamp.ts
var timestamp = String5.check(makeFilter2((value) => Number.isFinite(Date.parse(value))));

// packages/domain/src/workflow-report.ts
var nonEmpty = String5.check(isMinLength(1));
var positiveInteger = Finite.check(isInt()).check(isGreaterThan3(0));
var reportedPublicationFields = {
  id: nonEmpty,
  manager: Literals(reportableManagerNames).annotate({ message: "Invalid publication" }),
  name: nonEmpty,
  version: nonEmpty,
  required: optional2(Boolean3),
  digest: optional2(nonEmpty),
  url: optional2(nonEmpty),
  distTag: optional2(nonEmpty),
  channel: optional2(nonEmpty)
};
var reportedPublicationSchema = Union2([
  mutableStruct({
    ...reportedPublicationFields,
    outcome: Literals(outcomes).annotate({ message: "Invalid publication" })
  }),
  mutableStruct({ ...reportedPublicationFields, outcome: Literal2("rate-limited"), retryAfter: timestamp })
]);
var reportedArtifactSchema = mutableStruct({
  id: positiveInteger,
  runId: positiveInteger,
  name: nonEmpty,
  digest: nonEmpty,
  expiresAt: nonEmpty
});

// packages/domain/src/workflow-token-purposes.ts
var publishActionsPurpose = "publish-actions";
var publishTaggedReleasePurpose = "publish-tagged-release";
var tokenPurposes = [publishActionsPurpose, publishTaggedReleasePurpose];

// packages/contract/src/routes.ts
function route(definition) {
  return definition;
}
var id = Finite.check(isInt()).check(isGreaterThan3(0)).check(isLessThanOrEqualTo4(Number.MAX_SAFE_INTEGER));
var proof = optional2(textSchema);
var gateChange = {
  repositoryId: id,
  stream: streamNameSchema,
  gate: releaseGate,
  expectedCheck: optional2(mutableStruct({ commit: shaSchema, source: textSchema }))
};
var none3 = mutableStruct({});
var authenticatorChallengeRequest = Union2([
  mutableStruct({ kind: Literal2("authenticate") }),
  mutableStruct({ kind: Literal2("register"), label: optional2(String5), proof })
]);
var executionRef = mutableStruct({ id: textSchema, repositoryId: optional2(id) });
var executionFilter = mutableStruct({
  repository: optional2(textSchema),
  stream: optional2(textSchema),
  operation: optional2(operationName),
  states: optional2(textSchema.pipe(decodeTo2(ArraySchema(String5), {
    decode: split(),
    encode: transform((states) => states.join(","))
  }), decodeTo2(ArraySchema(Literals(executionStates)), passthroughSupertype()))),
  version: optional2(textSchema),
  limit: optional2(numberFromInput.check(isInt()).check(isGreaterThanOrEqualTo3(1)).check(isLessThanOrEqualTo4(200)))
});
var routes = {
  wingetList: route({
    method: "GET",
    path: "/api/winget",
    auth: "admin",
    idempotent: true,
    request: none3,
    response: mutableArray(winGetSubmissionSchema)
  }),
  repositoriesList: route({
    method: "GET",
    path: "/api/repositories",
    auth: "admin",
    idempotent: true,
    request: none3,
    response: mutableArray(repositoryView)
  }),
  executionsList: route({
    method: "GET",
    path: "/api/executions",
    auth: "admin",
    idempotent: true,
    request: executionFilter,
    response: mutableArray(executionView)
  }),
  notificationsList: route({
    method: "GET",
    path: "/api/notifications",
    auth: "admin",
    idempotent: true,
    request: none3,
    response: notificationsView
  }),
  credentialsList: route({
    method: "GET",
    path: "/api/credentials",
    auth: "admin",
    idempotent: true,
    request: none3,
    response: credentialsView
  }),
  wingetRefresh: route({
    method: "POST",
    path: "/api/winget/refresh",
    auth: "admin",
    idempotent: true,
    request: none3,
    response: acknowledged
  }),
  wingetReleases: route({
    method: "POST",
    path: "/api/winget/releases",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ repositoryId: id }),
    response: mutableArray(looseStruct({ id: Finite, tag: String5, name: String5 }))
  }),
  wingetPreview: route({
    method: "POST",
    path: "/api/winget/preview",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ repositoryId: id, releaseId: id }),
    response: looseStruct({
      digest: String5,
      sourceSha: String5,
      files: mutableRecord(String5, String5)
    })
  }),
  wingetSubmit: route({
    method: "POST",
    path: "/api/winget/submit",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({ repositoryId: id, releaseId: id, digest: textSchema }),
    response: winGetSubmissionSchema
  }),
  repositoriesResolve: route({
    method: "POST",
    path: "/api/repositories/resolve",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ repository: textSchema }),
    response: repositoryView
  }),
  repositoriesPackageTags: route({
    method: "POST",
    path: "/api/repositories/package-tags",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({
      repositoryId: id,
      stream: streamNameSchema,
      apply: Boolean3,
      after: optional2(textSchema)
    }),
    response: packageTagPage
  }),
  repositoriesGates: route({
    method: "POST",
    path: "/api/repositories/gates",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ repositoryId: id, stream: streamNameSchema }),
    response: streamGates
  }),
  repositoriesGateSkip: route({
    method: "POST",
    path: "/api/repositories/gates/skip",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({
      ...gateChange,
      skip: optional2(Boolean3)
    }),
    response: streamGates
  }),
  repositoriesGateRestore: route({
    method: "POST",
    path: "/api/repositories/gates/restore",
    auth: "admin",
    idempotent: true,
    request: mutableStruct(gateChange),
    response: streamGates
  }),
  repositoriesDiscover: route({
    method: "POST",
    path: "/api/repositories/discover",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ repository: textSchema, repositoryId: optional2(id) }),
    response: repositoryView
  }),
  setupPreview: route({
    method: "POST",
    path: "/api/repositories/setup/preview",
    auth: "admin",
    idempotent: true,
    request: setupPreviewRequest,
    response: setupPlan
  }),
  setupApply: route({
    method: "POST",
    path: "/api/repositories/setup/apply",
    auth: "admin",
    idempotent: false,
    request: setupApplyRequest,
    response: setupApplyResponse
  }),
  hooksUpdate: route({
    method: "POST",
    path: "/api/hooks/update",
    deprecatedPath: "/api/releases/update-references",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({ repositoryId: id, releaseEventId: textSchema, preview: optional2(Boolean3) }),
    response: hookUpdateReply
  }),
  releasesSetTargets: route({
    method: "POST",
    path: "/api/releases/set-targets",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ preparationId: executionIdentifier }),
    response: mutableStruct({ repository: textSchema, head: optional2(shaSchema), merged: optional2(shaSchema), number: id })
  }),
  releasesStartSet: route({
    method: "POST",
    path: "/api/releases/start-set",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ preparationId: executionIdentifier, sourceSha: shaSchema }),
    response: mutableArray(executionView)
  }),
  releasesPlanSet: route({
    method: "POST",
    path: "/api/releases/plan-set",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ repositoryId: id, stream: streamNameSchema, plan: releaseSetRequest }),
    response: planReview
  }),
  releasesPrepareSet: route({
    method: "POST",
    path: "/api/releases/prepare-set",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({
      repositoryId: id,
      stream: streamNameSchema,
      plan: releaseSetRequest,
      sourceSha: shaSchema,
      planId: textSchema
    }),
    response: executionView
  }),
  releasesPlan: route({
    method: "POST",
    path: "/api/releases/plan",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({
      repositoryId: id,
      stream: streamNameSchema,
      version: versionInput,
      packages: optional2(mutableArray(textSchema)),
      force: optional2(Boolean3)
    }),
    response: planReview
  }),
  releasesPrepare: route({
    method: "POST",
    path: "/api/releases/prepare",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({
      repositoryId: id,
      stream: streamNameSchema,
      version: versionInput,
      packages: optional2(mutableArray(textSchema)),
      sourceSha: shaSchema,
      planId: textSchema,
      versionPrMerge: optional2(versionPrMergeSchema),
      start: optional2(Boolean3),
      force: optional2(Boolean3)
    }),
    response: executionView
  }),
  executionsGet: route({
    method: "POST",
    path: "/api/executions/get",
    auth: "admin",
    idempotent: true,
    request: executionRef,
    response: executionView
  }),
  executionsBinaries: route({
    method: "POST",
    path: "/api/executions/binaries",
    auth: "admin",
    idempotent: true,
    request: executionRef,
    response: binaryProgress
  }),
  executionsApprovalReadiness: route({
    method: "POST",
    path: "/api/executions/approval-readiness",
    auth: "admin",
    idempotent: true,
    request: executionRef,
    response: approvalReadiness
  }),
  executionsCancel: route({
    method: "POST",
    path: "/api/executions/cancel",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ ...executionRef.fields, scope: optional2(Literals(["release", "finish"])) }),
    response: executionView
  }),
  executionsPublish: route({
    method: "POST",
    path: "/api/executions/publish",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({
      ...executionRef.fields,
      sourceSha: refined(textSchema, (value) => approvalShaPattern.test(value), "Expected a lowercase commit SHA with 7 to 40 hexadecimal characters"),
      force: optional2(Boolean3),
      queue: optional2(Boolean3)
    }),
    response: executionView
  }),
  executionsBackfill: route({
    method: "POST",
    path: "/api/executions/backfill",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ ...executionRef.fields, operation: operationName }),
    response: executionView
  }),
  executionsRecover: route({
    method: "POST",
    path: "/api/executions/recover",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({
      ...executionRef.fields,
      recovery: Literals(recoveryActions),
      tagSnapshot: optional2(textSchema)
    }),
    response: executionView
  }),
  executionsRecoverySetupPreview: route({
    method: "POST",
    path: "/api/executions/recovery-setup/preview",
    auth: "admin",
    idempotent: true,
    request: executionRef,
    response: mutableStruct({ branch: textSchema, file: textSchema, head: shaSchema, ready: Boolean3 })
  }),
  executionsRecoverySetupApply: route({
    method: "POST",
    path: "/api/executions/recovery-setup/apply",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({
      ...executionRef.fields,
      head: shaSchema,
      delivery: Literals(["direct", "pull-request"])
    }),
    response: mutableStruct({
      url: textSchema,
      delivery: Literals(["direct", "pull-request"]),
      autoMerge: Boolean3
    })
  }),
  executionsChecks: route({
    method: "POST",
    path: "/api/executions/checks",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({ ...executionRef.fields, choice: Literals(checkChoices) }),
    response: executionView
  }),
  cliSessionsRevoke: route({
    method: "POST",
    path: "/api/cli-sessions/revoke",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ id: textSchema }),
    response: acknowledged
  }),
  cliSessionsRevokeAll: route({
    method: "POST",
    path: "/api/cli-sessions/revoke-all",
    auth: "admin",
    idempotent: true,
    request: none3,
    response: acknowledged
  }),
  authenticatorsOptions: route({
    method: "POST",
    path: "/api/authenticators/options",
    auth: "admin",
    idempotent: false,
    request: authenticatorChallengeRequest,
    response: securityChallenge
  }),
  authenticatorsVerify: route({
    method: "POST",
    path: "/api/authenticators/verify",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({ id: textSchema, response: Unknown2 }),
    response: securityProof
  }),
  authenticatorsRemove: route({
    method: "POST",
    path: "/api/authenticators/remove",
    auth: "elevated",
    idempotent: false,
    request: mutableStruct({ id: textSchema, proof }),
    response: looseStruct({ removed: Boolean3 })
  }),
  watchedPackagesAdd: route({
    method: "POST",
    path: "/api/watched-packages/add",
    auth: "admin",
    idempotent: true,
    request: watchInput,
    response: acknowledged
  }),
  watchedPackagesRemove: route({
    method: "POST",
    path: "/api/watched-packages/remove",
    auth: "admin",
    idempotent: true,
    request: watchInput,
    response: acknowledged
  }),
  notificationsSubscription: route({
    method: "POST",
    path: "/api/notifications/subscription",
    auth: "admin",
    idempotent: true,
    request: subscriptionInput,
    response: acknowledged
  }),
  notificationsSave: route({
    method: "POST",
    path: "/api/notifications/save",
    auth: "admin",
    idempotent: false,
    request: mutableStruct({ destination: destinationInput }),
    response: looseStruct({ id: String5 })
  }),
  notificationsRemove: route({
    method: "POST",
    path: "/api/notifications/remove",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({ id: textSchema }),
    response: acknowledged
  }),
  credentialsReplace: route({
    method: "POST",
    path: "/api/credentials/replace",
    auth: "elevated",
    idempotent: false,
    request: mutableStruct({
      alias: textSchema,
      value: textSchema,
      proof,
      expectedVersion: optional2(NullOr(Finite.check(isInt())))
    }),
    response: looseStruct({ version: Finite })
  }),
  credentialsReveal: route({
    method: "POST",
    path: "/api/credentials/reveal",
    auth: "elevated",
    idempotent: false,
    request: mutableStruct({ alias: textSchema, proof }),
    response: looseStruct({ value: String5, version: Finite })
  }),
  credentialsDeliverSecrets: route({
    method: "POST",
    path: "/api/credentials/deliver-secrets",
    auth: "elevated",
    idempotent: false,
    request: mutableStruct({ alias: textSchema, proof }),
    response: mutableArray(looseStruct({ id: String5, state: Literals(secretDeliveryStates) }))
  }),
  credentialsGrant: route({
    method: "POST",
    path: "/api/credentials/grant",
    auth: "elevated",
    idempotent: false,
    request: mutableStruct({ selection: mutableStruct({ ...GrantSelection.fields, repositoryId: id }), proof }),
    response: looseStruct({ granted: Boolean3 })
  }),
  grantsRevoke: route({
    method: "POST",
    path: "/api/grants/revoke",
    auth: "elevated",
    idempotent: false,
    request: mutableStruct({ grantId: textSchema, proof }),
    response: looseStruct({ revoked: Boolean3 })
  }),
  changes: route({
    method: "GET",
    path: "/api/v1/changes",
    auth: "admin",
    idempotent: true,
    request: mutableStruct({
      since: numberFromInput.check(isInt()).check(isGreaterThanOrEqualTo3(0)),
      repositoryId: optional2(numberFromInput.pipe(decodeTo2(id)))
    }),
    response: changesResponse
  }),
  adminReindex: route({
    method: "POST",
    path: "/api/v1/admin/reindex",
    auth: "elevated",
    idempotent: true,
    request: mutableStruct({ repositoryId: optional2(id), proof }),
    response: mutableStruct({ queued: Finite.check(isInt()).check(isGreaterThanOrEqualTo3(0)) })
  }),
  workflowToken: route({
    method: "POST",
    path: "/api/workflow/token",
    auth: "workflow-token",
    idempotent: false,
    request: mutableStruct({
      permissions: optional2(requestedPermissions),
      repository: optional2(refined(String5, validRepository, "Expected a repository in owner/name form")),
      purpose: optional2(Literals(tokenPurposes)),
      includeBotIdentity: optional2(Boolean3),
      identity: optional2(Boolean3),
      executionId: optional2(executionIdentifier)
    }),
    response: looseStruct({
      token: String5,
      bot: optional2(looseStruct({ login: String5, id: Finite, email: String5 }))
    })
  }),
  workflowStart: route({
    method: "POST",
    path: "/api/workflow/start",
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({
      stream: streamNameSchema,
      version: String5.check(isMinLength(1))
    }),
    response: executionView
  }),
  workflowBegin: route({
    method: "POST",
    path: "/api/workflow/begin",
    auth: "workflow",
    idempotent: true,
    request: Union2([
      mutableStruct({ executionId: executionIdentifier }),
      mutableStruct({
        stream: streamNameSchema,
        operation: optional2(operationName),
        version: optional2(textSchema)
      })
    ]),
    response: workflowBeginView
  }),
  workflowPrepared: route({
    method: "POST",
    path: "/api/workflow/prepared",
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({
      executionId: executionIdentifier,
      files: mutableArray(mutableStruct({ path: textSchema, content: textSchema }))
    }),
    response: Union2([preparationResultSchema, mutableStruct({ unchanged: Literal2(true) })])
  }),
  workflowReport: route({
    method: "POST",
    path: "/api/workflow/report",
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({
      executionId: executionIdentifier,
      publications: optional2(mutableArray(reportedPublicationSchema)),
      artifacts: optional2(mutableArray(reportedArtifactSchema))
    }),
    response: executionView
  }),
  workflowCredentials: route({
    method: "POST",
    path: publishRunnerPaths.credentials,
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({
      executionId: executionIdentifier,
      aliases: mutableArray(textSchema),
      purl: optional2(textSchema)
    }),
    response: mutableRecord(String5, String5)
  }),
  workflowTriage: route({
    method: "POST",
    path: "/api/workflow/triage",
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({}),
    response: mutableStruct({ key: NonEmptyString })
  }),
  workflowRefsPlan: route({
    method: "POST",
    path: "/api/workflow/refs-plan",
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({
      executionId: executionIdentifier,
      artifact: optional2(mutableStruct({ id, digest: textSchema })),
      files: optional2(mutableArray(mutableStruct({
        path: textSchema,
        before: String5,
        after: String5,
        encoding: optional2(Literal2("base64")),
        mode: optional2(Literals(gitFileModes))
      })))
    }),
    response: refPlanSchema
  }),
  workflowRefsComplete: route({
    method: "POST",
    path: "/api/workflow/refs-complete",
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({
      executionId: executionIdentifier,
      versionTag: optional2(mutableStruct({ name: textSchema, oid: shaSchema, commit: shaSchema }))
    }),
    response: refPlanSchema
  }),
  workflowPublishRelease: route({
    method: "POST",
    path: "/api/workflow/publish-release",
    deprecatedPath: "/api/workflow/release",
    auth: "workflow",
    idempotent: true,
    request: mutableStruct({ executionId: executionIdentifier }),
    response: executionView
  }),
  workflowPublishNext: route({
    method: "POST",
    path: publishRunnerPaths.next,
    auth: "workflow",
    idempotent: true,
    request: publishNextRequest,
    response: nextStep
  }),
  workflowPublishClaim: route({
    method: "POST",
    path: publishRunnerPaths.claim,
    auth: "workflow",
    idempotent: true,
    request: publishClaimRequest,
    response: claimStep
  }),
  workflowPublishReport: route({
    method: "POST",
    path: publishRunnerPaths.report,
    auth: "workflow",
    idempotent: true,
    request: publishReportRequest,
    response: reportStep
  })
};
function isRouteId(key) {
  return Object.hasOwn(routes, key);
}
var routeIds = Object.keys(routes).filter(isRouteId);

// packages/kernel/src/http/body.ts
class ResponseReadError extends TaggedError2("ResponseReadError") {
}

class BodyTooLarge extends TaggedError2("BodyTooLarge") {
}
var readFailure = (cause) => new ResponseReadError({ cause });
function cancelStream(cancel) {
  return tryPromise2(cancel).pipe(interruptible2, timeout2("1 second"), ignore2);
}
function readBody(response, read) {
  return acquireUseRelease2(try_3({ try: () => response.body?.getReader(), catch: readFailure }), read, (reader) => reader ? cancelStream(() => reader.cancel()).pipe(ensuring2(sync2(() => reader.releaseLock()))) : void_3);
}
function responseText(response, options = {}) {
  return readBody(response, (reader) => gen3(function* () {
    if (!reader)
      return "";
    const decoder = new TextDecoder;
    let text = "";
    let remaining = options.maxBytes ?? Infinity;
    for (;; ) {
      if (remaining <= 0)
        return text + decoder.decode();
      const chunk = yield* tryPromise2({ try: () => reader.read(), catch: readFailure });
      if (chunk.done)
        return text + decoder.decode();
      const bytes = remaining < chunk.value.byteLength ? chunk.value.subarray(0, remaining) : chunk.value;
      remaining -= bytes.byteLength;
      text += decoder.decode(bytes, { stream: true });
    }
  }));
}
function responseJson(response) {
  return responseText(response).pipe(flatMap3((text) => try_3({ try: () => JSON.parse(text), catch: readFailure })));
}

// packages/kernel/src/http/http-date.ts
var months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
var month = months.join("|");
var time = String.raw`(\d{2}):(\d{2}):(\d{2})`;
var imfFixdate = new RegExp(String.raw`^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), (\d{2}) (${month}) (\d{4}) ${time} GMT$`);
var rfc850Date = new RegExp(String.raw`^(?:Monday|Tuesday|Wednesday|Thursday|Friday|Saturday|Sunday), (\d{2})-(${month})-(\d{2}) ${time} GMT$`);
var asctimeDate = new RegExp(String.raw`^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun) (${month}) ([ \d]\d) ${time} (\d{4})$`);
var latest = 8640000000000000;
var fiftyYears = Date.UTC(2050, 0) - Date.UTC(2000, 0);
function instant(year, monthName, day, hour, minute, second) {
  const index = months.indexOf(monthName);
  const date = Number(day.trim());
  const at = Date.UTC(year, index, date, Number(hour), Number(minute), Number(second));
  const check = new Date(Date.UTC(year, index, date));
  if (check.getUTCFullYear() !== year || check.getUTCMonth() !== index || check.getUTCDate() !== date || Number(hour) > 23 || Number(minute) > 59 || Number(second) > 60)
    return;
  return at;
}
function parseHttpDate(value, now) {
  const imf = imfFixdate.exec(value);
  if (imf) {
    const [, day = "", name = "", year = "", hour = "", minute = "", second = ""] = imf;
    return instant(Number(year), name, day, hour, minute, second);
  }
  const rfc850 = rfc850Date.exec(value);
  if (rfc850) {
    const [, day = "", name = "", year = "", hour = "", minute = "", second = ""] = rfc850;
    const century = Math.floor(new Date(now).getUTCFullYear() / 100) * 100;
    const at = instant(century + Number(year), name, day, hour, minute, second);
    if (at === undefined || at <= now + fiftyYears)
      return at;
    return instant(century - 100 + Number(year), name, day, hour, minute, second);
  }
  const asctime = asctimeDate.exec(value);
  if (asctime) {
    const [, name = "", day = "", hour = "", minute = "", second = "", year = ""] = asctime;
    return instant(Number(year), name, day, hour, minute, second);
  }
  return;
}
function parseRetryAfter(value, now) {
  const field = value.trim();
  const at = /^\d+$/.test(field) ? now + Number(field) * 1000 : parseHttpDate(field, now);
  return at !== undefined && at <= latest ? at : undefined;
}

// packages/kernel/src/http/json-requests.ts
function isJson2(response) {
  return (response.headers.get("content-type") ?? "").split(";")[0]?.trim() === "application/json";
}
function bearerHeaders(token) {
  return { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
}

// packages/kernel/src/http/retry.ts
var TransientBackoff = Reference("beepboopbot/kernel/TransientBackoff", { defaultValue: () => (delay) => exponential(delay) });
function retryTransient(options) {
  return (effect) => gen3(function* () {
    const backoff = yield* TransientBackoff;
    return yield* effect.pipe(retry2({
      schedule: backoff(options.delay),
      times: Math.max(0, options.attempts - 1),
      while: options.while
    }));
  });
}

// packages/actions/src/protocol.ts
var modes = [
  "start",
  "begin",
  "prepared",
  "report",
  "credentials",
  "triage",
  "refs-plan",
  "refs-complete",
  "publish-release",
  "token"
];
var modeRoutes = {
  start: routes.workflowStart,
  begin: routes.workflowBegin,
  prepared: routes.workflowPrepared,
  report: routes.workflowReport,
  credentials: routes.workflowCredentials,
  triage: routes.workflowTriage,
  "refs-plan": routes.workflowRefsPlan,
  "refs-complete": routes.workflowRefsComplete,
  "publish-release": routes.workflowPublishRelease,
  token: routes.workflowToken
};

class ActionFailure extends TaggedError2("ActionFailure") {
}
function actionFailure(message) {
  return new ActionFailure({ message });
}
var fail10 = failWith(actionFailure);
var refuse = rejectWith(actionFailure);
var attempt = attemptWith(actionFailure);
var attemptAsync = awaitWith(actionFailure);
function parseMode(value) {
  const mode = modes.find((candidate) => candidate === value);
  return mode ? succeed2(mode) : refuse("Unknown Beepboop action mode");
}
function executionIdFrom(environment) {
  return environment.EXECUTION_ID || environment.BEEPBOOP_EXECUTION_ID || undefined;
}
function required(environment, name) {
  const value = environment[name];
  return value ? succeed2(value) : refuse(`${name} is required`);
}
function json(source) {
  return attempt(() => JSON.parse(source));
}
var permissionInput = /^permission-([a-z]+(?:-[a-z]+)*)$/;
var defaultTokenPermissions = {
  contents: "write",
  pull_requests: "write"
};
function tokenPurpose(value) {
  const purpose = tokenPurposes.find((candidate) => candidate === value);
  return purpose ? succeed2(purpose) : refuse(`Unknown token purpose ${value}`);
}
function permissionInputs(environment) {
  return gen(function* () {
    const inputs = yield* record2(yield* json(environment.INPUTS || "{}"));
    const separate = Object.entries(inputs).flatMap(([input, level]) => {
      const name = permissionInput.exec(input)?.[1];
      return name && level ? [[name.replaceAll("-", "_"), level]] : [];
    });
    if (separate.length && environment.PERMISSIONS) {
      return yield* refuse("Set either permissions or the permission-* inputs");
    }
    if (separate.length)
      return Object.fromEntries(separate);
    if (environment.PERMISSIONS)
      return yield* record2(yield* json(environment.PERMISSIONS));
    const { TOKEN_REPOSITORY, GITHUB_REPOSITORY } = environment;
    return TOKEN_REPOSITORY && TOKEN_REPOSITORY.toLowerCase() !== GITHUB_REPOSITORY?.toLowerCase() ? { contents: "read" } : defaultTokenPermissions;
  });
}
function publication2(value, now) {
  return gen(function* () {
    const entry = yield* record2(value);
    if (entry.outcome !== "rate-limited")
      return value;
    const field = yield* text(entry.retryAfter);
    const retryAfter = parseRetryAfter(field, now) ?? (/^\d+$/.test(field.trim()) ? Number.NaN : Date.parse(field));
    if (Number.isNaN(retryAfter))
      return yield* refuse("A rate-limited publication needs a Retry-After value");
    return { ...entry, retryAfter: new Date(retryAfter).toISOString() };
  });
}
function requestBody(mode, environment, now) {
  const executionId = executionIdFrom(environment);
  return gen(function* () {
    switch (mode) {
      case "start":
        return {
          stream: yield* required(environment, "STREAM"),
          version: yield* required(environment, "VERSION")
        };
      case "begin":
        return executionId ? { executionId } : {
          stream: environment.STREAM,
          ...environment.OPERATION ? { operation: environment.OPERATION } : {},
          ...environment.VERSION ? { version: environment.VERSION } : {}
        };
      case "prepared": {
        const path = yield* required(environment, "PREPARED_FILE");
        return yield* json(yield* attempt(() => readFileSync(path, "utf8")));
      }
      case "report": {
        const publications = yield* array2(yield* json(environment.PUBLICATIONS || "[]"));
        return {
          executionId,
          publications: yield* all(publications.map((entry) => publication2(entry, now))),
          artifacts: yield* array2(yield* json(environment.ARTIFACTS || "[]"))
        };
      }
      case "credentials":
        return {
          executionId,
          aliases: yield* all((yield* array2(yield* json(environment.ALIASES || "[]"))).map(text))
        };
      case "triage":
        return {};
      case "refs-plan": {
        if (environment.DISTRIBUTION_ARTIFACT_ID || environment.DISTRIBUTION_ARTIFACT_DIGEST) {
          const id = Number(yield* required(environment, "DISTRIBUTION_ARTIFACT_ID"));
          const digest = yield* required(environment, "DISTRIBUTION_ARTIFACT_DIGEST");
          if (!validDistributionArtifact(id, digest)) {
            return yield* refuse("Invalid distribution artifact ID or SHA-256 digest");
          }
          return { executionId, artifact: { id, digest } };
        }
        const paths = yield* all((yield* array2(yield* json(environment.DISTRIBUTION_PATHS || "[]"))).map(text));
        if (paths.length === 0)
          return { executionId };
        const root = yield* required(environment, "GITHUB_WORKSPACE");
        const files = yield* all(paths.map((path) => gen(function* () {
          if (!validDistributionPath(path))
            return yield* refuse("Invalid distribution path");
          const parts = path.split("/");
          for (let index = 1;index < parts.length; index++) {
            const directory = yield* attempt(() => lstatSync(join2(root, ...parts.slice(0, index))));
            if (!directory.isDirectory())
              return yield* refuse("Distribution directories must not be symlinks");
          }
          const status = yield* attempt(() => lstatSync(join2(root, path)));
          if (!status.isFile())
            return yield* refuse("Distribution paths must be regular files");
          const listed = spawnSync("git", ["ls-tree", "--name-only", "HEAD", "--", path], {
            cwd: root,
            encoding: "utf8"
          });
          if (listed.status !== 0)
            return yield* refuse("Could not read the reviewed source tree");
          let before = "";
          if (listed.stdout.trim()) {
            const original = spawnSync("git", ["show", `HEAD:${path}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
            if (original.status !== 0)
              return yield* refuse("Could not read the reviewed distribution file");
            before = original.stdout.toString("base64");
          }
          return {
            path,
            before,
            encoding: "base64",
            mode: gitFileModeOf(status.mode),
            after: yield* attempt(() => readFileSync(join2(root, path)).toString("base64"))
          };
        })));
        return { executionId, files };
      }
      case "refs-complete":
        return {
          executionId,
          ...environment.VERSION_TAG ? { versionTag: yield* decode2(refStateSchema, yield* json(environment.VERSION_TAG)) } : {}
        };
      case "publish-release":
        return { executionId };
      case "token":
        return {
          permissions: yield* permissionInputs(environment),
          ...environment.TOKEN_REPOSITORY ? { repository: environment.TOKEN_REPOSITORY } : {},
          ...environment.TOKEN_PURPOSE ? { purpose: yield* tokenPurpose(environment.TOKEN_PURPOSE) } : {},
          includeBotIdentity: true,
          ...executionId ? { executionId } : {}
        };
    }
  });
}
var failureEnvelope = looseStruct({
  error: optional2(String5),
  problem: optional2(looseStruct({ code: optional2(String5), reason: optional2(Unknown2) }))
});
function failureOf(response) {
  const prefix = `Beepboop request failed: HTTP ${response.status}`;
  if (!isJson2(response))
    return succeed5({ message: prefix, retryable: false });
  return responseJson(response).pipe(orElseSucceed2(() => {
    return;
  }), map5((body) => {
    const envelope = safeDecode(failureEnvelope, body);
    if (!envelope.success)
      return { message: prefix, retryable: false };
    const { error } = envelope.data;
    const code = envelope.data.problem?.code;
    return {
      message: `${prefix}${code ? ` ${code}` : ""}${error ? `: ${error}` : ""}`,
      retryable: code === "upstream",
      ...code === "upstream" && envelope.data.problem?.reason === "release-workflow-running" ? { waitingForRelease: true } : {}
    };
  }));
}
function retried(send, idempotent, attempts) {
  const once = gen3(function* () {
    const response = yield* send;
    if (response.ok) {
      if (!isJson2(response))
        return yield* fail10(`Beepboop answered HTTP ${response.status} without JSON`);
      return yield* responseJson(response).pipe(mapError3(({ cause }) => cause instanceof SyntaxError ? actionFailure(`Beepboop answered HTTP ${response.status} with invalid JSON`) : new ActionFailure({ message: errorMessage(cause), retryable: true })));
    }
    const failure = yield* failureOf(response);
    return yield* new ActionFailure(failure);
  });
  return once.pipe(retryTransient({
    attempts,
    delay: 1000,
    while: (error) => idempotent && error instanceof ActionFailure && error.retryable === true && !error.waitingForRelease
  }));
}
function exchange(route, send, attempts = 3) {
  const request = retried(send, route.idempotent, attempts);
  const response = route.path === modeRoutes.begin.path ? request.pipe(retry2({
    schedule: spaced("5 seconds").pipe(upTo({ times: 24, duration: "2 minutes" })),
    while: (error) => error instanceof ActionFailure && error.waitingForRelease === true
  }), mapError3((error) => error instanceof ActionFailure && error.waitingForRelease ? actionFailure("The release workflow is still running after two minutes. Re-run this job once it finishes.") : error)) : request;
  return response.pipe(flatMap3((body) => fromResult2(decode2(route.response, body)).pipe(map5((response) => ({ response, body })))));
}

// packages/github/src/origins.ts
var githubApiOrigin = "https://api.github.com";
var githubUploadsOrigin = "https://uploads.github.com";
var githubWebOrigin = "https://github.com";
var githubUserAgent = "beepboop";

// packages/github/src/events.ts
var workflowEventNames = [
  "branch_protection_rule",
  "check_run",
  "check_suite",
  "create",
  "delete",
  "deployment",
  "deployment_status",
  "discussion",
  "discussion_comment",
  "dynamic",
  "fork",
  "gollum",
  "image_version",
  "issue_comment",
  "issues",
  "label",
  "merge_group",
  "milestone",
  "page_build",
  "project",
  "project_card",
  "project_column",
  "public",
  "pull_request",
  "pull_request_review",
  "pull_request_review_comment",
  "pull_request_target",
  "push",
  "registry_package",
  "release",
  "repository_dispatch",
  "schedule",
  "status",
  "watch",
  "workflow_call",
  "workflow_dispatch",
  "workflow_run"
];
var workflowEventName = Literals(workflowEventNames);

// packages/github/src/run-values.ts
var unknownGitHubValue = String5.pipe(brand("UnknownGitHubValue"));
function knownOrUnknown(known) {
  return Union2([Literals(known), unknownGitHubValue]);
}
var githubRunStatuses = ["requested", "in_progress", "completed", "queued", "pending", "waiting"];
var githubRunStatus = knownOrUnknown(githubRunStatuses);
var githubRunConclusions = [
  "success",
  "failure",
  "neutral",
  "cancelled",
  "skipped",
  "timed_out",
  "action_required",
  "stale",
  "startup_failure"
];
var githubRunConclusion = knownOrUnknown(githubRunConclusions);
var githubWorkflowRunActions = ["requested", "in_progress", "completed"];
var githubWorkflowRunAction = knownOrUnknown(githubWorkflowRunActions);
var githubRunEvent = knownOrUnknown(workflowEventNames);

// packages/github/src/resources.ts
var identified = mutableStruct({ id: Finite });
var verification = mutableStruct({ verified: Boolean3 });
var appSchema = mutableStruct({ slug: textSchema });
var userSchema = mutableStruct({ login: String5, type: String5, id: countSchema });
var installationSchema = mutableStruct({
  id: countSchema,
  account: mutableStruct({ id: countSchema, login: textSchema }),
  suspended_at: NullOr(String5),
  permissions: optional2(Record(String5, String5))
});
var accessTokenSchema = mutableStruct({ token: textSchema, expires_at: optional2(String5) });
var repositorySchema = mutableStruct({
  id: countSchema,
  full_name: String5,
  owner: identified,
  default_branch: textSchema,
  private: Boolean3,
  allow_auto_merge: optional2(Boolean3),
  allow_squash_merge: optional2(Boolean3),
  allow_merge_commit: optional2(Boolean3),
  allow_rebase_merge: optional2(Boolean3)
});
var commitSchema = mutableStruct({ sha: shaSchema, commit: mutableStruct({ verification }) });
var gitObjectSchema = mutableStruct({ sha: shaSchema, type: String5 });
var gitRefSchema = mutableStruct({ object: gitObjectSchema });
var gitTagSchema = mutableStruct({
  object: gitObjectSchema,
  tag: String5,
  verification: optional2(verification)
});
var gitCommitSchema = mutableStruct({
  tree: mutableStruct({ sha: shaSchema }),
  parents: mutableArray(mutableStruct({ sha: shaSchema })),
  verification
});
var createdSchema = mutableStruct({ sha: shaSchema });
var repositoryNodeSchema = mutableStruct({ node_id: textSchema });
var gitCommitMessageSchema = mutableStruct({
  message: String5,
  tree: mutableStruct({ sha: shaSchema }),
  parents: mutableArray(mutableStruct({ sha: shaSchema }))
});
var createdTagSchema = mutableStruct({
  sha: shaSchema,
  verification: mutableStruct({ verified: Boolean3, reason: optional2(String5) })
});
var treeSchema = mutableStruct({
  truncated: Boolean3,
  tree: mutableArray(mutableStruct({ path: textSchema, type: textSchema, mode: textSchema }))
});
var blobTreeSchema = mutableStruct({
  truncated: Boolean3,
  tree: mutableArray(mutableStruct({ path: textSchema, type: textSchema, mode: textSchema, sha: textSchema }))
});
var githubContentEncodings = ["base64", "none"];
var contentSchema = mutableStruct({
  encoding: Literals(githubContentEncodings),
  content: String5,
  size: Finite
});
var namedSchema = mutableStruct({ name: textSchema });
var matchingRefSchema = mutableStruct({ ref: textSchema });
var ruleSchema = mutableStruct({ type: String5 });
var comparisonSchema = mutableStruct({
  status: String5,
  ahead_by: Finite,
  merge_base_commit: mutableStruct({ sha: shaSchema }),
  commits: mutableArray(mutableStruct({ sha: shaSchema, author: NullOr(identified), commit: mutableStruct({ verification }) })),
  files: mutableArray(mutableStruct({ filename: String5 }))
});
var pullSchema = mutableStruct({
  number: countSchema,
  node_id: textSchema,
  html_url: textSchema,
  state: Literals(["open", "closed"]),
  merged: optional2(Boolean3),
  merged_by: optional2(NullOr(mutableStruct({ id: countSchema }))),
  merged_at: NullOr(String5),
  title: String5,
  body: NullOr(String5),
  assignees: optional2(NullOr(mutableArray(mutableStruct({ login: String5 })))),
  requested_reviewers: optional2(NullOr(mutableArray(mutableStruct({ login: String5 })))),
  head: mutableStruct({ ref: String5, sha: shaSchema, repo: identified }),
  auto_merge: optional2(NullOr(mutableStruct({ enabled_by: NullOr(mutableStruct({ login: String5 })) }))),
  base: mutableStruct({ ref: textSchema, repo: mutableStruct({ id: Finite, default_branch: textSchema }) }),
  labels: optional2(NullOr(mutableArray(mutableStruct({ name: String5 }))))
});
var issueEventSchema = mutableStruct({ event: String5, commit_id: NullOr(String5) });
var workflowRunSchema = mutableStruct({
  id: countSchema,
  check_suite_id: optional2(NullOr(countSchema)),
  workflow_id: optional2(countSchema),
  name: optional2(NullOr(String5)),
  created_at: optional2(DateTimeUtcFromString),
  repository: identified,
  head_repository: optional2(NullOr(identified)),
  display_title: textSchema,
  path: textSchema,
  event: githubRunEvent,
  status: NullOr(githubRunStatus),
  conclusion: NullOr(githubRunConclusion),
  head_sha: shaSchema,
  head_branch: NullOr(String5),
  run_attempt: countSchema
});
var workflowRunsSchema = mutableStruct({ workflow_runs: mutableArray(workflowRunSchema) });
var workflowJobsSchema = mutableStruct({
  total_count: Finite.check(isInt()).check(isGreaterThanOrEqualTo3(0)),
  jobs: mutableArray(mutableStruct({
    name: String5,
    status: githubRunStatus,
    conclusion: NullOr(githubRunConclusion),
    started_at: optional2(NullOr(String5)),
    completed_at: optional2(NullOr(String5)),
    runner_id: optional2(NullOr(Finite)),
    steps: optional2(NullOr(mutableArray(Unknown2)))
  }))
});
var dispatchSchema = NullOr(mutableStruct({ workflow_run_id: optional2(countSchema) }));
var githubReleaseAssetStates = ["uploaded", "open", "starter"];
var releaseAssetSchema = mutableStruct({
  digest: optional2(NullOr(String5)),
  id: countSchema,
  name: textSchema,
  state: Literals(githubReleaseAssetStates),
  content_type: textSchema
});
var uploadedReleaseAssetSchema = mutableStruct({
  id: Finite.check(isInt()),
  name: String5,
  label: NullOr(String5),
  digest: NullOr(String5),
  size: Finite.check(isInt()).check(isGreaterThanOrEqualTo3(0)),
  state: Literals(githubReleaseAssetStates)
});
var draftReleaseUploadSchema = mutableStruct({
  id: Finite.check(isInt()),
  draft: Boolean3,
  tag_name: String5,
  upload_url: String5
});
var releaseSchema = mutableStruct({
  immutable: optional2(Boolean3),
  id: countSchema,
  tag_name: String5,
  target_commitish: String5,
  draft: Boolean3,
  prerelease: Boolean3,
  html_url: String5,
  author: identified,
  assets: mutableArray(releaseAssetSchema)
});
var releaseNotesSchema = mutableStruct({ body: String5 });
var artifactSchema = mutableStruct({
  workflow_run: identified,
  expired: Boolean3,
  name: String5,
  digest: optional2(NullOr(String5)),
  expires_at: NullOr(String5)
});
var checkRunsSchema = mutableStruct({
  total_count: Finite,
  check_runs: mutableArray(mutableStruct({
    id: optional2(countSchema),
    head_sha: optional2(shaSchema),
    check_suite: optional2(NullOr(mutableStruct({ id: countSchema }))),
    name: String5,
    status: githubRunStatus,
    conclusion: NullOr(githubRunConclusion)
  }))
});
var githubCombinedCommitStatusStates = ["error", "failure", "pending", "success"];
var commitStatusSchema = mutableStruct({
  state: Literals(githubCombinedCommitStatusStates),
  total_count: Finite
});
// node_modules/@kjanat/effect-octokit/dist/diagnostic-6ce4a4ae.mjs
function safeDiagnostic(error) {
  return {
    _tag: error._tag,
    status: error.status,
    requestId: error.headers?.["x-github-request-id"]
  };
}

// node_modules/@kjanat/effect-octokit/dist/model-ff92985c.mjs
var GitHubError = class extends TaggedError2("GitHubError") {
  get kind() {
    if (this.status === 403 || this.status === 429) {
      if (this.headers?.["x-ratelimit-remaining"] === "0")
        return "PrimaryRateLimit";
      return this.isRetryable ? "SecondaryRateLimit" : "PermissionDenied";
    }
    if (this.status !== undefined)
      return "Http";
    return this.isRetryable ? "Transport" : "Other";
  }
  get isRetryable() {
    return this.retryable === true;
  }
  get retryAfterMs() {
    return this.retryDelayMs(1);
  }
  retryDelayMs(attempt) {
    if (!this.isRetryable)
      return;
    const fallback = this.status === 403 || this.status === 429 ? 60000 : 1000;
    return this.serverDelayMs ?? fallback * 2 ** (attempt - 1);
  }
  toWorkflowFailure(attempt = 1) {
    return {
      ...safeDiagnostic(this),
      kind: this.kind,
      isRetryable: this.isRetryable,
      retryAfterMs: this.retryDelayMs(attempt)
    };
  }
  [Symbol.for("nodejs.util.inspect.custom")]() {
    return safeDiagnostic(this);
  }
  toJSON() {
    return safeDiagnostic(this);
  }
};
// node_modules/effect/dist/http/HttpBody.js
var TypeId29 = "~effect/http/HttpBody";
var isHttpBody = (u) => hasProperty2(u, TypeId29);
class Proto11 {
  [TypeId29];
  constructor() {
    this[TypeId29] = TypeId29;
  }
  [NodeInspectSymbol]() {
    return this.toJSON();
  }
  toString() {
    return format(this, {
      ignoreToString: true
    });
  }
}

class Empty2 extends Proto11 {
  _tag = "Empty";
  toJSON() {
    return {
      _id: "effect/HttpBody",
      _tag: "Empty"
    };
  }
}
var empty9 = /* @__PURE__ */ new Empty2;

class Raw extends Proto11 {
  _tag = "Raw";
  body;
  contentType;
  contentLength;
  constructor(body, contentType, contentLength) {
    super();
    this.body = body;
    this.contentType = contentType;
    this.contentLength = contentLength;
  }
  toJSON() {
    return {
      _id: "effect/HttpBody",
      _tag: "Raw",
      body: this.body,
      contentType: this.contentType,
      contentLength: this.contentLength
    };
  }
}
var raw = (body, options) => new Raw(body, options?.contentType, options?.contentLength);

class Uint8Array3 extends Proto11 {
  _tag = "Uint8Array";
  contentType;
  contentLength;
  text;
  _body;
  constructor(body, contentType, contentLength, text) {
    super();
    this._body = body;
    this.text = text;
    this.contentType = contentType;
    this.contentLength = contentLength;
  }
  get body() {
    return this._body ??= encodeText(this.text);
  }
  toJSON() {
    const toString = this.contentType.startsWith("text/") || this.contentType.endsWith("json");
    return {
      _id: "effect/HttpBody",
      _tag: "Uint8Array",
      body: toString ? new TextDecoder().decode(this.body) : `Uint8Array(${this.body.length})`,
      contentType: this.contentType,
      contentLength: this.contentLength
    };
  }
}
var uint8Array = (body, contentType) => new Uint8Array3(body, contentType ?? "application/octet-stream", body.length);
var encoder3 = /* @__PURE__ */ new TextEncoder;
var buffer2 = globalThis.Buffer;
var encodeText = buffer2 !== undefined ? (body) => buffer2.from(body, "utf8") : (body) => encoder3.encode(body);
var text2 = (body, contentType) => {
  if (typeof body !== "string") {
    body = body === undefined ? "" : String(body);
  }
  if (buffer2 !== undefined) {
    return new Uint8Array3(undefined, contentType ?? "text/plain", buffer2.byteLength(body, "utf8"), body);
  }
  const bytes = encoder3.encode(body);
  return new Uint8Array3(bytes, contentType ?? "text/plain", bytes.length, body);
};
var jsonUnsafe = (body, contentType) => text2(JSON.stringify(body), contentType ?? "application/json");

// node_modules/effect/dist/http/internal/clientPath.js
var CurrentClientPath = /* @__PURE__ */ Reference("effect/http/internal/clientPath/CurrentClientPath", {
  defaultValue: () => {
    return;
  }
});
var currentClientPath = () => get(globalThis[currentFiberTypeId]?.context ?? empty(), CurrentClientPath);
var redactClientPath = (url, path) => {
  if (path.redacted === undefined)
    return url;
  const head = stripSearchAndHash(url);
  const origin = /^[a-z][a-z\d+.-]*:\/\/[^/]*/i.exec(head)?.[0] ?? "";
  const pathname = head.slice(origin.length);
  if (pathname === path.redacted)
    return url;
  const tail = url.slice(head.length);
  return origin + (pathname === path.sent ? path.redacted : "/REDACTED") + tail;
};
var urlTemplate = (url, path) => path?.template !== undefined && stripSearchAndHash(url).endsWith(path.path) ? path.template : undefined;
var withoutTemplate = (path) => path?.template === undefined ? path : {
  sent: path.sent,
  redacted: path.redacted
};

// node_modules/effect/dist/http/HttpClientError.js
var TypeId30 = "~effect/http/HttpClientError";
var isHttpClientError = (u) => hasProperty2(u, TypeId30);

class HttpClientError extends (/* @__PURE__ */ TaggedError2("HttpClientError")) {
  constructor(props) {
    if ("cause" in props.reason) {
      super({
        ...props,
        cause: props.reason.cause
      });
    } else {
      super(props);
    }
  }
  [TypeId30] = TypeId30;
  get request() {
    return this.reason.request;
  }
  get response() {
    return "response" in this.reason ? this.reason.response : undefined;
  }
  get message() {
    return this.reason.message;
  }
  toJSON() {
    const json = super.toJSON();
    if (this.reason._tag === "InvalidUrlError")
      delete json.cause;
    return json;
  }
}
var formatReason = (tag) => tag.endsWith("Error") ? tag.slice(0, -5) : tag;
var formatMessage = (reason, description, info) => description ? `${reason}: ${description} (${info})` : `${reason} error (${info})`;
var responseRedactedNames = /* @__PURE__ */ new WeakMap;
var responseRedactedPaths = /* @__PURE__ */ new WeakMap;
var redactedUrls = /* @__PURE__ */ new WeakMap;
var addRedactedNames = (reason, names, paths) => {
  let url = redactedUrls.get(reason);
  if (url === undefined)
    return;
  if (names !== undefined)
    url = redactUrl(url, names);
  for (const path of paths ?? [])
    url = redactClientPath(url, path);
  redactedUrls.set(reason, url);
};
var addResponseRedactedNames = (response, names, path) => {
  const existing = responseRedactedNames.get(response);
  responseRedactedNames.set(response, existing === undefined ? names : [...existing, ...names]);
  if (path?.redacted !== undefined) {
    responseRedactedPaths.set(response, [...responseRedactedPaths.get(response) ?? [], path]);
  }
};
var addFailureRedactedNames = (cause, names, path) => {
  for (const reason of cause.reasons) {
    if (isFailReason2(reason) && isHttpClientError(reason.error)) {
      addRedactedNames(reason.error.reason, names, path && [path]);
    }
  }
};
var ReasonError = (tag) => {

  class Base extends TaggedError2(tag) {
    constructor(props) {
      super(props);
      const url = redactUrl(props.request.url);
      const path = currentClientPath();
      redactedUrls.set(this, path === undefined ? url : redactClientPath(url, path));
      if (props.response !== undefined) {
        addRedactedNames(this, responseRedactedNames.get(props.response), responseRedactedPaths.get(props.response));
      }
    }
  }
  return Base;
};
var redactedUrl = (reason) => redactUrl(redactedUrls.get(reason) ?? reason.request.url);
var formatMethodAndUrl = (reason) => `${reason.request.method} ${redactedUrl(reason)}`;
var reasonToJSON = (reason, json) => ({
  ...json,
  request: {
    _id: "HttpClientRequest",
    method: reason.request.method,
    url: redactedUrl(reason)
  },
  ..."response" in reason ? {
    response: {
      _id: "HttpClientResponse",
      status: reason.response.status
    }
  } : undefined
});

class TransportError extends (/* @__PURE__ */ ReasonError("TransportError")) {
  get methodAndUrl() {
    return formatMethodAndUrl(this);
  }
  get message() {
    return formatMessage(formatReason(this._tag), this.description, this.methodAndUrl);
  }
  toJSON() {
    return reasonToJSON(this, super.toJSON());
  }
}

class EncodeError extends (/* @__PURE__ */ ReasonError("EncodeError")) {
  get methodAndUrl() {
    return formatMethodAndUrl(this);
  }
  get message() {
    return formatMessage(formatReason(this._tag), this.description, this.methodAndUrl);
  }
  toJSON() {
    return reasonToJSON(this, super.toJSON());
  }
}

class InvalidUrlError extends (/* @__PURE__ */ ReasonError("InvalidUrlError")) {
  get methodAndUrl() {
    return formatMethodAndUrl(this);
  }
  get message() {
    return formatMessage(formatReason(this._tag), this.description, this.methodAndUrl);
  }
  toJSON() {
    const {
      cause: _,
      ...rest
    } = reasonToJSON(this, super.toJSON());
    return rest;
  }
}

class StatusCodeError extends (/* @__PURE__ */ ReasonError("StatusCodeError")) {
  get methodAndUrl() {
    return formatMethodAndUrl(this);
  }
  get message() {
    const info = `${this.response.status} ${this.methodAndUrl}`;
    return formatMessage(formatReason(this._tag), this.description, info);
  }
  toJSON() {
    return reasonToJSON(this, super.toJSON());
  }
}

class DecodeError extends (/* @__PURE__ */ ReasonError("DecodeError")) {
  get methodAndUrl() {
    return formatMethodAndUrl(this);
  }
  get message() {
    const info = `${this.response.status} ${this.methodAndUrl}`;
    return formatMessage(formatReason(this._tag), this.description, info);
  }
  toJSON() {
    return reasonToJSON(this, super.toJSON());
  }
}

class EmptyBodyError extends (/* @__PURE__ */ ReasonError("EmptyBodyError")) {
  get methodAndUrl() {
    return formatMethodAndUrl(this);
  }
  get message() {
    const info = `${this.response.status} ${this.methodAndUrl}`;
    return formatMessage(formatReason(this._tag), this.description, info);
  }
  toJSON() {
    return reasonToJSON(this, super.toJSON());
  }
}

// node_modules/effect/dist/http/HttpMethod.js
var all4 = /* @__PURE__ */ new Set(["GET", "POST", "PUT", "DELETE", "PATCH", "HEAD", "OPTIONS", "TRACE", "QUERY"]);
var allShort = [["GET", "get"], ["POST", "post"], ["PUT", "put"], ["DELETE", "del"], ["PATCH", "patch"], ["HEAD", "head"], ["OPTIONS", "options"], ["TRACE", "trace"], ["QUERY", "query"]];
var isHttpMethod = (u) => all4.has(u);

// node_modules/effect/dist/http/internal/httpBody.js
var updateHeaders = (headers, body) => {
  if (body._tag === "Empty" || body._tag === "FormData") {
    return remove2(remove2(headers, "content-type"), "content-length");
  }
  headers = body.contentType === undefined ? remove2(headers, "content-type") : set2(headers, "content-type", body.contentType);
  return updateContentLength(headers, body);
};
var updateContentLength = (headers, body) => {
  const contentLength = body._tag === "Empty" || body._tag === "FormData" ? undefined : body.contentLength;
  return contentLength === undefined ? remove2(headers, "content-length") : set2(headers, "content-length", contentLength.toString());
};

// node_modules/effect/dist/http/Url.js
class UrlError extends (/* @__PURE__ */ TaggedError2("UrlError")) {
}
var make24 = (url, params, hash) => try_({
  try: () => {
    const urlInstance = new URL(url, baseUrl());
    for (let i = 0;i < params.params.length; i++) {
      const [key, value] = params.params[i];
      if (value !== undefined) {
        urlInstance.searchParams.append(key, unwrap(value));
      }
    }
    if (hash !== undefined) {
      urlInstance.hash = hash;
    }
    return urlInstance;
  },
  catch: (cause) => new UrlError({
    cause
  })
});
var baseUrl = () => {
  if ("location" in globalThis && globalThis.location !== undefined && globalThis.location.origin !== undefined && globalThis.location.pathname !== undefined) {
    const base = location.origin + location.pathname;
    try {
      return new URL(base).href;
    } catch {
      return;
    }
  }
  return;
};
var fromString = (url, base) => try_({
  try: () => new URL(url, base),
  catch: () => new IllegalArgumentError2(`Invalid URL: "${url}"${base !== undefined ? ` with base "${base}"` : ""}`)
});

// node_modules/effect/dist/http/HttpClientRequest.js
var TypeId31 = "~effect/http/HttpClientRequest";
var Proto12 = {
  [TypeId31]: TypeId31,
  ...BaseProto,
  toJSON() {
    return {
      _id: "HttpClientRequest",
      method: this.method,
      url: redactUrl(this.url),
      urlParams: this.urlParams,
      hash: this.hash,
      headers: redact(this.headers),
      body: this.body.toJSON()
    };
  },
  pipe() {
    return pipeArguments(this, arguments);
  }
};
function makeWith2(method, url, urlParams, hash, headers, body) {
  const self = Object.create(Proto12);
  self.method = method;
  self.url = url;
  self.urlParams = urlParams;
  self.hash = hash;
  self.headers = headers;
  self.body = body;
  return self;
}
var empty10 = /* @__PURE__ */ makeWith2("GET", "", empty6, /* @__PURE__ */ none2(), empty5, empty9);
var make25 = (method) => (url, options) => modify2(empty10, {
  method,
  url,
  ...options ?? undefined
});
var modify2 = /* @__PURE__ */ dual(2, (self, options) => {
  let result = self;
  if (options.method) {
    result = setMethod(result, options.method);
  }
  if (options.url) {
    result = setUrl(result, options.url);
  }
  if (options.headers) {
    result = setHeaders(result, options.headers);
  }
  if (options.urlParams) {
    result = setUrlParams(result, options.urlParams);
  }
  if (options.hash) {
    result = setHash(result, options.hash);
  }
  if (options.body) {
    result = setBody(result, options.body);
  }
  if (options.accept) {
    result = accept(result, options.accept);
  }
  if (options.acceptJson) {
    result = acceptJson(result);
  }
  return result;
});
var setMethod = /* @__PURE__ */ dual(2, (self, method) => makeWith2(method, self.url, self.urlParams, self.hash, self.headers, self.body));
var setHeader = /* @__PURE__ */ dual(3, (self, key, value) => makeWith2(self.method, self.url, self.urlParams, self.hash, set2(self.headers, key, value), self.body));
var setHeaders = /* @__PURE__ */ dual(2, (self, input) => makeWith2(self.method, self.url, self.urlParams, self.hash, setAll(self.headers, input), self.body));
var updateHeaders2 = /* @__PURE__ */ dual(2, (self, f) => makeWith2(self.method, self.url, self.urlParams, self.hash, f(self.headers), self.body));
var removeHeader = /* @__PURE__ */ dual(2, (self, key) => updateHeaders2(self, remove2(key)));
var bearerToken = /* @__PURE__ */ dual(2, (self, token) => setHeader(self, "Authorization", `Bearer ${stringOrRedacted(token)}`));
var accept = /* @__PURE__ */ dual(2, (self, mediaType) => setHeader(self, "Accept", mediaType));
var acceptJson = /* @__PURE__ */ accept("application/json");
var setUrl = /* @__PURE__ */ dual(2, (self, url) => {
  if (typeof url === "string") {
    return makeWith2(self.method, url, self.urlParams, self.hash, self.headers, self.body);
  }
  const clone = new URL(url.toString());
  const urlParams = fromInput2(clone.searchParams);
  const hash = fromNullishOr(clone.hash === "" ? undefined : clone.hash.slice(1));
  clone.search = "";
  clone.hash = "";
  return makeWith2(self.method, clone.toString(), urlParams, hash, self.headers, self.body);
});
var setUrlParams = /* @__PURE__ */ dual(2, (self, input) => makeWith2(self.method, self.url, setAll2(self.urlParams, input), self.hash, self.headers, self.body));
var setHash = /* @__PURE__ */ dual(2, (self, hash) => makeWith2(self.method, self.url, self.urlParams, some2(hash), self.headers, self.body));
var setBody = /* @__PURE__ */ dual(2, (self, body) => {
  return makeWith2(self.method, self.url, self.urlParams, self.hash, updateHeaders(self.headers, body), body);
});
function toUrl(self) {
  const r = make24(self.url, self.urlParams, getOrUndefined(self.hash));
  if (isSuccess2(r)) {
    return some2(r.success);
  }
  return none2();
}

// node_modules/effect/dist/http/HttpIncomingMessage.js
var TypeId32 = "~effect/http/HttpIncomingMessage";
var inspect = (self, that) => {
  return {
    ...that,
    headers: redact(self.headers),
    remoteAddress: self.remoteAddress
  };
};

// node_modules/effect/dist/http/internal/webResponse.js
var WebSourceSymbol = "~effect/http/HttpClientResponse/WebSource";
var getWebSource = (self) => self[WebSourceSymbol]?.();

// node_modules/effect/dist/http/HttpClientResponse.js
var TypeId33 = "~effect/http/HttpClientResponse";
var fromWeb = (request, source) => new WebHttpClientResponse(request, source);
class WebHttpClientResponse extends Class2 {
  [TypeId32];
  [TypeId33];
  request;
  source;
  constructor(request, source) {
    super();
    this.request = request;
    this.source = source;
    this[TypeId32] = TypeId32;
    this[TypeId33] = TypeId33;
  }
  toJSON() {
    return inspect(this, {
      _id: "HttpClientResponse",
      request: this.request.toJSON(),
      status: this.status
    });
  }
  get status() {
    return this.source.status;
  }
  get url() {
    if (this.source.url)
      return this.source.url.split("#")[0];
    const url = toUrl(this.request);
    if (isNone2(url))
      return "";
    url.value.hash = "";
    return url.value.href;
  }
  cachedHeaders;
  get headers() {
    return this.cachedHeaders ??= fromInput(this.source.headers);
  }
  cachedCookies;
  get cookies() {
    if (this.cachedCookies) {
      return this.cachedCookies;
    }
    return this.cachedCookies = fromSetCookie(this.source.headers.getSetCookie?.() ?? []);
  }
  get remoteAddress() {
    return none2();
  }
  [WebSourceSymbol]() {
    return this.source;
  }
  get stream() {
    return this.source.body ? fromReadableStream2({
      evaluate: () => this.source.body,
      onError: (cause) => new HttpClientError({
        reason: new DecodeError({
          request: this.request,
          response: this,
          cause
        })
      })
    }) : fail9(new HttpClientError({
      reason: new EmptyBodyError({
        request: this.request,
        response: this,
        description: "can not create stream from empty body"
      })
    }));
  }
  get json() {
    return flatMap3(this.text, (text) => try_3({
      try: () => text === "" ? null : JSON.parse(text),
      catch: (cause) => new HttpClientError({
        reason: new DecodeError({
          request: this.request,
          response: this,
          cause
        })
      })
    }));
  }
  textBody;
  get text() {
    return this.textBody ??= map5(this.arrayBuffer, (_) => new TextDecoder().decode(_));
  }
  get urlParamsBody() {
    return flatMap3(this.arrayBuffer, (bytes) => try_3({
      try: () => fromInput2(fromBody(bytes)),
      catch: (cause) => new HttpClientError({
        reason: new DecodeError({
          request: this.request,
          response: this,
          cause
        })
      })
    }));
  }
  formDataBody;
  get formData() {
    return this.formDataBody ??= tryPromise2({
      try: () => this.source.formData(),
      catch: (cause) => new HttpClientError({
        reason: new DecodeError({
          request: this.request,
          response: this,
          cause
        })
      })
    }).pipe(cached2, runSync2);
  }
  arrayBufferBody;
  get arrayBuffer() {
    if (this.arrayBufferBody) {
      return this.arrayBufferBody;
    }
    this.arrayBufferBody = tryPromise2({
      try: () => this.source.arrayBuffer(),
      catch: (cause) => new HttpClientError({
        reason: new DecodeError({
          request: this.request,
          response: this,
          cause
        })
      })
    }).pipe(cached2, runSync2);
    return this.arrayBufferBody;
  }
  get upgrade() {
    return fail6(new HttpClientError({
      reason: new StatusCodeError({
        request: this.request,
        response: this,
        description: "fetch cannot hand over the connection of an HTTP upgrade"
      })
    }));
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
}

// node_modules/effect/dist/http/HttpTraceContext.js
var toHeaders = (span) => fromRecordUnsafe({
  b3: `${span.traceId}-${span.spanId}-${span.sampled ? "1" : "0"}${match(span.parent, {
    onNone: () => "",
    onSome: (parent) => `-${parent.spanId}`
  })}`,
  traceparent: `00-${span.traceId.padStart(32, "0")}-${span.spanId}-${span.sampled ? "01" : "00"}`
});

// node_modules/effect/dist/http/internal/tracing.js
var defaultPorts = {
  "http:": 80,
  "https:": 443,
  "ws:": 80,
  "wss:": 443
};
var addUrlAttributes = (span, url, redactedNames, path) => {
  const redactPath = (url) => path === undefined ? url : redactClientPath(url, path);
  const query = redactUrl(url.search, redactedNames).slice(1);
  span.attribute("url.full", redactPath(redactUrl(url.href, redactedNames)));
  span.attribute("url.path", redactPath(url.pathname));
  if (query !== "") {
    span.attribute("url.query", query);
  }
  span.attribute("url.scheme", url.protocol.slice(0, -1));
  if (url.hostname !== "") {
    span.attribute("server.address", url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname);
    const port = url.port === "" ? defaultPorts[url.protocol] : Number(url.port);
    if (port !== undefined) {
      span.attribute("server.port", port);
    }
  }
};
var redactedNames = (urlParams, redactedNames) => {
  const keys = urlParams.params.filter(([, value]) => typeof value !== "string").map(([key]) => key);
  return keys.length === 0 ? redactedNames : [...redactedNames, ...new URLSearchParams(keys.map((key) => [key, ""])).keys()];
};
var addHeaderAttributes = (span, phase, headers, filter, redactedNames) => {
  for (const name in headers) {
    if (!filter(name, phase))
      continue;
    span.attribute(`http.${phase}.header.${name}`, isRedactedName(name, redactedNames) ? "<redacted>" : headers[name]);
  }
};

// node_modules/effect/dist/http/HttpClient.js
var TypeId34 = "~effect/http/HttpClient";
var isHttpClient = (u) => hasProperty2(u, TypeId34);
var HttpClient = /* @__PURE__ */ Service("effect/HttpClient");
var transformResponse = /* @__PURE__ */ dual(2, (self, f) => makeWith3((request) => f(self.postprocess(request)), self.preprocess));
var makeWith3 = (postprocess, preprocess) => {
  const self = Object.create(Proto13);
  self.preprocess = preprocess;
  self.postprocess = postprocess;
  self.execute = function(request) {
    return postprocess(preprocess(request));
  };
  return self;
};
var Proto13 = {
  [TypeId34]: TypeId34,
  pipe() {
    return pipeArguments(this, arguments);
  },
  ...BaseProto,
  toJSON() {
    return {
      _id: "effect/HttpClient"
    };
  },
  .../* @__PURE__ */ Object.fromEntries(/* @__PURE__ */ allShort.map(([fullMethod, method]) => [method, function(url, options) {
    return this.execute(make25(fullMethod)(url, options));
  }]))
};
var make26 = (f) => makeWith3((effect) => flatMap3(effect, (request) => withFiber2((fiber) => {
  const scope = fiber.getRef(RequestScope);
  const controller = new AbortController;
  const urlParamsRedactedNames = fiber.getRef(CurrentRedactedNames2);
  const redactedPath = fiber.getRef(CurrentClientPath);
  const urlResult = make24(request.url, request.urlParams, getOrUndefined(request.hash));
  if (isFailure2(urlResult)) {
    const cause = fail4(new HttpClientError({
      reason: new InvalidUrlError({
        request,
        cause: urlResult.failure
      })
    }));
    addFailureRedactedNames(cause, urlParamsRedactedNames, redactedPath);
    return failCause3(cause);
  }
  const url = urlResult.success;
  const send = (request) => scope === undefined ? f(request, url, controller.signal, fiber) : flatMap3(addFinalizer2(scope, sync2(() => controller.abort())), () => f(request, url, controller.signal, fiber));
  const exchange = (request, onResponse) => uninterruptibleMask2((restore) => matchCauseEffect2(restore(send(request)), {
    onSuccess: (response) => {
      response = trackResponse(response, controller, scope !== undefined, urlParamsRedactedNames, redactedPath);
      onResponse?.(response);
      return succeed5(response);
    },
    onFailure: (cause) => {
      if (hasInterrupts2(cause)) {
        controller.abort();
      }
      addFailureRedactedNames(cause, urlParamsRedactedNames, redactedPath);
      return failCause3(cause);
    }
  }));
  const tracerDisabled = !fiber.getRef(TracerEnabled2) || fiber.getRef(DisablePropagation) || fiber.getRef(TracerDisabledWhen)(request);
  if (tracerDisabled) {
    return exchange(request);
  }
  const template = urlTemplate(request.url, redactedPath);
  return useSpan2(fiber.getRef(SpanNameGenerator)(request, {
    template
  }), {
    kind: "client"
  }, (span) => {
    span.attribute("http.request.method", request.method);
    if (template !== undefined) {
      span.attribute("url.template", template);
    }
    const redactedHeaderNames = fiber.getRef(CurrentRedactedNames);
    addUrlAttributes(span, url, redactedNames(request.urlParams, urlParamsRedactedNames), redactedPath);
    const headerFilter = fiber.getRef(TracerHeaderFilter);
    addHeaderAttributes(span, "request", request.headers, headerFilter, redactedHeaderNames);
    request = fiber.getRef(TracerPropagationEnabled) ? setHeaders(request, toHeaders(span)) : request;
    return withParentSpan2(exchange(request, (response) => {
      span.attribute("http.response.status_code", response.status);
      addHeaderAttributes(span, "response", response.headers, headerFilter, redactedHeaderNames);
      if (response.status >= 400 && response.status < 600) {
        span.attribute("error.type", String(response.status));
        endSpanWithStatusError(fiber, span, request, response);
      }
    }), span, {
      captureStackTrace: false
    });
  });
})), succeed5);
var endSpanWithStatusError = (fiber, span, request, response) => {
  const stackTraceLimit = getStackTraceLimit();
  setStackTraceLimit(0);
  let exit;
  try {
    exit = fail5(new HttpClientError({
      reason: new StatusCodeError({
        request,
        response
      })
    }));
  } finally {
    setStackTraceLimit(stackTraceLimit);
  }
  span.end(fiber.getRef(TracerTimingEnabled2) ? fiber.getRef(Clock).currentTimeNanosUnsafe() : BigInt(0), exit);
};
var withScope = (self) => transformResponse(self, provideServiceEffect2(RequestScope, scope2));
var crossOriginHeaders = ["authorization", "proxy-authorization", "cookie", "baggage"];
var followRedirects = /* @__PURE__ */ dual((args) => isHttpClient(args[0]), (self, maxRedirects) => makeWith3((request) => {
  const loop = (request, redirects) => suspend2(() => {
    let currentRequest;
    return flatMap3(self.postprocess(map5(request, (request) => {
      currentRequest = request;
      return request;
    })), (response) => {
      if (response.status < 300 || response.status >= 400 || !response.headers.location || redirects >= (maxRedirects ?? 10)) {
        return succeed5(response);
      }
      const urlResult = fromString(response.headers.location, response.request.url);
      if (isFailure2(urlResult)) {
        return succeed5(response);
      }
      const url = urlResult.success;
      const request = currentRequest ?? response.request;
      let nextRequest = request;
      if ((response.status === 301 || response.status === 302) && request.method === "POST" || response.status === 303 && request.method !== "GET" && request.method !== "HEAD") {
        nextRequest = setMethod(nextRequest, "GET");
        nextRequest = setBody(nextRequest, empty9);
        nextRequest = removeHeader(nextRequest, "content-encoding");
        nextRequest = removeHeader(nextRequest, "content-language");
        nextRequest = removeHeader(nextRequest, "content-location");
      }
      const hash = url.hash === "" ? none2() : some2(url.hash.slice(1));
      url.hash = "";
      nextRequest = makeWith2(nextRequest.method, url.href, empty6, hash, url.origin === new URL(response.request.url).origin ? nextRequest.headers : removeMany(nextRequest.headers, crossOriginHeaders), nextRequest.body);
      return andThen2(sync2(() => responseControllers.get(response)?.abort()), updateService2(loop(succeed5(nextRequest), redirects + 1), CurrentClientPath, withoutTemplate));
    });
  });
  return loop(request, 0);
}, self.preprocess));
var TracerDisabledWhen = /* @__PURE__ */ Reference("effect/http/HttpClient/TracerDisabledWhen", {
  defaultValue: () => constFalse
});
var TracerHeaderFilter = /* @__PURE__ */ Reference("effect/http/HttpClient/TracerHeaderFilter", {
  defaultValue: () => constFalse
});
var TracerPropagationEnabled = /* @__PURE__ */ Reference("effect/http/HttpClient/TracerPropagationEnabled", {
  defaultValue: constTrue
});
var SpanNameGenerator = /* @__PURE__ */ Reference("effect/http/HttpClient/SpanNameGenerator", {
  defaultValue: () => (request, {
    template
  }) => template === undefined ? request.method : `${request.method} ${template}`
});
var layerMergedContext = (effect2) => effect(HttpClient)(contextWith2((context) => map5(effect2, (client) => transformResponse(client, updateContext2((input) => merge(context, input))))));
var responseRegistry = /* @__PURE__ */ (() => {
  if ("FinalizationRegistry" in globalThis && globalThis.FinalizationRegistry) {
    const registry = /* @__PURE__ */ new FinalizationRegistry((controller) => {
      try {
        controller.abort();
      } catch {}
    });
    return {
      register(response, controller) {
        registry.register(response, controller, response);
      },
      unregister(response) {
        registry.unregister(response);
      }
    };
  }
  const timers = /* @__PURE__ */ new WeakMap;
  return {
    register(response, controller) {
      timers.set(response, setTimeout(() => controller.abort(), 5000));
    },
    unregister(response) {
      const timer = timers.get(response);
      if (timer === undefined)
        return;
      clearTimeout(timer);
      timers.delete(response);
    }
  };
})();
var RequestScope = /* @__PURE__ */ Reference("effect/http/HttpClient/RequestScope", {
  defaultValue: () => {
    return;
  }
});
var responseControllers = /* @__PURE__ */ new WeakMap;
var trackResponse = (response, controller, scoped, urlParamsRedactedNames, redactedPath) => {
  addResponseRedactedNames(response, urlParamsRedactedNames, redactedPath);
  if (!scoped) {
    responseRegistry.register(response, controller);
    response = new InterruptibleResponse(response, controller);
    addResponseRedactedNames(response, urlParamsRedactedNames, redactedPath);
  }
  responseControllers.set(response, controller);
  return response;
};

class InterruptibleResponse {
  original;
  controller;
  constructor(original, controller) {
    this.original = original;
    this.controller = controller;
  }
  [TypeId33] = TypeId33;
  [TypeId32] = TypeId32;
  applyInterrupt(effect) {
    return suspend2(() => {
      responseRegistry.unregister(this.original);
      return onInterrupt2(effect, () => sync2(() => {
        this.controller.abort();
      }));
    });
  }
  get request() {
    return this.original.request;
  }
  get url() {
    return this.original.url;
  }
  get status() {
    return this.original.status;
  }
  get headers() {
    return this.original.headers;
  }
  get cookies() {
    return this.original.cookies;
  }
  get remoteAddress() {
    return this.original.remoteAddress;
  }
  get formData() {
    return this.applyInterrupt(this.original.formData);
  }
  get text() {
    return this.applyInterrupt(this.original.text);
  }
  get json() {
    return this.applyInterrupt(this.original.json);
  }
  get urlParamsBody() {
    return this.applyInterrupt(this.original.urlParamsBody);
  }
  get arrayBuffer() {
    return this.applyInterrupt(this.original.arrayBuffer);
  }
  get upgrade() {
    return this.applyInterrupt(this.original.upgrade);
  }
  [WebSourceSymbol]() {
    const source = getWebSource(this.original);
    if (source !== undefined)
      responseRegistry.unregister(this.original);
    return source;
  }
  get stream() {
    return suspend4(() => {
      responseRegistry.unregister(this.original);
      return ensuring4(this.original.stream, sync2(() => {
        this.controller.abort();
      }));
    });
  }
  toJSON() {
    return this.original.toJSON();
  }
  [NodeInspectSymbol]() {
    return this.original[NodeInspectSymbol]();
  }
  pipe() {
    return pipeArguments(this, arguments);
  }
}

// node_modules/effect/dist/http/FetchHttpClient.js
var Fetch = /* @__PURE__ */ Reference("effect/http/FetchHttpClient/Fetch", {
  defaultValue: () => globalThis.fetch
});
var StreamBodyFallback = /* @__PURE__ */ Reference("effect/http/FetchHttpClient/StreamBodyFallback", {
  defaultValue: () => "error"
});

class RequestInit extends (/* @__PURE__ */ Service()("effect/http/FetchHttpClient/RequestInit")) {
}
var supportsStreamBody;
var detectStreamBodySupport = () => {
  try {
    let duplexAccessed = false;
    const body = new ReadableStream;
    const request = new Request("https://example.com", {
      method: "POST",
      body,
      get duplex() {
        duplexAccessed = true;
        return "half";
      }
    });
    return (duplexAccessed || request.body === body) && !request.headers.has("Content-Type");
  } catch {
    return false;
  }
};
var fetch2 = /* @__PURE__ */ make26((request, url, signal, fiber) => {
  if (request.headers.upgrade !== undefined) {
    return fail6(new HttpClientError({
      reason: new TransportError({
        request,
        description: "fetch cannot send an HTTP upgrade request"
      })
    }));
  }
  const fetch2 = getOrUndefined2(fiber.context, Fetch);
  const options = getOrUndefined2(fiber.context, RequestInit) ?? {};
  let headers = options.headers ? merge2(fromInput(options.headers), request.headers) : request.headers;
  if (headers["content-length"]) {
    headers = remove2(headers, "content-length");
  }
  let uploadController;
  const stopUpload = sync2(() => uploadController?.abort());
  const send = (body) => map5(tryPromise2({
    try: () => {
      const init = {
        ...options,
        method: request.method,
        headers,
        body,
        duplex: typeof ReadableStream !== "undefined" && body instanceof ReadableStream ? "half" : undefined,
        signal: uploadController ? AbortSignal.any([signal, uploadController.signal]) : signal
      };
      return fetch2 ? fetch2(url, init) : globalThis.fetch(url, init);
    },
    catch: (cause) => new HttpClientError({
      reason: new TransportError({
        request,
        cause
      })
    })
  }), (response) => {
    const original = fromWeb(request, response);
    if (!uploadController)
      return original;
    if (response.body === null)
      uploadController.abort();
    return Object.create(original, {
      ...Object.fromEntries(["arrayBuffer", "text", "json", "formData", "urlParamsBody"].map((key) => [key, {
        get: () => ensuring2(original[key], stopUpload)
      }])),
      stream: {
        get: () => ensuring4(original.stream, stopUpload)
      }
    });
  }).pipe(onError2(() => stopUpload));
  switch (request.body._tag) {
    case "Raw":
    case "Uint8Array":
      return send(request.body.body);
    case "FormData":
      return send(request.body.formData);
    case "Stream": {
      supportsStreamBody ??= detectStreamBodySupport();
      if (supportsStreamBody) {
        uploadController = new AbortController;
        const uploadSignal = AbortSignal.any([signal, uploadController.signal]);
        const stopped = callback2((resume) => {
          const onAbort = () => resume(interrupt3);
          if (uploadSignal.aborted) {
            onAbort();
            return;
          }
          uploadSignal.addEventListener("abort", onAbort, {
            once: true
          });
          return sync2(() => uploadSignal.removeEventListener("abort", onAbort));
        });
        return flatMap3(toReadableStreamEffect(interruptWhen2(request.body.stream, stopped)), send);
      }
      if (fiber.getRef(StreamBodyFallback) === "error") {
        return fail6(new HttpClientError({
          reason: new EncodeError({
            request,
            description: "Streaming request bodies are not supported in this runtime"
          })
        }));
      }
      return mkArrayBuffer(request.body.stream).pipe(mapError3((cause) => new HttpClientError({
        reason: new EncodeError({
          request,
          cause
        })
      })), flatMap3(send));
    }
  }
  return send(undefined);
});
var layer = /* @__PURE__ */ layerMergedContext(/* @__PURE__ */ succeed5(fetch2));
// node_modules/@kjanat/effect-octokit/dist/src-0a229f60.mjs
function nextPage(response) {
  const link = response.headers.link?.match(/<([^<>]+)>\s*;\s*rel="?next"?(?:[,;\s]|$)/i)?.[1];
  if (link)
    return new URL(link, response.url).href;
  const data = response.data;
  if (isObject(data) && hasProperty2(data, "total_commits") && isNumber(data.total_commits)) {
    const url = new URL(response.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const perPage = Number(url.searchParams.get("per_page") ?? "250");
    if (Number.isSafeInteger(page) && page > 0 && Number.isSafeInteger(perPage) && perPage > 0 && page * perPage < data.total_commits) {
      url.searchParams.set("per_page", String(perPage));
      url.searchParams.set("page", String(page + 1));
      return url.href;
    }
  }
}
function pageItems(data) {
  if (Array.isArray(data))
    return data;
  if (!isObject(data))
    return;
  if (hasProperty2(data, "items") && Array.isArray(data.items))
    return data.items;
  if (hasProperty2(data, "commits") && Array.isArray(data.commits))
    return data.commits;
  return Object.values(data).find(Array.isArray);
}
function pagination(raw2) {
  function pages(route, parameters, policy) {
    return suspend4(() => {
      const visited = /* @__PURE__ */ new Set;
      const headers = parameters && hasProperty2(parameters, "headers") ? parameters.headers : undefined;
      return paginate(undefined, (next) => gen3(function* () {
        const response = yield* next ? raw2(`GET ${next}`, { headers }, policy) : raw2(route, { ...parameters }, policy);
        visited.add(response.url);
        const following = yield* try_3({
          try: () => nextPage(response),
          catch: () => new GitHubError({ message: "Invalid pagination link" })
        });
        if (following && visited.has(following))
          return yield* new GitHubError({ message: "Repeated pagination link" });
        return [[response], fromNullishOr(following)];
      })).pipe(catchIf4((failure) => visited.size === 0 && route === "GET /repos/{owner}/{repo}/commits" && failure.status === 409, () => empty8));
    });
  }
  function items(route, parameters, policy) {
    return pages(route, parameters, policy).pipe(flatMap5(({ data }) => {
      const values = pageItems(data);
      return values ? fromIterable4(values) : fail9(new GitHubError({ message: "Expected a list in the GitHub response" }));
    }));
  }
  return {
    pages,
    items
  };
}
var queryParametersByRoute = {
  "DELETE /agents/repos/{owner}/{repo}/automation-tags/{tag_id}": ["expected_tag_version"],
  "DELETE /agents/repos/{owner}/{repo}/automations/{automation_id}/tags/{tag_id}": ["expected_tag_membership_version"],
  "POST /orgs/{org}/attestations/bulk-list": [
    "per_page",
    "before",
    "after"
  ],
  "POST /orgs/{org}/packages/{package_type}/{package_name}/restore": ["token"],
  "DELETE /repos/{owner}/{repo}/actions/caches": ["key", "ref"],
  "DELETE /repos/{owner}/{repo}/code-scanning/analyses/{analysis_id}": ["confirm_delete"],
  "POST /repos/{owner}/{repo}/releases/{release_id}/assets": ["name", "label"],
  "POST /user/packages/{package_type}/{package_name}/restore": ["token"],
  "POST /users/{username}/attestations/bulk-list": [
    "per_page",
    "before",
    "after"
  ],
  "POST /users/{username}/packages/{package_type}/{package_name}/restore": ["token"]
};
var jsonBodyMethods = {
  "/orgs/{org}/actions/variables/{name}": ["PATCH"],
  "/orgs/{org}/agents/variables/{name}": ["PATCH"],
  "/orgs/{org}/copilot/content_exclusion": ["PUT"],
  "/repos/{owner}/{repo}/actions/variables/{name}": ["PATCH"],
  "/repos/{owner}/{repo}/agents/variables/{name}": ["PATCH"],
  "/repos/{owner}/{repo}/branches/{branch}/protection/required_status_checks/contexts": [
    "POST",
    "PUT",
    "DELETE"
  ],
  "/repos/{owner}/{repo}/branches/{branch}/protection/restrictions/teams": [
    "POST",
    "PUT",
    "DELETE"
  ],
  "/repos/{owner}/{repo}/environments/{environment_name}/variables/{name}": ["PATCH"],
  "/repos/{owner}/{repo}/issues/{issue_number}/labels": ["POST", "PUT"],
  "/user/emails": ["POST", "DELETE"]
};
var directBodyRoutes = ["POST /markdown/raw", "POST /repos/{owner}/{repo}/releases/{release_id}/assets"];
var decodeHeaders = decodeUnknownSync(Record(String5, String5));
var uploadRoute = "POST /repos/{owner}/{repo}/releases/{release_id}/assets";
function removeTrailingSlashes(input) {
  let end = input.length;
  while (end > 0 && input[end - 1] === "/")
    end--;
  return input.slice(0, end);
}
function normalizeBaseUrl(input) {
  const url = new URL(input);
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash)
    throw new GitHubError({ message: "Expected an HTTP API base URL without credentials, query or fragment" });
  return removeTrailingSlashes(url.href);
}
function assertTrustedUrl(url, baseUrl) {
  const base = new URL(baseUrl);
  const prefix = removeTrailingSlashes(base.pathname);
  const apiPath = !prefix || url.pathname === prefix || url.pathname.startsWith(`${prefix}/`);
  const enterprisePath = prefix.endsWith("/api/v3") && (url.pathname === `${prefix.slice(0, -3)}/graphql` || url.pathname.startsWith(`${prefix.slice(0, -3)}/uploads/`) || url.pathname.startsWith(`${prefix.slice(0, -7)}/manage/v1/`));
  const upload = baseUrl === "https://api.github.com" && url.origin === "https://uploads.github.com";
  if (url.username || url.password || url.hash || !(upload || url.origin === base.origin && (apiPath || enterprisePath)))
    throw new GitHubError({ message: "Refused a URL outside the configured GitHub API" });
}
function pathComponent(value) {
  if (typeof value !== "string" && typeof value !== "number")
    throw new TypeError("Expected a path parameter");
  if (value === "." || value === ".." || value === "")
    throw new TypeError("Invalid path segment");
  return encodeURIComponent(value);
}
function appendQuery(url, name, value) {
  if (value === undefined)
    return;
  if (Array.isArray(value))
    for (const item of value)
      appendQuery(url, `${name}[]`, item);
  else {
    if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean" && value !== null)
      throw new TypeError("Invalid query value");
    url.searchParams.append(name, String(value));
  }
}
function httpBody(value, contentType) {
  if (value === undefined)
    return;
  if (isHttpBody(value))
    return value;
  if (value instanceof Uint8Array)
    return uint8Array(value, contentType);
  if (value instanceof ArrayBuffer)
    return uint8Array(new Uint8Array(value), contentType);
  if (value instanceof Blob)
    return raw(value, {
      contentType: contentType ?? (value.type || "application/octet-stream"),
      contentLength: value.size
    });
  if (value instanceof ReadableStream)
    return raw(value, { contentType });
  if (typeof value === "string")
    return text2(value, contentType);
  return jsonUnsafe(value, contentType);
}
function prepare(baseUrl, options, route, parameters) {
  const separator = route.indexOf(" ");
  const method = route.slice(0, separator);
  if (!isHttpMethod(method) || separator < 0)
    throw new TypeError("Expected METHOD and path");
  const { headers, ...fields } = parameters;
  const path = route.slice(separator + 1).replace(/\{(\+?)([\w-]+)\}/g, (_, reserved, key) => {
    const value = fields[key];
    delete fields[key];
    if ((reserved || key === "path" || key === "ref" && route.includes("/git/")) && typeof value === "string")
      return value.split("/").map(pathComponent).join("/");
    return pathComponent(value);
  });
  const root = route === uploadRoute ? baseUrl === "https://api.github.com" ? "https://uploads.github.com" : baseUrl.replace(/\/api\/v3$/, "/api/uploads") : path.startsWith("/manage/v1/") ? baseUrl.replace(/\/api\/v3$/, "") : path === "/graphql" ? baseUrl.replace(/\/api\/v3$/, "/api") : baseUrl;
  const url = new URL(path.startsWith("/") ? root + path : path);
  assertTrustedUrl(url, baseUrl);
  const read = method === "GET" || method === "HEAD";
  if (isObject(fields.query) && !Array.isArray(fields.query)) {
    for (const [key, value] of Object.entries(fields.query))
      appendQuery(url, key, value);
    delete fields.query;
  }
  for (const key of read ? Object.keys(fields) : queryParametersByRoute[route] ?? []) {
    appendQuery(url, key, fields[key]);
    delete fields[key];
  }
  const data = directBodyRoutes.includes(route) ? fields.body : Object.keys(fields).length === 1 && ("data" in fields) ? fields.data : Object.keys(fields).length > 0 ? fields : undefined;
  const request = make25(method)(url.href, { headers: {
    accept: "application/vnd.github+json",
    "user-agent": options.userAgent ?? "effect-github",
    "x-github-api-version": options.apiVersion ?? "2026-03-10",
    ...options.headers,
    ...headers === undefined ? {} : decodeHeaders(headers)
  } });
  const contentType = request.headers["content-type"];
  const body = jsonBodyMethods[route.slice(separator + 1)]?.includes(method) && fields.body !== undefined ? jsonUnsafe(fields.body, contentType) : httpBody(data, contentType);
  return body ? setBody(request, body) : request;
}
function invalidRequest2(cause) {
  return cause instanceof GitHubError ? cause : new GitHubError({ message: "Invalid GitHub request" });
}
function transportFailure() {
  return new GitHubError({
    message: "GitHub transport failed",
    retryable: true
  });
}
function readBody2(response) {
  if (response.status === 204 || response.status === 205 || response.request.method === "HEAD")
    return undefined_2;
  const contentType = response.headers["content-type"] ?? "";
  if (/json/i.test(contentType))
    return response.json;
  if (!contentType)
    return map5(response.text, (text) => text === "" ? undefined : text);
  if (contentType.startsWith("text/") || contentType.startsWith("application/octocat-stream"))
    return response.text;
  return response.arrayBuffer;
}
function secondaryLimit(data, decoder) {
  const message = isString(data) ? decoder?.prefixMessage?.(data) : hasProperty2(data, "message") ? data.message : undefined;
  return isString(message) && /secondary rate limit|abuse detection/i.test(message);
}
function milliseconds(seconds) {
  if (!seconds || !/^\d+$/.test(seconds))
    return;
  const value = Number(seconds) * 1000;
  return Number.isSafeInteger(value) ? value : undefined;
}
function retryDelay({ input, attempt }) {
  return succeed5(input.retryDelayMs(attempt) ?? 0);
}
function createClient(baseUrl, options, http, waitForTurn) {
  const scopedClient = withScope(http);
  const token = options.token ?? succeed5(options.auth);
  const fetch2 = options.fetch;
  const transport = fetch2 && Object.assign((input, init = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!(init.body instanceof Blob))
      return fetch2(url, init);
    const headers = new Headers(init.headers);
    headers.set("content-length", String(init.body.size));
    return fetch2(url, {
      ...init,
      headers
    });
  }, globalThis.fetch);
  const execute = fnUntraced2(function* (route, parameters, policy, bufferedAttempt) {
    const prepared = yield* try_3({
      try: () => prepare(baseUrl, options, route, parameters),
      catch: invalidRequest2
    });
    const secret = yield* token;
    const signed = secret && !prepared.headers.authorization ? bearerToken(prepared, isString(secret) ? secret : value2(secret)) : prepared;
    const request = options.beforeRequest ? yield* options.beforeRequest(signed) : signed;
    const read = request.method === "GET" || request.method === "HEAD";
    if (bufferedAttempt)
      bufferedAttempt.read = read;
    const cache = bufferedAttempt && !options.httpClient && options.etagCache ? yield* options.etagCache(request, http) : undefined;
    const follow = read && (policy?.followRedirects ?? options.followRedirects ?? true);
    const client = cache?.client ?? scopedClient;
    const transportClient = follow ? followRedirects(client, 5) : client;
    yield* waitForTurn;
    const exchange = transportClient.execute(request).pipe(provideService2(RequestInit, { redirect: "manual" }), provideService2(TracerDisabledWhen, () => true), mapError3(transportFailure));
    const response = yield* transport ? exchange.pipe(provideService2(Fetch, transport)) : exchange;
    if (options.afterResponse)
      yield* options.afterResponse(response);
    const { status, headers } = response;
    if (status === 304 && cache) {
      const restored = yield* cache.restore(response);
      if (restored)
        return {
          response,
          restored
        };
    }
    if (status < 200 || status >= 300) {
      const data = yield* options.decodeErrorBody?.(response) ?? readBody2(response).pipe(orElseSucceed2(() => {
        return;
      }));
      const primary = (status === 403 || status === 429) && headers["x-ratelimit-remaining"] === "0";
      const limited = primary || status === 429 || status === 403 && (headers["retry-after"] !== undefined || secondaryLimit(data, options.decodeErrorBody));
      const reset = primary ? milliseconds(headers["x-ratelimit-reset"]) : undefined;
      const untilReset = reset === undefined ? undefined : reset - (yield* currentTimeMillis2);
      const delay = milliseconds(headers["retry-after"]);
      return yield* new GitHubError({
        message: `GitHub returned HTTP ${String(status)}`,
        status,
        headers,
        data,
        retryable: limited || status >= 500,
        serverDelayMs: untilReset !== undefined && untilReset > 0 ? Math.max(delay ?? 0, untilReset) : delay
      });
    }
    return {
      response,
      cache
    };
  });
  function raw2(route, parameters = {}, policy) {
    return suspend2(() => {
      const attempt = { read: true };
      const operation = scoped2(gen3(function* () {
        const { response, cache, restored } = yield* execute(route, { ...parameters }, policy, attempt);
        if (restored)
          return restored;
        const { status, headers } = response;
        const data = yield* readBody2(response).pipe(mapError3(() => new GitHubError({
          message: "Invalid GitHub response",
          status,
          headers
        })));
        if (cache)
          yield* cache.save(response, data);
        return {
          data,
          status,
          headers,
          url: response.url || response.request.url
        };
      })).pipe(redactedSpan("GitHub.attempt"));
      return options.retries && /^(GET|HEAD) /.test(route) ? retry2(operation, {
        schedule: recurs(options.retries).pipe(modifyDelay(retryDelay)),
        while: (failure) => attempt.read && failure.isRetryable
      }) : operation;
    }).pipe(redactedSpan("GitHub.request"));
  }
  return {
    baseUrl,
    credentialMode: options.token || options.headers || options.httpClient || options.beforeRequest ? "dynamic" : options.auth ? "token" : "anonymous",
    raw: raw2,
    request: raw2,
    bodyStream: (route, parameters = {}, policy) => unwrap3(execute(route, parameters, policy).pipe(map5(({ response }) => response.stream.pipe(mapError5(transportFailure))))),
    ...pagination(raw2)
  };
}
var makeGitHub = fn2("GitHub.make")(function* (options = {}) {
  if (options.retries !== undefined && (!Number.isSafeInteger(options.retries) || options.retries < 0))
    return yield* new GitHubError({ message: "Invalid retry count" });
  const baseUrl = yield* try_3({
    try: () => normalizeBaseUrl(options.baseUrl ?? "https://api.github.com"),
    catch: invalidRequest2
  });
  const http = options.httpClient ?? (yield* HttpClient.pipe(provide3(layer)));
  const interval = yield* try_3({
    try: () => toMillis(options.minRequestInterval ?? 0),
    catch: invalidRequest2
  });
  if (!Number.isFinite(interval) || interval < 0)
    return yield* new GitHubError({ message: "Invalid request interval" });
  if (!interval)
    return createClient(baseUrl, options, http, void_3);
  const nextStart = yield* make23(0);
  return createClient(baseUrl, options, http, updateEffect(nextStart, fnUntraced2(function* (earliest) {
    const now = yield* currentTimeMillis2;
    if (earliest > now)
      yield* sleep2(earliest - now);
    return (yield* currentTimeMillis2) + interval;
  })));
});
function redactedSpan(name) {
  return (effect2) => clockWith2((clock) => acquireUseRelease2(makeSpan2(name), (span) => withParentSpan2(effect2, span), (span, exit) => sync2(() => span.end(clock.currentTimeNanosUnsafe(), isFailure3(exit) ? fail5("GitHub request failed") : void_2))));
}
var GitHub = class GitHub extends Service()("@kjanat/effect-octokit/GitHub") {
  static layer(options) {
    return effect(GitHub, makeGitHub(options));
  }
  static layerWithHttpClient(options) {
    return effect(GitHub, flatMap3(HttpClient, (httpClient) => makeGitHub({
      ...options,
      httpClient
    })));
  }
  static layerToken(auth, options) {
    return GitHub.layer({
      ...options,
      auth
    });
  }
  static layerConfig(token = Redacted2("GITHUB_TOKEN"), options) {
    return effect(GitHub, flatMap3(token, (auth) => makeGitHub({
      ...options,
      auth
    })));
  }
};
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/webcrypto.js
function getCrypto() {
  let e = globalThis.crypto;
  if (e?.subtle === undefined)
    throw Error("WebCrypto subtle API is required");
  return e;
}
function keyHashName(e) {
  if ("hash" in e && typeof e.hash == "object" && e.hash !== null && "name" in e.hash && typeof e.hash.name == "string")
    return e.hash.name;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/result/result.js
function successResult(e) {
  return {
    ok: true,
    value: e
  };
}
var e = Symbol("micro509.ResultError");
function makeResultError(t) {
  return Object.assign(/* @__PURE__ */ Error(`${t.code}: ${t.message}`), {
    name: "ResultError",
    code: t.code,
    error: t,
    [e]: true
  });
}
function isResultError(t) {
  return t instanceof Error && e in t;
}
var t = [
  TypeError,
  RangeError,
  ReferenceError,
  SyntaxError
];
function rethrowIfInvariant(e) {
  if (t.some((t) => e instanceof t))
    throw e;
}
function micro509Error(e, t, n) {
  return {
    code: e,
    message: t,
    ...n === undefined ? {} : { details: n }
  };
}
function throwMicro509Error(e, t, n) {
  throw makeResultError(micro509Error(e, t, n));
}
function errorResult(e) {
  return {
    ok: false,
    error: e,
    code: e.code,
    message: e.message,
    ...e.details === undefined ? {} : { details: e.details }
  };
}
function failureResult(e, t, n) {
  return errorResult({
    ok: false,
    ...micro509Error(e, t, n)
  });
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/crypto/bytes.js
function cryptoBytes(e) {
  return e.buffer instanceof ArrayBuffer ? new Uint8Array(e.buffer, e.byteOffset, e.byteLength) : new Uint8Array(e);
}
async function sha256(t) {
  return new Uint8Array(await getCrypto().subtle.digest("SHA-256", cryptoBytes(t)));
}
// node_modules/@kjanat/effect-octokit/dist/store-lock-16fab271.mjs
async function sha256CacheKey(identity) {
  return encode(await sha256(new TextEncoder().encode(identity)));
}
var stores = /* @__PURE__ */ new WeakMap;
function withStoreLock(store, key, work) {
  return acquireUseRelease2(sync2(() => {
    let locks = stores.get(store);
    if (!locks) {
      locks = /* @__PURE__ */ new Map;
      stores.set(store, locks);
    }
    let lock = locks.get(key);
    if (!lock) {
      lock = {
        semaphore: makeUnsafe5(1),
        users: 0
      };
      locks.set(key, lock);
    }
    lock.users++;
    return {
      locks,
      lock
    };
  }), ({ lock }) => lock.semaphore.withPermits(1)(work), ({ locks, lock }) => sync2(() => {
    if (--lock.users === 0)
      locks.delete(key);
  }));
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/errors.js
function joseFailure(t, n, r) {
  return failureResult(t, n, r?.kid === undefined ? r : {
    ...r,
    kid: r.kid.slice(0, 64)
  });
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/decode-refusal.js
var i2 = ["limit_exceeded"];
function throwDecodeRefusal(e, t) {
  return throwMicro509Error(e, t);
}
function decodeRefusalOf(e, t) {
  if (!isResultError(e))
    return;
  let r = t.find((t) => t === e.code);
  return r === undefined ? undefined : {
    code: r,
    message: e.error.message
  };
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/der.js
function encodeLength(e) {
  if (assertNonNegativeSafeInteger(e, "DER length"), e < 128)
    return Uint8Array.of(e);
  let t = encodeBase256(e);
  return Uint8Array.of(128 | t.length, ...t);
}
function byteLength(e) {
  return e.reduce((e, t) => e + t.length, 0);
}
function concatBytes(e) {
  let t = new Uint8Array(byteLength(e)), n = 0;
  for (let r of e)
    t.set(r, n), n += r.length;
  return t;
}
function tlv(e, t) {
  return assertSingleOctetDerTag(e), concatBytes([
    Uint8Array.of(e),
    encodeLength(t.length),
    t
  ]);
}
function sequence(e) {
  return tlv(48, concatBytes(e));
}
function explicitContext(e, t) {
  return assertContextSpecificTagNumber(e), tlv(160 + e, t);
}
function integer(e) {
  if (e.length === 0)
    return tlv(2, Uint8Array.of(0));
  let t = 0;
  for (;t < e.length - 1 && e[t] === 0; )
    t += 1;
  let n = e.slice(t);
  return (n[0] ?? 0) >= 128 ? tlv(2, concatBytes([Uint8Array.of(0), n])) : tlv(2, n);
}
function integerFromNumber(e) {
  if (!Number.isSafeInteger(e) || e < 0)
    throw Error("INTEGER must be a non-negative safe integer");
  return integer(e === 0 ? Uint8Array.of(0) : Uint8Array.from(encodeBase256(e)));
}
function nullValue() {
  return tlv(5, /* @__PURE__ */ new Uint8Array);
}
function octetString(e) {
  return tlv(4, e);
}
var n3 = 1n << BigInt(448);
var r2 = n3.toString().length;
function parseOidArc(e) {
  if (!/^\d+$/.test(e))
    throw Error(`Invalid OID segment: ${e}`);
  let t = e.replace(/^0+/, "");
  return t.length > r2 && throwOidLimit(), BigInt(t.length === 0 ? "0" : t);
}
function throwOidLimit() {
  return throwDecodeRefusal("limit_exceeded", "OID sub-identifier exceeds 64 octets");
}
function encodeBase128(e) {
  e >= n3 && throwOidLimit();
  let t = [Number(e & 127n)];
  for (let n = e >> 7n;n > 0n; n >>= 7n)
    t.push(128 | Number(n & 127n));
  return t.reverse();
}
function objectIdentifier(e) {
  let t = e.split(".").map(parseOidArc);
  if (t.length < 2)
    throw Error(`Invalid OID: ${e}`);
  let [n, r, ...i] = t;
  if (n === undefined || r === undefined)
    throw Error(`Invalid OID: ${e}`);
  if (n !== 0n && n !== 1n && n !== 2n)
    throw Error(`Invalid OID first arc: ${n}`);
  if ((n === 0n || n === 1n) && r >= 40n)
    throw Error(`Invalid OID second arc: ${r} (must be < 40 when first arc is ${n})`);
  let a = encodeBase128(n * 40n + r);
  for (let e of i)
    a.push(...encodeBase128(e));
  return tlv(6, Uint8Array.from(a));
}
function encodeBase256(e) {
  assertNonNegativeSafeInteger(e, "DER integer");
  let t = [], n = e;
  for (;n > 0; )
    t.unshift(n & 255), n = Math.floor(n / 256);
  return t;
}
function readIdentifier(t, n) {
  let r = t[n];
  if (r === undefined)
    throw Error("Unexpected end of identifier octets");
  if ((r & 31) != 31)
    return {
      tag: r,
      tagNumber: r & 31,
      length: 1
    };
  if (t[n + 1] === 128)
    throw Error("High-tag-number form must not open with a zero group");
  let i = n + 1;
  for (;(t[i] ?? 0) & 128; )
    i += 1;
  if (t[i] === undefined)
    throw Error("Unexpected end of identifier octets");
  let a = 0;
  for (let r = n + 1;r <= i; r += 1) {
    let n = (t[r] ?? 0) & 127;
    a > (2 ** 53 - 1 - n) / 128 && throwDecodeRefusal("limit_exceeded", "Tag number exceeds Number.MAX_SAFE_INTEGER"), a = a * 128 + n;
  }
  if (a < 31)
    throw Error("Tag numbers below 31 must use the low-tag-number form");
  return {
    tag: r,
    tagNumber: a,
    length: i - n + 1
  };
}
function readElement(e, t = 0) {
  return decodeElement(e, t, "copy");
}
function decodeElement(e, t, n) {
  if (e[t] === undefined)
    throw Error("Unexpected end of DER input");
  let r = readIdentifier(e, t), i = t + r.length, a = e[i];
  if (a === undefined)
    throw Error("Unexpected end of DER input");
  let { lengthOctets: o, length: s } = readDerLength(e, i, a), c = r.length + o, l = t + c, u = l + s;
  if (u > e.length)
    throw Error("DER element exceeds input length");
  return {
    tag: r.tag,
    tagNumber: r.tagNumber,
    headerLength: c,
    length: s,
    start: l,
    end: u,
    value: n === "view" ? e.subarray(l, u) : e.slice(l, u)
  };
}
function readDerLength(e, t, n) {
  if (!(n & 128))
    return {
      lengthOctets: 1,
      length: n
    };
  let r = n & 127;
  if (r === 0)
    throw Error("Indefinite lengths are not supported");
  let i = e[t + 1];
  if (i === undefined)
    throw Error("Unexpected end of DER input");
  if (i === 0)
    throw Error("Non-minimal DER length encoding");
  let a = readLongFormDerLength(e, t, r);
  if (a < 128)
    throw Error("Non-minimal DER length encoding");
  return {
    lengthOctets: 1 + r,
    length: a
  };
}
function readLongFormDerLength(e, t, n) {
  let r = 0;
  for (let i = 0;i < n; i += 1) {
    let n = e[t + 1 + i];
    if (n === undefined)
      throw Error("Unexpected end of DER input");
    if (r > Math.floor((2 ** 53 - 1 - n) / 256))
      throw Error("DER length exceeds safe integer range");
    r = r * 256 + n;
  }
  return r;
}
function assertDerMaxDepth(e, t = 64, n) {
  walkDerTree(e, t, n, () => {
    return;
  });
}
function walkDerTree(t, n, r, i) {
  if (!Number.isSafeInteger(n) || n < 1)
    throw Error("DER max depth must be a positive safe integer");
  let a = decodeElement(t, 0, "view");
  if (a.end !== t.length)
    throw Error("Trailing data after DER element");
  let o = [{
    element: a,
    depth: 1
  }];
  for (;o.length > 0; ) {
    let a = o.pop();
    a !== undefined && (a.depth > n && throwDecodeRefusal("limit_exceeded", `DER exceeds max depth of ${n}`), i(a.element), a.element.tag & 32 && pushDerChildren(t, a, o, r));
  }
}
function pushDerChildren(e, t, n, r) {
  let i = t.element.start, a = false;
  for (;i < t.element.end; ) {
    let o = readDerChildOrOpaque(e, t.element, i, r);
    if (o === undefined) {
      a = true, i = t.element.end;
      break;
    }
    n.push({
      element: o,
      depth: t.depth + 1
    }), i = o.end;
  }
  if (!a && i !== t.element.end)
    throw Error("Malformed DER container");
}
function readDerChildOrOpaque(e, t, n, r) {
  let i;
  try {
    i = decodeElement(e, n, "view");
  } catch (e) {
    if (canTreatAsOpaqueLeaf(t, n, r))
      return;
    throw e;
  }
  if (i.end <= t.end)
    return i;
  if (!canTreatAsOpaqueLeaf(t, n, r))
    throw Error("DER child exceeds parent length");
}
function readRootElement(e, t) {
  assertDerMaxDepth(e, t?.maxDepth ?? 64, t);
  let n = readElement(e, 0);
  if (n.end !== e.length)
    throw Error("Trailing data after DER element");
  return n;
}
function readSequenceChildren(e, t) {
  let n = readRootElement(e, t);
  if (n.tag !== 48)
    throw Error("Expected SEQUENCE");
  let r = [], i = n.start;
  for (;i < n.end; ) {
    let t = readElement(e, i);
    if (t.end > n.end)
      throw Error("DER child exceeds parent length");
    r.push(t), i = t.end;
  }
  if (i !== n.end)
    throw Error("Malformed DER sequence");
  return r;
}
function assertNonNegativeSafeInteger(e, t) {
  if (!Number.isSafeInteger(e) || e < 0)
    throw Error(`${t} must be a non-negative safe integer`);
}
function assertSingleOctetDerTag(e) {
  if (!Number.isSafeInteger(e) || e < 0 || e > 255)
    throw RangeError("DER tag octet must be between 0 and 255");
  if ((e & 31) == 31)
    throw Error("High-tag-number DER tags are not supported");
}
function assertContextSpecificTagNumber(e) {
  if (!Number.isSafeInteger(e) || e < 0 || e >= 31)
    throw RangeError("Context-specific tag number must be between 0 and 30");
}
function canTreatAsOpaqueLeaf(e, t, n) {
  return t === e.start && n?.allowOpaqueConstructedTags?.includes(e.tag) === true;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/ecdsa.js
function derEcdsaSignatureToRaw(e, n) {
  let r = readSequenceChildren(e), i = r[0], a = r[1];
  if (i === undefined || a === undefined || r.length !== 2)
    throw Error("Malformed ECDSA DER signature");
  if (i.tag !== 2 || a.tag !== 2)
    throw Error("ECDSA DER signature must contain two INTEGERs");
  return concatFixedWidth(derIntegerMagnitude(i.value), derIntegerMagnitude(a.value), n);
}
function rawEcdsaSignatureToDer(t, r) {
  if (t.length !== r * 2)
    throw Error("Unexpected ECDSA raw signature length");
  return sequence([integer(t.slice(0, r)), integer(t.slice(r))]);
}
function ecdsaSignatureToDer(e, t) {
  return e.length === t ? rawEcdsaSignatureToDer(e, t / 2) : e;
}
function concatFixedWidth(e, t, n) {
  if (e.length > n || t.length > n)
    throw Error("ECDSA signature integer too large");
  let r = new Uint8Array(n * 2);
  return r.set(e, n - e.length), r.set(t, r.length - t.length), r;
}
function derIntegerMagnitude(e) {
  let t = e[0];
  if (t === undefined)
    throw Error("ECDSA DER signature INTEGER must not be empty");
  if (t & 128)
    throw Error("ECDSA DER signature INTEGER must be non-negative");
  if (t === 0 && e.length > 1) {
    let t = e[1];
    if (t === undefined || !(t & 128))
      throw Error("ECDSA DER signature INTEGER must use minimal encoding");
    return e.slice(1);
  }
  return e;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/asn1.js
var o2 = new TextDecoder("utf-8", {
  fatal: true,
  ignoreBOM: true
});
function decodeObjectIdentifier(e) {
  if (e.length === 0)
    throw Error("OID is empty");
  let t = decodeOidSubidentifier(e, 0), { nextOffset: n, value: r } = t, i = r < 40n ? [0n, r] : r < 80n ? [1n, r - 40n] : [2n, r - 80n];
  for (;n < e.length; ) {
    let t = decodeOidSubidentifier(e, n);
    i.push(t.value), n = t.nextOffset;
  }
  return i.join(".");
}
function requireElement(e, t) {
  if (e === undefined)
    throw Error(`Missing ${t}`);
  return e;
}
function decodeOidSubidentifier(e, t) {
  let n = e[t];
  if (n === undefined)
    throw Error("Malformed OID");
  if (n === 128)
    throw Error("Malformed OID: non-minimal base-128 encoding");
  let r = findOidSubidentifierEnd(e, t), i = 0n;
  for (let n = t;n <= r; n += 1)
    i = i << 7n | BigInt((e[n] ?? 0) & 127);
  return {
    value: i,
    nextOffset: r + 1
  };
}
function findOidSubidentifierEnd(e, t) {
  for (let r = t;r < e.length; r += 1) {
    if (!((e[r] ?? 0) & 128))
      return r;
    r - t + 1 >= 64 && r + 1 < e.length && throwDecodeRefusal("limit_exceeded", "OID sub-identifier exceeds 64 octets");
  }
  throw Error("Malformed OID: incomplete continuation");
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/oids.json.js
var e2 = {
  $schema: "./oids.schema.json",
  ituT: {
    arc: "0",
    children: { data: {
      arc: "9",
      children: { pss: {
        arc: "2342",
        children: { ucl: {
          arc: "19200300",
          children: { pilot: {
            arc: "100",
            children: { pilotAttributeType: {
              arc: "1",
              oids: {
                userId: "1",
                domainComponent: "25"
              }
            } }
          } }
        } }
      } }
    } }
  },
  iso: {
    arc: "1",
    children: {
      memberBody: {
        arc: "2",
        children: { us: {
          arc: "840",
          children: {
            rsadsi: {
              arc: "113549",
              children: {
                pkcs: {
                  arc: "1",
                  children: {
                    pkcs1: {
                      arc: "1",
                      oids: {
                        rsaEncryption: "1",
                        sha1WithRSAEncryption: "5",
                        mgf1: "8",
                        rsassaPss: "10",
                        sha256WithRSAEncryption: "11",
                        sha384WithRSAEncryption: "12",
                        sha512WithRSAEncryption: "13"
                      }
                    },
                    pkcs5: {
                      arc: "5",
                      oids: {
                        pbkdf2: "12",
                        pbes2: "13",
                        pbmac1: "14"
                      }
                    },
                    pkcs7: {
                      arc: "7",
                      oids: {
                        pkcs7Data: "1",
                        pkcs7SignedData: "2",
                        pkcs7EncryptedData: "6"
                      }
                    },
                    pkcs9: {
                      arc: "9",
                      oids: {
                        emailAddress: "1",
                        cmsContentType: "3",
                        cmsMessageDigest: "4",
                        extensionRequest: "14",
                        friendlyName: "20",
                        localKeyId: "21"
                      },
                      children: { certTypes: {
                        arc: "22",
                        oids: { x509CertificateBagType: "1" }
                      } }
                    },
                    pkcs12Bags: {
                      arc: "12",
                      children: { bagTypes: {
                        arc: "10",
                        children: { bags: {
                          arc: "1",
                          oids: {
                            pkcs12KeyBag: "1",
                            pkcs12CertBag: "3"
                          }
                        } }
                      } }
                    }
                  }
                },
                digestAlgorithm: {
                  arc: "2",
                  oids: {
                    hmacWithSHA1: "7",
                    hmacWithSHA256: "9",
                    hmacWithSHA384: "10",
                    hmacWithSHA512: "11"
                  }
                }
              }
            },
            ansiX962: {
              arc: "10045",
              children: {
                keyType: {
                  arc: "2",
                  oids: { ecPublicKey: "1" }
                },
                curves: {
                  arc: "3",
                  children: { prime: {
                    arc: "1",
                    oids: { prime256v1: "7" }
                  } }
                },
                signatures: {
                  arc: "4",
                  oids: { ecdsaWithSHA1: "1" },
                  children: { sha2: {
                    arc: "3",
                    oids: {
                      ecdsaWithSHA224: "1",
                      ecdsaWithSHA256: "2",
                      ecdsaWithSHA384: "3",
                      ecdsaWithSHA512: "4"
                    }
                  } }
                }
              }
            }
          }
        } }
      },
      identifiedOrganization: {
        arc: "3",
        children: {
          certicom: {
            arc: "132",
            children: { curve: {
              arc: "0",
              oids: {
                secp384r1: "34",
                secp521r1: "35"
              }
            } }
          },
          edwardsCurveAlgs: {
            arc: "101",
            oids: {
              x25519: "110",
              x448: "111",
              ed25519: "112",
              ed448: "113"
            }
          },
          dod: {
            arc: "6",
            children: { internet: {
              arc: "1",
              children: {
                security: {
                  arc: "5",
                  children: {
                    mechanisms: {
                      arc: "5",
                      children: { pkix: {
                        arc: "7",
                        children: {
                          extensions: {
                            arc: "1",
                            oids: {
                              authorityInfoAccess: "1",
                              subjectInfoAccess: "11"
                            }
                          },
                          policyQualifiers: {
                            arc: "2",
                            oids: {
                              cpsPolicyQualifier: "1",
                              userNoticePolicyQualifier: "2"
                            }
                          },
                          extendedKeyUsage: {
                            arc: "3",
                            oids: {
                              serverAuth: "1",
                              clientAuth: "2",
                              codeSigning: "3",
                              emailProtection: "4",
                              timeStamping: "8",
                              ocspSigning: "9"
                            }
                          },
                          otherNameForms: {
                            arc: "8",
                            oids: {
                              idOnDnsSrv: "7",
                              idOnSmtpUtf8Mailbox: "9"
                            }
                          },
                          accessMethods: {
                            arc: "48",
                            oids: {
                              ocspAccessMethod: "1",
                              caIssuersAccessMethod: "2"
                            },
                            children: { ocsp: {
                              arc: "1",
                              oids: {
                                ocspBasicResponse: "1",
                                ocspNonce: "2",
                                ocspNoCheck: "5"
                              }
                            } }
                          }
                        }
                      } }
                    },
                    kerberosV5: {
                      arc: "2",
                      oids: { idPkinitSan: "2" }
                    }
                  }
                },
                private: {
                  arc: "4",
                  children: { enterprise: {
                    arc: "1",
                    children: {
                      microsoft: {
                        arc: "311",
                        children: { msEnrollment: {
                          arc: "20",
                          children: { msPrincipalNameForms: {
                            arc: "2",
                            oids: { ntPrincipalName: "3" }
                          } }
                        } }
                      },
                      google: {
                        arc: "11129",
                        children: { googleSecurity: {
                          arc: "2",
                          children: { certificateTransparency: {
                            arc: "4",
                            oids: {
                              embeddedSctCtV1: "2",
                              outerCertificateBinding: "8"
                            }
                          } }
                        } }
                      }
                    }
                  } }
                }
              }
            } }
          },
          oiw: {
            arc: "14",
            children: { secsig: {
              arc: "3",
              children: { algorithms: {
                arc: "2",
                oids: { sha1: "26" }
              } }
            } }
          }
        }
      }
    }
  },
  jointIsoItuT: {
    arc: "2",
    children: {
      ds: {
        arc: "5",
        children: {
          attributeType: {
            arc: "4",
            oids: {
              commonName: "3",
              surname: "4",
              serialNumber: "5",
              countryName: "6",
              localityName: "7",
              stateOrProvinceName: "8",
              streetAddress: "9",
              organizationName: "10",
              organizationalUnitName: "11",
              title: "12",
              givenName: "42"
            }
          },
          certificateExtension: {
            arc: "29",
            oids: {
              subjectDirectoryAttributes: "9",
              subjectKeyIdentifier: "14",
              keyUsage: "15",
              subjectAltName: "17",
              issuerAltName: "18",
              basicConstraints: "19",
              cRLNumber: "20",
              cRLReason: "21",
              invalidityDate: "24",
              deltaCRLIndicator: "27",
              issuingDistributionPoint: "28",
              certificateIssuer: "29",
              nameConstraints: "30",
              cRLDistributionPoints: "31",
              certificatePolicies: "32",
              policyMappings: "33",
              authorityKeyIdentifier: "35",
              policyConstraints: "36",
              extendedKeyUsage: "37",
              freshestCRL: "46",
              inhibitAnyPolicy: "54",
              noRevAvail: "56"
            },
            children: { certificatePolicies: {
              arc: "32",
              oids: { anyPolicy: "0" }
            } }
          }
        }
      },
      country: {
        arc: "16",
        children: { us: {
          arc: "840",
          children: { organization: {
            arc: "1",
            children: { gov: {
              arc: "101",
              children: { csor: {
                arc: "3",
                children: { nistAlgorithms: {
                  arc: "4",
                  children: {
                    aes: {
                      arc: "1",
                      oids: {
                        aes128Cbc: "2",
                        aes192Cbc: "22",
                        aes256Cbc: "42"
                      }
                    },
                    hashes: {
                      arc: "2",
                      oids: {
                        sha256: "1",
                        sha384: "2",
                        sha512: "3"
                      }
                    }
                  }
                } }
              } }
            } }
          } }
        } }
      },
      internationalOrganizations: {
        arc: "23",
        children: { caBrowserForum: {
          arc: "140",
          children: { organizationIdentifier: {
            arc: "3",
            oids: { cabfOrganizationIdentifier: "1" }
          } }
        } }
      }
    }
  }
};

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/oids.js
function joinOidPrefix(e, t) {
  return e === "" ? t : `${e}.${t}`;
}
function isOidNode(e) {
  return typeof e == "object" && !!e && "arc" in e;
}
function hasOidName(e, t) {
  return Object.hasOwn(e, t);
}
function addOidNode(e, t, n) {
  let r = joinOidPrefix(n, t.arc);
  if (t.oids !== undefined)
    for (let [n, i] of Object.entries(t.oids)) {
      let t = joinOidPrefix(r, i);
      if (hasOidName(e, n)) {
        let r = e[n];
        throw TypeError(`Duplicate OID name "${n}" at ${t}; already assigned to ${r}`);
      }
      e[n] = t;
    }
  t.children !== undefined && addOidTree(e, t.children, r);
}
function addOidTree(e, t, n) {
  for (let r of Object.values(t))
    addOidNode(e, r, n);
}
function addOidDocument(e, t) {
  for (let n of Object.values(t))
    isOidNode(n) && addOidNode(e, n, "");
}
function collectOidNamesFromNode(e, t) {
  if (t.oids !== undefined)
    for (let n of Object.keys(t.oids))
      e.add(n);
  if (t.children !== undefined)
    for (let n of Object.values(t.children))
      collectOidNamesFromNode(e, n);
}
function collectOidNamesFromDocument(e) {
  let t = /* @__PURE__ */ new Set;
  for (let n of Object.values(e))
    isOidNode(n) && collectOidNamesFromNode(t, n);
  return [...t];
}
function isOidRegistry(e, t) {
  for (let n of t)
    if (!hasOidName(e, n))
      return false;
  return true;
}
function flattenOidTree(e) {
  let t = Object.create(null);
  addOidDocument(t, e);
  let n = collectOidNamesFromDocument(e);
  if (!isOidRegistry(t, n)) {
    let e = n.filter((e) => !hasOidName(t, e));
    throw TypeError(`Incomplete OID registry; missing ${e.join(", ")}`);
  }
  return t;
}
var t2 = flattenOidTree(e2);

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/digests.js
var t3 = {
  "SHA-1": 20,
  "SHA-256": 32,
  "SHA-384": 48,
  "SHA-512": 64
};
function digest(e, n, r, i) {
  return {
    name: e,
    oid: n,
    bytes: t3[e],
    blockBytes: r,
    hmac: `HMAC-${e}`,
    hmacOid: i
  };
}
var n4 = {
  "SHA-256": {
    ...digest("SHA-256", t2.sha256, 64, t2.hmacWithSHA256),
    rsaOid: t2.sha256WithRSAEncryption,
    ecdsaOid: t2.ecdsaWithSHA256
  },
  "SHA-384": {
    ...digest("SHA-384", t2.sha384, 128, t2.hmacWithSHA384),
    rsaOid: t2.sha384WithRSAEncryption,
    ecdsaOid: t2.ecdsaWithSHA384
  },
  "SHA-512": {
    ...digest("SHA-512", t2.sha512, 128, t2.hmacWithSHA512),
    rsaOid: t2.sha512WithRSAEncryption,
    ecdsaOid: t2.ecdsaWithSHA512
  }
};
var r3 = {
  "SHA-1": digest("SHA-1", t2.sha1, 64, t2.hmacWithSHA1),
  ...n4
};
var i3 = Object.values(r3);
var a2 = Object.values(n4);
function sha2ByName(e) {
  return a2.find((t) => t.name === e);
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/prime-ec.js
var r4 = {
  "P-256": {
    name: "P-256",
    oid: t2.prime256v1,
    size: 32,
    signingDigest: r3["SHA-256"],
    prime: 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n,
    b: 41058363725152142129326129780047268409114441015993725554835256314039467401291n
  },
  "P-384": {
    name: "P-384",
    oid: t2.secp384r1,
    size: 48,
    signingDigest: r3["SHA-384"],
    prime: 2n ** 384n - 2n ** 128n - 2n ** 96n + 2n ** 32n - 1n,
    b: 27580193559959705877849011840389048093056905856361568521428707301988689241309860865136260764883745107765439761230575n
  },
  "P-521": {
    name: "P-521",
    oid: t2.secp521r1,
    size: 66,
    signingDigest: r3["SHA-512"],
    prime: 2n ** 521n - 1n,
    b: 1093849038073734274511112390766805569936207598951683748994586394495953116150735016013708737573759623248592132296706313309438452531591012912142327488478985984n
  }
};
var i4 = Object.values(r4);
function primeEcByName(e) {
  return i4.find((t) => t.name === e);
}
function primeEcByOid(e) {
  return i4.find((t) => t.oid === e);
}
function ecdsaSignatureBytes(e) {
  return 2 * e.size;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/rsa.js
var e3 = {
  "pkcs1-v1_5": "RSASSA-PKCS1-v1_5",
  pss: "RSA-PSS",
  oaep: "RSA-OAEP"
};
function validRsaPublicExponent(e, t) {
  let n = e.findIndex((e) => e !== 0), r = e[e.length - 1] ?? 0;
  if (n < 0 || !(r & 1))
    return false;
  let i = e.length - n;
  if (i === 1 && r < 3)
    return false;
  if (t === undefined)
    return true;
  if (i !== t.length)
    return i < t.length;
  for (let r = 0;r < i; r++) {
    let i = e[n + r] ?? 0, a = t[r] ?? 0;
    if (i !== a)
      return i < a;
  }
  return false;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/rsa-pss.js
function requirePssDigest(e) {
  let t = sha2ByName(e);
  if (t === undefined)
    throw Error(`Unhandled RsaPssHash: ${String(e)}`);
  return t;
}
function pssProfile(e) {
  return {
    hash: e,
    mgfHash: e,
    saltLength: r3[e].bytes,
    trailerField: 1
  };
}
var g = {
  "SHA-256": pssProfile("SHA-256"),
  "SHA-384": pssProfile("SHA-384"),
  "SHA-512": pssProfile("SHA-512")
};
function rsaPssParametersForHash(e) {
  return { ...g[requirePssDigest(e).name] };
}
function encodeRsaPssParameters(e) {
  let t = requirePssDigest(e.hash).oid, n = encodeHashAlgorithmIdentifier(t);
  return sequence([
    explicitContext(0, n),
    explicitContext(1, sequence([objectIdentifier(t2.mgf1), encodeHashAlgorithmIdentifier(t)])),
    explicitContext(2, integerFromNumber(e.saltLength)),
    ...e.trailerField === 1 ? [] : [explicitContext(3, integerFromNumber(e.trailerField))]
  ]);
}
function encodeHashAlgorithmIdentifier(e) {
  return sequence([objectIdentifier(e), nullValue()]);
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/safe-curves.js
var t4 = {
  name: "Ed25519",
  oid: t2.ed25519,
  family: "edwards",
  keyBytes: 32
};
var n5 = [
  t4,
  {
    name: "Ed448",
    oid: t2.ed448,
    family: "edwards"
  },
  {
    name: "X25519",
    oid: t2.x25519,
    family: "montgomery"
  },
  {
    name: "X448",
    oid: t2.x448,
    family: "montgomery"
  }
];
function safeCurveByOid(e) {
  return n5.find((t) => t.oid === e);
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/signing.js
function getSignatureAlgorithm(t, n = {}) {
  let r = t.algorithm;
  if (n.kind === "rsa-pss")
    return getRsaPssSignatureAlgorithm(t, n.saltLength);
  if (r.name === e3["pkcs1-v1_5"]) {
    let t = rsaSigningDigest(r, "RSA");
    return {
      algorithmOid: t.rsaOid,
      hash: t.name,
      parameters: nullValue(),
      signParams: { name: e3["pkcs1-v1_5"] }
    };
  }
  if (r.name === e3.pss)
    throw Error("RSA-PSS signing requires an explicit signature profile");
  if (r.name === "ECDSA") {
    if (!("namedCurve" in r))
      throw Error("ECDSA key is missing namedCurve metadata");
    let e = primeEcByName(r.namedCurve);
    if (e === undefined)
      throw Error(`Unsupported curve: ${String(r.namedCurve)}`);
    let t = e.signingDigest;
    return {
      algorithmOid: t.ecdsaOid,
      hash: t.name,
      signParams: {
        name: "ECDSA",
        hash: t.name
      },
      ecdsaRawSignatureBytes: ecdsaSignatureBytes(e)
    };
  }
  if (r.name === t4.name)
    return {
      algorithmOid: t4.oid,
      signParams: { name: t4.name }
    };
  throw Error(`Unsupported signing key algorithm: ${r.name}`);
}
function getRsaPssSignatureAlgorithm(e, t) {
  let n = e.algorithm;
  if (n.name !== e3.pss)
    throw Error("RSA-PSS signature profile requires an RSA-PSS private key");
  let i = rsaSigningDigest(n, "RSA-PSS").name, a = rsaPssParametersForHash(i);
  if (t !== undefined && t !== a.saltLength)
    throw Error(`Unsupported RSA-PSS saltLength ${t} for ${i}; expected ${a.saltLength}`);
  return {
    algorithmOid: t2.rsassaPss,
    hash: i,
    parameters: encodeRsaPssParameters(a),
    signParams: {
      name: e3.pss,
      saltLength: a.saltLength
    }
  };
}
async function signBytes(e, t, n) {
  let r = new Uint8Array(n), i = new Uint8Array(await getCrypto().subtle.sign(t.signParams, e, r));
  return t.ecdsaRawSignatureBytes === undefined ? i : ecdsaSignatureToDer(i, t.ecdsaRawSignatureBytes);
}
function rsaSigningDigest(e, t) {
  let n = keyHashName(e);
  if (n === undefined)
    throw Error(`${t} key is missing hash metadata`);
  let r = sha2ByName(n);
  if (r === undefined)
    throw Error(`Unsupported RSA hash: ${n}`);
  return r;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/crypto/crypto.js
async function signData(e, t, n) {
  let r = getSignatureAlgorithm(e, n), i = await signBytes(e, r, t);
  return r.parameters === undefined ? {
    signature: i,
    algorithmOid: r.algorithmOid
  } : {
    signature: i,
    algorithmOid: r.algorithmOid,
    parametersDer: r.parameters
  };
}
function ecdsaSignatureDerToRaw(e, t) {
  return derEcdsaSignatureToRaw(e, ecdsaPartLength(t));
}
function ecdsaPartLength(e) {
  let t = primeEcByName(e);
  if (t === undefined)
    throw Error(`Unhandled EcNamedCurve: ${String(e)}`);
  return t.size;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/shared/base64url.js
function base64UrlEncode(e) {
  let t = "", n = 0;
  for (;n + 2 < e.length; n += 3) {
    let r = (e[n] ?? 0) * 65536 + (e[n + 1] ?? 0) * 256 + (e[n + 2] ?? 0);
    t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 18 & 63] ?? "", t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 12 & 63] ?? "", t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 6 & 63] ?? "", t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r & 63] ?? "";
  }
  let r = e.length - n;
  if (r === 1) {
    let r = (e[n] ?? 0) * 65536;
    t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 18 & 63] ?? "", t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 12 & 63] ?? "";
  } else if (r === 2) {
    let r = (e[n] ?? 0) * 65536 + (e[n + 1] ?? 0) * 256;
    t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 18 & 63] ?? "", t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 12 & 63] ?? "", t += "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"[r >> 6 & 63] ?? "";
  }
  return t;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/ml-dsa.js
var e4 = {
  "ML-DSA-44": {
    publicKeyBytes: 1312,
    signatureBytes: 2420
  },
  "ML-DSA-65": {
    publicKeyBytes: 1952,
    signatureBytes: 3309
  },
  "ML-DSA-87": {
    publicKeyBytes: 2592,
    signatureBytes: 4627
  }
};

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jwa.js
var e5 = {
  RS256: {
    scheme: "pkcs1-v1_5",
    hash: "SHA-256"
  },
  RS384: {
    scheme: "pkcs1-v1_5",
    hash: "SHA-384"
  },
  RS512: {
    scheme: "pkcs1-v1_5",
    hash: "SHA-512"
  },
  PS256: {
    scheme: "pss",
    hash: "SHA-256"
  },
  PS384: {
    scheme: "pss",
    hash: "SHA-384"
  },
  PS512: {
    scheme: "pss",
    hash: "SHA-512"
  },
  "RSA-OAEP-256": {
    scheme: "oaep",
    hash: "SHA-256"
  },
  "RSA-OAEP-384": {
    scheme: "oaep",
    hash: "SHA-384"
  },
  "RSA-OAEP-512": {
    scheme: "oaep",
    hash: "SHA-512"
  }
};

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jws-profile.js
var c2 = [
  "ML-DSA-44",
  "ML-DSA-65",
  "ML-DSA-87"
];
function isMlDsaAlgorithm(e) {
  return c2.some((t) => t === e);
}
var l2 = [
  "RS256",
  "RS384",
  "RS512",
  "ES256",
  "ES384",
  ...c2
];
var u = 2048;
var d = u;
var f = {
  ES256: {
    kind: "ec",
    curve: "P-256",
    oid: r3["SHA-256"].ecdsaOid
  },
  ES384: {
    kind: "ec",
    curve: "P-384",
    oid: r3["SHA-384"].ecdsaOid
  }
};
function jwsAlgorithmProfile(n) {
  if (isMlDsaAlgorithm(n))
    return {
      kind: "akp",
      ...e4[n]
    };
  if (n === "ES256" || n === "ES384")
    return f[n];
  let { scheme: r, hash: i } = e5[n];
  return {
    kind: "rsa",
    scheme: r,
    hash: i,
    oid: r3[i].rsaOid
  };
}
function checkJwsKey(e, t, n) {
  try {
    return inspectJwsKey(e, t, n);
  } catch {
    return joseFailure("key_unsuitable", "The key cannot be inspected");
  }
}
function inspectJwsKey(e, t, o) {
  let c = jwsAlgorithmProfile(t), l = o === "public" ? "verify" : "sign";
  if (e.type !== o || !e.usages.includes(l))
    return joseFailure("key_unsuitable", `${t} needs a ${o} key with ${l} usage`);
  let u = e.algorithm;
  return c.kind === "akp" ? u.name === t ? successResult(undefined) : joseFailure("key_unsuitable", `${t} needs a matching ML-DSA key`) : c.kind === "ec" ? u.name !== "ECDSA" || !("namedCurve" in u) || u.namedCurve !== c.curve ? joseFailure("key_unsuitable", `${t} needs an ECDSA ${c.curve} key`) : successResult(undefined) : u.name !== e3[c.scheme] || keyHashName(u) !== c.hash ? joseFailure("key_unsuitable", `${t} needs an ${e3[c.scheme]} ${c.hash} key`) : !("modulusLength" in u) || typeof u.modulusLength != "number" || u.modulusLength < 2048 ? joseFailure("key_unsuitable", `${t} needs an RSA modulus of at least ${d} bits`) : !("publicExponent" in u) || !(u.publicExponent instanceof Uint8Array) || !validRsaPublicExponent(u.publicExponent) ? joseFailure("key_unsuitable", `${t} needs a valid odd RSA public exponent of at least 3`) : successResult(Math.ceil(u.modulusLength / 8));
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jws.js
var b = new TextEncoder;
function assertSigningKey(e, t) {
  l2.includes(e) || throwMicro509Error("unsupported_algorithm", "Unsupported JWS algorithm");
  let n = checkJwsKey(t, e, "private");
  n.ok || throwMicro509Error("incompatible_key", n.message);
}
async function signCompactJws(n) {
  let { algorithm: r, privateKey: i } = n;
  assertSigningKey(r, i);
  let a = jwsAlgorithmProfile(r), o = { alg: r };
  for (let e of [
    "typ",
    "kid",
    "cty"
  ]) {
    let t = n.header?.[e];
    t !== undefined && (typeof t != "string" && throwMicro509Error("invalid_header", `Header "${e}" must be a string`), o[e] = t);
  }
  let s = `${base64UrlEncode(b.encode(JSON.stringify(o)))}.${base64UrlEncode(n.payload)}`, l = b.encode(s), u = isMlDsaAlgorithm(r) ? await signMlDsa(r, i, l) : (await signData(i, l)).signature, d = a.kind === "ec" ? ecdsaSignatureDerToRaw(u, a.curve) : u;
  return `${s}.${base64UrlEncode(d)}`;
}
async function signMlDsa(e, t, n) {
  try {
    return new Uint8Array(await getCrypto().subtle.sign(e, t, n));
  } catch (e) {
    return e instanceof Error && e.name === "NotSupportedError" && throwMicro509Error("unsupported_algorithm", "WebCrypto cannot sign with this algorithm"), throwMicro509Error("signing_failed", "WebCrypto could not produce an ML-DSA signature");
  }
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jwt.js
async function signJwt(e) {
  let t;
  try {
    t = JSON.stringify(e.claims);
  } catch {
    t = undefined;
  }
  if (typeof t != "string")
    return throwMicro509Error("invalid_claims", "JWT claims are not JSON-serializable");
  let { claims: n, ...r } = e;
  return await signCompactJws({
    ...r,
    payload: new TextEncoder().encode(t),
    header: {
      typ: "JWT",
      ...e.header
    }
  });
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/algorithms.js
function assertRuntimeImportKind(e, t) {
  if (e !== undefined && e.kind !== "rsa" && e.kind !== "ecdsa" && e.kind !== "ed25519")
    throw Error(`Unhandled ${t ? "PrivateKeyImportInput" : "PublicKeyImportInput"} kind: ${String(e)}`);
}
function toImportAlgorithm(e) {
  switch (e.kind) {
    case "rsa":
      return {
        name: rsaAlgorithmName(e.scheme),
        hash: e.hash ?? "SHA-256"
      };
    case "ecdsa":
      return {
        name: "ECDSA",
        namedCurve: e.curve
      };
    case "ed25519":
      return { name: t4.name };
    default:
      throw Error(`Unhandled PublicKeyImportInput kind: ${String(e)}`);
  }
}
function curveToOid(e) {
  let t = primeEcByName(e);
  if (t === undefined)
    throw Error(`Unsupported EC curve: ${e}`);
  return t.oid;
}
function rsaAlgorithmName(e) {
  return e === "pss" || e === "oaep" ? e3[e] : e3["pkcs1-v1_5"];
}
function isRsaOaepInput(e) {
  return e.kind === "rsa" && e.scheme === "oaep";
}
function privateKeyUsages(e) {
  return isRsaOaepInput(e) ? ["decrypt"] : ["sign"];
}
function keyAlgorithmMetadata({ oid: t, parameters: n }) {
  return {
    algorithmOid: t,
    ...n === undefined ? {} : { parametersTag: n.tag },
    ...n?.tag === 6 ? { parametersOid: decodeObjectIdentifier(n.value) } : {}
  };
}
function inferKeyImportInput(e) {
  switch (e.algorithmOid) {
    case t2.rsaEncryption:
      if (e.parametersTag === undefined || e.parametersTag === 5)
        return { kind: "rsa" };
      break;
    case t2.ecPublicKey: {
      let t = e.parametersTag === 6 && e.parametersOid !== undefined ? primeEcByOid(e.parametersOid)?.name : undefined;
      if (t !== undefined)
        return {
          kind: "ecdsa",
          curve: t
        };
      break;
    }
    case t4.oid:
      if (e.parametersTag === undefined)
        return { kind: "ed25519" };
  }
  throw Error("Unsupported algorithm");
}
function resolveKeyImportInput(e, n, r) {
  if (n === undefined)
    return inferKeyImportInput(e);
  let i = r === "spki" ? "SubjectPublicKeyInfo" : "PKCS#8 private key";
  switch (n.kind) {
    case "rsa":
      if (e.algorithmOid === t2.rsaEncryption && (e.parametersTag === undefined || e.parametersTag === 5))
        return n;
      break;
    case "ecdsa":
      if (e.algorithmOid === t2.ecPublicKey && e.parametersTag === 6 && e.parametersOid === curveToOid(n.curve))
        return n;
      break;
    case "ed25519":
      if (e.algorithmOid === t4.oid && e.parametersTag === undefined)
        return n;
      break;
    default:
      throw Error(`Unhandled ${r === "spki" ? "PublicKeyImportInput" : "PrivateKeyImportInput"} kind: ${String(n)}`);
  }
  throw Error(`${i} algorithm does not match requested import algorithm`);
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/shared/base64.js
function base64Encode(e) {
  let t = [];
  for (let n of e)
    t.push(String.fromCharCode(n));
  return btoa(t.join(""));
}
function base64Decode(e) {
  let t = atob(e), n = new Uint8Array(t.length);
  for (let e = 0;e < t.length; e++)
    n[e] = t.charCodeAt(e);
  return assertCanonicalFinalQuantum(e, n), n;
}
function assertCanonicalFinalQuantum(e, t) {
  let n = e.replace(/[\t\n\f\r ]/g, "");
  if (n.length % 4 != 0)
    throw Error("Base64 final quantum is missing its padding");
  if (n.length !== 0 && base64Encode(t.slice(t.length - ((t.length - 1) % 3 + 1))) !== n.slice(-4))
    throw Error("Base64 final quantum has non-zero pad bits");
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/import.js
var s3 = [
  "container",
  "pem",
  "base64",
  "asn1",
  "algorithm",
  "backend"
];
var c4 = [
  "unsupported_container",
  "multiple_blocks",
  "encrypted_key",
  "invalid_input_limit",
  "input_too_large",
  "invalid_armor",
  "invalid_base64",
  "invalid_asn1",
  "decode_limit",
  "unsupported_algorithm",
  "algorithm_mismatch",
  "public_key_mismatch",
  "backend_rejected"
];
function importDiagnostic(e) {
  if (!isResultError(e))
    return;
  let t = e.error.details;
  if (typeof t != "object" || !t || !("stage" in t) || !("reason" in t))
    return;
  let n = s3.find((e) => e === t.stage), i = c4.find((e) => e === t.reason), a = "container" in t ? [
    "pkcs8",
    "pkcs1",
    "sec1",
    "spki",
    "jwk"
  ].find((e) => e === t.container) : undefined;
  return n === undefined || i === undefined ? undefined : {
    stage: n,
    reason: i,
    ...a === undefined ? {} : { container: a }
  };
}
function throwImportFailure(e, t, n, r = "malformed") {
  return throwMicro509Error(r, `Key import refused at ${t}: ${n}`, {
    stage: t,
    reason: n,
    ...e === undefined ? {} : { container: e }
  });
}
function refuseImportStage(n, a, o, s) {
  rethrowIfInvariant(n);
  let c = importDiagnostic(n);
  c !== undefined && throwImportFailure(a, c.stage, c.reason, isResultError(n) && n.code === "limit_exceeded" ? "limit_exceeded" : "malformed"), decodeRefusalOf(n, i2) !== undefined && throwImportFailure(a, o, "decode_limit", "limit_exceeded"), throwImportFailure(a, o, s);
}
function importStage(e, t, n, r) {
  try {
    return r();
  } catch (r) {
    return refuseImportStage(r, e, t, n);
  }
}
async function importAsyncStage(e, t, n, r) {
  try {
    return await r();
  } catch (r) {
    return refuseImportStage(r, e, t, n);
  }
}
async function importBackendStage(e, t) {
  try {
    return await t();
  } catch (t) {
    return t instanceof TypeError && throwImportFailure(e, "backend", "backend_rejected"), refuseImportStage(t, e, "backend", "backend_rejected");
  }
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/pem/pem.js
var o4 = /^(?:[!-,.-~](?:[- ]?[!-,.-~])*)?$/;
function pemDecodeOrThrow(t, n, i) {
  let o = i?.wholeInput === true, s = (o ? n.replace(/\r\n/g, `
`) : trimPemDocument(n.replace(/\r\n?/g, `
`))).split(`
`);
  o && s.at(-1) === "" && s.pop();
  let c = o ? 0 : findPreEncapsulationBoundary(s);
  (c === undefined || parsePemBoundaryLine(s[c] ?? "", "BEGIN", o) !== t || parsePemBoundaryLine(s.at(-1) ?? "", "END", o) !== t || s.length - c < 3) && throwMicro509Error("malformed", `Invalid PEM for ${t}`, {
    stage: "pem",
    reason: "invalid_armor"
  });
  let l = s.slice(c + 1, -1), u = o ? l : normalizePemBodyLines(l);
  u.every((e) => /^[A-Za-z0-9+/=]+$/.test(e)) || throwMicro509Error("malformed", `Invalid PEM for ${t}`, {
    stage: "base64",
    reason: "invalid_base64"
  });
  try {
    return base64Decode(u.join(""));
  } catch (e) {
    rethrowIfInvariant(e), throwMicro509Error("malformed", `Invalid PEM for ${t}`, {
      stage: "base64",
      reason: "invalid_base64"
    });
  }
}
function splitPemTextBlocksOrThrow(e) {
  let t = e.replace(/^\uFEFF/, "").replace(/\r\n?/g, `
`), n = [], r, i = 0;
  for (;i < t.length; ) {
    let e = t.indexOf(`
`, i), a = e === -1 ? t.length : e, o = e === -1 ? t.length : e + 1, s = t.slice(i, a), c = s.replace(/^[ \t]+/, ""), l = parsePemBoundaryLine(s, "BEGIN"), u = parsePemBoundaryLine(s, "END");
    if (l !== undefined) {
      if (r !== undefined)
        throw Error("Malformed PEM block");
      r = {
        label: l,
        start: i + s.length - c.length
      };
    } else if (u !== undefined)
      n.push(closePemBlock(t, r, u, o)), r = undefined;
    else if (looksLikePemBoundary(s))
      throw Error("Malformed PEM block");
    if (e === -1)
      break;
    i = o;
  }
  if (r !== undefined)
    throw Error("Malformed PEM block");
  return n;
}
function closePemBlock(e, t, n, r) {
  if (t === undefined || t.label !== n)
    throw Error("Malformed PEM block");
  let i = e.slice(t.start, r);
  return {
    label: t.label,
    pem: i
  };
}
function normalizePemBodyLines(e) {
  return e.map((e) => e.replace(/[ \t]/g, "")).filter((e) => e !== "");
}
function parsePemBoundaryLine(e, t, n = false) {
  let r = `-----${t} `, i = n ? e : trimLwsp(e);
  if (!i.startsWith(r) || !i.endsWith("-----"))
    return;
  let a = i.slice(r.length, -5);
  return isPemLabel(a) ? a : undefined;
}
function findPreEncapsulationBoundary(e) {
  for (let [t, n] of e.entries()) {
    if (parsePemBoundaryLine(n, "BEGIN") !== undefined)
      return t;
    if (looksLikePemBoundary(n))
      return;
  }
}
function looksLikePemBoundary(e) {
  return /^[ \t]*-{5,}(?:BEGIN|END)/.test(e);
}
var s4 = /^[\x21-\x39\x3b-\x7e]+$/;
function isLwspChar(e) {
  return e === " " || e === "\t";
}
function trimPemDocument(e) {
  return e.replace(/^[ \t\n]+|[ \t\n]+$/g, "");
}
function trimLwsp(e) {
  return e.replace(/^[ \t]+|[ \t]+$/g, "");
}
function parseTraditionalPemOrThrow(e) {
  let t = trimPemDocument(e.replace(/\r\n?/g, `
`)).split(`
`), n = parsePemBoundaryLine(t[0] ?? "", "BEGIN");
  if (n === undefined || t.length < 2)
    throw Error("Invalid PEM block");
  if (parsePemBoundaryLine(t[t.length - 1] ?? "", "END") !== n)
    throw Error("PEM boundaries do not match");
  let r = /* @__PURE__ */ new Map, i = 1, a;
  for (;i < t.length - 1; ) {
    let e = t[i];
    if (e === undefined)
      break;
    if (e.length === 0) {
      i += 1;
      break;
    }
    if (a !== undefined && isLwspChar(e.charAt(0))) {
      r.set(a, `${r.get(a) ?? ""}${e}`), i += 1;
      continue;
    }
    let n = e.indexOf(":");
    if (n === -1)
      break;
    let o = e.slice(0, n);
    if (!s4.test(o))
      throw Error(`Invalid PEM header name: ${o}`);
    if (r.has(o))
      throw Error(`Duplicate PEM header: ${o}`);
    r.set(o, e.slice(n + 1).replace(/^[ \t]+/, "")), a = o, i += 1;
  }
  return {
    label: n,
    headers: r,
    base64Body: t.slice(i, t.length - 1).join("")
  };
}
function isPemLabel(e) {
  return o4.exec(e)?.[0] === e;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/armor.js
function importPemBytes(e, r, i, a) {
  return importStage(e, "pem", "invalid_armor", () => pemDecodeOrThrow(r, i, a));
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/algorithm-identifier.js
function decodeAlgorithmFields(e, r) {
  let i = requireElement(e[0], r);
  return {
    oid: decodeObjectIdentifier(i.value),
    parameters: e[1]
  };
}
function algorithmIdentifierFields(e, t) {
  if (e.length === 0 || e.length > 2)
    throw Error(`Malformed ${t ?? "AlgorithmIdentifier"}`);
  if (e[0]?.tag !== 6)
    throw Error(t === undefined ? "AlgorithmIdentifier algorithm must use OBJECT IDENTIFIER" : `Malformed ${t}`);
  return decodeAlgorithmFields(e, "algorithm OID");
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/spki.js
function publicKeyPayload(e, t) {
  if (e?.tag !== 3)
    throw Error(t);
  return e.value.slice(1);
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/derive.js
async function derivePublicKey(n) {
  if (n.type !== "private")
    throw Error("derivePublicKey requires a private CryptoKey");
  if (!n.extractable)
    throw Error("Cannot derive public key from a non-extractable private key");
  let r = getCrypto().subtle, i = n.algorithm.name === e3.oaep ? "encrypt" : "verify", a = await r.exportKey("jwk", n);
  return r.importKey("jwk", toPublicJwk(a, i), n.algorithm, true, [i]);
}
function toPublicJwk(e, t) {
  if (e.kty !== "RSA" && e.kty !== "EC" && e.kty !== "OKP")
    throw Error(`Cannot derive public key: unsupported JWK key type ${String(e.kty)}`);
  let n = { ...e };
  for (let e of [
    "d",
    "p",
    "q",
    "dp",
    "dq",
    "qi",
    "oth",
    "k"
  ])
    delete n[e];
  return n.key_ops = [t], n.ext = true, n;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/spki.js
async function exportSpkiDer(e) {
  return new Uint8Array(await getCrypto().subtle.exportKey("spki", e));
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/pkcs8.js
async function importPkcs8DerKey(e, t, n) {
  assertRuntimeImportKind(t, true);
  let r = importStage("pkcs8", "asn1", "invalid_asn1", () => parsePkcs8PrivateKey(e)), i = importStage("pkcs8", "algorithm", t === undefined ? "unsupported_algorithm" : "algorithm_mismatch", () => resolveKeyImportInput(r, t, "pkcs8")), a = toImportAlgorithm(i), o = getCrypto().subtle, s = privateKeyUsages(i), c = new Uint8Array(r.v1Der), importPrivateKey = (e) => importBackendStage("pkcs8", () => o.importKey("pkcs8", c, a, e, s)), d = r.declaredPublicKey;
  if (d === undefined)
    return await importPrivateKey(n);
  let h = await importPrivateKey(true);
  return await importAsyncStage("pkcs8", "asn1", "public_key_mismatch", () => assertDeclaredPublicKeyMatches(h, d)), n ? h : await importPrivateKey(false);
}
async function assertDeclaredPublicKeyMatches(e, t) {
  let n = await exportSpkiDer(await derivePublicKey(e)), r = publicKeyPayload(readSequenceChildren(n)[1], "Malformed PKCS#8 private key");
  if (r.length !== t.length || r.some((e, n) => e !== t[n]))
    throw Error("PKCS#8 publicKey does not match the private key");
}
function parsePkcs8PrivateKey(r) {
  let o = readSequenceChildren(r), s = o[0], l = o[1], u = o[2];
  if (o.length < 3 || s === undefined || s.tag !== 2 || l === undefined || l.tag !== 48 || u === undefined || u.tag !== 4)
    throw Error("Malformed PKCS#8 private key");
  let f = validateOneAsymmetricKeyTail(o.slice(3));
  if (readPkcs8Version(s.value) !== (f === undefined ? 0 : 1))
    throw Error("Malformed PKCS#8 private key");
  let p = r.slice(l.start - l.headerLength, l.end), m = algorithmIdentifierFields(readSequenceChildren(p), "PKCS#8 private key");
  return safeCurveByOid(m.oid) !== undefined && assertCurvePrivateKey(u.value), {
    ...keyAlgorithmMetadata(m),
    privateKeyDer: u.value,
    v1Der: o.length === 3 ? r : sequence([
      integer(Uint8Array.of(0)),
      p,
      octetString(u.value)
    ]),
    ...f === undefined ? {} : { declaredPublicKey: f }
  };
}
function assertCurvePrivateKey(e) {
  if (readRootElement(e).tag !== 4)
    throw Error("Malformed PKCS#8 private key");
}
function validateOneAsymmetricKeyTail(e) {
  let t = false, n, r = false;
  for (let i of e) {
    let e = (i.tag & 192) == 128 ? i.tagNumber : -1;
    if (e === 0) {
      if (t || n !== undefined || r || i.tag !== 160)
        throw Error("Malformed PKCS#8 private key");
      assertOneAsymmetricKeyAttributes(i.value), t = true;
    } else if (e === 1) {
      if (n !== undefined || r || i.tag !== 129)
        throw Error("Malformed PKCS#8 private key");
      n = readPublicKeyBitString(i.value);
    } else if (e >= 2)
      r = true;
    else
      throw Error("Malformed PKCS#8 private key");
  }
  return n;
}
function assertOneAsymmetricKeyAttributes(e) {
  let t = tlv(48, e);
  for (let e of readSequenceChildren(t)) {
    if (e.tag !== 48)
      throw Error("Malformed PKCS#8 private key");
    let n = readSequenceChildren(t.slice(e.start - e.headerLength, e.end)), r = n[0], a = n[1];
    if (n.length !== 2 || r === undefined || r.tag !== 6 || a === undefined || a.tag !== 49)
      throw Error("Malformed PKCS#8 private key");
  }
}
function readPublicKeyBitString(e) {
  if (e.length < 2 || e[0] !== 0)
    throw Error("Malformed PKCS#8 private key");
  return e.slice(1);
}
function readPkcs8Version(e) {
  let t = e[0];
  if (e.length !== 1 || t !== 0 && t !== 1)
    throw Error("Malformed PKCS#8 private key");
  return t;
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/pkcs1.js
async function importPkcs1DerKey(e, t, n) {
  return assertRuntimeImportKind(t, true), importStage("pkcs1", "asn1", "invalid_asn1", () => parsePkcs1PrivateKey(e)), await importAsyncStage("pkcs1", "backend", "backend_rejected", () => importPkcs8DerKey(wrapPkcs1InPkcs8(e), t, n));
}
function parsePkcs1PrivateKey(e) {
  let t = readSequenceChildren(e), n = t[0];
  if (n === undefined || n.tag !== 2 || n.value.length !== 1 || !t.slice(1, 9).every((e) => e.tag === 2))
    throw Error("Malformed PKCS#1 private key");
  let i = n.value[0];
  if (i === 0 && t.length === 9)
    return;
  let a = t[9];
  if (i !== 1 || t.length !== 10 || a === undefined || !isOtherPrimeInfosShape(e, a))
    throw Error("Malformed PKCS#1 private key");
}
function isOtherPrimeInfosShape(e, t) {
  if (t.tag !== 48)
    return false;
  let n = e.slice(t.start - t.headerLength, t.end), i = readSequenceChildren(n);
  return i.length !== 0 && i.every((e) => {
    if (e.tag !== 48)
      return false;
    let t = readSequenceChildren(n.slice(e.start - e.headerLength, e.end));
    return t.length === 3 && t.every((e) => e.tag === 2);
  });
}
function wrapPkcs1InPkcs8(r) {
  return sequence([
    Uint8Array.of(2, 1, 0),
    sequence([objectIdentifier(t2.rsaEncryption), nullValue()]),
    octetString(new Uint8Array(r))
  ]);
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/sec1.js
async function importSec1DerKey(e, t, n) {
  assertRuntimeImportKind(t, true);
  let r = importStage("sec1", "asn1", "invalid_asn1", () => parseSec1PrivateKey(e)), i = importStage("sec1", "algorithm", t === undefined ? "unsupported_algorithm" : "algorithm_mismatch", () => t === undefined ? inferSec1ImportInput(r) : (assertSec1MatchesRequestedAlgorithm(r, t), t));
  return await importAsyncStage("sec1", "backend", "backend_rejected", () => importPkcs8DerKey(wrapSec1InPkcs8(e, i.curve), i, n));
}
function parseSec1PrivateKey(t) {
  let n = readSequenceChildren(t), r = n[0], o = n[1], s = n[2], c = n[3];
  if (n.length < 2 || n.length > 4 || r === undefined || r.tag !== 2 || r.value.length !== 1 || r.value[0] !== 1 || o === undefined || o.tag !== 4 || s !== undefined && s.tag !== 160 && s.tag !== 161 || c !== undefined && (s?.tag !== 160 || c.tag !== 161))
    throw Error("Malformed SEC 1 private key");
  let l = s?.tag === 160 ? s : undefined;
  if (l === undefined)
    return {};
  let u = readRootElement(l.value);
  return {
    parametersTag: u.tag,
    ...u.tag === 6 ? { parametersOid: decodeObjectIdentifier(u.value) } : {}
  };
}
function wrapSec1InPkcs8(e, t) {
  return sequence([
    Uint8Array.of(2, 1, 0),
    sequence([objectIdentifier(t2.ecPublicKey), objectIdentifier(curveToOid(t))]),
    octetString(new Uint8Array(e))
  ]);
}
function inferSec1ImportInput(e) {
  let t = e.parametersTag === 6 && e.parametersOid !== undefined ? primeEcByOid(e.parametersOid)?.name : undefined;
  if (t === undefined)
    throw Error("SEC 1 private key does not encode a supported named curve; pass the algorithm explicitly");
  return {
    kind: "ecdsa",
    curve: t
  };
}
function assertSec1MatchesRequestedAlgorithm(e, t) {
  if (e.parametersTag !== undefined && (e.parametersTag !== 6 || e.parametersOid !== curveToOid(t.curve)))
    throw Error("SEC 1 private key curve does not match requested import algorithm");
}

// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/pem.js
async function importPrivateKeyPemOrThrow(n, u, d) {
  let f = d?.maxInputChars;
  f !== undefined && ((!Number.isSafeInteger(f) || f < 1) && throwImportFailure(undefined, "pem", "invalid_input_limit"), n.length > f && throwImportFailure(undefined, "pem", "input_too_large", "limit_exceeded"));
  let p = d?.extractable ?? true;
  assertRuntimeImportKind(u, true);
  let m = importStage(undefined, "pem", "invalid_armor", () => splitPemTextBlocksOrThrow(n));
  m.length > 1 && throwImportFailure(undefined, "container", "multiple_blocks");
  let h = m[0];
  h === undefined && throwImportFailure(undefined, "container", "unsupported_container"), h.label === "ENCRYPTED PRIVATE KEY" && throwImportFailure("pkcs8", "container", "encrypted_key"), h.label !== "PRIVATE KEY" && h.label !== "RSA PRIVATE KEY" && h.label !== "EC PRIVATE KEY" && throwImportFailure(undefined, "container", "unsupported_container");
  let g = h.label === "RSA PRIVATE KEY" ? "pkcs1" : h.label === "EC PRIVATE KEY" ? "sec1" : "pkcs8";
  switch (importStage(g, "pem", "invalid_armor", () => parseTraditionalPemOrThrow(h.pem)).headers.size > 0 && throwImportFailure(g, "container", "encrypted_key"), h.label) {
    case "PRIVATE KEY":
      return await importPkcs8DerKey(importPemBytes("pkcs8", "PRIVATE KEY", h.pem), u, p);
    case "RSA PRIVATE KEY":
      return u !== undefined && u.kind !== "rsa" && throwImportFailure("pkcs1", "algorithm", "algorithm_mismatch"), await importPkcs1DerKey(importPemBytes("pkcs1", "RSA PRIVATE KEY", h.pem), u ?? { kind: "rsa" }, p);
    case "EC PRIVATE KEY":
      return u !== undefined && u.kind !== "ecdsa" && throwImportFailure("sec1", "algorithm", "algorithm_mismatch"), await importSec1DerKey(importPemBytes("sec1", "EC PRIVATE KEY", h.pem), u, p);
    default:
      throwImportFailure(undefined, "container", "unsupported_container");
  }
}
// node_modules/@kjanat/effect-octokit/dist/app.mjs
var InstallationTokenStore = class extends Service()("@kjanat/effect-octokit/InstallationTokenStore") {
};
var decodeRecord = decodeUnknownEffect2(Struct({
  token: RedactedFromValue(NonEmptyString),
  expiresAt: Int
}));
var storeError = () => new GitHubError({ message: "GitHub installation token storage failed" });
var installationTokenStorage = fnUntraced2(function* (baseUrl, appId) {
  if (appId === undefined || !String(appId).trim())
    return;
  const service = yield* serviceOption2(InstallationTokenStore);
  if (isNone2(service))
    return;
  const store = service.value;
  const identity = (key) => JSON.stringify([
    baseUrl,
    String(appId),
    key
  ]);
  const storageKey = (key) => tryPromise2({
    try: async () => {
      return `github:installation:v1:${await sha256CacheKey(identity(key))}`;
    },
    catch: storeError
  });
  return {
    storageKey,
    exclusive: (key, work) => withStoreLock(store, identity(key), work),
    read: fnUntraced2(function* (key) {
      const raw = yield* store.get(key).pipe(mapError3(storeError));
      if (raw == null)
        return;
      const record = yield* decodeRecord(raw).pipe(mapError3(storeError));
      if (record.expiresAt > (yield* currentTimeMillis2))
        return record.token;
    }),
    write: (key, token, expiresAt) => store.put(key, {
      token: value2(token),
      expiresAt
    }).pipe(mapError3(storeError)),
    remove: (key) => store.delete(key).pipe(mapError3(storeError))
  };
});
var signingKeys = /* @__PURE__ */ new Map;
var signingFailure = () => new GitHubError({ message: "Could not sign the GitHub App JWT" });
var privateKeyImportOptions = {
  extractable: false,
  maxInputChars: 8192
};
var importAppPrivateKey = fn2("GitHub.importAppPrivateKey")(function* (pem) {
  return yield* tryPromise2({
    try: async () => {
      const text = typeof pem === "string" ? pem : value2(pem);
      const importKey = () => importPrivateKeyPemOrThrow(text, { kind: "rsa" }, privateKeyImportOptions);
      if (text.length > privateKeyImportOptions.maxInputChars)
        return importKey();
      const fingerprint = await sha256CacheKey(text);
      const cached = signingKeys.get(fingerprint);
      if (cached)
        return cached;
      const key = await importKey();
      const oldest = signingKeys.keys().next();
      if (signingKeys.size >= 16 && !oldest.done)
        signingKeys.delete(oldest.value);
      signingKeys.set(fingerprint, key);
      return key;
    },
    catch: signingFailure
  });
});
var appJwt = fn2("GitHub.appJwt")(function* ({ appId, privateKey }) {
  const key = typeof privateKey === "string" || isRedacted(privateKey) ? yield* importAppPrivateKey(privateKey) : privateKey;
  const now = Math.floor((yield* currentTimeMillis2) / 1000);
  const jwt = yield* tryPromise2({
    try: () => signJwt({
      algorithm: "RS256",
      privateKey: key,
      claims: {
        iat: now - 60,
        exp: now + 540,
        iss: appId
      }
    }),
    catch: signingFailure
  });
  return make13(jwt);
});
var InstallationScope = Struct({
  repositories: optional2(ArraySchema(String5)),
  repository_ids: optional2(ArraySchema(Int)),
  permissions: optional2(Record(String5, String5))
});
var decodeCacheKey = decodeUnknownEffect2(fromJsonString2(Struct({
  id: Int.check(isGreaterThan3(0)),
  scope: InstallationScope
})));
var decodeWebhookInstallation = decodeUnknownEffect2(Struct({ installation: optional2(Struct({ id: Int.check(isGreaterThan3(0)) })) }));
var decodeToken = decodeUnknownEffect2(Struct({
  token: RedactedFromValue(NonEmptyString),
  expires_at: DateTimeUtcFromString
}));
function cacheKey(id, scope) {
  return JSON.stringify({
    id,
    scope: {
      repositories: scope.repositories?.toSorted(),
      repository_ids: scope.repository_ids?.toSorted(),
      permissions: scope.permissions && Object.fromEntries(Object.entries(scope.permissions).sort(([a], [b]) => a.localeCompare(b)))
    }
  });
}
function installationPage(client, webBaseUrl) {
  return fn2("GitHub.installationUrl")(function* (options = {}) {
    const { data } = yield* client.request("GET /app");
    const slug = data?.slug;
    if (!slug)
      return yield* new GitHubError({ message: "GitHub App has no slug" });
    const origin = webBaseUrl ?? client.baseUrl.replace("https://api.github.com", "https://github.com").replace(/\/api\/v3$/, "");
    const url = yield* try_3({
      try: () => new URL(`${origin.replace(/\/$/, "")}/apps/${encodeURIComponent(slug)}/installations/new`),
      catch: () => new GitHubError({ message: "Invalid GitHub App web URL" })
    });
    if (options.state !== undefined)
      url.searchParams.set("state", options.state);
    if (options.targetId !== undefined)
      url.searchParams.set("target_id", String(options.targetId));
    return url.href;
  });
}
var makeApp = fn2("GitHub.makeApp")(function* (options) {
  const jwt = "jwt" in options ? options.jwt : get3(yield* makeWith(() => appJwt(options), {
    capacity: 1,
    timeToLive: (result) => isSuccess3(result) ? "8 minutes" : 0
  }), "jwt");
  const client = yield* makeGitHub({
    ...options.clientOptions,
    token: jwt
  });
  const overridesIdentity = options.clientOptions?.httpClient || options.clientOptions?.beforeRequest || Object.keys(options.clientOptions?.headers ?? {}).some((name) => name.toLowerCase() === "authorization");
  const storage = yield* installationTokenStorage(client.baseUrl, overridesIdentity ? undefined : options.appId);
  const lookup = fnUntraced2(function* (key) {
    const { id, scope } = yield* decodeCacheKey(key).pipe(mapError3(() => new GitHubError({ message: "Invalid GitHub installation or scope" })));
    const sharedKey = yield* storage ? storage.storageKey(key) : undefined_2;
    if (storage && sharedKey) {
      const token = yield* storage.read(sharedKey);
      if (token)
        return {
          token,
          ttl: 0
        };
    }
    const { data } = yield* client.raw("POST /app/installations/{installation_id}/access_tokens", {
      installation_id: id,
      data: scope
    });
    const parsed = yield* decodeToken(data).pipe(mapError3(() => new GitHubError({ message: "Invalid GitHub installation token" })));
    const now = yield* currentTimeMillis2;
    const remaining = toEpochMillis2(parsed.expires_at) - now;
    if (remaining <= 0)
      return yield* new GitHubError({ message: "GitHub returned an expired installation token" });
    const ttl = Math.max(0, remaining - 60000);
    if (storage && sharedKey && ttl > 0)
      yield* uninterruptible2(storage.write(sharedKey, parsed.token, now + Math.min(ttl, 3540000)));
    return {
      token: parsed.token,
      ttl: storage ? 0 : ttl
    };
  });
  const tokens = yield* makeWith((key) => storage ? storage.exclusive(key, lookup(key)) : lookup(key), {
    capacity: storage ? Number.POSITIVE_INFINITY : 1000,
    timeToLive: (result) => isSuccess3(result) ? result.value.ttl : 0
  });
  const installationToken = (id, scope = {}) => get3(tokens, cacheKey(id, scope)).pipe(map5((entry) => entry.token));
  const invalidateInstallationToken = fnUntraced2(function* (id, scope = {}) {
    const key = cacheKey(id, scope);
    if (storage)
      yield* storage.exclusive(key, flatMap3(storage.storageKey(key), storage.remove));
    yield* invalidate(tokens, key);
  });
  const installation = (id, scope = {}) => makeGitHub({
    ...options.clientOptions,
    token: installationToken(id, scope)
  });
  const installations = client.items("GET /app/installations", { per_page: 100 }).pipe(mapEffect2((row) => installation(row.id).pipe(map5((child) => ({
    installation: row,
    client: child
  })))));
  const repositories = (id) => (id === undefined ? map9(installations, (row) => row.client) : fromEffect2(installation(id))).pipe(flatMap5((child) => child.items("GET /installation/repositories", { per_page: 100 }).pipe(map9((repository) => ({
    client: child,
    repository
  })))));
  return {
    client,
    installation,
    installationToken,
    invalidateInstallationToken,
    installationLayer: (id, scope) => effect(GitHub, installation(id, scope)),
    installationUrl: installationPage(client, options.webBaseUrl),
    installations,
    repositories,
    clientForWebhook: fn2("GitHub.clientForWebhook")(function* (event) {
      const payload = yield* decodeWebhookInstallation(event.payload).pipe(mapError3(() => new GitHubError({ message: "Invalid webhook installation" })));
      return payload.installation ? yield* installation(payload.installation.id) : client;
    })
  };
});

// node_modules/@kjanat/effect-octokit/dist/transport.mjs
function boundedErrorBody(options) {
  const { maxBytes, timeout } = options;
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0)
    throw new RangeError("Invalid error body limit");
  const decode = (response) => {
    if (maxBytes === 0)
      return undefined_2;
    const read = acquireUseRelease2(make6(), (scope) => provide(readErrorBody(response, maxBytes), scope), (scope, exit) => forkDetach2(close(scope, exit), { startImmediately: true }));
    return (timeout === undefined ? read : read.pipe(timeout2(timeout))).pipe(orElseSucceed2(() => {
      return;
    }));
  };
  return Object.assign(decode, { prefixMessage });
}
var readErrorBody = fnUntraced2(function* (response, maxBytes) {
  const pull = yield* toPull2(response.stream);
  const next = catchDone(pull, () => undefined_2);
  const decoder = new TextDecoder;
  let remaining = maxBytes;
  let body = "";
  while (remaining > 0) {
    const chunks = yield* next;
    if (!chunks) {
      body += decoder.decode();
      return body === "" ? undefined : parseDiagnostic(body);
    }
    for (const chunk of chunks) {
      const bytes = chunk.subarray(0, remaining);
      remaining -= bytes.byteLength;
      body += decoder.decode(bytes, { stream: true });
      if (remaining === 0)
        break;
    }
  }
  return body + decoder.decode();
});
function parseDiagnostic(body) {
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
}
function prefixMessage(prefix) {
  if (!prefix.trimStart().startsWith("{"))
    return;
  let depth = 0;
  for (const token of prefix.matchAll(/"(?:[^"\\]|\\.)*(?:"|$)|[{}[\]]/g)) {
    const value = token[0];
    if (value === "{" || value === "[")
      depth++;
    else if (value === "}" || value === "]")
      depth--;
    else if (depth === 1 && parseDiagnostic(value) === "message") {
      const match = /^\s*:\s*"((?:[^"\\]|\\.)*)/.exec(prefix.slice(token.index + value.length));
      if (!match)
        continue;
      const message = parseDiagnostic(`"${match[1]}"`);
      return typeof message === "string" ? message : undefined;
    }
  }
}
var scopedFetch = fnUntraced2(function* (fetch2, timeoutMs) {
  const pending = /* @__PURE__ */ new Set;
  let closed = false;
  yield* addFinalizer3(() => sync2(() => {
    closed = true;
    for (const cancel of pending)
      cancel();
  }));
  return async (url, init) => {
    const deadline = AbortSignal.timeout(timeoutMs);
    const signal = init.signal ? AbortSignal.any([init.signal, deadline]) : deadline;
    const response = await fetch2(url, {
      ...init,
      signal
    });
    const body = response.body;
    if (!body)
      return response;
    if (closed || signal.aborted) {
      body.cancel().catch(() => {
        return;
      });
      throw new Error("GitHub request ended");
    }
    const reader = body.getReader();
    function release() {
      if (!pending.delete(cancel))
        return;
      signal.removeEventListener("abort", cancel);
      reader.releaseLock();
    }
    function cancel() {
      if (!pending.has(cancel))
        return;
      reader.cancel().catch(() => {
        return;
      });
      release();
    }
    pending.add(cancel);
    signal.addEventListener("abort", cancel, { once: true });
    return new Response(new ReadableStream({
      async pull(controller) {
        const chunk = await reader.read().catch((error) => {
          release();
          throw error;
        });
        signal.throwIfAborted();
        if (closed)
          throw new Error("GitHub request ended");
        if (chunk.done) {
          release();
          controller.close();
        } else
          controller.enqueue(chunk.value);
      },
      cancel
    }, { highWaterMark: 0 }), response);
  };
});
var signedDownload = fnUntraced2(function* (fetch2, location2) {
  const url = URL.parse(location2);
  if (url?.protocol !== "https:" || url.username || url.password)
    return yield* new GitHubError({ message: "Invalid signed download URL" });
  const request = yield* scopedFetch(fetch2, 60000);
  return yield* tryPromise2({
    try: (signal) => request(url.href, {
      signal,
      redirect: "error"
    }),
    catch: () => new GitHubError({
      message: "Signed download failed",
      retryable: true
    })
  });
});

// packages/github/src/execute.ts
var githubApiVersion = "2026-03-10";
function rateLimited(message, type) {
  return type === "RATE_LIMITED" || /rate limit|HTTP 429/i.test(message);
}
function detailOf(body) {
  if (typeof body === "object" && body !== null && "message" in body)
    return String(body.message);
  if (typeof body === "string")
    return body.slice(0, 200);
  return body === undefined ? "" : JSON.stringify(body)?.slice(0, 200) ?? "";
}

class ServerError extends TaggedError2("ServerError") {
}
function githubRejectionProblem(status, message, retryAt) {
  if (retryAt !== undefined)
    return { code: "upstream", service: "github", retryable: true };
  if (status === 401 || status === 403)
    return { code: "forbidden", reason: message };
  return { code: "precondition", diagnostics: [preconditionDiagnostic(message)] };
}

class GitHubRejection extends DomainError {
  status;
  retryAt;
  constructor(status, message, retryAt) {
    super({ problem: githubRejectionProblem(status, message, retryAt), message });
    this.status = status;
    this.retryAt = retryAt;
  }
}
var makeGitHubClient = fnUntraced2(function* (transport, { timeoutMs = 20000, ...options } = {}, auth) {
  const clientOptions = {
    baseUrl: githubApiOrigin,
    apiVersion: githubApiVersion,
    userAgent: githubUserAgent,
    headers: { "content-type": "application/json" },
    followRedirects: false,
    decodeErrorBody: boundedErrorBody({ maxBytes: 8192, timeout: "2 seconds" }),
    ...options,
    fetch: yield* scopedFetch(transport, timeoutMs)
  };
  if (typeof auth === "object")
    return (yield* makeApp({ ...auth, clientOptions })).client;
  return yield* makeGitHub({ ...clientOptions, auth: auth || options.auth });
});
var execute = fn2("GitHub.request")(function* (transport, operation, token, send, { readOnlyGraphql = false, baseUrl = githubApiOrigin } = {}) {
  const clock = yield* Clock;
  let description = operation.split("?")[0] ?? operation;
  const method = operation.split(" ", 1)[0];
  const safeRead = method === "GET" || readOnlyGraphql;
  const maxAttempts = 3;
  let attempt = 0;
  const answered = gen3(function* () {
    attempt++;
    const client = yield* makeGitHubClient(transport, {
      baseUrl,
      beforeRequest: (request) => sync2(() => {
        description = `${request.method} ${new URL(request.url).pathname}`;
        return request;
      }),
      afterResponse: (response) => response.status === 404 && method === "GET" || safeRead && response.status >= 500 && attempt < maxAttempts ? fail6(new GitHubError({
        message: "GitHub request rejected",
        status: response.status,
        headers: response.headers
      })) : void_3
    }, token).pipe(mapError3(() => invalid3("Invalid GitHub client configuration")));
    const request = send(client);
    return yield* request.pipe(catch_2((error) => {
      if (error instanceof DomainError)
        return fail6(error);
      const { status, headers } = error;
      if (status === undefined)
        return fail6(upstream("github", `GitHub unreachable on ${description}`));
      if (status >= 200 && status < 300) {
        return fail6(upstream("github", `GitHub sent invalid JSON on ${description}`));
      }
      const detail = detailOf(error.data);
      const accepted = headers?.["x-accepted-github-permissions"];
      const message = `GitHub HTTP ${status} on ${description}${detail ? `: ${detail}` : ""}${accepted ? ` (GitHub accepts ${accepted})` : ""}`;
      if (status >= 400 && status < 500 && status !== 408) {
        const now = clock.currentTimeMillisUnsafe();
        const retryAt = status === 429 || status === 403 && rateLimited(message) ? parseRetryAfter(headers?.["retry-after"] ?? "", now) ?? now + 60000 : undefined;
        return fail6(new GitHubRejection(status, message, retryAt));
      }
      if (status >= 500 && safeRead)
        return fail6(new ServerError({ message }));
      return fail6(status >= 500 ? upstream("github", message) : domainError({ code: "precondition", diagnostics: [preconditionDiagnostic(message)] }, message));
    }));
  });
  return yield* answered.pipe(scoped2, retryTransient({
    attempts: maxAttempts,
    delay: 500,
    while: (failure) => failure._tag === "ServerError"
  }), catchTag2("ServerError", ({ message }) => upstream("github", message)));
});

// node_modules/@kjanat/effect-octokit/dist/graphql.mjs
var GraphQLIssue = Struct({
  message: String5,
  type: optional2(String5),
  path: optional2(ArraySchema(Union2([String5, Int]))),
  locations: optional2(ArraySchema(Struct({
    line: Int,
    column: Int
  }))),
  extensions: optional2(Record(String5, Unknown2))
});
var decodeEnvelope = decodeUnknownEffect2(Struct({
  data: optional2(Unknown2),
  errors: optional2(ArraySchema(GraphQLIssue))
}));
var GitHubGraphQLError = class extends TaggedError3()("GitHubGraphQLError", {
  message: String5,
  errors: ArraySchema(GraphQLIssue),
  partialData: optional2(Unknown2)
}) {
};
function graphql(...args) {
  if (isDocumentCall(args))
    return execute2(...args);
  const [op, input] = args;
  if (op.middlewares.length || op.kind !== "query" && op.kind !== "mutation")
    return fail6(new GitHubGraphQLError({
      message: "Expected a query or mutation without middleware",
      errors: []
    }));
  return encodeUnknownEffect2(op.variables)(input).pipe(flatMap3((variables) => execute2(op.document, op.result, variables, op.name)));
}
function isDocumentCall(args) {
  return typeof args[0] === "string";
}
var execute2 = fn2("GitHub.graphql")(function* (document, resultSchema, variables = {}, operationName) {
  const response = yield* (yield* GitHub).raw("POST /graphql", { data: {
    query: document,
    variables,
    operationName
  } });
  const envelope = yield* decodeEnvelope(response.data);
  if (envelope.errors?.length || !Object.hasOwn(envelope, "data"))
    return yield* new GitHubGraphQLError({
      message: envelope.errors?.[0]?.message ?? "Missing GraphQL response data",
      errors: envelope.errors ?? [],
      partialData: envelope.data
    });
  return yield* decodeUnknownEffect2(resultSchema)(envelope.data);
});
var PageInfoForward = Struct({
  hasNextPage: Boolean3,
  endCursor: NullOr(String5)
});
var PageInfoBackward = Struct({
  hasPreviousPage: Boolean3,
  startCursor: NullOr(String5)
});

// packages/github/src/graphql.ts
function githubGraphql(transport, token, operation, variables) {
  return execute(transport, "POST /graphql", token, (client) => graphql(operation, variables).pipe(provideService2(GitHub, client), catchTags2({
    SchemaError: (error) => fail6(invalidRequest(error)),
    GitHubGraphQLError: (error) => gen3(function* () {
      const reason = error.errors.map((issue) => issue.message).join("; ") || error.message;
      if (error.errors.some((issue) => rateLimited(issue.message, issue.type))) {
        return yield* new GitHubRejection(429, reason, (yield* currentTimeMillis2) + 60000);
      }
      return yield* precondition(reason);
    })
  })), { readOnlyGraphql: operation.kind === "query" });
}
// packages/github/src/transport.ts
function restRepository(name) {
  const parts = repositoryNameParts(name);
  return { owner: parts?.owner ?? "", repo: parts?.repository ?? "" };
}
function githubEndpoint(transport, token, route, ...args) {
  return restEndpoint(transport)(token, route, ...args);
}
function restEndpoint(transport, baseUrl = githubApiOrigin) {
  return (token, route, ...args) => execute(transport, route, token, (client) => client.request(route, ...args), { baseUrl }).pipe(flatMap3((response) => {
    if (response.status === 204)
      return succeed5(null);
    if (/json/i.test(response.headers["content-type"] ?? "") && response.data !== undefined) {
      return succeed5(response.data);
    }
    const data = response.data;
    return try_3({
      try: () => JSON.parse(data instanceof ArrayBuffer ? new TextDecoder().decode(data) : String(data)),
      catch: () => upstream("github", `GitHub sent invalid JSON on ${route}`)
    });
  }), catchIf2((error) => route.startsWith("GET ") && error instanceof GitHubRejection && error.status === 404, () => succeed5(null)));
}
class GitHubTransport extends Service()("beepboopbot/github/GitHubTransport") {
}

// packages/host/src/github-output.ts
import { appendFileSync } from "fs";

// packages/host/src/host-environment.ts
var hostEnvironmentSchema = looseStruct({
  GITHUB_OUTPUT: optional2(String5),
  GITHUB_ACTIONS: optional2(String5)
});
function hostEnvironment(environment = process.env) {
  return decodeSync(hostEnvironmentSchema, environment);
}
function inGitHubActions(environment = hostEnvironment()) {
  return environment.GITHUB_ACTIONS === "true";
}

// packages/host/src/github-output.ts
class OutputFailure extends TaggedError2("OutputFailure") {
}
function outputEntry(name, value) {
  if (!/^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(name)) {
    return fail2(new OutputFailure({ message: `Invalid output name: ${name}` }));
  }
  const marker = `value_${crypto.randomUUID()}`;
  return succeed2(`${name}<<${marker}
${value}
${marker}
`);
}
function writeOutput(name, value) {
  return suspend2(() => writeOutputTo(hostEnvironment().GITHUB_OUTPUT, name, value));
}
function writeOutputTo(file, name, value) {
  return gen3(function* () {
    if (!file)
      return yield* new OutputFailure({ message: "GITHUB_OUTPUT is required" });
    const entry = yield* fromResult2(outputEntry(name, value));
    yield* try_3({
      try: () => appendFileSync(file, entry),
      catch: (error) => new OutputFailure({ message: error instanceof Error ? error.message : String(error) })
    });
  });
}

// packages/host/src/main.ts
function message(error) {
  if (!(error instanceof Error))
    return String(error);
  const parts = [];
  for (let current = error, depth = 0;current instanceof Error && depth < 8; depth++) {
    const text = current.message;
    if (text && !parts.some((part) => part.includes(text)))
      parts.push(text);
    current = current.cause;
  }
  return parts.join(": ");
}
function failureReport(cause) {
  if (hasDies2(cause))
    return pretty(cause);
  const report = cause.reasons.filter(isFailReason2).map((reason) => message(reason.error)).join(`
`);
  return report || pretty(cause);
}
function annotation(report) {
  return `::error::${report.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll(`
`, "%0A")}`;
}
async function runMain(program) {
  const exit = await runPromiseExit2(program);
  if (isSuccess3(exit))
    return;
  if (hasInterruptsOnly2(exit.cause)) {
    process.exitCode = 130;
    return;
  }
  const report = failureReport(exit.cause);
  console.error(inGitHubActions() ? annotation(report) : report);
  process.exitCode = 1;
}

// packages/kernel/src/http/fetcher.ts
var platformFetch = (input, init) => fetch(input, init);

// packages/actions/src/upload-release-assets.ts
function emptyStarter(asset) {
  return asset.state === "starter" && asset.size === 0 && asset.digest === null;
}
async function workspaceFile(root, path) {
  if (isAbsolute(path))
    throw new Error(`Expected a workspace-relative path: ${path}`);
  const resolved = await realpath(resolve3(root, path));
  const local = relative(root, resolved);
  if (local === ".." || local.startsWith(`..${sep}`) || isAbsolute(local) || !(await stat(resolved)).isFile()) {
    throw new Error(`Expected a regular file inside the workspace: ${path}`);
  }
  return resolved;
}
async function stageAssets(env, workspace, directory) {
  if (!!env.ASSETS === !!env.MANIFEST_FILE)
    throw new Error("Set exactly one of assets or manifest-file");
  const root = await realpath(workspace);
  const source = env.MANIFEST_FILE ? await readFile(await workspaceFile(root, env.MANIFEST_FILE), "utf8") : env.ASSETS ?? "";
  const entries = parseAssetManifest(source, assetManifestFormat(env.MANIFEST_FORMAT), env.MANIFEST_FILE);
  const files = [];
  for (const [index, entry] of entries.entries()) {
    const sourceFile = await workspaceFile(root, entry.asset);
    const name = entry.name ?? basename2(entry.asset);
    const snapshot = join3(directory, String(index));
    await copyFile(sourceFile, snapshot, constants.COPYFILE_FICLONE);
    const hash = createHash("sha256");
    await pipeline(createReadStream(snapshot), hash);
    const sha256 = hash.digest("hex");
    if (entry.sha256 && sha256 !== entry.sha256)
      throw new Error(`SHA-256 mismatch for ${entry.asset}`);
    const body = Bun.file(snapshot, { type: Bun.file(name).type || "application/octet-stream" });
    files.push({ name, body, label: entry.label, digest: `sha256:${sha256}` });
  }
  return files;
}
var verifyReceipt = fnUntraced2(function* (value, file, expectedId) {
  const receipt = yield* decodeUnknownEffect2(uploadedReleaseAssetSchema)(value);
  if (expectedId !== undefined && receipt.id !== expectedId)
    return yield* fail10("GitHub returned a different asset ID");
  if (receipt.name !== file.name) {
    return yield* fail10(`GitHub renamed ${file.name} to ${receipt.name}; use that uploaded name in the manifest`);
  }
  if (receipt.state !== "uploaded" || receipt.digest !== file.digest || receipt.size !== file.body.size) {
    return yield* fail10(`GitHub returned a different digest, size, or state for ${file.name}`);
  }
  if (file.label !== undefined && receipt.label !== file.label) {
    return yield* fail10(`GitHub did not apply the label for ${file.name}`);
  }
});
var upload = fn2("uploadDraftAsset")(function* (transport, repository, releaseId, token, file, interrupted) {
  const client = yield* makeGitHubClient(transport, {
    timeoutMs: 30 * 60000,
    auth: token,
    decodeErrorBody: () => undefined_2
  });
  const result = yield* client.request("POST /repos/{owner}/{repo}/releases/{release_id}/assets", {
    ...restRepository(repository),
    release_id: releaseId,
    name: file.name,
    label: file.label,
    body: file.body,
    headers: { "content-type": file.body.type }
  }).pipe(result2);
  if (result._tag === "Failure") {
    const { status } = result.failure;
    if (status === undefined) {
      return yield* new ActionFailure({ message: `Lost GitHub response uploading ${file.name}`, retryable: true });
    }
    if (status >= 200 && status < 300) {
      return yield* new ActionFailure({ message: `Unreadable upload receipt for ${file.name}`, retryable: true });
    }
    if (status === 502)
      interrupted.add(file.name);
    return yield* new ActionFailure({
      message: `GitHub HTTP ${status} uploading ${file.name}`,
      retryable: status >= 500 || status === 422 || status === 408
    });
  }
  yield* verifyReceipt(result.success.data, file);
}, scoped2);
function draftContext(env, transport) {
  return gen3(function* () {
    const repository = yield* fromResult2(required(env, "GITHUB_REPOSITORY"));
    const token = yield* fromResult2(required(env, "GH_TOKEN"));
    const id = yield* fromResult2(required(env, "DRAFT_RELEASE_ID"));
    if (!validRepository(repository)) {
      return yield* fail10("Invalid GITHUB_REPOSITORY");
    }
    if (!/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))
      return yield* fail10("Invalid release-id");
    const tag = yield* fromResult2(required(env, "DRAFT_RELEASE_TAG"));
    const releasePath = `/repos/${repository}/releases/${id}`;
    const releaseParams = { ...restRepository(repository), release_id: Number(id) };
    const readDraft = gen3(function* () {
      const release = yield* decodeUnknownEffect2(draftReleaseUploadSchema)(yield* githubEndpoint(transport, token, "GET /repos/{owner}/{repo}/releases/{release_id}", releaseParams));
      if (!release.draft || release.id !== Number(id) || release.tag_name !== tag) {
        return yield* fail10(`Release ${id} is not the requested draft`);
      }
      const endpoint = release.upload_url.replace(/\{\?name,label\}$/, "");
      if (endpoint.toLowerCase() !== `${githubUploadsOrigin}${releasePath}/assets`.toLowerCase()) {
        return yield* fail10("Unexpected GitHub upload URL for this release");
      }
      return release;
    });
    return { repository, token, id, releaseParams, readDraft };
  });
}
var getDraftRelease = fn2("getDraftRelease")(function* (env, transport = platformFetch) {
  const context = yield* draftContext(env, transport);
  const release = yield* context.readDraft;
  yield* writeOutputTo(env.GITHUB_OUTPUT, "release-id", context.id);
  yield* writeOutputTo(env.GITHUB_OUTPUT, "upload-url", release.upload_url);
});
var uploadReleaseAssets = fn2("uploadReleaseAssets")(function* (env, transport = platformFetch) {
  const workspace = yield* fromResult2(required(env, "GITHUB_WORKSPACE"));
  const context = yield* draftContext(env, transport);
  const { repository, token, id, releaseParams } = context;
  if (id !== env.REQUESTED_RELEASE_ID) {
    return yield* fail10("release-id differs from the ID of this execution's draft release");
  }
  const directory = yield* acquireRelease2(attemptAsync(() => mkdtemp(join3(tmpdir(), "beepboop-assets-"))), (path) => promise2(() => rm(path, { recursive: true, force: true })));
  const files = yield* attemptAsync(() => stageAssets(env, workspace, directory));
  const interrupted = new Set;
  const reconcile = gen3(function* () {
    yield* context.readDraft;
    const existing = new Map;
    for (let page = 1;; page++) {
      const values = yield* decodeUnknownEffect2(ArraySchema(uploadedReleaseAssetSchema))(yield* githubEndpoint(transport, token, "GET /repos/{owner}/{repo}/releases/{release_id}/assets", {
        ...releaseParams,
        per_page: 100,
        page
      }));
      for (const asset of values)
        existing.set(asset.name, asset);
      if (values.length < 100)
        break;
    }
    for (const file of files) {
      const remote = existing.get(file.name);
      if (remote && emptyStarter(remote)) {
        if (interrupted.has(file.name))
          continue;
        return yield* new ActionFailure({
          message: `Upload of ${file.name} is still incomplete (asset ID ${remote.id}). Retry after the active upload finishes; if its uploader stopped, remove the empty starter and rerun.`,
          retryable: true
        });
      }
      if (remote && (remote.state !== "uploaded" || remote.digest !== file.digest || remote.size !== file.body.size)) {
        return yield* fail10(`Existing asset ${file.name} has a different digest, size, or incomplete upload (asset ID ${remote.id})`);
      }
    }
    for (const file of files) {
      const remote = existing.get(file.name);
      if (!remote || remote.state === "starter") {
        if (remote) {
          const params = { ...restRepository(repository), asset_id: remote.id };
          const current = yield* decodeUnknownEffect2(NullOr(uploadedReleaseAssetSchema))(yield* githubEndpoint(transport, token, "GET /repos/{owner}/{repo}/releases/assets/{asset_id}", params));
          if (!current || current.id !== remote.id || current.name !== file.name || !emptyStarter(current)) {
            return yield* new ActionFailure({
              message: `Asset ${remote.id} changed during upload recovery`,
              retryable: true
            });
          }
          yield* githubEndpoint(transport, token, "DELETE /repos/{owner}/{repo}/releases/assets/{asset_id}", params);
        }
        interrupted.delete(file.name);
        yield* upload(transport, repository, Number(id), token, file, interrupted);
      } else if (file.label !== undefined && remote.label !== file.label) {
        const receipt = yield* githubEndpoint(transport, token, "PATCH /repos/{owner}/{repo}/releases/assets/{asset_id}", {
          ...restRepository(repository),
          asset_id: remote.id,
          label: file.label
        });
        yield* verifyReceipt(receipt, file, remote.id);
      }
    }
  });
  yield* reconcile.pipe(retryTransient({ attempts: 3, delay: 1000, while: (e) => e instanceof ActionFailure && e.retryable === true }));
}, scoped2);
if (import.meta.main) {
  if (process.argv[2] === "draft")
    await runMain(getDraftRelease(process.env));
  else
    await runMain(uploadReleaseAssets(process.env));
}
export {
  getDraftRelease,
  uploadReleaseAssets
};

//# debugId=92804525D3D922F364756E2164756E21
//# sourceMappingURL=upload-release-assets.ts.map
