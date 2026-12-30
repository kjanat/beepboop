// @bun
import { ArraySchema, BaseProto, Boolean, Class, ClockRef, DateTimeUtcFromString, DisablePropagation, DomainError, Done, Finite, IllegalArgumentError, Int, Literal, Literals, NodeInspectSymbol, NonEmptyArray, NonEmptyString, NullOr, Number as Number$1, PipeInspectableProto, Pointer, Prototype, Record, Redacted as Redacted$1, RedactedFromValue, Reference, SchemaError, Scope, Service, String as String$1, String$1 as String$2, Struct, TaggedError as TaggedError$1, TaggedError$1 as TaggedError, TracerEnabled as TracerEnabled$1, TracerTimingEnabled as TracerTimingEnabled$1, Transformation, Tuple$1 as Tuple, Union, Unknown, _await, abortSignal, acquireUseRelease, addFinalizer, addFinalizerExit, andThen as andThen$1, andThen$1 as andThen, applyToSelfOrLastLinkEncoding, args, array, as, asEquivalence, asSome, asVoid, asVoidAll, assignProperty, brand, cached, callback, callbackNoSignal, catchCause as catchCause$1, catchDefect, catchDone, catchEager, catchIf as catchIf$2, catchTag, catchTags, catch_ as catch_$1, clockWith, close, constFalse, constTrue, constVoid, constant, context, contextWith, decodeTo$1 as decodeTo, decodeUnknownEffect as decodeUnknownEffect$1, decodeUnknownEffect$1 as decodeUnknownEffect, decodeUnknownOption, decodeUnknownSync, die, domainError, done, doneExitFromCause, doneUnsafe, dual, effect, empty as empty$8, encodeUnknownEffect, endSpanUnsafe, ensuring as ensuring$2, equals, evaluate, exit, exitFail, exitFailCause, exitInterrupt as exitInterrupt$1, exitSucceed, exitVoid, exitZipRight, fail as fail$2, fail$1 as fail$5, fail$2 as fail$4, fail$3, failCause as failCause$2, failCause$1 as failCause$3, fiberInterrupt, fiberJoin, fiberRunIn, filterDisablePropagation, filterDone, findRecoverableError, flatMap as flatMap$3, flatMap$1 as flatMap$2, flatMapEager, flatten, fn, fnUntraced, forever, forkChild, forkDetach, forkIn, forkUnsafe, format, fromIterable as fromIterable$2, fromNullishOr, fromReasons, fromResult, gen, get as get$1, getCurrentFiber, getIndexSignatureKeys, getOrUndefined$1, getOrUndefined$2 as getOrUndefined, getStackTraceLimit, hasInterrupts, hasProperty, hash, identity, ignoreCause, interrupt as interrupt$2, interrupt$1, invalid, invalidRequest as invalidRequest$1, isCanonicalArrayIndex, isDieReason, isDone, isDoneCause, isFailReason, isFailure as isFailure$1, isFailure$1 as isFailure, isGreaterThan, isGreaterThanOrEqualTo, isInt, isMaxLength, isNone, isNumber, isObject, isPattern, isReadonlyArrayNonEmpty, isRedacted, isString, isSuccess as isSuccess$1, isSuccess$1 as isSuccess, isTagged, make as make$14, make$1 as make$12, make$2 as make$15, make$3 as make$13, makeDieReason, makeEquivalence as makeEquivalence$2, makeFailReason, makeLatch, makeLatchUnsafe, makePrimitive, makeSpan, makeSpanUnsafe, makeUnsafe as makeUnsafe$2, makeUnsafe$1 as makeUnsafe$3, map as map$2, map$1 as map$3, mapEager, mapError as mapError$2, mapInput, matchCauseEffect, memoize, merge as merge$2, modifyDelay, mutableArray, mutableStruct, never, none, of, omit$1 as omit, onError, onExit as onExit$1, onExitPrimitive as onExitPrimitive$1, onExitPrimitive$1 as onExitPrimitive, onExitUnsafe, onInterrupt, optional, optionalKey, orElseSucceed, passthrough, pipeArguments, precondition, preconditionDiagnostic, promise, provide as provide$1, provide$1 as provide, provideContext, provideService, provideServiceEffect, raceFirst, re2, reasonAnnotations, recurs, redact as redact$2, retry, runFork, runForkWith, runPromise, runSync, scope as scope$1, scope$1 as scope, scopeAddFinalizer, scoped, seconds, serviceOption, setStackTraceLimit, sleep, some, sort, squash, strictEqual, string, stringOrRedacted, structure, succeed as succeed$2, succeed$1, succeed$2 as succeed$3, succeedNone, suspend as suspend$3, suspend$1 as suspend$2, symbol, symbol$1, symbolRedactable, sync as sync$1, sync$1 as sync, tap, timeout, toCodecStringTree, toEncoded$1 as toEncoded, toEpochMillis, toJson, toMillis, transformEffect, tryPromise, try_ as try_$1, try_$1 as try_, undefined_, uninterruptible, uninterruptibleMask as uninterruptibleMask$1, uninterruptibleMask$1 as uninterruptibleMask, unknown, updateContext, updateService, upstream, useSpan, value, void_ as void_$1, void_$1 as void_$2, void_$2 as void_, whileLoop, withFiber as withFiber$1, withFiber$1 as withFiber, withParentSpan, yieldNow } from "./host-environment-545115b8.js";
import { Clock, currentTimeMillis } from "./workflow-commands-b11861dd.js";
import { countSchema, shaSchema, textSchema } from "./schema-result-5a8a4d5e.js";
import { parseRetryAfter, repositoryNameParts, retryTransient } from "./main-33381546.js";
import "./compact-edit-56719062.js";
// node_modules/effect/dist/internal/count.js
/**
* Normalizes a collection count to a non-negative integer. `NaN` and
* non-positive values become `0`; positive infinity is preserved.
*
* @internal
*/
const normalize = (n) => n > 0 ? Math.floor(n) : 0;
/**
* Normalizes a collection count to an integer greater than or equal to `1`.
*
* @internal
*/
const normalizeNonEmpty = (n) => Math.max(1, normalize(n));
// node_modules/effect/dist/Tuple.js
/**
* Creates an `Equivalence` for tuples by comparing corresponding elements
* using the provided per-position `Equivalence`s. Two tuples are equivalent
* when all their corresponding elements are equivalent.
*
* **When to use**
*
* Use when you need an `Equivalence` to compare tuples element-by-element.
*
* **Details**
*
* This is an alias of `Equivalence.Tuple`.
*
* **Example** (Comparing tuples for equivalence)
*
* ```ts import.meta.vitest
* import { Equivalence, Tuple } from "effect"
*
* const eq = Tuple.makeEquivalence([
*   Equivalence.strictEqual<string>(),
*   Equivalence.strictEqual<number>()
* ])
*
* eq(["Alice", 30], ["Alice", 30]) // => true
* eq(["Alice", 30], ["Bob", 30]) // => false
* ```
*
* @see {@link makeOrder} – create an `Order` for tuples
* @stability stable
* @category instances
* @since 4.0.0
*/
const makeEquivalence$1 = Tuple;
// node_modules/effect/dist/Iterable.js
/**
* Gets the first element of an `Iterable` without returning an `Option`.
*
* **When to use**
*
* Use when the `Iterable` is known to be non-empty and direct access to the
* first element is preferred over handling `Option.none`.
*
* **Gotchas**
*
* Throws if the `Iterable` is empty.
*
* **Example** (Getting the first element unsafely)
*
* ```ts import.meta.vitest
* import { Iterable } from "effect"
*
* const numbers = [1, 2, 3]
* Iterable.headUnsafe(numbers) // => 1
*
* const letters = "hello"
* Iterable.headUnsafe(letters) // => "h"
*
* // Iterable.headUnsafe(Iterable.empty<number>())
* // throws Error: "headUnsafe: empty iterable"
*
* // Use only when you're certain the iterable is non-empty
* const nonEmpty = Iterable.range(1, 10)
* Iterable.headUnsafe(nonEmpty) // => 1
* ```
*
* @stability stable
* @category getters
* @since 4.0.0
*/
const headUnsafe = (self) => {
	for (const a of self) return a;
	throw new Error("headUnsafe: empty iterable");
};
// node_modules/effect/dist/Record.js
/**
* Checks whether a given `key` exists in a record.
*
* **Example** (Checking key membership)
*
* ```ts import.meta.vitest
* import { Record } from "effect"
*
* Record.has({ a: 1, b: 2 }, "a") // => true
* Record.has(Record.empty<string>(), "c") // => false
* ```
*
* @stability stable
* @category predicates
* @since 2.0.0
*/
const has = /*#__PURE__*/ dual(2, (self, key) => Object.hasOwn(self, key));
/**
* Retrieves the keys of a given record as an array.
*
* **Example** (Getting record keys)
*
* ```ts import.meta.vitest
* import { Record } from "effect"
*
* Record.keys({ a: 1, b: 2, c: 3 }) // => ["a", "b", "c"]
* ```
*
* @stability stable
* @category getters
* @since 2.0.0
*/
const keys$1 = (self) => Object.keys(self);
/**
* Checks whether all the keys and values in one record are also found in another record.
* Uses the provided equivalence function to compare values.
*
* **Example** (Checking subrecords with a custom equivalence)
*
* ```ts import.meta.vitest
* import { Equivalence, Record } from "effect"
*
* const isSubrecord = Record.isSubrecordBy(
*   Equivalence.make<string>((self, that) => self.toLowerCase() === that.toLowerCase())
* )
*
* const required: Record.ReadonlyRecord<string, string> = { role: "Admin" }
* const available: Record.ReadonlyRecord<string, string> = {
*   role: "admin",
*   status: "active"
* }
*
* isSubrecord(required, available) // => true
* isSubrecord({ role: "Admin", status: "inactive" }, available) // => false
* isSubrecord(required, { role: "editor", status: "active" }) // => false
* ```
*
* @stability stable
* @category predicates
* @since 2.0.0
*/
const isSubrecordBy = (equivalence) => dual(2, (self, that) => {
	for (const key of keys$1(self)) if (!has(that, key) || !equivalence(self[key], that[key])) return false;
	return true;
});
/**
* Create an `Equivalence` for records using the provided `Equivalence` for values.
* Two records are considered equivalent if they have the same keys and their corresponding values are equivalent.
*
* **Example** (Comparing records with a value equivalence)
*
* ```ts import.meta.vitest
* import { Equal, Record } from "effect"
*
* const recordEquivalence = Record.makeEquivalence(Equal.asEquivalence<number>())
*
* recordEquivalence({ a: 1, b: 2 }, { a: 1, b: 2 }) // => true
* recordEquivalence({ a: 1, b: 2 }, { a: 1, b: 3 }) // => false
* ```
*
* @stability stable
* @category instances
* @since 4.0.0
*/
const makeEquivalence = (equivalence) => {
	const is = isSubrecordBy(equivalence);
	return (self, that) => is(self, that) && is(that, self);
};
// node_modules/effect/dist/References.js
/**
* Context reference for controlling whether tracing is enabled globally. When set to false,
* spans will not be registered with the tracer and tracing overhead is minimized.
*
* **When to use**
*
* Use to disable or re-enable span registration in the current context.
*
* **Example** (Toggling tracing)
*
* ```ts import.meta.vitest
* import { Effect, References } from "effect"
*
* const tracingControl = Effect.gen(function*() {
*   // Check if tracing is enabled (default is true)
*   const current = yield* References.TracerEnabled
*
*   // Disable tracing globally
*   const disabled = yield* Effect.provideService(
*     References.TracerEnabled,
*     References.TracerEnabled,
*     false
*   )
*
*   // Re-enable tracing
*   const enabled = yield* Effect.provideService(
*     References.TracerEnabled,
*     References.TracerEnabled,
*     true
*   )
*
*   return [current, disabled, enabled]
* })
*
* await Effect.runPromise(tracingControl) // => [true, false, true]
* ```
*
* @stability stable
* @category references
* @since 4.0.0
*/
const TracerEnabled = TracerEnabled$1;
/**
* Context reference for controlling whether trace timing is enabled globally. When set
* to false, spans will not contain timing information (trace time will always
* be set to zero).
*
* **When to use**
*
* Use to disable or re-enable timing capture for spans in the current context.
*
* **Example** (Toggling trace timing)
*
* ```ts import.meta.vitest
* import { Effect, References } from "effect"
*
* const tracingControl = Effect.gen(function*() {
*   // Check if trace timing is enabled (default is true)
*   const current = yield* References.TracerTimingEnabled
*
*   // Disable trace timing globally
*   const disabled = yield* Effect.provideService(
*     References.TracerTimingEnabled,
*     References.TracerTimingEnabled,
*     false
*   )
*
*   // Re-enable trace timing
*   const enabled = yield* Effect.provideService(
*     References.TracerTimingEnabled,
*     References.TracerTimingEnabled,
*     true
*   )
*
*   return [current, disabled, enabled]
* })
*
* await Effect.runPromise(tracingControl) // => [true, false, true]
* ```
*
* @stability stable
* @category references
* @since 4.0.0
*/
const TracerTimingEnabled = TracerTimingEnabled$1;
// node_modules/effect/dist/MutableHashMap.js
const TypeId$16 = "~effect/MutableHashMap";
const MutableHashMapProto = {
	[TypeId$16]: TypeId$16,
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
/**
* Creates an empty MutableHashMap.
*
* **When to use**
*
* Use to create a fresh mutable map before adding entries over time.
*
* **Details**
*
* Each call returns a new empty map instance.
*
* **Example** (Creating an empty map)
*
* ```ts import.meta.vitest
* import { MutableHashMap } from "effect"
*
* const map = MutableHashMap.empty<string, number>()
*
* // Add some entries
* MutableHashMap.set(map, "key1", 42)
* MutableHashMap.set(map, "key2", 100)
*
* MutableHashMap.size(map) // => 2
* ```
*
* @see {@link make} for creating a map from explicit entries
* @see {@link fromIterable} for creating a map from an iterable of entries
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const empty$7 = () => {
	const self = Object.create(MutableHashMapProto);
	self.backing = /* @__PURE__ */ new Map();
	self.buckets = /* @__PURE__ */ new Map();
	return self;
};
/**
* Looks up a key in the `MutableHashMap` safely.
*
* **When to use**
*
* Use to safely read a `MutableHashMap` value for a key as an `Option`.
*
* **Details**
*
* Returns `Some(value)` when an equal key is present and `None` when the key is
* absent.
*
* **Example** (Getting a value)
*
* ```ts import.meta.vitest
* import { MutableHashMap, Option } from "effect"
*
* const map = MutableHashMap.make(["key1", 42], ["key2", 100])
*
* MutableHashMap.get(map, "key1") // => Option.some(42)
* MutableHashMap.get(map, "key3") // => Option.none()
*
* // Pipe-able version
* MutableHashMap.get("key1")(map) // => Option.some(42)
* ```
*
* @see {@link has} for checking only whether a key is present
* @see {@link set} for inserting or replacing a value by key
*
* @stability stable
* @category getters
* @since 2.0.0
*/
const get = /*#__PURE__*/ dual(2, (self, key) => {
	if (self.backing.has(key)) return some(self.backing.get(key));
	else if (isSimpleKey(key)) return none();
	const hash$3 = hash(key);
	const bucket = self.buckets.get(hash$3);
	if (bucket === void 0) return none();
	return getFromBucket(self, bucket, key);
});
const isSimpleKey = (u) => typeof u !== "object" && typeof u !== "function";
/**
* Returns an iterable over the keys in the `MutableHashMap`.
*
* **When to use**
*
* Use to iterate over the keys currently stored in a mutable hash map.
*
* **Example** (Reading keys)
*
* ```ts import.meta.vitest
* import { MutableHashMap } from "effect"
*
* const map = MutableHashMap.make(
*   ["apple", 1],
*   ["banana", 2],
*   ["cherry", 3]
* )
*
* Array.from(MutableHashMap.keys(map)) // => ["apple", "banana", "cherry"]
* ```
*
* @see {@link values} for iterating over stored values
* @see {@link has} for checking one key without iterating
*
* @stability stable
* @category getters
* @since 3.8.0
*/
const keys = (self) => self.backing.keys();
const getFromBucket = (self, bucket, key) => {
	for (let i = 0, len = bucket.length; i < len; i++) if (equals(key, bucket[i])) {
		const refKey = bucket[i];
		return some(self.backing.get(refKey));
	}
	return none();
};
/**
* Sets a key-value pair in the MutableHashMap, mutating the map in place.
* If the key already exists, its value is updated.
*
* **When to use**
*
* Use to insert a new `MutableHashMap` entry or replace an existing entry in
* place.
*
* **Example** (Setting key-value pairs)
*
* ```ts import.meta.vitest
* import { MutableHashMap, Option } from "effect"
*
* const map = MutableHashMap.empty<string, number>()
*
* // Add new entries
* MutableHashMap.set(map, "key1", 42)
* MutableHashMap.set(map, "key2", 100)
*
* MutableHashMap.get(map, "key1") // => Option.some(42)
* MutableHashMap.size(map) // => 2
*
* // Update existing entry
* MutableHashMap.set(map, "key1", 999)
* MutableHashMap.get(map, "key1") // => Option.some(999)
*
* // Pipe-able version
* MutableHashMap.set("key3", 300)(map)
* MutableHashMap.size(map) // => 3
* ```
*
* @see {@link modify} for updating an existing value with a function
* @see {@link modifyAt} for setting or removing based on the current optional value
* @see {@link remove} for deleting an entry by key
*
* @stability stable
* @category mutations
* @since 2.0.0
*/
const set$1 = /*#__PURE__*/ dual(3, (self, key, value) => {
	if (self.backing.has(key) || isSimpleKey(key)) {
		self.backing.set(key, value);
		return self;
	}
	const hash$4 = hash(key);
	const bucket = self.buckets.get(hash$4);
	if (bucket === void 0) {
		self.buckets.set(hash$4, [key]);
		self.backing.set(key, value);
		return self;
	}
	let refKey = getRefKey(bucket, key);
	if (refKey === void 0) {
		bucket.push(key);
		refKey = key;
	}
	self.backing.set(refKey, value);
	return self;
});
const getRefKey = (bucket, key) => {
	for (let i = 0, len = bucket.length; i < len; i++) if (equals(key, bucket[i])) return bucket[i];
};
/**
* Removes the specified key from the MutableHashMap, mutating the map in place.
* If the key doesn't exist, the map remains unchanged.
*
* **When to use**
*
* Use to delete one key from a mutable hash map in place.
*
* **Example** (Removing a key)
*
* ```ts import.meta.vitest
* import { MutableHashMap } from "effect"
*
* const map = MutableHashMap.make(
*   ["key1", 42],
*   ["key2", 100],
*   ["key3", 200]
* )
*
* MutableHashMap.size(map) // => 3
*
* // Remove existing key
* MutableHashMap.remove(map, "key2")
* MutableHashMap.size(map) // => 2
* MutableHashMap.has(map, "key2") // => false
*
* // Remove non-existent key (no effect)
* MutableHashMap.remove(map, "nonexistent")
* MutableHashMap.size(map) // => 2
*
* // Pipe-able version
* MutableHashMap.remove("key1")(map)
* MutableHashMap.size(map) // => 1
* ```
*
* @see {@link clear} for removing all entries
* @see {@link modifyAt} for conditionally removing based on the current value
*
* @stability stable
* @category mutations
* @since 2.0.0
*/
const remove$1 = /*#__PURE__*/ dual(2, (self, key_) => {
	if (isSimpleKey(key_)) {
		self.backing.delete(key_);
		return self;
	}
	const hash$2 = hash(key_);
	const bucket = self.buckets.get(hash$2);
	if (bucket === void 0) return self;
	for (let i = 0, len = bucket.length; i < len; i++) {
		const bkey = bucket[i];
		if (bkey === key_ || equals(key_, bkey)) {
			self.backing.delete(bkey);
			bucket.splice(i, 1);
			break;
		}
	}
	if (bucket.length === 0) self.buckets.delete(hash$2);
	return self;
});
/**
* Returns the number of key-value pairs in the MutableHashMap.
*
* **When to use**
*
* Use to read how many entries are currently stored in the mutable hash map.
*
* **Example** (Checking map size)
*
* ```ts import.meta.vitest
* import { MutableHashMap } from "effect"
*
* const map = MutableHashMap.empty<string, number>()
* MutableHashMap.size(map) // => 0
*
* MutableHashMap.set(map, "key1", 42)
* MutableHashMap.set(map, "key2", 100)
* MutableHashMap.size(map) // => 2
*
* MutableHashMap.remove(map, "key1")
* MutableHashMap.size(map) // => 1
*
* MutableHashMap.clear(map)
* MutableHashMap.size(map) // => 0
* ```
*
* @see {@link isEmpty} for checking whether the map has no entries
*
* @stability stable
* @category getters
* @since 2.0.0
*/
const size = (self) => self.backing.size;
// node_modules/effect/dist/Fiber.js
/**
* Joins a fiber, blocking until it completes. If the fiber succeeds,
* returns its value. If it fails, the error is propagated.
*
* **When to use**
*
* Use when you need a forked fiber's failure to fail the current Effect because
* that fiber is part of the current workflow.
*
* **Details**
*
* Interrupting the waiting fiber only stops the wait; it does not itself
* interrupt the awaited fiber. Existing parent-child lifetime rules still
* apply.
*
* **Gotchas**
*
* Joining a failed fiber propagates the fiber's Cause. Use {@link await_ await} when
* you need to inspect the `Exit` instead of failing.
*
* **Example** (Joining a fiber)
*
* ```ts import.meta.vitest
* import { Effect, Fiber } from "effect"
*
* const program = Effect.gen(function*() {
*   const fiber = yield* Effect.forkChild(Effect.succeed(42))
*   return yield* Fiber.join(fiber)
* })
*
* const actual = await Effect.runPromise(program)
* actual // => 42
* ```
*
* @see {@link await_ await} for inspecting the fiber outcome as an Exit
*
* @stability stable
* @category combinators
* @since 2.0.0
*/
const join = fiberJoin;
/**
* Interrupts a fiber, causing it to stop executing and clean up any
* acquired resources.
*
* **When to use**
*
* Use when you need to cancel a forked fiber and wait for its cleanup to
* complete.
*
* **Details**
*
* The returned Effect completes only after the interrupted fiber has completed.
*
* **Gotchas**
*
* Interruption is cooperative. A fiber can continue running while it is inside
* uninterruptible work or finalizers.
*
* **Example** (Interrupting a fiber)
*
* ```ts import.meta.vitest
* import { Effect, Fiber } from "effect"
*
* const program = Effect.gen(function*() {
*   const fiber = yield* Effect.forkChild(
*     Effect.delay("1 second")(Effect.succeed(42))
*   )
*   yield* Fiber.interrupt(fiber)
* })
*
* await Effect.runPromise(program)
* ```
*
* @see {@link interruptAs} for specifying the interrupting fiber ID
* @see {@link await_ await} for observing the interrupted fiber's Exit
*
* @stability stable
* @category interruption
* @since 2.0.0
*/
const interrupt = fiberInterrupt;
/**
* Adds a fiber to a `Scope` and returns the same fiber.
*
* **When to use**
*
* Use when a manually managed fiber should be interrupted when a Scope closes.
*
* **Details**
*
* When the scope is closed, the fiber is interrupted. If the scope is already
* closed, the fiber is interrupted immediately.
*
* **Gotchas**
*
* This does not wait for the fiber to complete. It only registers the
* interruption finalizer and returns the same fiber.
*
* @see {@link interrupt} for interrupting and waiting for completion
*
* @stability stable
* @category resource management
* @since 4.0.0
*/
const runIn = fiberRunIn;
// node_modules/effect/dist/MutableList.js
/**
* Mutable lists for collecting ordered values and draining them from the front.
* A `MutableList<A>` can append values to the end, prepend values to the
* beginning, take one or more values from the front, inspect its contents as an
* array, filter values, remove values, and clear itself. All operations update
* the same list object in place and keep its `length` field current. Taking
* from an empty list returns the `Empty` symbol.
*
* @stability stable
* @since 4.0.0
*/
/**
* Defines the unique symbol used to represent an empty result when taking elements from a MutableList.
* This symbol is returned by `take` when the list is empty, allowing for safe type checking.
*
* **When to use**
*
* Use to detect that `take` returned no element before handling the result as a
* list item.
*
* **Example** (Checking for empty results)
*
* ```ts import.meta.vitest
* import { MutableList } from "effect"
*
* const list = MutableList.make<string>()
*
* MutableList.take(list) === MutableList.Empty // => true
* ```
*
* @stability stable
* @category symbols
* @since 4.0.0
*/
const Empty$1 = /*#__PURE__*/ Symbol.for("effect/MutableList/Empty");
/**
* Creates an empty MutableList.
*
* **Example** (Creating an empty mutable list)
*
* ```ts import.meta.vitest
* import { MutableList } from "effect"
*
* const list = MutableList.make<string>()
*
* list.length // => 0
* MutableList.append(list, "first")
* MutableList.take(list) // => "first"
* list.length // => 0
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const make$11 = () => ({
	head: void 0,
	tail: void 0,
	length: 0
});
const compactHead = (self) => {
	const head = self.head;
	if (head.offset >= 1024 && head === self.tail && head.mutable && (head.array.length - head.offset) * 8 <= head.offset) self.head = self.tail = {
		array: head.array.slice(head.offset),
		mutable: true,
		offset: 0,
		next: void 0
	};
};
const emptyBucket = () => ({
	array: [],
	mutable: true,
	offset: 0,
	next: void 0
});
/**
* Appends an element to the end of the MutableList.
* This operation is optimized for high-frequency usage.
*
* **Example** (Appending elements)
*
* ```ts import.meta.vitest
* import { MutableList } from "effect"
*
* const list = MutableList.make<number>()
* MutableList.append(list, 1)
* MutableList.append(list, 2)
* MutableList.append(list, 3)
*
* MutableList.toArray(list) // => [1, 2, 3]
* list.length // => 3
* ```
*
* @stability stable
* @category mutations
* @since 2.0.0
*/
const append = (self, message) => {
	if (!self.tail) self.head = self.tail = emptyBucket();
	else if (!self.tail.mutable) {
		self.tail.next = emptyBucket();
		self.tail = self.tail.next;
	}
	self.tail.array.push(message);
	self.length++;
};
/**
* Removes all elements from the MutableList, resetting it to an empty state.
* This operation is highly optimized and releases all internal memory.
*
* **Example** (Clearing a mutable list)
*
* ```ts import.meta.vitest
* import { MutableList } from "effect"
*
* const list = MutableList.make<number>()
* MutableList.appendAll(list, [1, 2, 3, 4, 5])
*
* MutableList.clear(list)
*
* MutableList.toArray(list) // => []
* list.length // => 0
* MutableList.take(list) === MutableList.Empty // => true
* ```
*
* @stability stable
* @category mutations
* @since 4.0.0
*/
const clear = (self) => {
	self.head = self.tail = void 0;
	self.length = 0;
};
/**
* Removes up to `n` elements from the beginning of the `MutableList` without
* returning them.
*
* **When to use**
*
* Use to discard a bounded number of values from the head of a `MutableList`
* when the removed values are not needed.
*
* **Details**
*
* Finite fractional values of `n` are rounded down. If `n` is `NaN` or
* non-positive, or the list is empty, the list is left unchanged. If the
* normalized count is greater than or equal to the current length, the list is
* cleared.
*
* @see {@link takeN} for removing up to `n` values and returning them as an array
* @see {@link clear} for removing every value from the list
*
* @stability stable
* @category mutations
* @since 4.0.0
*/
const takeNVoid = (self, n) => {
	n = normalize(n);
	if (n <= 0 || !self.head) return;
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
};
/**
* Takes a single element from the beginning of the MutableList.
* Returns the element if available, or the Empty symbol if the list is empty.
* The taken element is removed from the list.
*
* **Example** (Taking one element)
*
* ```ts import.meta.vitest
* import { MutableList } from "effect"
*
* const list = MutableList.make<string>()
* MutableList.appendAll(list, ["first", "second", "third"])
*
* MutableList.take(list) // => "first"
* MutableList.toArray(list) // => ["second", "third"]
* list.length // => 2
* ```
*
* @stability stable
* @category mutations
* @since 4.0.0
*/
const take$1 = (self) => {
	if (!self.head) return Empty$1;
	const message = self.head.array[self.head.offset];
	if (self.head.mutable) self.head.array[self.head.offset] = void 0;
	self.head.offset++;
	self.length--;
	if (self.head.offset === self.head.array.length) {
		if (self.head.next) self.head = self.head.next;
		else clear(self);
	} else compactHead(self);
	return message;
};
// node_modules/effect/dist/Queue.js
const TypeId$15 = "~effect/Queue";
const EnqueueTypeId = "~effect/Queue/Enqueue";
const DequeueTypeId = "~effect/Queue/Dequeue";
const variance = {
	_A: identity,
	_E: identity
};
const QueueProto = {
	[TypeId$15]: variance,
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
/**
* Creates a `Queue` with optional capacity and overflow strategy.
*
* **Details**
*
* By default the queue is unbounded and uses the `"suspend"` strategy. Provide
* `capacity` for a bounded queue and choose `"suspend"`, `"dropping"`, or
* `"sliding"` to control what happens when the queue is full. The returned
* queue can be offered to, taken from, failed, ended, interrupted, or shut down.
*
* **Example** (Creating queues)
*
* ```ts import.meta.vitest
* import { Cause, Effect, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.make<number, string | Cause.Done>()
*
*   // add messages to the queue
*   yield* Queue.offer(queue, 1)
*   yield* Queue.offer(queue, 2)
*   yield* Queue.offerAll(queue, [3, 4, 5])
*
*   // take messages from the queue
*   const messages = yield* Queue.takeAll(queue)
*
*   // signal that the queue is done
*   yield* Queue.end(queue)
*   const done = yield* Effect.flip(Queue.take(queue))
*
*   // signal that another queue has failed
*   const failedQueue = yield* Queue.make<number, string>()
*   const failed = yield* Queue.fail(failedQueue, "boom")
*   return { messages, done, failed }
* })
*
* await Effect.runPromise(program) // => { messages: [1, 2, 3, 4, 5], done: Cause.Done(), failed: true }
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const make$10 = (options) => withFiber((fiber) => {
	const self = Object.create(QueueProto);
	self.dispatcher = fiber.currentDispatcher;
	self.capacity = options?.capacity ?? Number.POSITIVE_INFINITY;
	self.strategy = options?.strategy ?? "suspend";
	self.messages = make$11();
	self.scheduleRunning = false;
	self.state = {
		_tag: "Open",
		takers: /* @__PURE__ */ new Set(),
		offers: /* @__PURE__ */ new Set(),
		awaiters: /* @__PURE__ */ new Set()
	};
	return succeed$1(self);
});
/**
* Creates a bounded queue with the specified capacity that uses backpressure strategy.
*
* **Details**
*
* When the queue reaches capacity, producers will be suspended until space becomes available.
* This ensures all messages are processed but may slow down producers.
*
* **Example** (Creating bounded queues)
*
* ```ts import.meta.vitest
* import { Effect, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<string>(5)
*
*   // This will succeed as queue has capacity
*   yield* Queue.offer(queue, "first")
*   yield* Queue.offer(queue, "second")
*
*   const size = yield* Queue.size(queue)
*   return size
* })
*
* await Effect.runPromise(program) // => 2
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const bounded = (capacity) => make$10({ capacity });
/**
* Offers one message to the queue. Returns `false` without waiting if the queue
* is closing or done.
*
* **Details**
*
* On an open queue, the result depends on the strategy:
*
* - A suspending queue waits only if it cannot accept the message immediately.
*   Even a zero-capacity queue can hand a message to a waiting taker.
* - A dropping queue returns `false` if the message does not fit, or `true` if
*   it fits.
* - A sliding queue returns `true` without waiting, discarding messages as
*   needed.
* - An unbounded queue always accepts the message and returns `true` without
*   waiting.
*
* **Example** (Offering a value)
*
* ```ts import.meta.vitest
* import { Effect, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<number>(3)
*
*   // Successfully add messages to queue
*   const success1 = yield* Queue.offer(queue, 1)
*   const success2 = yield* Queue.offer(queue, 2)
*
*   // Queue state
*   const size = yield* Queue.size(queue)
*   return { offered: [success1, success2], size }
* })
*
* await Effect.runPromise(program) // => { offered: [true, true], size: 2 }
* ```
*
* @stability stable
* @category offering
* @since 2.0.0
*/
const offer = /*#__PURE__*/ dual(2, (self, message) => self.strategy === "suspend" ? offerOrWait(self, message) : suspend$2(() => offerUnsafe(self, message) ? exitTrue : exitFalse));
/**
* Adds a message to the queue synchronously. Returns `false` without adding the
* message if the queue is closing or done, or if it is full with a non-sliding
* strategy (`"suspend"` or `"dropping"`). A queue with non-positive capacity can
* still accept a message when a taker is waiting. A sliding queue with
* non-positive capacity discards the message when no taker is waiting.
*
* **When to use**
*
* Use when you are already in synchronous queue internals or a performance
* boundary where wrapping the mutation in `Effect` is intentionally avoided.
*
* **Gotchas**
*
* This is an unsafe operation that directly modifies the queue without Effect wrapping.
* Use this only when you're certain about the synchronous nature of the operation.
*
* **Example** (Offering a value synchronously)
*
* ```ts import.meta.vitest
* import { Effect, Queue } from "effect"
*
* // Create a queue effect and extract the queue for unsafe operations
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<number>(3)
*
*   // Add messages synchronously using unsafe API
*   const success1 = Queue.offerUnsafe(queue, 1)
*   const success2 = Queue.offerUnsafe(queue, 2)
*
*   // Check current size
*   const size = Queue.sizeUnsafe(queue)
*   return { offered: [success1, success2], size }
* })
*
* await Effect.runPromise(program) // => { offered: [true, true], size: 2 }
* ```
*
* @stability stable
* @category offering
* @since 4.0.0
*/
const offerUnsafe = (self, message) => {
	if (self.state._tag !== "Open") return false;
	else if (self.messages.length >= self.capacity) {
		if (self.capacity <= 0 && self.state.takers.size > (self.strategy === "sliding" ? 0 : self.messages.length)) {
			append(self.messages, message);
			if (self.strategy === "sliding") takeNVoid(self.messages, self.messages.length - self.state.takers.size);
			releaseTakers(self);
			return true;
		} else if (self.strategy === "sliding") {
			if (self.capacity > 0) {
				take$1(self.messages);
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
/**
* Fails the queue with a cause. If the queue is already done, `false` is
* returned.
*
* **Example** (Failing queues with a cause)
*
* ```ts import.meta.vitest
* import { Cause, Effect, Exit, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<number, string>(10)
*
*   // Create a cause and fail the queue
*   const cause = Cause.fail("Queue processing failed")
*   const failed = yield* Queue.failCause(queue, cause)
*
*   // The queue is now done with the specified failure cause
*   const exit = yield* Effect.exit(Queue.take(queue))
*   return [failed, exit]
* })
*
* await Effect.runPromise(program) // => [true, Exit.failCause(Cause.fail("Queue processing failed"))]
* ```
*
* @stability stable
* @category completion
* @since 4.0.0
*/
const failCause$1 = /*#__PURE__*/ dual(2, (self, cause) => sync(() => failCauseUnsafe(self, cause)));
/**
* Fails the queue with a cause synchronously. If the queue is already done, `false` is
* returned.
*
* **When to use**
*
* Use when queue completion must be driven from synchronous internals while
* preserving the full failure `Cause`.
*
* **Gotchas**
*
* This is an unsafe operation that directly modifies the queue without Effect wrapping.
*
* **Example** (Failing queues with a cause synchronously)
*
* ```ts import.meta.vitest
* import { Cause, Effect, Exit, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<number, string>(10)
*
*   // Create a cause and fail the queue synchronously
*   const cause = Cause.fail("Processing error")
*   const failed = Queue.failCauseUnsafe(queue, cause)
*
*   // The queue is now done with the specified failure cause
*   const exit = Queue.takeUnsafe(queue)
*   return [failed, exit]
* })
*
* await Effect.runPromise(program) // => [true, Exit.failCause(Cause.fail("Processing error"))]
* ```
*
* @stability stable
* @category completion
* @since 4.0.0
*/
const failCauseUnsafe = (self, cause) => {
	if (self.state._tag !== "Open") return false;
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
/**
* Shuts down the queue immediately, discarding buffered messages and resuming
* pending operations.
*
* **Details**
*
* Returns `true` when the queue is shut down by this call, or `false` when it
* has already been shut down or completed.
*
* **Example** (Shutting down queues)
*
* ```ts import.meta.vitest
* import { Effect, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<number>(2)
*
*   // Add messages
*   yield* Queue.offer(queue, 1)
*   yield* Queue.offer(queue, 2)
*
*   // Shutdown clears buffered messages and prevents further offers
*   const wasShutdown = yield* Queue.shutdown(queue)
*
*   // Queue is now done and cleared
*   const size = yield* Queue.size(queue)
*   return { wasShutdown, size }
* })
*
* await Effect.runPromise(program) // => { wasShutdown: true, size: 0 }
* ```
*
* @see {@link shutdownUnsafe} for synchronous shutdown
* @stability stable
* @category completion
* @since 2.0.0
*/
const shutdown = (self) => sync(() => shutdownUnsafe(self));
/**
* Shuts down the queue synchronously, discarding buffered messages and resuming
* pending operations.
*
* **When to use**
*
* Use when a synchronous callback must discard buffered messages and settle
* pending queue operations before returning.
*
* **Details**
*
* An open queue completes with an interruption. A queue already closing retains
* its completion cause. Call `failCauseUnsafe` first to shut down with a specific
* failure. Returns `true` when the queue is shut down by this call, or `false`
* when it has already been shut down or completed.
*
* @see {@link shutdown} for the effectful variant
* @see {@link failCauseUnsafe} to set a failure before discarding buffered messages
* @stability stable
* @category completion
* @since 4.0.0
*/
const shutdownUnsafe = (self) => {
	if (self.state._tag === "Done") return false;
	clear(self.messages);
	const offers = self.state.offers;
	finalize(self, self.state._tag === "Open" ? exitInterrupt : self.state.exit);
	for (const entry of offers) resumeUnoffered(entry);
	return true;
};
/**
* Takes a single message from the queue, or wait for a message to be
* available.
*
* **Details**
*
* If the queue is done, it will fail with `Done`. If the
* queue fails, the Effect will fail with the error.
*
* **Example** (Taking one value)
*
* ```ts import.meta.vitest
* import { Cause, Effect, Exit, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<string, Cause.Done>(3)
*
*   // Add some messages
*   yield* Queue.offer(queue, "first")
*   yield* Queue.offer(queue, "second")
*
*   // Take messages one by one
*   const msg1 = yield* Queue.take(queue)
*   const msg2 = yield* Queue.take(queue)
*
*   // End the queue
*   yield* Queue.end(queue)
*
*   // Taking from an ended queue fails with Done
*   const result = yield* Effect.exit(Queue.take(queue))
*   return [[msg1, msg2], result]
* })
*
* await Effect.runPromise(program) // => [["first", "second"], Exit.fail(Cause.Done())]
* ```
*
* @stability stable
* @category taking
* @since 2.0.0
*/
const take = /*#__PURE__*/ makePrimitive({
	op: "QueueTake",
	[evaluate](fiber) {
		const self = this[args];
		const exit = takeUnsafe(self);
		return exit !== void 0 ? exit[evaluate](fiber) : andThen(awaitTake(self, () => canTake(self, 1)), take(self));
	}
});
/**
* Attempts to take one message from the queue synchronously.
*
* **When to use**
*
* Use when polling queue internals must not suspend or register a waiting taker,
* and `undefined` is an acceptable result for an empty queue.
*
* **Details**
*
* Returns an `Exit` for an immediately available message or for the queue's
* terminal state. Returns `undefined` when no message is immediately available.
* This operation does not wait or register a taker.
*
* **Example** (Taking one value synchronously)
*
* ```ts import.meta.vitest
* import { Effect, Exit, Queue } from "effect"
*
* // Create a queue and use unsafe operations
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<number>(10)
*
*   // Add some messages
*   Queue.offerUnsafe(queue, 1)
*   Queue.offerUnsafe(queue, 2)
*
*   // Take a message synchronously
*   const result1 = Queue.takeUnsafe(queue)
*
*   const result2 = Queue.takeUnsafe(queue)
*
*   // No more messages - returns undefined
*   const result3 = Queue.takeUnsafe(queue)
*   return [result1, result2, result3]
* })
*
* await Effect.runPromise(program) // => [Exit.succeed(1), Exit.succeed(2), undefined]
* ```
*
* @stability stable
* @category taking
* @since 4.0.0
*/
const takeUnsafe = (self) => {
	if (self.state._tag === "Done") return self.state.exit;
	if (self.messages.length > 0) {
		const message = take$1(self.messages);
		releaseCapacity(self);
		return exitSucceed(message);
	} else if (self.capacity <= 0 && self.state.offers.size > 0) {
		const message = takeOfferUnsafe(self.state.offers);
		releaseCapacity(self);
		return exitSucceed(message);
	}
};
/**
* Returns the current number of buffered messages in the queue synchronously.
*
* **When to use**
*
* Use when you need an immediate `Queue` size snapshot for diagnostics or
* internals and do not need the read wrapped in `Effect`.
*
* **Details**
*
* After `endUnsafe`, a queue remains `Closing` while buffered messages are
* drained, and its size continues to include those messages. A `Done` queue
* reports a size of `0`. This unsafe operation reads the queue state directly
* without Effect wrapping.
*
* **Example** (Checking queue size synchronously)
*
* ```ts import.meta.vitest
* import { Cause, Effect, Queue } from "effect"
*
* const program = Effect.gen(function*() {
*   const queue = yield* Queue.bounded<number, Cause.Done>(10)
*
*   // Check size of empty queue
*   const size1 = Queue.sizeUnsafe(queue)
*
*   // Add some messages
*   Queue.offerUnsafe(queue, 1)
*   Queue.offerUnsafe(queue, 2)
*   Queue.offerUnsafe(queue, 3)
*
*   // Check size after adding messages
*   const size2 = Queue.sizeUnsafe(queue)
*
*   // End the queue
*   Queue.endUnsafe(queue)
*
*   // Ending retains the buffered size while the queue is Closing
*   const size3 = Queue.sizeUnsafe(queue)
*   return [size1, size2, size3]
* })
*
* await Effect.runPromise(program) // => [0, 3, 3]
* ```
*
* @stability stable
* @category sizes
* @since 4.0.0
*/
const sizeUnsafe = (self) => self.state._tag === "Done" ? 0 : self.messages.length;
const exitFalse = /*#__PURE__*/ exitSucceed(false);
const exitTrue = /*#__PURE__*/ exitSucceed(true);
const exitFailDone = /*#__PURE__*/ exitFail(/*#__PURE__*/ Done());
const exitInterrupt = /*#__PURE__*/ exitInterrupt$1();
const releaseTakers = (self) => {
	if (self.state._tag === "Done" || self.state.takers.size === 0) return;
	for (const taker of self.state.takers) {
		if (!taker.ready()) continue;
		self.state.takers.delete(taker);
		taker.resume(exitVoid);
		if (self.messages.length === 0) break;
	}
};
const scheduleReleaseTaker = (self) => {
	if (self.scheduleRunning || self.state._tag === "Done" || self.state.takers.size === 0) return;
	self.scheduleRunning = true;
	self.dispatcher.scheduleTask(() => {
		self.scheduleRunning = false;
		releaseTakers(self);
	}, 0);
};
const canTake = (self, min) => self.messages.length >= (self.state._tag === "Closing" ? 1 : Math.min(min, self.capacity || 1)) || self.capacity <= 0 && self.state._tag !== "Done" && self.state.offers.size > 0;
const awaitTake = (self, ready) => callbackNoSignal((resume) => {
	if (self.state._tag === "Done") return resume(self.state.exit);
	if (ready()) return resume(exitVoid);
	const taker = {
		ready,
		resume
	};
	self.state.takers.add(taker);
	return sync(() => {
		if (self.state._tag !== "Done") self.state.takers.delete(taker);
	});
}, self);
const offerOrWait = (self, message) => callbackNoSignal((resume) => offerUnsafe(self, message) ? resume(exitTrue) : waitToOffer(self, {
	_tag: "Single",
	message,
	resume
}), self);
const waitToOffer = (self, entry) => {
	if (self.state._tag !== "Open") return resumeUnoffered(entry);
	const offers = self.state.offers;
	offers.add(entry);
	return sync(() => {
		if (self.state._tag === "Done") return;
		offers.delete(entry);
		if (self.state._tag === "Closing" && offers.size === 0 && self.messages.length === 0) finalize(self, self.state.exit);
	});
};
const resumeUnoffered = (entry) => entry._tag === "Single" ? entry.resume(exitFalse) : entry.resume(exitSucceed(entry.remaining.slice(entry.offset)));
const takeOfferUnsafe = (offers) => {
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
const releaseCapacity = (self) => {
	if (self.state._tag === "Done") return isDoneCause(self.state.exit.cause);
	else if (self.state.offers.size === 0) {
		if (self.state._tag === "Closing" && self.messages.length === 0) {
			finalize(self, self.state.exit, true);
			return isDoneCause(self.state.exit.cause);
		}
		return false;
	}
	for (const entry of self.state.offers) {
		let n = self.capacity - self.messages.length;
		if (n <= 0) break;
		else if (entry._tag === "Single") {
			append(self.messages, entry.message);
			self.state.offers.delete(entry);
			entry.resume(exitTrue);
		} else {
			for (; entry.offset < entry.remaining.length; entry.offset++) {
				if (n === 0) return false;
				append(self.messages, entry.remaining[entry.offset]);
				n--;
			}
			self.state.offers.delete(entry);
			entry.resume(exitSucceed([]));
		}
		const state = self.state;
		if (state._tag === "Done") return isDoneCause(state.exit.cause);
	}
	return false;
};
const finalize = (self, exit, deferNotify = false) => {
	if (self.state._tag === "Done") return;
	const openState = self.state;
	self.state = {
		_tag: "Done",
		exit
	};
	if (openState.takers.size === 0 && openState.awaiters.size === 0) return;
	const notify = () => {
		for (const taker of openState.takers) taker.resume(exit);
		openState.takers.clear();
		for (const awaiter of openState.awaiters) awaiter(exit);
		openState.awaiters.clear();
	};
	if (deferNotify) self.dispatcher.scheduleTask(notify, 0);
	else notify();
};
// node_modules/effect/dist/Semaphore.js
/**
* Creates a `Semaphore` synchronously with the specified total
* number of permits.
*
* **When to use**
*
* Use to construct a semaphore synchronously when an immediate value is
* required outside an Effect workflow.
*
* **Example** (Creating an unsafe semaphore)
*
* ```ts import.meta.vitest
* import { Effect, Semaphore } from "effect"
*
* const semaphore = Semaphore.makeUnsafe(3)
*
* const task = (id: number) =>
*   semaphore.withPermits(1)(
*     Effect.gen(function*() {
*       yield* Effect.yieldNow
*       return id
*     })
*   )
*
* // Only 3 tasks can run concurrently
* const program = Effect.all([
*   task(1),
*   task(2),
*   task(3),
*   task(4),
*   task(5)
* ], { concurrency: "unbounded" })
*
* await Effect.runPromise(program) // => [1, 2, 3, 4, 5]
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const makeUnsafe$1 = (permits) => new SemaphoreImpl(permits);
const firstAvailableWaiter = (self) => {
	if (self.free < self.waiterPermitsLowerBound) return void 0;
	for (const waiter of self.waiters) if (waiter.permits <= self.free) return waiter;
};
const takePermits = (self, n, onAcquire, restore = identity, spanName, options) => withFiber((fiber) => {
	if (self.free >= n && firstAvailableWaiter(self) === void 0) {
		self.taken += n;
		return onAcquire(fiber);
	}
	const span = spanName === void 0 ? void 0 : makeSpanUnsafe(fiber, spanName, options);
	const waiter = {
		permits: n,
		resume: void 0
	};
	const remove = (exit) => {
		if (self.waiters.delete(waiter)) {
			if (self.waiters.size === 0) self.waiterPermitsLowerBound = 1e400;
			self.releaseUnsafe(fiber, 0);
			if (span) endSpanUnsafe(span, exit, fiber.getRef(ClockRef), fiber.getRef(TracerTimingEnabled$1));
		}
	};
	self.waiters.add(waiter);
	if (n < self.waiterPermitsLowerBound) self.waiterPermitsLowerBound = n;
	onExitUnsafe(fiber, remove);
	const wait = restore(callbackNoSignal((resume) => {
		const first = firstAvailableWaiter(self);
		if (first === waiter) resume(void_);
		else {
			waiter.resume = resume;
			if (first?.resume !== void 0) self.releaseUnsafe(fiber, 0);
		}
	}, self));
	const claim = withFiber(() => {
		if (firstAvailableWaiter(self) !== waiter) return loop;
		self.taken += n;
		const acquired = onAcquire(fiber);
		remove(exitVoid);
		return acquired;
	});
	const loop = flatMap$2(wait, () => claim);
	return loop;
});
const TypeId$14 = "~effect/Semaphore";
const withPermitsImpl = (self, n, spanName, options) => (effect) => uninterruptibleMask((restore) => takePermits(self, n, (fiber) => {
	onExitUnsafe(fiber, () => {
		self.releaseUnsafe(fiber, n);
	});
	return restore(effect);
}, restore, spanName, options));
var SemaphoreImpl = class {
	[TypeId$14] = TypeId$14;
	waiters = /*#__PURE__*/ new Set();
	waiterPermitsLowerBound = 1e400;
	taken = 0;
	permits;
	constructor(permits) {
		this.permits = permits;
	}
	get free() {
		return this.permits - this.taken;
	}
	take(n) {
		return takePermits(this, n, () => succeed$1(n));
	}
	takeScoped(n) {
		return uninterruptibleMask((restore) => flatMap$2(scope, (scope) => takePermits(this, n, () => scopeAddFinalizer(scope, this.release(n)), restore)));
	}
	takeIfAvailable(n) {
		return suspend$2(() => {
			if (this.free < n) return succeed$1(false);
			this.taken += n;
			return succeed$1(true);
		});
	}
	releaseUnsafe(fiber, n) {
		this.taken -= n;
		if (this.waiters.size > 0 && this.free >= this.waiterPermitsLowerBound) fiber.currentDispatcher.scheduleTask(() => {
			let remaining = this.free;
			const woken = [];
			for (const waiter of this.waiters) {
				if (remaining < this.waiterPermitsLowerBound) break;
				if (waiter.permits > remaining) continue;
				remaining -= waiter.permits;
				woken.push(waiter);
			}
			for (const waiter of woken) {
				if (!this.waiters.has(waiter)) continue;
				const resume = waiter.resume;
				waiter.resume = void 0;
				resume?.(void_);
			}
		}, 0);
		return this.free;
	}
	resize(permits) {
		return withFiber((fiber) => {
			this.permits = permits;
			if (this.free < 0) return void_;
			this.releaseUnsafe(fiber, 0);
			return void_;
		});
	}
	release(n) {
		return withFiber((fiber) => succeed$1(this.releaseUnsafe(fiber, n)));
	}
	get releaseAll() {
		return withFiber((fiber) => succeed$1(this.releaseUnsafe(fiber, this.taken)));
	}
	withPermits(n) {
		return withPermitsImpl(this, n);
	}
	withPermit = /*#__PURE__*/ this.withPermits(1);
	withPermitsIfAvailable(n) {
		return (self) => uninterruptibleMask((restore) => {
			if (this.free < n) return succeedNone;
			this.taken += n;
			return onExitPrimitive(restore(asSome(self)), () => {
				this.releaseUnsafe(getCurrentFiber(), n);
			}, true);
		});
	}
};
// node_modules/effect/dist/internal/base64.js
const typedArrayGetter = (name) => Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), name).get;
const typedArrayBuffer = /* @__PURE__ */ typedArrayGetter("buffer");
const typedArrayByteOffset = /* @__PURE__ */ typedArrayGetter("byteOffset");
const typedArrayByteLength = /* @__PURE__ */ typedArrayGetter("byteLength");
const getBuffer = () => {
	const global = globalThis;
	return typeof global.process?.versions?.node === "string" && typeof global.Buffer === "function" ? global.Buffer : void 0;
};
/**
* Encodes `bytes` with `Buffer` ("base64" padded, "base64url" unpadded), or returns `undefined` if unavailable.
*
* @internal
*/
const encodeBuffer = (bytes, encoding) => {
	const Buffer = getBuffer();
	if (Buffer === void 0) return void 0;
	const byteLength = typedArrayByteLength.call(bytes);
	if (byteLength < 32) return void 0;
	return Buffer.from(typedArrayBuffer.call(bytes), typedArrayByteOffset.call(bytes), byteLength).toString(encoding);
};
/**
* Encodes `bytes` in JavaScript with a 64-character `alphabet` and its UTF-8
* `alphabetCodes`, appending `=` padding when `pad` is set.
*
* Taking the tables as parameters lets `Base64` and `Base64Url` share one
* implementation. From 128 bytes this is about 10% slower on V8 than a
* module-level table, but only runtimes without native `toBase64` or Node's
* `Buffer` encode inputs that large here.
*
* @internal
*/
const encodeJs = (bytes, alphabet, alphabetCodes, pad) => bytes.length < 128 ? encodeShort(bytes, alphabet, pad) : encodeLong(bytes, alphabetCodes, pad);
const encodeShort = (bytes, alphabet, pad) => {
	const length = bytes.length;
	let result = "";
	let i = 2;
	for (; i < length; i += 3) {
		result += alphabet[bytes[i - 2] >> 2];
		result += alphabet[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
		result += alphabet[(bytes[i - 1] & 15) << 2 | bytes[i] >> 6];
		result += alphabet[bytes[i] & 63];
	}
	if (i === length + 1) {
		result += alphabet[bytes[i - 2] >> 2];
		result += alphabet[(bytes[i - 2] & 3) << 4];
		if (pad) result += "==";
	}
	if (i === length) {
		result += alphabet[bytes[i - 2] >> 2];
		result += alphabet[(bytes[i - 2] & 3) << 4 | bytes[i - 1] >> 4];
		result += alphabet[(bytes[i - 1] & 15) << 2];
		if (pad) result += "=";
	}
	return result;
};
const encodeLong = (bytes, alphabetCodes, pad) => {
	const length = bytes.length;
	const rest = length % 3;
	const result = new Uint8Array((length - rest) / 3 * 4 + (rest === 0 ? 0 : pad ? 4 : rest + 1));
	let i;
	let j = 0;
	for (i = 2; i < length; i += 3, j += 4) {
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
		if (pad) result[j + 3] = paddingCode;
	}
	return decoder.decode(result);
};
const paddingCode = 61;
const decoder = /*#__PURE__*/ new TextDecoder();
// node_modules/effect/dist/encoding/Base64Url.js
/**
* URL-safe Base64 encoding and decoding helpers.
*
* @stability stable
* @since 4.0.0
*/
/**
* Encodes the given value into an unpadded URL-safe Base64 string.
*
* **When to use**
*
* Use to encode text or bytes in contexts that require the URL-safe alphabet.
*
* **Details**
*
* String inputs are encoded as UTF-8 bytes before Base64Url encoding.
* Each unpaired UTF-16 surrogate is replaced with U+FFFD (�).
* `Uint8Array` inputs are encoded directly. The output removes `=` padding
* and replaces `+` with `-` and `/` with `_`.
*
* **Example** (Encoding URL-safe Base64)
*
* ```ts import.meta.vitest
* import { Base64Url } from "effect/encoding"
*
* Base64Url.encode("hello?") // => "aGVsbG8_"
*
* const bytes = new Uint8Array([72, 101, 108, 108, 111, 63])
* Base64Url.encode(bytes) // => "SGVsbG8_"
* ```
*
* @see {@link encodePadded} for output that keeps `=` padding
* @see {@link decode} for decoding URL-safe Base64 to bytes
* @see {@link decodeString} for decoding URL-safe Base64 to UTF-8 text
*
* @stability stable
* @category encoding
* @since 4.0.0
*/
const encode = (input) => encodeBytes(toBytes(input), false);
const encoder$1 = /*#__PURE__*/ new TextEncoder();
const toBytes = (input) => typeof input === "string" ? encoder$1.encode(input) : input;
const unpaddedOptions = {
	alphabet: "base64url",
	omitPadding: true
};
const paddedOptions = {
	alphabet: "base64url",
	omitPadding: false
};
const encodeBytes = (bytes, pad) => {
	const length = bytes.length;
	const toBase64 = Uint8Array.prototype.toBase64;
	if (length >= 32) {
		if (typeof toBase64 === "function") return toBase64.call(bytes, pad ? paddedOptions : unpaddedOptions);
		const encoded = encodeBuffer(bytes, "base64url");
		if (encoded !== void 0) return pad ? encoded + padding[encoded.length & 3] : encoded;
	}
	return encodeJs(bytes, alphabet, alphabetCodes, pad);
};
const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const alphabetCodes = /*#__PURE__*/ encoder$1.encode(alphabet);
const padding = [
	"",
	"",
	"==",
	"="
];
// node_modules/effect/dist/http/Cookies.js
const TypeId$13 = "~effect/http/Cookies";
const CookieTypeId = "~effect/http/Cookies/Cookie";
const Proto$7 = {
	[TypeId$13]: TypeId$13,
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
const make$9 = (cookies) => {
	const self = Object.create(Proto$7);
	self.cookies = cookies;
	return self;
};
/**
* Create a Cookies object from an Iterable
*
* **Details**
*
* Cookies are added in order, replacing cookies with the same name, domain and
* path.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const fromIterable$1 = (cookies) => setAllCookie(empty$6, cookies);
/**
* Create a Cookies object from a set of Set-Cookie headers
*
* **Details**
*
* Cookies with the same name but a different `Domain` or `Path` are all kept.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const fromSetCookie = (headers) => {
	const arrayHeaders = typeof headers === "string" ? [headers] : headers;
	const cookies = [];
	for (const header of arrayHeaders) {
		const cookie = parseSetCookie(header.trim());
		if (cookie) cookies.push(cookie);
	}
	return fromIterable$1(cookies);
};
const cookieDomain = (cookie) => cookie.options?.domain?.replace(/^\./, "").toLowerCase() || void 0;
function parseSetCookie(header) {
	const parts = header.split(";").map((_) => _.trim()).filter((_) => _ !== "");
	if (parts.length === 0) return;
	const firstEqual = parts[0].indexOf("=");
	if (firstEqual === -1) return;
	const name = parts[0].slice(0, firstEqual).replace(cookieWhitespaceRegExp, "");
	if (!cookieNameRegExp.test(name)) return;
	const valueEncoded = parts[0].slice(firstEqual + 1).replace(cookieWhitespaceRegExp, "");
	const value = tryDecodeURIComponent(valueEncoded);
	if (parts.length === 1) return Object.assign(Object.create(CookieProto), {
		name,
		value,
		valueEncoded
	});
	const options = {};
	for (let i = 1; i < parts.length; i++) {
		const part = parts[i];
		const equalIndex = part.indexOf("=");
		const key = equalIndex === -1 ? part : part.slice(0, equalIndex).trim();
		const value = equalIndex === -1 ? void 0 : part.slice(equalIndex + 1).trim();
		switch (key.toLowerCase()) {
			case "domain": {
				if (value === void 0) break;
				const domain = value.trim().replace(/^\./, "");
				if (domain) options.domain = domain;
				break;
			}
			case "expires": {
				if (value === void 0) break;
				const date = new Date(value);
				if (!isNaN(date.getTime())) options.expires = date;
				break;
			}
			case "max-age":
				if (value === void 0 || !maxAgeRegExp.test(value)) break;
				options.maxAge = seconds(parseInt(value, 10));
				break;
			case "path":
				if (value === void 0) break;
				if (value[0] === "/") options.path = value;
				break;
			case "priority":
				if (value === void 0) break;
				switch (value.toLowerCase()) {
					case "low":
						options.priority = "low";
						break;
					case "medium":
						options.priority = "medium";
						break;
					case "high": options.priority = "high";
				}
				break;
			case "httponly":
				options.httpOnly = true;
				break;
			case "secure":
				options.secure = true;
				break;
			case "partitioned":
				options.partitioned = true;
				break;
			case "samesite":
				if (value === void 0) break;
				switch (value.toLowerCase()) {
					case "lax":
						options.sameSite = "lax";
						break;
					case "strict":
						options.sameSite = "strict";
						break;
					case "none": options.sameSite = "none";
				}
		}
	}
	return Object.assign(Object.create(CookieProto), {
		name,
		value,
		valueEncoded,
		options: Object.keys(options).length > 0 ? options : void 0
	});
}
/**
* An empty Cookies object
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const empty$6 = /*#__PURE__*/ make$9([]);
const cookieNameRegExp = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const cookieWhitespaceRegExp = /^[\t ]+|[\t ]+$/g;
const maxAgeRegExp = /^-?[0-9]+$/;
const CookieProto = {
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
/**
* Adds multiple cookies to a Cookies object, replacing cookies with the same
* name, domain and path
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setAllCookie = /*#__PURE__*/ dual(2, (self, cookies) => {
	const result = self.cookies.slice();
	for (const cookie of cookies) {
		const domain = cookieDomain(cookie);
		const path = cookie.options?.path;
		const index = result.findIndex((existing) => existing.name === cookie.name && existing.options?.path === path && cookieDomain(existing) === domain);
		if (index !== -1) result.splice(index, 1);
		result.push(cookie);
	}
	return make$9(result);
});
const tryDecodeURIComponent = (str) => {
	try {
		return decodeURIComponent(str);
	} catch (_) {
		return str;
	}
};
// node_modules/effect/dist/http/Headers.js
/**
* Models HTTP headers for the unstable HTTP client and server modules.
*
* `Headers` values are immutable maps keyed by lowercase header name. This
* module converts common header inputs into that shape, provides helpers for
* reading and updating header values, and redacts configured sensitive headers
* when values are inspected.
*
* It also parses and formats the values of standard headers, such as HTTP
* dates, `Retry-After` and `Link`, with the tolerance the RFCs allow and
* nothing more. The string codecs for those values live in `Schema`, for
* example `Schema.DateTimeUtcFromHttpDate`, `Schema.RetryAfterFromString` and
* `Schema.LinkHeaderFromString`.
*
* @stability unstable
* @since 4.0.0
*/
/**
* Runtime type identifier for `Headers` values.
*
* @stability unstable
* @category type IDs
* @since 4.0.0
*/
const TypeId$12 = /*#__PURE__*/ Symbol.for("~effect/http/Headers");
const Proto$6 = /*#__PURE__*/ Object.defineProperties(/*#__PURE__*/ Object.create(null), {
	[TypeId$12]: { value: TypeId$12 },
	[symbolRedactable]: { value(context) {
		return redact$1(this, get$1(context, CurrentRedactedNames$1));
	} },
	toJSON: { value() {
		return redact$2(this);
	} },
	[symbol]: { value(that) {
		return Equivalence$1(this, that);
	} },
	[symbol$1]: { value() {
		return structure(this);
	} },
	toString: { value: BaseProto.toString },
	[NodeInspectSymbol]: { value: BaseProto[NodeInspectSymbol] }
});
const make$8 = (input) => Object.assign(Object.create(Proto$6), input);
/**
* Provides an `Equivalence` instance that compares `Headers` by header names
* and string values.
*
* @stability unstable
* @category instances
* @since 4.0.0
*/
const Equivalence$1 = /*#__PURE__*/ makeEquivalence(/*#__PURE__*/ strictEqual());
/**
* An empty `Headers` collection.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const empty$5 = /*#__PURE__*/ Object.create(Proto$6);
/**
* Creates `Headers` from a record or iterable of header entries.
*
* **Details**
*
* Header names are normalized to lowercase. Array values in record input and repeated names in iterable input are joined with `", "`, and `undefined` values are omitted.
*
* **Gotchas**
*
* A comma-joined `Set-Cookie` value is not safe to forward as a single header. Use `response.cookies` for structured cookies on HTTP client responses.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const fromInput$1 = (input) => {
	if (input === void 0) return empty$5;
	else if (Symbol.iterator in input) {
		const out = Object.create(Proto$6);
		for (const [k, v] of input) {
			const key = k.toLowerCase();
			out[key] = key in out ? `${out[key]}, ${v}` : v;
		}
		return out;
	}
	const out = Object.create(Proto$6);
	for (const [k, v] of Object.entries(input)) if (Array.isArray(v)) out[k.toLowerCase()] = v.join(", ");
	else if (v !== void 0) out[k.toLowerCase()] = v;
	return out;
};
/**
* Treats an existing record as `Headers` unsafely.
*
* **Gotchas**
*
* This mutates the record's prototype and does not normalize header names; callers must provide the expected lowercase keys.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const fromRecordUnsafe = (input) => Object.setPrototypeOf(input, Proto$6);
/**
* Returns a new `Headers` collection with the given header set.
*
* **Details**
*
* The header name is normalized to lowercase.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const set = /*#__PURE__*/ dual(3, (self, key, value) => {
	const out = make$8(self);
	out[key.toLowerCase()] = value;
	return out;
});
/**
* Returns a new `Headers` collection with all provided headers set.
*
* **Details**
*
* Input headers are normalized with `fromInput` and override existing headers with the same lowercase name.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setAll$1 = /*#__PURE__*/ dual(2, (self, headers) => make$8({
	...self,
	...fromInput$1(headers)
}));
/**
* Returns a new `Headers` collection containing headers from both collections.
*
* **Details**
*
* Headers from the second collection override headers from the first collection with the same name.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const merge$1 = /*#__PURE__*/ dual(2, (self, headers) => {
	const out = make$8(self);
	Object.assign(out, headers);
	return out;
});
/**
* Returns a new `Headers` collection with the named header removed.
*
* **Details**
*
* The provided header name is normalized to lowercase before removal.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const remove = /*#__PURE__*/ dual(2, (self, key) => {
	const out = make$8(self);
	delete out[key.toLowerCase()];
	return out;
});
/**
* Returns a new `Headers` collection with each named header removed.
*
* **Details**
*
* Each provided header name is normalized to lowercase before removal.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const removeMany = /*#__PURE__*/ dual(2, (self, keys) => {
	const out = make$8(self);
	for (const key of keys) delete out[key.toLowerCase()];
	return out;
});
/**
* Returns a plain record with selected header values wrapped in `Redacted`.
*
* **Details**
*
* String keys are normalized to lowercase before matching; regular expressions are tested against the stored header names.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const redact$1 = /*#__PURE__*/ dual(2, (self, key) => {
	const out = { ...self };
	const modify = (key) => {
		if (typeof key === "string") {
			const k = key.toLowerCase();
			if (k in self) out[k] = make$12(self[k]);
		} else for (const name in self) if (name.search(key) !== -1) out[name] = make$12(self[name]);
	};
	if (Array.isArray(key)) for (let i = 0; i < key.length; i++) modify(key[i]);
	else modify(key);
	return out;
});
/**
* Checks whether a header name matches one of the redaction patterns.
*
* **Details**
*
* String patterns are compared case-insensitively against the header name;
* regular expressions are tested against it. Use to avoid the record copy of
* `redact` when only a membership check is needed.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const isRedactedName$1 = (name, patterns) => {
	for (let i = 0; i < patterns.length; i++) {
		const pattern = patterns[i];
		if (typeof pattern === "string" ? equalsIgnoreCase(pattern, name) : name.search(pattern) !== -1) return true;
	}
	return false;
};
const equalsIgnoreCase = (a, b) => {
	const length = Math.min(a.length, b.length);
	for (let i = 0; i < length; i++) {
		const x = a.charCodeAt(i);
		const y = b.charCodeAt(i);
		if (x !== y) {
			if ((x | y) > 127) return a.toLowerCase() === b.toLowerCase();
			const lower = x | 32;
			if (lower !== (y | 32) || lower < 97 || lower > 122) return false;
		}
	}
	return a.length === b.length;
};
/**
* Context reference listing header names or patterns that should be redacted when `Headers` are inspected or rendered.
*
* **Details**
*
* Defaults include `authorization`, `cookie`, `set-cookie` and `x-api-key`.
* A custom list replaces the defaults. Matching uses `isRedactedName`.
* Use `UrlParams.CurrentRedactedNames` for query parameters.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const CurrentRedactedNames$1 = /*#__PURE__*/ Reference("effect/Headers/CurrentRedactedNames", { defaultValue: () => [
	"authorization",
	"cookie",
	"set-cookie",
	"x-api-key"
] });
// node_modules/effect/dist/http/internal/urlParams.js
/** @internal */
const unwrap$2 = (value$1) => typeof value$1 === "string" ? value$1 : value(value$1);
/** @internal */
const stripSearchAndHash = (url) => {
	const queryIndex = url.indexOf("?");
	const hashIndex = url.indexOf("#");
	if (queryIndex === -1) return hashIndex === -1 ? url : url.slice(0, hashIndex);
	if (hashIndex === -1) return url.slice(0, queryIndex);
	return url.slice(0, Math.min(queryIndex, hashIndex));
};
const bodyDecoder = /*#__PURE__*/ new TextDecoder("utf-8", { ignoreBOM: true });
/** @internal */
const fromBody = (bytes) => new URLSearchParams(bodyDecoder.decode(bytes).replace(/^\?/, "%3F"));
// node_modules/effect/dist/http/UrlParams.js
/**
* Models URL query parameters as ordered string pairs.
*
* `UrlParams` is used for HTTP client query strings, URL-encoded form bodies,
* and server-side decoding. Values can be built from records, iterables, or
* native `URLSearchParams`, then updated, serialized, converted to a `URL`, or
* decoded with schemas.
*
* @stability unstable
* @since 4.0.0
*/
const TypeId$11 = "~effect/http/UrlParams";
/**
* Returns `true` when a value is a `UrlParams` instance.
*
* @stability unstable
* @category guards
* @since 4.0.0
*/
const isUrlParams = (u) => hasProperty(u, TypeId$11);
const Proto$5 = {
	...PipeInspectableProto,
	[TypeId$11]: TypeId$11,
	[Symbol.iterator]() {
		return this.params[Symbol.iterator]();
	},
	[symbolRedactable](context) {
		return {
			_id: "UrlParams",
			params: Object.fromEntries(redact(this, get$1(context, CurrentRedactedNames)))
		};
	},
	toJSON() {
		return redact$2(this);
	},
	[symbol](that) {
		return Equivalence(this, that);
	},
	[symbol$1]() {
		return array(this.params.flat());
	}
};
/**
* Creates `UrlParams` from ordered key-value pairs.
*
* **Details**
*
* The input pairs are used as-is and are not coerced or normalized.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const make$7 = (params) => {
	const self = Object.create(Proto$5);
	self.params = params;
	return self;
};
/**
* Creates `UrlParams` from a supported input shape.
*
* **Details**
*
* Primitive values are converted to strings, arrays produce repeated parameters,
* nested records use bracket notation, and `undefined` values are omitted.
* `Redacted` values are kept as-is.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const fromInput = (input) => {
	if (isUrlParams(input)) return input;
	const parsed = fromInputNested(input);
	const out = [];
	for (let i = 0; i < parsed.length; i++) if (Array.isArray(parsed[i][0])) {
		const [keys, value] = parsed[i];
		out.push([`${keys[0]}[${keys.slice(1).join("][")}]`, value]);
	} else out.push(parsed[i]);
	return make$7(out);
};
const fromInputNested = (input) => {
	const entries = typeof input[Symbol.iterator] === "function" ? fromIterable$2(input) : Object.entries(input);
	const out = [];
	for (const [key, value] of entries) if (Array.isArray(value)) {
		for (let i = 0; i < value.length; i++) if (value[i] !== void 0) out.push([key, coerce(value[i])]);
	} else if (value !== null && typeof value === "object" && !isRedacted(value)) {
		const nested = fromInputNested(value);
		for (const [k, v] of nested) out.push([[key, ...typeof k === "string" ? [k] : k], v]);
	} else if (value !== void 0) out.push([key, coerce(value)]);
	return out;
};
const coerce = (value) => isRedacted(value) ? value : String(value);
/**
* Provides an order-sensitive `Equivalence` instance for `UrlParams`.
*
* **Details**
*
* Two values are equivalent when they contain the same key-value pairs in the same
* order.
*
* @stability unstable
* @category instances
* @since 4.0.0
*/
const Equivalence = /*#__PURE__*/ make$13((a, b) => arrayEquivalence(a.params, b.params));
const arrayEquivalence = /*#__PURE__*/ makeEquivalence$2(/*#__PURE__*/ makeEquivalence$1([/*#__PURE__*/ strictEqual(), /*#__PURE__*/ asEquivalence()]));
/**
* An empty `UrlParams` value.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const empty$4 = /*#__PURE__*/ make$7([]);
/**
* Sets multiple query parameters from input.
*
* **Details**
*
* Keys present in the input replace existing values for those keys, while
* unmentioned existing parameters are preserved.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setAll = /*#__PURE__*/ dual(2, (self, input) => {
	const params = fromInput(input).params.slice();
	const keys = /* @__PURE__ */ new Set();
	for (let i = 0; i < params.length; i++) keys.add(params[i][0]);
	for (let i = 0; i < self.params.length; i++) {
		if (keys.has(self.params[i][0])) continue;
		params.push(self.params[i]);
	}
	return make$7(params);
});
/**
* Returns the parameter pairs with selected values wrapped in `Redacted`.
*
* **Details**
*
* Keeps `Redacted` values and wraps values whose names match `isRedactedName`,
* preserving order and repeated names.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const redact = /*#__PURE__*/ dual(2, (self, key) => {
	const patterns = Array.isArray(key) ? key : [key];
	return self.params.map(([name, value]) => [name, typeof value === "string" && isRedactedName(name, patterns) ? make$12(value) : value]);
});
/**
* Checks whether a parameter name matches one of the redaction patterns.
*
* **Details**
*
* String patterns match case-insensitively; regular expressions test the name.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const isRedactedName = isRedactedName$1;
/**
* Redacts URL userinfo and the values of matching query parameters.
*
* **Details**
*
* Replaces userinfo with `REDACTED:REDACTED` and query values with `REDACTED`
* when their decoded names match `isRedactedName`. Preserves all other text.
* When names are omitted, uses the current fiber's `CurrentRedactedNames`,
* falling back to the defaults outside a fiber.
*
* **Example** (Redacting a signed URL)
*
* ```ts import.meta.vitest
* import { UrlParams } from "effect/http"
*
* const url = UrlParams.redactUrl("https://bucket.test/file?Signature=abc&size=1")
* url // => "https://bucket.test/file?Signature=REDACTED&size=1"
* ```
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const redactUrl = (url, redactedNames = currentRedactedNames()) => {
	if (url.includes("@")) url = redactUserinfo(url);
	const queryStart = url.indexOf("?");
	if (queryStart === -1 || redactedNames.length === 0) return url;
	const hashStart = url.indexOf("#");
	if (hashStart !== -1 && hashStart < queryStart) return url;
	const queryEnd = hashStart === -1 ? url.length : hashStart;
	return url.slice(0, queryStart + 1) + redactQuery(url.slice(queryStart + 1, queryEnd), redactedNames) + url.slice(queryEnd);
};
const authorityStart = /^(?:(https?|ftp|wss?):[/\\]*|[a-z][a-z\d+.-]*:\/\/|[/\\]{2,})/i;
const specialAuthorityEnd = /[/\\?#]/;
const authorityEnd = /[/?#]/;
const redactUserinfo = (url) => {
	let normalized = "";
	const offsets = [];
	for (let i = 0; i < url.length; i++) {
		const code = url.charCodeAt(i);
		if (code === 9 || code === 10 || code === 13 || normalized === "" && code <= 32) continue;
		normalized += url[i];
		offsets.push(i);
	}
	const authority = authorityStart.exec(normalized);
	if (authority === null) return url;
	const start = authority[0].length;
	const special = authority[1] !== void 0 || !authority[0].includes(":");
	const rest = normalized.slice(start);
	const end = rest.search(special ? specialAuthorityEnd : authorityEnd);
	const userinfoEnd = (end === -1 ? rest : rest.slice(0, end)).lastIndexOf("@");
	return userinfoEnd === -1 ? url : url.slice(0, offsets[start]) + "REDACTED:REDACTED" + url.slice(offsets[start + userinfoEnd]);
};
const redactQuery = (query, redactedNames) => query.split("&").map((part) => {
	const index = part.indexOf("=");
	return index !== -1 && isRedactedName(decodeQueryKey(part.slice(0, index)), redactedNames) ? part.slice(0, index + 1) + "REDACTED" : part;
}).join("&");
const decodeQueryKey = (key) => {
	if (!key.includes("%") && !key.includes("+")) return key;
	try {
		return decodeURIComponent(key.replace(/\+/g, " "));
	} catch {
		return key;
	}
};
const currentRedactedNames = () => get$1(globalThis["~effect/Fiber/currentFiber"]?.context ?? empty$8(), CurrentRedactedNames);
/**
* Query parameter names or patterns to redact in inspection, spans and errors.
*
* **Details**
*
* Defaults match the OpenTelemetry `url.full` list: `X-Amz-Signature`,
* `X-Amz-Credential`, `X-Amz-Security-Token`, `AWSAccessKeyId`, `Signature`,
* `sig` and `X-Goog-Signature`.
* A custom list replaces the defaults. Matching uses `isRedactedName`.
* Redaction leaves request URLs and parameter values unchanged. `Redacted`
* values are redacted regardless of this list.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const CurrentRedactedNames = /*#__PURE__*/ Reference("effect/http/UrlParams/CurrentRedactedNames", { defaultValue: () => [
	"X-Amz-Signature",
	"X-Amz-Credential",
	"X-Amz-Security-Token",
	"AWSAccessKeyId",
	"Signature",
	"sig",
	"X-Goog-Signature"
] });
// node_modules/effect/dist/Latch.js
/**
* Creates a `Latch` synchronously, outside of `Effect`.
*
* **When to use**
*
* Use when you need to allocate a `Latch` synchronously outside an Effect
* workflow.
*
* **Details**
*
* The latch starts closed by default; pass `true` to create it open.
*
* **Example** (Creating a latch unsafely)
*
* ```ts import.meta.vitest
* import { Effect, Fiber, Latch } from "effect"
*
* const latch = Latch.makeUnsafe(false)
* const waiter = latch.await.pipe(Effect.as("opened"))
*
* const program = Effect.gen(function*() {
*   const fiber = yield* Effect.forkChild(waiter)
*   yield* latch.open
*   return yield* Fiber.join(fiber)
* })
*
* await Effect.runPromise(program) // => "opened"
* ```
*
* @see {@link make} for creating a latch inside Effect code
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const makeUnsafe = makeLatchUnsafe;
/**
* Creates a `Latch` inside `Effect`.
*
* **When to use**
*
* Use to create a latch for coordinating fibers inside Effect code.
*
* **Details**
*
* The latch starts closed by default; pass `true` to create it open.
*
* **Example** (Creating a latch)
*
* ```ts import.meta.vitest
* import { Effect, Fiber, Latch } from "effect"
*
* const program = Effect.gen(function*() {
*   const latch = yield* Latch.make(false)
*   const waiter = latch.await.pipe(Effect.as("opened"))
*
*   const fiber = yield* Effect.forkChild(waiter)
*   yield* latch.open
*   return yield* Fiber.join(fiber)
* })
*
* await Effect.runPromise(program) // => "opened"
* ```
*
* @see {@link makeUnsafe} for synchronous allocation outside Effect code
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const make$6 = makeLatch;
// node_modules/effect/dist/MutableRef.js
const TypeId$10 = "~effect/MutableRef";
const MutableRefProto = {
	[TypeId$10]: TypeId$10,
	...PipeInspectableProto,
	toJSON() {
		return {
			_id: "MutableRef",
			current: toJson(this.current)
		};
	}
};
/**
* Creates a new MutableRef with the specified initial value.
*
* **When to use**
*
* Use to create a synchronous `MutableRef` initialized with a value.
*
* **Example** (Creating mutable refs)
*
* ```ts import.meta.vitest
* import { MutableRef } from "effect"
*
* // Create a counter reference
* const counter = MutableRef.make(0)
*
* MutableRef.get(counter) // => 0
*
* // Create a configuration reference
* const config = MutableRef.make({ debug: false, timeout: 5000 })
*
* MutableRef.get(config) // => { debug: false, timeout: 5000 }
*
* // Create a string reference
* const status = MutableRef.make("idle")
* MutableRef.set(status, "running")
*
* MutableRef.get(status) // => "running"
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const make$5 = (value) => {
	const ref = Object.create(MutableRefProto);
	ref.current = value;
	return ref;
};
// node_modules/effect/dist/Channel.js
/**
* Provides low-level building blocks for streaming data through Effect.
*
* A `Channel` can read input elements, write output elements, fail with a typed
* error, and finish with a typed result while managing resources safely.
* Streams and sinks are built on channels, so most application code uses those
* higher-level modules instead. This module is useful when implementing stream
* operators or specialized streaming workflows.
*
* Every channel runs in a scope supplied by its consumer, called the channel
* scope. The run functions create that scope and close it before they return,
* however the channel ends: completion, failure, defect, an early stop by a
* downstream operator, or interruption. `toPull` and `toPullScoped` use the
* scope they are given and leave closing it to its owner. Operators that run
* inner channels, such as `flatMap` and `concat`, may give each inner channel
* a child scope that closes sooner.
*
* `acquireUseRelease`, `ensuring`, `onExit`, and `scoped` finalize when their
* channel ends on its own (completion, failure, or defect), before downstream
* observes that end. `callback`, `callbackArray`, `unwrap`, and
* `acquireRelease` register finalizers in the channel scope, so they run when
* that scope closes. A channel that is abandoned because a downstream operator
* stopped pulling from it is finalized no later than when its channel scope
* closes. Under `toPull`, that can be after the pull has returned its final
* result, so close the scope to release what the channel still holds.
*
* @stability stable
* @since 2.0.0
*/
/**
* Runtime identifier stored on `Channel` values and used by `isChannel` to
* recognize them.
*
* @stability stable
* @category type IDs
* @since 4.0.0
*/
const TypeId$9 = "~effect/Channel";
/**
* Checks whether a value is a `Channel`.
*
* **Example** (Checking for channels)
*
* ```ts import.meta.vitest
* import { Channel } from "effect"
*
* const channel = Channel.succeed(42)
* Channel.isChannel(channel) // => true
* Channel.isChannel("not a channel") // => false
* ```
*
* @stability stable
* @category guards
* @since 3.5.4
*/
const isChannel = (u) => hasProperty(u, TypeId$9);
const ChannelProto = {
	[TypeId$9]: {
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
/**
* Creates a `Channel` from a transformation function that operates on upstream pulls.
*
* **Example** (Creating channels from transforms)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const channel = Channel.fromTransform((upstream, scope) =>
*   Effect.succeed(upstream)
* )
* await Effect.runPromise(Channel.runCollect(channel)) // => []
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const fromTransform = (transform) => {
	const self = Object.create(ChannelProto);
	self.transform = (upstream, scope) => catchCause$1(transform(upstream, scope), (cause) => succeed$2(failCause$2(cause)));
	return self;
};
/**
* Transforms a Channel by applying a function to its Pull implementation.
*
* **Example** (Transforming pull behavior)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* // Transform a channel by modifying its pull behavior
* const originalChannel = Channel.fromIterable([1, 2, 3])
*
* const transformedChannel = Channel.transformPull(
*   originalChannel,
*   (pull, scope) =>
*     Effect.succeed(
*       Effect.map(pull, (value) => value * 2)
*     )
* )
* await Effect.runPromise(Channel.runCollect(transformedChannel)) // => [2, 4, 6]
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const transformPull = (self, f) => fromTransform((upstream, scope) => flatMap$3(toTransform(self)(upstream, scope), (pull) => f(pull, scope)));
/**
* Creates a `Channel` from an `Effect` that produces a `Pull`.
*
* **Example** (Creating channels from pulls)
*
* ```ts import.meta.vitest
* import { Cause, Channel, Effect } from "effect"
*
* const channel = Channel.fromPull(Effect.sync(() => {
*   let emitted = false
*   return Effect.suspend(() => {
*     if (emitted) return Cause.done()
*     emitted = true
*     return Effect.succeed(42)
*   })
* }))
* await Effect.runPromise(Channel.runCollect(channel)) // => [42]
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const fromPull$1 = (effect) => fromTransform((_, __) => effect);
/**
* Creates a `Channel` from a transformation function that operates on upstream
* pulls, but also provides a forked scope that closes when the resulting
* Channel completes.
*
* **When to use**
*
* Use when building channels that require scoped resource lifecycle management,
* providing both the channel scope and a forked scope that automatically closes
* when the channel completes.
*
* @see {@link fromTransform} for a simpler transformation without a forked scope
* @stability stable
* @category constructors
* @since 4.0.0
*/
const fromTransformBracket = (f) => fromTransform(fnUntraced(function* (upstream, scope) {
	const closableScope = forkUnsafe(scope);
	const onCause = (cause) => close(closableScope, doneExitFromCause(cause));
	const pull = yield* onError(f(upstream, scope, closableScope), onCause);
	return onError(pull, onCause);
}));
/**
* Converts a `Channel` back to its underlying transformation function.
*
* **Example** (Extracting channel transforms)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const channel = Channel.succeed(42)
* const transform = Channel.toTransform(channel)
* typeof transform // => "function"
* Effect.runSync(Channel.runCollect(channel)) // => [42]
* ```
*
* @stability stable
* @category destructors
* @since 4.0.0
*/
const toTransform = (channel) => channel.transform;
/**
* The default chunk size used by channels for batching operations.
*
* **Example** (Reading the default chunk size)
*
* ```ts import.meta.vitest
* import { Channel } from "effect"
*
* Channel.DefaultChunkSize // => 4096
* ```
*
* @stability stable
* @category constants
* @since 4.0.0
*/
const DefaultChunkSize = 4096;
/**
* Creates a `Channel` that lazily evaluates to another channel.
*
* **Example** (Suspending channel creation)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const channel = Channel.suspend(() => Channel.succeed(42))
* Effect.runSync(Channel.runCollect(channel)) // => [42]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const suspend$1 = (evaluate) => fromTransform((upstream, scope) => suspend$3(() => toTransform(evaluate())(upstream, scope)));
/**
* Creates a `Channel` from an iterator that emits arrays of elements.
*
* **Details**
*
* Finite fractional `chunkSize` values are rounded down. `NaN` and non-positive
* values are treated as `1` so every successful pull emits a non-empty array.
*
* **Example** (Batching iterator output)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* // Create a channel from a simple iterator
* const numberIterator = (): Iterator<number, string> => {
*   let count = 0
*   return {
*     next: () => {
*       if (count < 3) {
*         return { value: count++, done: false }
*       }
*       return { value: "finished", done: true }
*     }
*   }
* }
*
* const channel = Channel.fromIteratorArray(() => numberIterator(), 2)
* Effect.runSync(Channel.runCollect(channel)) // => [[0, 1], [2]]
* ```
*
* **Example** (Batching generator output)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* // Create channel from a generator function
* function* fibonacci(): Generator<number, void, unknown> {
*   let a = 0, b = 1
*   for (let i = 0; i < 5; i++) {
*     yield a
*     ;[a, b] = [b, a + b]
*   }
* }
*
* const fibChannel = Channel.fromIteratorArray(() => fibonacci(), 3)
* Effect.runSync(Channel.runCollect(fibChannel)) // => [[0, 1, 1], [2, 3]]
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const fromIteratorArray = (iterator, chunkSize = DefaultChunkSize) => {
	const size = normalizeNonEmpty(chunkSize);
	return fromPull$1(sync$1(() => {
		const iter = iterator();
		let done$12 = none();
		return suspend$3(() => {
			if (done$12._tag === "Some") return done(done$12.value);
			const buffer = [];
			while (buffer.length < size) {
				const state = iter.next();
				if (state.done) {
					if (buffer.length === 0) return done(state.value);
					done$12 = some(state.value);
					break;
				}
				buffer.push(state.value);
			}
			return succeed$2(buffer);
		});
	}));
};
/**
* Creates a `Channel` that emits arrays of elements from an iterable.
*
* **Details**
*
* Finite fractional `chunkSize` values are rounded down. `NaN` and non-positive
* values are treated as `1`.
*
* **Example** (Batching iterable output)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const numbers = [1, 2, 3, 4, 5]
* const channel = Channel.fromIterableArray(numbers, 4)
* Effect.runSync(Channel.runCollect(channel)) // => [[1, 2, 3, 4], [5]]
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const fromIterableArray = (iterable, chunkSize = DefaultChunkSize) => fromIteratorArray(() => iterable[Symbol.iterator](), chunkSize);
/**
* Creates a `Channel` that emits a single value and then ends.
*
* **Example** (Creating channels that succeed)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const channel = Channel.succeed(42)
* Effect.runSync(Channel.runCollect(channel)) // => [42]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const succeed = (value) => fromEffect$1(succeed$2(value));
/**
* Represents a `Channel` that emits no elements.
*
* **Example** (Creating empty channels)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* // Create an empty channel
* const emptyChannel = Channel.empty
*
* // Use empty channel in composition
* const combined = Channel.concatWith(emptyChannel, () => Channel.succeed(42))
* // Will immediately provide the second channel's output
*
* // Empty channel can be used as a no-op in conditional logic
* const conditionalChannel = (shouldEmit: boolean) =>
*   shouldEmit ? Channel.succeed("data") : Channel.empty
*
* Effect.runSync(Channel.runCollect(conditionalChannel(true))) // => ["data"]
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const empty$3 = /*#__PURE__*/ fromPull$1(/*#__PURE__*/ succeed$2(/*#__PURE__*/ done()));
/**
* Constructs a channel that fails immediately with the specified error.
*
* **Example** (Failing with an error)
*
* ```ts import.meta.vitest
* import { Channel, Effect, Exit } from "effect"
*
* const failedChannel = Channel.fail("Something went wrong")
* Effect.runSync(Effect.exit(Channel.runCollect(failedChannel))) // => Exit.fail("Something went wrong")
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fail$1 = (error) => fromPull$1(succeed$2(fail$2(error)));
/**
* Constructs a channel that fails immediately with the specified `Cause`.
*
* **When to use**
*
* Use when the channel failure must preserve a full `Cause`, such as defects,
* interruptions, or combined failures.
*
* **Example** (Failing with causes)
*
* ```ts import.meta.vitest
* import { Cause, Channel, Effect, Exit } from "effect"
*
* const simpleCause = Cause.fail("Simple error")
* const failedChannel = Channel.failCause(simpleCause)
* Effect.runSync(Effect.exit(Channel.runCollect(failedChannel))) // => Exit.failCause(simpleCause)
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const failCause = (cause) => fromPull$1(failCause$2(cause));
/**
* Uses an effect to write a single value to the channel.
*
* **Example** (Creating channels from effects)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const successChannel = Channel.fromEffect(
*   Effect.succeed("Hello from effect!")
* )
* Effect.runSync(Channel.runCollect(successChannel)) // => ["Hello from effect!"]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fromEffect$1 = (effect) => fromPull$1(sync$1(() => {
	let done$10 = false;
	return suspend$3(() => {
		if (done$10) return done();
		done$10 = true;
		return effect;
	});
}));
/**
* Creates a channel from a lazily supplied Web `ReadableStream`.
*
* **Details**
*
* Read failures are mapped with `onError`. Finalization cancels the reader and
* releases its lock, or only releases the lock when `releaseLockOnEnd` is set.
* A rejected cancel hook becomes a defect.
*
* **Example** (Reading from a Web stream)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const channel = Channel.fromReadableStream({
*   evaluate: () => new ReadableStream({
*     start(controller) {
*       controller.enqueue(1)
*       controller.close()
*     }
*   }),
*   onError: (cause) => new Error(String(cause))
* })
*
* await Effect.runPromise(Channel.runCollect(channel)) // => [[1]]
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const fromReadableStream$1 = (options) => fromTransform((_, scope) => readableStreamToPullUnsafe({
	scope,
	readable: options.evaluate(),
	onError: options.onError,
	releaseLockOnEnd: options.releaseLockOnEnd
}));
const readableStreamToPullUnsafe = (options) => {
	const reader = options.readable.getReader();
	const exit = options.exit ?? make$5(void 0);
	const pull = suspend$3(() => {
		if (exit.current) return exit.current;
		return matchCauseEffect(tryPromise({
			try: () => reader.read(),
			catch: options.onError
		}), {
			onFailure: (cause) => exit.current ?? failCause$2(cause),
			onSuccess: ({ done: done$13, value }) => {
				if (exit.current) return exit.current;
				return done$13 ? done() : succeed$2(of(value));
			}
		});
	});
	return as(addFinalizer(options.scope, options.releaseLockOnEnd ? sync$1(() => reader.releaseLock()) : promise(() => reader.cancel().catch((error) => reader.closed.then(() => Promise.reject(error), constVoid))).pipe(ensuring$2(sync$1(() => reader.releaseLock())))), pull);
};
/**
* Maps the output of this channel using the specified function.
*
* **Example** (Mapping channel output)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class TransformError extends Data.TaggedError("TransformError")<{
*   readonly reason: string
* }> {}
*
* // Basic mapping of channel values
* const numbersChannel = Channel.fromIterable([1, 2, 3, 4, 5])
* const doubledChannel = Channel.map(numbersChannel, (n) => n * 2)
* Effect.runSync(Channel.runCollect(doubledChannel)) // => [2, 4, 6, 8, 10]
*
* // Transform string data
* const wordsChannel = Channel.fromIterable(["hello", "world", "effect"])
* const upperCaseChannel = Channel.map(wordsChannel, (word) => word.toUpperCase())
* Effect.runSync(Channel.runCollect(upperCaseChannel)) // => ["HELLO", "WORLD", "EFFECT"]
*
* // Complex object transformation
* type User = { id: number; name: string }
* type UserDisplay = { displayName: string; isActive: boolean }
*
* const usersChannel = Channel.fromIterable([
*   { id: 1, name: "Alice" },
*   { id: 2, name: "Bob" }
* ])
* const displayChannel = Channel.map(usersChannel, (user): UserDisplay => ({
*   displayName: `User: ${user.name}`,
*   isActive: true
* }))
* Effect.runSync(Channel.runCollect(displayChannel)) // => [{ displayName: "User: Alice", isActive: true }, { displayName: "User: Bob", isActive: true }]
* ```
*
* @stability stable
* @category sequencing
* @since 2.0.0
*/
const map$1 = /*#__PURE__*/ dual(2, (self, f) => transformPull(self, (pull) => sync$1(() => {
	let i = 0;
	return map$2(pull, (o) => f(o, i++));
})));
const concurrencyIsSequential = (concurrency) => concurrency === void 0 || concurrency !== "unbounded" && concurrency <= 1;
/**
* Maps each output element with an effectful function, preserving the source
* channel's done value.
*
* **When to use**
*
* Use when transforming each channel output needs an Effect, service
* dependency, failure channel, or configured concurrency.
*
* **Details**
*
* The mapping function receives the output element and its zero-based index.
* By default elements are mapped sequentially. Use `options.concurrency` to
* map multiple elements concurrently, and `options.unordered` to allow
* concurrently mapped outputs to be emitted as soon as they complete.
*
* **Example** (Mapping channel output with effects)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const numbersChannel = Channel.fromIterable([1, 2, 3, 4, 5])
* const processedChannel = Channel.mapEffect(
*   numbersChannel,
*   (n) => Effect.succeed(n * n)
* )
* await Effect.runPromise(Channel.runCollect(processedChannel)) // => [1, 4, 9, 16, 25]
* ```
*
* @stability stable
* @category sequencing
* @since 2.0.0
*/
const mapEffect$1 = /*#__PURE__*/ dual((args) => isChannel(args[0]), (self, f, options) => concurrencyIsSequential(options?.concurrency) ? mapEffectSequential(self, f) : mapEffectConcurrent(self, f, options));
const mapEffectSequential = (self, f) => fromTransform((upstream, scope) => {
	let i = 0;
	return map$2(toTransform(self)(upstream, scope), flatMap$3((o) => f(o, i++)));
});
const mapEffectConcurrent = (self, f, options) => fromTransformBracket(fnUntraced(function* (upstream, scope, forkedScope) {
	let i = 0;
	const pull = yield* toTransform(self)(upstream, scope);
	const concurrencyN = options.concurrency === "unbounded" ? Number.MAX_SAFE_INTEGER : Math.min(options.concurrency, Number.MAX_SAFE_INTEGER);
	const queue = yield* bounded(0);
	yield* addFinalizer(forkedScope, shutdown(queue));
	const runFork = runForkWith(yield* context());
	const trackFiber = runIn(forkedScope);
	if (options.unordered) {
		const semaphore = makeUnsafe$1(concurrencyN);
		const release = constant(semaphore.release(1));
		const handle = matchCauseEffect({
			onFailure: (cause) => flatMap$3(failCause$1(queue, cause), release),
			onSuccess: (value) => flatMap$3(offer(queue, value), release)
		});
		yield* semaphore.take(1).pipe(flatMap$3(() => pull), flatMap$3((value) => {
			const index = i++;
			trackFiber(runFork(handle(suspend$3(() => f(value, index)))));
			return void_$1;
		}), forever({ disableYield: true }), catchCause$1((cause) => semaphore.withPermits(concurrencyN - 1)(failCause$1(queue, cause))), forkIn(forkedScope));
	} else {
		const effects = yield* bounded(concurrencyN - 2);
		yield* addFinalizer(forkedScope, shutdown(effects));
		yield* take(effects).pipe(flatten, flatMap$3((value) => offer(queue, value)), forever({ disableYield: true }), catchCause$1((cause) => failCause$1(queue, cause)), forkIn(forkedScope));
		let errorCause;
		const onExit = (exit) => {
			if (exit._tag === "Success") return;
			errorCause = exit.cause;
			failCauseUnsafe(queue, exit.cause);
		};
		yield* pull.pipe(flatMap$3((value) => {
			if (errorCause) return failCause$2(errorCause);
			const index = i++;
			const fiber = runFork(suspend$3(() => f(value, index)));
			trackFiber(fiber);
			fiber.addObserver(onExit);
			return offer(effects, join(fiber));
		}), forever({ disableYield: true }), catchCause$1((cause) => offer(effects, failCause$3(cause)).pipe(andThen$1(failCause$1(effects, cause)))), forkIn(forkedScope));
	}
	return take(queue);
}));
/**
* Maps each output element to a channel and flattens the child channel
* outputs.
*
* **Details**
*
* The source channel's done value is preserved. Child channel done values are
* used only for child-channel completion. By default child channels are run
* sequentially. Use `options.concurrency` and `options.bufferSize` to run child
* channels concurrently.
*
* **Example** (Flat mapping channel output)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class ProcessError extends Data.TaggedError("ProcessError")<{
*   readonly cause: string
* }> {}
*
* // Create a channel that outputs numbers
* const numberChannel = Channel.fromIterable([1, 2, 3])
*
* // FlatMap each number to create new channels
* const flatMappedChannel = Channel.flatMap(
*   numberChannel,
*   (n) =>
*     Channel.fromIterable(Array.from({ length: n }, (_, i) => `item-${n}-${i}`))
* )
*
* Effect.runSync(Channel.runCollect(flatMappedChannel)) // => ["item-1-0", "item-2-0", "item-2-1", "item-3-0", "item-3-1", "item-3-2"]
* ```
*
* @stability stable
* @category sequencing
* @since 2.0.0
*/
const flatMap$1 = /*#__PURE__*/ dual((args) => isChannel(args[0]), (self, f, options) => concurrencyIsSequential(options?.concurrency) ? flatMapSequential(self, f) : flatMapConcurrent(self, f, options));
const flatMapSequential = (self, f) => fromTransform((upstream, scope) => map$2(toTransform(self)(upstream, scope), (pull) => {
	let childPull;
	let childScope;
	const makePull = flatMap$3(pull, (value) => {
		childScope ??= forkUnsafe(scope);
		return flatMapEager(toTransform(f(value))(upstream, childScope), (pull) => {
			childPull = catchHalt(pull);
			return childPull;
		});
	});
	const catchHalt = catchDone((_) => {
		childPull = void 0;
		if (childScope.state._tag === "Empty") return makePull;
		const close$2 = close(childScope, void_$2);
		childScope = void 0;
		return flatMap$3(close$2, () => makePull);
	});
	return suspend$3(() => childPull ?? makePull);
}));
const flatMapConcurrent = (self, f, options) => self.pipe(map$1(f), mergeAll(options));
/**
* Flattens a channel that outputs arrays into a channel that outputs individual elements.
*
* **Example** (Flattening arrays of channel output)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class FlattenError extends Data.TaggedError("FlattenError")<{
*   readonly message: string
* }> {}
*
* // Create a channel that outputs arrays
* const arrayChannel = Channel.fromIterable([
*   [1, 2, 3],
*   [4, 5],
*   [6, 7, 8, 9]
* ])
*
* // Flatten the arrays into individual elements
* const flattenedChannel = Channel.flattenArray(arrayChannel)
*
* Effect.runSync(Channel.runCollect(flattenedChannel)) // => [1, 2, 3, 4, 5, 6, 7, 8, 9]
* ```
*
* @stability stable
* @category transforming
* @since 4.0.0
*/
const flattenArray = (self) => transformPull(self, (pull) => {
	let array;
	let index = 0;
	const pump = suspend$3(function loop() {
		if (array === void 0) return flatMap$3(pull, (array_) => {
			switch (array_.length) {
				case 0: return loop();
				case 1: return succeed$2(array_[0]);
				default:
					array = array_;
					return succeed$2(array_[index++]);
			}
		});
		const next = array[index++];
		if (index >= array.length) {
			array = void 0;
			index = 0;
		}
		return succeed$2(next);
	});
	return succeed$2(pump);
});
/**
* Catches any cause of failure from the channel and allows recovery by
* creating a new channel based on the caught cause.
*
* **Example** (Recovering from failure causes)
*
* ```ts import.meta.vitest
* import { Cause, Channel, Data, Effect } from "effect"
*
* class ProcessError extends Data.TaggedError("ProcessError")<{
*   readonly reason: string
* }> {}
*
* class RecoveryError extends Data.TaggedError("RecoveryError")<{
*   readonly message: string
* }> {}
*
* // Create a failing channel
* const failingChannel = Channel.fail(
*   new ProcessError({ reason: "network error" })
* )
*
* // Catch the cause and provide recovery
* const recoveredChannel = Channel.catchCause(failingChannel, (cause) => {
*   if (Cause.hasFails(cause)) {
*     return Channel.succeed("Recovered from failure")
*   }
*   return Channel.succeed("Recovered from interruption")
* })
*
* Effect.runSync(Channel.runCollect(recoveredChannel)) // => ["Recovered from failure"]
* ```
*
* @stability stable
* @category error handling
* @since 2.0.0
*/
const catchCause = /*#__PURE__*/ dual(2, (self, f) => fromTransform((upstream, scope) => {
	let forkedScope = forkUnsafe(scope);
	return map$2(toTransform(self)(upstream, forkedScope), (pull) => {
		let currentPull = pull.pipe(catchCause$1((cause) => {
			if (isDoneCause(cause)) return failCause$2(cause);
			const toClose = forkedScope;
			forkedScope = forkUnsafe(scope);
			return close(toClose, failCause$3(cause)).pipe(andThen$1(toTransform(f(cause))(upstream, forkedScope)), flatMap$3((childPull) => {
				currentPull = childPull;
				return childPull;
			}));
		}));
		return suspend$3(() => currentPull);
	});
}));
/**
* Recovers from channel failures whose full `Cause` is selected by a `Filter`.
*
* **When to use**
*
* Use when you need to recover a channel only from causes selected by a
* `Filter`, while giving the recovery both the selected value and the original
* `Cause`.
*
* **Details**
*
* When the filter succeeds, the recovery function receives the selected value
* and the original cause. When the filter fails, the returned channel fails
* with the residual cause produced by the filter.
*
* @see {@link catchCauseIf} for selecting causes with a predicate
* @see {@link catchFilter} for selecting typed errors with a `Filter`
* @see {@link catchCause} for recovering from every cause
*
* @stability stable
* @category error handling
* @since 4.0.0
*/
const catchCauseFilter = /*#__PURE__*/ dual(3, (self, filter, f) => catchCause(self, (cause) => {
	const result = filter(cause);
	return isFailure(result) ? failCause(result.failure) : f(result.success, cause);
}));
const catch_ = /*#__PURE__*/ dual(2, (self, f) => catchCauseFilter(self, findRecoverableError, (e) => f(e)));
/**
* Recovers from typed channel errors that match a predicate or refinement.
*
* **When to use**
*
* Use to recover from typed channel errors when a predicate or refinement
* selects the failures that should switch to a recovery channel.
*
* **Details**
*
* Matching errors are handled by the recovery function. Non-matching errors
* are handled by `orElse` when provided. Without `orElse`, non-matching errors
* are re-failed.
*
* **Gotchas**
*
* If the cause contains a defect, the handler is skipped and every typed error
* is converted to a defect, preserving reason order and interrupts. An
* interruption alongside a typed error does not prevent recovery.
*
* @see {@link catch_ catch} for recovering from every typed channel error
* @see {@link catchFilter} for selecting typed errors with a `Filter`
* @see {@link catchTag} for selecting tagged typed errors
* @see {@link catchCauseFilter} for selecting full causes with a `Filter`
*
* @stability stable
* @category error handling
* @since 4.0.0
*/
const catchIf$1 = /*#__PURE__*/ dual((args) => isChannel(args[0]), (self, predicate, f, orElse) => catch_(self, (err) => {
	return predicate(err) ? f(err) : orElse ? orElse(err) : fail$1(err);
}));
/**
* Transforms the typed errors of a channel using the specified function.
*
* **Details**
*
* Maps every typed error in the cause, preserving defects, interrupts and
* reason order. Unlike typed recovery, mapping does not convert errors to defects.
*
* @stability stable
* @category error handling
* @since 2.0.0
*/
const mapError$1 = /*#__PURE__*/ dual(2, (self, f) => transformPull(self, (pull) => succeed$2(mapError$2(pull, (err) => isDone(err) ? err : f(err)))));
/**
* Merges multiple channels with specified concurrency and buffering options.
*
* **When to use**
*
* Use when channel outputs are themselves channels and multiple inner channels
* should run with configured concurrency and buffering.
*
* **Example** (Merging nested channels)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class MergeAllError extends Data.TaggedError("MergeAllError")<{
*   readonly reason: string
* }> {}
*
* // Create channels that output other channels
* const nestedChannels = Channel.fromIterable([
*   Channel.fromIterable([1, 2]),
*   Channel.fromIterable([3, 4]),
*   Channel.fromIterable([5, 6])
* ])
*
* // Merge all channels with bounded concurrency
* const mergedChannel = Channel.mergeAll({
*   concurrency: 1,
*   bufferSize: 16
* })(nestedChannels)
*
* await Effect.runPromise(Channel.runCollect(mergedChannel)) // => [1, 2, 3, 4, 5, 6]
* ```
*
* @stability stable
* @category combining
* @since 2.0.0
*/
const mergeAll = /*#__PURE__*/ dual(2, (channels, { bufferSize = 16, concurrency, switch: switch_ = false }) => fromTransformBracket(fnUntraced(function* (upstream, scope, forkedScope) {
	const concurrencyN = concurrency === "unbounded" ? Number.MAX_SAFE_INTEGER : Math.max(1, concurrency);
	const semaphore = switch_ ? void 0 : makeUnsafe$1(concurrencyN);
	const doneLatch = yield* make$6(true);
	const fibers = /* @__PURE__ */ new Map();
	const queue = yield* bounded(bufferSize);
	yield* addFinalizer(forkedScope, shutdown(queue));
	const pull = yield* toTransform(channels)(upstream, scope);
	yield* gen(function* () {
		while (true) {
			let pullFiber;
			if (semaphore) {
				if (fibers.size < concurrencyN) yield* semaphore.take(1);
				else {
					pullFiber = yield* forkChild(pull);
					yield* raceFirst(semaphore.take(1), andThen$1(join(pullFiber), never));
				}
			}
			const channel = pullFiber === void 0 ? yield* pull : yield* join(pullFiber);
			const childScope = forkUnsafe(forkedScope);
			const childPull = yield* toTransform(channel)(upstream, childScope);
			while (fibers.size >= concurrencyN) {
				const [fiber, fiberScope] = headUnsafe(fibers);
				fibers.delete(fiber);
				if (fibers.size === 0) yield* doneLatch.open;
				yield* interrupt(fiber);
				yield* ignoreCause(close(fiberScope, interrupt$1()));
			}
			const fiber = yield* childPull.pipe(tap(() => yieldNow), flatMap$3((value) => offer(queue, value)), forever({ disableYield: true }), onError(fnUntraced(function* (cause) {
				const exit$1 = doneExitFromCause(cause);
				const closeExit = yield* exit(close(childScope, exit$1));
				if (!fibers.has(fiber)) return;
				const failure = asVoidAll([exit$1, closeExit]);
				if (isFailure$1(failure)) yield* failCause$1(queue, failure.cause);
				fibers.delete(fiber);
				if (semaphore) yield* semaphore.release(1);
				if (fibers.size === 0) yield* doneLatch.open;
			})), forkChild);
			doneLatch.closeUnsafe();
			fibers.set(fiber, childScope);
		}
	}).pipe(catchCause$1((cause) => {
		const halt = filterDone(cause);
		if (isSuccess(halt)) return doneLatch.whenOpen(failCause$1(queue, cause));
		return failCause$1(queue, cause);
	}), forkIn(forkedScope));
	return take(queue);
})));
/**
* Returns a new channel, which is the merge of this channel and the specified
* channel.
*
* **Example** (Merging channels)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* // Create two channels
* const leftChannel = Channel.fromIterable([1, 2, 3])
* const rightChannel = Channel.fromIterable(["a", "b", "c"])
*
* // The default "both" strategy waits for both channels to complete
* const mergedChannel = Channel.merge(leftChannel, rightChannel)
*
* const values = await Effect.runPromise(Channel.runCollect(mergedChannel))
* values.map(String).sort() // => ["1", "2", "3", "a", "b", "c"]
* ```
*
* @stability stable
* @category combining
* @since 4.0.0
*/
const merge = /*#__PURE__*/ dual((args) => isChannel(args[0]) && isChannel(args[1]), (left, right, options) => fromTransformBracket(fnUntraced(function* (upstream, _scope, forkedScope) {
	const strategy = options?.haltStrategy ?? "both";
	const queue = yield* bounded(0);
	yield* addFinalizer(forkedScope, shutdown(queue));
	let done = 0;
	function onExit(side, cause) {
		done++;
		if (!isDoneCause(cause)) return failCause$1(queue, cause);
		switch (strategy) {
			case "both": return done === 2 ? failCause$1(queue, cause) : void_$1;
			case "left":
			case "right": return side === strategy ? failCause$1(queue, cause) : void_$1;
			case "either": return failCause$1(queue, cause);
		}
	}
	const runSide = (side, channel, scope) => toTransform(channel)(upstream, scope).pipe(flatMap$3((pull) => pull.pipe(flatMap$3((value) => offer(queue, value)), forever)), onError((cause) => onExitPrimitive$1(doneExitFromCause(cause), (exit) => close(scope, exit)).pipe(matchCauseEffect({
		onFailure: (cause) => onExit(side, cause),
		onSuccess: () => onExit(side, cause)
	}))), forkIn(forkedScope, { startImmediately: true }));
	yield* runSide("left", left, forkUnsafe(forkedScope));
	yield* runSide("right", right, forkUnsafe(forkedScope));
	return take(queue);
})));
/**
* Constructs a `Channel` from a scoped effect that will result in a
* `Channel` if successful.
*
* **Details**
*
* The effect runs in the channel scope, so finalizers it registers run when
* that scope closes.
*
* **Example** (Unwrapping channel effects)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class UnwrapError extends Data.TaggedError("UnwrapError")<{
*   readonly reason: string
* }> {}
*
* // Create an effect that produces a channel
* const channelEffect = Effect.succeed(
*   Channel.fromIterable([1, 2, 3])
* )
*
* // Unwrap the effect to get the channel
* const unwrappedChannel = Channel.unwrap(channelEffect)
*
* Effect.runSync(Channel.runCollect(unwrappedChannel)) // => [1, 2, 3]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const unwrap$1 = (channel) => fromTransform((upstream, scope) => {
	let pull;
	return succeed$2(suspend$3(() => {
		if (pull) return pull;
		return channel.pipe(provide(scope), flatMap$3((channel) => toTransform(channel)(upstream, scope)), flatMap$3((pull_) => pull = pull_));
	}));
});
/**
* Interrupts a channel when another effect completes.
*
* **When to use**
*
* Use to race channel execution against an external effect whose success can
* become the channel's done value.
*
* **Details**
*
* If the effect completes first, its success value becomes the returned
* channel's done value. If the channel completes first, the original channel's
* done value is preserved.
*
* @stability stable
* @category interruption
* @since 2.0.0
*/
const interruptWhen$1 = /*#__PURE__*/ dual(2, (self, effect) => merge(self, fromPull$1(succeed$2(flatMap$3(effect, done))), { haltStrategy: "either" }));
/**
* Returns a channel with an exit-aware finalizer that is guaranteed to run once
* the channel begins execution, whether it succeeds or fails.
*
* **Details**
*
* The finalizer runs when the channel ends on its own (completion, failure, or
* defect), before downstream observes that end. If a downstream operator stops
* pulling first, it runs no later than when the channel scope closes.
*
* **Example** (Running exit finalizers)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect, Exit } from "effect"
*
* class ExitError extends Data.TaggedError("ExitError")<{
*   readonly stage: string
* }> {}
*
* // Create a channel
* const dataChannel = Channel.fromIterable([1, 2, 3])
*
* // Attach exit handler
* const exits: Array<Exit.Exit<void, ExitError>> = []
* const channelWithExit = Channel.onExit(dataChannel, (exit) => {
*   exits.push(exit)
*   return Effect.void
* })
* const observed = [await Effect.runPromise(Channel.runCollect(channelWithExit)), exits] // => [[1, 2, 3], [Exit.void]]
* ```
*
* @stability stable
* @category resource management
* @since 4.0.0
*/
const onExit = /*#__PURE__*/ dual(2, (self, finalizer) => fromTransformBracket((upstream, scope, forkedScope) => addFinalizerExit(forkedScope, finalizer).pipe(andThen$1(toTransform(self)(upstream, scope)))));
/**
* Returns a channel with a finalizer effect that is guaranteed to run once the
* channel begins execution, whether it succeeds or fails.
*
* **Details**
*
* The finalizer runs when the channel ends on its own (completion, failure, or
* defect), before downstream observes that end. If a downstream operator stops
* pulling first, it runs no later than when the channel scope closes.
*
* **Example** (Ensuring cleanup runs)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class EnsureError extends Data.TaggedError("EnsureError")<{
*   readonly operation: string
* }> {}
*
* // Create a channel
* const dataChannel = Channel.fromIterable([1, 2, 3])
*
* // Ensure cleanup always runs
* const events: Array<string> = []
* const channelWithCleanup = Channel.ensuring(
*   dataChannel,
*   Effect.sync(() => events.push("cleanup"))
* )
* const observed = [await Effect.runPromise(Channel.runCollect(channelWithCleanup)), events] // => [[1, 2, 3], ["cleanup"]]
* ```
*
* @stability stable
* @category resource management
* @since 2.0.0
*/
const ensuring$1 = /*#__PURE__*/ dual(2, (self, finalizer) => onExit(self, (_) => finalizer));
const runWith = (self, f, onHalt) => suspend$3(() => {
	const scope = makeUnsafe$2();
	const makePull = toTransform(self)(done(), scope);
	return catchDone(flatMap$3(makePull, f), onHalt ? onHalt : succeed$2).pipe(onExit$1((exit) => close(scope, exit)));
});
/**
* Runs a channel and applies an effect to each output element.
*
* **Example** (Running effects for each output)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class ForEachError extends Data.TaggedError("ForEachError")<{
*   readonly element: unknown
* }> {}
*
* // Create a channel with numbers
* const numbersChannel = Channel.fromIterable([1, 2, 3])
*
* // Run forEach to process each element
* const processed: Array<number> = []
* const forEachEffect = Channel.runForEach(
*   numbersChannel,
*   (n) => Effect.sync(() => processed.push(n))
* )
*
* await Effect.runPromise(forEachEffect)
* processed // => [1, 2, 3]
* ```
*
* @stability stable
* @category running
* @since 4.0.0
*/
const runForEach = /*#__PURE__*/ dual(2, (self, f) => runWith(self, (pull) => forever(flatMap$3(pull, f), { disableYield: true })));
/**
* Concatenates a channel's `Uint8Array` chunks into a single `Uint8Array`.
*
* **Gotchas**
*
* This materializes the full content in memory. The source channel must not
* reuse or mutate emitted buffers, which are retained until collection completes.
*
* **Example** (Joining channel byte chunks)
*
* ```ts import.meta.vitest
* import { Channel, Effect } from "effect"
*
* const channel = Channel.fromArray([
*   [new Uint8Array([1, 2])],
*   [new Uint8Array([3, 4])]
* ] as const)
*
* const bytes = Effect.runSync(Channel.mkUint8Array(channel))
* Array.from(bytes) // => [1, 2, 3, 4]
* ```
*
* @stability stable
* @category running
* @since 4.0.0
*/
const mkUint8Array = (self) => map$2(runFold(self, () => ({
	bytes: 0,
	arrays: []
}), (acc, chunk) => {
	for (let i = 0; i < chunk.length; i++) {
		acc.bytes += chunk[i].length;
		acc.arrays.push(chunk[i]);
	}
	return acc;
}), ({ arrays, bytes }) => {
	const result = new Uint8Array(bytes);
	let offset = 0;
	for (let i = 0; i < arrays.length; i++) {
		const array = arrays[i];
		result.set(array, offset);
		offset += array.length;
	}
	return result;
});
/**
* Runs a channel and folds over all output elements with an accumulator.
*
* **Example** (Folding channel output)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class FoldError extends Data.TaggedError("FoldError")<{
*   readonly operation: string
* }> {}
*
* // Create a channel with numbers
* const numbersChannel = Channel.fromIterable([1, 2, 3, 4, 5])
*
* // Fold to calculate sum
* const sumEffect = Channel.runFold(numbersChannel, () => 0, (acc, n) => acc + n)
*
* Effect.runSync(sumEffect) // => 15
* ```
*
* @stability stable
* @category running
* @since 4.0.0
*/
const runFold = /*#__PURE__*/ dual(3, (self, initial, f) => suspend$3(() => {
	let state = initial();
	return runWith(self, (pull) => whileLoop({
		while: constTrue,
		body: () => pull,
		step: (value) => {
			state = f(state, value);
		}
	}), () => succeed$2(state));
}));
/**
* Converts a channel to a scoped `Pull` for low-level consumption.
*
* **Details**
*
* The channel runs in the provided `Scope`, which the pull leaves open; close
* it to release any resources the channel still holds. Consume the pull only
* while that scope remains open. Pulls are serialized so only one pull is
* evaluated at a time.
*
* **Example** (Converting channels to pulls)
*
* ```ts import.meta.vitest
* import { Channel, Data, Effect } from "effect"
*
* class PullError extends Data.TaggedError("PullError")<{
*   readonly step: string
* }> {}
*
* // Create a channel
* const numbersChannel = Channel.fromIterable([1, 2, 3])
*
* const program = Effect.scoped(Effect.gen(function*() {
*   const pull = yield* Channel.toPull(numbersChannel)
*   return [yield* pull, yield* pull, yield* pull]
* }))
* await Effect.runPromise(program) // => [1, 2, 3]
* ```
*
* @stability stable
* @category destructors
* @since 2.0.0
*/
const toPull$1 = /*#__PURE__*/ fnUntraced(function* (self) {
	const semaphore = makeUnsafe$1(1);
	const context$1 = yield* context();
	const scope = get$1(context$1, Scope);
	return (yield* toTransform(self)(done(), scope)).pipe(provideContext(context$1), semaphore.withPermits(1));
}, /*#__PURE__*/ catchCause$1((cause) => succeed$2(failCause$2(cause))));
// node_modules/effect/dist/internal/stream.js
const TypeId$8 = "~effect/Stream";
const streamVariance = {
	_R: identity,
	_E: identity,
	_A: identity
};
const Stream = function(channel) {
	this.channel = channel;
};
Stream.prototype = {
	[TypeId$8]: streamVariance,
	pipe() {
		return pipeArguments(this, arguments);
	}
};
/** @internal */
const fromChannel$1 = (channel) => new Stream(channel);
// node_modules/effect/dist/Stream.js
/**
* Describes effectful sources that emit values over time.
*
* A `Stream<A, E, R>` can emit many `A` values, fail with `E`, and require
* services `R` while it is being consumed. Streams are useful for data that is
* pulled in steps, such as values from collections, queues, pubsubs, schedules,
* callbacks, async iterables, or platform streams. The APIs here cover the full
* stream lifecycle: create a stream, transform or combine it, control buffering
* and timing, handle failures, and finally consume it.
*
* Every stream runs in a scope supplied by its consumer, called the stream's
* scope. The run functions create that scope and close it before they return,
* however the stream ends: completion, failure, defect, an early stop by a
* downstream operator such as `take`, or interruption. `toPull` uses the scope
* it is given and leaves closing it to its owner. Operators that run inner
* streams, such as `flatMap` and `concat`, may give each inner stream a child
* scope that closes sooner.
*
* `ensuring`, `onExit`, and `scoped` finalize when their stream ends on its own
* (completion, failure, or defect), before downstream observes that end.
* `callback` and `unwrap` register finalizers in the stream's scope, so they
* run when that scope closes. A stream that is abandoned because a downstream
* operator such as `take` stopped pulling from it is finalized no later than
* when its scope closes. Under `toPull`, that can be after the pull has
* returned its final result, so close the scope to release what the stream
* still holds. `toQueue` and `toPubSub` use the given scope for the queue or
* pubsub and for the fiber that feeds it. That fiber runs the stream like a run
* function, so the stream's resources are released when it ends, without
* waiting for the scope to close.
*
* @stability stable
* @since 2.0.0
*/
/**
* Runtime identifier stored on `Stream` values and used by `isStream` to
* recognize them.
*
* **Details**
*
* This marker is part of the runtime representation of `Stream` values. Prefer
* `isStream` when narrowing unknown values.
*
* @see {@link isStream} for the public guard that checks this identifier
*
* @stability stable
* @category type IDs
* @since 4.0.0
*/
const TypeId$7 = "~effect/Stream";
/**
* Checks whether a value is a Stream.
*
* **Example** (Checking whether a value is a Stream)
*
* ```ts import.meta.vitest
* import { Stream } from "effect"
*
* Stream.isStream(Stream.make(1, 2, 3)) // => true
* Stream.isStream({ data: [1, 2, 3] }) // => false
* ```
*
* @stability stable
* @category guards
* @since 4.0.0
*/
const isStream = (u) => hasProperty(u, TypeId$7);
/**
* Creates a stream from a array-emitting `Channel`.
*
* **Example** (Creating a stream from an array-emitting channel)
*
* ```ts import.meta.vitest
* import { Channel, Effect, Stream } from "effect"
*
* const channel = Channel.succeed([1, 2, 3] as const)
* const stream = Stream.fromChannel(channel)
* await Effect.runPromise(Stream.runCollect(stream)) // => [1, 2, 3]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fromChannel = fromChannel$1;
/**
* Creates a stream from an effect.
*
* **Example** (Creating a stream from an effect)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const stream = Stream.fromEffect(Effect.succeed(42))
* await Effect.runPromise(Stream.runCollect(stream)) // => [42]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fromEffect = (effect) => fromChannel(fromEffect$1(map$2(effect, of)));
/**
* Creates a stream from a pull effect, such as one produced by `Stream.toPull`.
*
* **Details**
*
* A pull effect yields chunks on demand and completes when the upstream stream ends.
* See `Stream.toPull` for a matching producer.
*
* **Example** (Creating a stream from a pull effect)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const program = Effect.scoped(
*   Effect.gen(function*() {
*     const source = Stream.make(1, 2, 3)
*     const pull = yield* Stream.toPull(source)
*     const stream = Stream.fromPull(Effect.succeed(pull))
*     return yield* Stream.runCollect(stream)
*   })
* )
*
* await Effect.runPromise(program) // => [1, 2, 3]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fromPull = (pull) => fromChannel(fromPull$1(pull));
/**
* Creates a channel from a stream.
*
* **Example** (Converting a stream to a channel)
*
* ```ts import.meta.vitest
* import { Channel, Effect, Stream } from "effect"
*
* const channel = Stream.toChannel(Stream.make(1, 2, 3))
* const values = await Effect.runPromise(Channel.runCollect(channel))
* values.flat() // => [1, 2, 3]
* ```
*
* @stability stable
* @category destructors
* @since 2.0.0
*/
const toChannel = (stream) => stream.channel;
/**
* Creates an empty stream.
*
* **Example** (Creating an empty stream)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* await Effect.runPromise(Stream.runCollect(Stream.empty)) // => []
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const empty$2 = /*#__PURE__*/ fromChannel(empty$3);
/**
* Creates a lazily constructed stream.
*
* **Details**
*
* The stream factory is evaluated each time the stream is run.
*
* **Example** (Creating a lazily constructed stream)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* await Effect.runPromise(Stream.suspend(() => Stream.make(1, 2, 3)).pipe(Stream.runCollect)) // => [1, 2, 3]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const suspend = (stream) => {
	const suspended = fromChannel(suspend$1(() => stream().channel));
	suspendedStreams.set(suspended, stream);
	return suspended;
};
const suspendedStreams = /*#__PURE__*/ new WeakMap();
/**
* Terminates with the specified error.
*
* **Example** (Failing a stream)
*
* ```ts import.meta.vitest
* import { Effect, Exit, Stream } from "effect"
*
* await Effect.runPromise(Effect.exit(Stream.runCollect(Stream.fail("Uh oh!")))) // => Exit.fail("Uh oh!")
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fail = (error) => fromChannel(fail$1(error));
/**
* Creates a new `Stream` from an iterable collection of values.
*
* **Details**
*
* - `chunkSize`: Maximum number of values emitted per chunk. Finite fractional
*   values are rounded down, while `NaN` and non-positive values are treated as
*   `1`.
*
* **Example** (Creating a stream from an iterable)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const numbers = [1, 2, 3]
*
* const program = Effect.gen(function*() {
*   const stream = Stream.fromIterable(numbers)
*   const values = yield* Stream.runCollect(stream)
*   values // => [1, 2, 3]
* })
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fromIterable = (iterable, options) => Array.isArray(iterable) && options?.chunkSize === void 0 ? fromArray(iterable) : fromChannel(fromIterableArray(iterable, options?.chunkSize));
/**
* Creates a stream from an array of values.
*
* **Example** (Creating a stream from an array of values)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const program = Effect.gen(function*() {
*   const stream = Stream.fromArray([1, 2, 3])
*   const values = yield* Stream.runCollect(stream)
*   values // => [1, 2, 3]
* })
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
const fromArray = (array) => isReadonlyArrayNonEmpty(array) ? fromChannel(succeed(array)) : empty$2;
/**
* Creates a stream from a lazily supplied Web `ReadableStream`.
*
* **Details**
*
* The stream reads from a `ReadableStreamDefaultReader` and maps read failures
* with `onError`. Finalization cancels the reader and releases its lock, or
* only releases the lock when `releaseLockOnEnd` is set. A rejected cancel
* hook becomes a defect.
*
* **Example** (Creating a stream from a ReadableStream)
*
* ```ts import.meta.vitest
* import { Data, Effect, Stream } from "effect"
*
* class StreamError extends Data.TaggedError("StreamError")<{ readonly cause: unknown }> {}
*
* const readableStream = new ReadableStream({
*   start(controller) {
*     controller.enqueue(1)
*     controller.enqueue(2)
*     controller.enqueue(3)
*     controller.close()
*   }
* })
*
* const program = Effect.gen(function*() {
*   const stream = Stream.fromReadableStream({
*     evaluate: () => readableStream,
*     onError: (cause) => new StreamError({ cause })
*   })
*   const values = yield* Stream.runCollect(stream)
*   values // => [1, 2, 3]
* })
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const fromReadableStream = (options) => fromChannel(fromReadableStream$1(options));
/**
* Creates a stream by repeatedly evaluating an effectful page function.
*
* **When to use**
*
* Use to consume paginated APIs where each step returns a batch of values
* together with an optional next state.
*
* **Details**
*
* This is similar to {@link unfold}, but each step can emit zero or more values
* and independently decide whether another state should be requested.
*
* **Example** (Paginating stream state)
*
* ```ts import.meta.vitest
* import { Effect, Option, Stream } from "effect"
*
* const stream = Stream.paginate(0, (n: number) =>
*   Effect.succeed(
*     [
*       [n],
*       n < 3 ? Option.some(n + 1) : Option.none<number>()
*     ] as const
*   ))
*
* await Effect.runPromise(Stream.runCollect(stream)) // => [0, 1, 2, 3]
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const paginate = (s, f) => fromPull(sync$1(() => {
	let state = s;
	let done$6 = false;
	return suspend$3(function loop() {
		if (done$6) return done();
		return flatMap$3(f(state), ([a, s]) => {
			if (isNone(s)) done$6 = true;
			else state = s.value;
			if (!isReadonlyArrayNonEmpty(a)) return loop();
			return succeed$2(a);
		});
	});
}));
/**
* Creates a stream produced from an `Effect`.
*
* **Details**
*
* The effect runs in the stream's scope, so finalizers it registers run when
* that scope closes.
*
* **Example** (Unwrapping a stream effect)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const effect = Effect.succeed(Stream.make(1, 2, 3))
*
* const stream = Stream.unwrap(effect)
*
* const program = Effect.gen(function*() {
*   const chunk = yield* Stream.runCollect(stream)
*   chunk // => [ 1, 2, 3 ]
* })
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
const unwrap = (effect) => fromChannel(unwrap$1(map$2(effect, toChannel)));
/**
* Transforms the elements of this stream using the supplied function.
*
* **Example** (Mapping stream values)
*
* ```ts import.meta.vitest
* import { Effect, Option, Stream } from "effect"
*
* const stream = Stream.fromArray([1, 2, 3]).pipe(Stream.map((n, i) => n + i))
* await Effect.runPromise(Stream.runCollect(stream)) // => [1, 3, 5]
* ```
*
* @stability stable
* @category mapping
* @since 2.0.0
*/
const map = /*#__PURE__*/ dual(2, (self, f) => suspend(() => {
	let i = 0;
	return fromChannel(map$1(self.channel, map$3((o) => f(o, i++))));
}));
/**
* Maps over elements of the stream with the specified effectful function.
*
* **When to use**
*
* Use when each stream element transformation needs an Effect, service
* dependency, failure channel, or configured concurrency.
*
* **Example** (Effectfully mapping stream values)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const events: Array<string> = []
* const stream = Stream.make(1, 2, 3)
*
* const mappedStream = stream.pipe(
*   Stream.mapEffect((n) =>
*     Effect.sync(() => {
*       events.push(`Processing: ${n}`)
*       return n * 2
*     })
*   )
* )
*
* const program = Effect.gen(function*() {
*   const result = yield* Stream.runCollect(mappedStream)
*   result // => [2, 4, 6]
* })
*
* await Effect.runPromise(program)
* events // => ["Processing: 1", "Processing: 2", "Processing: 3"]
* ```
*
* @stability stable
* @category mapping
* @since 2.0.0
*/
const mapEffect = /*#__PURE__*/ dual((args) => isStream(args[0]), (self, f, options) => self.channel.pipe(flattenArray, mapEffect$1(f, options), map$1(of), fromChannel));
/**
* Maps each element to a stream and flattens the resulting streams.
*
* **Details**
*
* With the default sequential concurrency, inner streams are concatenated in
* input order. When `concurrency` is greater than `1` or `"unbounded"`,
* multiple inner streams may run at the same time and their outputs are merged
* as they arrive.
*
* **Example** (Flat mapping stream values)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const program = Effect.gen(function*() {
*   const values = yield* Stream.make(1, 2, 3).pipe(
*     Stream.flatMap((n) => Stream.make(n, n * 2)),
*     Stream.runCollect
*   )
*   values // => [ 1, 2, 2, 4, 3, 6 ]
* })
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category sequencing
* @since 2.0.0
*/
const flatMap = /*#__PURE__*/ dual((args) => isStream(args[0]), (self, f, options) => self.channel.pipe(flattenArray, flatMap$1((a) => f(a).channel, options), fromChannel));
/**
* Recovers from errors that match a predicate by switching to a recovery stream.
*
* **Details**
*
* When a failure matches the filter, the stream switches to the recovery
* stream. Non-matching failures propagate downstream, so the error type is
* preserved unless the filter narrows it.
*
* **Gotchas**
*
* If the cause contains a defect, the handler is skipped and every typed error
* is converted to a defect, preserving reason order and interrupts. An
* interruption alongside a typed error does not prevent recovery.
*
* **Example** (Catching matching failures)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const stream = Stream.make(1, 2).pipe(
*   Stream.concat(Stream.fail(42)),
*   Stream.catchIf(
*     (error): error is 42 => error === 42,
*     () => Stream.make(999)
*   )
* )
*
* const program = Effect.gen(function*() {
*   const values = yield* Stream.runCollect(stream)
*   values // => [ 1, 2, 999 ]
* })
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category error handling
* @since 4.0.0
*/
const catchIf = /*#__PURE__*/ dual((args) => isStream(args[0]), (self, predicate, f, orElse) => fromChannel(catchIf$1(toChannel(self), predicate, (e) => f(e).channel, orElse && ((e) => orElse(e).channel))));
/**
* Transforms the errors emitted by this stream using `f`.
*
* **Details**
*
* Maps every typed error in the cause, preserving defects, interrupts and
* reason order. Unlike typed recovery, mapping does not convert errors to defects.
*
* **Example** (Mapping stream errors)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const program = Effect.gen(function*() {
*   const result = yield* Stream.fail("bad").pipe(
*     Stream.mapError((error) => `mapped: ${error}`),
*     Stream.catch((error) => Stream.make(`recovered from ${error}`)),
*     Stream.runCollect
*   )
*   result // => [ 'recovered from mapped: bad' ]
* })
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category error handling
* @since 2.0.0
*/
const mapError = /*#__PURE__*/ dual(2, (self, f) => fromChannel(mapError$1(self.channel, f)));
/**
* Interrupts the evaluation of this stream when the provided effect
* completes. The given effect will be forked as part of this stream, and its
* success will be discarded. This combinator will also interrupt any
* in-progress element being pulled from upstream.
*
* **Details**
*
* If the effect completes with a failure before the stream completes, the
* returned stream will emit that failure.
*
* **Example** (Interrupting when an effect completes)
*
* ```ts import.meta.vitest
* import { Deferred, Effect, Stream } from "effect"
*
* const program = Effect.gen(function*() {
*   const interrupt = yield* Deferred.make<void>()
*   const stream = Stream.make(1, 2, 3).pipe(
*     Stream.tap((value) =>
*       value === 2
*         ? Deferred.succeed(interrupt, void 0)
*         : Effect.void
*     ),
*     Stream.interruptWhen(Deferred.await(interrupt))
*   )
*
*   const result = yield* Stream.runCollect(stream)
*   result // => [ 1 ]
* })
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category interruption
* @since 2.0.0
*/
const interruptWhen = /*#__PURE__*/ dual(2, (self, effect) => fromChannel(interruptWhen$1(self.channel, effect)));
/**
* Executes the provided finalizer after this stream's finalizers run.
*
* **Details**
*
* The finalizer runs when the stream ends on its own (completion, failure, or
* defect), before downstream observes that end. If a downstream operator stops
* pulling first, it runs no later than when the stream's scope closes.
*
* **Example** (Ensuring finalization)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const events: Array<string> = []
* const stream = Stream.fromArray([1, 2]).pipe(
*   Stream.ensuring(Effect.sync(() => events.push("cleanup")))
* )
*
* const program = Effect.gen(function*() {
*   const collected = yield* Stream.runCollect(stream)
*   collected // => [1, 2]
* })
*
* await Effect.runPromise(program)
* events // => ["cleanup"]
* ```
*
* @stability stable
* @category resource management
* @since 2.0.0
*/
const ensuring = /*#__PURE__*/ dual(2, (self, finalizer) => fromChannel(ensuring$1(self.channel, finalizer)));
/**
* Returns a scoped pull for manually consuming the stream's output chunks.
*
* **Details**
*
* The stream runs in the provided scope, which the pull leaves open; close it
* to release any resources the stream still holds. The pull fails with
* `Cause.Done` when the stream ends and with the stream error on failure.
*
* **Example** (Creating a scoped pull)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const stream = Stream.make(1, 2, 3)
*
* const program = Effect.scoped(
*   Effect.gen(function*() {
*     const pull = yield* Stream.toPull(stream)
*     const chunk = yield* pull
*     chunk // => [ 1, 2, 3 ]
*   })
* )
*
* await Effect.runPromise(program)
* ```
*
* @stability stable
* @category destructors
* @since 2.0.0
*/
const toPull = (self) => toPull$1(self.channel);
/**
* Concatenates the stream's `Uint8Array` chunks into a single `ArrayBuffer`.
*
* **Gotchas**
*
* This materializes the full content in memory. The source stream must not
* reuse or mutate emitted buffers, which are retained until collection completes.
*
* **Example** (Joining byte chunks into an ArrayBuffer)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const program = Stream.make(
*   new Uint8Array([1, 2]),
*   new Uint8Array([3, 4])
* ).pipe(
*   Stream.mkArrayBuffer,
*   Effect.map((buffer) => [...new Uint8Array(buffer)])
* )
*
* await Effect.runPromise(program) // => [1, 2, 3, 4]
* ```
*
* @stability stable
* @category destructors
* @since 4.0.0
*/
const mkArrayBuffer = (self) => map$2(mkUint8Array(self.channel), (bytes) => bytes.buffer);
/**
* Converts the stream to a `ReadableStream` using the provided services.
*
* **When to use**
*
* Use when bridging to Web Streams and you already have the `Context` required
* to run the stream outside an `Effect`.
*
* **Details**
*
* See https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream.
*
* When `signal` aborts, the stream is interrupted even if the reader has
* stopped pulling, and the `ReadableStream` closes.
*
* **Example** (Converting to a ReadableStream with services)
*
* ```ts import.meta.vitest
* import { Context, Stream } from "effect"
*
* const stream = Stream.make(1, 2, 3, 4, 5)
* const readableStream = Stream.toReadableStreamWith(stream, Context.empty())
* const values = await globalThis.Array.fromAsync(readableStream)
* values // => [ 1, 2, 3, 4, 5 ]
* ```
*
* @stability stable
* @category destructors
* @since 4.0.0
*/
const toReadableStreamWith = /*#__PURE__*/ dual((args) => isStream(args[0]), (self, context, options) => {
	let currentResolve = void 0;
	let fiber = void 0;
	let cancelled = false;
	const latch = makeUnsafe(false);
	const signal = options?.signal;
	const onAbort = () => fiber.interruptUnsafe();
	return new ReadableStream({
		start(controller) {
			fiber = runFork(provideContext(runForEach(transformPull(self.channel, (pull) => succeed$2(latch.whenOpen(pull))), (chunk) => sync$1(() => {
				latch.closeUnsafe();
				for (let i = 0; i < chunk.length; i++) controller.enqueue(chunk[i]);
				currentResolve();
				currentResolve = void 0;
			})), context));
			fiber.addObserver((exit) => {
				signal?.removeEventListener("abort", onAbort);
				if (cancelled) return;
				if (exit._tag === "Failure" && signal?.aborted !== true) controller.error(squash(exit.cause));
				else controller.close();
			});
			if (signal !== void 0 && fiber.pollUnsafe() === void 0) {
				if (signal.aborted) onAbort();
				else signal.addEventListener("abort", onAbort, { once: true });
			}
		},
		pull() {
			return new Promise((resolve) => {
				currentResolve = resolve;
				latch.openUnsafe();
			});
		},
		cancel() {
			if (!fiber) return;
			cancelled = true;
			return runPromise(asVoid(interrupt(fiber)));
		}
	}, options?.strategy);
});
/**
* Creates an Effect that builds a ReadableStream from the stream.
*
* **When to use**
*
* Use when bridging to Web Streams from inside an `Effect` so the required
* services can be captured from the current context.
*
* **Details**
*
* See https://developer.mozilla.org/en-US/docs/Web/API/ReadableStream.
*
* **Example** (Creating a ReadableStream effect)
*
* ```ts import.meta.vitest
* import { Effect, Stream } from "effect"
*
* const stream = Stream.make(1, 2, 3, 4, 5)
*
* const effect = Effect.gen(function*() {
*   const readableStream = yield* Stream.toReadableStreamEffect(stream)
*   readableStream instanceof ReadableStream // => true
* })
*
* await Effect.runPromise(effect)
* ```
*
* @stability stable
* @category destructors
* @since 2.0.0
*/
const toReadableStreamEffect = /*#__PURE__*/ dual((args) => isStream(args[0]), (self, options) => map$2(context(), (context) => toReadableStreamWith(self, context, options)));
// node_modules/effect/dist/ConfigProvider.js
/**
* Data sources used by `Config` to load raw configuration values. A
* `ConfigProvider` reads paths from places such as environment variables,
* JavaScript objects, `.env` contents, or directories, and returns a uniform
* `Node` shape that config schemas can decode. The module also includes helpers
* for composing providers, changing paths, and installing providers through
* layers.
*
* @stability stable
* @since 4.0.0
*/
/**
* Creates a `Value` node representing a terminal string leaf.
*
* **When to use**
*
* Use when building nodes inside a custom `ConfigProvider`'s `get`
* callback.
*
* **Details**
*
* The function returns a new plain object.
*
* **Example** (Creating a value node)
*
* ```ts import.meta.vitest
* import { ConfigProvider } from "effect"
*
* ConfigProvider.makeValue("3000") // => { _tag: "Value", value: "3000" }
* ```
*
* @see {@link makeRecord} – for object-like containers
* @see {@link makeArray} – for array-like containers
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
function makeValue(value) {
	return {
		_tag: "Value",
		value
	};
}
/**
* Creates a `Record` node representing an object-like container with known
* child keys.
*
* **When to use**
*
* Use when you need to describe a directory or JSON object inside a custom
* provider.
*
* **Details**
*
* The optional `value` allows a node to be both a container and a leaf at the
* same time (for example, an env var `A=x` that also has children `A_FOO` and
* `A_BAR`).
*
* **Example** (Creating a record node)
*
* ```ts import.meta.vitest
* import { ConfigProvider } from "effect"
*
* const node = ConfigProvider.makeRecord(new Set(["host", "port"]))
* node._tag // => "Record"
* if (node._tag === "Record") {
*   node.keys // => new Set(["host", "port"])
*   node.value // => undefined
* }
* ```
*
* @see {@link makeValue} – for terminal leaves
* @see {@link makeArray} – for array-like containers
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
function makeRecord(keys, value) {
	return {
		_tag: "Record",
		keys,
		value
	};
}
/**
* Creates an `Array` node representing an indexed container with a known
* length.
*
* **When to use**
*
* Use when you need to describe a JSON array or numerically indexed env vars
* inside a custom provider.
*
* **Details**
*
* The optional `value` allows a node to be both a container and a leaf at the
* same time.
*
* **Example** (Creating an array node)
*
* ```ts import.meta.vitest
* import { ConfigProvider } from "effect"
*
* ConfigProvider.makeArray(3) // => { _tag: "Array", length: 3, value: undefined }
* ```
*
* @see {@link makeValue} – for terminal leaves
* @see {@link makeRecord} – for object-like containers
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
function makeArray(length, value) {
	return {
		_tag: "Array",
		length,
		value
	};
}
/**
* Context reference for the active raw configuration provider, registered in the context with a
* default value of `fromEnv()`. Because it is a `Context.Reference`, it is
* available without explicit provision; `Config` schemas automatically resolve
* it.
*
* **When to use**
*
* Use to override the active raw configuration provider for an entire program,
* or retrieve the current provider inside an Effect.
*
* **Example** (Providing a custom provider)
*
* ```ts import.meta.vitest
* import { ConfigProvider, Effect } from "effect"
*
* const provider = ConfigProvider.fromUnknown({ port: 8080 })
*
* const program = Effect.gen(function*() {
*   const current = yield* ConfigProvider.ConfigProvider
*   return current
* }).pipe(
*   Effect.provideService(ConfigProvider.ConfigProvider, provider)
* )
*
* Effect.runSync(program) === provider // => true
* ```
*
* @see {@link layer} – install a provider as a Layer
* @see {@link layerAdd} – add a fallback provider as a Layer
*
* @stability stable
* @category services
* @since 4.0.0
*/
const ConfigProvider = /*#__PURE__*/ Reference("effect/ConfigProvider", { defaultValue: () => fromEnv() });
const Proto$4 = {
	...PipeInspectableProto,
	toJSON() {
		return { _id: "ConfigProvider" };
	}
};
const identityPath = (path) => path;
function makeProvider(load, mapInput) {
	const self = Object.create(Proto$4);
	self.load = load;
	self.mapInput = mapInput;
	return self;
}
function makeSource(get, transform) {
	return makeProvider((path) => get(transform(path)), (f) => makeSource(get, (path) => f(transform(path))));
}
/**
* Creates a `ConfigProvider` from a raw lookup function.
*
* **When to use**
*
* Use when implementing a provider backed by a custom store, such as a
* database, remote API, or in-memory map.
*
* **Details**
*
* The `get` callback receives a `Path` and must return
* `Effect<Node | undefined, SourceError>`. Return `undefined` when the path does
* not exist, a `Node` when it does, and fail with `SourceError` only when the
* source cannot be read.
*
* Providers created by `make` also implement the path-transformation
* capability used by {@link mapInput}, {@link constantCase}, and
* {@link nested}.
*
* **Example** (Creating a simple in-memory provider)
*
* ```ts import.meta.vitest
* import { ConfigProvider, Effect } from "effect"
*
* const data: Record<string, string> = {
*   host: "localhost",
*   port: "5432"
* }
*
* const provider = ConfigProvider.make((path) => {
*   const key = path.join(".")
*   const value = data[key]
*   return Effect.succeed(
*     value !== undefined ? ConfigProvider.makeValue(value) : undefined
*   )
* })
*
* Effect.runSync(provider.load(["host"])) // => ConfigProvider.makeValue("localhost")
* ```
*
* @see {@link fromEnv} – pre-built provider for environment variables
* @see {@link fromUnknown} – pre-built provider for JSON objects
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
function make$4(get) {
	return makeSource(get, identityPath);
}
function emptyStringAsMissing(value, preserveEmptyStrings) {
	return value === "" && !preserveEmptyStrings ? void 0 : value;
}
/**
* Creates a `ConfigProvider` backed by an explicit environment record.
*
* **When to use**
*
* Use when a restricted runtime cannot evaluate the automatic environment
* detection performed by {@link fromEnv}, or whenever the environment record
* must be supplied explicitly.
*
* **Details**
*
* `undefined` values are ignored. Path lookup and child discovery otherwise
* use the same environment-variable semantics as {@link fromEnv}.
*
* Environment variable names are captured at construction time to establish
* record keys and array lengths. The supplied record remains live for value
* lookups, so updates to known paths are observed by later loads. Keys added
* after construction can be loaded directly, but do not appear in captured
* parent record keys or array lengths.
*
* Literal empty strings are treated as missing values by default. Pass
* `{ preserveEmptyStrings: true }` to keep empty strings as explicit values.
*
* @see {@link fromEnv} – automatically reads the runtime environment
*
* @stability stable
* @category constructors
* @since 4.0.0
*/
function fromEnvRecord(env, options) {
	const preserveEmptyStrings = options?.preserveEmptyStrings === true;
	const trie = buildEnvTrie(env);
	return make$4((path) => succeed$2(nodeAtEnv(trie, env, path, preserveEmptyStrings)));
}
/**
* Creates a `ConfigProvider` backed by environment variables.
*
* **When to use**
*
* Use to read configuration from `process.env`, which is the default when no
* provider is explicitly set, or pass a custom env record for testing.
*
* **Details**
*
* Path segments are joined with `_` for lookup, and env var names are split on
* `_` for child key discovery. This means `DATABASE_HOST=localhost` is
* accessible at both path `["DATABASE_HOST"]` and `["DATABASE", "HOST"]`, and
* the children of `MY_APP_HOST` and `MY_APP_PORT` are found at both
* `["MY_APP"]` and `["MY", "APP"]`. If all immediate children of a node have
* purely numeric names, the node is reported as an `Array`; otherwise as a
* `Record`.
*
* The default environment merges `process.env` and `import.meta.env` (when
* available). Override by passing `{ env: { ... } }`, which behaves like
* {@link fromEnvRecord}.
*
* Literal empty strings are treated as missing values when loaded as values by
* default. Pass `{ preserveEmptyStrings: true }` to keep empty strings as
* explicit values. Child discovery still reflects the environment variable
* names present in the source.
*
* Never fails with `SourceError` — all lookups are synchronous.
*
* **Gotchas**
*
* Without `env`, the environment is read once, when the first lookup effect
* runs, not when the provider is created. Later lookups, including those
* through providers derived with {@link mapInput}, {@link nested}, or
* {@link constantCase}, reuse that snapshot and do not observe later
* environment changes. Use `fromEnvRecord({ ...process.env })` to take the
* snapshot at a chosen moment.
*
* Discovered child keys never contain `_`, because `API_KEY` cannot be told
* apart from `API` containing `KEY`. A record schema at `["MY_APP"]` therefore
* sees the key `API` for `MY_APP_API_KEY`. Use a struct that declares `API_KEY`
* to read such variables.
*
* **Example** (Reading from a custom env record)
*
* ```ts import.meta.vitest
* import { Config, ConfigProvider, Effect } from "effect"
*
* const provider = ConfigProvider.fromEnv({
*   env: {
*     DATABASE_HOST: "localhost",
*     DATABASE_PORT: "5432"
*   }
* })
*
* const host = Config.String("HOST").parse(
*   provider.pipe(ConfigProvider.nested("DATABASE"))
* )
*
* Effect.runSync(host) // => "localhost"
* ```
*
* @see {@link fromUnknown} – for JSON objects
* @see {@link fromEnvRecord} – for explicit records in restricted runtimes
* @see {@link constantCase} – bridge camelCase keys to SCREAMING_SNAKE_CASE
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
function fromEnv(options) {
	if (options?.env !== void 0) return fromEnvRecord(options.env, options);
	let provider;
	return make$4((path) => suspend$3(() => (provider ??= fromEnvRecord({
		...globalThis.process?.env,
		...import.meta.env
	}, options)).load(path)));
}
function buildEnvTrie(env) {
	const trie = {};
	for (const [name, value] of Object.entries(env)) {
		if (value === void 0) continue;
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
	const leafValue = emptyStringAsMissing(Object.hasOwn(env, key) ? env[key] : void 0, preserveEmptyStrings);
	const trieNode = path.length === 0 ? trie : trieNodeAt(trie, key.split("_"));
	const children = trieNode?.children ? Object.keys(trieNode.children) : [];
	if (children.length === 0) return leafValue === void 0 ? void 0 : makeValue(leafValue);
	if (children.every(isCanonicalArrayIndex)) return makeArray(Math.max(...children.map((k) => parseInt(k, 10))) + 1, leafValue);
	return makeRecord(new Set(children), leafValue);
}
function trieNodeAt(root, segments) {
	let node = root;
	for (const segment of segments) {
		node = node.children?.[segment];
		if (!node) return void 0;
	}
	return node;
}
// node_modules/effect/dist/Config.js
/**
* Descriptions of configuration values that can be read from a
* `ConfigProvider`. A `Config<T>` explains which keys to read, how to decode
* and validate them, and how to combine defaults, fallbacks, nested paths, and
* multiple settings. Configs are also Effects, so they can be yielded in
* `Effect.gen` after a provider has been supplied.
*
* @stability stable
* @since 4.0.0
*/
const TypeId$6 = "~effect/Config";
/**
* Represents the error type produced when config loading or validation fails.
*
* **When to use**
*
* Use when you need to inspect config loading or validation failures.
*
* **Details**
*
* Wraps either:
* - A `SourceError` — the provider could not read data (I/O failure).
* - A `SchemaError` — the data was found but did not match the schema
*   (wrong type, out of range, missing key, etc.).
*
* @see {@link orElse} – recover from a ConfigError
* @see {@link withDefault} – provide a fallback when relevant input is absent
*
* @stability stable
* @category errors
* @since 4.0.0
*/
var ConfigError = class {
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
};
const Proto$3 = {
	.../*#__PURE__*/ Prototype({
		label: "Config",
		evaluate(fiber) {
			return this.parse(fiber.getRef(ConfigProvider));
		}
	}),
	[TypeId$6]: TypeId$6,
	toJSON() {
		return { _id: "Config" };
	}
};
function make$3(evaluator) {
	const self = Object.create(Proto$3);
	self.evaluator = evaluator;
	self.parse = (provider) => flatMapEager(evaluator(provider, []), fromResult);
	return self;
}
const isSourceError = (u) => isTagged(u, "SourceError");
const cursorToString = () => "<configuration>";
const mapReasons = (f) => (self) => catchCause$1(self, (cause) => failCause$2(fromReasons(cause.reasons.map(f))));
const loadCursor = (provider, path) => provider.load(path).pipe(mapReasons((reason) => isFailReason(reason) ? makeDieReason(reason.error).annotate(reasonAnnotations(reason)) : reason), mapEager((node) => ({
	provider,
	path,
	node,
	toString: cursorToString
})));
function loadChildren(cursor, keys) {
	const children = keys ?? (cursor.node?._tag === "Array" ? cursor.node : void 0);
	if (!children) return void_$1;
	const out = keys ? {} : [];
	const loop = (i) => {
		if (i < children.length) {
			const key = keys ? keys[i] : i;
			return flatMap$3(loadCursor(cursor.provider, [...cursor.path, key]), (child) => {
				if (!keys || child.node !== void 0) assignProperty(out, key, child);
				return loop(i + 1);
			});
		}
		return succeed$2(out);
	};
	return loop(0);
}
const decodeFromCursor = (ast, decode) => decodeTo(unknown, ast, new Transformation(transformEffect((input) => decode(input)), passthrough()));
const isScalarInput = (ast) => {
	switch (ast._tag) {
		case "Union": return ast.types.every(isScalarInput);
		case "Objects":
		case "Arrays":
		case "Suspend": return false;
		default: return true;
	}
};
const hasProviderInput = (ast, node) => {
	switch (ast._tag) {
		case "Objects": return node?._tag === "Record";
		case "Arrays": return node?._tag === "Array";
		case "Union": return ast.types.some((ast) => hasProviderInput(ast, node));
		case "Suspend": return hasProviderInput(ast.thunk(), node);
		default: return node?.value !== void 0;
	}
};
const toConfigCursorAST = /*#__PURE__*/ memoize((root) => {
	const seen = /* @__PURE__ */ new WeakSet();
	const recur = applyToSelfOrLastLinkEncoding((ast) => {
		seen.add(ast);
		switch (ast._tag) {
			case "Objects": return decodeFromCursor(ast.recur(recur, (ast) => ast), (cursor) => suspend$3(() => {
				if (cursor.node?._tag !== "Record") return void_$1;
				const node = cursor.node;
				const keys = /* @__PURE__ */ new Set();
				for (const property of ast.propertySignatures) if (typeof property.name === "string") keys.add(property.name);
				if (ast.indexSignatures.length > 0) {
					const input = {};
					for (const key of node.keys) assignProperty(input, key, void 0);
					for (const is of ast.indexSignatures) for (const key of getIndexSignatureKeys(input, is.parameter)) if (typeof key === "string") keys.add(key);
				}
				return loadChildren(cursor, [...keys]);
			}));
			case "Arrays": return decodeFromCursor(ast.recur(recur), (cursor) => suspend$3(() => loadChildren(cursor)));
			case "Union":
				for (const member of ast.types) recur(member);
				if (!isScalarInput(ast)) return ast.recur(recur);
				break;
			case "Suspend": {
				const target = ast.thunk();
				if (!seen.has(target)) recur(target);
				return ast.recur(recur);
			}
			case "Declaration":
			case "Any": throw new globalThis.Error("Config.schema does not support opaque StringTree encodings", { cause: ast });
		}
		return decodeFromCursor(ast, (cursor) => succeed$2(cursor.node?.value));
	});
	return recur(root);
});
/**
* Creates a `Config<T>` from a `Schema.Codec`.
*
* **When to use**
*
* Use when you need to read structured or schema-validated configuration.
*
* **Details**
*
* The optional `path` sets the local path segment(s) for the config lookup.
* It is appended to the logical path prefix accumulated from outer
* {@link nested} calls. Pass a single string for a flat key or an array for
* nested paths.
*
* Convenience constructors such as `String`, `Number`, and `Boolean` delegate
* to this API.
*
* The codec is converted to its canonical `StringTree` form. Its encoded shape
* determines how provider data is loaded: scalar schemas read a co-located
* scalar value, object schemas read declared properties and matching record
* keys, and array schemas read indexed children. A mixed-shape union loads each
* member according to that member's shape before applying the union's mode and
* checks.
*
* At the config's lookup path, a missing node or a node that cannot provide the
* representation required by the schema is decoded as `undefined`. Missing
* object properties remain omitted so the schema's property semantics still
* apply. Decoding success always wins, even when no provider input was found.
* For example,
* `Schema.UndefinedOr(Schema.String)` decodes to `undefined` and is not replaced
* by {@link withDefault}. If decoding fails and no relevant representation was
* found, the config is absent. Invalid data in a relevant representation is a
* validation failure. Provider `SourceError`s are always failures.
*
* **Gotchas**
*
* Plain `Schema.Array` and `Schema.Record` schemas use structural provider
* input. Use {@link Array} or {@link Record} when a flat separated string must
* also be accepted.
*
* `Schema.Struct` and {@link all} describe different lookup models. An
* existing object, even an empty one, is validated as a whole by a struct;
* missing required fields cause a validation failure. An `all` group combines
* independent lookups and is absent if any child is absent and none fail.
*
* The canonical `StringTree` encoding must expose a concrete scalar, object,
* array, or union shape. Opaque encodings such as `Schema.Any`,
* `Schema.Unknown`, `Schema.ObjectKeyword`, `Schema.Json`, and
* `Schema.MutableJson` are rejected synchronously when this config is
* constructed, including when they are nested in another schema. Suspended
* recursive schemas remain supported when their eventual shape is concrete.
* Declarations such as `Schema.URL` also remain supported when their canonical
* encoding has a concrete shape. To read arbitrary JSON from one scalar value,
* use `Schema.fromJsonString(Schema.Json)`.
*
* **Example** (Reading a structured config)
*
* ```ts import.meta.vitest
* import { Config, ConfigProvider, Effect, Schema } from "effect"
*
* const DbConfig = Config.schema(
*   Schema.Struct({
*     host: Schema.String,
*     port: Schema.Int
*   }),
*   "db"
* )
*
* const provider = ConfigProvider.fromUnknown({
*   db: { host: "localhost", port: 5432 }
* })
*
* Effect.runSync(DbConfig.parse(provider)) // => { host: "localhost", port: 5432 }
* ```
*
* @see {@link String} / {@link Number} / {@link Boolean} – shortcuts for
*   single-value configs
*
* @stability stable
* @category schemas
* @since 4.0.0
*/
function schema(codec, path) {
	const codecStringTree = toCodecStringTree(codec);
	const encodedAst = toEncoded(codecStringTree.ast);
	const decodeCursor = decodeUnknownEffect(make$14(toConfigCursorAST(codecStringTree.ast)));
	const localPath = typeof path === "string" ? [path] : path ?? [];
	return make$3((provider, pathPrefix) => {
		const fullPath = [...pathPrefix, ...localPath];
		return loadCursor(provider, fullPath).pipe(flatMapEager((cursor) => decodeCursor(cursor).pipe(mapEager(succeed$3), catchEager((issue) => {
			const error = new ConfigError(new SchemaError(fullPath.length > 0 ? new Pointer(fullPath, issue) : issue));
			return hasProviderInput(encodedAst, cursor.node) ? fail$2(error) : succeed$2(fail$3(error));
		}))), mapReasons((reason) => isDieReason(reason) && isSourceError(reason.defect) ? makeFailReason(new ConfigError(reason.defect)).annotate(reasonAnnotations(reason)) : reason));
	});
}
/**
* Creates a config for a redacted string value. The parsed result is wrapped
* in a `Redacted` container that hides the value from logs and `toString`.
*
* **When to use**
*
* Use to read secret string settings that should not be exposed in logs or
* string output.
*
* **Details**
*
* Shortcut for `Config.schema(Schema.Redacted(Schema.String), name)`.
*
* **Example** (Reading a secret)
*
* ```ts import.meta.vitest
* import { Config, ConfigProvider, Effect } from "effect"
*
* const program = Config.Redacted("API_KEY").pipe(Effect.map(String))
*
* const provider = ConfigProvider.fromEnv({
*   env: {
*     API_KEY: "sk-1234567890abcdef"
*   }
* })
*
* Effect.runSync(
*   program.pipe(Effect.provideService(ConfigProvider.ConfigProvider, provider))
* ) // => "<redacted>"
* ```
*
* @see {@link String} for non-secret string settings
*
* @stability stable
* @category constructors
* @since 2.0.0
*/
function Redacted(name) {
	return schema(Redacted$1(String$1), name);
}
// node_modules/@kjanat/effect-octokit/dist/diagnostic-6ce4a4ae.mjs
const installationGrantReasons = /* @__PURE__ */ new WeakMap();
function safeDiagnostic(error) {
	const reason = installationGrantReasons.get(error);
	return {
		_tag: error._tag,
		status: error.status,
		requestId: error.headers?.["x-github-request-id"],
		...reason === void 0 ? {} : { reason }
	};
}
// node_modules/@kjanat/effect-octokit/dist/prefix-aa68f475.mjs
/** Own the complete request, including the wait for headers, until its scope closes. */
const scopedFetch = fnUntraced(function* (fetch, timeoutMs) {
	const scope = yield* abortSignal;
	return async (url, init) => {
		const signals = [scope];
		if (init.signal) signals.push(init.signal);
		if (timeoutMs !== void 0) signals.push(AbortSignal.timeout(timeoutMs));
		const signal = AbortSignal.any(signals);
		signal.throwIfAborted();
		const stopped = Promise.withResolvers();
		const stop = () => stopped.reject(signal.reason);
		signal.addEventListener("abort", stop, { once: true });
		let response;
		try {
			const headers = (async () => fetch(url, {
				...init,
				signal
			}))().then((response) => {
				if (signal.aborted) {
					response.body?.cancel(signal.reason).catch(() => void 0);
					signal.throwIfAborted();
				}
				return response;
			});
			response = await Promise.race([headers, stopped.promise]);
		} finally {
			signal.removeEventListener("abort", stop);
		}
		if (signal.aborted) {
			response.body?.cancel(signal.reason).catch(() => void 0);
			signal.throwIfAborted();
		}
		if (!response.body) return response;
		const reader = response.body.getReader();
		let controller;
		let released = false;
		function release() {
			if (released) return;
			released = true;
			signal.removeEventListener("abort", abort);
			reader.releaseLock();
		}
		function cancel(reason) {
			if (released) return;
			reader.cancel(reason).catch(() => void 0);
			release();
		}
		function abort() {
			controller.error(signal.reason);
			cancel(signal.reason);
		}
		const stream = new ReadableStream({
			start(c) {
				controller = c;
				signal.addEventListener("abort", abort, { once: true });
			},
			async pull(c) {
				try {
					const chunk = await reader.read();
					if (released) return;
					if (chunk.done) {
						release();
						c.close();
					} else c.enqueue(chunk.value);
				} catch (error) {
					release();
					throw error;
				}
			},
			cancel
		}, { highWaterMark: 0 });
		return Object.defineProperties(new Response(stream, response), {
			url: { value: response.url },
			type: { value: response.type },
			redirected: { value: response.redirected },
			headers: { value: response.headers }
		});
	};
});
var GitHubError = class extends TaggedError("GitHubError") {
	get kind() {
		if (this.status === 403 || this.status === 429) {
			if (this.headers?.["x-ratelimit-remaining"] === "0") return "PrimaryRateLimit";
			return this.isRetryable ? "SecondaryRateLimit" : "PermissionDenied";
		}
		if (this.status !== void 0) return "Http";
		return this.isRetryable ? "Transport" : "Other";
	}
	get isRetryable() {
		return this.retryable === true;
	}
	get retryAfterMs() {
		return this.retryDelayMs(1);
	}
	retryDelayMs(attempt) {
		if (!this.isRetryable) return void 0;
		const fallback = this.status === 403 || this.status === 429 ? 6e4 : 1e3;
		const index = Number.isSafeInteger(attempt) && attempt > 0 ? attempt : 1;
		if (this.serverDelayMs !== void 0) {
			const delay = Math.ceil(this.serverDelayMs);
			return Number.isSafeInteger(delay) && this.serverDelayMs >= 0 ? delay : fallback;
		}
		const delay = fallback * 2 ** Math.min(index - 1, 22);
		return Math.min(delay, 0x7fffffff);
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
const messages = /* @__PURE__ */ new WeakMap();
// node_modules/effect/dist/http/HttpBody.js
const TypeId$5 = "~effect/http/HttpBody";
/**
* Returns `true` if the provided value is an `HttpBody`.
*
* @stability unstable
* @category guards
* @since 4.0.0
*/
const isHttpBody = (u) => hasProperty(u, TypeId$5);
var Proto$2 = class {
	[TypeId$5];
	constructor() {
		this[TypeId$5] = TypeId$5;
	}
	[NodeInspectSymbol]() {
		return this.toJSON();
	}
	toString() {
		return format(this, { ignoreToString: true });
	}
};
/**
* HTTP body variant representing the absence of request content.
*
* @stability unstable
* @category models
* @since 4.0.0
*/
var Empty = class extends Proto$2 {
	_tag = "Empty";
	toJSON() {
		return {
			_id: "effect/HttpBody",
			_tag: "Empty"
		};
	}
};
/**
* Provides the singleton empty HTTP body.
*
* **When to use**
*
* Use when you need an HTTP body value that represents no body content.
*
* @stability unstable
* @category constants
* @since 4.0.0
*/
const empty$1 = /*#__PURE__*/ new Empty();
/**
* HTTP body variant containing an arbitrary runtime body value with optional content metadata.
*
* @stability unstable
* @category models
* @since 4.0.0
*/
var Raw = class extends Proto$2 {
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
};
/**
* Creates a raw HTTP body from an arbitrary value and optional `contentType` and `contentLength` metadata.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const raw = (body, options) => new Raw(body, options?.contentType, options?.contentLength);
/**
* HTTP body variant backed by a `Uint8Array`.
*
* **Details**
*
* It stores the bytes, content type, and byte length.
*
* @stability unstable
* @category models
* @since 4.0.0
*/
var Uint8Array$1 = class extends Proto$2 {
	_tag = "Uint8Array";
	contentType;
	contentLength;
	/** Original text retained for adapters that can skip encoding. */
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
		return {
			_id: "effect/HttpBody",
			_tag: "Uint8Array",
			body: this.contentType.startsWith("text/") || this.contentType.endsWith("json") ? new TextDecoder().decode(this.body) : `Uint8Array(${this.body.length})`,
			contentType: this.contentType,
			contentLength: this.contentLength
		};
	}
};
/**
* Creates a byte-array HTTP body.
*
* **Details**
*
* The content type defaults to `application/octet-stream`, and the content length is the byte array length.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const uint8Array = (body, contentType) => new Uint8Array$1(body, contentType ?? "application/octet-stream", body.length);
const encoder = /*#__PURE__*/ new TextEncoder();
const buffer = globalThis.Buffer;
const encodeText = buffer !== void 0 ? (body) => buffer.from(body, "utf8") : (body) => encoder.encode(body);
/**
* Creates a UTF-8 encoded text HTTP body.
*
* **Details**
*
* The content type defaults to `text/plain`. Text bodies are encoded lazily.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const text = (body, contentType) => {
	if (typeof body !== "string") body = body === void 0 ? "" : String(body);
	if (buffer !== void 0) return new Uint8Array$1(void 0, contentType ?? "text/plain", buffer.byteLength(body, "utf8"), body);
	const bytes = encoder.encode(body);
	return new Uint8Array$1(bytes, contentType ?? "text/plain", bytes.length, body);
};
/**
* Creates a JSON HTTP body using `JSON.stringify`, throwing if serialization fails.
*
* **Details**
*
* The content type defaults to `application/json`.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const jsonUnsafe = (body, contentType) => text(JSON.stringify(body), contentType ?? "application/json");
// node_modules/effect/dist/http/internal/clientPath.js
/** @internal */
const CurrentClientPath = /*#__PURE__*/ Reference("effect/http/internal/clientPath/CurrentClientPath", { defaultValue: () => void 0 });
/** @internal */
const currentClientPath = () => get$1(globalThis["~effect/Fiber/currentFiber"]?.context ?? empty$8(), CurrentClientPath);
/**
* Replaces the path of a URL with its redacted form. A pathname that does not
* match the expected sent pathname is replaced by `/REDACTED`.
*
* @internal
*/
const redactClientPath = (url, path) => {
	if (path.redacted === void 0) return url;
	const head = stripSearchAndHash(url);
	const origin = /^[a-z][a-z\d+.-]*:\/\/[^/]*/i.exec(head)?.[0] ?? "";
	const pathname = head.slice(origin.length);
	if (pathname === path.redacted) return url;
	const tail = url.slice(head.length);
	return origin + (pathname === path.sent ? path.redacted : "/REDACTED") + tail;
};
/**
* The declared path of a request, while its URL still ends with the path the
* client built. Base URL prefixes keep it, path rewrites drop it.
*
* @internal
*/
const urlTemplate = (url, path) => path?.template !== void 0 && stripSearchAndHash(url).endsWith(path.path) ? path.template : void 0;
/** @internal */
const withoutTemplate = (path) => path?.template === void 0 ? path : {
	sent: path.sent,
	redacted: path.redacted
};
// node_modules/effect/dist/http/HttpClientError.js
/**
* Typed failure model for Effect HTTP client operations.
*
* HTTP clients wrap request construction, transport, status-code validation, and
* response decoding failures in `HttpClientError`. The wrapper keeps the failed
* request and the specific failure reason together, so callers can handle client
* failures uniformly while still matching on the reason `_tag` for retry
* policy, logging, metrics, and user-facing messages.
*
* @stability unstable
* @since 4.0.0
*/
const TypeId$4 = "~effect/http/HttpClientError";
/**
* Returns `true` when a value is an `HttpClientError`.
*
* @stability unstable
* @category guards
* @since 4.0.0
*/
const isHttpClientError = (u) => hasProperty(u, TypeId$4);
/**
* Error wrapper for HTTP client failures, exposing the failed request and the optional response through its `reason`.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var HttpClientError = class extends (/*#__PURE__*/ TaggedError("HttpClientError")) {
	constructor(props) {
		if ("cause" in props.reason) super({
			...props,
			cause: props.reason.cause
		});
		else super(props);
	}
	/**
	* Marks this value as an HTTP client error for runtime guards.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	[TypeId$4] = TypeId$4;
	/**
	* HTTP request associated with the client failure.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get request() {
		return this.reason.request;
	}
	/**
	* HTTP response associated with the client failure, when one was received.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get response() {
		return "response" in this.reason ? this.reason.response : void 0;
	}
	get message() {
		return this.reason.message;
	}
	toJSON() {
		const json = super.toJSON();
		if (this.reason._tag === "InvalidUrlError") delete json.cause;
		return json;
	}
};
const formatReason = (tag) => tag.endsWith("Error") ? tag.slice(0, -5) : tag;
const formatMessage = (reason, description, info) => description ? `${reason}: ${description} (${info})` : `${reason} error (${info})`;
const responseRedactedNames = /*#__PURE__*/ new WeakMap();
const responseRedactedPaths = /*#__PURE__*/ new WeakMap();
const redactedUrls = /*#__PURE__*/ new WeakMap();
const addRedactedNames = (reason, names, paths) => {
	let url = redactedUrls.get(reason);
	if (url === void 0) return;
	if (names !== void 0) url = redactUrl(url, names);
	for (const path of paths ?? []) url = redactClientPath(url, path);
	redactedUrls.set(reason, url);
};
/** @internal */
const addResponseRedactedNames = (response, names, path) => {
	const existing = responseRedactedNames.get(response);
	responseRedactedNames.set(response, existing === void 0 ? names : [...existing, ...names]);
	if (path?.redacted !== void 0) responseRedactedPaths.set(response, [...responseRedactedPaths.get(response) ?? [], path]);
};
/**
* Adds the names of the executing fiber to the errors a runner failed with,
* once the failure is back on that fiber.
*
* @internal
*/
const addFailureRedactedNames = (cause, names, path) => {
	for (const reason of cause.reasons) if (isFailReason(reason) && isHttpClientError(reason.error)) addRedactedNames(reason.error.reason, names, path && [path]);
};
const ReasonError = (tag) => {
	class Base extends TaggedError(tag) {
		constructor(props) {
			super(props);
			const url = redactUrl(props.request.url);
			const path = currentClientPath();
			redactedUrls.set(this, path === void 0 ? url : redactClientPath(url, path));
			if (props.response !== void 0) addRedactedNames(this, responseRedactedNames.get(props.response), responseRedactedPaths.get(props.response));
		}
	}
	return Base;
};
const redactedUrl = (reason) => redactUrl(redactedUrls.get(reason) ?? reason.request.url);
const formatMethodAndUrl = (reason) => `${reason.request.method} ${redactedUrl(reason)}`;
const reasonToJSON = (reason, json) => ({
	...json,
	request: {
		_id: "HttpClientRequest",
		method: reason.request.method,
		url: redactedUrl(reason)
	},
	..."response" in reason ? { response: {
		_id: "HttpClientResponse",
		status: reason.response.status
	} } : void 0
});
/**
* Error describing transport-level failures that occur while sending an HTTP request.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var TransportError = class extends (/*#__PURE__*/ ReasonError("TransportError")) {
	/**
	* Formats the request method and URL for transport error messages.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get methodAndUrl() {
		return formatMethodAndUrl(this);
	}
	/**
	* Builds the transport error message from the optional description and request details.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get message() {
		return formatMessage(formatReason(this._tag), this.description, this.methodAndUrl);
	}
	toJSON() {
		return reasonToJSON(this, super.toJSON());
	}
};
/**
* Error describing failures while encoding an HTTP request body.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var EncodeError = class extends (/*#__PURE__*/ ReasonError("EncodeError")) {
	/**
	* Formats the request method and URL for request encoding error messages.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get methodAndUrl() {
		return formatMethodAndUrl(this);
	}
	/**
	* Builds the request encoding error message from the optional description and request details.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get message() {
		return formatMessage(formatReason(this._tag), this.description, this.methodAndUrl);
	}
	toJSON() {
		return reasonToJSON(this, super.toJSON());
	}
};
/**
* Error describing failures while constructing a URL from an HTTP client request.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var InvalidUrlError = class extends (/*#__PURE__*/ ReasonError("InvalidUrlError")) {
	/**
	* Formats the request method and URL for invalid URL error messages.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get methodAndUrl() {
		return formatMethodAndUrl(this);
	}
	/**
	* Builds the invalid URL error message from the optional description and request details.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get message() {
		return formatMessage(formatReason(this._tag), this.description, this.methodAndUrl);
	}
	toJSON() {
		const { cause: _, ...rest } = reasonToJSON(this, super.toJSON());
		return rest;
	}
};
/**
* Response error for HTTP responses rejected because of their status code.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var StatusCodeError = class extends (/*#__PURE__*/ ReasonError("StatusCodeError")) {
	/**
	* Formats the request method and URL for status code error messages.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get methodAndUrl() {
		return formatMethodAndUrl(this);
	}
	/**
	* Builds the status code error message from the response status, optional description, and request details.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get message() {
		const info = `${this.response.status} ${this.methodAndUrl}`;
		return formatMessage(formatReason(this._tag), this.description, info);
	}
	toJSON() {
		return reasonToJSON(this, super.toJSON());
	}
};
/**
* Response error for failures while decoding an HTTP response, including a
* response with an undeclared status.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var DecodeError = class extends (/*#__PURE__*/ ReasonError("DecodeError")) {
	/**
	* Formats the request method and URL for response decoding error messages.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get methodAndUrl() {
		return formatMethodAndUrl(this);
	}
	/**
	* Builds the response decoding error message from the response status, optional description, and request details.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get message() {
		const info = `${this.response.status} ${this.methodAndUrl}`;
		return formatMessage(formatReason(this._tag), this.description, info);
	}
	toJSON() {
		return reasonToJSON(this, super.toJSON());
	}
};
/**
* Response error for operations that expected a response body but received an empty body.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var EmptyBodyError = class extends (/*#__PURE__*/ ReasonError("EmptyBodyError")) {
	/**
	* Formats the request method and URL for empty response body error messages.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get methodAndUrl() {
		return formatMethodAndUrl(this);
	}
	/**
	* Builds the empty body error message from the response status, optional description, and request details.
	*
	* @stability unstable
	* @since 4.0.0
	*/
	get message() {
		const info = `${this.response.status} ${this.methodAndUrl}`;
		return formatMessage(formatReason(this._tag), this.description, info);
	}
	toJSON() {
		return reasonToJSON(this, super.toJSON());
	}
};
// node_modules/effect/dist/http/HttpMethod.js
/**
* Provides a readonly set containing every supported `HttpMethod` literal.
*
* **When to use**
*
* Use when you need to iterate over or test membership against every supported
* HTTP method literal.
*
* @stability unstable
* @category constants
* @since 4.0.0
*/
const all = /*#__PURE__*/ new Set([
	"GET",
	"POST",
	"PUT",
	"DELETE",
	"PATCH",
	"HEAD",
	"OPTIONS",
	"TRACE",
	"QUERY"
]);
/**
* Provides tuples mapping each supported HTTP method to its short
* request-constructor name.
*
* **When to use**
*
* Use when you need the mapping from supported HTTP method literals to their
* short request-constructor names.
*
* @stability unstable
* @category constants
* @since 4.0.0
*/
const allShort = [
	["GET", "get"],
	["POST", "post"],
	["PUT", "put"],
	["DELETE", "del"],
	["PATCH", "patch"],
	["HEAD", "head"],
	["OPTIONS", "options"],
	["TRACE", "trace"],
	["QUERY", "query"]
];
/**
* Checks whether a value is a `HttpMethod`.
*
* **Example** (Checking HTTP method values)
*
* ```ts import.meta.vitest
* import { HttpMethod } from "effect/http"
*
* HttpMethod.isHttpMethod("GET") // => true
* HttpMethod.isHttpMethod("get") // => false
* HttpMethod.isHttpMethod(1) // => false
* ```
*
* @stability unstable
* @category guards
* @since 4.0.0
*/
const isHttpMethod = (u) => all.has(u);
// node_modules/effect/dist/http/internal/httpBody.js
/**
* @internal
*/
const updateHeaders$1 = (headers, body) => {
	if (body._tag === "Empty" || body._tag === "FormData") return remove(remove(headers, "content-type"), "content-length");
	headers = body.contentType === void 0 ? remove(headers, "content-type") : set(headers, "content-type", body.contentType);
	return updateContentLength(headers, body);
};
/**
* @internal
*/
const updateContentLength = (headers, body) => {
	const contentLength = body._tag === "Empty" || body._tag === "FormData" ? void 0 : body.contentLength;
	return contentLength === void 0 ? remove(headers, "content-length") : set(headers, "content-length", contentLength.toString());
};
// node_modules/effect/dist/http/Url.js
/**
* Parses and edits platform `URL` values.
*
* The HTTP modules use the standard `URL` object as their URL representation.
* This module adds safe parsing and helpers that return updated copies when
* changing credentials, host, path, protocol, query, or hash parts. Query
* strings can also be read or updated through `UrlParams`.
*
* @stability unstable
* @since 4.0.0
*/
/**
* Error returned when constructing a `URL` fails.
*
* @stability unstable
* @category errors
* @since 4.0.0
*/
var UrlError = class extends (/*#__PURE__*/ TaggedError("UrlError")) {};
/**
* Creates a `URL` safely by appending `UrlParams` and an optional hash to a URL string.
*
* **Details**
*
* Returns a `Result` that fails with `UrlError` if the URL cannot be constructed.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const make$2 = (url, params, hash) => try_({
	try: () => {
		const urlInstance = new URL(url, baseUrl());
		for (let i = 0; i < params.params.length; i++) {
			const [key, value] = params.params[i];
			if (value !== void 0) urlInstance.searchParams.append(key, unwrap$2(value));
		}
		if (hash !== void 0) urlInstance.hash = hash;
		return urlInstance;
	},
	catch: (cause) => new UrlError({ cause })
});
const baseUrl = () => {
	if ("location" in globalThis && globalThis.location !== void 0 && globalThis.location.origin !== void 0 && globalThis.location.pathname !== void 0) {
		const base = location.origin + location.pathname;
		try {
			return new URL(base).href;
		} catch {
			return;
		}
	}
};
/**
* Parses a URL string safely into a `URL` object, returning a `Result` type for
* error handling.
*
* **Details**
*
* This function converts a string into a `URL` object, enabling safe URL
* parsing with built-in error handling. If the string is invalid or fails to
* parse, this function does not throw an error; instead, it wraps the error in
* a `IllegalArgumentError` and returns it as the `Failure` value of an
* `Result`. The `Success` value contains the successfully parsed `URL`.
*
* An optional `base` parameter can be provided to resolve relative URLs. If
* specified, the function interprets the input `url` as relative to this
* `base`. This is especially useful when dealing with URLs that might not be
* fully qualified.
*
* **Example** (Parsing absolute and relative URLs)
*
* ```ts import.meta.vitest
* import { Result } from "effect"
* import { Url } from "effect/http"
*
* // Parse an absolute URL
* //
* //      ┌─── Result<URL, IllegalArgumentError>
* //      ▼
* const parsed = Url.fromString("https://example.com/path")
*
* Result.map(parsed, (url) => url.toString()) // => Result.succeed("https://example.com/path")
*
* // Parse a relative URL with a base
* const relativeParsed = Url.fromString("/relative-path", "https://example.com")
*
* Result.map(relativeParsed, (url) => url.toString()) // => Result.succeed("https://example.com/relative-path")
* ```
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const fromString = (url, base) => try_({
	try: () => new URL(url, base),
	catch: () => new IllegalArgumentError(`Invalid URL: "${url}"${base !== void 0 ? ` with base "${base}"` : ""}`)
});
// node_modules/effect/dist/http/HttpClientRequest.js
const TypeId$3 = "~effect/http/HttpClientRequest";
const Proto$1 = {
	[TypeId$3]: TypeId$3,
	...BaseProto,
	toJSON() {
		return {
			_id: "HttpClientRequest",
			method: this.method,
			url: redactUrl(this.url),
			urlParams: this.urlParams,
			hash: this.hash,
			headers: redact$2(this.headers),
			body: this.body.toJSON()
		};
	},
	pipe() {
		return pipeArguments(this, arguments);
	}
};
/**
* Constructs an `HttpClientRequest` from fully normalized request components.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
function makeWith$1(method, url, urlParams, hash, headers, body) {
	const self = Object.create(Proto$1);
	self.method = method;
	self.url = url;
	self.urlParams = urlParams;
	self.hash = hash;
	self.headers = headers;
	self.body = body;
	return self;
}
/**
* An empty `GET` request with no URL, query parameters, hash, headers, or body.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const empty = /*#__PURE__*/ makeWith$1("GET", "", empty$4, /*#__PURE__*/ none(), empty$5, empty$1);
/**
* Creates a request constructor for the specified HTTP method.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const make$1 = (method) => (url, options) => modify(empty, {
	method,
	url,
	...options ?? void 0
});
/**
* Applies request options to an `HttpClientRequest`, returning a new request.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const modify = /*#__PURE__*/ dual(2, (self, options) => {
	let result = self;
	if (options.method) result = setMethod(result, options.method);
	if (options.url) result = setUrl(result, options.url);
	if (options.headers) result = setHeaders(result, options.headers);
	if (options.urlParams) result = setUrlParams(result, options.urlParams);
	if (options.hash) result = setHash(result, options.hash);
	if (options.body) result = setBody(result, options.body);
	if (options.accept) result = accept(result, options.accept);
	if (options.acceptJson) result = acceptJson(result);
	return result;
});
/**
* Sets the HTTP method on a request, returning a new request.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setMethod = /*#__PURE__*/ dual(2, (self, method) => makeWith$1(method, self.url, self.urlParams, self.hash, self.headers, self.body));
/**
* Sets a single request header, replacing any existing value for that header.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setHeader = /*#__PURE__*/ dual(3, (self, key, value) => makeWith$1(self.method, self.url, self.urlParams, self.hash, set(self.headers, key, value), self.body));
/**
* Sets multiple request headers from an input collection, replacing existing values with matching names.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setHeaders = /*#__PURE__*/ dual(2, (self, input) => makeWith$1(self.method, self.url, self.urlParams, self.hash, setAll$1(self.headers, input), self.body));
/**
* Transforms the request headers with the provided function, returning a new request.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const updateHeaders = /*#__PURE__*/ dual(2, (self, f) => makeWith$1(self.method, self.url, self.urlParams, self.hash, f(self.headers), self.body));
/**
* Removes a single request header by name, returning a new request.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const removeHeader = /*#__PURE__*/ dual(2, (self, key) => updateHeaders(self, remove(key)));
/**
* Sets the `Authorization` header using a bearer token.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const bearerToken = /*#__PURE__*/ dual(2, (self, token) => setHeader(self, "Authorization", `Bearer ${stringOrRedacted(token)}`));
/**
* Sets the `Accept` header to the specified media type.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const accept = /*#__PURE__*/ dual(2, (self, mediaType) => setHeader(self, "Accept", mediaType));
/**
* Sets the `Accept` header to `application/json`.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const acceptJson = /*#__PURE__*/ accept("application/json");
/**
* Sets the request URL. When given a `URL`, its search parameters and hash are extracted into the request's structured fields.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setUrl = /*#__PURE__*/ dual(2, (self, url) => {
	if (typeof url === "string") return makeWith$1(self.method, url, self.urlParams, self.hash, self.headers, self.body);
	const clone = new URL(url.toString());
	const urlParams = fromInput(clone.searchParams);
	const hash = fromNullishOr(clone.hash === "" ? void 0 : clone.hash.slice(1));
	clone.search = "";
	clone.hash = "";
	return makeWith$1(self.method, clone.toString(), urlParams, hash, self.headers, self.body);
});
/**
* Sets query parameters from an input collection, replacing existing values for matching names.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setUrlParams = /*#__PURE__*/ dual(2, (self, input) => makeWith$1(self.method, self.url, setAll(self.urlParams, input), self.hash, self.headers, self.body));
/**
* Sets the URL fragment on a request without the leading `#`.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setHash = /*#__PURE__*/ dual(2, (self, hash) => makeWith$1(self.method, self.url, self.urlParams, some(hash), self.headers, self.body));
/**
* Sets the request body and updates `Content-Type` and `Content-Length` headers from the body metadata when available.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
const setBody = /*#__PURE__*/ dual(2, (self, body) => {
	return makeWith$1(self.method, self.url, self.urlParams, self.hash, updateHeaders$1(self.headers, body), body);
});
/**
* Builds a `URL` from the request URL, query parameters, and hash, returning `Option.none()` if the URL is invalid.
*
* @stability unstable
* @category combinators
* @since 4.0.0
*/
function toUrl(self) {
	const r = make$2(self.url, self.urlParams, getOrUndefined(self.hash));
	if (isSuccess(r)) return some(r.success);
	return none();
}
// node_modules/effect/dist/http/HttpIncomingMessage.js
/**
* Type identifier for `HttpIncomingMessage` values.
*
* @stability unstable
* @category type IDs
* @since 4.0.0
*/
const TypeId$2 = "~effect/http/HttpIncomingMessage";
/**
* Builds an inspectable object for an incoming message and redacts headers.
* The body is left unread.
*
* @stability unstable
* @category converting
* @since 4.0.0
*/
const inspect = (self, that) => {
	return {
		...that,
		headers: redact$2(self.headers),
		remoteAddress: self.remoteAddress
	};
};
// node_modules/effect/dist/http/internal/webResponse.js
/**
* Returns the original Web `Response` of a fetch-backed client response.
* Wrappers forward it to the response they wrap.
*
* @internal
*/
const WebSourceSymbol = "~effect/http/HttpClientResponse/WebSource";
/**
* @internal
*/
const getWebSource = (self) => self[WebSourceSymbol]?.();
// node_modules/effect/dist/http/HttpClientResponse.js
/**
* Represents responses returned by the Effect HTTP client.
*
* An `HttpClientResponse` keeps the original request together with the response
* status, headers, cookies, and body accessors from the shared incoming-message
* model. This module includes constructors, schema-based decoders, helpers for
* streaming response bodies, and utilities for matching or filtering by HTTP
* status.
*
* @stability unstable
* @since 4.0.0
*/
/**
* Type identifier for `HttpClientResponse` values.
*
* @stability unstable
* @category type IDs
* @since 4.0.0
*/
const TypeId$1 = "~effect/http/HttpClientResponse";
/**
* Wraps a Web `Response` and its original `HttpClientRequest` as an `HttpClientResponse`.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const fromWeb = (request, source) => new WebHttpClientResponse(request, source);
var WebHttpClientResponse = class extends Class {
	[TypeId$2];
	[TypeId$1];
	request;
	source;
	constructor(request, source) {
		super();
		this.request = request;
		this.source = source;
		this[TypeId$2] = TypeId$2;
		this[TypeId$1] = TypeId$1;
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
		if (this.source.url) return this.source.url.split("#")[0];
		const url = toUrl(this.request);
		if (isNone(url)) return "";
		url.value.hash = "";
		return url.value.href;
	}
	cachedHeaders;
	get headers() {
		return this.cachedHeaders ??= fromInput$1(this.source.headers);
	}
	cachedCookies;
	get cookies() {
		if (this.cachedCookies) return this.cachedCookies;
		return this.cachedCookies = fromSetCookie(this.source.headers.getSetCookie?.() ?? []);
	}
	get remoteAddress() {
		return none();
	}
	[WebSourceSymbol]() {
		return this.source;
	}
	get stream() {
		return this.source.body ? fromReadableStream({
			evaluate: () => this.source.body,
			onError: (cause) => new HttpClientError({ reason: new DecodeError({
				request: this.request,
				response: this,
				cause
			}) })
		}) : fail(new HttpClientError({ reason: new EmptyBodyError({
			request: this.request,
			response: this,
			description: "can not create stream from empty body"
		}) }));
	}
	get json() {
		return flatMap$3(this.text, (text) => try_$1({
			try: () => text === "" ? null : JSON.parse(text),
			catch: (cause) => new HttpClientError({ reason: new DecodeError({
				request: this.request,
				response: this,
				cause
			}) })
		}));
	}
	textBody;
	get text() {
		return this.textBody ??= map$2(this.arrayBuffer, (_) => new TextDecoder().decode(_));
	}
	get urlParamsBody() {
		return flatMap$3(this.arrayBuffer, (bytes) => try_$1({
			try: () => fromInput(fromBody(bytes)),
			catch: (cause) => new HttpClientError({ reason: new DecodeError({
				request: this.request,
				response: this,
				cause
			}) })
		}));
	}
	formDataBody;
	get formData() {
		return this.formDataBody ??= tryPromise({
			try: () => this.source.formData(),
			catch: (cause) => new HttpClientError({ reason: new DecodeError({
				request: this.request,
				response: this,
				cause
			}) })
		}).pipe(cached, runSync);
	}
	arrayBufferBody;
	get arrayBuffer() {
		if (this.arrayBufferBody) return this.arrayBufferBody;
		this.arrayBufferBody = tryPromise({
			try: () => this.source.arrayBuffer(),
			catch: (cause) => new HttpClientError({ reason: new DecodeError({
				request: this.request,
				response: this,
				cause
			}) })
		}).pipe(cached, runSync);
		return this.arrayBufferBody;
	}
	get upgrade() {
		return fail$2(new HttpClientError({ reason: new StatusCodeError({
			request: this.request,
			response: this,
			description: "fetch cannot hand over the connection of an HTTP upgrade"
		}) }));
	}
	pipe() {
		return pipeArguments(this, arguments);
	}
};
// node_modules/effect/dist/http/HttpTraceContext.js
/**
* Encodes a span into HTTP trace propagation headers.
*
* **Details**
*
* The generated headers include both compact B3 (`b3`) and W3C `traceparent`
* formats.
*
* A span created with `Tracer.DisablePropagation` is encoded as its nearest
* propagating ancestor. When it has none, the headers are empty.
*
* @stability unstable
* @category encoding
* @since 4.0.0
*/
const toHeaders = (span) => {
	const propagated = filterDisablePropagation(span);
	if (isNone(propagated)) return empty$5;
	const { sampled, spanId, traceId } = propagated.value;
	const parent = propagated.value._tag === "Span" ? getOrUndefined(propagated.value.parent) : void 0;
	return fromRecordUnsafe({
		b3: `${traceId}-${spanId}-${sampled ? "1" : "0"}${parent === void 0 ? "" : `-${parent.spanId}`}`,
		traceparent: `00-${traceId.padStart(32, "0")}-${spanId}-${sampled ? "01" : "00"}`
	});
};
// node_modules/effect/dist/http/internal/tracing.js
const defaultPorts = {
	"http:": 80,
	"https:": 443,
	"ws:": 80,
	"wss:": 443
};
/**
* Records `url.*` and `server.*` attributes with URL redaction.
*
* @internal
*/
const addUrlAttributes = (span, url, redactedNames, path) => {
	const redactPath = (url) => path === void 0 ? url : redactClientPath(url, path);
	const query = redactUrl(url.search, redactedNames).slice(1);
	span.attribute("url.full", redactPath(redactUrl(url.href, redactedNames)));
	span.attribute("url.path", redactPath(url.pathname));
	if (query !== "") span.attribute("url.query", query);
	span.attribute("url.scheme", url.protocol.slice(0, -1));
	if (url.hostname !== "") {
		span.attribute("server.address", url.hostname.startsWith("[") ? url.hostname.slice(1, -1) : url.hostname);
		const port = url.port === "" ? defaultPorts[url.protocol] : Number(url.port);
		if (port !== void 0) span.attribute("server.port", port);
	}
};
/**
* Adds the names of `Redacted` parameters to the redacted names.
*
* @internal
*/
const redactedNames = (urlParams, redactedNames) => {
	const keys = urlParams.params.filter(([, value]) => typeof value !== "string").map(([key]) => key);
	return keys.length === 0 ? redactedNames : [...redactedNames, ...new URLSearchParams(keys.map((key) => [key, ""])).keys()];
};
/** @internal */
const addHeaderAttributes = (span, phase, headers, filter, redactedNames) => {
	for (const name in headers) {
		if (!filter(name, phase)) continue;
		span.attribute(`http.${phase}.header.${name}`, isRedactedName$1(name, redactedNames) ? "<redacted>" : headers[name]);
	}
};
// node_modules/effect/dist/http/HttpClient.js
const TypeId = "~effect/http/HttpClient";
/**
* Returns `true` if the provided value is an `HttpClient`.
*
* @stability unstable
* @category guards
* @since 4.0.0
*/
const isHttpClient = (u) => hasProperty(u, TypeId);
/**
* Service tag for the default outgoing HTTP client service.
*
* **When to use**
*
* Use to provide the default outgoing HTTP client service used by request
* accessors such as `execute`, `get`, and `post`.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const HttpClient = /*#__PURE__*/ Service("effect/HttpClient");
/**
* Transforms a client by applying an effectful transformation to each response effect.
*
* @stability unstable
* @category mapping
* @since 4.0.0
*/
const transformResponse = /*#__PURE__*/ dual(2, (self, f) => makeWith((request) => f(self.postprocess(request)), self.preprocess));
/**
* Constructs an `HttpClient.With` from a preprocessing function and a postprocessing function.
*
* **Details**
*
* `execute` applies preprocessing to the request and then passes the resulting request effect to postprocessing.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const makeWith = (postprocess, preprocess) => {
	const self = Object.create(Proto);
	self.preprocess = preprocess;
	self.postprocess = postprocess;
	self.execute = function(request) {
		return postprocess(preprocess(request));
	};
	return self;
};
const Proto = {
	[TypeId]: TypeId,
	pipe() {
		return pipeArguments(this, arguments);
	},
	...BaseProto,
	toJSON() {
		return { _id: "effect/HttpClient" };
	},
	.../*#__PURE__*/ Object.fromEntries(/*#__PURE__*/ allShort.map(([fullMethod, method]) => [method, function(url, options) {
		return this.execute(make$1(fullMethod)(url, options));
	}]))
};
/**
* Constructs an `HttpClient` from a low-level request runner.
*
* **Details**
*
* The runner receives the request, resolved URL, abort signal, and current fiber. The client wrapper handles URL construction failures, tracing and propagation, header redaction, aborting the signal when the request is interrupted before a response arrives, and attaching each request to the scope of an enclosing `withScope`.
*
* `HttpClientError` reasons redact their URL with the `UrlParams.CurrentRedactedNames` of the fiber that executed the request, even when a callback outside that fiber creates them. The client adds those names to the errors the runner fails with and to errors built later from the response. Rendering an error then adds the names of the rendering fiber. A runner that returns one response object to several executions gives its errors the names of all of them.
*
* @stability unstable
* @category constructors
* @since 4.0.0
*/
const make = (f) => makeWith((effect) => flatMap$3(effect, (request) => withFiber$1((fiber) => {
	const scope = fiber.getRef(RequestScope);
	const controller = new AbortController();
	const urlParamsRedactedNames = fiber.getRef(CurrentRedactedNames);
	const redactedPath = fiber.getRef(CurrentClientPath);
	const urlResult = make$2(request.url, request.urlParams, getOrUndefined(request.hash));
	if (isFailure(urlResult)) {
		const cause = fail$4(new HttpClientError({ reason: new InvalidUrlError({
			request,
			cause: urlResult.failure
		}) }));
		addFailureRedactedNames(cause, urlParamsRedactedNames, redactedPath);
		return failCause$2(cause);
	}
	const url = urlResult.success;
	const send = (request) => scope === void 0 ? f(request, url, controller.signal, fiber) : flatMap$3(addFinalizer(scope, sync$1(() => abort(controller))), () => f(request, url, controller.signal, fiber));
	const exchange = (request, onResponse) => uninterruptibleMask$1((restore) => matchCauseEffect(restore(send(request)), {
		onSuccess: (response) => {
			response = trackResponse(response, controller, scope !== void 0, urlParamsRedactedNames, redactedPath);
			onResponse?.(response);
			return succeed$2(response);
		},
		onFailure: (cause) => {
			if (hasInterrupts(cause)) abort(controller);
			addFailureRedactedNames(cause, urlParamsRedactedNames, redactedPath);
			return failCause$2(cause);
		}
	}));
	if (isTracerDisabled(fiber, request)) return exchange(request);
	const template = urlTemplate(request.url, redactedPath);
	return useSpan(fiber.getRef(SpanNameGenerator)(request, { template }), { kind: "client" }, (span) => {
		span.attribute("http.request.method", request.method);
		if (template !== void 0) span.attribute("url.template", template);
		const redactedHeaderNames = fiber.getRef(CurrentRedactedNames$1);
		addUrlAttributes(span, url, redactedNames(request.urlParams, urlParamsRedactedNames), redactedPath);
		const headerFilter = fiber.getRef(TracerHeaderFilter);
		addHeaderAttributes(span, "request", request.headers, headerFilter, redactedHeaderNames);
		request = fiber.getRef(TracerPropagationEnabled) ? setHeaders(request, toHeaders(span)) : request;
		return withParentSpan(exchange(request, (response) => {
			span.attribute("http.response.status_code", response.status);
			addHeaderAttributes(span, "response", response.headers, headerFilter, redactedHeaderNames);
			if (response.status >= 400 && response.status < 600) {
				span.attribute("error.type", String(response.status));
				endSpanWithStatusError(fiber, span, request, response);
			}
		}), span, { captureStackTrace: false });
	});
})), succeed$2);
const endSpanWithStatusError = (fiber, span, request, response) => {
	const stackTraceLimit = getStackTraceLimit();
	setStackTraceLimit(0);
	let exit;
	try {
		exit = fail$5(new HttpClientError({ reason: new StatusCodeError({
			request,
			response
		}) }));
	} finally {
		setStackTraceLimit(stackTraceLimit);
	}
	span.end(fiber.getRef(TracerTimingEnabled) ? fiber.getRef(Clock).currentTimeNanosUnsafe() : BigInt(0), exit);
};
const isTracerDisabled = (fiber, request) => !fiber.getRef(TracerEnabled) || fiber.getRef(DisablePropagation) || fiber.getRef(TracerDisabledWhen)(request);
/**
* Attaches every request the client sends to the current `Scope`, and aborts
* them when the scope closes.
*
* **When to use**
*
* Use when a response body, an upgraded socket or a `toWeb` hand-off must
* stay open after the response effect completes, and close it by closing the
* scope.
*
* **Details**
*
* Ownership follows the execution, not the request value. Each request the
* transport sends while this client executes belongs to the scope: every
* redirect hop, retry attempt and request rewritten by middleware, whichever
* side of `followRedirects`, `withCookiesRef` or `retryTransient` the
* `withScope` is on. Reusing one request, or one response effect,
* concurrently under different scopes gives each execution its own owner.
*
* Closing the scope aborts pending requests and open response bodies. A
* request sent after the scope has closed is aborted before the transport
* starts it. Interrupting a request before its response arrives still aborts
* it, so a `timeout` that fires before then releases the connection. Once a
* response is returned, its body is released only when the scope closes.
*
* **Gotchas**
*
* Requests that middleware sends with another client while this client
* executes, such as a token fetch in `mapRequestEffect`, are also attached to
* the scope. When `withScope` is nested, the innermost one owns the requests,
* so to give a helper request a different lifetime, apply `withScope` to the
* helper client and run its request in its own scope, for example with
* `Effect.scoped`.
*
* @stability unstable
* @category resource management
* @since 4.0.0
*/
const withScope = (self) => transformResponse(self, provideServiceEffect(RequestScope, scope$1));
const crossOriginHeaders = [
	"authorization",
	"proxy-authorization",
	"cookie",
	"baggage"
];
/**
* Enables following HTTP redirects up to a specified number of times.
*
* **Details**
*
* Follows `3xx` responses that include a `Location` header, up to
* `maxRedirects` (default `10`) times. When the limit is reached or the
* `Location` header is not a valid URL, the last redirect response is returned.
* Redirects to another origin drop the `authorization`,
* `proxy-authorization`, `cookie` and `baggage` headers.
*
* **Gotchas**
*
* This only sees redirects that the underlying client returns. `fetch`
* follows redirects itself by default, so with `FetchHttpClient` provide
* `FetchHttpClient.RequestInit` with `{ redirect: "manual" }`. Browsers return
* an opaque response without a `Location` header for manual redirects, so
* this cannot follow them there.
*
* **Example** (Following redirects with FetchHttpClient)
*
* ```ts
* import { Effect } from "effect"
* import { FetchHttpClient, HttpClient } from "effect/http"
*
* const program = Effect.gen(function*() {
*   const client = (yield* HttpClient.HttpClient).pipe(
*     HttpClient.followRedirects(5)
*   )
*   return yield* client.get("https://example.com/redirect")
* }).pipe(
*   Effect.provide(FetchHttpClient.layer),
*   Effect.provideService(FetchHttpClient.RequestInit, { redirect: "manual" })
* )
* ```
*
* @stability unstable
* @category redirects
* @since 4.0.0
*/
const followRedirects = /*#__PURE__*/ dual((args) => isHttpClient(args[0]), (self, maxRedirects) => makeWith((request) => {
	const loop = (request, redirects) => suspend$3(() => {
		let currentRequest;
		return flatMap$3(self.postprocess(map$2(request, (request) => {
			currentRequest = request;
			return request;
		})), (response) => {
			if (response.status < 300 || response.status >= 400 || !response.headers.location || redirects >= (maxRedirects ?? 10)) return succeed$2(response);
			const urlResult = fromString(response.headers.location, response.request.url);
			if (isFailure(urlResult)) return succeed$2(response);
			const url = urlResult.success;
			const request = currentRequest ?? response.request;
			let nextRequest = request;
			if ((response.status === 301 || response.status === 302) && request.method === "POST" || response.status === 303 && request.method !== "GET" && request.method !== "HEAD") {
				nextRequest = setMethod(nextRequest, "GET");
				nextRequest = setBody(nextRequest, empty$1);
				nextRequest = removeHeader(nextRequest, "content-encoding");
				nextRequest = removeHeader(nextRequest, "content-language");
				nextRequest = removeHeader(nextRequest, "content-location");
			}
			const hash = url.hash === "" ? none() : some(url.hash.slice(1));
			url.hash = "";
			nextRequest = makeWith$1(nextRequest.method, url.href, empty$4, hash, url.origin === new URL(response.request.url).origin ? nextRequest.headers : removeMany(nextRequest.headers, crossOriginHeaders), nextRequest.body);
			return andThen$1(sync$1(() => abort(responseControllers.get(response))), updateService(loop(succeed$2(nextRequest), redirects + 1), CurrentClientPath, withoutTemplate));
		});
	});
	return loop(request, 0);
}, self.preprocess));
/**
* Context reference for a predicate that disables client-side tracing for matching outgoing requests.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const TracerDisabledWhen = /*#__PURE__*/ Reference("effect/http/HttpClient/TracerDisabledWhen", { defaultValue: () => constFalse });
/**
* Context reference for filtering request and response headers added to client spans.
*
* **Details**
*
* Header capture is opt-in: the default filter records no headers. Captured
* headers listed in `Headers.CurrentRedactedNames` are recorded as `<redacted>`.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const TracerHeaderFilter = /*#__PURE__*/ Reference("effect/http/HttpClient/TracerHeaderFilter", { defaultValue: () => constFalse });
/**
* Context reference that controls whether outgoing client spans are propagated to request headers.
*
* **Details**
*
* When this is `true`, the client writes the compact B3 `b3` header and the
* W3C `traceparent` header. The default is on. The client span is still
* created when this is `false`.
*
* **Gotchas**
*
* A browser preflight fails when the target does not list `b3` and
* `traceparent` in `Access-Control-Allow-Headers`. Set this to `false` for
* those requests.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const TracerPropagationEnabled = /*#__PURE__*/ Reference("effect/http/HttpClient/TracerPropagationEnabled", { defaultValue: constTrue });
/**
* Context reference for generating the span name used for outgoing client request spans.
*
* **Details**
*
* The second argument carries the request's `template`, the declared path of
* an `HttpApiClient` endpoint request such as `/users/:id`, or `undefined`
* for other requests. The default returns `GET /users/:id` when there is a
* template and the method otherwise. Provide `(request) => request.method` to
* use method-only names.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const SpanNameGenerator = /*#__PURE__*/ Reference("effect/http/HttpClient/SpanNameGenerator", { defaultValue: () => (request, { template }) => template === void 0 ? request.method : `${request.method} ${template}` });
/**
* Creates an `HttpClient` layer and merges the layer construction context into client response effects.
*
* @stability unstable
* @category layers
* @since 4.0.0
*/
const layerMergedContext = (effect$1) => effect(HttpClient)(contextWith((context) => map$2(effect$1, (client) => transformResponse(client, updateContext((input) => merge$2(context, input))))));
const abort = (controller) => {
	if (controller === void 0) return;
	if (typeof DOMException === "undefined") return controller.abort();
	const stackTraceLimit = getStackTraceLimit();
	setStackTraceLimit(0);
	const reason = new DOMException("This operation was aborted", "AbortError");
	setStackTraceLimit(stackTraceLimit);
	controller.abort(reason);
};
const responseRegistry = /*#__PURE__*/ (() => {
	if ("FinalizationRegistry" in globalThis && globalThis.FinalizationRegistry) {
		const registry = /*#__PURE__*/ new FinalizationRegistry((controller) => {
			try {
				abort(controller);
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
	const timers = /*#__PURE__*/ new WeakMap();
	return {
		register(response, controller) {
			timers.set(response, setTimeout(() => abort(controller), 5e3));
		},
		unregister(response) {
			const timer = timers.get(response);
			if (timer === void 0) return;
			clearTimeout(timer);
			timers.delete(response);
		}
	};
})();
const RequestScope = /*#__PURE__*/ Reference("effect/http/HttpClient/RequestScope", { defaultValue: () => void 0 });
const responseControllers = /*#__PURE__*/ new WeakMap();
const trackResponse = (response, controller, scoped, urlParamsRedactedNames, redactedPath) => {
	addResponseRedactedNames(response, urlParamsRedactedNames, redactedPath);
	if (!scoped) {
		responseRegistry.register(response, controller);
		response = new InterruptibleResponse(response, controller);
		addResponseRedactedNames(response, urlParamsRedactedNames, redactedPath);
	}
	responseControllers.set(response, controller);
	return response;
};
var InterruptibleResponse = class {
	original;
	controller;
	constructor(original, controller) {
		this.original = original;
		this.controller = controller;
	}
	[TypeId$1] = TypeId$1;
	[TypeId$2] = TypeId$2;
	applyInterrupt(effect) {
		return suspend$3(() => {
			responseRegistry.unregister(this.original);
			return onInterrupt(effect, () => sync$1(() => {
				abort(this.controller);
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
		if (source !== void 0) responseRegistry.unregister(this.original);
		return source;
	}
	get stream() {
		return suspend(() => {
			responseRegistry.unregister(this.original);
			return ensuring(this.original.stream, sync$1(() => {
				abort(this.controller);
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
};
// node_modules/effect/dist/http/FetchHttpClient.js
/**
* Fetch-based implementation of the Effect HTTP client service.
*
* This module provides an `HttpClient` layer that executes requests through a
* Web Fetch API implementation. It is the transport to use in browsers, edge
* runtimes, and Node.js environments where `globalThis.fetch` is available, or
* anywhere a compatible fetch function can be supplied.
*
* Requests with an `Upgrade` header fail with `TransportError` before anything
* is sent because fetch cannot hand over the connection.
*
* @stability unstable
* @since 4.0.0
*/
/**
* Context reference for the `fetch` implementation used by the fetch-based HTTP client.
*
* **Details**
*
* Defaults to `globalThis.fetch`. When not explicitly provided in context,
* `FetchHttpClient` uses the current `globalThis.fetch` on each request.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const Fetch = /*#__PURE__*/ Reference("effect/http/FetchHttpClient/Fetch", { defaultValue: () => globalThis.fetch });
/**
* Context reference controlling stream bodies when the runtime does not support streaming requests.
*
* **Details**
*
* Defaults to `"error"`, which fails with an `EncodeError` without sending the
* request. Set to `"buffer"` to collect the entire stream in memory and send it
* as a single body instead. Runtimes with streaming support always send the stream.
*
* **Gotchas**
*
* Buffering keeps the entire upload in memory and can exhaust memory for large
* or unbounded uploads. Support is detected once, on the first stream body sent,
* using the global `Request` implementation even when a custom `Fetch` is provided.
*
* @stability unstable
* @category services
* @since 4.0.0
*/
const StreamBodyFallback = /*#__PURE__*/ Reference("effect/http/FetchHttpClient/StreamBodyFallback", { defaultValue: () => "error" });
/**
* Service that contains default fetch options for the fetch-based HTTP client.
*
* **When to use**
*
* Use to provide default credentials, cache, redirect, integrity, or other
* fetch options for outgoing HTTP requests.
*
* **Details**
*
* Request-specific method, headers, body, and abort signal are supplied by the client when a request is executed.
*
* @see {@link HttpClient.followRedirects} for following redirects in the client, which needs `{ redirect: "manual" }` here
*
* @stability unstable
* @category services
* @since 4.0.0
*/
var RequestInit = class extends (/*#__PURE__*/ Service()("effect/http/FetchHttpClient/RequestInit")) {};
let supportsStreamBody;
const detectStreamBodySupport = () => {
	try {
		let duplexAccessed = false;
		const body = new ReadableStream();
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
/**
* Layer that provides an `HttpClient` implementation backed by the configured
* `Fetch` function.
*
* **When to use**
*
* Use when an Effect program should execute `HttpClient` requests through the
* platform `fetch` implementation, especially in browser, edge, or Node.js
* runtimes with `globalThis.fetch`.
*
* **Details**
*
* The layer uses the current `Fetch` reference and optional `RequestInit`
* service for each request. Request-specific method, headers, body, and abort
* signal are supplied by the client and override matching `RequestInit` fields.
*
* **Gotchas**
*
* Fetch behavior comes from the runtime's implementation, so CORS, cookies,
* redirects, abort handling, and streaming support can vary by platform.
* `fetch` follows redirects itself by default, so `HttpClient.followRedirects`
* has no effect unless `RequestInit` sets `redirect: "manual"`. Trace
* propagation is on by default, and a browser preflight fails unless the
* target allows `b3` and `traceparent`. Stream request bodies are sent as Web
* streams with `duplex: "half"` when the runtime supports it; see
* `StreamBodyFallback` for the unsupported case. Any `content-length` header is
* removed before calling `fetch`. Chrome passes the support check but rejects
* streaming uploads over HTTP/1.1, which surfaces as a `TransportError`, and
* browsers only deliver the response after the entire request body has been sent.
*
* @see {@link Fetch} for supplying the fetch implementation used by this layer
* @see {@link RequestInit} for default `RequestInit` options applied before request-specific fields
* @see {@link StreamBodyFallback} for opting into buffering on unsupported runtimes
* @see {@link HttpClient.TracerPropagationEnabled} for leaving `b3` and `traceparent` off a browser request
*
* @stability unstable
* @category layers
* @since 4.0.0
*/
const layer = /*#__PURE__*/ layerMergedContext(/*#__PURE__*/ succeed$2(/*#__PURE__*/ make((request, url, signal, fiber) => {
	if (request.headers.upgrade !== void 0) return fail$2(new HttpClientError({ reason: new TransportError({
		request,
		description: "fetch cannot send an HTTP upgrade request"
	}) }));
	const fetch = getOrUndefined$1(fiber.context, Fetch);
	const options = getOrUndefined$1(fiber.context, RequestInit) ?? {};
	let headers = options.headers ? merge$1(fromInput$1(options.headers), request.headers) : request.headers;
	if (headers["content-length"]) headers = remove(headers, "content-length");
	let uploadController;
	const stopUpload = sync$1(() => uploadController?.abort());
	const send = (body) => map$2(tryPromise({
		try: () => {
			const init = {
				...options,
				method: request.method,
				headers,
				body,
				duplex: typeof ReadableStream !== "undefined" && body instanceof ReadableStream ? "half" : void 0,
				signal: uploadController ? AbortSignal.any([signal, uploadController.signal]) : signal
			};
			return fetch ? fetch(url, init) : globalThis.fetch(url, init);
		},
		catch: (cause) => new HttpClientError({ reason: new TransportError({
			request,
			cause
		}) })
	}), (response) => {
		const original = fromWeb(request, response);
		if (!uploadController) return original;
		if (response.body === null) uploadController.abort();
		return Object.create(original, {
			...Object.fromEntries([
				"arrayBuffer",
				"text",
				"json",
				"formData",
				"urlParamsBody"
			].map((key) => [key, { get: () => ensuring$2(original[key], stopUpload) }])),
			stream: { get: () => ensuring(original.stream, stopUpload) }
		});
	}).pipe(onError(() => stopUpload));
	switch (request.body._tag) {
		case "Raw":
		case "Uint8Array": return send(request.body.body);
		case "FormData": return send(request.body.formData);
		case "Stream":
			supportsStreamBody ??= detectStreamBodySupport();
			if (supportsStreamBody) {
				uploadController = new AbortController();
				const uploadSignal = AbortSignal.any([signal, uploadController.signal]);
				const stopped = callback((resume) => {
					const onAbort = () => resume(interrupt$2);
					if (uploadSignal.aborted) {
						onAbort();
						return;
					}
					uploadSignal.addEventListener("abort", onAbort, { once: true });
					return sync$1(() => uploadSignal.removeEventListener("abort", onAbort));
				});
				return flatMap$3(toReadableStreamEffect(interruptWhen(request.body.stream, stopped)), send);
			}
			if (fiber.getRef(StreamBodyFallback) === "error") return fail$2(new HttpClientError({ reason: new EncodeError({
				request,
				description: "Streaming request bodies are not supported in this runtime"
			}) }));
			return mkArrayBuffer(request.body.stream).pipe(mapError$2((cause) => new HttpClientError({ reason: new EncodeError({
				request,
				cause
			}) })), flatMap$3(send));
	}
	return send(void 0);
})));
// node_modules/@kjanat/effect-octokit/dist/src-0a229f60.mjs
function nextPage(response) {
	const link = response.headers.link?.match(/<([^<>]+)>\s*;\s*rel="?next"?(?:[,;\s]|$)/i)?.[1];
	if (link) return new URL(link, response.url).href;
	const data = response.data;
	if (isObject(data) && hasProperty(data, "total_commits") && isNumber(data.total_commits)) {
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
	if (Array.isArray(data)) return data;
	if (!isObject(data)) return void 0;
	for (const key of ["items", "commits"]) if (hasProperty(data, key) && Array.isArray(data[key])) return data[key];
	return Object.values(data).find(Array.isArray);
}
function pagination(raw) {
	function pages(route, parameters, policy) {
		return suspend(() => {
			const visited = /* @__PURE__ */ new Set();
			const headers = parameters && hasProperty(parameters, "headers") ? parameters.headers : void 0;
			return paginate(void 0, (next) => gen(function* () {
				const response = yield* next ? raw(`GET ${next}`, { headers }, policy) : raw(route, { ...parameters }, policy);
				visited.add(response.url);
				const following = yield* try_$1({
					try: () => nextPage(response),
					catch: () => new GitHubError({ message: "Invalid pagination link" })
				});
				if (following && visited.has(following)) return yield* new GitHubError({ message: "Repeated pagination link" });
				return [[response], fromNullishOr(following)];
			})).pipe(catchIf((failure) => visited.size === 0 && route === "GET /repos/{owner}/{repo}/commits" && failure.status === 409, () => empty$2));
		});
	}
	function items(route, parameters, policy) {
		return pages(route, parameters, policy).pipe(flatMap(({ data }) => {
			const values = pageItems(data);
			return values ? fromIterable(values) : fail(new GitHubError({ message: "Expected a list in the GitHub response" }));
		}));
	}
	return {
		pages,
		items
	};
}
const queryParametersByRoute = {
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
const jsonBodyMethods = {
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
const directBodyRoutes = ["POST /markdown/raw", "POST /repos/{owner}/{repo}/releases/{release_id}/assets"];
const decodeHeaders = decodeUnknownSync(Record(String$1, String$1));
const uploadRoute = "POST /repos/{owner}/{repo}/releases/{release_id}/assets";
function removeTrailingSlashes(input) {
	let end = input.length;
	while (end > 0 && input[end - 1] === "/") end--;
	return input.slice(0, end);
}
function normalizeBaseUrl(input) {
	const url = new URL(input);
	if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new GitHubError({ message: "Expected an HTTP API base URL without credentials, query or fragment" });
	return removeTrailingSlashes(url.href);
}
function assertTrustedUrl(url, baseUrl) {
	const base = new URL(baseUrl);
	const prefix = removeTrailingSlashes(base.pathname);
	const apiPath = !prefix || url.pathname === prefix || url.pathname.startsWith(`${prefix}/`);
	const enterprisePath = prefix.endsWith("/api/v3") && (url.pathname === `${prefix.slice(0, -3)}/graphql` || url.pathname.startsWith(`${prefix.slice(0, -3)}/uploads/`) || url.pathname.startsWith(`${prefix.slice(0, -7)}/manage/v1/`));
	const upload = baseUrl === "https://api.github.com" && url.origin === "https://uploads.github.com";
	if (url.username || url.password || url.hash || !(upload || url.origin === base.origin && (apiPath || enterprisePath))) throw new GitHubError({ message: "Refused a URL outside the configured GitHub API" });
}
function pathComponent(value) {
	if (typeof value !== "string" && typeof value !== "number") throw new TypeError("Expected a path parameter");
	if (value === "." || value === ".." || value === "") throw new TypeError("Invalid path segment");
	return encodeURIComponent(value);
}
function appendQuery(url, name, value) {
	if (value === void 0) return;
	if (Array.isArray(value)) for (const item of value) appendQuery(url, `${name}[]`, item);
	else {
		if (typeof value !== "string" && typeof value !== "number" && typeof value !== "boolean" && value !== null) throw new TypeError("Invalid query value");
		url.searchParams.append(name, String(value));
	}
}
function httpBody(value, contentType) {
	if (value === void 0) return void 0;
	if (isHttpBody(value)) return value;
	if (value instanceof Uint8Array) return uint8Array(value, contentType);
	if (value instanceof ArrayBuffer) return uint8Array(new Uint8Array(value), contentType);
	if (value instanceof Blob) return raw(value, {
		contentType: contentType ?? (value.type || "application/octet-stream"),
		contentLength: value.size
	});
	if (value instanceof ReadableStream) return raw(value, { contentType });
	if (typeof value === "string") return text(value, contentType);
	return jsonUnsafe(value, contentType);
}
function prepare(baseUrl, options, route, parameters) {
	const separator = route.indexOf(" ");
	const method = route.slice(0, separator);
	if (!isHttpMethod(method) || separator < 0) throw new TypeError("Expected METHOD and path");
	const { headers, ...fields } = parameters;
	const path = route.slice(separator + 1).replace(/\{(\+?)([\w-]+)\}/g, (_, reserved, key) => {
		const value = fields[key];
		delete fields[key];
		if ((reserved || key === "path" || key === "ref" && route.includes("/git/")) && typeof value === "string") return value.split("/").map(pathComponent).join("/");
		return pathComponent(value);
	});
	const root = route === uploadRoute ? baseUrl === "https://api.github.com" ? "https://uploads.github.com" : baseUrl.replace(/\/api\/v3$/, "/api/uploads") : path.startsWith("/manage/v1/") ? baseUrl.replace(/\/api\/v3$/, "") : path === "/graphql" ? baseUrl.replace(/\/api\/v3$/, "/api") : baseUrl;
	const url = new URL(path.startsWith("/") ? root + path : path);
	assertTrustedUrl(url, baseUrl);
	const read = method === "GET" || method === "HEAD";
	if (isObject(fields.query) && !Array.isArray(fields.query)) {
		for (const [key, value] of Object.entries(fields.query)) appendQuery(url, key, value);
		delete fields.query;
	}
	for (const key of read ? Object.keys(fields) : queryParametersByRoute[route] ?? []) {
		appendQuery(url, key, fields[key]);
		delete fields[key];
	}
	const data = directBodyRoutes.includes(route) ? fields.body : Object.keys(fields).length === 1 && "data" in fields ? fields.data : Object.keys(fields).length > 0 ? fields : void 0;
	const request = make$1(method)(url.href, { headers: {
		accept: "application/vnd.github+json",
		"user-agent": options.userAgent ?? "effect-github",
		"x-github-api-version": options.apiVersion ?? "2026-03-10",
		...options.headers,
		...headers === void 0 ? {} : decodeHeaders(headers)
	} });
	const contentType = request.headers["content-type"];
	const body = jsonBodyMethods[route.slice(separator + 1)]?.includes(method) && fields.body !== void 0 ? jsonUnsafe(fields.body, contentType) : httpBody(data, contentType);
	return body ? setBody(request, body) : request;
}
function invalidRequest(cause) {
	return cause instanceof GitHubError ? cause : new GitHubError({ message: "Invalid GitHub request" });
}
function transportFailure() {
	return new GitHubError({
		message: "GitHub transport failed",
		retryable: true
	});
}
function readBody(response) {
	const { status, headers, request } = response;
	if (status === 204 || status === 205 || request.method === "HEAD") return undefined_;
	const contentType = headers["content-type"] ?? "";
	if (/json/i.test(contentType)) return response.json;
	if (!contentType) return map$2(response.text, (text) => text === "" ? void 0 : text);
	if (contentType.startsWith("text/") || contentType.startsWith("application/octocat-stream")) return response.text;
	return response.arrayBuffer;
}
function secondaryLimit(response, data, decoder) {
	const message = isString(data) ? messages.get(response) ?? decoder?.prefixMessage?.(data) : hasProperty(data, "message") ? data.message : void 0;
	return isString(message) && /secondary rate limit|abuse detection/i.test(message);
}
function milliseconds(seconds) {
	if (!seconds || !/^\d+$/.test(seconds)) return;
	const value = Number(seconds) * 1e3;
	return Number.isSafeInteger(value) ? value : void 0;
}
function retryDelay({ input, attempt }) {
	return succeed$2(input.retryDelayMs(attempt) ?? 0);
}
function makeAdmission(interval) {
	let nextStart = -1e400;
	return fnUntraced(function* (deadline = 1e400) {
		if (nextStart >= deadline) return nextStart;
		let now = yield* currentTimeMillis;
		if (nextStart > now) {
			yield* sleep(nextStart - now);
			now = yield* currentTimeMillis;
		}
		if (now >= deadline) return now;
		if (interval) nextStart = now + interval;
	}, interval ? makeUnsafe$1(1).withPermits(1) : identity);
}
function createClient(baseUrl, options, http, admit, authorize) {
	const { beforeRequest, afterResponse, etagCache, decodeErrorBody, retries, fetch: customFetch, httpClient, auth, token: provider } = options;
	const scopedClient = withScope(http);
	const token = provider ?? succeed$2(auth);
	const execute = fnUntraced(function* (route, parameters, policy, bufferedAttempt) {
		const prepared = yield* try_$1({
			try: () => prepare(baseUrl, options, route, parameters),
			catch: invalidRequest
		});
		const prepareDispatch = fnUntraced(function* (request) {
			return {
				request,
				cache: bufferedAttempt && !httpClient && etagCache ? yield* etagCache(request, http) : void 0
			};
		});
		let dispatch;
		if (authorize) dispatch = yield* authorize(prepared, prepareDispatch, admit);
		else {
			const secret = yield* token;
			const signed = secret && !prepared.headers.authorization ? bearerToken(prepared, secret) : prepared;
			dispatch = yield* prepareDispatch(beforeRequest ? yield* beforeRequest(signed) : signed);
			yield* admit();
		}
		const { request, cache } = dispatch;
		const read = request.method === "GET" || request.method === "HEAD";
		if (bufferedAttempt) bufferedAttempt.read = read;
		const follow = read && (policy?.followRedirects ?? options.followRedirects ?? true);
		const client = cache?.client ?? scopedClient;
		const transportClient = follow ? followRedirects(client, 5) : client;
		const fetch = customFetch && (yield* scopedFetch(customFetch));
		const transport = fetch && Object.assign((input, init = {}) => {
			const url = input instanceof Request ? input.url : String(input);
			if (!(init.body instanceof Blob)) return fetch(url, init);
			const headers = new Headers(init.headers);
			headers.set("content-length", String(init.body.size));
			return fetch(url, {
				...init,
				headers
			});
		}, globalThis.fetch);
		const exchange = transportClient.execute(request).pipe(provideService(RequestInit, { redirect: "manual" }), provideService(TracerDisabledWhen, () => true), mapError$2(transportFailure));
		const response = yield* transport ? exchange.pipe(provideService(Fetch, transport)) : exchange;
		if (afterResponse) yield* afterResponse(response);
		const { status, headers } = response;
		if (status === 304 && cache) {
			const restored = yield* cache.restore(response);
			if (restored) return {
				response,
				restored
			};
		}
		if (status < 200 || status >= 300) {
			const data = [
				301,
				302,
				303,
				307,
				308
			].includes(status) && headers.location ? void 0 : yield* decodeErrorBody?.(response) ?? readBody(response).pipe(orElseSucceed(() => void 0));
			const primary = (status === 403 || status === 429) && headers["x-ratelimit-remaining"] === "0";
			const limited = primary || status === 429 || status === 403 && (headers["retry-after"] !== void 0 || secondaryLimit(response, data, decodeErrorBody));
			const reset = primary ? milliseconds(headers["x-ratelimit-reset"]) : void 0;
			const untilReset = reset === void 0 ? void 0 : reset - (yield* currentTimeMillis);
			const delay = milliseconds(headers["retry-after"]);
			return yield* new GitHubError({
				message: `GitHub returned HTTP ${String(status)}`,
				status,
				headers,
				data,
				retryable: limited || status >= 500,
				serverDelayMs: untilReset !== void 0 && untilReset > 0 ? Math.max(delay ?? 0, untilReset) : delay
			});
		}
		return {
			response,
			cache
		};
	});
	function raw(route, parameters = {}, policy) {
		return suspend$3(() => {
			const attempt = { read: true };
			const operation = scoped(gen(function* () {
				const { response, cache, restored } = yield* execute(route, { ...parameters }, policy, attempt);
				if (restored) return restored;
				const { status, headers } = response;
				const data = yield* readBody(response).pipe(mapError$2(() => new GitHubError({
					message: "Invalid GitHub response",
					status,
					headers
				})));
				if (cache) yield* cache.save(response, data);
				return {
					data,
					status,
					headers,
					url: response.url || response.request.url
				};
			})).pipe(redactedSpan("GitHub.attempt"));
			return retries && /^(GET|HEAD) /.test(route) ? retry(operation, {
				schedule: recurs(retries).pipe(modifyDelay(retryDelay)),
				while: (failure) => attempt.read && failure.isRetryable
			}) : operation;
		}).pipe(redactedSpan("GitHub.request"));
	}
	return {
		baseUrl,
		credentialMode: authorize || provider || options.headers || httpClient || beforeRequest ? "dynamic" : auth ? "token" : "anonymous",
		raw,
		request: raw,
		bodyStream: (route, parameters = {}, policy) => unwrap(execute(route, parameters, policy).pipe(map$2(({ response }) => response.stream.pipe(mapError(transportFailure))))),
		...pagination(raw)
	};
}
const makeClientFactory = fn("GitHub.make")(function* (options = {}) {
	const { retries } = options;
	if (retries !== void 0 && (!Number.isSafeInteger(retries) || retries < 0)) return yield* new GitHubError({ message: "Invalid retry count" });
	const [baseUrl, interval] = yield* try_$1({
		try: () => [normalizeBaseUrl(options.baseUrl ?? "https://api.github.com"), toMillis(options.minRequestInterval ?? 0)],
		catch: invalidRequest
	});
	const http = options.httpClient ?? (yield* HttpClient.pipe(provide$1(layer)));
	if (!Number.isFinite(interval) || interval < 0) return yield* new GitHubError({ message: "Invalid request interval" });
	const admit = makeAdmission(interval);
	return (authorize, overrides) => createClient(baseUrl, {
		...options,
		...overrides
	}, http, admit, authorize);
});
const makeGitHub = (options) => map$2(makeClientFactory(options), (create) => create());
function redactedSpan(name) {
	return (effect) => clockWith((clock) => acquireUseRelease(makeSpan(name), (span) => withParentSpan(effect, span), (span, exit) => sync$1(() => span.end(clock.currentTimeNanosUnsafe(), isFailure$1(exit) ? fail$5("GitHub request failed") : void_$2))));
}
var GitHub = class GitHub extends Service()("@kjanat/effect-octokit/GitHub") {
	static layer(options) {
		return effect(GitHub, makeGitHub(options));
	}
	static layerWithHttpClient(options) {
		return effect(GitHub, flatMap$3(HttpClient, (httpClient) => makeGitHub({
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
	static layerConfig(token = Redacted("GITHUB_TOKEN"), options) {
		return effect(GitHub, flatMap$3(token, (auth) => makeGitHub({
			...options,
			auth
		})));
	}
};
// node_modules/@kjanat/effect-octokit/dist/graphql.mjs
const GraphQLIssue = Struct({
	message: String$1,
	type: optional(String$1),
	path: optional(ArraySchema(Union([String$1, Int]))),
	locations: optional(ArraySchema(Struct({
		line: Int,
		column: Int
	}))),
	extensions: optional(Record(String$1, Unknown))
});
const decodeEnvelope = decodeUnknownEffect$1(Struct({
	data: optional(Unknown),
	errors: optional(ArraySchema(GraphQLIssue))
}));
var GitHubGraphQLError = class extends TaggedError$1()("GitHubGraphQLError", {
	message: String$1,
	errors: ArraySchema(GraphQLIssue),
	stage: optional(Literal("variables")),
	partialData: optional(Unknown)
}) {};
var GraphQLSchemaError = class extends TaggedError("GraphQLSchemaError") {};
function graphql(...args) {
	if (isDocumentCall(args)) return execute$1(...args);
	const [op, input] = args;
	if (op.middlewares.length || op.kind !== "query" && op.kind !== "mutation") return fail$2(new GitHubGraphQLError({
		message: "Expected a query or mutation without middleware",
		errors: []
	}));
	return encodeUnknownEffect(op.variables)(input).pipe(mapError$2((cause) => new GraphQLSchemaError({
		stage: "variables",
		cause
	})), flatMap$3((encoded) => try_$1({
		try: () => {
			if (!isVariablesMap(encoded)) throw new TypeError();
			const wire = JSON.parse(JSON.stringify({ variables: encoded }));
			if (!isVariablesMap(wire.variables)) throw new TypeError();
			return wire.variables;
		},
		catch: () => new GitHubGraphQLError({
			stage: "variables",
			message: "Expected a serializable GraphQL variables map",
			errors: []
		})
	})), flatMap$3((variables) => {
		return execute$1(op.document, op.result, variables, op.name).pipe(catchTag("SchemaError", (cause) => fail$2(new GraphQLSchemaError({
			stage: "response",
			cause
		}))));
	}));
}
function isVariablesMap(value) {
	if (!value || typeof value !== "object" || Array.isArray(value)) return false;
	const prototype = Object.getPrototypeOf(value);
	return prototype === null || typeof prototype === "object" && Object.getPrototypeOf(prototype) === null;
}
function isDocumentCall(args) {
	return typeof args[0] === "string";
}
const execute$1 = fn("GitHub.graphql")(function* (document, resultSchema, variables = {}, operationName) {
	const response = yield* (yield* GitHub).raw("POST /graphql", { data: {
		query: document,
		variables,
		operationName
	} });
	const envelope = yield* decodeEnvelope(response.data);
	if (envelope.errors?.length || !Object.hasOwn(envelope, "data")) return yield* new GitHubGraphQLError({
		message: envelope.errors?.[0]?.message ?? "Missing GraphQL response data",
		errors: envelope.errors ?? [],
		partialData: envelope.data
	});
	return yield* decodeUnknownEffect$1(resultSchema)(envelope.data);
});
Struct({
	hasNextPage: Boolean,
	endCursor: NullOr(String$1)
});
Struct({
	hasPreviousPage: Boolean,
	startCursor: NullOr(String$1)
});
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/webcrypto.js
/**
* Shared WebCrypto runtime access helper.
*
* @module
*/
/** Return the global `Crypto` object. Throws when WebCrypto is unavailable. */
function getCrypto() {
	let e = globalThis.crypto;
	if (e?.subtle === void 0) throw Error("WebCrypto subtle API is required");
	return e;
}
/** Read a key's bound hash without assuming the runtime supplies RSA metadata. */
function keyHashName(e) {
	if ("hash" in e && typeof e.hash == "object" && e.hash !== null && "name" in e.hash && typeof e.hash.name == "string") return e.hash.name;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/result/result.js
/** Wraps a value in a success result (`{ ok: true, value }`). */
function successResult(e) {
	return {
		ok: !0,
		value: e
	};
}
/** Module-private brand so {@link isResultError} cannot be fooled by look-alike objects. */
const e$4 = Symbol("micro509.ResultError");
/** Builds a {@link ResultError}: a branded `Error` (no class) carrying the structured failure. */
function makeResultError(t) {
	return Object.assign(/* @__PURE__ */ Error(`${t.code}: ${t.message}`), {
		name: "ResultError",
		code: t.code,
		error: t,
		[e$4]: !0
	});
}
/** Type guard: was {@linkcode value} thrown by {@link unwrap}? Narrows to {@link ResultError}. */
function isResultError(t) {
	return t instanceof Error && e$4 in t;
}
/** JS error types that signal a programmer bug / broken invariant rather than malformed input. */
const t$3 = [
	TypeError,
	RangeError,
	ReferenceError,
	SyntaxError
];
/**
* Rethrows {@link error} if it is an invariant/programmer error ({@link TypeError}, {@link RangeError},
* {@link ReferenceError}, {@link SyntaxError}); otherwise returns.
*
* Boundary wrappers that turn an expected failure into a `Result` should call this first, so a genuine crash
* is never masked as a clean parse/decode failure.
*/
function rethrowIfInvariant(e) {
	if (t$3.some((t) => e instanceof t)) throw e;
}
/** Constructs a {@link Micro509Error} payload. */
function micro509Error(e, t, n) {
	return {
		code: e,
		message: t,
		...n === void 0 ? {} : { details: n }
	};
}
/**
* Throws a {@link ResultError} carrying a typed {@link Micro509Error}.
*
* The direct-throw counterpart to {@link unwrap}, for builders that reject
* invalid construction input. Callers branch on `error.code` via
* {@link isResultError} instead of matching message strings.
*/
function throwMicro509Error(e, t, n) {
	throw makeResultError(micro509Error(e, t, n));
}
/** Wraps a {@link Micro509Error} in a flattened {@link ErrorResult}. */
function errorResult(e) {
	return {
		ok: !1,
		error: e,
		code: e.code,
		message: e.message,
		...e.details === void 0 ? {} : { details: e.details }
	};
}
/**
* Builds a flattened failure result in one step.
*
* Single source of truth for the `{ ok: false, error, code, message }` shape:
* modules should construct failures with this instead of hand-rolling the
* object literal. The `error` payload carries the redundant `ok: false`
* discriminant so it matches the per-operation `*Failure` interfaces
* (`interface XFailure extends Micro509Error<…> { ok: false }`).
*/
function failureResult(e, t, n) {
	return errorResult({
		ok: !1,
		...micro509Error(e, t, n)
	});
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/crypto/bytes.js
/** Byte operations that need no certificate or token codecs. @module */
/** Preserve view boundaries and copy only when WebCrypto cannot accept a shared buffer. */
function cryptoBytes(e) {
	return e.buffer instanceof ArrayBuffer ? new Uint8Array(e.buffer, e.byteOffset, e.byteLength) : new Uint8Array(e);
}
/** Compute the 32-byte SHA-256 digest of exactly the supplied bytes with WebCrypto. */
async function sha256(t) {
	return new Uint8Array(await getCrypto().subtle.digest("SHA-256", cryptoBytes(t)));
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/decode-refusal.js
/** The limit code alone, for boundaries whose input carries no text. */
const i$2 = ["limit_exceeded"];
/** Throws a {@link ResultError} carrying a decode refusal. */
function throwDecodeRefusal(e, t) {
	return throwMicro509Error(e, t);
}
/** The refusal `error` carries when its code is one of `codes`. */
function decodeRefusalOf(e, t) {
	if (!isResultError(e)) return;
	let r = t.find((t) => t === e.code);
	return r === void 0 ? void 0 : {
		code: r,
		message: e.error.message
	};
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/der.js
/**
* Produces the DER length octets for a given byte count.
*
* Values < 128 use the short form (one octet);
* larger values use the long form (leading octet encodes the number of subsequent length bytes).
*/
function encodeLength(e) {
	if (assertNonNegativeSafeInteger(e, "DER length"), e < 128) return Uint8Array.of(e);
	let t = encodeBase256(e);
	return Uint8Array.of(128 | t.length, ...t);
}
/** Total encoded size without copying the parts. */
function byteLength(e) {
	return e.reduce((e, t) => e + t.length, 0);
}
/** Concatenates multiple byte arrays into a single {@linkcode Uint8Array}. */
function concatBytes(e) {
	let t = new Uint8Array(byteLength(e)), n = 0;
	for (let r of e) t.set(r, n), n += r.length;
	return t;
}
/**
* Builds a complete DER TLV (tag-length-value) element:
*
* - one tag octet,
* - the DER-encoded length, then
* - the raw value bytes.
*/
function tlv(e, t) {
	return assertSingleOctetDerTag(e), concatBytes([
		Uint8Array.of(e),
		encodeLength(t.length),
		t
	]);
}
/** Wraps concatenated children in a SEQUENCE (tag `0x30`). */
function sequence(e) {
	return tlv(48, concatBytes(e));
}
/**
* Wraps a value in an explicit context-specific constructed tag (`0xa0 + tag`).
*
* Used for optional SEQUENCE fields tagged with `[tag] EXPLICIT`.
*/
function explicitContext(e, t) {
	return assertContextSpecificTagNumber(e), tlv(160 + e, t);
}
/**
* Encodes raw big-endian bytes as a DER INTEGER (tag `0x02`).
*
* Strips leading zero bytes for minimal encoding and prepends a zero byte when the high bit is set
* to keep the value non-negative.
*/
function integer(e) {
	if (e.length === 0) return tlv(2, Uint8Array.of(0));
	let t = 0;
	for (; t < e.length - 1 && e[t] === 0;) t += 1;
	let n = e.slice(t);
	return (n[0] ?? 0) >= 128 ? tlv(2, concatBytes([Uint8Array.of(0), n])) : tlv(2, n);
}
/**
* Encodes a non-negative JavaScript `number` as a DER INTEGER.
*
* @throws if the value is not a non-negative safe integer.
*/
function integerFromNumber(e) {
	if (!Number.isSafeInteger(e) || e < 0) throw Error("INTEGER must be a non-negative safe integer");
	return integer(e === 0 ? Uint8Array.of(0) : Uint8Array.from(encodeBase256(e)));
}
/** Produces a DER NULL element (tag `0x05`, zero-length value). */
function nullValue() {
	return tlv(5, /* @__PURE__ */ new Uint8Array());
}
/** Wraps raw bytes in an OCTET STRING element (tag `0x04`). */
function octetString(e) {
	return tlv(4, e);
}
const n$2 = 1n << BigInt(448), r$2 = n$2.toString().length;
function parseOidArc(e) {
	if (!/^\d+$/.test(e)) throw Error(`Invalid OID segment: ${e}`);
	let t = e.replace(/^0+/, "");
	return t.length > r$2 && throwOidLimit(), BigInt(t.length === 0 ? "0" : t);
}
function throwOidLimit() {
	return throwDecodeRefusal("limit_exceeded", "OID sub-identifier exceeds 64 octets");
}
/** Encode a non-negative integer as a base-128 sub-identifier ({@linkcode https://www.itu.int/rec/T-REC-X.690-202102-I/en | X.690 §8.19.2}). */
function encodeBase128(e) {
	e >= n$2 && throwOidLimit();
	let t = [Number(e & 127n)];
	for (let n = e >> 7n; n > 0n; n >>= 7n) t.push(128 | Number(n & 127n));
	return t.reverse();
}
/**
* Encodes a dotted-decimal OID string as a DER OBJECT IDENTIFIER (tag `0x06`).
*
* Validates arc constraints per X.660 §7.6: the root arc must be 0–2, and under
* roots 0 and 1 the second arc must be 0–39. X.690 §8.19.4 defines the `(X*40)+Y`
* packing of the first two arcs into one subidentifier.\
* Sub-identifiers are encoded with base-128 continuation.
*/
function objectIdentifier(e) {
	let t = e.split(".").map(parseOidArc);
	if (t.length < 2) throw Error(`Invalid OID: ${e}`);
	let [n, r, ...i] = t;
	if (n === void 0 || r === void 0) throw Error(`Invalid OID: ${e}`);
	if (n !== 0n && n !== 1n && n !== 2n) throw Error(`Invalid OID first arc: ${n}`);
	if ((n === 0n || n === 1n) && r >= 40n) throw Error(`Invalid OID second arc: ${r} (must be < 40 when first arc is ${n})`);
	let a = encodeBase128(n * 40n + r);
	for (let e of i) a.push(...encodeBase128(e));
	return tlv(6, Uint8Array.from(a));
}
/** Encodes a non-negative integer as big-endian base-256 octets. */
function encodeBase256(e) {
	assertNonNegativeSafeInteger(e, "DER integer");
	let t = [], n = e;
	for (; n > 0;) t.unshift(n & 255), n = Math.floor(n / 256);
	return t;
}
/**
* Reads the identifier octets at {@linkcode offset} by X.690 §8.1.2, which BER
* and DER share.
*
* @throws on truncated identifier octets, a high-tag-number form with a leading
* zero group or a tag number below 31, and `limit_exceeded` on a tag number
* above {@linkcode Number.MAX_SAFE_INTEGER}.
*/
function readIdentifier(t, n) {
	let r = t[n];
	if (r === void 0) throw Error("Unexpected end of identifier octets");
	if ((r & 31) != 31) return {
		tag: r,
		tagNumber: r & 31,
		length: 1
	};
	if (t[n + 1] === 128) throw Error("High-tag-number form must not open with a zero group");
	let i = n + 1;
	for (; (t[i] ?? 0) & 128;) i += 1;
	if (t[i] === void 0) throw Error("Unexpected end of identifier octets");
	let a = 0;
	for (let r = n + 1; r <= i; r += 1) {
		let n = (t[r] ?? 0) & 127;
		a > (2 ** 53 - 1 - n) / 128 && throwDecodeRefusal("limit_exceeded", "Tag number exceeds Number.MAX_SAFE_INTEGER"), a = a * 128 + n;
	}
	if (a < 31) throw Error("Tag numbers below 31 must use the low-tag-number form");
	return {
		tag: r,
		tagNumber: a,
		length: i - n + 1
	};
}
/**
* Reads one TLV element from {@linkcode bytes} starting at {@linkcode offset}.
*
* Parses the identifier octets, decodes the DER length octets, and slices out the value bytes.
*
* @throws on truncated input, malformed identifier octets, indefinite lengths, and non-minimal length encodings.
* @param offset Byte position of the leading identifier octet. Defaults to 0.
*/
function readElement(e, t = 0) {
	return decodeElement(e, t, "copy");
}
function decodeElement(e, t, n) {
	if (e[t] === void 0) throw Error("Unexpected end of DER input");
	let r = readIdentifier(e, t), i = t + r.length, a = e[i];
	if (a === void 0) throw Error("Unexpected end of DER input");
	let { lengthOctets: o, length: s } = readDerLength(e, i, a), c = r.length + o, l = t + c, u = l + s;
	if (u > e.length) throw Error("DER element exceeds input length");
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
/** Decodes and validates the definite-length field of a DER element. */
function readDerLength(e, t, n) {
	if (!(n & 128)) return {
		lengthOctets: 1,
		length: n
	};
	let r = n & 127;
	if (r === 0) throw Error("Indefinite lengths are not supported");
	let i = e[t + 1];
	if (i === void 0) throw Error("Unexpected end of DER input");
	if (i === 0) throw Error("Non-minimal DER length encoding");
	let a = readLongFormDerLength(e, t, r);
	if (a < 128) throw Error("Non-minimal DER length encoding");
	return {
		lengthOctets: 1 + r,
		length: a
	};
}
function readLongFormDerLength(e, t, n) {
	let r = 0;
	for (let i = 0; i < n; i += 1) {
		let n = e[t + 1 + i];
		if (n === void 0) throw Error("Unexpected end of DER input");
		if (r > Math.floor((2 ** 53 - 1 - n) / 256)) throw Error("DER length exceeds safe integer range");
		r = r * 256 + n;
	}
	return r;
}
/**
* Walks the full DER tree rooted in {@linkcode bytes}.
*
* Constructed tags with content that cannot be parsed as valid children are tolerated when listed in {@linkcode options | allowOpaqueConstructedTags}.
*
* @throws if nesting exceeds {@linkcode maxDepth}.
*/
function assertDerMaxDepth(e, t = 64, n) {
	walkDerTree(e, t, n, () => void 0);
}
/**
* Walks the full DER tree rooted in {@linkcode bytes}, calling {@linkcode visit}
* on each element before reading its children.
*
* Values passed to the visitor are borrowed views. Do not retain or mutate them.
* @throws if the tree is malformed or nests beyond {@linkcode maxDepth}.
*/
function walkDerTree(t, n, r, i) {
	if (!Number.isSafeInteger(n) || n < 1) throw Error("DER max depth must be a positive safe integer");
	let a = decodeElement(t, 0, "view");
	if (a.end !== t.length) throw Error("Trailing data after DER element");
	let o = [{
		element: a,
		depth: 1
	}];
	for (; o.length > 0;) {
		let a = o.pop();
		a !== void 0 && (a.depth > n && throwDecodeRefusal("limit_exceeded", `DER exceeds max depth of ${n}`), i(a.element), a.element.tag & 32 && pushDerChildren(t, a, o, r));
	}
}
function pushDerChildren(e, t, n, r) {
	let i = t.element.start, a = !1;
	for (; i < t.element.end;) {
		let o = readDerChildOrOpaque(e, t.element, i, r);
		if (o === void 0) {
			a = !0, i = t.element.end;
			break;
		}
		n.push({
			element: o,
			depth: t.depth + 1
		}), i = o.end;
	}
	if (!a && i !== t.element.end) throw Error("Malformed DER container");
}
function readDerChildOrOpaque(e, t, n, r) {
	let i;
	try {
		i = decodeElement(e, n, "view");
	} catch (e) {
		if (canTreatAsOpaqueLeaf(t, n, r)) return;
		throw e;
	}
	if (i.end <= t.end) return i;
	if (!canTreatAsOpaqueLeaf(t, n, r)) throw Error("DER child exceeds parent length");
}
/**
* Reads the single top-level TLV element from {@linkcode bytes}.
*
* Optionally validates nesting depth.
*
* @throws if there is trailing data after the element.
*/
function readRootElement(e, t) {
	assertDerMaxDepth(e, t?.maxDepth ?? 64, t);
	let n = readElement(e, 0);
	if (n.end !== e.length) throw Error("Trailing data after DER element");
	return n;
}
/**
* Reads a DER-encoded SEQUENCE from {@linkcode bytes} and returns its direct children.
*
* @throws if the root element is not a SEQUENCE or if child boundaries are inconsistent.
*/
function readSequenceChildren(e, t) {
	let n = readRootElement(e, t);
	if (n.tag !== 48) throw Error("Expected SEQUENCE");
	let r = [], i = n.start;
	for (; i < n.end;) {
		let t = readElement(e, i);
		if (t.end > n.end) throw Error("DER child exceeds parent length");
		r.push(t), i = t.end;
	}
	if (i !== n.end) throw Error("Malformed DER sequence");
	return r;
}
/** @throws if {@linkcode value} is not a non-negative safe integer. */
function assertNonNegativeSafeInteger(e, t) {
	if (!Number.isSafeInteger(e) || e < 0) throw Error(`${t} must be a non-negative safe integer`);
}
function assertSingleOctetDerTag(e) {
	if (!Number.isSafeInteger(e) || e < 0 || e > 255) throw RangeError("DER tag octet must be between 0 and 255");
	if ((e & 31) == 31) throw Error("High-tag-number DER tags are not supported");
}
function assertContextSpecificTagNumber(e) {
	if (!Number.isSafeInteger(e) || e < 0 || e >= 31) throw RangeError("Context-specific tag number must be between 0 and 30");
}
/**
* @returns `true` when a constructed element's content should be treated as an opaque leaf (not recursed into)
* because its tag appears in the {@linkcode options | allowOpaqueConstructedTags} list and the offset is at the element start.
*/
function canTreatAsOpaqueLeaf(e, t, n) {
	return t === e.start && n?.allowOpaqueConstructedTags?.includes(e.tag) === !0;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/ecdsa.js
/**
* ECDSA signature encoding conversion between ASN.1 DER (r, s INTEGER) and the
* fixed-width raw format used by WebCrypto.
*
* @module
*/
/** Convert a DER-encoded ECDSA signature (SEQUENCE of two INTEGERs) to fixed-width raw `r || s`. */
function derEcdsaSignatureToRaw(e, n) {
	let r = readSequenceChildren(e), i = r[0], a = r[1];
	if (i === void 0 || a === void 0 || r.length !== 2) throw Error("Malformed ECDSA DER signature");
	if (i.tag !== 2 || a.tag !== 2) throw Error("ECDSA DER signature must contain two INTEGERs");
	return concatFixedWidth(derIntegerMagnitude(i.value), derIntegerMagnitude(a.value), n);
}
/** Convert a fixed-width raw `r || s` ECDSA signature to DER-encoded SEQUENCE of two INTEGERs. */
function rawEcdsaSignatureToDer(t, r) {
	if (t.length !== r * 2) throw Error("Unexpected ECDSA raw signature length");
	return sequence([integer(t.slice(0, r)), integer(t.slice(r))]);
}
/**
* Normalize a WebCrypto ECDSA signature to DER.
*
* Spec-compliant WebCrypto always returns fixed-width raw `r || s`
* (exactly `rawSignatureBytes` long), which needs conversion. Detection is
* by length, never by sniffing the first byte: a raw signature whose `r`
* happens to start with `0x30` (1-in-256 per signature) is
* indistinguishable from DER by tag, and embedding it unconverted produces
* a certificate/CRL that OpenSSL rejects with a signature failure.
*/
function ecdsaSignatureToDer(e, t) {
	return e.length === t ? rawEcdsaSignatureToDer(e, t / 2) : e;
}
/** Left-pad and concatenate `r` and `s` into a fixed-width `partLength * 2` byte buffer. */
function concatFixedWidth(e, t, n) {
	if (e.length > n || t.length > n) throw Error("ECDSA signature integer too large");
	let r = new Uint8Array(n * 2);
	return r.set(e, n - e.length), r.set(t, r.length - t.length), r;
}
/** Validate a non-negative DER INTEGER and return its unsigned magnitude. */
function derIntegerMagnitude(e) {
	let t = e[0];
	if (t === void 0) throw Error("ECDSA DER signature INTEGER must not be empty");
	if (t & 128) throw Error("ECDSA DER signature INTEGER must be non-negative");
	if (t === 0 && e.length > 1) {
		let t = e[1];
		if (t === void 0 || !(t & 128)) throw Error("ECDSA DER signature INTEGER must use minimal encoding");
		return e.slice(1);
	}
	return e;
}
new TextDecoder("utf-8", {
	fatal: !0,
	ignoreBOM: !0
});
/**
* Decodes a DER-encoded OBJECT IDENTIFIER value into its dotted-decimal string form.
*
* @example "1.2.840.113549.1.1.1"
* @throws on empty input, truncated multi-byte sub-identifiers, or incomplete continuation octets,
* and `limit_exceeded` for a sub-identifier encoded in more than
* {@linkcode MAX_OID_SUBIDENTIFIER_OCTETS} octets.
*/
function decodeObjectIdentifier(e) {
	if (e.length === 0) throw Error("OID is empty");
	let t = decodeOidSubidentifier(e, 0), n = t.nextOffset, r = t.value, i = r < 40n ? [0n, r] : r < 80n ? [1n, r - 40n] : [2n, r - 80n];
	for (; n < e.length;) {
		let t = decodeOidSubidentifier(e, n);
		i.push(t.value), n = t.nextOffset;
	}
	return i.join(".");
}
/**
* Asserts that a value is not `undefined`, returning it narrowed.\
* Used to enforce the presence of mandatory ASN.1 fields during parsing.
*
* @param label Human-readable field name included in the error message on failure.
*/
function requireElement(e, t) {
	if (e === void 0) throw Error(`Missing ${t}`);
	return e;
}
function decodeOidSubidentifier(e, t) {
	let n = e[t];
	if (n === void 0) throw Error("Malformed OID");
	if (n === 128) throw Error("Malformed OID: non-minimal base-128 encoding");
	let r = findOidSubidentifierEnd(e, t), i = 0n;
	for (let n = t; n <= r; n += 1) i = i << 7n | BigInt((e[n] ?? 0) & 127);
	return {
		value: i,
		nextOffset: r + 1
	};
}
/** The offset of the sub-identifier's last octet, checked before any of it is accumulated. */
function findOidSubidentifierEnd(e, t) {
	for (let r = t; r < e.length; r += 1) {
		if (!((e[r] ?? 0) & 128)) return r;
		r - t + 1 >= 64 && r + 1 < e.length && throwDecodeRefusal("limit_exceeded", "OID sub-identifier exceeds 64 octets");
	}
	throw Error("Malformed OID: incomplete continuation");
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/oids.js
/**
* Centralized ASN.1 object identifier registry referenced by create, parse,
* verify, and container modules.
*
* All OIDs are dotted-decimal string constants keyed by their common short name.
*
* @module
*/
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
	if (t.oids !== void 0) for (let [n, i] of Object.entries(t.oids)) {
		let t = joinOidPrefix(r, i);
		if (hasOidName(e, n)) {
			let r = e[n];
			throw TypeError(`Duplicate OID name "${n}" at ${t}; already assigned to ${r}`);
		}
		e[n] = t;
	}
	t.children !== void 0 && addOidTree(e, t.children, r);
}
function addOidTree(e, t, n) {
	for (let r of Object.values(t)) addOidNode(e, r, n);
}
function addOidDocument(e, t) {
	for (let n of Object.values(t)) isOidNode(n) && addOidNode(e, n, "");
}
function collectOidNamesFromNode(e, t) {
	if (t.oids !== void 0) for (let n of Object.keys(t.oids)) e.add(n);
	if (t.children !== void 0) for (let n of Object.values(t.children)) collectOidNamesFromNode(e, n);
}
function collectOidNamesFromDocument(e) {
	let t = /* @__PURE__ */ new Set();
	for (let n of Object.values(e)) isOidNode(n) && collectOidNamesFromNode(t, n);
	return [...t];
}
function isOidRegistry(e, t) {
	for (let n of t) if (!hasOidName(e, n)) return !1;
	return !0;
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
/**
* Dotted-decimal OID constants.
*
* Includes:
* - EKU purposes,
* - PKCS algorithms,
* - PKIX access methods,
* - X.500 attributes,
* - X.509v3 extensions, and
* - hash algorithms.
*/
const t$2 = flattenOidTree({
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
});
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/digests.js
/** SHA digest sizes and identifiers. Callers select the profiles their protocol admits. @module */
const t$1 = {
	"SHA-1": 20,
	"SHA-256": 32,
	"SHA-384": 48,
	"SHA-512": 64
};
function digest(e, n, r, i) {
	return {
		name: e,
		oid: n,
		bytes: t$1[e],
		blockBytes: r,
		hmac: `HMAC-${e}`,
		hmacOid: i
	};
}
const n$1 = {
	"SHA-256": {
		...digest("SHA-256", t$2.sha256, 64, t$2.hmacWithSHA256),
		rsaOid: t$2.sha256WithRSAEncryption,
		ecdsaOid: t$2.ecdsaWithSHA256
	},
	"SHA-384": {
		...digest("SHA-384", t$2.sha384, 128, t$2.hmacWithSHA384),
		rsaOid: t$2.sha384WithRSAEncryption,
		ecdsaOid: t$2.ecdsaWithSHA384
	},
	"SHA-512": {
		...digest("SHA-512", t$2.sha512, 128, t$2.hmacWithSHA512),
		rsaOid: t$2.sha512WithRSAEncryption,
		ecdsaOid: t$2.ecdsaWithSHA512
	}
}, r$1 = {
	"SHA-1": digest("SHA-1", t$2.sha1, 64, t$2.hmacWithSHA1),
	...n$1
};
Object.values(r$1);
const a = Object.values(n$1);
/** Look up only the SHA-2 hashes with signature profiles. */
function sha2ByName(e) {
	return a.find((t) => t.name === e);
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/prime-ec.js
/** Prime-field curve parameters and membership checks for public affine coordinates. @module */
/** Shared parameters, including those used to decompress SSH public points. */
const r = {
	"P-256": {
		name: "P-256",
		oid: t$2.prime256v1,
		size: 32,
		signingDigest: r$1["SHA-256"],
		prime: 2n ** 256n - 2n ** 224n + 2n ** 192n + 2n ** 96n - 1n,
		b: 41058363725152142129326129780047268409114441015993725554835256314039467401291n
	},
	"P-384": {
		name: "P-384",
		oid: t$2.secp384r1,
		size: 48,
		signingDigest: r$1["SHA-384"],
		prime: 2n ** 384n - 2n ** 128n - 2n ** 96n + 2n ** 32n - 1n,
		b: 27580193559959705877849011840389048093056905856361568521428707301988689241309860865136260764883745107765439761230575n
	},
	"P-521": {
		name: "P-521",
		oid: t$2.secp521r1,
		size: 66,
		signingDigest: r$1["SHA-512"],
		prime: 2n ** 521n - 1n,
		b: 1093849038073734274511112390766805569936207598951683748994586394495953116150735016013708737573759623248592132296706313309438452531591012912142327488478985984n
	}
}, i = Object.values(r);
/** Resolve an exact WebCrypto named curve or JWK crv value. */
function primeEcByName(e) {
	return i.find((t) => t.name === e);
}
/** Resolve named-curve parameters from an EC AlgorithmIdentifier. */
function primeEcByOid(e) {
	return i.find((t) => t.oid === e);
}
/** The raw signature concatenates two fixed-width integers. */
function ecdsaSignatureBytes(e) {
	return 2 * e.size;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/rsa.js
/** RSA key properties shared across key formats and protocols. @module */
const e$2 = {
	"pkcs1-v1_5": "RSASSA-PKCS1-v1_5",
	pss: "RSA-PSS",
	oaep: "RSA-OAEP"
};
/** Checks the observable RSA exponent constraints in RFC 8017 section 3.1. */
function validRsaPublicExponent(e, t) {
	let n = e.findIndex((e) => e !== 0), r = e[e.length - 1] ?? 0;
	if (n < 0 || !(r & 1)) return !1;
	let i = e.length - n;
	if (i === 1 && r < 3) return !1;
	if (t === void 0) return !0;
	if (i !== t.length) return i < t.length;
	for (let r = 0; r < i; r++) {
		let i = e[n + r] ?? 0, a = t[r] ?? 0;
		if (i !== a) return i < a;
	}
	return !1;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/rsa-pss.js
/**
* RSA-PSS `AlgorithmIdentifier` parameter parsing, validation, and encoding.
*
* Only the three hash-matched profiles (SHA-256/384/512 with MGF1 and matching salt
* length) are accepted; SHA-1 defaults and mismatched MGF hashes are rejected.
*
* @module
*/
function requirePssDigest(e) {
	let t = sha2ByName(e);
	if (t === void 0) throw Error(`Unhandled RsaPssHash: ${String(e)}`);
	return t;
}
function pssProfile(e) {
	return {
		hash: e,
		mgfHash: e,
		saltLength: r$1[e].bytes,
		trailerField: 1
	};
}
const g = {
	"SHA-256": pssProfile("SHA-256"),
	"SHA-384": pssProfile("SHA-384"),
	"SHA-512": pssProfile("SHA-512")
};
/** Return the canonical {@linkcode RsaPssParameters} profile for a given hash algorithm. */
function rsaPssParametersForHash(e) {
	return { ...g[requirePssDigest(e).name] };
}
/** DER-encode an {@linkcode RsaPssParameters} profile as an ASN.1 RSASSA-PSS-params SEQUENCE. */
function encodeRsaPssParameters(e) {
	let t = requirePssDigest(e.hash).oid;
	return sequence([
		explicitContext(0, encodeHashAlgorithmIdentifier(t)),
		explicitContext(1, sequence([objectIdentifier(t$2.mgf1), encodeHashAlgorithmIdentifier(t)])),
		explicitContext(2, integerFromNumber(e.saltLength)),
		...e.trailerField === 1 ? [] : [explicitContext(3, integerFromNumber(e.trailerField))]
	]);
}
/** DER-encode a hash AlgorithmIdentifier as `SEQUENCE { OID, NULL }`. */
function encodeHashAlgorithmIdentifier(e) {
	return sequence([objectIdentifier(e), nullValue()]);
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/safe-curves.js
/** RFC 8410 curve identifiers. Recognition does not imply WebCrypto support. @module */
/** Ed25519 uses the same identifier for keys and signatures. */
const t = {
	name: "Ed25519",
	oid: t$2.ed25519,
	family: "edwards",
	keyBytes: 32
}, n = [
	t,
	{
		name: "Ed448",
		oid: t$2.ed448,
		family: "edwards"
	},
	{
		name: "X25519",
		oid: t$2.x25519,
		family: "montgomery"
	},
	{
		name: "X448",
		oid: t$2.x448,
		family: "montgomery"
	}
];
/** Resolve a canonical public or private key algorithm OID. */
function safeCurveByOid(e) {
	return n.find((t) => t.oid === e);
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/signing.js
/**
* Signing helpers that map WebCrypto keys and signature profiles to on-wire
* `AlgorithmIdentifier` values. Used by certificate and CSR builders.
*
* @module
*/
/** Resolve a private key and optional profile into a {@linkcode SignatureAlgorithmIdentifier}. */
function getSignatureAlgorithm(t$4, n = {}) {
	let r = t$4.algorithm;
	if (n.kind === "rsa-pss") return getRsaPssSignatureAlgorithm(t$4, n.saltLength);
	if (r.name === e$2["pkcs1-v1_5"]) {
		let t = rsaSigningDigest(r, "RSA");
		return {
			algorithmOid: t.rsaOid,
			hash: t.name,
			parameters: nullValue(),
			signParams: { name: e$2["pkcs1-v1_5"] }
		};
	}
	if (r.name === e$2.pss) throw Error("RSA-PSS signing requires an explicit signature profile");
	if (r.name === "ECDSA") {
		if (!("namedCurve" in r)) throw Error("ECDSA key is missing namedCurve metadata");
		let e = primeEcByName(r.namedCurve);
		if (e === void 0) throw Error(`Unsupported curve: ${String(r.namedCurve)}`);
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
	if (r.name === t.name) return {
		algorithmOid: t.oid,
		signParams: { name: t.name }
	};
	throw Error(`Unsupported signing key algorithm: ${r.name}`);
}
/** Build an RSA-PSS {@linkcode SignatureAlgorithmIdentifier} from an RSA-PSS private key. */
function getRsaPssSignatureAlgorithm(e, t) {
	let n = e.algorithm;
	if (n.name !== e$2.pss) throw Error("RSA-PSS signature profile requires an RSA-PSS private key");
	let i = rsaSigningDigest(n, "RSA-PSS").name, a = rsaPssParametersForHash(i);
	if (t !== void 0 && t !== a.saltLength) throw Error(`Unsupported RSA-PSS saltLength ${t} for ${i}; expected ${a.saltLength}`);
	return {
		algorithmOid: t$2.rsassaPss,
		hash: i,
		parameters: encodeRsaPssParameters(a),
		signParams: {
			name: e$2.pss,
			saltLength: a.saltLength
		}
	};
}
/** Sign `data` and return a DER-encoded signature. ECDSA raw signatures are auto-converted to DER. */
async function signBytes(e, t, n) {
	let r = new Uint8Array(n), i = new Uint8Array(await getCrypto().subtle.sign(t.signParams, e, r));
	return t.ecdsaRawSignatureBytes === void 0 ? i : ecdsaSignatureToDer(i, t.ecdsaRawSignatureBytes);
}
function rsaSigningDigest(e, t) {
	let n = keyHashName(e);
	if (n === void 0) throw Error(`${t} key is missing hash metadata`);
	let r = sha2ByName(n);
	if (r === void 0) throw Error(`Unsupported RSA hash: ${n}`);
	return r;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/crypto/crypto.js
/**
* Signs `data` with a WebCrypto private key and returns the signature beside
* the resolved `AlgorithmIdentifier` material for embedding in a signed
* structure.
*
* The algorithm is inferred from the key (RSASSA-PKCS1-v1_5, ECDSA, Ed25519);
* RSA-PSS keys require an explicit `{ kind: 'rsa-pss' }` profile. ECDSA
* signatures are returned DER-encoded. Throws on unsupported key algorithms.
*/
async function signData(e, t, n) {
	let r = getSignatureAlgorithm(e, n), i = await signBytes(e, r, t);
	return r.parameters === void 0 ? {
		signature: i,
		algorithmOid: r.algorithmOid
	} : {
		signature: i,
		algorithmOid: r.algorithmOid,
		parametersDer: r.parameters
	};
}
/**
* Converts a DER `ECDSA-Sig-Value` (RFC 5480: SEQUENCE of INTEGERs r and s)
* to the fixed-width raw `r || s` encoding WebCrypto and JOSE use.
* Throws on malformed DER or integers too large for the curve.
*/
function ecdsaSignatureDerToRaw(e, t) {
	return derEcdsaSignatureToRaw(e, ecdsaPartLength(t));
}
/** Byte width of one ECDSA signature integer for the given curve. */
function ecdsaPartLength(e) {
	let t = primeEcByName(e);
	if (t === void 0) throw Error(`Unhandled EcNamedCurve: ${String(e)}`);
	return t.size;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/spki.js
/** Hash and comparison inputs omit the BIT STRING unused-bits octet and retain the original payload. */
function publicKeyPayload(e, t) {
	if (e?.tag !== 3) throw Error(t);
	return e.value.slice(1);
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/asn1/algorithm-identifier.js
/** AlgorithmIdentifier structure, independent of algorithm support and parameter policy. @module */
/** Read the fields after the enclosing protocol has applied its own framing checks. */
function decodeAlgorithmFields(e, r) {
	return {
		oid: decodeObjectIdentifier(requireElement(e[0], r).value),
		parameters: e[1]
	};
}
/** Validate a framed AlgorithmIdentifier body, retaining the caller's offsets and diagnostic label. */
function algorithmIdentifierFields(e, t) {
	if (e.length === 0 || e.length > 2) throw Error(`Malformed ${t ?? "AlgorithmIdentifier"}`);
	if (e[0]?.tag !== 6) throw Error(t === void 0 ? "AlgorithmIdentifier algorithm must use OBJECT IDENTIFIER" : `Malformed ${t}`);
	return decodeAlgorithmFields(e, "algorithm OID");
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/algorithms.js
function assertRuntimeImportKind(e, t) {
	if (e !== void 0 && e.kind !== "rsa" && e.kind !== "ecdsa" && e.kind !== "ed25519") throw Error(`Unhandled ${t ? "PrivateKeyImportInput" : "PublicKeyImportInput"} kind: ${String(e)}`);
}
/** Map a {@linkcode PublicKeyImportInput} to the WebCrypto `importKey` algorithm parameter. */
function toImportAlgorithm(e) {
	switch (e.kind) {
		case "rsa": return {
			name: rsaAlgorithmName(e.scheme),
			hash: e.hash ?? "SHA-256"
		};
		case "ecdsa": return {
			name: "ECDSA",
			namedCurve: e.curve
		};
		case "ed25519": return { name: t.name };
		default: throw Error(`Unhandled PublicKeyImportInput kind: ${String(e)}`);
	}
}
function curveToOid(e) {
	let t = primeEcByName(e);
	if (t === void 0) throw Error(`Unsupported EC curve: ${e}`);
	return t.oid;
}
function rsaAlgorithmName(e) {
	return e === "pss" || e === "oaep" ? e$2[e] : e$2["pkcs1-v1_5"];
}
/** `true` when the algorithm input selects RSA-OAEP, whose keys carry encrypt/decrypt usages. */
function isRsaOaepInput(e) {
	return e.kind === "rsa" && e.scheme === "oaep";
}
/** Key usages for an imported private key: `sign`, or `decrypt` for RSA-OAEP. */
function privateKeyUsages(e) {
	return isRsaOaepInput(e) ? ["decrypt"] : ["sign"];
}
function keyAlgorithmMetadata({ oid: t, parameters: n }) {
	return {
		algorithmOid: t,
		...n === void 0 ? {} : { parametersTag: n.tag },
		...n?.tag === 6 ? { parametersOid: decodeObjectIdentifier(n.value) } : {}
	};
}
/**
* Derive the import algorithm from a key envelope's own AlgorithmIdentifier
* (SPKI `algorithm` or PKCS#8 `privateKeyAlgorithm` — both share the shape).
*
* RSA keys default to the `pkcs1-v1_5`/`SHA-256` import parameters (a plain
* `rsaEncryption` AlgorithmIdentifier does not encode padding scheme or hash);
* EC keys carry their curve in the DER; Ed25519 is fully determined by its OID.
*/
function inferKeyImportInput(e) {
	switch (e.algorithmOid) {
		case t$2.rsaEncryption:
			if (e.parametersTag === void 0 || e.parametersTag === 5) return { kind: "rsa" };
			break;
		case t$2.ecPublicKey: {
			let t = e.parametersTag === 6 && e.parametersOid !== void 0 ? primeEcByOid(e.parametersOid)?.name : void 0;
			if (t !== void 0) return {
				kind: "ecdsa",
				curve: t
			};
			break;
		}
		case t.oid: if (e.parametersTag === void 0) return { kind: "ed25519" };
	}
	throw Error("Unsupported algorithm");
}
/**
* SPKI and PKCS#8 carry the same algorithm information. An explicit RSA
* descriptor also selects padding and hash, which rsaEncryption leaves open.
*/
function resolveKeyImportInput(e, n, r) {
	if (n === void 0) return inferKeyImportInput(e);
	let i = r === "spki" ? "SubjectPublicKeyInfo" : "PKCS#8 private key";
	switch (n.kind) {
		case "rsa":
			if (e.algorithmOid === t$2.rsaEncryption && (e.parametersTag === void 0 || e.parametersTag === 5)) return n;
			break;
		case "ecdsa":
			if (e.algorithmOid === t$2.ecPublicKey && e.parametersTag === 6 && e.parametersOid === curveToOid(n.curve)) return n;
			break;
		case "ed25519":
			if (e.algorithmOid === t.oid && e.parametersTag === void 0) return n;
			break;
		default: throw Error(`Unhandled ${r === "spki" ? "PublicKeyImportInput" : "PrivateKeyImportInput"} kind: ${String(n)}`);
	}
	throw Error(`${i} algorithm does not match requested import algorithm`);
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/import.js
/** Structured key import diagnostics and error boundaries. @module */
const s$1 = [
	"container",
	"pem",
	"base64",
	"asn1",
	"algorithm",
	"backend"
], c$1 = [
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
	if (!isResultError(e)) return;
	let t = e.error.details;
	if (typeof t != "object" || !t || !("stage" in t) || !("reason" in t)) return;
	let n = s$1.find((e) => e === t.stage), i = c$1.find((e) => e === t.reason), a = "container" in t ? [
		"pkcs8",
		"pkcs1",
		"sec1",
		"spki",
		"jwk"
	].find((e) => e === t.container) : void 0;
	return n === void 0 || i === void 0 ? void 0 : {
		stage: n,
		reason: i,
		...a === void 0 ? {} : { container: a }
	};
}
function throwImportFailure(e, t, n, r = "malformed") {
	return throwMicro509Error(r, `Key import refused at ${t}: ${n}`, {
		stage: t,
		reason: n,
		...e === void 0 ? {} : { container: e }
	});
}
function refuseImportStage(n, a, o, s) {
	rethrowIfInvariant(n);
	let c = importDiagnostic(n);
	c !== void 0 && throwImportFailure(a, c.stage, c.reason, isResultError(n) && n.code === "limit_exceeded" ? "limit_exceeded" : "malformed"), decodeRefusalOf(n, i$2) !== void 0 && throwImportFailure(a, o, "decode_limit", "limit_exceeded"), throwImportFailure(a, o, s);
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
/** Only the native import call is inside this boundary. Web IDL key-data validation may
* throw TypeError (for example an invalid JWK key_ops enum); that is untrusted input,
* not a JavaScript invariant failure. Algorithm/usage/buffer preparation stays outside.
*/
async function importBackendStage(e, t) {
	try {
		return await t();
	} catch (t) {
		return t instanceof TypeError && throwImportFailure(e, "backend", "backend_rejected"), refuseImportStage(t, e, "backend", "backend_rejected");
	}
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/spki.js
/** DER SubjectPublicKeyInfo import and export. @module */
/**
* Export a public key as DER-encoded SubjectPublicKeyInfo.
*
* @see {@linkcode importSpkiDer} for the inverse operation
* @see {@linkcode exportSpkiPem} for PEM output
*/
async function exportSpkiDer(e) {
	return new Uint8Array(await getCrypto().subtle.exportKey("spki", e));
}
// node_modules/@kjanat/effect-octokit/dist/store-lock-16fab271.mjs
async function sha256CacheKey(identity) {
	return encode(await sha256(new TextEncoder().encode(identity)));
}
const stores = /* @__PURE__ */ new WeakMap();
function withStoreSemaphore(store, key, use) {
	return acquireUseRelease(sync$1(() => {
		let locks = stores.get(store);
		if (!locks) {
			locks = /* @__PURE__ */ new Map();
			stores.set(store, locks);
		}
		let lock = locks.get(key);
		if (!lock) {
			lock = {
				semaphore: makeUnsafe$1(1),
				users: 0
			};
			locks.set(key, lock);
		}
		lock.users++;
		return {
			locks,
			lock
		};
	}), ({ lock }) => use(lock.semaphore), ({ locks, lock }) => sync$1(() => {
		if (--lock.users === 0) locks.delete(key);
	}));
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/shared/base64url.js
/** Encodes bytes as unpadded base64url (RFC 4648 §5, RFC 7515 §2). */
function base64UrlEncode(e) {
	let t = "", n = 0;
	for (; n + 2 < e.length; n += 3) {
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
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/errors.js
/** Builds a failed result, truncating any reported `kid`. */
function joseFailure(t, n, r) {
	return failureResult(t, n, r?.kid === void 0 ? r : {
		...r,
		kid: r.kid.slice(0, 64)
	});
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jwa.js
/** JWA bindings shared by RSA JWK import and JOSE. JWS and JWE own their allowlists. @module */
const e$1 = {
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
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/crypto/ml-dsa.js
/** Fixed-width public keys and signatures for the FIPS 204 parameter sets. @module */
const e = {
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
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jws-profile.js
const c = [
	"ML-DSA-44",
	"ML-DSA-65",
	"ML-DSA-87"
];
/** Whether the exact, case-sensitive algorithm identifies an implemented ML-DSA profile. */
function isMlDsaAlgorithm(e) {
	return c.some((t) => t === e);
}
/** Every {@linkcode JwsAlgorithm}. */
const l = [
	"RS256",
	"RS384",
	"RS512",
	"ES256",
	"ES384",
	...c
], d = 2048, f = {
	ES256: {
		kind: "ec",
		curve: "P-256",
		oid: r$1["SHA-256"].ecdsaOid
	},
	ES384: {
		kind: "ec",
		curve: "P-384",
		oid: r$1["SHA-384"].ecdsaOid
	}
};
/** The exact key and signature profile for an admitted JWS algorithm. */
function jwsAlgorithmProfile(n) {
	if (isMlDsaAlgorithm(n)) return {
		kind: "akp",
		...e[n]
	};
	if (n === "ES256" || n === "ES384") return f[n];
	let { scheme: r, hash: i } = e$1[n];
	return {
		kind: "rsa",
		scheme: r,
		hash: i,
		oid: r$1[i].rsaOid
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
	if (e.type !== o || !e.usages.includes(l)) return joseFailure("key_unsuitable", `${t} needs a ${o} key with ${l} usage`);
	let u = e.algorithm;
	return c.kind === "akp" ? u.name === t ? successResult(void 0) : joseFailure("key_unsuitable", `${t} needs a matching ML-DSA key`) : c.kind === "ec" ? u.name !== "ECDSA" || !("namedCurve" in u) || u.namedCurve !== c.curve ? joseFailure("key_unsuitable", `${t} needs an ECDSA ${c.curve} key`) : successResult(void 0) : u.name !== e$2[c.scheme] || keyHashName(u) !== c.hash ? joseFailure("key_unsuitable", `${t} needs an ${e$2[c.scheme]} ${c.hash} key`) : !("modulusLength" in u) || typeof u.modulusLength != "number" || u.modulusLength < 2048 ? joseFailure("key_unsuitable", `${t} needs an RSA modulus of at least ${d} bits`) : !("publicExponent" in u) || !(u.publicExponent instanceof Uint8Array) || !validRsaPublicExponent(u.publicExponent) ? joseFailure("key_unsuitable", `${t} needs a valid odd RSA public exponent of at least 3`) : successResult(Math.ceil(u.modulusLength / 8));
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jws.js
/**
* Compact JWS (RFC 7515) parsing, signing and verification with an explicit algorithm and token
* type policy. Parsing yields an {@linkcode UnverifiedJws}; only {@linkcode verifyCompactJws}
* yields a {@linkcode VerifiedJws}.
*
* @module
*/
const b = new TextEncoder();
function assertSigningKey(e, t) {
	l.includes(e) || throwMicro509Error("unsupported_algorithm", "Unsupported JWS algorithm");
	let n = checkJwsKey(t, e, "private");
	n.ok || throwMicro509Error("incompatible_key", n.message);
}
/**
* Signs a compact JWS with an existing private `CryptoKey`.
*
* The header is `alg` followed by the optional `typ`, `kid` and `cty`. Throws a `ResultError`
* (see `isResultError`) coded {@linkcode SignJoseErrorCode} when the algorithm, key or header
* input is invalid. Native ML-DSA refusal throws `unsupported_algorithm` when unavailable or
* `signing_failed` on other signing failures.
*/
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
		t !== void 0 && (typeof t != "string" && throwMicro509Error("invalid_header", `Header "${e}" must be a string`), o[e] = t);
	}
	let s = `${base64UrlEncode(b.encode(JSON.stringify(o)))}.${base64UrlEncode(n.payload)}`, l = b.encode(s), u = isMlDsaAlgorithm(r) ? await signMlDsa(r, i, l) : (await signData(i, l)).signature;
	return `${s}.${base64UrlEncode(a.kind === "ec" ? ecdsaSignatureDerToRaw(u, a.curve) : u)}`;
}
async function signMlDsa(e, t, n) {
	try {
		return new Uint8Array(await getCrypto().subtle.sign(e, t, n));
	} catch (e) {
		return e instanceof Error && e.name === "NotSupportedError" && throwMicro509Error("unsupported_algorithm", "WebCrypto cannot sign with this algorithm"), throwMicro509Error("signing_failed", "WebCrypto could not produce an ML-DSA signature");
	}
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/jose/jwt.js
/**
* Signs a JWT. The header carries `typ: "JWT"` unless `header.typ` says otherwise.
*
* Throws a `ResultError` coded `SignJoseErrorCode` for an unusable key, algorithm or header, and
* `invalid_claims` when `claims` cannot be serialized.
*/
async function signJwt(e) {
	let t;
	try {
		t = JSON.stringify(e.claims);
	} catch {
		t = void 0;
	}
	if (typeof t != "string") return throwMicro509Error("invalid_claims", "JWT claims are not JSON-serializable");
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
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/derive.js
/** Derive the public half of an extractable private key using its JWK components. @module */
/**
* Derive the matching public key from an imported (or generated) private key.
*
* The `import*` functions that read a PKCS#8 / PKCS#1 / SEC 1 / JWK private key
* return a bare `CryptoKey` with only `sign` (or, for RSA-OAEP, `decrypt`)
* usage — there is no accompanying public handle. This bridges that gap: it
* exports the private key's JWK, strips the private components, and re-imports
* the public half with `verify` (RSA-OAEP: `encrypt`) usage, so callers can go
* straight to {@linkcode exportSpkiDer} / {@linkcode exportSpkiPem} (e.g. to
* rebuild a self-signed cert or distribute the public key when only the
* private key is on disk).
*
* Supports RSA (`n`/`e`), ECDSA (`x`/`y`), and Ed25519 (`x`). The derived key
* inherits the private key's algorithm parameters (hash, curve).
*
* @param privateKey - An extractable private `CryptoKey`
* @returns Extractable public `CryptoKey` with `verify` (RSA-OAEP: `encrypt`) usage
*
* @throws {Error} If the key is not a private key, is non-extractable, or uses
* an unsupported key type
*
* @example
* ```ts
* const privateKey = await importPkcs8PemOrThrow(pem, { kind: 'ecdsa', curve: 'P-256' });
* const publicKey = await derivePublicKey(privateKey);
* const spkiPem = await exportSpkiPem(publicKey);
* ```
*
* @see {@linkcode exportSpkiDer} for exporting the derived key
*/
async function derivePublicKey(n) {
	if (n.type !== "private") throw Error("derivePublicKey requires a private CryptoKey");
	if (!n.extractable) throw Error("Cannot derive public key from a non-extractable private key");
	let r = getCrypto().subtle, i = n.algorithm.name === e$2.oaep ? "encrypt" : "verify", a = await r.exportKey("jwk", n);
	return r.importKey("jwk", toPublicJwk(a, i), n.algorithm, !0, [i]);
}
/** Project a private JWK onto its public-only members, discarding private key material. */
function toPublicJwk(e, t) {
	if (e.kty !== "RSA" && e.kty !== "EC" && e.kty !== "OKP") throw Error(`Cannot derive public key: unsupported JWK key type ${String(e.kty)}`);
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
	]) delete n[e];
	return n.key_ops = [t], n.ext = !0, n;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/internal/shared/base64.js
/** Encode raw bytes as standard base64 without line breaks. */
function base64Encode(e) {
	let t = [];
	for (let n of e) t.push(String.fromCharCode(n));
	return btoa(t.join(""));
}
/** Decode a standard base64 string into raw bytes. */
function base64Decode(e) {
	let t = atob(e), n = new Uint8Array(t.length);
	for (let e = 0; e < t.length; e++) n[e] = t.charCodeAt(e);
	return assertCanonicalFinalQuantum(e, n), n;
}
/** RFC 4648 §4 completes a final quantum with pad characters and bits of value zero. */
function assertCanonicalFinalQuantum(e, t) {
	let n = e.replace(/[\t\n\f\r ]/g, "");
	if (n.length % 4 != 0) throw Error("Base64 final quantum is missing its padding");
	if (n.length !== 0 && base64Encode(t.slice(t.length - ((t.length - 1) % 3 + 1))) !== n.slice(-4)) throw Error("Base64 final quantum has non-zero pad bits");
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/pem/pem.js
/**
* PEM helpers used across the public API.
*
* Encodes, decodes, splits, and categorizes PEM blocks as defined by
* RFC 7468.
*
* @module
*/
const o = /^(?:[!-,.-~](?:[- ]?[!-,.-~])*)?$/;
/**
* Throwing core for {@linkcode pemDecode}: extracts and base64-decodes the
* DER content from a PEM string. By default, text ahead of the `BEGIN` line
* is ignored. Throws if the input fails the selected policy or the
* `BEGIN`/`END` markers don't match `label`.
*
* @param label Expected PEM type label.
* @param pem PEM-encoded text (may contain `\r`).
* @param options Set `wholeInput` to require one block with exact boundaries.
*/
function pemDecodeOrThrow(t, n, i) {
	let o = i?.wholeInput === !0, s = (o ? n.replace(/\r\n/g, "\n") : trimPemDocument(n.replace(/\r\n?/g, "\n"))).split("\n");
	o && s.at(-1) === "" && s.pop();
	let c = o ? 0 : findPreEncapsulationBoundary(s);
	(c === void 0 || parsePemBoundaryLine(s[c] ?? "", "BEGIN", o) !== t || parsePemBoundaryLine(s.at(-1) ?? "", "END", o) !== t || s.length - c < 3) && throwMicro509Error("malformed", `Invalid PEM for ${t}`, {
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
/** @internal Shares the ordinary boundary scanner, retaining legacy encrypted bodies verbatim. */
function splitPemTextBlocksOrThrow(e) {
	let t = e.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n"), n = [], r, i = 0;
	for (; i < t.length;) {
		let e = t.indexOf("\n", i), a = e === -1 ? t.length : e, o = e === -1 ? t.length : e + 1, s = t.slice(i, a), c = s.replace(/^[ \t]+/, ""), l = parsePemBoundaryLine(s, "BEGIN"), u = parsePemBoundaryLine(s, "END");
		if (l !== void 0) {
			if (r !== void 0) throw Error("Malformed PEM block");
			r = {
				label: l,
				start: i + s.length - c.length
			};
		} else if (u !== void 0) n.push(closePemBlock(t, r, u, o)), r = void 0;
		else if (looksLikePemBoundary(s)) throw Error("Malformed PEM block");
		if (e === -1) break;
		i = o;
	}
	if (r !== void 0) throw Error("Malformed PEM block");
	return n;
}
function closePemBlock(e, t, n, r) {
	if (t === void 0 || t.label !== n) throw Error("Malformed PEM block");
	let i = e.slice(t.start, r);
	return {
		label: t.label,
		pem: i
	};
}
function normalizePemBodyLines(e) {
	return e.map((e) => e.replace(/[ \t]/g, "")).filter((e) => e !== "");
}
function parsePemBoundaryLine(e, t, n = !1) {
	let r = `-----${t} `, i = n ? e : trimLwsp(e);
	if (!i.startsWith(r) || !i.endsWith("-----")) return;
	let a = i.slice(r.length, -5);
	return isPemLabel(a) ? a : void 0;
}
/** RFC 7468 §2: data before the encapsulation boundaries is permitted. */
function findPreEncapsulationBoundary(e) {
	for (let [t, n] of e.entries()) {
		if (parsePemBoundaryLine(n, "BEGIN") !== void 0) return t;
		if (looksLikePemBoundary(n)) return;
	}
}
function looksLikePemBoundary(e) {
	return /^[ \t]*-{5,}(?:BEGIN|END)/.test(e);
}
/** RFC 822 §3.2: `field-name = 1*<any CHAR, excluding CTLs, SPACE, and ":">`. */
const s = /^[\x21-\x39\x3b-\x7e]+$/;
/** RFC 822 §3.3: `LWSP-char = SPACE / HTAB`. */
function isLwspChar(e) {
	return e === " " || e === "	";
}
/**
* Strips the whitespace surrounding a PEM document: `LWSP-char`s and the line
* terminators that separate the boundary lines from the body.
*
* `String.prototype.trim` would also strip VT, FF, NBSP, and every Unicode
* `Zs`, making those characters acceptable at a document edge while
* {@linkcode parsePemBoundaryLine} rejects them everywhere else.
*/
function trimPemDocument(e) {
	return e.replace(/^[ \t\n]+|[ \t\n]+$/g, "");
}
/**
* @internal Strips surrounding RFC 822 §3.3 `LWSP-char`s.
*
* `String.prototype.trim` would also strip VT, FF, NBSP, and every Unicode `Zs`,
* none of which the grammar admits.
*/
function trimLwsp(e) {
	return e.replace(/^[ \t]+|[ \t]+$/g, "");
}
/**
* @internal Parses a PEM block with RFC 1421 §4.6 encapsulated headers.
*
* RFC 7468 §2 forbids headers, so this path exists only for the legacy
* OpenSSL-style encrypted PKCS#1 and SEC1 blocks that predate it.
*/
function parseTraditionalPemOrThrow(e) {
	let t = trimPemDocument(e.replace(/\r\n?/g, "\n")).split("\n"), n = parsePemBoundaryLine(t[0] ?? "", "BEGIN");
	if (n === void 0 || t.length < 2) throw Error("Invalid PEM block");
	if (parsePemBoundaryLine(t[t.length - 1] ?? "", "END") !== n) throw Error("PEM boundaries do not match");
	let r = /* @__PURE__ */ new Map(), i = 1, a;
	for (; i < t.length - 1;) {
		let e = t[i];
		if (e === void 0) break;
		if (e.length === 0) {
			i += 1;
			break;
		}
		if (a !== void 0 && isLwspChar(e.charAt(0))) {
			r.set(a, `${r.get(a) ?? ""}${e}`), i += 1;
			continue;
		}
		let n = e.indexOf(":");
		if (n === -1) break;
		let o = e.slice(0, n);
		if (!s.test(o)) throw Error(`Invalid PEM header name: ${o}`);
		if (r.has(o)) throw Error(`Duplicate PEM header: ${o}`);
		r.set(o, e.slice(n + 1).replace(/^[ \t]+/, "")), a = o, i += 1;
	}
	return {
		label: n,
		headers: r,
		base64Body: t.slice(i, t.length - 1).join("")
	};
}
function isPemLabel(e) {
	return o.exec(e)?.[0] === e;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/armor.js
/** PEM and base64 decoding with key import diagnostics. @module */
function importPemBytes(e, r, i, a) {
	return importStage(e, "pem", "invalid_armor", () => pemDecodeOrThrow(r, i, a));
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/pkcs8.js
async function importPkcs8DerKey(e, t, n) {
	assertRuntimeImportKind(t, !0);
	let r = importStage("pkcs8", "asn1", "invalid_asn1", () => parsePkcs8PrivateKey(e)), i = importStage("pkcs8", "algorithm", t === void 0 ? "unsupported_algorithm" : "algorithm_mismatch", () => resolveKeyImportInput(r, t, "pkcs8")), a = toImportAlgorithm(i), o = getCrypto().subtle, s = privateKeyUsages(i), c = new Uint8Array(r.v1Der), importPrivateKey = (e) => importBackendStage("pkcs8", () => o.importKey("pkcs8", c, a, e, s)), d = r.declaredPublicKey;
	if (d === void 0) return await importPrivateKey(n);
	let h = await importPrivateKey(!0);
	return await importAsyncStage("pkcs8", "asn1", "public_key_mismatch", () => assertDeclaredPublicKeyMatches(h, d)), n ? h : await importPrivateKey(!1);
}
/**
* Reject a OneAsymmetricKey whose `publicKey [1]` field is not the public key of
* its own `privateKey`.
*
* RFC 8410 Appendix A: "Key mismatch errors: If a public key is provided, it may
* not agree with the private key because either it is wrong or the wrong
* algorithm was used."
*/
async function assertDeclaredPublicKeyMatches(e, t) {
	let r = publicKeyPayload(readSequenceChildren(await exportSpkiDer(await derivePublicKey(e)))[1], "Malformed PKCS#8 private key");
	if (r.length !== t.length || r.some((e, n) => e !== t[n])) throw Error("PKCS#8 publicKey does not match the private key");
}
/** Extract algorithm OID and inner key bytes from a PKCS#8 PrivateKeyInfo envelope. */
function parsePkcs8PrivateKey(r) {
	let o = readSequenceChildren(r), s = o[0], l = o[1], u = o[2];
	if (o.length < 3 || s === void 0 || s.tag !== 2 || l === void 0 || l.tag !== 48 || u === void 0 || u.tag !== 4) throw Error("Malformed PKCS#8 private key");
	let f = validateOneAsymmetricKeyTail(o.slice(3));
	if (readPkcs8Version(s.value) !== (f === void 0 ? 0 : 1)) throw Error("Malformed PKCS#8 private key");
	let p = r.slice(l.start - l.headerLength, l.end), m = algorithmIdentifierFields(readSequenceChildren(p), "PKCS#8 private key");
	return safeCurveByOid(m.oid) !== void 0 && assertCurvePrivateKey(u.value), {
		...keyAlgorithmMetadata(m),
		privateKeyDer: u.value,
		v1Der: o.length === 3 ? r : sequence([
			integer(Uint8Array.of(0)),
			p,
			octetString(u.value)
		]),
		...f === void 0 ? {} : { declaredPublicKey: f }
	};
}
/**
* Reject a `privateKey` field that does not hold exactly one DER `CurvePrivateKey`.
*
* RFC 8410 §7: "when encoding a OneAsymmetricKey object, the private key is
* wrapped in a CurvePrivateKey object and wrapped by the OCTET STRING of the
* 'privateKey' field", and `CurvePrivateKey ::= OCTET STRING`.
*/
function assertCurvePrivateKey(e) {
	if (readRootElement(e).tag !== 4) throw Error("Malformed PKCS#8 private key");
}
/**
* Validate the OneAsymmetricKey tail after `privateKey` and return the
* `publicKey [1]` octets when the field is present.
*
* RFC 5958 §2 encodes `attributes [0]` as an IMPLICIT constructed `SET OF`
* (tag `A0`); RFC 8410 §7 adds `publicKey [1]` as an IMPLICIT primitive
* `BIT STRING` (tag `81`) after it. Each appears at most once and in that order.
* The type's two X.680 extensibility markers admit later additions, which take
* the next context-specific numbers, so `[2]` and above are tolerated and every
* other class is malformed.
*/
function validateOneAsymmetricKeyTail(e) {
	let t = !1, n, r = !1;
	for (let i of e) {
		let e = (i.tag & 192) == 128 ? i.tagNumber : -1;
		if (e === 0) {
			if (t || n !== void 0 || r || i.tag !== 160) throw Error("Malformed PKCS#8 private key");
			assertOneAsymmetricKeyAttributes(i.value), t = !0;
		} else if (e === 1) {
			if (n !== void 0 || r || i.tag !== 129) throw Error("Malformed PKCS#8 private key");
			n = readPublicKeyBitString(i.value);
		} else if (e >= 2) r = !0;
		else throw Error("Malformed PKCS#8 private key");
	}
	return n;
}
/**
* Reject an `attributes [0]` field that does not hold a `SET OF Attribute`.
*
* RFC 5958 §2 types the field `Attributes ::= SET OF Attribute`, over the
* `Attribute ::= SEQUENCE { attrType OBJECT IDENTIFIER, attrValues SET OF
* AttributeValue }` of RFC 5652 §5.3. The implicit tag has replaced the SET OF
* tag, so the members are read back under a universal constructed one.
*/
function assertOneAsymmetricKeyAttributes(e) {
	let t = tlv(48, e);
	for (let e of readSequenceChildren(t)) {
		if (e.tag !== 48) throw Error("Malformed PKCS#8 private key");
		let n = readSequenceChildren(t.slice(e.start - e.headerLength, e.end)), r = n[0], a = n[1];
		if (n.length !== 2 || r === void 0 || r.tag !== 6 || a === void 0 || a.tag !== 49) throw Error("Malformed PKCS#8 private key");
	}
}
/** Reject a `publicKey [1]` BIT STRING that is not octet-aligned or carries no key octets. */
function readPublicKeyBitString(e) {
	if (e.length < 2 || e[0] !== 0) throw Error("Malformed PKCS#8 private key");
	return e.slice(1);
}
/** Decode the canonical RFC 5958 version INTEGER content, `v1(0)` or `v2(1)`. */
function readPkcs8Version(e) {
	let t = e[0];
	if (e.length !== 1 || t !== 0 && t !== 1) throw Error("Malformed PKCS#8 private key");
	return t;
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/pkcs1.js
async function importPkcs1DerKey(e, t, n) {
	return assertRuntimeImportKind(t, !0), importStage("pkcs1", "asn1", "invalid_asn1", () => parsePkcs1PrivateKey(e)), await importAsyncStage("pkcs1", "backend", "backend_rejected", () => importPkcs8DerKey(wrapPkcs1InPkcs8(e), t, n));
}
/** Structural check for a PKCS#1 RSAPrivateKey, including optional multiprime fields. */
function parsePkcs1PrivateKey(e) {
	let t = readSequenceChildren(e), n = t[0];
	if (n === void 0 || n.tag !== 2 || n.value.length !== 1 || !t.slice(1, 9).every((e) => e.tag === 2)) throw Error("Malformed PKCS#1 private key");
	let i = n.value[0];
	if (i === 0 && t.length === 9) return;
	let a = t[9];
	if (i !== 1 || t.length !== 10 || a === void 0 || !isOtherPrimeInfosShape(e, a)) throw Error("Malformed PKCS#1 private key");
}
/** RFC 8017 Appendix A.1.2: OtherPrimeInfos is a non-empty SEQUENCE OF three-INTEGER entries. */
function isOtherPrimeInfosShape(e, t) {
	if (t.tag !== 48) return !1;
	let n = e.slice(t.start - t.headerLength, t.end), i = readSequenceChildren(n);
	return i.length !== 0 && i.every((e) => {
		if (e.tag !== 48) return !1;
		let t = readSequenceChildren(n.slice(e.start - e.headerLength, e.end));
		return t.length === 3 && t.every((e) => e.tag === 2);
	});
}
/** Wrap a PKCS#1 RSAPrivateKey in a PKCS#8 PrivateKeyInfo envelope for WebCrypto import. */
function wrapPkcs1InPkcs8(r) {
	return sequence([
		Uint8Array.of(2, 1, 0),
		sequence([objectIdentifier(t$2.rsaEncryption), nullValue()]),
		octetString(new Uint8Array(r))
	]);
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/sec1.js
async function importSec1DerKey(e, t, n) {
	assertRuntimeImportKind(t, !0);
	let r = importStage("sec1", "asn1", "invalid_asn1", () => parseSec1PrivateKey(e)), i = importStage("sec1", "algorithm", t === void 0 ? "unsupported_algorithm" : "algorithm_mismatch", () => t === void 0 ? inferSec1ImportInput(r) : (assertSec1MatchesRequestedAlgorithm(r, t), t));
	return await importAsyncStage("sec1", "backend", "backend_rejected", () => importPkcs8DerKey(wrapSec1InPkcs8(e, i.curve), i, n));
}
/**
* Extract the optional `parameters [0]` curve identifier from a SEC 1 ECPrivateKey.
*
* RFC 5915 §3: `ECPrivateKey ::= SEQUENCE { version INTEGER { ecPrivkeyVer1(1) }
* (ecPrivkeyVer1), privateKey OCTET STRING, parameters [0] ECParameters
* {{ NamedCurve }} OPTIONAL, publicKey [1] BIT STRING OPTIONAL }`.
*/
function parseSec1PrivateKey(t) {
	let n = readSequenceChildren(t), r = n[0], o = n[1], s = n[2], c = n[3];
	if (n.length < 2 || n.length > 4 || r === void 0 || r.tag !== 2 || r.value.length !== 1 || r.value[0] !== 1 || o === void 0 || o.tag !== 4 || s !== void 0 && s.tag !== 160 && s.tag !== 161 || c !== void 0 && (s?.tag !== 160 || c.tag !== 161)) throw Error("Malformed SEC 1 private key");
	let l = s?.tag === 160 ? s : void 0;
	if (l === void 0) return {};
	let u = readRootElement(l.value);
	return {
		parametersTag: u.tag,
		...u.tag === 6 ? { parametersOid: decodeObjectIdentifier(u.value) } : {}
	};
}
/** Wrap a SEC 1 ECPrivateKey in a PKCS#8 PrivateKeyInfo envelope for WebCrypto import. */
function wrapSec1InPkcs8(e, t) {
	return sequence([
		Uint8Array.of(2, 1, 0),
		sequence([objectIdentifier(t$2.ecPublicKey), objectIdentifier(curveToOid(t))]),
		octetString(new Uint8Array(e))
	]);
}
/**
* Derive the import curve from a SEC 1 ECPrivateKey's own RFC 5915
* `parameters [0]` field. SEC 1 encodes no algorithm family (it is EC by
* definition), so only the named curve needs recovering — and it may be
* absent, in which case the caller must supply it.
*/
function inferSec1ImportInput(e) {
	let t = e.parametersTag === 6 && e.parametersOid !== void 0 ? primeEcByOid(e.parametersOid)?.name : void 0;
	if (t === void 0) throw Error("SEC 1 private key does not encode a supported named curve; pass the algorithm explicitly");
	return {
		kind: "ecdsa",
		curve: t
	};
}
function assertSec1MatchesRequestedAlgorithm(e, t) {
	if (e.parametersTag !== void 0 && (e.parametersTag !== 6 || e.parametersOid !== curveToOid(t.curve))) throw Error("SEC 1 private key curve does not match requested import algorithm");
}
// node_modules/@kjanat/effect-octokit/node_modules/micro509/dist/keys/private/pem.js
/**
* Imports exactly one unencrypted private-key PEM block by its label: PKCS#8 `PRIVATE KEY`,
* PKCS#1 `RSA PRIVATE KEY`, or SEC1 `EC PRIVATE KEY`. Bundles (including a certificate plus key)
* are refused rather than selecting an arbitrary block. Non-PEM surrounding text follows the
* shared PEM scanner's behavior. Encrypted PKCS#8 and traditional encrypted PEM require the
* explicit password-taking import functions. No format guessing or decryption is attempted.
*
* Without `algorithm`, existing inference applies (RSA defaults to PKCS#1v1.5/SHA-256).
* An explicit descriptor additionally asserts key family/curve and selects RSA padding/hash.
* Pass `{ extractable: false }` as `options` to get a key that `crypto.subtle.exportKey` refuses.
*/
async function importPrivateKeyPemOrThrow(n, u, d) {
	let f = d?.maxInputChars;
	f !== void 0 && ((!Number.isSafeInteger(f) || f < 1) && throwImportFailure(void 0, "pem", "invalid_input_limit"), n.length > f && throwImportFailure(void 0, "pem", "input_too_large", "limit_exceeded"));
	let p = d?.extractable ?? !0;
	assertRuntimeImportKind(u, !0);
	let m = importStage(void 0, "pem", "invalid_armor", () => splitPemTextBlocksOrThrow(n));
	m.length > 1 && throwImportFailure(void 0, "container", "multiple_blocks");
	let h = m[0];
	h === void 0 && throwImportFailure(void 0, "container", "unsupported_container"), h.label === "ENCRYPTED PRIVATE KEY" && throwImportFailure("pkcs8", "container", "encrypted_key"), h.label !== "PRIVATE KEY" && h.label !== "RSA PRIVATE KEY" && h.label !== "EC PRIVATE KEY" && throwImportFailure(void 0, "container", "unsupported_container");
	let g = h.label === "RSA PRIVATE KEY" ? "pkcs1" : h.label === "EC PRIVATE KEY" ? "sec1" : "pkcs8";
	switch (importStage(g, "pem", "invalid_armor", () => parseTraditionalPemOrThrow(h.pem)).headers.size > 0 && throwImportFailure(g, "container", "encrypted_key"), h.label) {
		case "PRIVATE KEY": return await importPkcs8DerKey(importPemBytes("pkcs8", "PRIVATE KEY", h.pem), u, p);
		case "RSA PRIVATE KEY": return u !== void 0 && u.kind !== "rsa" && throwImportFailure("pkcs1", "algorithm", "algorithm_mismatch"), await importPkcs1DerKey(importPemBytes("pkcs1", "RSA PRIVATE KEY", h.pem), u ?? { kind: "rsa" }, p);
		case "EC PRIVATE KEY": return u !== void 0 && u.kind !== "ecdsa" && throwImportFailure("sec1", "algorithm", "algorithm_mismatch"), await importSec1DerKey(importPemBytes("sec1", "EC PRIVATE KEY", h.pem), u, p);
		default: throwImportFailure(void 0, "container", "unsupported_container");
	}
}
// node_modules/@kjanat/effect-octokit/dist/app.mjs
const RepositoryId = Int.check(isGreaterThan(0));
const RepositoryName = String$1.check(isPattern(/^[A-Za-z0-9_.-]+$/u));
const RepositoryFullName = String$1.check(isPattern(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/u));
const grantErrorMessages = {
	AuthorizationOverride: "Strict installation authentication cannot be overridden",
	InvalidScope: "Invalid strict installation token request",
	UnknownPermission: "Unknown strict installation token permission",
	InvalidPermissionLevel: "Invalid access level for a strict installation token permission",
	InvalidRepositoryGrant: "GitHub returned missing or invalid installation token repository details",
	RepositoryMismatch: "GitHub installation token repository grant does not match the requested repositories",
	InvalidPermissionGrant: "GitHub returned missing or invalid installation token permission details",
	PermissionMismatch: "GitHub installation token permission grant does not match the requested permissions"
};
var InstallationTokenGrantError = class extends GitHubError {
	reason;
	constructor(reason, requestId) {
		super({
			message: grantErrorMessages[reason],
			headers: requestId === void 0 ? void 0 : { "x-github-request-id": requestId }
		});
		this.reason = reason;
		if (Object.hasOwn(grantErrorMessages, reason)) installationGrantReasons.set(this, reason);
	}
};
const decodeRepositories = decodeUnknownEffect$1(Struct({
	repository_selection: optionalKey(Literals(["all", "selected"])),
	repositories: ArraySchema(Struct({
		id: optional(RepositoryId),
		full_name: optional(RepositoryFullName)
	}))
}));
const decodePermissions = decodeUnknownEffect$1(Struct({ permissions: Record(String$1, String$1) }));
function hasDuplicates(values) {
	const present = values.filter((value) => value !== void 0);
	return new Set(present).size !== present.length;
}
function repositoryFailure(expected, granted) {
	if (granted.some((value) => value === void 0)) return "InvalidRepositoryGrant";
	const remaining = new Set(expected);
	if (granted.length !== expected.length || !granted.every((value) => remaining.delete(value))) return "RepositoryMismatch";
}
function compareRepositories(expected, granted) {
	const ids = granted.map(({ id }) => id);
	const fullNames = granted.map(({ full_name }) => full_name?.toLowerCase());
	if (hasDuplicates(ids) || hasDuplicates(fullNames)) return "RepositoryMismatch";
	switch (expected.by) {
		case "id": return repositoryFailure(expected.ids, ids);
		case "name": return repositoryFailure(expected.names, fullNames.map((name) => name?.slice(name.indexOf("/") + 1)));
		case "identity": return repositoryFailure(expected.identities.map(({ id, fullName }) => `${id}:${fullName}`), ids.map((id, i) => id === void 0 || fullNames[i] === void 0 ? void 0 : `${id}:${fullNames[i]}`));
	}
}
const validateInstallationTokenGrant = fnUntraced(function* (data, request, requestId) {
	const failureFor = (reason) => new InstallationTokenGrantError(reason, requestId);
	const { repositories, repository_selection } = yield* decodeRepositories(data).pipe(mapError$2(() => failureFor("InvalidRepositoryGrant")));
	if (repository_selection === "all") return yield* failureFor("RepositoryMismatch");
	const failure = compareRepositories(request.repositories, repositories);
	if (failure) return yield* failureFor(failure);
	const { permissions } = yield* decodePermissions(data).pipe(mapError$2(() => failureFor("InvalidPermissionGrant")));
	const requested = request.permissions;
	if (Object.entries(requested).some(([name, level]) => !Object.hasOwn(permissions, name) || permissions[name] !== level) || Object.entries(permissions).some(([name, level]) => !Object.hasOwn(requested, name) && (name !== "metadata" || level !== "read"))) return yield* failureFor("PermissionMismatch");
});
function appAuthorization(use, credential, hook) {
	const strict = use === "strict-mint" || use === "strict-installation";
	const jwt = use === "app" || use === "strict-mint";
	return fnUntraced(function* (request, prepareDispatch, admit) {
		if (strict && request.headers.authorization !== void 0) return yield* new InstallationTokenGrantError("AuthorizationOverride");
		for (let attempt = 0; attempt < 2; attempt++) {
			const { token, expiresAt } = yield* credential;
			const signed = request.headers.authorization ? request : bearerToken(request, token);
			const bearer = signed.headers.authorization;
			const ready = yield* prepareDispatch(!hook ? signed : strict ? yield* strictHook(signed, hook, use === "strict-mint") : yield* hook(signed));
			const earliest = yield* admit(!request.headers.authorization && ready.request.headers.authorization === bearer ? expiresAt : void 0);
			if (earliest === void 0) return ready;
			if (attempt === 0 && expiresAt !== void 0) {
				const delay = (jwt ? Math.max(expiresAt, earliest - 6e4) : earliest) - (yield* currentTimeMillis);
				if (delay > 0) yield* sleep(delay);
			}
		}
		return yield* new GitHubError({ message: `GitHub ${jwt ? "App JWT" : "installation token"} expired before dispatch` });
	});
}
const strictHook = fnUntraced(function* (signed, hook, mint) {
	const authorization = signed.headers.authorization;
	const outgoing = yield* hook(mint ? make$1("POST")(signed.url, { headers: { ...signed.headers } }) : signed);
	if (outgoing.headers.authorization !== authorization) return yield* new InstallationTokenGrantError("AuthorizationOverride");
	if (!mint) return outgoing;
	if (outgoing.method !== signed.method || outgoing.url !== signed.url || outgoing.urlParams.params.length || outgoing.hash._tag !== "None" || outgoing.body._tag !== "Empty") return yield* new GitHubError({ message: "Strict installation mint hooks may only set headers" });
	return setBody(make$1("POST")(signed.url, { headers: {
		...signed.headers,
		...outgoing.headers
	} }), signed.body);
});
function strictMintObserver(observe) {
	if (!observe) return;
	return ({ request, status, headers }) => try_$1({
		try: () => {
			if (!Number.isInteger(status) || status < 200 || status > 599) throw new RangeError("Invalid HTTP status");
			const requestId = headers["x-github-request-id"];
			const metadata = new Response(null, {
				status,
				headers: requestId === void 0 ? void 0 : { "x-github-request-id": requestId }
			});
			return fromWeb(make$1("POST")(request.url), metadata);
		},
		catch: () => new GitHubError({ message: "Invalid GitHub mint response metadata" })
	}).pipe(flatMap$3(observe));
}
const currentOwner = Reference("@kjanat/effect-octokit/InstallationOperation", { defaultValue: () => void 0 });
const owners = /* @__PURE__ */ new WeakMap();
function reaches(target, source) {
	const pending = /* @__PURE__ */ new Set([target]);
	for (const resource of pending) {
		if (resource === source) return true;
		for (const wait of owners.get(resource)?.waits ?? []) pending.add(wait.target);
	}
	return false;
}
const recursive = () => new GitHubError({ message: "Recursive installation token lookup or invalidation" });
const detachLocal = fnUntraced(function* (cache, key, detach) {
	const source = yield* currentOwner;
	if (source?.cache === cache && owners.get(source.resource) === source && equals(source.key, key)) return yield* recursive();
	detach();
});
const own = (resource, work) => acquireUseRelease(sync$1(() => {
	const owner = {
		...resource,
		waits: /* @__PURE__ */ new Set()
	};
	owners.set(owner.resource, owner);
	return owner;
}), (owner) => acquireUseRelease(forkChild(provideService(work, currentOwner, owner), { startImmediately: true }), join, interrupt), (owner) => sync$1(() => {
	owners.delete(owner.resource);
	owner.waits.clear();
}));
function beginWait(source, target) {
	if (!source || owners.get(source.resource) !== source) return;
	if (reaches(target, source.resource)) return recursive();
	const edge = { target };
	source.waits.add(edge);
	return () => {
		source.waits.delete(edge);
	};
}
const waitFor = (target, work) => acquireUseRelease(flatMap$3(currentOwner, (source) => {
	const release = beginWait(source, target);
	return release instanceof GitHubError ? fail$2(release) : succeed$2(release);
}), () => work, (release) => sync$1(() => release?.()));
const refreshAt = (credential) => credential.expiresAt - 6e4;
const credentialCache = (lookup, capacity) => sync$1(() => {
	const completed = empty$7();
	const pending = empty$7();
	const retire = (key, entry) => {
		if (getOrUndefined(get(pending, key)) !== entry) return false;
		remove$1(pending, key);
		return true;
	};
	const acquire = fnUntraced(function* (key) {
		const clock = yield* Clock;
		const source = yield* currentOwner;
		const cached = getOrUndefined(get(completed, key));
		if (cached) {
			if (clock.currentTimeMillisUnsafe() < refreshAt(cached)) return cached;
			remove$1(completed, key);
		}
		const existing = getOrUndefined(get(pending, key));
		const entry = existing ?? {
			result: makeUnsafe$3(),
			users: 0
		};
		const release = beginWait(source, entry);
		if (release instanceof GitHubError) return yield* release;
		entry.users++;
		if (existing) return {
			entry,
			release
		};
		set$1(pending, key, entry);
		const work = own({
			resource: entry,
			cache: pending,
			key
		}, suspend$3(() => lookup(key)));
		entry.worker = yield* forkDetach(work, { startImmediately: true });
		entry.worker.addObserver((exit) => {
			if (retire(key, entry) && capacity && isSuccess$1(exit) && clock.currentTimeMillisUnsafe() < refreshAt(exit.value)) {
				if (size(completed) >= capacity) {
					const oldest = keys(completed)[Symbol.iterator]().next();
					if (!oldest.done) remove$1(completed, oldest.value);
				}
				set$1(completed, key, exit.value);
			}
			doneUnsafe(entry.result, exit);
		});
		return {
			entry,
			release
		};
	});
	return {
		get: (key) => acquireUseRelease(acquire(key), (lease) => "entry" in lease ? _await(lease.entry.result) : succeed$2(lease), (lease) => suspend$3(() => {
			if (!("entry" in lease)) return void_$1;
			const { entry, release } = lease;
			const unlink = sync$1(() => release?.());
			if (--entry.users > 0 || !entry.worker || entry.worker.pollUnsafe()) return unlink;
			retire(key, entry);
			return interrupt(entry.worker).pipe(ensuring$2(unlink));
		})),
		invalidate: (key) => detachLocal(pending, key, () => {
			remove$1(pending, key);
			remove$1(completed, key);
		})
	};
});
var InstallationTokenStore = class extends Service()("@kjanat/effect-octokit/InstallationTokenStore") {};
const decodeRecord = decodeUnknownEffect$1(Struct({
	token: RedactedFromValue(NonEmptyString),
	expiresAt: Int
}));
const storeError = () => new GitHubError({ message: "GitHub installation token storage failed" });
const installationTokenStorage = fnUntraced(function* (baseUrl, appId) {
	if (appId === void 0 || !String(appId).trim()) return;
	const service = yield* serviceOption(InstallationTokenStore);
	if (isNone(service)) return;
	const store = service.value;
	const identity = (key) => JSON.stringify([
		baseUrl,
		String(appId),
		key
	]);
	const storageKey = (key) => tryPromise({
		try: async () => {
			return `github:installation:v1:${await sha256CacheKey(identity(key))}`;
		},
		catch: storeError
	});
	return {
		storageKey,
		exclusive: (key, work) => withStoreSemaphore(store, identity(key), (lock) => waitFor(lock, lock.withPermits(1)(own({ resource: lock }, work)))),
		read: fnUntraced(function* (key) {
			const raw = yield* store.get(key).pipe(mapError$2(storeError));
			if (raw == null) return;
			const record = yield* decodeRecord(raw).pipe(mapError$2(storeError));
			if (record.expiresAt > (yield* currentTimeMillis)) return record;
		}),
		write: (key, token, expiresAt) => store.put(key, {
			token: value(token),
			expiresAt
		}).pipe(mapError$2(storeError)),
		remove: (key) => store.delete(key).pipe(mapError$2(storeError), uninterruptible)
	};
});
const installationTokenCache = fnUntraced(function* (baseUrl, appId, options, mint) {
	const storage = options.httpClient || options.beforeRequest || options.afterResponse || Object.keys(options.headers ?? {}).some((name) => name.toLowerCase() === "authorization") ? void 0 : yield* installationTokenStorage(baseUrl, appId);
	const lookup = fnUntraced(function* (request) {
		const sharedKey = yield* storage ? storage.storageKey(request.key) : undefined_;
		if (storage && sharedKey) {
			const hit = yield* storage.read(sharedKey);
			if (hit) return hit;
		}
		const grant = yield* mint(request);
		if (storage && sharedKey) {
			const now = yield* currentTimeMillis;
			const deadline = Math.min(refreshAt(grant), now + 354e4);
			if (deadline > now) yield* uninterruptible(storage.write(sharedKey, grant.token, deadline));
		}
		return grant;
	});
	const entries = yield* credentialCache((request) => storage ? storage.exclusive(request.key, lookup(request)) : lookup(request), storage ? 0 : 1e3);
	const invalidate = (request) => {
		const detach = entries.invalidate(request);
		if (!storage) return detach;
		return storage.exclusive(request.key, detach.pipe(andThen$1(storage.storageKey(request.key)), flatMap$3(storage.remove)));
	};
	return {
		get: fnUntraced(function* (request) {
			const grant = yield* entries.get(request);
			if (grant.expiresAt <= (yield* currentTimeMillis)) return yield* new GitHubError({ message: "GitHub returned an expired installation token" });
			return grant;
		}),
		invalidate
	};
});
const appPermissionLevels = {
	actions: ["read", "write"],
	administration: ["read", "write"],
	artifact_metadata: ["read", "write"],
	attestations: ["read", "write"],
	checks: ["read", "write"],
	code_quality: ["read", "write"],
	codespaces: ["read", "write"],
	contents: ["read", "write"],
	dependabot_secrets: ["read", "write"],
	deployments: ["read", "write"],
	discussions: ["read", "write"],
	environments: ["read", "write"],
	issues: ["read", "write"],
	merge_queues: ["read", "write"],
	metadata: ["read", "write"],
	packages: ["read", "write"],
	pages: ["read", "write"],
	pull_requests: ["read", "write"],
	repository_custom_properties: ["read", "write"],
	repository_hooks: ["read", "write"],
	repository_projects: [
		"read",
		"write",
		"admin"
	],
	secret_scanning_alerts: ["read", "write"],
	secrets: ["read", "write"],
	security_events: ["read", "write"],
	single_file: ["read", "write"],
	statuses: ["read", "write"],
	vulnerability_alerts: ["read", "write"],
	workflows: ["write"],
	custom_properties_for_organizations: ["read", "write"],
	members: ["read", "write"],
	organization_administration: ["read", "write"],
	organization_custom_roles: ["read", "write"],
	organization_custom_org_roles: ["read", "write"],
	organization_custom_properties: [
		"read",
		"write",
		"admin"
	],
	organization_copilot_seat_management: ["read", "write"],
	organization_copilot_agent_settings: ["read", "write"],
	organization_copilot_requests: ["read"],
	organization_external_properties_for_repos: [
		"read",
		"write",
		"admin"
	],
	organization_announcement_banners: ["read", "write"],
	organization_events: ["read"],
	organization_hooks: ["read", "write"],
	organization_personal_access_tokens: ["read", "write"],
	organization_personal_access_token_requests: ["read", "write"],
	organization_plan: ["read"],
	organization_projects: [
		"read",
		"write",
		"admin"
	],
	organization_packages: ["read", "write"],
	organization_secrets: ["read", "write"],
	organization_self_hosted_runners: ["read", "write"],
	organization_user_blocking: ["read", "write"],
	email_addresses: ["read", "write"],
	followers: ["read", "write"],
	git_ssh_keys: ["read", "write"],
	gpg_keys: ["read", "write"],
	interaction_limits: ["read", "write"],
	profile: ["write"],
	starring: ["read", "write"],
	enterprise_custom_properties_for_organizations: [
		"read",
		"write",
		"admin"
	]
};
const InstallationScope = Struct({
	repositories: optional(ArraySchema(String$1)),
	repository_ids: optional(ArraySchema(Int)),
	permissions: optional(Record(String$1, String$1))
});
const InstallationId = Int.check(isGreaterThan(0));
const RepositoryIdentity = Struct({
	id: RepositoryId,
	fullName: RepositoryFullName
});
const repositoryLimit = isMaxLength(500);
const StrictRequest = Struct({
	verification: Literal("strict"),
	repositories: Union([
		Struct({
			by: Literal("id"),
			ids: NonEmptyArray(RepositoryId).check(repositoryLimit)
		}),
		Struct({
			by: Literal("name"),
			names: NonEmptyArray(RepositoryName).check(repositoryLimit)
		}),
		Struct({
			by: Literal("identity"),
			identities: NonEmptyArray(RepositoryIdentity).check(repositoryLimit)
		})
	]),
	permissions: Unknown
});
const decodeStrict = decodeUnknownOption(Struct({
	id: InstallationId,
	strict: StrictRequest
}), { onExcessProperty: "error" });
const decodePermissive = decodeUnknownOption(Struct({
	id: InstallationId,
	scope: InstallationScope
}));
const validationRevision = 1;
var PreparedInstallationRequest = class PreparedInstallationRequest {
	data;
	key;
	constructor(data) {
		this.data = data;
		this.key = JSON.stringify(data.strict ? {
			...data,
			validationRevision
		} : data);
	}
	[symbol$1]() {
		return string(this.key);
	}
	[symbol](other) {
		return other instanceof PreparedInstallationRequest && this.key === other.key;
	}
	toScope() {
		const { strict, scope } = this.data;
		if (!strict) return scope;
		const { repositories, permissions } = strict;
		switch (repositories.by) {
			case "id": return {
				repository_ids: repositories.ids,
				permissions
			};
			case "name": return {
				repositories: repositories.names,
				permissions
			};
			case "identity": return {
				repository_ids: repositories.identities.map(({ id }) => id),
				permissions
			};
		}
	}
};
function normalizeRepositories(repositories) {
	switch (repositories.by) {
		case "id": {
			const { ids } = repositories;
			if (!hasDuplicates(ids)) return {
				by: repositories.by,
				ids: sort(ids, Number$1)
			};
			break;
		}
		case "name": {
			const names = map$3(repositories.names, (name) => name.toLowerCase());
			if (!hasDuplicates(names)) return {
				by: repositories.by,
				names: sort(names, String$2)
			};
			break;
		}
		case "identity": {
			const identities = map$3(repositories.identities, ({ id, fullName }) => ({
				id,
				fullName: fullName.toLowerCase()
			}));
			if (!hasDuplicates(identities.map(({ id }) => id)) && !hasDuplicates(identities.map(({ fullName }) => fullName))) return {
				by: repositories.by,
				identities: sort(identities, mapInput(Number$1, (repository) => repository.id))
			};
			break;
		}
	}
}
const levels = appPermissionLevels;
function normalizePermissions(input) {
	if (!isObject(input)) return "InvalidScope";
	const prototype = Object.getPrototypeOf(input);
	if (prototype !== null && (typeof prototype !== "object" || Object.getPrototypeOf(prototype) !== null)) return "InvalidScope";
	const entries = Object.entries(input).sort(([a], [b]) => String$2(a, b));
	if (entries.length !== Reflect.ownKeys(input).length) return "InvalidScope";
	for (const [name, level] of entries) {
		if (!Object.hasOwn(levels, name)) return "UnknownPermission";
		if (typeof level !== "string" || !levels[name].includes(level)) return "InvalidPermissionLevel";
	}
	return Object.fromEntries(entries);
}
const invalidScope = () => fail$2(new InstallationTokenGrantError("InvalidScope"));
function prepareInstallationRequest(...input) {
	const [id, request = {}] = input;
	if (input.length > 2) return invalidScope();
	if (isObject(request) && "verification" in request) {
		const result = decodeStrict({
			id,
			strict: request
		});
		if (isNone(result)) return invalidScope();
		const repositories = normalizeRepositories(result.value.strict.repositories);
		if (!repositories) return invalidScope();
		const permissions = normalizePermissions(result.value.strict.permissions);
		if (typeof permissions === "string") return fail$2(new InstallationTokenGrantError(permissions));
		return succeed$2(new PreparedInstallationRequest({
			id,
			strict: {
				verification: "strict",
				repositories,
				permissions
			}
		}));
	}
	const result = decodePermissive({
		id,
		scope: request
	});
	if (isNone(result)) return fail$2(new GitHubError({ message: "Invalid GitHub installation or scope" }));
	const { scope } = result.value;
	return succeed$2(new PreparedInstallationRequest({
		id,
		scope: {
			repositories: scope.repositories?.toSorted(),
			repository_ids: scope.repository_ids?.toSorted(),
			permissions: scope.permissions && Object.fromEntries(Object.entries(scope.permissions).sort(([a], [b]) => a.localeCompare(b)))
		}
	}));
}
const signingKeys = /* @__PURE__ */ new Map();
const signingFailure = () => new GitHubError({ message: "Could not sign the GitHub App JWT" });
const privateKeyImportOptions = {
	extractable: false,
	maxInputChars: 8192
};
const importAppPrivateKey = fn("GitHub.importAppPrivateKey")(function* (pem) {
	return yield* tryPromise({
		try: async () => {
			const text = typeof pem === "string" ? pem : value(pem);
			const importKey = () => importPrivateKeyPemOrThrow(text, { kind: "rsa" }, privateKeyImportOptions);
			if (text.length > privateKeyImportOptions.maxInputChars) return importKey();
			const fingerprint = await sha256CacheKey(text);
			const cached = signingKeys.get(fingerprint);
			if (cached) return cached;
			const key = await importKey();
			const oldest = signingKeys.keys().next();
			if (signingKeys.size >= 16 && !oldest.done) signingKeys.delete(oldest.value);
			signingKeys.set(fingerprint, key);
			return key;
		},
		catch: signingFailure
	});
});
const signAppJwt = fn("GitHub.appJwt")(function* ({ appId, privateKey }) {
	const key = typeof privateKey === "string" || isRedacted(privateKey) ? yield* importAppPrivateKey(privateKey) : privateKey;
	const now = Math.floor((yield* currentTimeMillis) / 1e3);
	const exp = now + 540;
	const jwt = yield* tryPromise({
		try: () => signJwt({
			algorithm: "RS256",
			privateKey: key,
			claims: {
				iat: now - 60,
				exp,
				iss: appId
			}
		}),
		catch: signingFailure
	});
	return {
		token: make$12(jwt),
		expiresAt: exp * 1e3
	};
});
const appJwtProvider = (credentials) => map$2(credentialCache(() => signAppJwt(credentials), 1), (cache) => cache.get("jwt"));
const decodeWebhookInstallation = decodeUnknownEffect$1(Struct({ installation: optional(Struct({ id: Int.check(isGreaterThan(0)) })) }));
const decodeToken = decodeUnknownEffect$1(Struct({
	token: RedactedFromValue(NonEmptyString),
	expires_at: DateTimeUtcFromString
}));
function installationPage(client, webBaseUrl) {
	return fn("GitHub.installationUrl")(function* (options = {}) {
		const { data } = yield* client.request("GET /app");
		const slug = data?.slug;
		if (!slug) return yield* new GitHubError({ message: "GitHub App has no slug" });
		const origin = webBaseUrl ?? client.baseUrl.replace("https://api.github.com", "https://github.com").replace(/\/api\/v3$/, "");
		const url = yield* try_$1({
			try: () => new URL(`${origin.replace(/\/$/, "")}/apps/${encodeURIComponent(slug)}/installations/new`),
			catch: () => new GitHubError({ message: "Invalid GitHub App web URL" })
		});
		if (options.state !== void 0) url.searchParams.set("state", options.state);
		if (options.targetId !== void 0) url.searchParams.set("target_id", String(options.targetId));
		return url.href;
	});
}
const makeApp = fn("GitHub.makeApp")(function* (options) {
	const defaults = omit(currentOwner)(yield* context());
	const withAppContext = (work) => updateContext(work, (caller) => merge$2(defaults, caller));
	const authorize = (...options) => {
		const prepare = appAuthorization(...options);
		return (...args) => withAppContext(prepare(...args));
	};
	const clientOptions = {
		...options.clientOptions,
		headers: { ...options.clientOptions?.headers }
	};
	const jwt = "jwt" in options ? map$2(options.jwt, (token) => ({ token })) : yield* appJwtProvider(options);
	const createAppClient = yield* makeClientFactory(clientOptions);
	const client = createAppClient(authorize("app", jwt, clientOptions.beforeRequest));
	const strictMinter = createAppClient(authorize("strict-mint", jwt, clientOptions.beforeRequest), { afterResponse: strictMintObserver(clientOptions.afterResponse) });
	const mint = fnUntraced(function* (request) {
		const { id, strict } = request.data;
		const { data, headers } = yield* (strict ? strictMinter : client).raw("POST /app/installations/{installation_id}/access_tokens", {
			installation_id: id,
			data: request.toScope()
		});
		const parsed = yield* decodeToken(data).pipe(mapError$2(() => new GitHubError({ message: "Invalid GitHub installation token" })));
		if (strict) yield* validateInstallationTokenGrant(data, strict, headers["x-github-request-id"]);
		const expiresAt = toEpochMillis(parsed.expires_at);
		return {
			token: parsed.token,
			expiresAt
		};
	});
	const tokens = yield* installationTokenCache(client.baseUrl, options.appId, clientOptions, mint);
	const installationToken = (...input) => prepareInstallationRequest(...input).pipe(flatMap$3(tokens.get), map$2((entry) => entry.token), withAppContext);
	const invalidateInstallationToken = (...input) => prepareInstallationRequest(...input).pipe(flatMap$3(tokens.invalidate), withAppContext);
	const installation = (...input) => flatMap$3(prepareInstallationRequest(...input), (request) => map$2(makeClientFactory(clientOptions), (create) => create(authorize(request.data.strict ? "strict-installation" : "installation", tokens.get(request), clientOptions.beforeRequest))));
	const installations = client.items("GET /app/installations", { per_page: 100 }).pipe(mapEffect((row) => installation(row.id).pipe(map$2((child) => ({
		installation: row,
		client: child
	})))));
	const repositories = (id) => (id === void 0 ? map(installations, (row) => row.client) : fromEffect(installation(id))).pipe(flatMap((child) => child.items("GET /installation/repositories", { per_page: 100 }).pipe(map((repository) => ({
		client: child,
		repository
	})))));
	return {
		client,
		installation,
		installationToken,
		invalidateInstallationToken,
		installationLayer: (...input) => effect(GitHub, installation(...input)),
		installationUrl: installationPage(client, options.webBaseUrl),
		installations,
		repositories,
		clientForWebhook: fn("GitHub.clientForWebhook")(function* (event) {
			const payload = yield* decodeWebhookInstallation(event.payload).pipe(mapError$2(() => new GitHubError({ message: "Invalid webhook installation" })));
			return payload.installation ? yield* installation(payload.installation.id) : client;
		})
	};
});
// node_modules/@kjanat/effect-octokit/dist/transport.mjs
/** Parse JSON on EOF. At the byte limit, return text without waiting for another chunk. */
function boundedErrorBody(options) {
	const { maxBytes, timeout: timeout$1 } = options;
	if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) throw new RangeError("Invalid error body limit");
	const decode = (response) => {
		if (maxBytes === 0) return undefined_;
		const read = acquireUseRelease(make$15(), (scope) => provide(readErrorBody(response, maxBytes), scope), (scope, exit) => forkDetach(close(scope, exit), { startImmediately: true }));
		return (timeout$1 === void 0 ? read : read.pipe(timeout(timeout$1))).pipe(catchDefect((defect) => defect instanceof TypeError ? undefined_ : die(defect)), orElseSucceed(() => void 0));
	};
	return Object.assign(decode, { prefixMessage });
}
const readErrorBody = fnUntraced(function* (response, maxBytes) {
	const pull = yield* toPull(response.stream);
	const next = catchDone(pull, () => undefined_);
	const decoder = new TextDecoder();
	let remaining = maxBytes;
	let body = "";
	while (remaining > 0) {
		const chunks = yield* next;
		if (!chunks) break;
		for (const chunk of chunks) {
			const bytes = chunk.subarray(0, remaining);
			remaining -= bytes.byteLength;
			body += decoder.decode(bytes, { stream: true });
			if (remaining === 0) break;
		}
	}
	const prefix = body + decoder.decode();
	if (remaining > 0) {
		if (!prefix) return void 0;
		const diagnostic = parseDiagnostic(prefix);
		if (diagnostic !== prefix) return diagnostic;
	}
	const message = prefixMessage(prefix);
	if (message !== void 0) messages.set(response, message);
	return prefix;
});
function parseDiagnostic(body) {
	try {
		return JSON.parse(body);
	} catch {
		return body;
	}
}
function prefixMessage(prefix) {
	if (!prefix.trimStart().startsWith("{")) return;
	let depth = 0;
	for (const token of prefix.matchAll(/"(?:[^"\\]|\\.)*(?:"|$)|[{}[\]]/g)) {
		const value = token[0];
		if (value === "{" || value === "[") depth++;
		else if (value === "}" || value === "]") depth--;
		else if (depth === 1 && parseDiagnostic(value) === "message") {
			const match = /^\s*:\s*"((?:[^"\\]|\\.)*)/.exec(prefix.slice(token.index + value.length));
			if (!match) continue;
			const message = parseDiagnostic(`"${match[1].replace(/(^|[^\\])((?:\\\\)*)\\u[\da-fA-F]{0,3}$/, "$1$2")}"`);
			return typeof message === "string" ? message : void 0;
		}
	}
}
fnUntraced(function* (fetch, location) {
	const url = URL.parse(location);
	if (url?.protocol !== "https:" || url.username || url.password) return yield* new GitHubError({ message: "Invalid signed download URL" });
	const request = yield* scopedFetch(fetch, 6e4);
	return yield* tryPromise({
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
// packages/github/src/origins.ts
const githubApiOrigin = "https://api.github.com";
const githubUploadsOrigin = "https://uploads.github.com";
const githubUserAgent = "beepboop";
// packages/github/src/execute.ts
const githubApiVersion = "2026-03-10";
function rateLimited(message, type) {
	return type === "RATE_LIMITED" || re2(/rate limit|HTTP 429/i).test(message);
}
function detailOf(body) {
	if (typeof body === "object" && body !== null && "message" in body) return String(body.message);
	if (typeof body === "string") return body.slice(0, 200);
	return body === void 0 ? "" : JSON.stringify(body)?.slice(0, 200) ?? "";
}
var ServerError = class extends TaggedError("ServerError") {};
function githubRejectionProblem(status, message, retryAt) {
	if (retryAt !== void 0) return {
		code: "upstream",
		service: "github",
		retryable: true
	};
	if (status === 401 || status === 403) return {
		code: "forbidden",
		reason: message
	};
	return {
		code: "precondition",
		diagnostics: [preconditionDiagnostic(message)]
	};
}
var GitHubRejection = class extends DomainError {
	status;
	retryAt;
	constructor(status, message, retryAt) {
		super({
			problem: githubRejectionProblem(status, message, retryAt),
			message
		});
		this.status = status;
		this.retryAt = retryAt;
	}
};
const makeGitHubClient = fnUntraced(function* (transport, { timeoutMs = 2e4, ...options } = {}, auth) {
	const clientOptions = {
		baseUrl: githubApiOrigin,
		apiVersion: githubApiVersion,
		userAgent: githubUserAgent,
		headers: { "content-type": "application/json" },
		decodeErrorBody: boundedErrorBody({
			maxBytes: 8192,
			timeout: "2 seconds"
		}),
		...options,
		fetch: yield* scopedFetch((input, init) => transport(input, {
			...init,
			redirect: "follow"
		}), timeoutMs)
	};
	if (typeof auth === "object") return (yield* makeApp({
		...auth,
		clientOptions
	})).client;
	return yield* makeGitHub({
		...clientOptions,
		auth: auth || options.auth
	});
});
const execute = fn("GitHub.request")(function* (transport, operation, token, send, { readOnlyGraphql = false, baseUrl = githubApiOrigin } = {}) {
	const clock = yield* Clock;
	let description = operation.split("?")[0] ?? operation;
	const method = operation.split(" ", 1)[0];
	const safeRead = method === "GET" || readOnlyGraphql;
	const maxAttempts = 3;
	let attempt = 0;
	return yield* gen(function* () {
		attempt++;
		return yield* send(yield* makeGitHubClient(transport, {
			baseUrl,
			beforeRequest: (request) => sync$1(() => {
				description = `${request.method} ${new URL(request.url).pathname}`;
				return request;
			}),
			afterResponse: (response) => response.status === 404 && method === "GET" || safeRead && response.status >= 500 && attempt < maxAttempts ? fail$2(new GitHubError({
				message: "GitHub request rejected",
				status: response.status,
				headers: response.headers
			})) : void_$1
		}, token).pipe(mapError$2(() => invalid("Invalid GitHub client configuration")))).pipe(catch_$1((error) => {
			if (error instanceof DomainError) return fail$2(error);
			const { status, headers } = error;
			if (status === void 0) return fail$2(upstream("github", `GitHub unreachable on ${description}`));
			if (status >= 200 && status < 300) return fail$2(upstream("github", `GitHub sent invalid JSON on ${description}`));
			const detail = detailOf(error.data);
			const accepted = headers?.["x-accepted-github-permissions"];
			const message = `GitHub HTTP ${status} on ${description}${detail ? `: ${detail}` : ""}${accepted ? ` (GitHub accepts ${accepted})` : ""}`;
			if (status >= 400 && status < 500 && status !== 408) {
				const now = clock.currentTimeMillisUnsafe();
				const retryAt = status === 429 || status === 403 && rateLimited(message) ? parseRetryAfter(headers?.["retry-after"] ?? "", now) ?? now + 6e4 : void 0;
				return fail$2(new GitHubRejection(status, message, retryAt));
			}
			if (status >= 500 && safeRead) return fail$2(new ServerError({ message }));
			return fail$2(status >= 500 || status === 408 ? upstream("github", message) : domainError({
				code: "precondition",
				diagnostics: [preconditionDiagnostic(message)]
			}, message));
		}));
	}).pipe(scoped, retryTransient({
		attempts: maxAttempts,
		delay: 500,
		while: (failure) => failure._tag === "ServerError"
	}), catchTag("ServerError", ({ message }) => upstream("github", message)));
});
// packages/github/src/graphql.ts
function githubGraphql(transport, token, operation, variables) {
	return execute(transport, "POST /graphql", token, (client) => graphql(operation, variables).pipe(provideService(GitHub, client), catchTags({
		GraphQLSchemaError: (error) => fail$2(error.stage === "variables" ? invalidRequest$1(error.cause) : new DomainError({
			problem: {
				code: "upstream",
				service: "github",
				retryable: true
			},
			message: `GitHub returned an invalid response for GraphQL ${operation.name}`,
			cause: error
		})),
		GitHubGraphQLError: (error) => gen(function* () {
			const reason = error.errors.map((issue) => issue.message).join("; ") || error.message;
			if (error.errors.some((issue) => rateLimited(issue.message, issue.type))) return yield* new GitHubRejection(429, reason, (yield* currentTimeMillis) + 6e4);
			return yield* precondition(reason);
		})
	})), { readOnlyGraphql: operation.kind === "query" });
}
// packages/github/src/events.ts
const workflowEventNames = [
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
Literals(workflowEventNames);
// packages/github/src/run-values.ts
const unknownGitHubValue = String$1.pipe(brand("UnknownGitHubValue"));
function knownOrUnknown(known) {
	return Union([Literals(known), unknownGitHubValue]);
}
const githubRunStatus = knownOrUnknown([
	"requested",
	"in_progress",
	"completed",
	"queued",
	"pending",
	"waiting"
]);
const githubRunConclusion = knownOrUnknown([
	"success",
	"failure",
	"neutral",
	"cancelled",
	"skipped",
	"timed_out",
	"action_required",
	"stale",
	"startup_failure"
]);
knownOrUnknown([
	"requested",
	"in_progress",
	"completed"
]);
const githubRunEvent = knownOrUnknown(workflowEventNames);
// packages/github/src/resources.ts
const identified = mutableStruct({ id: Finite });
const verification = mutableStruct({ verified: Boolean });
mutableStruct({ slug: textSchema });
mutableStruct({
	login: String$1,
	type: String$1,
	id: countSchema
});
mutableStruct({
	id: countSchema,
	account: mutableStruct({
		id: countSchema,
		login: textSchema
	}),
	suspended_at: NullOr(String$1),
	permissions: optional(Record(String$1, String$1))
});
mutableStruct({
	token: textSchema,
	expires_at: optional(String$1)
});
mutableStruct({
	id: countSchema,
	full_name: String$1,
	owner: identified,
	default_branch: textSchema,
	private: Boolean,
	allow_auto_merge: optional(Boolean),
	allow_squash_merge: optional(Boolean),
	allow_merge_commit: optional(Boolean),
	allow_rebase_merge: optional(Boolean)
});
mutableStruct({
	sha: shaSchema,
	commit: mutableStruct({ verification })
});
const gitObjectSchema = mutableStruct({
	sha: shaSchema,
	type: String$1
});
const gitRefSchema = mutableStruct({ object: gitObjectSchema });
mutableStruct({
	object: gitObjectSchema,
	tag: String$1,
	verification: optional(verification)
});
mutableStruct({
	tree: mutableStruct({ sha: shaSchema }),
	parents: mutableArray(mutableStruct({ sha: shaSchema })),
	verification
});
const createdSchema = mutableStruct({ sha: shaSchema });
const repositoryNodeSchema = mutableStruct({ node_id: textSchema });
const gitCommitMessageSchema = mutableStruct({
	message: String$1,
	tree: mutableStruct({ sha: shaSchema }),
	parents: mutableArray(mutableStruct({ sha: shaSchema }))
});
mutableStruct({
	tag: textSchema,
	object: gitObjectSchema,
	sha: shaSchema,
	verification: optional(mutableStruct({
		verified: Boolean,
		reason: optional(String$1)
	}))
});
const fileSize = Int.check(isGreaterThanOrEqualTo(0));
const treeEntry = {
	path: textSchema,
	type: textSchema,
	mode: textSchema,
	size: optional(fileSize)
};
mutableStruct({
	truncated: Boolean,
	tree: mutableArray(mutableStruct({
		...treeEntry,
		sha: optional(textSchema)
	}))
});
mutableStruct({
	truncated: Boolean,
	tree: mutableArray(mutableStruct({
		...treeEntry,
		sha: textSchema
	}))
});
mutableStruct({
	encoding: Literals(["base64", "none"]),
	content: String$1,
	sha: optional(textSchema),
	size: fileSize
});
mutableStruct({ name: textSchema });
mutableStruct({ ref: textSchema });
mutableStruct({ type: String$1 });
mutableStruct({
	status: String$1,
	ahead_by: Finite,
	merge_base_commit: mutableStruct({ sha: shaSchema }),
	commits: mutableArray(mutableStruct({
		sha: shaSchema,
		author: NullOr(identified),
		commit: mutableStruct({ verification })
	})),
	files: mutableArray(mutableStruct({
		filename: String$1,
		previous_filename: optional(String$1)
	}))
});
const pullSchema = mutableStruct({
	number: countSchema,
	node_id: textSchema,
	html_url: textSchema,
	state: Literals(["open", "closed"]),
	merged: optional(Boolean),
	merged_by: optional(NullOr(mutableStruct({ id: countSchema }))),
	merged_at: NullOr(String$1),
	title: String$1,
	body: NullOr(String$1),
	assignees: optional(NullOr(mutableArray(mutableStruct({ login: String$1 })))),
	requested_reviewers: optional(NullOr(mutableArray(mutableStruct({ login: String$1 })))),
	head: mutableStruct({
		ref: String$1,
		sha: shaSchema,
		repo: identified
	}),
	auto_merge: optional(NullOr(mutableStruct({ enabled_by: NullOr(mutableStruct({ login: String$1 })) }))),
	base: mutableStruct({
		ref: textSchema,
		repo: mutableStruct({
			id: Finite,
			default_branch: textSchema
		})
	}),
	labels: optional(NullOr(mutableArray(mutableStruct({ name: String$1 }))))
});
mutableStruct({
	event: String$1,
	commit_id: NullOr(String$1)
});
const workflowRunSchema = mutableStruct({
	id: countSchema,
	check_suite_id: optional(NullOr(countSchema)),
	workflow_id: optional(countSchema),
	name: optional(NullOr(String$1)),
	created_at: optional(DateTimeUtcFromString),
	actor: optional(NullOr(identified)),
	repository: identified,
	head_repository: optional(NullOr(identified)),
	display_title: textSchema,
	path: textSchema,
	event: githubRunEvent,
	status: NullOr(githubRunStatus),
	conclusion: NullOr(githubRunConclusion),
	head_sha: shaSchema,
	head_branch: NullOr(String$1),
	run_attempt: countSchema
});
mutableStruct({ workflow_runs: mutableArray(workflowRunSchema) });
mutableStruct({
	total_count: Finite.check(isInt()).check(isGreaterThanOrEqualTo(0)),
	jobs: mutableArray(mutableStruct({
		id: optional(countSchema),
		name: String$1,
		status: githubRunStatus,
		conclusion: NullOr(githubRunConclusion),
		started_at: optional(NullOr(String$1)),
		completed_at: optional(NullOr(String$1)),
		runner_id: optional(NullOr(Finite)),
		steps: optional(NullOr(mutableArray(Unknown)))
	}))
});
NullOr(mutableStruct({ workflow_run_id: optional(countSchema) }));
const githubReleaseAssetStates = [
	"uploaded",
	"open",
	"starter"
];
const releaseAssetSchema = mutableStruct({
	digest: optional(NullOr(String$1)),
	size: optional(Int.check(isGreaterThanOrEqualTo(0))),
	id: countSchema,
	name: textSchema,
	state: Literals(githubReleaseAssetStates),
	content_type: textSchema
});
const uploadedReleaseAssetSchema = mutableStruct({
	id: Finite.check(isInt()),
	name: String$1,
	label: NullOr(String$1),
	digest: NullOr(String$1),
	size: Finite.check(isInt()).check(isGreaterThanOrEqualTo(0)),
	state: Literals(githubReleaseAssetStates)
});
const draftReleaseUploadSchema = mutableStruct({
	id: Finite.check(isInt()),
	draft: Boolean,
	tag_name: String$1,
	upload_url: String$1
});
mutableStruct({
	immutable: optional(Boolean),
	id: countSchema,
	tag_name: String$1,
	target_commitish: String$1,
	draft: Boolean,
	prerelease: Boolean,
	html_url: String$1,
	author: identified,
	assets: mutableArray(releaseAssetSchema)
});
mutableStruct({ body: String$1 });
mutableStruct({
	workflow_run: identified,
	expired: Boolean,
	name: String$1,
	digest: optional(NullOr(String$1)),
	expires_at: NullOr(String$1)
});
mutableStruct({
	total_count: Finite,
	check_runs: mutableArray(mutableStruct({
		id: optional(countSchema),
		head_sha: optional(shaSchema),
		check_suite: optional(NullOr(mutableStruct({ id: countSchema }))),
		name: String$1,
		status: githubRunStatus,
		conclusion: NullOr(githubRunConclusion)
	}))
});
mutableStruct({
	state: Literals([
		"error",
		"failure",
		"pending",
		"success"
	]),
	total_count: Finite
});
// packages/github/src/transport.ts
function restRepository(name) {
	const parts = repositoryNameParts(name);
	return {
		owner: parts?.owner ?? "",
		repo: parts?.repository ?? ""
	};
}
function githubEndpoint(transport, token, route, ...args) {
	return restEndpoint(transport)(token, route, ...args);
}
function restEndpoint(transport, baseUrl = githubApiOrigin) {
	return (token, route, ...args) => execute(transport, route, token, (client) => client.request(route, ...args), { baseUrl }).pipe(flatMap$3((response) => {
		if (response.status === 204) return succeed$2(null);
		if (re2(/json/i).test(response.headers["content-type"] ?? "") && response.data !== void 0) return succeed$2(response.data);
		const data = response.data;
		return try_$1({
			try: () => JSON.parse(data instanceof ArrayBuffer ? new TextDecoder().decode(data) : String(data)),
			catch: () => upstream("github", `GitHub sent invalid JSON on ${route}`)
		});
	}), catchIf$2((error) => route.startsWith("GET ") && error instanceof GitHubRejection && error.status === 404, () => succeed$2(null)));
}
Service()("beepboopbot/github/GitHubTransport");
export { createdSchema, draftReleaseUploadSchema, gitCommitMessageSchema, gitRefSchema, githubEndpoint, githubGraphql, githubUploadsOrigin, makeGitHubClient, pullSchema, repositoryNodeSchema, restRepository, uploadedReleaseAssetSchema };

//# sourceMappingURL=transport-bfc42a47.js.map