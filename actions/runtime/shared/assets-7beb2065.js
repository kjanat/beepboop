// @bun
import { In as fail, M as findAll, Mr as sync, N as re2, P as splitFields, Rn as filterOrFail, Xn as gen, a as awaitWith, ir as mapError, kr as succeed, ma as TaggedError, o as errorMessage, p as precondition, st as decodeUnknownEffect, yn as as } from "./host-environment-cd153f10.js";
import { readFile } from "node:fs/promises";
// packages/kernel/src/schema/decode.ts
function decodeWith(schema, value, reject) {
	return decodeUnknownEffect(schema, { errors: "all" })(value).pipe(mapError(reject));
}
function parseWith(reject) {
	return (schema, value) => decodeWith(schema, value, reject);
}
// node_modules/ansispeck/dist/internal.js
const e = `\x1B[39m`;
const t = `\x1B[49m`;
const n = `\x1B[22m`;
function r(e) {
	return `[${e}m`;
}
const i = (e) => `[38;5;${e}m`;
const a = (e) => `[48;5;${e}m`;
const o = (e, t, n) => `[38;2;${e};${t};${n}m`;
const s = (e, t, n) => `[48;2;${e};${t};${n}m`;
function c(e) {
	let t = e.replace(`#`, ``);
	t.length === 3 && (t = t.replace(/[\da-f]/gi, `$&$&`));
	let n = parseInt(t, 16);
	return `${n >> 16 & 255};${n >> 8 & 255};${n & 255}`;
}
const l = (e) => `[38;2;${c(e)}m`;
const u = (e) => `[48;2;${c(e)}m`;
const d = RegExp(`\x1B\\[[0-?]*[ -/]*m|\x1B\\][\\s\\S]*?(?:\\x07|\x1B\\\\)`, `g`);
function f(e) {
	return (`` + e).replace(d, ``);
}
const p = (e) => `` + e;
function ee(e, t, n = e, r = e.length < t.length ? e.length : t.length) {
	let i = r + t.length;
	return (a) => {
		let o = `` + a;
		if (o.length >= i) {
			let e = o.indexOf(t, r);
			if (~e) {
				let r = ``, i = 0;
				do
					r += o.substring(i, e) + n, i = e + t.length, e = o.indexOf(t, i);
				while (~e);
				o = r + o.substring(i);
			}
		}
		return e + o + t;
	};
}
function m(e, t) {
	let n = e[0] ?? ``;
	for (let r = 0; r < t.length; r++) n += String(t[r]) + (e[r + 1] ?? ``);
	return n;
}
function h(e) {
	return (t, ...n) => {
		if (typeof t == `object` && `raw` in t) {
			let r = m(t, n);
			return e(r, r);
		}
		let r = String(t);
		return e(r, n[0] === void 0 ? r : String(n[0]));
	};
}
const g = (e, t) => `\x1B]8;;` + e + `\x1B\\` + t + `\x1B]8;;\x1B\\`;
function _(i) {
	let a = r(0), o = r(4), s = r(24), c = i(r(90), e);
	return {
		reset: i(a, a),
		bold: i(r(1), n, n + r(1)),
		dim: i(r(2), n, n + r(2)),
		italic: i(r(3), r(23)),
		underline: i(o, s),
		blink: i(r(5), r(25)),
		inverse: i(r(7), r(27)),
		hidden: i(r(8), r(28)),
		strikethrough: i(r(9), r(29)),
		doubleUnderline: i(r(21), s, void 0, o.length),
		overline: i(r(53), r(55)),
		black: i(r(30), e),
		blue: i(r(34), e),
		cyan: i(r(36), e),
		gray: c,
		grey: c,
		green: i(r(32), e),
		magenta: i(r(35), e),
		red: i(r(31), e),
		white: i(r(37), e),
		yellow: i(r(33), e),
		bgBlack: i(r(40), t),
		bgBlue: i(r(44), t),
		bgCyan: i(r(46), t),
		bgGreen: i(r(42), t),
		bgMagenta: i(r(45), t),
		bgRed: i(r(41), t),
		bgWhite: i(r(47), t),
		bgYellow: i(r(43), t),
		blackBright: i(r(90), e),
		blueBright: i(r(94), e),
		cyanBright: i(r(96), e),
		greenBright: i(r(92), e),
		magentaBright: i(r(95), e),
		redBright: i(r(91), e),
		whiteBright: i(r(97), e),
		yellowBright: i(r(93), e),
		bgBlackBright: i(r(100), t),
		bgBlueBright: i(r(104), t),
		bgCyanBright: i(r(106), t),
		bgGreenBright: i(r(102), t),
		bgMagentaBright: i(r(105), t),
		bgRedBright: i(r(101), t),
		bgWhiteBright: i(r(107), t),
		bgYellowBright: i(r(103), t)
	};
}
const v = globalThis.process;
const y = {
	argv: v?.argv ?? [],
	env: ((e, t) => new Proxy({}, { get: (n, r) => {
		if (typeof r == `string` && t(r)) try {
			return e[r];
		} catch {
			return;
		}
	} }))(v?.env ?? {}, (e) => {
		let t = Reflect.get(globalThis, `Deno`);
		if (typeof t != `object` || !t) return !0;
		let n = Reflect.get(t, `permissions`);
		if (typeof n != `object` || !n) return !0;
		let r = Reflect.get(n, `querySync`);
		if (typeof r != `function`) return !0;
		let i = Reflect.apply(r, n, [{
			name: `env`,
			variable: e
		}]);
		return typeof i == `object` && !!i && Reflect.get(i, `state`) === `granted`;
	}),
	get isTTY() {
		return v?.stdout?.isTTY === !0;
	},
	platform: v?.platform
};
const b = ({ argv: e, env: t, isTTY: n, platform: r }) => t.FORCE_COLOR || e.includes(`--color`) ? !0 : t.NO_COLOR || e.includes(`--no-color`) ? !1 : !!(r === `win32` || t.CI || n && t.TERM !== `dumb`);
const x = () => b(y);
const S = ({ argv: e, env: t, isTTY: n }) => e.includes(`--no-hyperlinks`) ? !1 : e.includes(`--hyperlinks`) ? !0 : !t.NO_HYPERLINKS && !!(t.FORCE_HYPERLINKS || n && t.TERM !== `dumb`);
const C = () => S(y);
function w(e, t) {
	if (!Number.isSafeInteger(t) || t < 0) throw RangeError(`count must be a non-negative safe integer`);
	return e.repeat(t);
}
const T = (e = 1) => w(` `, e);
const E = (e = 1) => w(`	`, e);
const D = p;
function O(n = x(), r = n) {
	let c = n ? ee : () => D;
	return {
		..._(c),
		isColorSupported: n,
		isHyperlinkSupported: r,
		link: h(r ? g : (e, t) => t),
		space: T,
		tab: E,
		fg256: (t) => c(i(t), e),
		bg256: (e) => c(a(e), t),
		rgb: (t, n, r) => c(o(t, n, r), e),
		bgRgb: (e, n, r) => c(s(e, n, r), t),
		hex: (t) => c(l(t), e),
		bgHex: (e) => c(u(e), t)
	};
}
const k = O(x(), C());
k.bg256;
k.bgBlack;
k.bgBlackBright;
k.bgBlue;
k.bgBlueBright;
k.bgCyan;
k.bgCyanBright;
k.bgGreen;
k.bgGreenBright;
k.bgHex;
k.bgMagenta;
k.bgMagentaBright;
k.bgRed;
k.bgRedBright;
k.bgRgb;
k.bgWhite;
k.bgWhiteBright;
k.bgYellow;
k.bgYellowBright;
k.black;
k.blackBright;
k.blink;
k.blue;
k.blueBright;
k.bold;
k.cyan;
k.cyanBright;
k.dim;
k.doubleUnderline;
k.fg256;
k.gray;
k.grey;
k.green;
k.greenBright;
k.hex;
k.hidden;
k.inverse;
const he = k.isColorSupported;
k.isHyperlinkSupported;
k.italic;
k.link;
k.magenta;
k.magentaBright;
k.overline;
k.red;
k.redBright;
k.reset;
k.rgb;
k.strikethrough;
k.underline;
k.white;
k.whiteBright;
k.yellow;
k.yellowBright;
// node_modules/@kjanat/dreamcli/dist/core-fbe00be8.mjs
const OMIT = Symbol(`omit`);
function project(e, t) {
	switch (typeof e) {
		case `string`:
		case `number`:
		case `boolean`: return e;
		case `bigint`: return String(e);
		case `undefined`:
		case `function`:
		case `symbol`: return OMIT;
	}
	if (e === null) return null;
	if (t.has(e)) return OMIT;
	try {
		let n = Reflect.get(e, `toJSON`);
		if (typeof n == `function`) {
			let r = Reflect.apply(n, e, []);
			return r === e ? projectStructure(e, t) : project(r, t);
		}
		return projectStructure(e, t);
	} catch {
		return OMIT;
	}
}
function projectStructure(e, t) {
	t.add(e);
	try {
		return Array.isArray(e) ? e.map((e) => {
			let n = project(e, t);
			return n === OMIT ? null : n;
		}) : projectRecord(e, t);
	} finally {
		t.delete(e);
	}
}
function projectRecord(e, t) {
	let n = {};
	for (let [r, i] of Object.entries(e)) {
		let e = project(i, t);
		e !== OMIT && (n[r] = e);
	}
	return n;
}
function toJsonSafeRecord(e) {
	return projectRecord(e, /* @__PURE__ */ new WeakSet());
}
var CLIError = class extends Error {
	name = `CLIError`;
	code;
	exitCode;
	suggest;
	details;
	constructor(e, t) {
		super(e, t.cause === void 0 ? void 0 : { cause: t.cause }), this.code = t.code, this.exitCode = t.exitCode ?? 1, this.suggest = t.suggest, this.details = t.details;
	}
	toJSON() {
		return {
			name: this.name,
			code: this.code,
			message: this.message,
			exitCode: this.exitCode,
			...this.suggest !== void 0 && { suggest: this.suggest },
			...this.details !== void 0 && { details: toJsonSafeRecord(this.details) }
		};
	}
};
var ParseError = class extends CLIError {
	name = `ParseError`;
	constructor(e, t) {
		super(e, {
			...t,
			exitCode: t.exitCode ?? 2
		});
	}
};
var ValidationError = class extends CLIError {
	name = `ValidationError`;
	constructor(e, t) {
		super(e, {
			...t,
			exitCode: t.exitCode ?? 2
		});
	}
};
function isValidationError(e) {
	return e instanceof ValidationError;
}
const BUILTIN_SPECS = {
	help: {
		long: [`--help`],
		short: [`-h`],
		description: `Show this help message and exit`
	},
	json: {
		long: [`--json`],
		short: [],
		description: `Emit machine-readable JSON output`
	},
	quiet: {
		long: [`--quiet`],
		short: [`-q`],
		description: `Suppress informational output`
	}
};
function builtinSpelling(e) {
	return BUILTIN_SPECS[e].long[0] ?? BUILTIN_SPECS[e].short[0] ?? e;
}
const BUILTIN_NAMES = [
	`help`,
	`json`,
	`quiet`
];
const DEFAULT_BUILTINS = {
	help: `on`,
	json: `on`,
	quiet: `on`
};
function builtinEnabled(e, t) {
	return (e?.[t] ?? `on`) === `on`;
}
function builtinFlagForms(e) {
	let t = BUILTIN_SPECS[e];
	return [...t.short, ...t.long].join(`, `);
}
function builtinTokens(e) {
	let t = BUILTIN_SPECS[e];
	return [...t.long, ...t.short].map((e) => e.replace(/^-+/, ``));
}
function readBuiltinMode(e, t) {
	let n = e[t];
	if (n === void 0 || n === `on` || n === `off`) return n ?? `on`;
	throw new CLIError(`Built-in '${t}' must be 'on' or 'off'`, {
		code: `INVALID_SCHEMA`,
		details: {
			builtin: t,
			value: n
		},
		suggest: `Pass { ${t}: 'off' } to release the flag, or omit the key to keep it on`
	});
}
function normalizeBuiltins(e) {
	return e === void 0 ? DEFAULT_BUILTINS : {
		help: readBuiltinMode(e, `help`),
		json: readBuiltinMode(e, `json`),
		quiet: readBuiltinMode(e, `quiet`)
	};
}
const boundaries = /* @__PURE__ */ new WeakMap();
const operands = /* @__PURE__ */ new WeakMap();
const sourceIndices = /* @__PURE__ */ new WeakMap();
function trackArgvToken(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let [r, i] of e.entries()) i === t && n.set(r, r);
	if (n.size === 0) return e;
	let r = sliceArgv(e, 0);
	return sourceIndices.set(r, n), r;
}
function argvSourceIndex(e, t) {
	return sourceIndices.get(e)?.get(t);
}
function copyArgvSourceIndex(e, t, n) {
	let r = sourceIndices.get(e);
	r === void 0 ? sourceIndices.set(e, /* @__PURE__ */ new Map([[t, n]])) : r.set(t, n);
}
function isHyphenOperand(e, t) {
	return operands.get(e)?.has(t) === !0;
}
function includesBeforeSeparator(e, t) {
	for (let [n, r] of e.entries()) if (!isHyphenOperand(e, n)) {
		if (r === `--`) return !1;
		if (r === t) return !0;
	}
	return !1;
}
function markHyphenOperand(e, t) {
	let n = operands.get(e);
	n ? n.add(t) : operands.set(e, /* @__PURE__ */ new Set([t]));
}
function pushArgvToken(e, t, n, r) {
	isHyphenOperand(t, n) && markHyphenOperand(e, e.length);
	let i = argvSourceIndex(t, n);
	i !== void 0 && copyArgvSourceIndex(e, e.length, i), e.push(r);
}
function markArgvBoundaries(e, t) {
	t.size > 0 && boundaries.set(e, t);
}
function hasArgvBoundary(e, t) {
	return boundaries.get(e)?.has(t) === !0;
}
function adjacentArgvValue(e, t) {
	return hasArgvBoundary(e, t + 1) ? void 0 : e[t + 1];
}
function sliceArgv(e, t, n) {
	let r = e.slice(t, n), i = t < 0 ? Math.max(0, e.length + t) : t, a = i + r.length, o = boundaries.get(e);
	if (o !== void 0) {
		let e = /* @__PURE__ */ new Set();
		for (let t of o) t >= i && t <= a && e.add(t - i);
		markArgvBoundaries(r, e);
	}
	for (let t of operands.get(e) ?? []) t >= i && t < a && markHyphenOperand(r, t - i);
	for (let [t, n] of sourceIndices.get(e) ?? []) t >= i && t < a && copyArgvSourceIndex(r, t - i, n);
	return r;
}
function sliceArgvHead(e, t) {
	return sliceArgv(e, 0, t);
}
function mapRetainedArgvEdges(e, t, n) {
	let r = 0, i = Math.min(e.length, t.length);
	for (; r < i && e[r] === t[r];) r++;
	let a = r === e.length && r === t.length, o = e.length, s = t.length;
	for (; o > r && s > r && e[o - 1] === t[s - 1];) o--, s--;
	let c = /* @__PURE__ */ new Map(), l = /* @__PURE__ */ new Map();
	function u(e, t) {
		return JSON.stringify([e[t - 1], e[t]]);
	}
	for (let t of n) a || t < r ? c.set(t, t) : t > o ? c.set(t, t + s - o) : t > 0 && t < e.length && l.set(u(e, t), {
		original: [],
		rewritten: []
	});
	if (l.size === 0) return c;
	function d(e, t, n) {
		for (let i = Math.max(1, r); i <= t && i < e.length; i++) l.get(u(e, i))?.[n].push(i);
	}
	d(e, o, `original`), d(t, s, `rewritten`);
	for (let e of l.values()) if (e.original.length === e.rewritten.length) for (let [t, n] of e.rewritten.entries()) {
		let r = e.original[t];
		r !== void 0 && c.set(r, n);
	}
	return c;
}
function copyTransformedArgv(e, t) {
	let n = [...t], r = boundaries.get(e), i = operands.get(e);
	if (r === void 0 && i === void 0) return n;
	let a = mapRetainedArgvEdges(e, n, /* @__PURE__ */ new Set([...r ?? [], ...i ?? []])), o = /* @__PURE__ */ new Set();
	for (let e of r ?? []) {
		let t = a.get(e);
		t !== void 0 && o.add(t);
	}
	markArgvBoundaries(n, o);
	for (let e of i ?? []) {
		let t = a.get(e);
		t !== void 0 && markHyphenOperand(n, t);
	}
	return n;
}
function removeArgvToken(e, t) {
	let n = [...e.slice(0, t), ...e.slice(t + 1)], r = /* @__PURE__ */ new Set([t]);
	for (let n of boundaries.get(e) ?? []) r.add(n > t ? n - 1 : n);
	markArgvBoundaries(n, r);
	for (let r of operands.get(e) ?? []) r !== t && markHyphenOperand(n, r > t ? r - 1 : r);
	return n;
}
function extractConfigFlag(e, t = !1) {
	let n = [], r = /* @__PURE__ */ new Set(), i, a = !1;
	for (let o = 0; o < e.length; o += 1) {
		hasArgvBoundary(e, o) && r.add(n.length);
		let s = e[o];
		if (s !== void 0) {
			if (isHyphenOperand(e, o)) pushArgvToken(n, e, o, s);
			else {
				if (s === `--`) {
					n.push(...e.slice(o));
					break;
				}
				if (t && s === `--no-config`) r.add(n.length), a = !0;
				else if (i === void 0 && s.startsWith(`--config=`)) {
					let t = s.slice(9);
					if (t.length > 0) {
						i = t, r.add(n.length);
						continue;
					}
					pushArgvToken(n, e, o, s);
				} else if (i === void 0 && s === `--config`) {
					let t = e[o + 1];
					if (t !== void 0 && !t.startsWith(`-`) && t !== `--`) {
						i = t, r.add(n.length), o += 1;
						continue;
					}
					pushArgvToken(n, e, o, s);
				} else pushArgvToken(n, e, o, s);
			}
		}
	}
	return hasArgvBoundary(e, e.length) && r.add(n.length), markArgvBoundaries(n, r), {
		configPath: i,
		filteredArgv: n,
		...a ? { skipDiscovery: !0 } : {},
		...a && i !== void 0 ? { error: new ParseError(`Cannot use --config with --no-config`, { code: `INVALID_VALUE` }) } : {}
	};
}
function formatDiagnosticValue(e) {
	if (typeof e == `string`) return e;
	try {
		let t = JSON.stringify(e);
		if (t !== void 0) return t;
	} catch {}
	try {
		return String(e);
	} catch {
		return `<unprintable>`;
	}
}
function diagnosticValue(e, t) {
	return e ? {
		kind: `redacted`,
		text: `<redacted>`
	} : {
		kind: `visible`,
		value: t,
		text: formatDiagnosticValue(t)
	};
}
function validateNumberConstraints(e, t) {
	if (Number.isNaN(e) || (t?.finite ?? !0) && !Number.isFinite(e)) return { kind: `finite` };
	if (t?.int === !0 && !Number.isInteger(e)) return { kind: `int` };
	if (t?.min !== void 0 && e < t.min) return {
		kind: `min`,
		bound: t.min
	};
	if (t?.max !== void 0 && e > t.max) return {
		kind: `max`,
		bound: t.max
	};
}
function describeNumberConstraintViolation(e) {
	switch (e.kind) {
		case `finite`: return `must be a finite number`;
		case `int`: return `must be an integer`;
		case `min`: return `must be >= ${e.bound}`;
		case `max`: return `must be <= ${e.bound}`;
	}
}
function assertNumberConstraints(e) {
	if (e.min !== void 0 && !Number.isFinite(e.min)) throw RangeError(`number constraint 'min' must be a finite number (got ${e.min}); omit it for no lower bound`);
	if (e.max !== void 0 && !Number.isFinite(e.max)) throw RangeError(`number constraint 'max' must be a finite number (got ${e.max}); omit it for no upper bound`);
	if (e.min !== void 0 && e.max !== void 0 && e.min > e.max) throw RangeError(`number constraint 'min' (${e.min}) must not exceed 'max' (${e.max})`);
}
function validateStringConstraints(e, t) {
	if (t !== void 0) {
		if (t.nonEmpty === !0 && e.length === 0) return { kind: `nonEmpty` };
		if (t.minLength !== void 0 && e.length < t.minLength) return {
			kind: `minLength`,
			bound: t.minLength
		};
		if (t.maxLength !== void 0 && e.length > t.maxLength) return {
			kind: `maxLength`,
			bound: t.maxLength
		};
		if (t.pattern !== void 0 && (t.pattern.lastIndex = 0, !t.pattern.test(e))) return {
			kind: `pattern`,
			pattern: String(t.pattern)
		};
	}
}
function describeStringConstraintViolation(e) {
	switch (e.kind) {
		case `nonEmpty`: return `must not be empty`;
		case `minLength`: return `must be at least ${e.bound} characters`;
		case `maxLength`: return `must be at most ${e.bound} characters`;
		case `pattern`: return `must match ${e.pattern}`;
	}
}
function stringConstraintDetails(e) {
	return {
		constraint: e.kind,
		...`bound` in e ? { bound: e.bound } : {},
		...`pattern` in e ? { pattern: e.pattern } : {}
	};
}
function assertStringConstraints(e) {
	for (let t of [`minLength`, `maxLength`]) {
		let n = e[t];
		if (n !== void 0 && (!Number.isInteger(n) || n < 0)) throw RangeError(`string constraint '${t}' must be a non-negative integer (got ${n}); omit it for no bound`);
	}
	if (e.minLength !== void 0 && e.maxLength !== void 0 && e.minLength > e.maxLength) throw RangeError(`string constraint 'minLength' (${e.minLength}) must not exceed 'maxLength' (${e.maxLength})`);
}
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;
function parseDateValue(e, t) {
	if (e instanceof Date) return validateDateBounds(e, t);
	if (typeof e != `string`) throw Error(`Invalid date: expected an ISO-8601 string`);
	let n = ISO_DATE_PATTERN.exec(e);
	if (n === null) throw Error(`Invalid date: expected ISO-8601 (e.g. 2026-07-10 or 2026-07-10T14:30:00Z)`);
	let [, r, i, a, o, s, c] = n, l = Number(r), u = Number(i), d = Number(a);
	if (u < 1 || u > 12) throw Error(`Invalid date: month must be 01-12`);
	if (d < 1 || d > daysInMonth(l, u)) throw Error(`Invalid date: not a real calendar date`);
	if (o !== void 0 && Number(o) > 23) throw Error(`Invalid date: hours must be 00-23`);
	if (s !== void 0 && Number(s) > 59) throw Error(`Invalid date: minutes must be 00-59`);
	if (c !== void 0 && Number(c) > 59) throw Error(`Invalid date: seconds must be 00-59`);
	let f = n[4] !== void 0, p = n[8] !== void 0, m = new Date(f && !p ? `${e}Z` : e);
	if (Number.isNaN(m.getTime())) throw Error(`Invalid date`);
	return validateDateBounds(m, t);
}
function daysInMonth(e, t) {
	return new Date(Date.UTC(e, t, 0)).getUTCDate();
}
function validateDateBounds(e, t) {
	if (Number.isNaN(e.getTime())) throw Error(`Invalid date`);
	if (t?.min !== void 0 && e.getTime() < t.min.getTime()) throw Error(`Date is before the earliest allowed ${t.min.toISOString()}`);
	if (t?.max !== void 0 && e.getTime() > t.max.getTime()) throw Error(`Date is after the latest allowed ${t.max.toISOString()}`);
	return e;
}
function parseUrlValue(e, t) {
	if (typeof e != `string` && !(e instanceof URL)) throw Error(`Invalid URL: expected a URL string`);
	let n;
	try {
		n = e instanceof URL ? e : new URL(e);
	} catch {
		throw Error(`Invalid URL`);
	}
	if (t?.protocols !== void 0) {
		let e = n.protocol.replace(/:$/, ``);
		if (!t.protocols.includes(e)) throw Error(`URL protocol is not allowed. Allowed: ${t.protocols.join(`, `)}`);
	}
	return n;
}
const DURATION_UNITS = {
	ms: 1,
	s: 1e3,
	m: 6e4,
	h: 36e5,
	d: 864e5
};
function parseDurationValue(e) {
	if (typeof e == `number`) {
		if (!Number.isFinite(e) || e < 0) throw Error(`Invalid duration: must be a non-negative number`);
		return e;
	}
	if (typeof e != `string` || e.length === 0) throw Error(`Invalid duration: expected e.g. 30s, 5m, 1h30m, or 250ms`);
	if (/^\d+(?:\.\d+)?$/.test(e)) return Number(e);
	let t = /(\d+(?:\.\d+)?)(ms|s|m|h|d)/gy, n = 0, r = 0;
	for (let i of e.matchAll(t)) {
		let [e, t, a] = i, o = a === void 0 ? void 0 : DURATION_UNITS[a];
		if (t === void 0 || o === void 0) break;
		n += Number(t) * o, r += e.length;
	}
	if (r !== e.length || r === 0) throw Error(`Invalid duration: expected e.g. 30s, 5m, 1h30m, or 250ms`);
	return n;
}
const BYTE_UNITS = {
	b: 1,
	kb: 1024,
	mb: 1024 ** 2,
	gb: 1024 ** 3,
	tb: 1024 ** 4
};
function parseBytesValue(e) {
	if (typeof e == `number`) {
		if (!Number.isFinite(e) || e < 0) throw Error(`Invalid size: must be a non-negative number`);
		return e;
	}
	if (typeof e != `string` || e.length === 0) throw Error(`Invalid size: expected e.g. 512mb, 1.5gb, or 64kb`);
	let t = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|tb)?$/i.exec(e);
	if (t === null || t[1] === void 0) throw Error(`Invalid size: expected e.g. 512mb, 1.5gb, or 64kb`);
	let n = (t[2] ?? `b`).toLowerCase(), r = BYTE_UNITS[n];
	if (r === void 0) throw Error(`Invalid size: unknown unit`);
	return Math.round(Number(t[1]) * r);
}
function buildPathChecks(e) {
	if (!(e === void 0 || e.mustExist !== !0 && e.type === void 0)) return {
		mustExist: e.mustExist ?? !0,
		type: e.type,
		create: e.type === `directory` && e.create === !0
	};
}
const STRING_TYPE_FAILURE = {
	ok: !1,
	failure: {
		kind: `type`,
		expected: `string`
	}
};
const NUMBER_TYPE_FAILURE = {
	ok: !1,
	failure: {
		kind: `type`,
		expected: `number`
	}
};
const BOOLEAN_TYPE_FAILURE = {
	ok: !1,
	failure: {
		kind: `type`,
		expected: `boolean`
	}
};
const stringCodec = {
	name: `string`,
	decode(e, t) {
		return typeof e == `string` ? {
			ok: !0,
			value: e
		} : t === `prompt` || t === `config` && (typeof e == `number` || typeof e == `boolean`) ? {
			ok: !0,
			value: String(e)
		} : STRING_TYPE_FAILURE;
	}
};
const strictStringCodec = {
	name: `string`,
	decode(e) {
		return typeof e == `string` ? {
			ok: !0,
			value: e
		} : STRING_TYPE_FAILURE;
	}
};
const numberCodec = {
	name: `number`,
	decode(e) {
		if (typeof e == `number`) return Number.isNaN(e) ? NUMBER_TYPE_FAILURE : {
			ok: !0,
			value: e
		};
		if (typeof e == `string` && e.trim() !== ``) {
			let t = Number(e);
			if (!Number.isNaN(t)) return {
				ok: !0,
				value: t
			};
		}
		return NUMBER_TYPE_FAILURE;
	}
};
const booleanCodec = {
	name: `boolean`,
	decode(e, t) {
		if (t === `token`) return e === `true` || e === `1` ? {
			ok: !0,
			value: !0
		} : e === `false` || e === `0` ? {
			ok: !0,
			value: !1
		} : BOOLEAN_TYPE_FAILURE;
		if (typeof e == `boolean`) return {
			ok: !0,
			value: e
		};
		if (typeof e == `string`) {
			let n = e.toLowerCase();
			if (n === `true` || n === `1` || n === `yes` || t === `prompt` && n === `y`) return {
				ok: !0,
				value: !0
			};
			if (n === `false` || n === `0` || n === `no` || n === `` || t === `prompt` && n === `n`) return {
				ok: !0,
				value: !1
			};
		}
		return BOOLEAN_TYPE_FAILURE;
	}
};
function enumCodec(e) {
	return {
		name: `enum`,
		enumValues: e,
		decode(t) {
			return typeof t == `string` && e?.includes(t) === !0 ? {
				ok: !0,
				value: t
			} : {
				ok: !1,
				failure: {
					kind: `enum`,
					enumValues: e
				}
			};
		}
	};
}
const passthroughCodec = {
	name: `custom`,
	parseFn: void 0,
	decode(e) {
		return {
			ok: !0,
			value: e
		};
	}
};
function parsedCodec(e) {
	return {
		name: `custom`,
		parseFn: e,
		decode(t) {
			try {
				return {
					ok: !0,
					value: e(t)
				};
			} catch (e) {
				return {
					ok: !1,
					failure: {
						kind: `thrown`,
						error: e
					}
				};
			}
		}
	};
}
function stringParsedCodec(e) {
	return {
		name: `custom`,
		parseFn: e,
		decode(t) {
			try {
				return {
					ok: !0,
					value: e(typeof t == `string` ? t : String(t))
				};
			} catch (e) {
				return {
					ok: !1,
					failure: {
						kind: `thrown`,
						error: e
					}
				};
			}
		}
	};
}
function decodeValue(e, t, n) {
	let r = e.codec.decode(stdinDecodeInput(e, t, n), n);
	if (!r.ok) return r;
	let i = checkValueConstraints(e.constraints, r.value);
	return i === void 0 ? r : {
		ok: !1,
		failure: i
	};
}
function stdinDecodeInput(e, t, n) {
	return n !== `stdin` || keepsStdinTerminator(e) || typeof t != `string` ? t : stripTerminator(t);
}
function stripTerminator(e) {
	return e.endsWith(`\r
`) ? e.slice(0, -2) : e.endsWith(`
`) || e.endsWith(`\r`) ? e.slice(0, -1) : e;
}
function keepsStdinTerminator(e) {
	return e.codec.name === `string`;
}
function validateDecodedValue(e, t) {
	return checkValueDomain(e.codec, t) ?? checkValueConstraints(e.constraints, t);
}
function checkValueDomain(e, t) {
	switch (e.name) {
		case `string`: return typeof t == `string` ? void 0 : {
			kind: `type`,
			expected: `string`
		};
		case `number`: return typeof t == `number` ? void 0 : {
			kind: `type`,
			expected: `number`
		};
		case `boolean`: return typeof t == `boolean` ? void 0 : {
			kind: `type`,
			expected: `boolean`
		};
		case `enum`: return typeof t == `string` && e.enumValues?.includes(t) === !0 ? void 0 : {
			kind: `enum`,
			enumValues: e.enumValues
		};
		case `custom`: return;
	}
}
function describeValueFailure(e) {
	switch (e.kind) {
		case `type`: return `expected a ${e.expected}`;
		case `enum`: return `expected one of: ${(e.enumValues ?? []).join(`, `)}`;
		case `string-constraint`: return describeStringConstraintViolation(e.violation);
		case `number-constraint`: return describeNumberConstraintViolation(e.violation);
		case `thrown`: return e.error instanceof Error ? e.error.message : String(e.error);
	}
}
function checkValueConstraints(e, t) {
	if (e === void 0) return;
	if (e.kind === `string`) {
		if (typeof t != `string`) return;
		let n = validateStringConstraints(t, e.stringConstraints);
		return n === void 0 ? void 0 : {
			kind: `string-constraint`,
			value: t,
			violation: n
		};
	}
	if (typeof t != `number`) return;
	let n = validateNumberConstraints(t, e.numberConstraints);
	return n === void 0 ? void 0 : {
		kind: `number-constraint`,
		value: t,
		violation: n
	};
}
function makeValue(e, t) {
	return {
		codec: e,
		constraints: t?.constraints,
		standard: t?.standard,
		pathChecks: t?.pathChecks,
		valueHint: t?.valueHint
	};
}
function stringValue(e) {
	return makeValue(stringCodec, { constraints: {
		kind: `string`,
		stringConstraints: e
	} });
}
function strictStringValue() {
	return makeValue(strictStringCodec, { constraints: {
		kind: `string`,
		stringConstraints: void 0
	} });
}
function numberValue(e) {
	return makeValue(numberCodec, { constraints: {
		kind: `number`,
		numberConstraints: e
	} });
}
function booleanValue() {
	return makeValue(booleanCodec);
}
function enumValue(e) {
	return makeValue(enumCodec(e));
}
function customValue(e) {
	return makeValue(parsedCodec(e));
}
function stringParsedValue(e) {
	return makeValue(stringParsedCodec(e));
}
function standardValue(e) {
	return makeValue(passthroughCodec, { standard: e });
}
function passthroughValue() {
	return makeValue(passthroughCodec);
}
function urlValue(e) {
	return makeValue(parsedCodec((t) => parseUrlValue(t, e)), { valueHint: `url` });
}
function pathValue(e) {
	let t = buildPathChecks(e);
	return makeValue(stringCodec, {
		constraints: {
			kind: `string`,
			stringConstraints: void 0
		},
		valueHint: `path`,
		...t === void 0 ? {} : { pathChecks: t }
	});
}
function dateValue(e) {
	return makeValue(parsedCodec((t) => parseDateValue(t, e)), { valueHint: `date` });
}
function durationValue() {
	return makeValue(parsedCodec(parseDurationValue), { valueHint: `duration` });
}
function bytesValue() {
	return makeValue(parsedCodec(parseBytesValue), { valueHint: `size` });
}
function valueDefinitionFields(e) {
	let t = e.constraints, n = e.codec;
	return {
		...t?.kind === `string` && t.stringConstraints !== void 0 ? { stringConstraints: t.stringConstraints } : {},
		...t?.kind === `number` && t.numberConstraints !== void 0 ? { numberConstraints: t.numberConstraints } : {},
		...n.name === `custom` && n.parseFn !== void 0 ? { parseFn: n.parseFn } : {},
		...e.standard === void 0 ? {} : { standard: e.standard },
		...e.pathChecks === void 0 ? {} : { pathChecks: e.pathChecks },
		...e.valueHint === void 0 ? {} : { valueHint: e.valueHint }
	};
}
function flagValueSchema(e) {
	switch (e.kind) {
		case `string`: return scalarValue(e, stringValue(e.stringConstraints));
		case `number`: return scalarValue(e, numberValue(e.numberConstraints));
		case `boolean`: return scalarValue(e, booleanValue());
		case `enum`: return scalarValue(e, enumValue(e.enumValues));
		case `custom`: return scalarValue(e, e.parseFn === void 0 ? passthroughValue() : customValue(e.parseFn));
		case `array`: return elementValue(e, passthroughValue);
		case `keyValue`: return elementValue(e, strictStringValue);
		case `count`: return scalarValue(e, numberValue({
			int: !0,
			min: 0
		}));
	}
}
function flagAggregateStandard(e) {
	return e.aggregateStandard;
}
function argValueSchema(e) {
	switch (e.kind) {
		case `string`: return scalarValue(e, stringValue(e.stringConstraints));
		case `number`: return scalarValue(e, numberValue(e.numberConstraints));
		case `boolean`: return scalarValue(e, booleanValue());
		case `enum`: return scalarValue(e, enumValue(e.enumValues));
		case `custom`: return scalarValue(e, e.parseFn === void 0 ? passthroughValue() : stringParsedValue(e.parseFn));
		case `keyValue`: return argElementValue(e);
	}
}
function argElementValue(e) {
	let t = e.elementSchema === void 0 ? strictStringValue() : argValueSchema(e.elementSchema);
	return t.standard === void 0 && e.standard !== void 0 ? {
		...t,
		standard: e.standard
	} : t;
}
function argAggregateStandard(e) {
	return e.aggregateStandard;
}
function scalarValue(e, t) {
	return {
		...t,
		standard: e.standard,
		pathChecks: e.pathChecks,
		valueHint: e.valueHint
	};
}
function elementValue(e, t) {
	let n = e.elementSchema === void 0 ? t() : flagValueSchema(e.elementSchema);
	return n.standard === void 0 && e.standard !== void 0 ? {
		...n,
		standard: e.standard
	} : n;
}
function valueEnumValues(e) {
	return e?.codec.name === `enum` ? e.codec.enumValues : void 0;
}
const WHOLE = { format: `whole` };
const LINES = { format: `lines` };
const ENV_DEFAULT = {
	format: `delimiter`,
	delimiter: `,`
};
const NAMED_SPLIT_POLICIES = {
	whole: WHOLE,
	lines: LINES,
	json: { format: `json` }
};
const ALLOWED_SPLIT_FORMATS = {
	cli: [`whole`, `delimiter`],
	env: [
		`whole`,
		`delimiter`,
		`json`
	],
	stdin: [
		`whole`,
		`delimiter`,
		`lines`,
		`json`
	]
};
function splitPolicyFromString(e) {
	return Object.hasOwn(NAMED_SPLIT_POLICIES, e) ? NAMED_SPLIT_POLICIES[e] ?? WHOLE : {
		format: `delimiter`,
		delimiter: e
	};
}
function normalizeSplitPolicy(e, t) {
	if (typeof t == `string`) return normalizeSplitPolicyObject(e, splitPolicyFromString(t));
	if (typeof t != `object` || !t) throw new CLIError(`Split policy for ${e} must be a string or object`, {
		code: `INVALID_SCHEMA`,
		details: {
			source: e,
			received: t === null ? `null` : typeof t
		},
		suggest: `Pass a format name, delimiter string, or split-policy object`
	});
	return normalizeSplitPolicyObject(e, t);
}
function normalizeSplitPolicyObject(e, t) {
	let n = t;
	if (typeof n.format != `string`) throw new CLIError(`Split policy for ${e} requires a string format`, {
		code: `INVALID_SCHEMA`,
		details: {
			source: e,
			field: `format`,
			received: typeof n.format
		},
		suggest: `Pass a supported split format`
	});
	let r = ALLOWED_SPLIT_FORMATS[e];
	if (!r.includes(n.format)) throw new CLIError(`Split format '${String(n.format)}' is not available for ${e}`, {
		code: `INVALID_SCHEMA`,
		details: {
			source: e,
			format: n.format,
			allowed: [...r]
		},
		suggest: `Use one of: ${r.filter((e) => e !== `delimiter`).join(`, `)}, or a delimiter string`
	});
	if (n.format !== `delimiter`) return { format: n.format };
	if (typeof n.delimiter != `string`) throw new CLIError(`Split delimiter for ${e} must be a string`, {
		code: `INVALID_SCHEMA`,
		details: {
			source: e,
			format: n.format,
			received: typeof n.delimiter
		},
		suggest: `Pass a delimiter string, for example ','`
	});
	if (n.delimiter.length === 0) throw new CLIError(`Split delimiter for ${e} must not be empty`, {
		code: `INVALID_SCHEMA`,
		details: {
			source: e,
			format: n.format
		},
		suggest: `Pass a non-empty delimiter, for example ','`
	});
	return {
		format: `delimiter`,
		delimiter: n.delimiter
	};
}
function normalizeSplitOptions(e, t) {
	let n = e.cli === void 0 ? void 0 : normalizeSplitPolicy(`cli`, e.cli), r = e.env === void 0 ? t?.env : normalizeSplitPolicy(`env`, e.env), i = e.stdin === void 0 ? t?.stdin : normalizeSplitPolicy(`stdin`, e.stdin);
	return {
		separator: n !== void 0 && n.format === `delimiter` ? n.delimiter : void 0,
		setsSeparator: n !== void 0,
		split: r === void 0 && i === void 0 ? void 0 : {
			env: r,
			stdin: i
		}
	};
}
function splitBindingOf(e, t) {
	return {
		cli: e === void 0 ? WHOLE : {
			format: `delimiter`,
			delimiter: e
		},
		env: t?.env ?? ENV_DEFAULT,
		stdin: t?.stdin ?? LINES
	};
}
const DUPLICATE_KEYS = [
	`first`,
	`last`,
	`error`
];
const ONE = { kind: `one` };
const COUNT = { kind: `count` };
function flagCardinality(e) {
	switch (e.kind) {
		case `array`: return {
			kind: `many`,
			unique: e.unique,
			cliSplit: splitBindingOf(e.separator, e.split).cli
		};
		case `keyValue`: return {
			kind: `entries`,
			duplicateKeys: e.duplicateKeys,
			cliSplit: splitBindingOf(e.separator, e.split).cli
		};
		case `count`: return COUNT;
		case `string`:
		case `number`:
		case `boolean`:
		case `enum`:
		case `custom`: return ONE;
	}
}
function argCardinality(e) {
	return e.kind === `keyValue` ? {
		kind: `entries`,
		duplicateKeys: e.duplicateKeys,
		cliSplit: splitBindingOf(e.separator, e.split).cli
	} : e.variadic ? {
		kind: `many`,
		unique: e.unique,
		cliSplit: splitBindingOf(e.separator, e.split).cli
	} : ONE;
}
function isCollection(e) {
	return e.kind === `many` || e.kind === `entries`;
}
function splitManyText(e, t) {
	switch (e.format) {
		case `whole`: return {
			ok: !0,
			parts: t.length === 0 ? [] : [t]
		};
		case `delimiter`: return {
			ok: !0,
			parts: splitDelimited(t, e.delimiter)
		};
		case `lines`: return {
			ok: !0,
			parts: splitLines(t)
		};
		case `json`: {
			let e = parseJson(t);
			return e.ok ? Array.isArray(e.value) ? {
				ok: !0,
				parts: e.value
			} : {
				ok: !1,
				failure: {
					kind: `json-shape`,
					expected: `array`
				}
			} : e;
		}
	}
}
function splitEntriesText(e, t) {
	if (e.format === `json`) {
		let e = parseJson(t);
		if (!e.ok) return e;
		let n = e.value;
		return typeof n != `object` || !n || Array.isArray(n) ? {
			ok: !1,
			failure: {
				kind: `json-shape`,
				expected: `object`
			}
		} : {
			ok: !0,
			parts: Object.entries(n)
		};
	}
	let n = e.format === `whole` ? t.length === 0 ? [] : [t] : e.format === `lines` ? splitLines(t) : splitDelimited(t, e.delimiter), r = [];
	for (let e of n) {
		let t = splitEntryPair(e);
		if (t === void 0) return {
			ok: !1,
			failure: {
				kind: `pair`,
				raw: e
			}
		};
		r.push(t);
	}
	return {
		ok: !0,
		parts: r
	};
}
function splitEntryPair(e) {
	let t = e.indexOf(`=`);
	if (!(t <= 0)) return [e.slice(0, t), e.slice(t + 1)];
}
function splitDelimited(e, t) {
	return e.split(t).filter((e) => e.length > 0);
}
function splitLines(e) {
	if (e.length === 0) return [];
	let t = e.split(/\r\n|\n|\r/);
	return t.length > 1 && t[t.length - 1] === `` && t.pop(), t;
}
function parseJson(e) {
	try {
		return {
			ok: !0,
			value: JSON.parse(e)
		};
	} catch (e) {
		return {
			ok: !1,
			failure: {
				kind: `json`,
				error: e
			}
		};
	}
}
function dedupe(e) {
	return [...new Set(e)];
}
function foldEntries(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let [r, [i, a]] of e.entries()) {
		if (n.has(i)) {
			if (t === `error`) return {
				ok: !1,
				duplicateKey: i,
				at: r
			};
			if (t === `first`) continue;
		}
		n.set(i, a);
	}
	return {
		ok: !0,
		value: Object.fromEntries(n)
	};
}
function validateDefault(e, t, n, r) {
	switch (t.kind) {
		case `one`: return validateDefaultElement(e, void 0, r);
		case `count`: return typeof r == `number` && Number.isInteger(r) && r >= 0 ? void 0 : {
			kind: `shape`,
			expected: `count`
		};
		case `many`:
			if (!Array.isArray(r)) return {
				kind: `shape`,
				expected: `array`
			};
			for (let [t, n] of r.entries()) {
				let r = validateDefaultElement(e, {
					kind: `index`,
					index: t
				}, n);
				if (r !== void 0) return r;
			}
			return validateDefaultStandard(n, void 0, r);
		case `entries`:
			if (typeof r != `object` || !r || Array.isArray(r)) return {
				kind: `shape`,
				expected: `object`
			};
			for (let [t, n] of Object.entries(r)) {
				let r = validateDefaultElement(e, {
					kind: `key`,
					key: t
				}, n);
				if (r !== void 0) return r;
			}
			return validateDefaultStandard(n, void 0, r);
	}
}
function validateDefaultElement(e, t, n) {
	let r = validateDecodedValue(e, n);
	return r === void 0 ? validateDefaultStandard(e.standard, t, n) : {
		kind: `element`,
		at: t,
		value: n,
		failure: r
	};
}
function validateDefaultStandard(e, t, n) {
	if (e === void 0) return;
	let r = e[`~standard`].validate(n);
	if (!(r instanceof Promise) && r.issues !== void 0) return {
		kind: `standard`,
		at: t,
		value: n,
		issues: r.issues.map((e) => e.message)
	};
}
const VOWEL_INITIAL = /^[aeiou]/i;
function indefiniteArticle(e) {
	return VOWEL_INITIAL.test(e) ? `an` : `a`;
}
function reportableDefaultLocation(e, t) {
	if (`at` in e && e.at !== void 0) return e.at.kind === `index` ? String(e.at.index) : t ? void 0 : e.at.key;
}
function defaultViolationError(e, t, n, r) {
	let i = reportableDefaultLocation(n, r), a = describeDefaultViolation(n);
	return new CLIError(`Default value for ${e}${i === void 0 ? `` : ` at ${i}`} is invalid: ${a}`, {
		code: `INVALID_DEFAULT`,
		details: {
			...t,
			...i === void 0 ? {} : { at: i },
			reason: a
		},
		suggest: `Change the default so it satisfies what ${e} accepts`
	});
}
function describeDefaultViolation(e) {
	switch (e.kind) {
		case `shape`: return e.expected === `count` ? `expected a non-negative integer` : `expected an ${e.expected}`;
		case `element`: return describeValueFailure(e.failure);
		case `standard`: return e.issues.join(`; `);
	}
}
const ENV_INDEX_PLACEHOLDER = `{index}`;
const MAX_INDEXED_ENV_COUNT = 1e4;
function envNameFault(e, t) {
	if (typeof e != `string` || e.length === 0) return `must be a non-empty string`;
	if (e.includes(`=`) || e.includes(`\0`)) return `must not contain '=' or NUL`;
	let n = e.split(ENV_INDEX_PLACEHOLDER), r = n.length - 1;
	if (n.some((e) => e.includes(`{`) || e.includes(`}`))) return `must not contain braces other than the ${ENV_INDEX_PLACEHOLDER} placeholder`;
	if (t && r === 0) return `must contain the ${ENV_INDEX_PLACEHOLDER} placeholder`;
	if (!t && r > 0) return `must not contain the ${ENV_INDEX_PLACEHOLDER} placeholder`;
}
function invalidBindingError(e, t, n) {
	return new CLIError(`Indexed env binding '${e}' ${t}`, {
		code: `INVALID_SCHEMA`,
		details: {
			field: `envIndexed`,
			part: e
		},
		suggest: n
	});
}
function envTemplateMatcher(e) {
	let t = e.length - 1, n = e.reduce((e, t) => e + t.length, 0), r = e[0]?.length ?? 0;
	return (i) => {
		let a = (i.length - n) / t;
		if (a < 1 || !Number.isInteger(a)) return !1;
		let o = i.slice(r, r + a), s = Number(o);
		return Number.isInteger(s) && s >= 0 && s < 1e4 && String(s) === o && e.join(o) === i;
	};
}
function sharedEnvName(e, t) {
	let n = e.split(ENV_INDEX_PLACEHOLDER), r = t.split(ENV_INDEX_PLACEHOLDER);
	if (r.length === 1) return envTemplateMatcher(n)(t) ? t : void 0;
	let i = (e, t) => e.startsWith(t) || t.startsWith(e), a = n.at(-1) ?? ``, o = r.at(-1) ?? ``;
	if (!i(n[0] ?? ``, r[0] ?? ``) || !(a.endsWith(o) || o.endsWith(a))) return;
	let s = envTemplateMatcher(r);
	for (let e = 0; e < MAX_INDEXED_ENV_COUNT; e++) {
		let t = n.join(String(e));
		if (s(t)) return t;
	}
}
function checkEnvNames(e, t, n, r) {
	let i = sharedEnvName(t, n);
	if (i !== void 0) throw invalidBindingError(e, `can name the same variable '${i}' as '${r}'`, `Give the count and every member a distinct variable name at every index`);
}
function normalizeIndexedEnvBinding(e) {
	if (typeof e != `object` || !e) throw new CLIError(`Indexed env binding must be an object`, {
		code: `INVALID_SCHEMA`,
		details: { field: `envIndexed` },
		suggest: `Pass { count, value } or { count, fields } to '.env()'`
	});
	let t = envNameFault(e.count, !1);
	if (t !== void 0) throw invalidBindingError(`count`, t, `Name the variable that holds the number of entries, such as ITEM_COUNT`);
	let n = Object.hasOwn(e, `value`) && e.value !== void 0;
	if (n === (Object.hasOwn(e, `fields`) && e.fields !== void 0)) throw new CLIError(`Indexed env binding needs exactly one of 'value' and 'fields'`, {
		code: `INVALID_SCHEMA`,
		details: { field: `envIndexed` },
		suggest: `Use 'value' for a list of values or 'fields' for a list of records`
	});
	if (n) {
		let t = envNameFault(e.value, !0);
		if (t !== void 0) throw invalidBindingError(`value`, t, `Use a template such as ITEM_${ENV_INDEX_PLACEHOLDER}`);
		let n = e.value;
		return checkEnvNames(`value`, n, e.count, `count`), Object.freeze({
			count: e.count,
			value: n
		});
	}
	let r = e.fields;
	if (typeof r != `object` || !r || Array.isArray(r)) throw invalidBindingError(`fields`, `must be an object mapping field names to templates`, `Use { key: 'KEY_${ENV_INDEX_PLACEHOLDER}', value: 'VALUE_${ENV_INDEX_PLACEHOLDER}' }`);
	let i = Object.entries(r);
	if (i.length === 0) throw invalidBindingError(`fields`, `must declare at least one field`, `Declare a field per variable, or use 'value' for a list of values`);
	let a = /* @__PURE__ */ new Map();
	for (let [t, n] of i) {
		if (t.length === 0) throw invalidBindingError(`fields`, `must not use an empty field name`, `Name every field`);
		let r = envNameFault(n, !0);
		if (r !== void 0) throw invalidBindingError(`fields.${t}`, r, `Use a template such as ${t.toUpperCase()}_${ENV_INDEX_PLACEHOLDER}`);
		let i = a.get(n);
		if (i !== void 0) throw invalidBindingError(`fields.${t}`, `reuses the template of field '${i}'`, `Give every field its own variable template`);
		checkEnvNames(`fields.${t}`, n, e.count, `count`);
		for (let [e, r] of a) checkEnvNames(`fields.${t}`, n, e, `fields.${r}`);
		a.set(n, t);
	}
	return Object.freeze({
		count: e.count,
		fields: Object.freeze(Object.fromEntries(i))
	});
}
function normalizeEnvEmpty(e) {
	if (e === void 0 || e === `missing`) return e;
	throw new CLIError(`Unknown empty environment value policy`, {
		code: `INVALID_SCHEMA`,
		details: { field: `envEmpty` },
		suggest: `Use 'missing' or omit the empty policy`
	});
}
function envIdentifier(e) {
	return e.replace(/([a-z0-9])([A-Z])/g, `$1_$2`).replace(/([A-Z]+)([A-Z][a-z])/g, `$1_$2`).toUpperCase().replace(/[^A-Z0-9]+/g, `_`).replace(/^_+|_+$/g, ``);
}
function deriveEnvPrefix(e) {
	let t = envIdentifier(e);
	if (t === ``) throw new CLIError(`Cannot derive an env prefix from the CLI name '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			field: `envPrefix`,
			name: e
		},
		suggest: `Pass the prefix explicitly, such as .envPrefix('ACME_')`
	});
	return `${t}_`;
}
function isIndexedEnvBinding(e) {
	return typeof e == `object` && !!e && (Object.hasOwn(e, `count`) || Object.hasOwn(e, `value`) || Object.hasOwn(e, `fields`));
}
function deriveEnvName(e) {
	let t = envIdentifier(e);
	if (t === ``) throw new CLIError(`Cannot derive an env variable name from the input name '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			field: `envFromName`,
			name: e
		},
		suggest: `Name the variable explicitly, such as .env('TOKEN')`
	});
	return t;
}
function normalizeEnvPrefix(e) {
	let t = typeof e != `string` || e.length === 0 ? `must be a non-empty string` : /[={}\0]/.test(e) ? `must not contain '=', braces, or NUL` : void 0;
	if (t !== void 0) throw new CLIError(`Env prefix ${t}`, {
		code: `INVALID_SCHEMA`,
		details: { field: `envPrefix` },
		suggest: `Use a prefix such as 'ACME_', or call .envPrefix() to derive one from the CLI name`
	});
	return e;
}
function effectiveEnvName(e, t, n) {
	return n || t === void 0 ? e : `${t}${e}`;
}
function effectiveIndexedEnvBinding(e, t, n) {
	if (n || t === void 0) return e;
	let r = `${t}${e.count}`;
	return e.fields === void 0 ? {
		count: r,
		value: `${t}${e.value}`
	} : {
		count: r,
		fields: Object.fromEntries(Object.entries(e.fields).map(([e, n]) => [e, `${t}${n}`]))
	};
}
function expandEnvTemplate(e, t) {
	return e.replaceAll(ENV_INDEX_PLACEHOLDER, String(t));
}
function indexedEnvMembers(e) {
	return e.fields === void 0 ? [[void 0, e.value]] : Object.entries(e.fields);
}
function formatIndexedEnvBinding(e) {
	return `${indexedEnvMembers(e).map(([, e]) => e).join(` + `)}, count: ${e.count}`;
}
function isStandardSchemaV1(e) {
	if (e === null || typeof e != `object` && typeof e != `function` || !(`~standard` in e)) return !1;
	let t = e[`~standard`];
	return typeof t == `object` && !!t && `version` in t && t.version === 1 && `validate` in t && typeof t.validate == `function`;
}
const STDIN_WHENS = [
	`dash`,
	`missing`,
	`dash-or-missing`
];
const STDIN_CONSUMES = [`exclusive`, `broadcast`];
const DEFAULT_STDIN_BINDING = {
	when: `dash-or-missing`,
	consume: `exclusive`,
	trim: !1
};
function assertStdinOptions(e) {
	if (e.argv !== void 0 && typeof e.argv != `boolean`) throw new CLIError(`Stdin argv must be a boolean`, {
		code: `INVALID_SCHEMA`,
		suggest: `Pass argv: true or argv: false`
	});
	if (e.argv === !1 && e.when === `dash`) throw new CLIError(`Stdin mode 'dash' requires a command-line form`, {
		code: `INVALID_SCHEMA`,
		suggest: `Use when: 'missing' or omit when with argv: false`
	});
	if (e.when !== void 0 && !STDIN_WHENS.includes(e.when)) throw new CLIError(`Unknown stdin mode '${String(e.when)}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			when: e.when,
			allowed: [...STDIN_WHENS]
		},
		suggest: `Use one of: ${STDIN_WHENS.join(`, `)}`
	});
	if (e.consume !== void 0 && !STDIN_CONSUMES.includes(e.consume)) throw new CLIError(`Unknown stdin consumption mode '${String(e.consume)}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			consume: e.consume,
			allowed: [...STDIN_CONSUMES]
		},
		suggest: `Use one of: ${STDIN_CONSUMES.join(`, `)}`
	});
	if (e.trim !== void 0 && typeof e.trim != `boolean`) throw new CLIError(`Stdin trim must be a boolean, received '${String(e.trim)}'`, {
		code: `INVALID_SCHEMA`,
		details: { trim: e.trim },
		suggest: `Pass trim: true or trim: false`
	});
}
function normalizeStdinBinding(e) {
	return e === void 0 ? DEFAULT_STDIN_BINDING : (assertStdinOptions(e), {
		...e.argv === !1 ? { argv: !1 } : {},
		when: e.when ?? DEFAULT_STDIN_BINDING.when,
		consume: e.consume ?? DEFAULT_STDIN_BINDING.consume,
		trim: e.trim ?? DEFAULT_STDIN_BINDING.trim
	});
}
function stdinReadsOnDash(e) {
	return e.when === `dash` || e.when === `dash-or-missing`;
}
function stdinReadsWhenMissing(e) {
	return e.when === `missing` || e.when === `dash-or-missing`;
}
function acceptsArgv(e) {
	return e.stdin?.argv !== !1;
}
const FLAG_KINDS = [
	`string`,
	`number`,
	`boolean`,
	`enum`,
	`array`,
	`custom`,
	`count`,
	`keyValue`
];
function normalizeFlagAlias(e) {
	return typeof e == `string` ? {
		name: e,
		hidden: !1
	} : {
		name: e.name,
		hidden: e.hidden
	};
}
function normalizeFlagAliases(e) {
	return e.map(normalizeFlagAlias);
}
function getFlagAliasNames(e, t) {
	let n = t?.includeHidden ?? !1, r = t?.kind ?? `all`;
	return e.aliases.filter((e) => n || !e.hidden).filter((e) => r === `short` ? e.name.length === 1 : r !== `long` || e.name.length > 1).map((e) => e.name);
}
function getFlagNegatedName(e, t) {
	if (t.negation !== void 0) return t.negation.alias ?? `no-${e}`;
}
function getVisibleNegatedName(e, t) {
	return t.negation?.hidden ? void 0 : getFlagNegatedName(e, t);
}
const NORMALIZED_FLAG_SCHEMA_KEYS = /* @__PURE__ */ `kind.completionValues.presence.defaultValue.defaultDescription.sensitive.aliases.stdin.envVar.envIndexed.envAbsolute.envEmpty.envFromName.configPath.description.group.enumValues.numberConstraints.stringConstraints.elementSchema.separator.split.duplicateKeys.unique.pathChecks.valueHint.prompt.parseFn.standard.aggregateStandard.deprecated.propagate.negation.allowHyphenValues.separateValue.variadic.duplicates`.split(`.`);
function isNormalizedFlagSchema(e) {
	return NORMALIZED_FLAG_SCHEMA_KEYS.every((t) => t in e);
}
function assertEligibleFlagElementBuilder(e) {
	if (COLLECTION_FLAG_KINDS.includes(e.kind) || e.kind === `count`) throw new CLIError(`Flag element schema kind '${e.kind}' is not supported`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e.kind,
			field: `kind`
		},
		suggest: `Use a scalar value kind for the collection element`
	});
	let t = [
		[`sensitive`, !1],
		[`defaultDescription`, void 0],
		[`presence`, e.kind === `boolean` ? `defaulted` : `optional`],
		[`defaultValue`, e.kind !== `boolean` && void 0],
		[`stdin`, void 0],
		[`envVar`, void 0],
		[`envIndexed`, void 0],
		[`envAbsolute`, !1],
		[`envEmpty`, void 0],
		[`envFromName`, !1],
		[`configPath`, void 0],
		[`description`, void 0],
		[`group`, void 0],
		[`advanced`, void 0],
		[`elementSchema`, void 0],
		[`separator`, void 0],
		[`split`, void 0],
		[`duplicateKeys`, `last`],
		[`unique`, !1],
		[`prompt`, void 0],
		[`completion`, void 0],
		[`completionValues`, void 0],
		[`aggregateStandard`, void 0],
		[`deprecated`, void 0],
		[`propagate`, !1],
		[`negation`, void 0],
		[`allowHyphenValues`, void 0],
		[`separateValue`, void 0],
		[`duplicates`, `last`]
	];
	for (let [n, r] of t) if (e[n] !== r) throw new CLIError(`Flag element schema field '${String(n)}' is not supported`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e.kind,
			field: n
		},
		suggest: `Drop '${String(n)}' from the collection element`
	});
	if (e.aliases.length !== 0) throw new CLIError(`Flag element schema field 'aliases' is not supported`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e.kind,
			field: `aliases`
		},
		suggest: `Drop 'aliases' from the collection element`
	});
}
function assertValidFlagElementSchema(e) {
	let t = e.allowHyphenValues ? `allowHyphenValues` : e.advanced === void 0 ? e.group === void 0 ? e.completionValues === void 0 ? e.completion === void 0 ? e.sensitive ? `sensitive` : e.defaultDescription === void 0 ? void 0 : `defaultDescription` : `completion` : `completionValues` : `group` : `advanced`;
	if (t !== void 0) throw new CLIError(`Flag element schema field '${t}' is not supported`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e.kind,
			field: t
		},
		suggest: `Drop '${t}' from the collection element`
	});
}
function normalizeFlagElementSchema(e) {
	if (isNormalizedFlagSchema(e)) return assertValidFlagDefinition(e.kind, e), assertValidFlagElementSchema(e), e;
	let { kind: t, ...n } = e;
	assertValidFlagDefinition(t, n);
	let r = buildFlagSchema(t, normalizeFlagDefinitionFields(n));
	return assertValidFlagElementSchema(r), r;
}
function normalizeFlagDefinitionFields(e) {
	let { elementSchema: t, ...n } = e;
	return t === void 0 ? n : {
		...n,
		elementSchema: normalizeFlagElementSchema(t)
	};
}
const STDIN_CAPABLE_FLAG_KINDS = [
	`string`,
	`number`,
	`boolean`,
	`enum`,
	`custom`,
	`array`,
	`keyValue`
];
const COLLECTION_FLAG_KINDS = [`array`, `keyValue`];
const KIND_SPECIFIC_FLAG_FIELDS = [
	[`enumValues`, [`enum`]],
	[`numberConstraints`, [`number`]],
	[`stringConstraints`, [`string`]],
	[`pathChecks`, [`string`]],
	[`elementSchema`, COLLECTION_FLAG_KINDS],
	[`separator`, COLLECTION_FLAG_KINDS],
	[`split`, COLLECTION_FLAG_KINDS],
	[`aggregateStandard`, COLLECTION_FLAG_KINDS],
	[`parseFn`, [`custom`]],
	[`negation`, [`boolean`]],
	[`allowHyphenValues`, [
		`string`,
		`number`,
		`enum`,
		`array`,
		`custom`,
		`keyValue`
	]],
	[`separateValue`, [`boolean`]],
	[`variadic`, [`array`]]
];
function assertValidFlagDefinition(e, t) {
	if (assertKnownFlagKind(e), t.completion !== void 0 && t.completionValues !== void 0) throw new CLIError(`Choose a static candidate list or a completion callback`, { code: `INVALID_SCHEMA` });
	for (let [n, r] of KIND_SPECIFIC_FLAG_FIELDS) if (!r.includes(e) && t[n] !== void 0) throw invalidFlagFieldError(e, n, r);
	if (e !== `array` && t.unique === !0) throw invalidFlagFieldError(e, `unique`, [`array`]);
	if (e !== `keyValue` && t.duplicateKeys !== void 0 && t.duplicateKeys !== `last`) throw invalidFlagFieldError(e, `duplicateKeys`, [`keyValue`]);
	if (t.duplicateKeys !== void 0 && !DUPLICATE_KEYS.includes(t.duplicateKeys)) throw new CLIError(`Unknown duplicate-key policy '${String(t.duplicateKeys)}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			duplicateKeys: t.duplicateKeys,
			allowed: [...DUPLICATE_KEYS]
		},
		suggest: `Use one of: ${DUPLICATE_KEYS.join(`, `)}`
	});
	if (e === `enum` && t.enumValues === void 0) throw new CLIError(`Flag schema kind 'enum' requires field 'enumValues'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `enumValues`
		},
		suggest: `Pass the allowed values in 'enumValues'`
	});
	if ((e === `array` || e === `count` || e === `keyValue`) && t.duplicates !== void 0 && t.duplicates !== `last`) throw new CLIError(`Flag schema field 'duplicates' is not supported on kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `duplicates`
		},
		suggest: `Drop 'duplicates'; kind '${e}' accumulates every occurrence`
	});
	if ((e === `count` || e === `keyValue`) && t.prompt !== void 0) throw new CLIError(`Flag schema field 'prompt' is not available on kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `prompt`
		},
		suggest: `Drop 'prompt' from the ${e} flag`
	});
	if (t.stdin !== void 0 && assertStdinCapableKind(e), t.envIndexed !== void 0 && assertIndexedEnvFlag(e, t), t.envFromName === !0 && (t.envVar !== void 0 || t.envIndexed !== void 0)) throw new CLIError(`Flag schema field 'envFromName' is mutually exclusive with 'envVar' and 'envIndexed'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envFromName`
		},
		suggest: `Declare one env source: a derived name, a variable name, or an indexed family`
	});
	if ((t.envAbsolute === !0 || t.envEmpty !== void 0) && t.envVar === void 0 && t.envIndexed === void 0 && t.envFromName !== !0) {
		let n = t.envEmpty === void 0 ? `envAbsolute` : `envEmpty`;
		throw new CLIError(`Flag schema field '${n}' requires an env source`, {
			code: `INVALID_SCHEMA`,
			details: {
				kind: e,
				field: n
			},
			suggest: `Bind an env source, or drop '${n}'`
		});
	}
}
function assertIndexedEnvFlag(e, t) {
	let n = t.envIndexed;
	if (n === void 0) return;
	if (normalizeIndexedEnvBinding(n), t.envVar !== void 0) throw new CLIError(`Flag schema fields 'envVar' and 'envIndexed' are mutually exclusive`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envIndexed`
		},
		suggest: `Declare one env source: a variable name or an indexed family`
	});
	if (e === `custom`) return;
	if (e !== `array`) throw new CLIError(`Flag schema field 'envIndexed' requires kind 'array' or 'custom', received kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envIndexed`,
			requiredKinds: [`array`, `custom`]
		},
		suggest: `Read an indexed family into flag.array(...) or flag.custom(...), or bind a single variable`
	});
	let r = t.elementSchema;
	if (n.fields !== void 0 && r !== void 0 && r.kind !== `custom`) throw new CLIError(`Indexed env records need a custom element, received element kind '${r.kind}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envIndexed`,
			elementKind: r.kind
		},
		suggest: `Use flag.array(flag.custom(recordSchema)) to decode each record`
	});
}
function assertKnownFlagKind(e) {
	if (!FLAG_KINDS.includes(e)) throw new CLIError(`Unknown flag kind '${String(e)}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			allowed: [...FLAG_KINDS]
		},
		suggest: `Use one of: ${FLAG_KINDS.join(`, `)}`
	});
}
function assertStdinCapableKind(e) {
	if (!STDIN_CAPABLE_FLAG_KINDS.some((t) => t === e)) throw new CLIError(`Flag schema field 'stdin' is not available on kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `stdin`,
			allowedKinds: [...STDIN_CAPABLE_FLAG_KINDS]
		},
		suggest: `Drop 'stdin' or declare the flag as one of: ${STDIN_CAPABLE_FLAG_KINDS.join(`, `)}`
	});
}
function invalidFlagFieldError(e, t, n) {
	let r = n.map((e) => `'${e}'`).join(` or `);
	return new CLIError(`Flag schema field '${t}' requires kind ${r}, received kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: t,
			requiredKinds: [...n]
		},
		suggest: `Drop '${t}' or declare the flag as kind ${r}`
	});
}
function buildFlagSchema(e, t) {
	let n = assembleFlagSchema(e, t);
	return assertValidFlagDefault(void 0, n), n;
}
function assembleFlagSchema(e, t) {
	let n = t?.aliases === void 0 ? [] : normalizeFlagAliases(t.aliases), { aliases: r, presence: i, stdin: a, unique: o, envAbsolute: s, envEmpty: c, envFromName: l, sensitive: u, propagate: d, duplicates: f, duplicateKeys: p, ...m } = t ?? {};
	return {
		kind: e,
		completionValues: void 0,
		presence: i ?? `optional`,
		defaultValue: void 0,
		defaultDescription: void 0,
		sensitive: u === !0 || m.prompt?.kind === `password` || m.prompt?.sensitive === !0,
		stdin: a === void 0 ? void 0 : normalizeStdinBinding(a),
		envVar: void 0,
		configPath: void 0,
		description: void 0,
		group: void 0,
		enumValues: void 0,
		numberConstraints: void 0,
		stringConstraints: void 0,
		elementSchema: void 0,
		separator: void 0,
		split: void 0,
		duplicateKeys: p ?? `last`,
		unique: o ?? !1,
		envAbsolute: s ?? !1,
		envEmpty: normalizeEnvEmpty(c),
		envFromName: l ?? !1,
		pathChecks: void 0,
		valueHint: void 0,
		prompt: void 0,
		parseFn: void 0,
		standard: void 0,
		aggregateStandard: void 0,
		deprecated: void 0,
		propagate: d ?? !1,
		negation: void 0,
		allowHyphenValues: void 0,
		separateValue: void 0,
		variadic: void 0,
		duplicates: f ?? `last`,
		...m,
		envIndexed: m.envIndexed === void 0 ? void 0 : normalizeIndexedEnvBinding(m.envIndexed),
		aliases: n
	};
}
function assertValidFlagDefault(e, t) {
	if (t.defaultValue === void 0) return;
	let n = validateDefault(flagValueSchema(t), flagCardinality(t), flagAggregateStandard(t), t.defaultValue);
	if (n !== void 0) throw defaultViolationError(e === void 0 ? `${indefiniteArticle(t.kind)} ${t.kind} flag` : `flag --${e}`, {
		kind: t.kind,
		...e === void 0 ? {} : { flag: e }
	}, n, t.sensitive);
}
function createFlagSchema(e, t) {
	if (typeof e == `string`) {
		let n = t ?? {};
		return assertValidFlagDefinition(e, n), buildFlagSchema(e, normalizeFlagDefinitionFields(n));
	}
	let { kind: n, ...r } = e;
	return assertValidFlagDefinition(n, r), buildFlagSchema(n, normalizeFlagDefinitionFields(r));
}
var FlagBuilder = class e {
	schema;
	constructor(e) {
		this.schema = e;
	}
	complete(t) {
		return new e({
			...this.schema,
			...typeof t == `function` ? {
				completion: t,
				completionValues: void 0
			} : {
				completion: void 0,
				completionValues: [...t]
			}
		});
	}
	allowHyphenValues() {
		return assertValidFlagDefinition(this.schema.kind, { allowHyphenValues: !0 }), new e({
			...this.schema,
			allowHyphenValues: !0
		});
	}
	default(t, n) {
		let r = {
			...this.schema,
			presence: `defaulted`,
			defaultValue: t,
			defaultDescription: n?.description
		};
		return assertValidFlagDefault(void 0, r), new e(r);
	}
	required() {
		return new e({
			...this.schema,
			presence: `required`
		});
	}
	sensitive(t = !0) {
		return new e({
			...this.schema,
			sensitive: t || this.schema.prompt?.kind === `password` || this.schema.prompt?.sensitive === !0
		});
	}
	alias(t, n) {
		return new e({
			...this.schema,
			aliases: [...this.schema.aliases, {
				name: t,
				hidden: n?.hidden ?? !1
			}]
		});
	}
	env(t, n) {
		return typeof t == `string` ? new e({
			...this.schema,
			envVar: t,
			envIndexed: void 0,
			envFromName: !1,
			envAbsolute: n?.absolute === !0,
			envEmpty: normalizeEnvEmpty(n?.empty)
		}) : isIndexedEnvBinding(t) ? nextFlag({
			...this.schema,
			envVar: void 0,
			envIndexed: normalizeIndexedEnvBinding(t),
			envFromName: !1,
			envAbsolute: n?.absolute === !0,
			envEmpty: normalizeEnvEmpty(n?.empty)
		}) : new e({
			...this.schema,
			envVar: void 0,
			envIndexed: void 0,
			envFromName: !0,
			envAbsolute: t?.absolute === !0,
			envEmpty: normalizeEnvEmpty(t?.empty)
		});
	}
	stdin(t) {
		return assertStdinCapableKind(this.schema.kind), new e({
			...this.schema,
			stdin: normalizeStdinBinding(t)
		});
	}
	config(t) {
		return new e({
			...this.schema,
			configPath: t
		});
	}
	describe(t) {
		return new e({
			...this.schema,
			description: t
		});
	}
	group(t) {
		return new e({
			...this.schema,
			group: t
		});
	}
	advanced() {
		return new e({
			...this.schema,
			advanced: !0
		});
	}
	prompt(t) {
		return new e({
			...this.schema,
			prompt: t,
			sensitive: this.schema.sensitive || t.kind === `password` || t.sensitive === !0
		});
	}
	deprecated(t) {
		return new e({
			...this.schema,
			deprecated: t ?? !0
		});
	}
	propagate() {
		return new e({
			...this.schema,
			propagate: !0
		});
	}
	int(e = !0) {
		return nextFlag({
			...this.schema,
			numberConstraints: {
				...this.schema.numberConstraints,
				int: e
			}
		});
	}
	min(e) {
		let t = {
			...this.schema.numberConstraints,
			min: e
		};
		return assertNumberConstraints(t), nextFlag({
			...this.schema,
			numberConstraints: t
		});
	}
	max(e) {
		let t = {
			...this.schema.numberConstraints,
			max: e
		};
		return assertNumberConstraints(t), nextFlag({
			...this.schema,
			numberConstraints: t
		});
	}
	finite(e = !0) {
		return nextFlag({
			...this.schema,
			numberConstraints: {
				...this.schema.numberConstraints,
				finite: e
			}
		});
	}
	nonEmpty(e = !0) {
		return nextFlag({
			...this.schema,
			stringConstraints: {
				...this.schema.stringConstraints,
				nonEmpty: e
			}
		});
	}
	minLength(e) {
		let t = {
			...this.schema.stringConstraints,
			minLength: e
		};
		return assertStringConstraints(t), nextFlag({
			...this.schema,
			stringConstraints: t
		});
	}
	maxLength(e) {
		let t = {
			...this.schema.stringConstraints,
			maxLength: e
		};
		return assertStringConstraints(t), nextFlag({
			...this.schema,
			stringConstraints: t
		});
	}
	pattern(e) {
		return nextFlag({
			...this.schema,
			stringConstraints: {
				...this.schema.stringConstraints,
				pattern: e
			}
		});
	}
	separator(e) {
		return normalizeSplitPolicy(`cli`, e), nextFlag({
			...this.schema,
			separator: e
		});
	}
	split(e) {
		let t = normalizeSplitOptions(e, this.schema.split);
		return nextFlag({
			...this.schema,
			...t.setsSeparator ? { separator: t.separator } : {},
			split: t.split
		});
	}
	duplicateKeys(e) {
		return nextFlag({
			...this.schema,
			duplicateKeys: e
		});
	}
	standard(e) {
		let t = isCollection(flagCardinality(this.schema));
		return nextFlag({
			...this.schema,
			...t ? { aggregateStandard: e } : { standard: e }
		});
	}
	unique(e = !0) {
		return nextFlag({
			...this.schema,
			unique: e
		});
	}
	negatable(e) {
		return nextFlag({
			...this.schema,
			negation: {
				alias: e?.alias,
				hidden: e?.hidden ?? !1
			}
		});
	}
	duplicates(e) {
		return nextFlag({
			...this.schema,
			duplicates: e
		});
	}
};
function nextFlag(e) {
	return assertValidFlagDefinition(e.kind, e), assertValidFlagDefault(void 0, e), new FlagBuilder(e);
}
const flag = {
	string(e) {
		return e !== void 0 && assertStringConstraints(e), new FlagBuilder(createFlagSchema(`string`, valueDefinitionFields(stringValue(e))));
	},
	number(e) {
		return e !== void 0 && assertNumberConstraints(e), new FlagBuilder(createFlagSchema(`number`, valueDefinitionFields(numberValue(e))));
	},
	boolean(e) {
		return new FlagBuilder(createFlagSchema(`boolean`, {
			presence: `defaulted`,
			defaultValue: !1,
			...e?.separateValue ? { separateValue: !0 } : {}
		}));
	},
	enum(e) {
		return new FlagBuilder(createFlagSchema(`enum`, { enumValues: e }));
	},
	array(e, t) {
		return assertFlagElementBuilder(`array`, e), new FlagBuilder(createFlagSchema(`array`, {
			elementSchema: e.schema,
			...t?.variadic ? { variadic: !0 } : {}
		}));
	},
	custom(e) {
		return isStandardSchemaV1(e) ? new FlagBuilder(createFlagSchema(`custom`, valueDefinitionFields(standardValue(e)))) : new FlagBuilder(createFlagSchema(`custom`, valueDefinitionFields(customValue(e))));
	},
	url(e) {
		return new FlagBuilder(createFlagSchema(`custom`, valueDefinitionFields(urlValue(e))));
	},
	path(e) {
		return new FlagBuilder(createFlagSchema(`string`, valueDefinitionFields(pathValue(e))));
	},
	date(e) {
		return new FlagBuilder(createFlagSchema(`custom`, valueDefinitionFields(dateValue(e))));
	},
	duration() {
		return new FlagBuilder(createFlagSchema(`custom`, valueDefinitionFields(durationValue())));
	},
	bytes() {
		return new FlagBuilder(createFlagSchema(`custom`, valueDefinitionFields(bytesValue())));
	},
	count() {
		return new FlagBuilder(createFlagSchema(`count`, {
			presence: `defaulted`,
			defaultValue: 0
		}));
	},
	keyValue(e) {
		return e !== void 0 && assertFlagElementBuilder(`keyValue`, e), new FlagBuilder(createFlagSchema(`keyValue`, {
			valueHint: `key=value`,
			...e === void 0 ? {} : { elementSchema: e.schema }
		}));
	}
};
function assertFlagElementBuilder(e, t) {
	if (t instanceof FlagBuilder) assertEligibleFlagElementBuilder(t.schema);
	else throw new CLIError(`flag.${e}() requires an element builder`, {
		code: `INVALID_SCHEMA`,
		details: {
			factory: e,
			field: `element`,
			received: typeof t
		},
		suggest: `Pass an element builder, as in flag.${e}(flag.string())`
	});
}
const ARG_KINDS = [
	`string`,
	`number`,
	`boolean`,
	`enum`,
	`custom`,
	`keyValue`
];
const COLLECTION_ARG_FIELDS = [`separator`, `split`];
const KIND_SPECIFIC_ARG_FIELDS = [
	[`enumValues`, `enum`],
	[`numberConstraints`, `number`],
	[`stringConstraints`, `string`],
	[`pathChecks`, `string`],
	[`parseFn`, `custom`],
	[`duplicateKeys`, `keyValue`],
	[`elementSchema`, `keyValue`]
];
const NORMALIZED_ARG_SCHEMA_KEYS = /* @__PURE__ */ `kind.presence.variadic.stdin.defaultValue.defaultDescription.sensitive.description.group.envVar.envIndexed.envAbsolute.envEmpty.envFromName.configPath.prompt.enumValues.elementSchema.numberConstraints.stringConstraints.pathChecks.valueHint.parseFn.separator.split.duplicateKeys.unique.standard.aggregateStandard.deprecated`.split(`.`);
function isNormalizedArgSchema(e) {
	return NORMALIZED_ARG_SCHEMA_KEYS.every((t) => Object.hasOwn(e, t));
}
function assertValidArgElementSchema(e) {
	if (e.kind === `keyValue`) throw new CLIError(`Arg element schema kind 'keyValue' is not supported`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e.kind,
			field: `kind`
		},
		suggest: `Use a scalar value kind for the key-value element`
	});
	for (let [t, n] of [
		[`sensitive`, !1],
		[`defaultDescription`, void 0],
		[`presence`, `required`],
		[`variadic`, !1],
		[`stdin`, void 0],
		[`defaultValue`, void 0],
		[`description`, void 0],
		[`group`, void 0],
		[`envVar`, void 0],
		[`envIndexed`, void 0],
		[`envAbsolute`, !1],
		[`envEmpty`, void 0],
		[`envFromName`, !1],
		[`configPath`, void 0],
		[`prompt`, void 0],
		[`completion`, void 0],
		[`elementSchema`, void 0],
		[`separator`, void 0],
		[`split`, void 0],
		[`duplicateKeys`, `last`],
		[`unique`, !1],
		[`aggregateStandard`, void 0],
		[`deprecated`, void 0]
	]) if (e[t] !== n) throw new CLIError(`Arg element schema field '${String(t)}' is not supported`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e.kind,
			field: t
		},
		suggest: `Drop '${String(t)}' from the key-value element`
	});
}
function normalizeArgElementSchema(e) {
	if (isNormalizedArgSchema(e)) return assertValidArgDefinition(e.kind, e), assertValidArgElementSchema(e), e;
	let { kind: t, ...n } = e;
	assertValidArgDefinition(t, n);
	let r = buildArgSchema(t, normalizeArgDefinitionFields(n));
	return assertValidArgElementSchema(r), r;
}
function normalizeArgDefinitionFields(e) {
	let { elementSchema: t, ...n } = e;
	return t === void 0 ? n : {
		...n,
		elementSchema: normalizeArgElementSchema(t)
	};
}
function assertValidArgDefinition(e, t) {
	assertKnownArgKind(e);
	for (let [n, r] of KIND_SPECIFIC_ARG_FIELDS) if (e !== r && t[n] !== void 0 && (n !== `duplicateKeys` || t[n] !== `last`)) throw new CLIError(`Arg schema field '${n}' requires kind '${r}', received kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: n,
			requiredKind: r
		},
		suggest: `Drop '${n}' or declare the arg as kind '${r}'`
	});
	if (e === `enum` && t.enumValues === void 0) throw new CLIError(`Arg schema kind 'enum' requires field 'enumValues'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `enumValues`
		},
		suggest: `Pass the allowed values in 'enumValues'`
	});
	if (t.duplicateKeys !== void 0 && !DUPLICATE_KEYS.includes(t.duplicateKeys)) throw new CLIError(`Unknown duplicate-key policy '${String(t.duplicateKeys)}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			duplicateKeys: t.duplicateKeys,
			allowed: [...DUPLICATE_KEYS]
		},
		suggest: `Use one of: ${DUPLICATE_KEYS.join(`, `)}`
	});
	let n = e === `keyValue` || t.variadic === !0;
	if (t.aggregateStandard !== void 0 && !n) throw new CLIError(`Arg schema field 'aggregateStandard' requires a collection, received a non-variadic '${e}' arg`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `aggregateStandard`
		},
		suggest: `Add 'variadic: true', declare the arg as kind 'keyValue', or use 'standard'`
	});
	if (e === `keyValue` && t.prompt !== void 0) throw new CLIError(`Arg schema field 'prompt' is not available on kind 'keyValue'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `prompt`
		},
		suggest: `Drop 'prompt' from the keyValue argument`
	});
	for (let r of COLLECTION_ARG_FIELDS) if (!(t[r] === void 0 || n)) throw new CLIError(`Arg schema field '${r}' requires a collection, received a non-variadic '${e}' arg`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: r
		},
		suggest: `Add 'variadic: true', declare the arg as kind 'keyValue', or drop '${r}'`
	});
	if (t.unique === !0 && (e === `keyValue` || t.variadic !== !0)) throw new CLIError(`Arg schema field 'unique' requires a variadic arg of a list kind`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `unique`
		},
		suggest: `Add 'variadic: true' on a list kind, or drop 'unique'`
	});
	if (t.envIndexed !== void 0 && assertIndexedEnvArg(e, t), t.envFromName === !0 && (t.envVar !== void 0 || t.envIndexed !== void 0)) throw new CLIError(`Arg schema field 'envFromName' is mutually exclusive with 'envVar' and 'envIndexed'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envFromName`
		},
		suggest: `Declare one env source: a derived name, a variable name, or an indexed family`
	});
	if ((t.envAbsolute === !0 || t.envEmpty !== void 0) && t.envVar === void 0 && t.envIndexed === void 0 && t.envFromName !== !0) {
		let n = t.envEmpty === void 0 ? `envAbsolute` : `envEmpty`;
		throw new CLIError(`Arg schema field '${n}' requires an env source`, {
			code: `INVALID_SCHEMA`,
			details: {
				kind: e,
				field: n
			},
			suggest: `Bind an env source, or drop '${n}'`
		});
	}
}
function assertIndexedEnvArg(e, t) {
	let n = t.envIndexed;
	if (n === void 0) return;
	if (normalizeIndexedEnvBinding(n), t.envVar !== void 0) throw new CLIError(`Arg schema fields 'envVar' and 'envIndexed' are mutually exclusive`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envIndexed`
		},
		suggest: `Declare one env source: a variable name or an indexed family`
	});
	let r = e === `custom` && t.parseFn === void 0, i = t.variadic === !0 && e !== `keyValue`;
	if (!r && !(i && n.fields === void 0)) throw i ? new CLIError(`Indexed env records need a custom arg without a parse function, received kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envIndexed`
		},
		suggest: `Use arg.custom(recordSchema).variadic() with a Standard Schema validator`
	}) : new CLIError(`Arg schema field 'envIndexed' requires a variadic arg or a custom arg without a parse function, received ${t.variadic === !0 ? `variadic ` : ``}kind '${e}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			field: `envIndexed`
		},
		suggest: `Call .variadic() before .env(), use arg.custom(schema) with a Standard Schema validator, or bind a single variable`
	});
}
function assertKnownArgKind(e) {
	if (!ARG_KINDS.includes(e)) throw new CLIError(`Unknown arg kind '${String(e)}'`, {
		code: `INVALID_SCHEMA`,
		details: {
			kind: e,
			allowed: [...ARG_KINDS]
		},
		suggest: `Use one of: ${ARG_KINDS.join(`, `)}`
	});
}
function buildArgSchema(e, t) {
	let n = assembleArgSchema(e, t);
	return assertValidArgDefault(void 0, n), n;
}
function assembleArgSchema(e, t) {
	let { presence: n, variadic: r, stdin: i, unique: a, sensitive: o, duplicateKeys: s, envAbsolute: c, envEmpty: l, envFromName: u, ...d } = t ?? {};
	return {
		kind: e,
		presence: n ?? `required`,
		variadic: r ?? !1,
		stdin: i === void 0 ? void 0 : normalizeStdinBinding(i),
		defaultValue: void 0,
		defaultDescription: void 0,
		sensitive: o === !0 || d.prompt?.kind === `password` || d.prompt?.sensitive === !0,
		description: void 0,
		group: void 0,
		envVar: void 0,
		configPath: void 0,
		prompt: void 0,
		enumValues: void 0,
		elementSchema: void 0,
		numberConstraints: void 0,
		stringConstraints: void 0,
		pathChecks: void 0,
		valueHint: void 0,
		parseFn: void 0,
		separator: void 0,
		split: void 0,
		duplicateKeys: s ?? `last`,
		unique: a ?? !1,
		envAbsolute: c ?? !1,
		envEmpty: normalizeEnvEmpty(l),
		envFromName: u ?? !1,
		standard: void 0,
		aggregateStandard: void 0,
		deprecated: void 0,
		...d,
		envIndexed: d.envIndexed === void 0 ? void 0 : normalizeIndexedEnvBinding(d.envIndexed)
	};
}
function assertValidArgDefault(e, t) {
	if (t.defaultValue === void 0) return;
	let n = validateDefault(argValueSchema(t), argCardinality(t), argAggregateStandard(t), t.defaultValue);
	if (n !== void 0) throw defaultViolationError(e === void 0 ? `${indefiniteArticle(t.kind)} ${t.kind} argument` : `argument <${e}>`, {
		kind: t.kind,
		...e === void 0 ? {} : { arg: e }
	}, n, t.sensitive);
}
function createArgSchema(e, t) {
	if (typeof e == `string`) return assertValidArgDefinition(e, t ?? {}), buildArgSchema(e, normalizeArgDefinitionFields(t ?? {}));
	let { kind: n, ...r } = e;
	return assertValidArgDefinition(n, r), buildArgSchema(n, normalizeArgDefinitionFields(r));
}
var ArgBuilder = class e {
	schema;
	constructor(e) {
		this.schema = e;
	}
	complete(t) {
		return new e({
			...this.schema,
			completion: t
		});
	}
	required() {
		return new e({
			...this.schema,
			presence: `required`
		});
	}
	optional() {
		return new e({
			...this.schema,
			presence: `optional`
		});
	}
	default(t, n) {
		let r = {
			...this.schema,
			presence: `defaulted`,
			defaultValue: t,
			defaultDescription: n?.description
		};
		return assertValidArgDefault(void 0, r), new e(r);
	}
	variadic() {
		return nextArg({
			...this.schema,
			variadic: !0
		});
	}
	separator(e) {
		return normalizeSplitPolicy(`cli`, e), nextArg({
			...this.schema,
			separator: e
		});
	}
	split(e) {
		let t = normalizeSplitOptions(e, this.schema.split);
		return nextArg({
			...this.schema,
			...t.setsSeparator ? { separator: t.separator } : {},
			split: t.split
		});
	}
	unique(e = !0) {
		return (this.schema.kind === `keyValue` || this.schema.variadic !== !0) && assertValidArgDefinition(this.schema.kind, {
			...this.schema,
			unique: !0
		}), nextArg({
			...this.schema,
			unique: e
		});
	}
	duplicateKeys(e) {
		return nextArg({
			...this.schema,
			duplicateKeys: e
		});
	}
	standard(e) {
		let t = isCollection(argCardinality(this.schema));
		return nextArg({
			...this.schema,
			...t ? { aggregateStandard: e } : { standard: e }
		});
	}
	stdin(t) {
		return new e({
			...this.schema,
			stdin: normalizeStdinBinding(t)
		});
	}
	env(t, n) {
		return typeof t == `string` ? new e({
			...this.schema,
			envVar: t,
			envIndexed: void 0,
			envFromName: !1,
			envAbsolute: n?.absolute === !0,
			envEmpty: normalizeEnvEmpty(n?.empty)
		}) : isIndexedEnvBinding(t) ? nextArg({
			...this.schema,
			envVar: void 0,
			envIndexed: normalizeIndexedEnvBinding(t),
			envFromName: !1,
			envAbsolute: n?.absolute === !0,
			envEmpty: normalizeEnvEmpty(n?.empty)
		}) : new e({
			...this.schema,
			envVar: void 0,
			envIndexed: void 0,
			envFromName: !0,
			envAbsolute: t?.absolute === !0,
			envEmpty: normalizeEnvEmpty(t?.empty)
		});
	}
	config(t) {
		return new e({
			...this.schema,
			configPath: t
		});
	}
	prompt(t) {
		return new e({
			...this.schema,
			prompt: t,
			sensitive: this.schema.sensitive || t.kind === `password` || t.sensitive === !0
		});
	}
	sensitive(t = !0) {
		return new e({
			...this.schema,
			sensitive: t || this.schema.prompt?.kind === `password` || this.schema.prompt?.sensitive === !0
		});
	}
	describe(t) {
		return new e({
			...this.schema,
			description: t
		});
	}
	group(t) {
		return new e({
			...this.schema,
			group: t
		});
	}
	deprecated(t) {
		return new e({
			...this.schema,
			deprecated: t ?? !0
		});
	}
	int(e = !0) {
		return nextArg({
			...this.schema,
			numberConstraints: {
				...this.schema.numberConstraints,
				int: e
			}
		});
	}
	min(e) {
		let t = {
			...this.schema.numberConstraints,
			min: e
		};
		return assertNumberConstraints(t), nextArg({
			...this.schema,
			numberConstraints: t
		});
	}
	max(e) {
		let t = {
			...this.schema.numberConstraints,
			max: e
		};
		return assertNumberConstraints(t), nextArg({
			...this.schema,
			numberConstraints: t
		});
	}
	finite(e = !0) {
		return nextArg({
			...this.schema,
			numberConstraints: {
				...this.schema.numberConstraints,
				finite: e
			}
		});
	}
	nonEmpty(e = !0) {
		return nextArg({
			...this.schema,
			stringConstraints: {
				...this.schema.stringConstraints,
				nonEmpty: e
			}
		});
	}
	minLength(e) {
		let t = {
			...this.schema.stringConstraints,
			minLength: e
		};
		return assertStringConstraints(t), nextArg({
			...this.schema,
			stringConstraints: t
		});
	}
	maxLength(e) {
		let t = {
			...this.schema.stringConstraints,
			maxLength: e
		};
		return assertStringConstraints(t), nextArg({
			...this.schema,
			stringConstraints: t
		});
	}
	pattern(e) {
		return nextArg({
			...this.schema,
			stringConstraints: {
				...this.schema.stringConstraints,
				pattern: e
			}
		});
	}
};
function nextArg(e) {
	return assertValidArgDefinition(e.kind, e), assertValidArgDefault(void 0, e), new ArgBuilder(e);
}
const arg = {
	string(e) {
		return e !== void 0 && assertStringConstraints(e), new ArgBuilder(createArgSchema(`string`, valueDefinitionFields(stringValue(e))));
	},
	number(e) {
		return e !== void 0 && assertNumberConstraints(e), new ArgBuilder(createArgSchema(`number`, valueDefinitionFields(numberValue(e))));
	},
	boolean() {
		return new ArgBuilder(createArgSchema(`boolean`, valueDefinitionFields(booleanValue())));
	},
	keyValue(e) {
		return e !== void 0 && assertArgElementBuilder(`keyValue`, e), new ArgBuilder(createArgSchema(`keyValue`, {
			valueHint: `key=value`,
			...e === void 0 ? {} : { elementSchema: e.schema }
		}));
	},
	enum(e) {
		return new ArgBuilder(createArgSchema(`enum`, { enumValues: e }));
	},
	custom(e) {
		return isStandardSchemaV1(e) ? new ArgBuilder(createArgSchema(`custom`, valueDefinitionFields(standardValue(e)))) : new ArgBuilder(createArgSchema(`custom`, valueDefinitionFields(stringParsedValue(e))));
	},
	url(e) {
		return new ArgBuilder(createArgSchema(`custom`, valueDefinitionFields(urlValue(e))));
	},
	path(e) {
		return new ArgBuilder(createArgSchema(`string`, valueDefinitionFields(pathValue(e))));
	},
	date(e) {
		return new ArgBuilder(createArgSchema(`custom`, valueDefinitionFields(dateValue(e))));
	},
	duration() {
		return new ArgBuilder(createArgSchema(`custom`, valueDefinitionFields(durationValue())));
	},
	bytes() {
		return new ArgBuilder(createArgSchema(`custom`, valueDefinitionFields(bytesValue())));
	}
};
function assertArgElementBuilder(e, t) {
	if (!(t instanceof ArgBuilder)) throw new CLIError(`arg.${e}() requires an element builder`, {
		code: `INVALID_SCHEMA`,
		details: {
			factory: e,
			field: `element`,
			received: typeof t
		},
		suggest: `Pass an element builder, as in arg.${e}(arg.string())`
	});
}
const CONSTRAINT_KINDS = [
	`conflicts`,
	`requires`,
	`exactlyOne`,
	`atMostOne`,
	`allOrNone`
];
function excludesOtherInputs(e) {
	return e.kind === `conflicts` || e.kind === `atMostOne` || e.kind === `exactlyOne`;
}
function constraintBuilder(e) {
	let t = (t) => typeof t == `string` ? {
		kind: Object.hasOwn(e.flags, t) ? `flag` : `arg`,
		name: t
	} : t;
	return {
		flag: (e) => ({
			kind: `flag`,
			name: e
		}),
		arg: (e) => ({
			kind: `arg`,
			name: e
		}),
		conflicts: (e, n) => ({
			kind: `conflicts`,
			inputs: [t(e), t(n)]
		}),
		requires: (e, n) => ({
			kind: `requires`,
			inputs: [t(e), t(n)]
		}),
		exactlyOne: (e, n, ...r) => ({
			kind: `exactlyOne`,
			inputs: [
				t(e),
				t(n),
				...r.map(t)
			]
		}),
		atMostOne: (e, n, ...r) => ({
			kind: `atMostOne`,
			inputs: [
				t(e),
				t(n),
				...r.map(t)
			]
		}),
		allOrNone: (e, n, ...r) => ({
			kind: `allOrNone`,
			inputs: [
				t(e),
				t(n),
				...r.map(t)
			]
		})
	};
}
function constraintInputLabel(e) {
	return e.kind === `flag` ? `--${e.name}` : `<${e.name}>`;
}
function describeConstraint(e) {
	let [t, n, ...r] = e.inputs.map(constraintInputLabel), i = [
		t,
		n,
		...r
	].join(`, `);
	switch (e.kind) {
		case `conflicts`: return `${t} conflicts with ${n}`;
		case `requires`: return `${t} requires ${n}`;
		case `exactlyOne`: return `Supply exactly one of ${i}`;
		case `atMostOne`: return `Supply at most one of ${i}`;
		case `allOrNone`: return `Supply all or none of ${i}`;
	}
}
function checkCommandConstraints(e) {
	for (let t of e.constraints ?? []) {
		let { kind: n, inputs: r } = t;
		if (!CONSTRAINT_KINDS.includes(n) || !Array.isArray(r) || r.some((e) => typeof e != `object` || !e || typeof e.name != `string` || e.kind !== `flag` && e.kind !== `arg`)) throw new CLIError(`Invalid command constraint`, {
			code: `INVALID_SCHEMA`,
			details: { command: e.name }
		});
		if (r.length < 2 || (n === `conflicts` || n === `requires`) && r.length !== 2 || new Set(r.map(constraintInputLabel)).size !== r.length) throw new CLIError(`A command constraint needs distinct inputs`, {
			code: `INVALID_SCHEMA`,
			details: {
				command: e.name,
				kind: n
			}
		});
		for (let t of r) if (!(t.kind === `flag` ? Object.hasOwn(e.flags, t.name) : e.args.some((e) => e.name === t.name))) throw new CLIError(`Constraint references undeclared input ${constraintInputLabel(t)}`, {
			code: `INVALID_SCHEMA`,
			details: {
				command: e.name,
				kind: n,
				input: t
			}
		});
	}
}
const RESOLUTION_ORDER = [
	`cli`,
	`stdin`,
	`env`,
	`config`,
	`prompt`,
	`default`
];
const PROMPT_RANK = RESOLUTION_ORDER.indexOf(`prompt`);
function stageRank(e) {
	return RESOLUTION_ORDER.indexOf(e);
}
function sourceBindings(e, t) {
	let n = splitBindingOf(e.separator, e.split), r = acceptsArgv(e) ? [{
		stage: `cli`,
		split: n.cli
	}] : [], i = e.stdin;
	return i !== void 0 && r.push({
		stage: `stdin`,
		when: i.when,
		consume: i.consume,
		trim: i.trim,
		split: n.stdin
	}), e.envVar === void 0 ? e.envIndexed !== void 0 && r.push({
		stage: `env`,
		...e.envEmpty === void 0 ? {} : { empty: e.envEmpty },
		indexed: effectiveIndexedEnvBinding(e.envIndexed, t, e.envAbsolute)
	}) : r.push({
		stage: `env`,
		...e.envEmpty === void 0 ? {} : { empty: e.envEmpty },
		envVar: effectiveEnvName(e.envVar, t, e.envAbsolute),
		split: n.env
	}), e.configPath !== void 0 && r.push({
		stage: `config`,
		configPath: e.configPath,
		split: n.env
	}), e.prompt !== void 0 && r.push({
		stage: `prompt`,
		prompt: e.prompt,
		split: n.env
	}), e.defaultValue !== void 0 && r.push({
		stage: `default`,
		defaultValue: e.defaultValue
	}), r;
}
function stdinBindingOf(e) {
	for (let t of e) if (t.stage === `stdin`) return t;
}
function envBindingOf(e) {
	for (let t of e) if (t.stage === `env`) return t;
}
function bindingsBeforePrompt(e) {
	return e.filter((e) => stageRank(e.stage) < PROMPT_RANK);
}
function bindingsFromPrompt(e) {
	return e.filter((e) => stageRank(e.stage) >= PROMPT_RANK);
}
function withPromptBinding(e, t, n) {
	let r = t.filter((e) => e.stage !== `prompt`);
	if (n === void 0) return r;
	let i = r.findIndex((e) => stageRank(e.stage) > PROMPT_RANK), a = i === -1 ? r.length : i, o = splitBindingOf(e.separator, e.split).env;
	return [
		...r.slice(0, a),
		{
			stage: `prompt`,
			prompt: n,
			split: o
		},
		...r.slice(a)
	];
}
function stdinConsumers(e, t) {
	let n = [];
	for (let [t, r] of Object.entries(e)) r.stdin !== void 0 && n.push({
		kind: `flag`,
		name: t,
		stdin: r.stdin
	});
	for (let { name: e, schema: r } of t) r.stdin !== void 0 && n.push({
		kind: `arg`,
		name: e,
		stdin: r.stdin
	});
	return n;
}
function stdinConsumerReference(e) {
	return e.kind === `flag` ? `--${e.name}` : `<${e.name}>`;
}
function invocationSelectsStdin(e, t, n) {
	for (let [t, r] of Object.entries(e)) {
		let e = acceptsArgv(r) && Object.hasOwn(n.flags, t);
		if (inputSelectsStdin(r.stdin, e, e ? n.flags[t] : void 0)) return !0;
	}
	for (let { name: e, schema: r } of t) {
		let t = acceptsArgv(r) && Object.hasOwn(n.args, e), i = t ? n.args[e] : void 0;
		if (inputSelectsStdin(r.stdin, t && !argCollectedNothing(r, i), i)) return !0;
	}
	return !1;
}
function argCollectedNothing(e, t) {
	return e.variadic && Array.isArray(t) && t.length === 0;
}
function inputSelectsStdin(e, t, n) {
	return e === void 0 ? !1 : !t || n === void 0 ? stdinReadsWhenMissing(e) : stdinReadsOnDash(e) ? Array.isArray(n) ? n.includes(`-`) : n === `-` : !1;
}
function resolveExampleCommand(e, t) {
	return typeof e == `function` ? e(t) : e;
}
function assertUsableFlagKey(e, t) {
	if (t === `__proto__`) throw new CLIError(`Flag name '__proto__' is not usable as a flag`, {
		code: `INVALID_SCHEMA`,
		details: {
			command: e,
			flag: `__proto__`
		},
		suggest: `Rename the flag, for example to "proto"`
	});
}
function assertUsableFlagRecord(e, t) {
	if (Object.getOwnPropertySymbols(t).length > 0) throw new CLIError(`Command '${e}' flag names must be strings`, {
		code: `INVALID_SCHEMA`,
		details: { command: e }
	});
	let n = Object.getPrototypeOf(t);
	if (n !== Object.prototype && n !== null) throw new CLIError(`Command '${e}' flag record has a replaced prototype. A '__proto__' key sets the prototype instead of adding a flag, and an inherited flag is never read`, {
		code: `INVALID_SCHEMA`,
		details: { command: e },
		suggest: `Pass a plain object with no '__proto__' key, or a record built with Object.create(null)`
	});
}
function declaredFlagNames(e) {
	return e.flagDeclarationOrder ?? Object.keys(e.flags);
}
function flagOrderOverride(e, t) {
	return Object.keys(e).some((e, n) => e !== t[n]) ? t : void 0;
}
function withCommandFlag(e, t, n) {
	if (assertUsableFlagKey(e.name, t), Object.hasOwn(e.flags, t)) throw new CLIError(`Command '${e.name}' already defines flag --${t}`, {
		code: `FLAG_NAME_COLLISION`,
		details: {
			command: e.name,
			flag: t,
			surface: t,
			surfaceKind: `canonical`
		}
	});
	let r = withEnvFromName(t, n);
	validateFlagStdinEntry(e.name, t, r, e.flags, e.args);
	let i = {
		...e.flags,
		[t]: r
	}, a = flagOrderOverride(i, [...declaredFlagNames(e), t]), o = {
		...e,
		flags: i,
		...a === void 0 ? {} : { flagDeclarationOrder: a },
		hasAction: !1
	};
	return validateCommandFlagTree(o), o;
}
function assertUsableArgKey(e, t) {
	if (t === `__proto__`) throw new CLIError(`Argument name '${t}' is not usable as an argument`, {
		code: `INVALID_SCHEMA`,
		details: {
			command: e,
			arg: t
		},
		suggest: `Rename the argument, for example to "proto"`
	});
}
function checkHelpTopic(e, t) {
	if (typeof e != `string` || e === `all` || !/^[a-z][a-z0-9-]*$/u.test(e)) throw new CLIError(`Invalid help topic name '${e}'`, {
		code: `INVALID_SCHEMA`,
		suggest: `Use a lowercase name such as "runners". "all" is reserved for full help.`
	});
	if (typeof t != `string` || t.trim() === ``) throw new CLIError(`Help topic '${e}' requires a flag group name`, { code: `INVALID_SCHEMA` });
}
function buildCommandSchema(e) {
	if (e.name === `` || /\s/u.test(e.name)) throw new CLIError(`Command schema requires a non-empty name without whitespace`, {
		code: `INVALID_SCHEMA`,
		details: { name: e.name },
		suggest: `Pass a dispatch name such as { name: "deploy" }`
	});
	let t = e.flags ?? {};
	assertUsableFlagRecord(e.name, t);
	let n = {};
	for (let [r, i] of Object.entries(t)) {
		assertUsableFlagKey(e.name, r);
		let t = withEnvFromName(r, createFlagSchema(i));
		validateFlagStdinEntry(e.name, r, t, n, []), n[r] = t;
	}
	let r = [];
	for (let t of e.args ?? []) {
		let i = withEnvFromName(t.name, createArgSchema(t.schema));
		validateArgEntry(e.name, t.name, i, n, r), r.push({
			name: t.name,
			schema: i
		});
	}
	let i = e.flagDeclarationOrder === void 0 ? void 0 : flagOrderOverride(n, [.../* @__PURE__ */ new Set([...e.flagDeclarationOrder.filter((e) => Object.hasOwn(n, e)), ...Object.keys(n)])]), a = Object.entries(e.helpTopics ?? {});
	for (let [e, t] of a) checkHelpTopic(e, t);
	let o = {
		name: e.name,
		description: e.description,
		details: e.details,
		aliases: e.aliases ?? [],
		hidden: e.hidden ?? !1,
		examples: e.examples ?? [],
		flags: n,
		...i === void 0 ? {} : { flagDeclarationOrder: i },
		...a.length > 0 ? { helpTopics: Object.fromEntries(a) } : {},
		args: r,
		...e.constraints?.length ? { constraints: e.constraints } : {},
		...e.validators?.length ? { validators: e.validators } : {},
		hasAction: e.hasAction ?? !1,
		interactive: e.interactive,
		commands: (e.commands ?? []).map((e) => buildCommandSchema(e))
	};
	return checkCommandConstraints(o), o;
}
function withEnvFromName(e, t) {
	return t.envFromName ? {
		...t,
		envVar: deriveEnvName(e),
		envFromName: !1
	} : t;
}
function createCommandSchema(e) {
	let t = buildCommandSchema(e);
	return validateCommandFlagTree(t), t;
}
function validateArgEntry(e, t, n, r, i) {
	assertUsableArgKey(e, t), acceptsArgv(n) && assertVariadicIsLast(e, t, i), assertStdinExclusivity(e, {
		kind: `arg`,
		name: t,
		stdin: n.stdin
	}, r, i);
}
function assertVariadicIsLast(e, t, n) {
	let r = n.find((e) => acceptsArgv(e.schema) && e.schema.variadic);
	if (r !== void 0) throw new CLIError(`Argument <${t}> comes after variadic argument <${r.name}>, which consumes every remaining positional`, {
		code: `INVALID_BUILDER_STATE`,
		details: {
			command: e,
			arg: t,
			variadicArg: r.name
		},
		suggest: `Declare <${t}> before <${r.name}>, or drop .variadic() from <${r.name}>`
	});
}
function assertStdinExclusivity(e, t, n, r) {
	let i = t.stdin;
	if (i !== void 0) {
		for (let a of stdinConsumers(n, r)) if ((a.kind !== t.kind || a.name !== t.name) && (i.consume !== `broadcast` || a.stdin.consume !== `broadcast`)) throw new CLIError(`Only one input may consume stdin exclusively; ${stdinConsumerReference(a)} already consumes stdin`, {
			code: `DUPLICATE_STDIN_INPUT`,
			details: {
				command: e,
				...t.kind === `flag` ? { flag: t.name } : { arg: t.name },
				...a.kind === `flag` ? { existingFlag: a.name } : { existingArg: a.name }
			},
			suggest: `Keep .stdin() on a single input per command, or declare every stdin input with { consume: 'broadcast' }`
		});
	}
}
function validateFlagStdinEntry(e, t, n, r, i) {
	assertStdinExclusivity(e, {
		kind: `flag`,
		name: t,
		stdin: n.stdin
	}, r, i);
}
function formatFlagToken(e, t) {
	return t === `alias` && e.length === 1 ? `-${e}` : `--${e}`;
}
function describeFlagForm(e) {
	if (e.kind === `canonical`) return `canonical flag ${formatFlagToken(e.name, e.kind)}`;
	if (e.kind === `negation`) return `${e.hidden ? `hidden ` : ``}negated spelling ${formatFlagToken(e.name, e.kind)}`;
	let t = e.name.length === 1 ? `short alias` : `long alias`;
	return `${e.hidden ? `hidden ` : ``}${t} ${formatFlagToken(e.name, e.kind)}`;
}
function listFlagForms(e, t) {
	if (!acceptsArgv(t)) return [];
	let n = getFlagNegatedName(e, t);
	return [
		{
			owner: e,
			name: e,
			kind: `canonical`,
			hidden: !1
		},
		...t.aliases.map((t) => ({
			owner: e,
			name: t.name,
			kind: `alias`,
			hidden: t.hidden
		})),
		...n !== void 0 && t.negation !== void 0 ? [{
			owner: e,
			name: n,
			kind: `negation`,
			hidden: t.negation.hidden
		}] : []
	];
}
function throwFlagCollisionError(e, t, n, r) {
	let i = r?.inherited ?? !1, a = `flag ${formatFlagToken(n.owner, `canonical`)}`, o = `Command '${e}' ${a}`;
	throw new CLIError(i ? `${o} propagates ${describeFlagForm(n)}, which collides with ${describeFlagForm(t)} on flag ${formatFlagToken(t.owner, `canonical`)}` : `Command '${e}' flag ${formatFlagToken(t.owner, `canonical`)} ${describeFlagForm(t)} collides with ${describeFlagForm(n)} on ${a}`, {
		code: i ? `PROPAGATED_FLAG_COLLISION` : `FLAG_NAME_COLLISION`,
		details: {
			command: e,
			flag: t.owner,
			surface: t.name,
			surfaceKind: t.kind,
			hidden: t.hidden,
			existingFlag: n.owner,
			existingSurface: n.name,
			existingSurfaceKind: n.kind,
			existingHidden: n.hidden,
			inherited: i
		}
	});
}
function validateLocalFlagCollisions(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let [r, i] of Object.entries(t)) for (let t of listFlagForms(r, i)) {
		let r = n.get(t.name);
		r !== void 0 && throwFlagCollisionError(e, t, r), n.set(t.name, t);
	}
}
function validateInheritedFlagCollisions(e, t, n) {
	let r = /* @__PURE__ */ new Map();
	for (let [e, n] of Object.entries(t)) for (let t of listFlagForms(e, n)) r.set(t.name, t);
	for (let [t, i] of Object.entries(n)) for (let n of listFlagForms(t, i)) {
		let t = r.get(n.name);
		t !== void 0 && throwFlagCollisionError(e, n, t, { inherited: !0 });
	}
}
function buildInheritedFlagsForChildren(e, t) {
	let n = { ...e };
	for (let e of Object.keys(t)) delete n[e];
	for (let [e, r] of Object.entries(t)) r.propagate && (n[e] = r);
	return n;
}
function validateCommandFlagTree(e, t = {}) {
	validateLocalFlagCollisions(e.name, e.flags);
	let n = { ...t };
	for (let t of Object.keys(e.flags)) delete n[t];
	validateInheritedFlagCollisions(e.name, n, e.flags);
	let r = {
		...n,
		...e.flags
	};
	for (let [t, n] of Object.entries(r)) validateFlagStdinEntry(e.name, t, n, r, e.args);
	let i = buildInheritedFlagsForChildren(t, e.flags);
	for (let t of e.commands) validateCommandFlagTree(t, i);
}
function eraseBuilder(e) {
	return e;
}
var CommandBuilder = class e {
	schema;
	handler;
	_subcommands;
	_executionSteps;
	constructor(e, t, n, r) {
		this.schema = e, this.handler = t, this._subcommands = n ?? [], this._executionSteps = r ?? [];
	}
	helpTopic(t, n) {
		return checkHelpTopic(t, n), new e({
			...this.schema,
			helpTopics: {
				...this.schema.helpTopics,
				[t]: n
			}
		}, this.handler, this._subcommands, this._executionSteps);
	}
	constrain(t) {
		let n = [...this.schema.constraints ?? [], ...t(constraintBuilder(this.schema))];
		if (n.length === 0) return this;
		let r = {
			...this.schema,
			constraints: n
		};
		return checkCommandConstraints(r), new e(r, this.handler, this._subcommands, this._executionSteps);
	}
	validate(t, n) {
		if (!isStandardSchemaV1(t)) throw new CLIError(`Command validation requires a Standard Schema v1 validator`, {
			code: `INVALID_SCHEMA`,
			details: { command: this.schema.name }
		});
		let r = [...this.schema.validators ?? [], {
			schema: t,
			input: n?.input ?? `flags`
		}];
		return new e({
			...this.schema,
			validators: r
		}, this.handler, this._subcommands, this._executionSteps);
	}
	interactive(t) {
		let n = t;
		return new e({
			...this.schema,
			interactive: n
		}, this.handler, this._subcommands, this._executionSteps);
	}
	derive(t) {
		let n = t;
		return new e({
			...this.schema,
			hasAction: !1
		}, void 0, this._subcommands, [...this._executionSteps, {
			kind: `derive`,
			handler: n
		}]);
	}
	middleware(t) {
		return new e({
			...this.schema,
			hasAction: !1
		}, void 0, this._subcommands, [...this._executionSteps, {
			kind: `middleware`,
			handler: t._handler
		}]);
	}
	description(t) {
		return new e({
			...this.schema,
			description: t
		}, this.handler, this._subcommands, this._executionSteps);
	}
	details(t) {
		return new e({
			...this.schema,
			details: t
		}, this.handler, this._subcommands, this._executionSteps);
	}
	alias(t) {
		return new e({
			...this.schema,
			aliases: [...this.schema.aliases, t]
		}, this.handler, this._subcommands, this._executionSteps);
	}
	hidden() {
		return new e({
			...this.schema,
			hidden: !0
		}, this.handler, this._subcommands, this._executionSteps);
	}
	example(t, n) {
		let r = n === void 0 ? { command: t } : {
			command: t,
			description: n
		};
		return new e({
			...this.schema,
			examples: [...this.schema.examples, r]
		}, this.handler, this._subcommands, this._executionSteps);
	}
	flag(t, n) {
		let r = withCommandFlag(this.schema, t, n.schema);
		return new e(r, void 0, this._subcommands, this._executionSteps);
	}
	flags(t) {
		assertUsableFlagRecord(this.schema.name, t);
		let n = this.schema, r = t;
		for (let e of Object.getOwnPropertyNames(r)) {
			let t = r[e];
			if (t === void 0) throw new CLIError(`Command '${n.name}' flag --${e} requires a flag builder`, {
				code: `INVALID_SCHEMA`,
				details: {
					command: n.name,
					flag: e
				}
			});
			n = withCommandFlag(n, e, t.schema);
		}
		return new e({
			...n,
			hasAction: !1
		}, void 0, this._subcommands, this._executionSteps);
	}
	arg(t, n) {
		let r = withEnvFromName(t, n.schema);
		validateArgEntry(this.schema.name, t, r, this.schema.flags, this.schema.args);
		let i = {
			name: t,
			schema: r
		}, a = [...this.schema.args, i];
		return new e({
			...this.schema,
			args: a,
			hasAction: !1
		}, void 0, this._subcommands, this._executionSteps);
	}
	command(t) {
		let n = {
			...this.schema,
			commands: [...this.schema.commands, t.schema]
		};
		return validateCommandFlagTree(n), new e(n, this.handler, [...this._subcommands, eraseBuilder(t)], this._executionSteps);
	}
	action(t) {
		return new e({
			...this.schema,
			hasAction: !0
		}, t, this._subcommands, this._executionSteps);
	}
};
function command(e) {
	return new CommandBuilder(createCommandSchema({ name: e }));
}
function wasExplicit(e) {
	return e !== void 0 && e.stage !== "default";
}
const absent = Object.freeze({
	present: !1,
	count: 0,
	occurrences: Object.freeze([])
});
function createOccurrenceRecorder(e) {
	let t = /* @__PURE__ */ new Map();
	return {
		context: Object.freeze({
			metadata: e,
			flag(e) {
				let n = t.get(e);
				return n ? Object.freeze({
					present: !0,
					count: n.length,
					occurrences: Object.freeze([...n])
				}) : absent;
			}
		}),
		record(e, n, r, i) {
			let a = Object.freeze({
				spelling: n,
				index: r,
				negated: i
			}), o = t.get(e);
			o ? o.push(a) : t.set(e, [a]);
		}
	};
}
const STDIN_OCCURRENCE = { kind: `stdin` };
const NEGATED_OCCURRENCE = { kind: `negated` };
const INCREMENT_OCCURRENCE = { kind: `increment` };
function occurrenceValue(e) {
	switch (e.kind) {
		case `value`: return e.value;
		case `entry`: return [e.key, e.value];
		case `stdin`: return `-`;
		case `negated`: return !1;
		case `increment`: return 1;
		case `aggregated`: return e.value;
	}
}
function projectOccurrences(e, t) {
	if (e.kind === `count`) return projectCount(t);
	if (e.kind === `one`) {
		let e = t[t.length - 1];
		return e === void 0 ? void 0 : occurrenceValue(e);
	}
	return t.map(occurrenceValue);
}
function projectCount(e) {
	let t;
	for (let n of e) t = n.kind === `increment` ? (typeof t == `number` ? t : 0) + 1 : occurrenceValue(n);
	return t;
}
function liftOccurrences(e, t, n) {
	return Array.isArray(t) ? t.map((t) => liftElement(e, t, n)) : [{
		kind: `aggregated`,
		value: t
	}];
}
function liftElement(e, t, n) {
	if (n && t === `-`) return STDIN_OCCURRENCE;
	if (e.kind === `entries`) {
		let e = entryPairOf(t);
		if (e !== void 0) return {
			kind: `entry`,
			key: e[0],
			value: e[1]
		};
	}
	return {
		kind: `value`,
		value: t
	};
}
function entryPairOf(e) {
	if (!Array.isArray(e) || e.length !== 2) return;
	let t = e[0], n = e[1];
	return typeof t == `string` ? [t, n] : void 0;
}
function readAggregated(e) {
	let t = e.length === 1 ? e[0] : void 0;
	return t?.kind === `aggregated` ? { value: t.value } : void 0;
}
function entryPairsOf(e) {
	let t = [];
	for (let n of e) n.kind === `entry` && t.push([n.key, n.value]);
	return t;
}
function tokenize(e) {
	let t = [], n = !1;
	for (let r of e) if (n) t.push({
		kind: `positional`,
		value: r
	});
	else if (r === `--`) t.push({ kind: `separator` }), n = !0;
	else if (r.startsWith(`--`)) {
		let e = r.indexOf(`=`);
		e === -1 ? t.push({
			kind: `long-flag`,
			name: r.slice(2),
			value: void 0
		}) : t.push({
			kind: `long-flag`,
			name: r.slice(2, e),
			value: r.slice(e + 1)
		});
	} else r.startsWith(`-`) && r.length > 1 ? t.push({
		kind: `short-flags`,
		chars: r.slice(1)
	}) : t.push({
		kind: `positional`,
		value: r
	});
	return t;
}
function helpFlagMode(e) {
	if (e === `--help=all`) return `all`;
	if (e === `--help` || e === `-h`) return `short`;
}
function requestedHelpMode(e, t) {
	for (let [n, r] of e.entries()) {
		if (isHyphenOperand(e, n)) continue;
		if (r === `--`) break;
		let i = helpFlagMode(r);
		if (i !== void 0) return i;
		if (t !== void 0 && r.startsWith(`--help=`)) {
			let e = r.slice(7), n = Object.hasOwn(t, e) ? t[e] : void 0;
			if (n !== void 0) return {
				name: e,
				group: n
			};
		}
	}
}
function requestsHelp(e, t) {
	return requestedHelpMode(e, t) !== void 0;
}
const sensitiveFlagDiagnostics = /* @__PURE__ */ new WeakMap();
const deferredFlagDiagnostics = /* @__PURE__ */ new WeakMap();
const deferredCustomFlags = /* @__PURE__ */ new WeakMap();
function pendingFlagReads(e) {
	return deferredCustomFlags.get(e);
}
function pendingFlagErrors(e) {
	return deferredFlagDiagnostics.get(e);
}
function redactFlagParseError(e) {
	return sensitiveFlagDiagnostics.get(e)?.() ?? e;
}
function flagDiagnostic(e, t) {
	let n = e(t);
	return sensitiveFlagDiagnostics.set(n, () => e(!0)), n;
}
function retainFlagError(e, t, n) {
	let r = deferredFlagDiagnostics.get(e);
	if (!(n instanceof ParseError) || !sensitiveFlagDiagnostics.has(n) || r === void 0) throw n;
	r.has(t) || r.set(t, n);
}
function kebabToCamel(e) {
	return e.replace(/-+([a-z0-9])/g, (e, t) => t.toUpperCase());
}
function camelToKebab(e) {
	return e.replace(/([a-z0-9])([A-Z])/g, `$1-$2`).toLowerCase();
}
function counterpartSpelling(e) {
	if (e.length < 2) return;
	if (e.includes(`-`)) {
		let t = kebabToCamel(e);
		return t === e ? void 0 : t;
	}
	let t = camelToKebab(e);
	return t === e ? void 0 : t;
}
function negationCounterpart(e) {
	if (!e.negated || e.schema.negation?.alias !== void 0) return;
	let t = counterpartSpelling(e.name);
	return t === void 0 ? void 0 : `no-${t}`;
}
function buildFlagLookup(e, t) {
	let n = /* @__PURE__ */ new Map();
	for (let [t, r] of Object.entries(e)) {
		if (!acceptsArgv(r)) continue;
		n.set(t, {
			name: t,
			schema: r,
			negated: !1,
			parity: !1
		});
		for (let e of getFlagAliasNames(r, { includeHidden: !0 })) n.set(e, {
			name: t,
			schema: r,
			negated: !1,
			parity: !1
		});
		let e = getFlagNegatedName(t, r);
		e !== void 0 && n.set(e, {
			name: t,
			schema: r,
			negated: !0,
			parity: !1
		});
	}
	if (t?.caseParity !== !1) {
		let e = [...n];
		for (let [t, r] of e) {
			let e = counterpartSpelling(t);
			e !== void 0 && !n.has(e) && n.set(e, {
				...r,
				parity: !0
			});
		}
		for (let [, t] of e) {
			let e = negationCounterpart(t);
			e !== void 0 && !n.has(e) && n.set(e, {
				...t,
				parity: !0
			});
		}
	}
	return n;
}
function occurrencesOf(e, t, n) {
	let r = e.get(t);
	if (r !== void 0) return r;
	let i = {
		schema: n,
		occurrences: [],
		counted: 0
	};
	return e.set(t, i), i;
}
function recordFlagOccurrence(e, t, n, r, i, a) {
	let o = deferredCustomFlags.get(e);
	if (o !== void 0 && deferredFlagDiagnostics.get(e)?.size && flagValueSchema(n).codec.name === `custom`) {
		let s = o.get(t);
		o.set(t, (o = !0) => {
			if (s?.(!1), recordFlagValue(e, t, n, r, i, a), o) {
				let r = occurrencesOf(e, t, n);
				return projectOccurrences(flagCardinality(n), r.occurrences.flatMap((e) => e.items));
			}
		});
	} else try {
		recordFlagValue(e, t, n, r, i, a);
	} catch (n) {
		retainFlagError(e, t, n);
	}
}
function recordFlagValue(e, t, n, r, i, a) {
	let o = occurrencesOf(e, t, n);
	if (o.counted += 1, o.counted > 1 && n.duplicates === `error`) {
		let e = o.counted, a = [...o.occurrences.filter((e) => e.policed).map((e) => e.reported), r];
		throw flagDiagnostic((n) => {
			let r = diagnosticValue(n, a);
			return new ParseError(`Flag --${t} may only be specified once`, {
				code: `DUPLICATE_FLAG`,
				details: {
					flag: t,
					input: i,
					count: e,
					...r.kind === `visible` ? { values: r.value } : {}
				}
			});
		}, n.sensitive);
	}
	o.counted > 1 && n.duplicates === `first` || o.occurrences.push({
		policed: !0,
		reported: r,
		items: a()
	});
}
function recordCountIncrement(e, t, n) {
	occurrencesOf(e, t, n).occurrences.push({
		policed: !1,
		reported: void 0,
		items: [INCREMENT_OCCURRENCE]
	});
}
function projectFlags(e) {
	let t = {};
	for (let [n, r] of e) t[n] = projectOccurrences(flagCardinality(r.schema), r.occurrences.flatMap((e) => e.items));
	return t;
}
function flagExpectsValue(e) {
	return e.kind !== `boolean` && e.kind !== `count`;
}
function consumesSeparateBoolean(e, t) {
	return !e.negated && e.schema.separateValue === !0 && (t === `true` || t === `false` || t === `1` || t === `0`);
}
function withHyphenOperands(e, t, n, r = !1) {
	if (!Object.values(t).some((e) => e.allowHyphenValues)) return e;
	let i = buildFlagLookup(t, n), a;
	for (let t = 0; t < e.length; t++) {
		let n = e[t];
		if (n === `--`) break;
		let o = adjacentArgvValue(e, t);
		if (!n?.startsWith(`-`) || !o?.startsWith(`-`) || o === `--` || o === `-`) continue;
		let s = followingValueFlag(n, i, r);
		s?.schema.allowHyphenValues ? (a ??= sliceArgvHead(e, e.length), markHyphenOperand(a, ++t)) : s?.schema.variadic && n.startsWith(`--`) && variadicLongValueCount(e, t, i, !1) > 0 && t++;
	}
	return a ?? e;
}
function followingValueFlag(e, t, n = !1) {
	if (e.startsWith(`--`)) return e.includes(`=`) ? void 0 : t.get(e.slice(2));
	for (let r = 1; r < e.length; r++) {
		let i = t.get(e.charAt(r));
		if (!i) {
			if (n) continue;
			return;
		}
		if (flagExpectsValue(i.schema)) return r === e.length - 1 ? i : void 0;
	}
}
function separateFlagValue(e, t, n, r) {
	let i = t === e.length ? r : e[t];
	if (i !== void 0 && i !== `--`) return isPositionalValue(i) || n.allowHyphenValues && !hasArgvBoundary(e, t) ? i : void 0;
}
function isPositionalValue(e) {
	return e === `-` || !e.startsWith(`-`);
}
function acceptsVariadicValue(e, t, n, r) {
	if (e === `--`) return !1;
	if (isPositionalValue(e)) return !0;
	if (!n) return !1;
	if (r) return !0;
	if (helpFlagMode(e) !== void 0) return !1;
	let i = e.startsWith(`--`) ? e.slice(2).split(`=`, 1)[0] : e.charAt(1);
	return i === void 0 || !t.has(i);
}
function variadicLongValueCount(e, t, n, r, i) {
	let a = e[t]?.slice(2), o = a !== void 0 && n.get(a)?.schema.allowHyphenValues === !0, s = 0;
	for (let a = t + 1; !hasArgvBoundary(e, a); a++) {
		let t = a === e.length ? i : e[a];
		if (t === void 0 || !acceptsVariadicValue(t, n, !r && s === 0, o)) break;
		s++;
	}
	return s;
}
function isStdinSentinel(e, t) {
	return e === `-` && t !== void 0 && stdinReadsOnDash(t);
}
function coerceFlagValue(e, t, n, r = `--${e}`) {
	return occurrenceValue(flagTokenOccurrence(e, t, n, r));
}
function flagTokenOccurrence(e, t, n, r) {
	if (isStdinSentinel(t, n.stdin)) return STDIN_OCCURRENCE;
	let i = flagCardinality(n);
	if (i.kind === `count`) return {
		kind: `value`,
		value: coerceCountToken(e, t, r, n.sensitive)
	};
	if (i.kind === `entries`) {
		let [i, a] = coerceEntryToken(e, t, n, r);
		return {
			kind: `entry`,
			key: i,
			value: a
		};
	}
	return {
		kind: `value`,
		value: coerceElementToken(e, t, n, r)
	};
}
function coerceElementToken(e, t, n, r) {
	let i = decodeValue(flagValueSchema(n), t, `token`);
	if (i.ok) return i.value;
	throw flagValueError(e, r, t, i.failure, n.sensitive);
}
function coerceCountToken(e, t, n, r) {
	let i = t.trim() === `` ? NaN : Number(t);
	if (!Number.isInteger(i) || i < 0) throw flagDiagnostic((r) => {
		let i = diagnosticValue(r, t);
		return new ParseError(`Invalid count value '${i.text}' for flag ${n}. Use a non-negative integer`, {
			code: `INVALID_VALUE`,
			details: {
				flag: e,
				input: n,
				...i.kind === `visible` ? { value: i.value } : {},
				expected: `count`
			}
		});
	}, r);
	return i;
}
function coerceEntryToken(e, t, n, r) {
	let i = splitEntryPair(t);
	if (i === void 0) throw flagDiagnostic((n) => {
		let i = diagnosticValue(n, t);
		return new ParseError(`Invalid value '${i.text}' for flag ${r}. Use KEY=VALUE`, {
			code: `INVALID_VALUE`,
			details: {
				flag: e,
				input: r,
				...i.kind === `visible` ? { value: i.value } : {},
				expected: `key=value`
			}
		});
	}, n.sensitive);
	return [i[0], coerceElementToken(e, i[1], n, r)];
}
function valueParseError(e, t, n) {
	let r = diagnosticValue(e.sensitive, t), i = {
		...e.details,
		...r.kind === `visible` ? { value: r.value } : {}
	};
	switch (n.kind) {
		case `type`: return n.expected === `number` ? new ParseError(`Invalid number value '${r.text}' for ${e.label}`, {
			code: `INVALID_VALUE`,
			details: {
				...i,
				expected: `number`
			}
		}) : n.expected === `boolean` ? new ParseError(`Invalid boolean value '${r.text}' for ${e.label}. Use true/false or 1/0`, {
			code: `INVALID_VALUE`,
			details: {
				...i,
				expected: `boolean`
			}
		}) : new ParseError(`Invalid value '${r.text}' for ${e.label}`, {
			code: `INVALID_VALUE`,
			details: {
				...i,
				expected: `string`
			}
		});
		case `enum`: {
			let t = n.enumValues;
			return t === void 0 ? new ParseError(`${e.enumLabel} is misconfigured: no allowed values declared`, {
				code: `INVALID_SCHEMA`,
				details: e.enumDetails
			}) : new ParseError(`Invalid value '${r.text}' for ${e.label}. Allowed: ${t.join(`, `)}`, {
				code: `INVALID_VALUE`,
				details: {
					...i,
					allowed: t
				}
			});
		}
		case `string-constraint`: return new ParseError(`Invalid value '${r.text}' for ${e.label}: ${describeStringConstraintViolation(n.violation)}`, {
			code: `INVALID_VALUE`,
			details: {
				...i,
				expected: `string`,
				...stringConstraintDetails(n.violation)
			}
		});
		case `number-constraint`: return new ParseError(`Invalid number value '${r.text}' for ${e.label}: ${describeNumberConstraintViolation(n.violation)}`, {
			code: `INVALID_VALUE`,
			details: {
				...i,
				expected: `number`,
				constraint: n.violation.kind,
				...`bound` in n.violation ? { bound: n.violation.bound } : {}
			}
		});
		case `thrown`: {
			if (n.error instanceof ParseError) return e.sensitive ? new ParseError(n.error.message, {
				code: n.error.code,
				exitCode: n.error.exitCode,
				details: e.details,
				...n.error.suggest === void 0 ? {} : { suggest: n.error.suggest }
			}) : n.error;
			let t = n.error instanceof Error ? n.error.message : String(n.error);
			return new ParseError(`Failed to parse ${e.label} value '${r.text}': ${t}`, {
				code: `INVALID_VALUE`,
				details: i,
				...r.kind === `visible` ? { cause: n.error } : {}
			});
		}
	}
}
function flagValueError(e, t, n, r, i) {
	return flagDiagnostic((i) => valueParseError({
		details: {
			flag: e,
			input: t
		},
		label: `flag ${t}`,
		enumDetails: {
			flag: e,
			kind: `enum`,
			missing: `enumValues`
		},
		enumLabel: `Enum flag --${e}`,
		sensitive: i
	}, n, r), i);
}
function argTokenOccurrence(e, t, n) {
	if (isStdinSentinel(t, n.stdin)) return STDIN_OCCURRENCE;
	if (argCardinality(n).kind === `entries`) {
		let r = splitEntryPair(t);
		if (r === void 0) {
			let r = diagnosticValue(n.sensitive, t);
			throw new ParseError(`Invalid value '${r.text}' for argument <${e}>. Use KEY=VALUE`, {
				code: `INVALID_VALUE`,
				details: {
					arg: e,
					...r.kind === `visible` ? { value: r.value } : {},
					expected: `key=value`
				}
			});
		}
		return {
			kind: `entry`,
			key: r[0],
			value: decodeArgToken(e, r[1], n)
		};
	}
	return {
		kind: `value`,
		value: decodeArgToken(e, t, n)
	};
}
function decodeArgToken(e, t, n) {
	let r = decodeValue(argValueSchema(n), t, `token`);
	if (r.ok) return r.value;
	throw argValueError(e, t, r.failure, n.sensitive);
}
function argValueError(e, t, n, r) {
	return valueParseError({
		details: { arg: e },
		label: `argument <${e}>`,
		enumDetails: {
			arg: e,
			kind: `enum`,
			missing: `enumValues`
		},
		enumLabel: `Enum argument <${e}>`,
		sensitive: r
	}, t, n);
}
function parse$1(e, t, n) {
	return parseCommand(e, t, n, /* @__PURE__ */ new Map());
}
function parseForExecution(e, t, n, r) {
	let i = /* @__PURE__ */ new Map();
	e.interactive !== void 0 && (deferredFlagDiagnostics.set(i, /* @__PURE__ */ new Map()), deferredCustomFlags.set(i, /* @__PURE__ */ new Map()));
	let { record: a, context: o } = createOccurrenceRecorder(n);
	return {
		parsed: parseCommand(e, t, r, i, a),
		context: o
	};
}
function parseCommand(e, t, n, r, i) {
	let a = tokenize(t), o = buildFlagLookup(e.flags, n), s = [], c = 0;
	for (; c < a.length;) {
		let e = a[c];
		if (e === void 0) break;
		if (e.kind === `separator`) c++;
		else if (e.kind === `positional`) s.push(e.value), c++;
		else try {
			c = e.kind === `long-flag` ? parseLongFlag(e, t, c, o, r, i) : parseShortFlags(e, t, c, o, r, i);
		} catch (e) {
			if (!(e instanceof ParseError) || !deferredFlagDiagnostics.get(r)?.size) throw e;
			c++;
		}
	}
	let l = deferredFlagDiagnostics.get(r), u = l?.size ? {} : mapPositionals(e.args.filter((e) => acceptsArgv(e.schema)), s), d = projectFlags(r);
	l !== void 0 && deferredFlagDiagnostics.set(d, l);
	let f = deferredCustomFlags.get(r);
	return f?.size && deferredCustomFlags.set(d, f), {
		flags: d,
		args: u
	};
}
function parseLongFlag(e, t, n, r, i, a) {
	let o = r.get(e.name);
	if (!o) {
		let t = suggestFlag(e.name, r);
		throw new ParseError(`Unknown flag --${e.name}${t ? `. Did you mean --${t}?` : ``}`, {
			code: `UNKNOWN_FLAG`,
			details: {
				flag: e.name,
				...t ? { suggestion: t } : {}
			},
			...t ? { suggest: `--${t}` } : {}
		});
	}
	let { name: s, schema: c, negated: l } = o, u = `--${e.name}`;
	if (a?.(s, u, n, l), l) return e.value === void 0 ? (recordFlagOccurrence(i, s, c, !1, u, () => [NEGATED_OCCURRENCE]), n + 1) : (retainFlagError(i, s, flagDiagnostic((t) => {
		let n = diagnosticValue(t, e.value);
		return new ParseError(`Flag ${u} does not take a value`, {
			code: `INVALID_VALUE`,
			details: {
				flag: s,
				input: e.name,
				...n.kind === `visible` ? { value: n.value } : {}
			}
		});
	}, c.sensitive)), n + 1);
	if (!flagExpectsValue(c)) {
		let r = adjacentArgvValue(t, n), a = e.value === void 0 && consumesSeparateBoolean(o, r) ? r : void 0, l = e.value ?? a;
		if (l !== void 0) try {
			let e = flagTokenOccurrence(s, l, c, u);
			recordFlagOccurrence(i, s, c, occurrenceValue(e), u, () => [e]);
		} catch (e) {
			retainFlagError(i, s, e);
		}
		else c.kind === `count` ? recordCountIncrement(i, s, c) : recordFlagOccurrence(i, s, c, !0, u, () => [{
			kind: `value`,
			value: !0
		}]);
		return n + (a === void 0 ? 1 : 2);
	}
	if (c.variadic === !0) {
		let a = variadicLongValueCount(t, n, r, e.value !== void 0), o = t.slice(n + 1, n + a + 1), l = e.value === void 0 ? o : [e.value, ...o];
		if (l.length === 0) throw missingValue(s, e.name, c.kind);
		return recordFlagOccurrence(i, s, c, l, u, () => l.flatMap((e) => flagTokenOccurrences(s, c, e, u))), n + 1 + a;
	}
	if (e.value !== void 0) {
		let t = e.value;
		return recordFlagOccurrence(i, s, c, t, u, () => flagTokenOccurrences(s, c, t, u)), n + 1;
	}
	let d = separateFlagValue(t, n + 1, c);
	if (d === void 0) throw missingValue(s, e.name, c.kind);
	return recordFlagOccurrence(i, s, c, d, u, () => flagTokenOccurrences(s, c, d, u)), n + 2;
}
function missingValue(e, t, n) {
	return new ParseError(`Flag --${t} requires a value`, {
		code: `MISSING_VALUE`,
		details: {
			flag: e,
			input: t,
			kind: n
		}
	});
}
function parseShortFlags(e, t, n, r, i, a) {
	let { chars: o } = e, s = n + 1;
	for (let e = 0; e < o.length; e++) {
		let c = o.charAt(e), l = r.get(c);
		if (!l) throw new ParseError(`Unknown flag -${c}`, {
			code: `UNKNOWN_FLAG`,
			details: { flag: c }
		});
		let { name: u, schema: d } = l, f = `-${c}`;
		if (a?.(u, f, n, l.negated), !flagExpectsValue(d)) {
			d.kind === `count` ? recordCountIncrement(i, u, d) : recordFlagOccurrence(i, u, d, !0, f, () => [{
				kind: `value`,
				value: !0
			}]);
			continue;
		}
		if (e < o.length - 1) {
			let t = o.slice(e + 1);
			recordFlagOccurrence(i, u, d, t, f, () => flagTokenOccurrences(u, d, t, f));
			break;
		}
		let p = separateFlagValue(t, s, d);
		if (p === void 0) throw new ParseError(`Flag -${c} requires a value`, {
			code: `MISSING_VALUE`,
			details: {
				flag: u,
				input: c,
				kind: d.kind
			}
		});
		recordFlagOccurrence(i, u, d, p, f, () => flagTokenOccurrences(u, d, p, f)), s++;
	}
	return s;
}
function flagTokenOccurrences(e, t, n, r = `--${e}`) {
	let i = flagCardinality(t);
	return isCollection(i) ? splitCliToken(i.cliSplit, n, t).map((n) => flagTokenOccurrence(e, n, t, r)) : [flagTokenOccurrence(e, n, t, r)];
}
function splitCliToken(e, t, n) {
	return isStdinSentinel(t, n.stdin) ? [t] : e.format === `delimiter` ? t.split(e.delimiter).filter((e) => e.length > 0) : [t];
}
const WHOLE_TOKEN = { format: `whole` };
function cliSplitOf(e) {
	return e.kind === `many` || e.kind === `entries` ? e.cliSplit : WHOLE_TOKEN;
}
function mapPositionals(e, t) {
	let n = {}, r = 0;
	for (let i of e) {
		let e = argCardinality(i.schema), a = cliSplitOf(e);
		if (i.schema.variadic) {
			let o = t.slice(r).flatMap((e) => splitCliToken(a, e, { stdin: i.schema.stdin }).map((e) => argTokenOccurrence(i.name, e, i.schema)));
			n[i.name] = projectOccurrences(e, o), r = t.length;
			break;
		}
		let o = t[r];
		if (o !== void 0) {
			let t = splitCliToken(a, o, { stdin: i.schema.stdin }).map((e) => argTokenOccurrence(i.name, e, i.schema));
			n[i.name] = projectOccurrences(e, t), r++;
		}
	}
	if (r < t.length) {
		let n = t.slice(r);
		throw new ParseError(`Unexpected positional argument${n.length > 1 ? `s` : ``}: ${n.join(`, `)}`, {
			code: `UNEXPECTED_POSITIONAL`,
			details: {
				excess: n,
				expected: e.length
			}
		});
	}
	return n;
}
function suggestFlag(e, t) {
	let n, r = 1 / 0, i = Math.max(2, Math.floor(e.length / 2));
	for (let [a, o] of t) {
		if (a.length < 2 || o.parity || o.negated && o.schema.negation?.hidden === !0) continue;
		let t = o.schema.aliases.find((e) => e.name === a);
		if (a !== o.name && !o.negated && t?.hidden) continue;
		let s = levenshtein$1(e, a);
		s < r && s <= i && (r = s, n = a);
	}
	return n;
}
function levenshtein$1(e, t) {
	if (e === t) return 0;
	if (e.length === 0) return t.length;
	if (t.length === 0) return e.length;
	let n = e.length <= t.length ? e : t, r = e.length <= t.length ? t : e, i = n.length, a = r.length, o = Array.from({ length: i + 1 }, (e, t) => t);
	for (let e = 1; e <= a; e++) {
		let t = o[0] ?? 0;
		o[0] = e;
		for (let a = 1; a <= i; a++) {
			let i = n.charAt(a - 1) === r.charAt(e - 1) ? 0 : 1, s = Math.min((o[a] ?? 0) + 1, (o[a - 1] ?? 0) + 1, t + i);
			t = o[a] ?? 0, o[a] = s;
		}
	}
	return o[i] ?? 0;
}
function collectPropagatedFlags(e) {
	return Object.fromEntries(collectPropagatedFlagEntries(e));
}
function collectPropagatedFlagEntries(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n = 0; n < e.length - 1; n++) {
		let r = e[n];
		if (r !== void 0) for (let i of declaredFlagNames(r)) {
			let a = r.flags[i];
			if (a?.propagate) {
				let r = !1;
				for (let t = n + 1; t < e.length - 1; t++) {
					let n = e[t];
					if (n !== void 0 && Object.hasOwn(n.flags, i)) {
						r = !0;
						break;
					}
				}
				r || t.set(i, a);
			}
		}
	}
	let n = e[e.length - 1];
	if (n !== void 0) for (let e of Object.keys(n.flags)) t.delete(e);
	return t;
}
function dispatch(e, t, n = [], r = /* @__PURE__ */ new Map(), i) {
	let a = -1;
	for (let t = 0; t < e.length; t++) {
		let n = e[t];
		if (!(n === void 0 || isHyphenOperand(e, t))) {
			if (n === `--`) {
				t + 1 < e.length && (a = t + 1);
				break;
			}
			if (n.startsWith(`-`)) t += followingDispatchValueCount(e, t, n, r);
			else {
				a = t;
				break;
			}
		}
	}
	if (a === -1) return {
		kind: `unknown`,
		input: ``,
		candidates: uniqueCommands(t),
		parentPath: n
	};
	let o = e[a];
	if (o === void 0) return {
		kind: `unknown`,
		input: ``,
		candidates: uniqueCommands(t),
		parentPath: n
	};
	let s = t.get(o);
	if (s === void 0) return {
		kind: `unknown`,
		input: o,
		candidates: uniqueCommands(t),
		parentPath: n
	};
	let c = removeArgvToken(e, a), l = [...n, s.schema];
	if (s.subcommands.size > 0) {
		let e = collectPropagatedFlagEntries(l), t = e.size === 0 ? s.schema.flags : {
			...Object.fromEntries(e),
			...s.schema.flags
		}, n = dispatch(c, s.subcommands, l, buildFlagLookup(t, i), i);
		switch (n.kind) {
			case `match`: return n;
			case `unknown`: return n.input === `` ? s.schema.hasAction ? {
				kind: `match`,
				command: s,
				commandPath: l,
				remainingArgv: c
			} : {
				kind: `needs-subcommand`,
				command: s,
				commandPath: l,
				remainingArgv: c
			} : s.schema.hasAction ? {
				kind: `match`,
				command: s,
				commandPath: l,
				remainingArgv: c
			} : n;
			default: return n;
		}
	}
	return {
		kind: `match`,
		command: s,
		commandPath: l,
		remainingArgv: c
	};
}
function consumesFollowingToken(e, t, n) {
	let r = followingValueFlag(e, t);
	return r !== void 0 && (flagExpectsValue(r.schema) || consumesSeparateBoolean(r, n));
}
function followingDispatchValueCount(e, t, n, r) {
	if (r === void 0) return 0;
	if (n.startsWith(`--`)) {
		let i = n.indexOf(`=`), a = n.slice(2, i === -1 ? void 0 : i);
		if (r.get(a)?.schema.variadic === !0) return isHyphenOperand(e, t + 1) ? 1 + variadicLongValueCount(e, t + 1, r, !0) : variadicLongValueCount(e, t, r, i !== -1);
	}
	return +!!consumesFollowingToken(n, r, adjacentArgvValue(e, t));
}
function levenshtein(e, t) {
	let n = e.length, r = t.length, i = r + 1, a = new Uint16Array(i), o = new Uint16Array(i);
	for (let e = 0; e <= r; e++) a[e] = e;
	for (let i = 1; i <= n; i++) {
		o[0] = i;
		for (let n = 1; n <= r; n++) {
			let r = e.charAt(i - 1) === t.charAt(n - 1) ? 0 : 1, s = a[n] ?? 0, c = o[n - 1] ?? 0, l = a[n - 1] ?? 0;
			o[n] = Math.min(s + 1, c + 1, l + r);
		}
		[a, o] = [o, a];
	}
	return a[r] ?? Math.max(n, r);
}
function findClosestCommand(e, t) {
	let n, r = 4;
	for (let i of t) {
		let t = levenshtein(e, i.schema.name);
		t < r && (r = t, n = i.schema.name);
		for (let t of i.schema.aliases) {
			let a = levenshtein(e, t);
			a < r && (r = a, n = i.schema.name);
		}
	}
	return r <= 3 ? n : void 0;
}
function uniqueCommands(e) {
	let t = /* @__PURE__ */ new Set(), n = [];
	for (let r of e.values()) t.has(r) || (t.add(r), n.push(r));
	return n;
}
const SHELLS = Object.freeze([
	`bash`,
	`zsh`,
	`fish`,
	`powershell`
]);
function normalizeShell(e) {
	let t = e.split(/[\\/]/), n = (t[t.length - 1] ?? e).replace(/\.(?:exe|cmd|bat)$/i, ``);
	return n === `pwsh` ? `powershell` : SHELLS.includes(n) ? n : void 0;
}
function detectShell(e) {
	let t = e.SHELL, n = t !== void 0 && t !== `` ? normalizeShell(t) : void 0;
	if (n !== void 0) return n;
	if (e.PSModulePath !== void 0) return `powershell`;
}
function readHelpOutputFlags(e, t) {
	let n = [], r = [], i = /* @__PURE__ */ new Set(), a = /* @__PURE__ */ new Set(), o, s, c = !1;
	for (let l = 0; l < e.length; l += 1) {
		hasArgvBoundary(e, l) && (i.add(n.length), a.add(r.length));
		let u = e[l];
		if (u === void 0) continue;
		if (u === `--`) {
			n.push(...e.slice(l)), r.push(...e.slice(l));
			break;
		}
		let d = u.indexOf(`=`), f = u.startsWith(`--`) ? u.slice(2, d < 0 ? void 0 : d) : ``, p = d < 0 ? adjacentArgvValue(e, l) : u.slice(d + 1);
		isHyphenOperand(e, l) || f.length === 0 || f !== t.color && f !== t.hyperlinks || p !== `always` && p !== `never` && p !== `auto` ? (pushArgvToken(n, e, l, u), pushArgvToken(r, e, l, u)) : (f === t.color && (o = p), f === t.hyperlinks && (s = p), n.push(`--${f}=${p}`), a.add(r.length), d < 0 && (l += 1, c = !0));
	}
	return hasArgvBoundary(e, e.length) && (i.add(n.length), a.add(r.length)), markArgvBoundaries(n, i), markArgvBoundaries(r, a), {
		argv: c ? n : e,
		fallbackArgv: r,
		color: o,
		hyperlinks: s
	};
}
let rootBooleanSchema;
const ROOT_OUTPUT_NAMES = [`json`, `quiet`];
function spellingIndex(e) {
	let t = /* @__PURE__ */ new Map();
	for (let n of ROOT_OUTPUT_NAMES) for (let r of BUILTIN_SPECS[n][e]) t.set(r, n);
	return t;
}
const ROOT_LONG_SPELLINGS = spellingIndex(`long`);
const ROOT_SHORT_SPELLINGS = spellingIndex(`short`);
function coerceRootValue(e, t, n) {
	try {
		return rootBooleanSchema ??= flag.boolean().schema, {
			kind: `flag`,
			name: e,
			selection: coerceFlagValue(e, n, rootBooleanSchema, t) === !0 ? `on` : `off`
		};
	} catch (t) {
		if (t instanceof ParseError) return {
			kind: `invalid`,
			name: e,
			error: t
		};
		throw t;
	}
}
function ownedName(e, t, n) {
	let r = e.get(t);
	if (r !== void 0 && builtinEnabled(n, r)) return r;
}
function matchRootToken(e, t) {
	let n = ownedName(ROOT_SHORT_SPELLINGS, e, t);
	if (n !== void 0) return {
		kind: `flag`,
		name: n,
		selection: `on`
	};
	let r = ownedName(ROOT_LONG_SPELLINGS, e, t);
	if (r !== void 0) return {
		kind: `flag`,
		name: r,
		selection: `on`
	};
	let i = e.indexOf(`=`);
	if (i === -1) return { kind: `unrelated` };
	let a = e.slice(0, i), o = ownedName(ROOT_LONG_SPELLINGS, a, t);
	return o === void 0 ? { kind: `unrelated` } : coerceRootValue(o, a, e.slice(i + 1));
}
function readRootOutputFlags(e, t) {
	let n = e.indexOf(`--`), r = n === -1 ? e : e.slice(0, n), i = {
		json: `absent`,
		quiet: `absent`
	}, a = [], o = /* @__PURE__ */ new Set(), s = /* @__PURE__ */ new Map(), c = !1;
	for (let [n, l] of r.entries()) {
		if (hasArgvBoundary(e, n) && o.add(a.length), isHyphenOperand(e, n)) {
			pushArgvToken(a, e, n, l);
			continue;
		}
		let r = matchRootToken(l, t);
		r.kind === `unrelated` ? pushArgvToken(a, e, n, l) : (c = !0, o.add(a.length), r.kind === `invalid` ? (s.delete(r.name), s.set(r.name, r.error)) : (i[r.name] = r.selection, s.delete(r.name)));
	}
	hasArgvBoundary(e, r.length) && o.add(a.length), c && n !== -1 && a.push(...e.slice(n));
	let l = c ? a : e, u = {
		json: i.json,
		quiet: i.quiet,
		argv: l
	};
	c && markArgvBoundaries(l, o);
	let d = s.values().next().value;
	return d === void 0 ? {
		kind: `ok`,
		...u
	} : {
		kind: `failed`,
		...u,
		error: d
	};
}
function resolveRootJsonMode(e, t) {
	return e.json === `absent` ? t === !0 : e.json === `on`;
}
function resolveRootVerbosity(e, t) {
	return e.quiet === `on` ? `quiet` : e.quiet === `off` ? `normal` : t;
}
function buildMeta(e, t, n) {
	return {
		name: e.name,
		bin: t.binName ?? e.name,
		version: e.version,
		command: n
	};
}
function buildRootCommandMap(e) {
	let t = /* @__PURE__ */ new Map(), n = (e, n) => {
		let r = t.get(e);
		if (r !== void 0) throw new CLIError(`Duplicate root command route '${e}' (${r.schema.name} and ${n.schema.name})`, {
			code: `DUPLICATE_COMMAND`,
			suggest: `Ensure root command names and aliases are unique`
		});
		t.set(e, n);
	};
	for (let t of e) {
		n(t.schema.name, t);
		for (let e of t.schema.aliases) n(e, t);
	}
	return t;
}
function mergeCommandSchema(e, t) {
	let n = collectPropagatedFlagEntries(t);
	if (n.size === 0) return e.schema;
	let r = {
		...Object.fromEntries(n),
		...e.schema.flags
	};
	return {
		...e.schema,
		flags: r,
		flagDeclarationOrder: flagOrderOverride(r, [...n.keys(), ...declaredFlagNames(e.schema)])
	};
}
function buildCommandExecutionPlan(e) {
	return {
		command: e.command,
		commandPath: e.commandPath,
		mergedSchema: mergeCommandSchema(e.command, e.commandPath),
		argv: e.argv,
		meta: e.meta,
		plugins: e.plugins,
		output: e.output,
		help: e.help
	};
}
function scopeHelpToCommandPath(e, t) {
	let n = t.slice(0, -1).map((e) => e.name);
	return n.length === 0 ? e.help : {
		...e.help,
		binName: [e.help.binName ?? e.schema.name, ...n].join(` `)
	};
}
function buildPlannerMatchOutcome(e, t, n, r) {
	return {
		kind: `match`,
		plan: buildCommandExecutionPlan({
			command: t,
			commandPath: n,
			argv: r,
			meta: buildMeta(e.schema, e.help, t.schema.name),
			plugins: e.compiled.plugins,
			output: e.output,
			help: scopeHelpToCommandPath(e, n)
		})
	};
}
function canDelegateUnknownRootToDefault(e, t) {
	return t === `` || e.schema.args.some((e) => acceptsArgv(e.schema));
}
function selectsDefaultCommand(e, t) {
	if (e.kind !== `unknown` || e.parentPath.length !== 0) return !1;
	let { input: n, candidates: r } = e, i = n === `.` || n === `..` || n.includes(`/`) || n.includes(`\\`);
	return canDelegateUnknownRootToDefault(t, n) && (n === `` || i || findClosestCommand(n, r) === void 0);
}
function findUnknownFlagBeforePositional(e, t, n) {
	let r = buildFlagLookup(t, n);
	for (let t = 0; t < e.length; t++) {
		let n = e[t];
		if (n === void 0 || n === `--` || n === `-` || !n.startsWith(`-`)) return;
		if (n.startsWith(`--`)) {
			let i = n.indexOf(`=`), a = n.slice(2, i === -1 ? void 0 : i), o = r.get(a);
			if (o === void 0) return i === -1 ? n : `--${a}`;
			o.schema.variadic === !0 ? t += variadicLongValueCount(e, t, r, i !== -1) : i === -1 && (flagExpectsValue(o.schema) || consumesSeparateBoolean(o, adjacentArgvValue(e, t))) && t++;
			continue;
		}
		let i = n.slice(1);
		for (let e = 0; e < i.length; e++) {
			let n = i.charAt(e), a = r.get(n);
			if (a === void 0) return `-${n}`;
			if (flagExpectsValue(a.schema)) {
				e === i.length - 1 && t++;
				break;
			}
		}
	}
}
function scanRootHead(e, t, n) {
	for (let r = 0; r < e.length; r++) {
		let i = e[r];
		if (i === void 0 || isHyphenOperand(e, r)) continue;
		let a = n ? helpFlagMode(i) : void 0;
		if (a !== void 0) return {
			helpBeforeCommand: a,
			firstCommandToken: void 0,
			commandTokenIndex: -1
		};
		if (i === `-` || !i.startsWith(`-`)) return {
			helpBeforeCommand: void 0,
			firstCommandToken: i,
			commandTokenIndex: r
		};
		if (i.startsWith(`--`)) {
			r += followingDispatchValueCount(e, r, i, t);
			continue;
		}
		let o = i.slice(1);
		for (let e = 0; e < o.length; e++) {
			let n = t?.get(o.charAt(e));
			if (n !== void 0 && flagExpectsValue(n.schema)) {
				e === o.length - 1 && r++;
				break;
			}
		}
	}
	return {
		helpBeforeCommand: void 0,
		firstCommandToken: void 0,
		commandTokenIndex: -1
	};
}
function helpHint(e, t) {
	return t ? { suggest: `Run '${e} --help' for available commands` } : {};
}
function planCompletionsFlag(e, t) {
	let n = e.indexOf(`--`), r = n === -1 ? e.length : n;
	for (let n = 0; n < r; n++) {
		let i = e[n];
		if (i === void 0 || isHyphenOperand(e, n)) continue;
		let a;
		if (i === `--completions`) {
			let t = n + 1 < r ? e[n + 1] : void 0;
			a = t !== void 0 && !t.startsWith(`-`) ? t : void 0;
		} else if (i.startsWith(`--completions=`)) a = i.slice(14);
		else continue;
		return planCompletionShell(a, t);
	}
}
function planCompletionShell(e, t) {
	if (e === void 0 || e === ``) return {
		kind: `root-completions`,
		shell: void 0,
		options: t.options
	};
	let n = normalizeShell(e);
	return n === void 0 || !t.shells.includes(n) ? {
		kind: `dispatch-error`,
		error: new ParseError(`Unknown shell '${e}'`, {
			code: `INVALID_VALUE`,
			suggest: `Valid shells: ${t.shells.join(`, `)}`
		})
	} : {
		kind: `root-completions`,
		shell: n,
		options: t.options
	};
}
function rootCommandMap(e, t) {
	let n = e.defaultCommand;
	return buildRootCommandMap(n !== void 0 && t.defaultCommandRouted ? [...e.commands, n] : e.commands);
}
function rootArgvHead(e) {
	let t = e.indexOf(`--`);
	return t === -1 ? e : sliceArgvHead(e, t);
}
function hasAdjacentHyphenTokens(e) {
	for (let [t, n] of e.entries()) {
		if (n === `--`) return !1;
		if (!n.startsWith(`-`)) continue;
		let r = adjacentArgvValue(e, t);
		if (r?.startsWith(`-`) && r !== `--` && r !== `-`) return !0;
	}
	return !1;
}
function findOperandRoute(e, t, n, r = [], i = 0) {
	if (t.size === 0) return;
	let a = /* @__PURE__ */ new Set();
	for (let o = i; o < e.length; o++) {
		let i = t.get(e[o] ?? ``);
		if (i === void 0 || a.has(i)) continue;
		a.add(i);
		let s = [...r, i.schema], c = findOperandRoute(e, i.subcommands, n, s, o + 1) ?? n(i, s);
		if (c !== void 0) return c;
	}
}
function invocationArgv(e, t, n, r, i = !1) {
	if (!hasAdjacentHyphenTokens(e)) return e;
	let a = n.flagSettings, o = t.defaultCommand, s = rootCommandMap(t, n), c = o === void 0 ? void 0 : buildFlagLookup(o.schema.flags, a), l = builtinEnabled(n.builtins, `help`), u = l && !s.has(`help`), d = u ? trackArgvToken(e, `help`) : e, f = (e) => {
		let o = i && n.configSettings !== void 0 ? extractConfigFlag(e, n.configSettings.noConfigFlag).filteredArgv : e, d = l && r !== void 0 ? helpOutputArgv(o, readHelpOutputFlags(o, r)) : o, f = readRootOutputFlags(d !== o && isPlannedHelp(planInvocation({
			schema: n,
			compiled: t,
			argv: d,
			help: { binName: n.name },
			output: {
				jsonMode: !1,
				isTTY: !1,
				verbosity: `normal`
			}
		}), n.builtins) ? d : o, n.builtins).argv, p;
		for (; u;) {
			let e = scanRootHead(rootArgvHead(f), c, !1);
			if (e.firstCommandToken !== `help`) break;
			p = argvSourceIndex(f, e.commandTokenIndex), f = sliceArgv(f, e.commandTokenIndex + 1);
		}
		return {
			result: dispatch(f, s, [], c, a),
			...p === void 0 ? {} : { helpIndex: p }
		};
	}, p = (e, t) => {
		let n = withHyphenOperands(d, e, a);
		if (n === d) return;
		let { result: r, helpIndex: i } = f(n);
		if (!t(r)) return;
		if (i === void 0) return n;
		let o = i + 1, s = sliceArgv(d, o), c = withHyphenOperands(s, e, a);
		if (c === s) return;
		let l = sliceArgv(d, 0);
		for (let e = 0; e < c.length; e++) isHyphenOperand(c, e) && markHyphenOperand(l, o + e);
		let u = f(l);
		return u.helpIndex === i && t(u.result) ? l : void 0;
	}, m = findOperandRoute(e, s, (e, t) => p(mergeCommandSchema(e, t).flags, (t) => t.kind !== `unknown` && t.command === e));
	if (m !== void 0) return m;
	if (o !== void 0) {
		let e = p(o.schema.flags, (e) => selectsDefaultCommand(e, o));
		if (e !== void 0) return e;
	}
	let { result: h } = f(d);
	if (h.kind !== `unknown`) return e;
	let g = h.parentPath.at(-1);
	if (g === void 0) return e;
	let _ = collectPropagatedFlagEntries(h.parentPath);
	return p({
		...Object.fromEntries(_),
		...g.flags
	}, (e) => e.kind === `unknown` && e.parentPath.at(-1) === g) ?? e;
}
function forwardHelpArgv(e) {
	let t = [], n = /* @__PURE__ */ new Set([e.length]);
	for (let [r, i] of e.entries()) hasArgvBoundary(e, r) && n.add(r), pushArgvToken(t, e, r, i);
	return t.push(`--help`), markArgvBoundaries(t, n), t;
}
function planInvocation(e) {
	let t = builtinEnabled(e.schema.builtins, `help`), n = readRootOutputFlags(e.argv, e.schema.builtins), r = n.argv, i = rootArgvHead(r), a = e.compiled.defaultCommand, o = rootCommandMap(e.compiled, e.schema), s = a === void 0 ? void 0 : buildFlagLookup(a.schema.flags, e.schema.flagSettings);
	if (e.schema.version !== void 0 && (includesBeforeSeparator(e.argv, `--version`) || includesBeforeSeparator(e.argv, `-${e.schema.versionAlias ?? `V`}`))) return {
		kind: `root-version`,
		version: e.schema.version
	};
	if (e.schema.completionsFlag !== void 0) {
		let t = planCompletionsFlag(e.argv, e.schema.completionsFlag);
		if (t !== void 0) return t;
	}
	let c = scanRootHead(i, s, t);
	if (e.schema.completionsFlag?.alias === `hidden` && c.firstCommandToken === `completions`) {
		let t = adjacentArgvValue(i, c.commandTokenIndex);
		return planCompletionShell(t?.startsWith(`-`) ? void 0 : t, e.schema.completionsFlag);
	}
	if (c.helpBeforeCommand !== void 0) return {
		kind: `root-help`,
		help: c.helpBeforeCommand === `all` ? {
			...e.help,
			showAdvanced: !0
		} : e.help
	};
	if (t && c.firstCommandToken === `help` && !o.has(`help`)) {
		let t = sliceArgv(r, c.commandTokenIndex + 1);
		return t.length === 0 ? {
			kind: `root-help`,
			help: e.help
		} : planInvocation({
			...e,
			argv: forwardHelpArgv(t)
		});
	}
	let l = dispatch(r, o, [], s, e.schema.flagSettings), u = a !== void 0 && selectsDefaultCommand(l, a) ? a : void 0, d = (l.kind === `unknown` ? u : l.command)?.schema.helpTopics;
	if (n.kind === `failed` && !(t && requestsHelp(r, d))) return {
		kind: `dispatch-error`,
		error: n.error
	};
	if (u !== void 0) return buildPlannerMatchOutcome(e, u, [u.schema], r);
	if (e.compiled.commands.length === 0 && a === void 0) return {
		kind: `dispatch-error`,
		error: new CLIError(`No commands registered`, {
			code: `NO_ACTION`,
			suggest: `Add commands via .command() or .default() before calling .run()`
		})
	};
	if (r.length === 0 && a === void 0) return {
		kind: `root-help`,
		help: e.help
	};
	switch (l.kind) {
		case `unknown`: {
			if (a !== void 0 && l.parentPath.length === 0) {
				let n = findUnknownFlagBeforePositional(r, a.schema.flags, e.schema.flagSettings);
				if (n !== void 0) return {
					kind: `dispatch-error`,
					error: new ParseError(`Unknown flag ${n}`, {
						code: `UNKNOWN_FLAG`,
						...helpHint(e.schema.name, t)
					})
				};
			}
			if (l.input === ``) {
				let n = r.find((e) => e.startsWith(`-`));
				return n === void 0 ? {
					kind: `root-help`,
					help: e.help
				} : {
					kind: `dispatch-error`,
					error: new ParseError(`Unknown flag ${n}`, {
						code: `UNKNOWN_FLAG`,
						...helpHint(e.schema.name, t)
					})
				};
			}
			let n = findClosestCommand(l.input, l.candidates), i = l.parentPath.length > 0 ? `${e.schema.name} ${l.parentPath.map((e) => e.name).join(` `)}` : e.schema.name;
			return {
				kind: `dispatch-error`,
				error: new ParseError(`Unknown command: ${l.input}`, {
					code: `UNKNOWN_COMMAND`,
					...n === void 0 ? helpHint(i, t) : { suggest: `Did you mean '${n}'?` }
				})
			};
		}
		case `needs-subcommand`: {
			let n = t ? requestedHelpMode(l.remainingArgv, l.command.schema.helpTopics) : void 0;
			return typeof n == `object` && !e.output.jsonMode ? buildPlannerMatchOutcome(e, l.command, l.commandPath, l.remainingArgv) : {
				kind: `needs-subcommand`,
				command: l.command,
				commandPath: l.commandPath,
				help: {
					...scopeHelpToCommandPath(e, l.commandPath),
					...n === `all` ? { showAdvanced: !0 } : {}
				}
			};
		}
		case `match`: return buildPlannerMatchOutcome(e, l.command, l.commandPath, l.remainingArgv);
	}
}
function isPlannedHelp(e, t) {
	return e.kind === `root-help` || e.kind === `needs-subcommand` || e.kind === `match` && builtinEnabled(t, `help`) && requestsHelp(e.plan.argv, e.plan.mergedSchema.helpTopics);
}
function helpOutputArgv(e, t) {
	return t.argv !== e && e.some((t, n) => !isHyphenOperand(e, n) && (t === `-h` || t === `help` || t === `--help` || t.startsWith(`--help=`))) ? t.argv : e;
}
function planInvocationWithHelpOutput(e, t) {
	let { argv: n, schema: r } = e, i = t !== void 0 && builtinEnabled(r.builtins, `help`) ? readHelpOutputFlags(n, t) : void 0, a = i === void 0 ? n : helpOutputArgv(n, i), o = planInvocation({
		...e,
		argv: a
	});
	return {
		plan: a !== n && !isPlannedHelp(o, r.builtins) ? planInvocation(e) : o,
		helpOutput: i
	};
}
function resolveRootSurface(e) {
	let t = e.commands.filter((e) => !e.hidden), n = e.defaultCommand, r = n !== void 0 && !n.hidden ? n : void 0, i = r === void 0 ? t : t.filter((e) => e.name !== r.name);
	return {
		visibleCommands: t,
		visibleSubcommands: i,
		visibleDefaultCommand: r,
		hasVisibleDefault: r !== void 0,
		hasVisibleSubcommands: i.length > 0,
		defaultRouted: r !== void 0 && e.defaultCommandRouted === !0
	};
}
const CSI = /\x1b\[[0-?]*[ -/]*[@-~]/gu;
function stripAnsi(e) {
	return f(e).replace(CSI, ``);
}
function visibleWidth(e) {
	return stripAnsi(e).length;
}
let emitLink;
function osc8(e, t) {
	return emitLink ??= O(!1, !0).link, emitLink(e, t);
}
function padEnd(e, t) {
	let n = visibleWidth(e);
	return n >= t ? e : e + ` `.repeat(t - n);
}
const ESCAPE_OR_CHARACTER = /\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\))|./gsu;
function splitWord(e, t) {
	let n = [], r = ``, i = 0;
	for (let [a] of e.matchAll(ESCAPE_OR_CHARACTER)) {
		let e = a.startsWith(`\x1B`) && a.length > 1 ? 0 : a.length;
		i > 0 && i + e > t && (n.push(r), r = ``, i = 0), r += a, i += e;
	}
	return n.push(r), n;
}
function wrapText(e, t, n, r = !1) {
	if (visibleWidth(e) + n <= t) return e;
	let i = t - n;
	if (i <= 0) return e;
	let a = e.split(` `), o = r ? a.flatMap((e) => visibleWidth(e) > i ? splitWord(e, i) : [e]) : a, s = [], c = ``, l = 0;
	for (let e of o) {
		let t = visibleWidth(e);
		c.length === 0 ? (c = e, l = t) : l + 1 + t <= i ? (c += ` ${e}`, l += 1 + t) : (s.push(c), c = e, l = t);
	}
	c.length > 0 && s.push(c);
	let u = ` `.repeat(n);
	return s.map((e, t) => t === 0 ? e : `${u}${e}`).join(`
`);
}
function defaultHelpTheme(e) {
	return {
		sectionTitle: (t) => e.bold(e.underline(t)),
		usageBin: e.bold,
		flag: e.cyan,
		placeholder: e.dim,
		command: e.cyan,
		arg: e.cyan,
		defaultValue: e.dim,
		annotation: e.dim,
		deprecated: e.yellow,
		headerName: e.bold,
		headerVersion: e.dim,
		examplePrompt: e.dim
	};
}
function resolveHelpTheme(e, t) {
	let n = e ?? O(!1);
	return n.bold(`x`) === `x` || t === void 0 ? defaultHelpTheme(n) : {
		...defaultHelpTheme(n),
		...t(n)
	};
}
function extendHelpTheme(e, t, n) {
	let r = t ?? O(!1);
	return r.bold(`x`) !== `x` && n !== void 0 ? {
		...e,
		...n(r)
	} : e;
}
function resolveHelpDescription(e, t) {
	return typeof e == `function` ? e(t) : e;
}
function resolvePlainHelpDescription(e) {
	return stripAnsi(resolveHelpDescription(e, defaultHelpTheme(O(!1))));
}
function stripTrailing(e, t) {
	let n = e.length;
	for (; n > 0 && t.includes(e.charCodeAt(n - 1));) --n;
	return n === e.length ? e : e.slice(0, n);
}
const SHORTHAND_HOSTS = {
	github: `https://github.com`,
	gitlab: `https://gitlab.com`,
	bitbucket: `https://bitbucket.org`
};
function stripGitSuffix(e) {
	return e.endsWith(`.git`) ? e.slice(0, -4) : e;
}
function packageRepositoryUrl(e, t) {
	let n = resolveRepositoryUrl(e);
	if (n === void 0 && t?.require === !0) throw new CLIError(e.repository === void 0 ? `manifest has no 'repository' field` : `manifest 'repository' is not a recognisable locator: ${JSON.stringify(e.repository)}`, {
		code: `INVALID_REPOSITORY`,
		suggest: `Set 'repository' to a supported locator (e.g. 'github:user/repo' or 'git+https://github.com/user/repo.git'), or drop { require: true } and handle undefined`
	});
	return n;
}
function resolveRepositoryUrl(e) {
	let t = typeof e.repository == `string` ? e.repository : e.repository?.url;
	if (t === void 0) return;
	let n = t.trim();
	if (n.length === 0) return;
	let r = /^(github|gitlab|bitbucket):([^/]+\/[^/]+)$/.exec(n);
	if (r !== null && r[1] !== void 0 && r[2] !== void 0) {
		let e = SHORTHAND_HOSTS[r[1]];
		if (e !== void 0) return `${e}/${stripGitSuffix(r[2])}`;
	}
	if (/^[\w.-]+\/[\w.-]+$/.test(n)) return `https://github.com/${stripGitSuffix(n)}`;
	n.startsWith(`git+`) && (n = n.slice(4));
	let i = /^git@([^:/]+):(.+)$/.exec(n);
	if (i !== null && i[1] !== void 0 && i[2] !== void 0) return `https://${i[1]}/${stripGitSuffix(stripTrailing(i[2], [47]))}`;
	if (/^(?:https?|git|ssh):\/\//.test(n)) try {
		let e = new URL(n), t = stripGitSuffix(stripTrailing(e.pathname, [47]));
		return `https://${e.hostname}${t}`;
	} catch {
		return;
	}
}
var PromptCancelledError = class extends CLIError {
	name = `PromptCancelledError`;
	reason;
	constructor(e = `cancel`) {
		super(`Prompt cancelled`, {
			code: `PROMPT_CANCELLED`,
			exitCode: 130,
			details: { reason: e }
		}), this.reason = e;
	}
};
function resolvePromptConfig(e, t) {
	if (e.kind === `input`) return t?.length ? {
		...e,
		enumValues: t
	} : e;
	if (e.kind === `confirm` || e.kind === `password`) return e;
	let n = e.choices ?? t?.map((e) => ({ value: e })) ?? [];
	if (n.length === 0) throw Error(`Prompt config (${e.kind}) requires choices but none were provided and no enum values are available`);
	let r = n;
	return e.kind === `select` ? {
		...e,
		choices: r
	} : {
		...e,
		choices: r,
		...e.min === void 0 ? {} : { min: e.min },
		...e.max === void 0 ? {} : { max: e.max }
	};
}
async function prepareTextAnswer(e, t) {
	let n = e.kind === `input` && e.trim !== !1 ? t.trim() : t, r = n === `` && e.kind === `input` ? e.default : void 0, i = r ?? n;
	if (n === `` && r === void 0) {
		if ((e.empty ?? (e.kind === `password` ? `retry` : `skip`)) === `retry`) return {
			ok: !1,
			message: `Please enter a value.`,
			reason: `empty`
		};
		if (e.kind === `input` && (e.empty ?? `skip`) === `skip`) return {
			ok: !0,
			value: i
		};
	}
	if (e.kind === `input` && e.enumValues?.length && !e.enumValues.includes(i)) return {
		ok: !1,
		message: `Please enter one of: ${e.enumValues.join(`, `)}.`,
		reason: `choice`
	};
	if (r !== void 0) return {
		ok: !0,
		value: i
	};
	let a = await e.validate?.(i);
	return a === void 0 || a === !0 ? {
		ok: !0,
		value: i
	} : {
		ok: !1,
		message: a,
		reason: `validation`
	};
}
function formatDisplayValue(e) {
	if (e == null) return ``;
	if (typeof e == `string` || typeof e == `number` || typeof e == `boolean` || typeof e == `bigint` || typeof e == `symbol`) return String(e);
	if (e instanceof Date) return Number.isNaN(e.getTime()) ? `Invalid Date` : e.toISOString();
	if (typeof e == `function`) return e.name.length > 0 ? `[Function: ${e.name}]` : `[Function]`;
	try {
		return JSON.stringify(e) ?? `[unserializable]`;
	} catch {
		return `[unserializable]`;
	}
}
function formatProgramHeader(e, t, n) {
	let r = t ? e.helpLinks : void 0, i = n.headerName(e.name), a = r?.name === void 0 ? i : osc8(r.name, i);
	if (e.version === void 0) return a;
	let o = n.headerVersion(`v${e.version}`);
	return `${a} ${r?.version === void 0 ? o : osc8(r.version, o)}`;
}
function resolveOptions$1(e) {
	let t = resolveHelpTheme(e?.colors, e?.theme);
	return {
		width: e?.width ?? 80,
		binName: e?.binName,
		version: e?.version,
		flagOrder: e?.flagOrder ?? `alphabetical`,
		sortFlags: e?.sortFlags,
		groupOrder: e?.groupOrder ?? [],
		showAdvanced: e?.showAdvanced ?? !1,
		flagSpelling: e?.flagSpelling ?? `declared`,
		caseParity: e?.caseParity ?? !0,
		isDefaultHelp: e?.isDefaultHelp ?? !1,
		envPrefix: e?.envPrefix,
		theme: t,
		descriptionTheme: extendHelpTheme(t, e?.colors, e?.descriptionTheme)
	};
}
function formatDeprecated(e) {
	return typeof e == `string` ? `[deprecated: ${e}]` : `[deprecated]`;
}
function formatHelpDefaultValue(e) {
	return e === void 0 ? `undefined` : e === null ? `null` : formatDisplayValue(e);
}
function formatDefaultAnnotation(e, t, n) {
	if (e.defaultDescription !== !1) {
		if (typeof e.defaultDescription == `string`) return t.defaultValue(`(default: ${e.defaultDescription})`);
		if (!(e.sensitive || n) && (e.presence === `defaulted` || e.defaultValue !== void 0)) return t.defaultValue(`(default: ${formatHelpDefaultValue(e.defaultValue)})`);
	}
}
function spellingCheck(e, t) {
	if (t.flagSpelling === `declared`) return;
	let n = buildFlagLookup(e, { caseParity: t.caseParity });
	return (e, t, r) => {
		let i = n.get(e);
		return i?.name === t && i.negated === r;
	};
}
function kebabSpelling(e) {
	if (e.includes(`-`)) return;
	let t = camelToKebab(e);
	return t.includes(`-`) ? t : void 0;
}
function formatFlagLeft(e, t, n, r) {
	let { theme: i } = n, a = getFlagAliasNames(t, { kind: `short` }), o = getFlagAliasNames(t, { kind: `long` }), s = (t, n) => {
		let i = r === void 0 ? void 0 : kebabSpelling(t);
		return i !== void 0 && r?.(i, e, n) === !0 ? i : t;
	}, c = t.negation !== void 0 && !t.negation.hidden ? t.negation : void 0, l = c !== void 0 && c.alias === void 0, u = s(e, !1), d = l && u !== e && r?.(`no-${u}`, e, !0) !== !0 ? e : u, f = [
		...a.map((e) => `-${e}`),
		l ? `--[no-]${d}` : `--${d}`,
		...o.map((e) => `--${s(e, !1)}`),
		...c?.alias === void 0 ? [] : [`--${s(c.alias, !0)}`]
	], p = i.flag(f.join(`, `));
	if (t.kind === `boolean` && t.separateValue !== !0 || t.kind === `count`) return { left: p };
	let m = formatValueHint(t), h = `${p} ${i.placeholder(m)}`, g = t.kind === `array` ? t.elementSchema : t, _ = g?.kind === `enum` && g.valueHint === void 0 ? g.enumValues : void 0;
	if (t.valueHint !== void 0 || _ === void 0 || visibleWidth(h) + 2 <= n.width * 2 / 3) return { left: h };
	let v = t.kind === `array` ? `<value>...` : `<value>`;
	return {
		left: `${p} ${i.placeholder(v)}`,
		choices: _.map((e) => i.arg(e))
	};
}
function formatValueHint(e) {
	if (e.valueHint !== void 0) return `<${e.valueHint}>`;
	switch (e.kind) {
		case `string`: return `<string>`;
		case `number`: return `<number>`;
		case `enum`: return `<${(e.enumValues ?? []).join(`|`)}>`;
		case `array`: return `<${e.elementSchema === void 0 ? `value` : formatValueHint(e.elementSchema).slice(1, -1)}>...`;
		case `boolean`: return e.separateValue === !0 ? `[boolean]` : ``;
		case `count`: return ``;
		case `custom`: return `<value>`;
		case `keyValue`: return `<key=value>`;
	}
}
function formatStdinAnnotation(e) {
	switch (e.when) {
		case `dash`: return `[stdin: '-']`;
		case `missing`: return `[stdin: when omitted]`;
		case `dash-or-missing`: return `[stdin]`;
	}
}
function formatEnvAnnotation(e, t) {
	if (e.envVar !== void 0) return `[env: ${effectiveEnvName(e.envVar, t, e.envAbsolute)}]`;
	if (e.envIndexed !== void 0) return `[env: ${formatIndexedEnvBinding(effectiveIndexedEnvBinding(e.envIndexed, t, e.envAbsolute))}]`;
}
function formatFlagDescription(e, t, n, r) {
	let i = [];
	e.description !== void 0 && i.push(resolveHelpDescription(e.description, n).replace(/[^\S\r\n]*\r?\n\s*/gu, ` `)), e.deprecated !== void 0 && i.push(t.deprecated(formatDeprecated(e.deprecated))), e.stdin !== void 0 && i.push(t.annotation(formatStdinAnnotation(e.stdin)));
	let a = formatEnvAnnotation(e, r);
	if (a !== void 0 && i.push(t.annotation(a)), e.configPath !== void 0 && i.push(t.annotation(`[config: ${e.configPath}]`)), e.prompt !== void 0 && i.push(t.annotation(`[prompt]`)), e.presence === `required` && e.defaultValue === void 0) i.push(t.annotation(`[required]`));
	else {
		let n = formatDefaultAnnotation(e, t, e.kind === `boolean` || e.kind === `count`);
		n !== void 0 && i.push(n);
	}
	return i.join(` `);
}
function defaultFlagOrder(e, t, n) {
	let r = n[e], i = n[t];
	if (r === void 0 || i === void 0) return 0;
	let a = getFlagAliasNames(r, { kind: `short` }).length > 0, o = getFlagAliasNames(i, { kind: `short` }).length > 0;
	return a && !o ? -1 : !a && o ? 1 : e.localeCompare(t);
}
function orderFlagNames(e, t, n) {
	return n.sortFlags === void 0 ? n.flagOrder === `declaration` ? e : [...e].sort((e, n) => defaultFlagOrder(e, n, t)) : [...e].sort(n.sortFlags);
}
function showsFlag(e, t) {
	return acceptsArgv(e) && (t.showAdvanced || !e.advanced);
}
function buildFlagEntries(e, t, n, r) {
	let i = [];
	for (let a of orderFlagNames(e, t, n)) {
		let e = t[a];
		e !== void 0 && showsFlag(e, n) && i.push({
			...formatFlagLeft(a, e, n, r),
			description: formatFlagDescription(e, n.theme, n.descriptionTheme, n.envPrefix)
		});
	}
	return i;
}
function groupEntries(e, t, n) {
	let r = /* @__PURE__ */ new Map();
	for (let n of e) {
		let e = t(n), i = r.get(e);
		i === void 0 ? r.set(e, [n]) : i.push(n);
	}
	let i = /* @__PURE__ */ new Map();
	for (let e of [...n, ...r.keys()]) {
		if (e === void 0) continue;
		let t = r.get(e);
		t !== void 0 && i.set(e, t);
	}
	let a = r.get(void 0);
	return a !== void 0 && i.set(void 0, a), i;
}
function formatArgUsage(e, t = 1 / 0) {
	let { name: n, schema: r } = e, i = r.kind === `enum` && r.enumValues !== void 0 ? r.enumValues.join(`|`) : n, a = r.variadic ? `...` : ``;
	return visibleWidth(i) + 2 + a.length > t && (i = n), r.presence === `required` && r.defaultValue === void 0 ? `<${i}>${a}` : `[${i}]${a}`;
}
function formatArgDescription(e, t, n, r) {
	let i = [];
	e.description !== void 0 && i.push(resolveHelpDescription(e.description, n)), e.deprecated !== void 0 && i.push(t.deprecated(formatDeprecated(e.deprecated))), e.stdin !== void 0 && i.push(t.annotation(formatStdinAnnotation(e.stdin)));
	let a = formatEnvAnnotation(e, r);
	a !== void 0 && i.push(t.annotation(a)), e.configPath !== void 0 && i.push(t.annotation(`[config: ${e.configPath}]`)), e.prompt !== void 0 && i.push(t.annotation(`[prompt]`));
	let o = formatDefaultAnnotation(e, t, !1);
	return o !== void 0 && i.push(o), i.join(` `);
}
function formatHelpSections(e, t) {
	let n = resolveOptions$1(t), r = [];
	if (t?.programHeader !== void 0 && t.isDefaultHelp !== !0 && r.push(formatProgramHeader(t.programHeader, t.hyperlinks === !0, n.theme)), r.push(formatUsageLine(e, n)), e.description !== void 0 && r.push(e.description), e.details !== void 0) {
		let t = resolveHelpDescription(e.details, n.descriptionTheme);
		r.push(t.split(/\r?\n/).map((e) => wrapText(e, n.width, 0)).join(`
`));
	}
	let i = e.commands.filter((e) => !e.hidden);
	i.length > 0 && r.push(formatCommandsSection(i, n));
	let a = e.args.filter((e) => acceptsArgv(e.schema));
	for (let [e, t] of groupEntries(a, (e) => e.schema.group, n.groupOrder)) {
		let i = e === void 0 ? `Arguments:` : `${e} arguments:`;
		r.push(formatArgsSection(i, t, n));
	}
	r.push(...formatFlagSections(e, n));
	let o = e.constraints?.filter((t) => t.inputs.every((t) => t.kind === `arg` || n.showAdvanced || !e.flags[t.name]?.advanced));
	if (o?.length && r.push([n.theme.sectionTitle(`Constraints:`), ...o.map((e) => `  ${wrapText(describeConstraint(e), n.width, 2)}`)].join(`
`)), e.examples.length > 0) {
		let t = {
			name: n.binName ?? e.name,
			version: n.version
		};
		r.push(formatExamplesSection(e.examples, n.theme, t));
	}
	return r;
}
function formatHelp(e, t) {
	return `${formatHelpSections(e, t).join(`

`)}
`;
}
function formatHelpTopic(e, t, n) {
	let r = resolveOptions$1({
		...n,
		showAdvanced: !0
	}), [i] = formatFlagSections(e, r, t);
	return i === void 0 || n?.programHeader === void 0 ? i : `${formatProgramHeader(n.programHeader, n.hyperlinks === !0, r.theme)}

${i}`;
}
function formatUsageLine(e, t) {
	let { theme: n } = t, r = [n.sectionTitle(`Usage:`)], i = t.binName === void 0 ? e.name : t.isDefaultHelp ? t.binName : `${t.binName} ${e.name}`;
	r.push(n.usageBin(i)), e.commands.length > 0 && r.push(n.placeholder(`<command>`)), Object.values(e.flags).some((e) => showsFlag(e, t)) && r.push(n.placeholder(`[flags]`));
	for (let i of e.args) acceptsArgv(i.schema) && r.push(n.arg(formatArgUsage(i, t.width - 7)));
	return `${r[0]} ${wrapText(r.slice(1).join(` `), t.width, 7)}`;
}
function formatArgsSection(e, t, n) {
	let { theme: r } = n, i = [r.sectionTitle(e)], a = 0, o = [];
	for (let e of t) {
		let t = formatArgUsage(e, Math.floor(n.width / 2) - 4), i = `  ${r.arg(t)}`, s = formatArgDescription(e.schema, r, n.descriptionTheme, n.envPrefix);
		o.push({
			left: i,
			desc: s,
			...t !== formatArgUsage(e) && e.schema.enumValues !== void 0 ? { choices: e.schema.enumValues } : {}
		});
		let c = visibleWidth(i);
		c > a && (a = c);
	}
	let s = a + 2;
	for (let { left: e, desc: t, choices: a } of o) {
		if (t.length === 0) i.push(e);
		else if (s >= n.width / 2 || t.split(` `).some((e) => visibleWidth(e) > n.width - s)) i.push(e, `    ${wrapText(t, n.width, 4)}`);
		else {
			let r = padEnd(e, s), a = wrapText(t, n.width, s);
			i.push(`${r}${a}`);
		}
		a !== void 0 && i.push(`    ${wrapText(`Choices: ${a.map((e) => r.arg(e)).join(`, `)}`, n.width, 4)}`);
	}
	return i.join(`
`);
}
function formatFlagSections(e, t, n) {
	let { flags: r } = e, i = declaredFlagNames(e).filter((e) => {
		let i = r[e];
		return i !== void 0 && showsFlag(i, t) && (n === void 0 || i.group === n);
	});
	if (i.length === 0) return [];
	let a = spellingCheck(r, t), o = groupEntries(i, (e) => r[e]?.group, t.groupOrder);
	return Array.from(o, ([e, n]) => formatFlagEntriesBlock(t.theme.sectionTitle(e === void 0 ? `Flags:` : `${e} options:`), buildFlagEntries(n, r, t, a), t.width));
}
function formatFlagEntriesBlock(e, t, n) {
	if (t.length === 0) return ``;
	let r = [e], i = 0;
	for (let e of t) {
		let t = visibleWidth(e.left) + 2;
		t + 2 < n / 2 && t > i && (i = t);
	}
	let a = i + 2;
	for (let e of t) {
		let t = `  ${wrapText(e.left, n, 2, !0)}`;
		if (e.description.length === 0) r.push(t);
		else if (visibleWidth(t) > i || e.description.split(` `).some((e) => visibleWidth(e) > n - a)) r.push(t, `    ${wrapText(e.description, n, 4, !0)}`);
		else {
			let i = padEnd(t, a), o = wrapText(e.description, n, a, !0);
			r.push(`${i}${o}`);
		}
		e.choices !== void 0 && r.push(`    ${wrapText(`Choices: ${e.choices.join(`, `)}`, n, 4, !0)}`);
	}
	return r.join(`
`);
}
function formatCommandsSection(e, t) {
	let { theme: n } = t, r = [n.sectionTitle(`Commands:`)], i = 0;
	for (let t of e) t.name.length > i && (i = t.name.length);
	let a = 2 + i + 2;
	for (let i of e) {
		let e = `  ${n.command(i.name)}`, o = i.description ?? ``;
		if (o.length === 0) r.push(e);
		else {
			let n = padEnd(e, a), i = wrapText(o, t.width, a);
			r.push(`${n}${i}`);
		}
	}
	return r.join(`
`);
}
const EXAMPLE_TOKEN = /(?:'[^']*'|"[^"]*"|\S)+/g;
function highlightExampleCommand(e, t) {
	let n = 0;
	return e.replace(EXAMPLE_TOKEN, (e) => {
		let r = n === 0 ? t.usageBin(e) : e.startsWith(`-`) ? t.flag(e) : e;
		return n += 1, r;
	});
}
function formatExamplesSection(e, t, n) {
	let r = [t.sectionTitle(`Examples:`)], i = t.examplePrompt(`$`);
	for (let a of e) {
		let e = highlightExampleCommand(resolveExampleCommand(a.command, n), t);
		a.description === void 0 ? r.push(`  ${i} ${e}`) : (r.push(`  ${a.description}:`), r.push(`    ${i} ${e}`));
	}
	return r.join(`
`);
}
function bindMethods(e) {
	let t = e, n = /* @__PURE__ */ new Set(), r = Object.getPrototypeOf(e);
	for (; r !== null && r !== Object.prototype;) {
		for (let i of Object.getOwnPropertyNames(r)) {
			if (i === `constructor` || n.has(i)) continue;
			n.add(i);
			let a = Object.getOwnPropertyDescriptor(r, i);
			a !== void 0 && typeof a.value == `function` && Object.defineProperty(t, i, {
				value: a.value.bind(e),
				writable: !0,
				enumerable: !1,
				configurable: !0
			});
		}
		r = Object.getPrototypeOf(r);
	}
}
function writeLine(e, t) {
	e(`${t}
`);
}
const noopSpinnerHandle = {
	update() {},
	succeed() {},
	fail() {},
	stop() {},
	wrap(e) {
		return e;
	}
};
const noopProgressHandle = {
	increment() {},
	update() {},
	done() {},
	fail() {}
};
var StaticSpinnerHandle = class {
	write;
	onStop;
	stopped = !1;
	constructor(e, t, n) {
		this.write = t, this.onStop = n, writeLine(t, e), bindMethods(this);
	}
	update(e) {}
	succeed(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), e !== void 0 && writeLine(this.write, e));
	}
	fail(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), e !== void 0 && writeLine(this.write, e));
	}
	stop() {
		this.stopped || (this.stopped = !0, this.onStop?.());
	}
	async wrap(e, t) {
		try {
			let n = await e;
			return this.succeed(typeof t?.succeed == `function` ? t.succeed(n) : t?.succeed), n;
		} catch (e) {
			let n;
			try {
				n = typeof t?.fail == `function` ? t.fail(e) : t?.fail;
			} finally {
				this.fail(n);
			}
			throw e;
		}
	}
};
var StaticProgressHandle = class {
	write;
	onStop;
	stopped = !1;
	constructor(e, t, n) {
		this.write = t, this.onStop = n, e !== void 0 && writeLine(t, e), bindMethods(this);
	}
	increment(e) {}
	update(e) {}
	done(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), e !== void 0 && writeLine(this.write, e));
	}
	fail(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), e !== void 0 && writeLine(this.write, e));
	}
};
const HIDE_CURSOR = `\x1B[?25l`;
const SHOW_CURSOR = `\x1B[?25h`;
const ERASE_LINE = `\x1B[2K`;
const SPINNER_FRAMES = [
	`⠋`,
	`⠙`,
	`⠹`,
	`⠸`,
	`⠼`,
	`⠴`,
	`⠦`,
	`⠧`,
	`⠇`,
	`⠏`
];
var TTYSpinnerHandle = class {
	write;
	onStop;
	line;
	stopped = !1;
	timer;
	frameIndex = 0;
	text;
	constructor(e, t, n, r) {
		this.write = t, this.onStop = n, this.line = r, this.text = e, r === void 0 && t(HIDE_CURSOR), this.render(), r?.animated !== !1 && (this.timer = setInterval(() => {
			this.frameIndex = (this.frameIndex + 1) % SPINNER_FRAMES.length, this.render(), this.line?.animated === !1 && this.cleanup();
		}, 80)), bindMethods(this);
	}
	render() {
		let e = `${SPINNER_FRAMES[this.frameIndex] ?? SPINNER_FRAMES[0]} ${this.text}`;
		this.line === void 0 ? this.write(`\r${ERASE_LINE}${e}`) : this.line.update(e);
	}
	cleanup() {
		this.timer !== void 0 && (clearInterval(this.timer), this.timer = void 0), this.line === void 0 && this.write(`\r${ERASE_LINE}${SHOW_CURSOR}`);
	}
	update(e) {
		this.stopped || (this.text = e, this.render());
	}
	succeed(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.cleanup(), this.line === void 0 ? e !== void 0 && writeLine(this.write, `✓ ${e}`) : this.line.finish(e === void 0 ? void 0 : `✓ ${e}`));
	}
	fail(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.cleanup(), this.line === void 0 ? e !== void 0 && writeLine(this.write, `✗ ${e}`) : this.line.finish(e === void 0 ? void 0 : `✗ ${e}`));
	}
	stop() {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.cleanup(), this.line?.finish());
	}
	async wrap(e, t) {
		try {
			let n = await e;
			return this.succeed(typeof t?.succeed == `function` ? t.succeed(n) : t?.succeed), n;
		} catch (e) {
			let n;
			try {
				n = typeof t?.fail == `function` ? t.fail(e) : t?.fail;
			} finally {
				this.fail(n);
			}
			throw e;
		}
	}
};
var TTYProgressHandle = class {
	write;
	onStop;
	line;
	stopped = !1;
	timer;
	current = 0;
	total;
	label;
	pulsePos = 0;
	pulseDir = 1;
	constructor(e, t, n, r) {
		this.write = t, this.onStop = n, this.line = r, this.total = e.total, this.label = e.label ?? ``, r === void 0 && t(HIDE_CURSOR), this.render(), this.total === void 0 && r?.animated !== !1 && (this.timer = setInterval(() => {
			this.advancePulse(), this.render(), this.line?.animated === !1 && this.cleanup();
		}, 80)), bindMethods(this);
	}
	advancePulse() {
		this.pulsePos += this.pulseDir, this.pulsePos + 3 > 20 ? (this.pulseDir = -1, this.pulsePos = 17) : this.pulsePos < 0 && (this.pulseDir = 1, this.pulsePos = 0);
	}
	render() {
		let e = `${this.total === void 0 ? this.renderIndeterminate() : this.renderDeterminate(this.total)}${this.label.length > 0 ? ` ${this.label}` : ``}`;
		this.line === void 0 ? this.write(`\r${ERASE_LINE}${e}`) : this.line.update(e);
	}
	renderDeterminate(e) {
		let t = e > 0 ? Math.max(0, Math.min(this.current / e, 1)) : 0, n = Math.round(t * 20), r = 20 - n, i = Math.round(t * 100);
		return `[${`█`.repeat(n)}${`░`.repeat(r)}] ${String(i)}%`;
	}
	renderIndeterminate() {
		let e = ``;
		for (let t = 0; t < 20; t++) e += t >= this.pulsePos && t < this.pulsePos + 3 ? `█` : `░`;
		return `[${e}]`;
	}
	cleanup() {
		this.timer !== void 0 && (clearInterval(this.timer), this.timer = void 0), this.line === void 0 && this.write(`\r${ERASE_LINE}${SHOW_CURSOR}`);
	}
	increment(e) {
		this.stopped || (this.current += e ?? 1, this.render());
	}
	update(e) {
		this.stopped || (this.current = e, this.render());
	}
	done(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.cleanup(), this.line === void 0 ? e !== void 0 && writeLine(this.write, `✓ ${e}`) : this.line.finish(e === void 0 ? void 0 : `✓ ${e}`));
	}
	fail(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.cleanup(), this.line === void 0 ? e !== void 0 && writeLine(this.write, `✗ ${e}`) : this.line.finish(e === void 0 ? void 0 : `✗ ${e}`));
	}
};
var CaptureSpinnerHandle = class {
	events;
	onStop;
	stopped = !1;
	constructor(e, t, n) {
		this.events = t, this.onStop = n, t.push({
			type: `spinner:start`,
			text: e
		}), bindMethods(this);
	}
	update(e) {
		this.stopped || this.events.push({
			type: `spinner:update`,
			text: e
		});
	}
	succeed(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.events.push({
			type: `spinner:succeed`,
			text: e ?? ``
		}));
	}
	fail(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.events.push({
			type: `spinner:fail`,
			text: e ?? ``
		}));
	}
	stop() {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.events.push({ type: `spinner:stop` }));
	}
	async wrap(e, t) {
		try {
			let n = await e;
			return this.succeed(typeof t?.succeed == `function` ? t.succeed(n) : t?.succeed), n;
		} catch (e) {
			let n;
			try {
				n = typeof t?.fail == `function` ? t.fail(e) : t?.fail;
			} finally {
				this.fail(n);
			}
			throw e;
		}
	}
};
var CaptureProgressHandle = class {
	events;
	onStop;
	stopped = !1;
	constructor(e, t, n) {
		this.events = t, this.onStop = n, t.push({
			type: `progress:start`,
			label: e.label ?? ``,
			total: e.total
		}), bindMethods(this);
	}
	increment(e) {
		this.stopped || this.events.push({
			type: `progress:increment`,
			delta: e ?? 1
		});
	}
	update(e) {
		this.stopped || this.events.push({
			type: `progress:update`,
			value: e
		});
	}
	done(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.events.push({
			type: `progress:done`,
			text: e
		}));
	}
	fail(e) {
		this.stopped || (this.stopped = !0, this.onStop?.(), this.events.push({
			type: `progress:fail`,
			text: e
		}));
	}
};
var ActivityBlock = class {
	write;
	getTerminalSize;
	lines = /* @__PURE__ */ new Set();
	renderedLines = 0;
	cursorHidden = !1;
	staticFallback = !1;
	frame;
	constructor(e, t) {
		this.write = e, this.getTerminalSize = t;
	}
	line(e) {
		let t = {
			text: void 0,
			label: e
		};
		this.lines.add(t);
		let n = this;
		return {
			get animated() {
				return !n.staticFallback;
			},
			update: (e) => {
				if (!this.lines.has(t)) return;
				let n = t.text === void 0;
				t.text = e.replace(/[\r\n]+/g, ` `), this.render(void 0, n ? t : void 0);
			},
			finish: (e) => {
				this.lines.delete(t) && (this.render(e?.replace(/[\r\n]+/g, ` `)), this.lines.size === 0 && (this.staticFallback = !1));
			}
		};
	}
	writeMessage(e, t) {
		this.clear(this.readSize()), e(t), this.render();
	}
	readSize() {
		if (!this.staticFallback) try {
			let e = this.getTerminalSize?.();
			if (e !== void 0 && Number.isInteger(e.rows) && e.rows > 1 && Number.isInteger(e.columns) && e.columns > 0) return e;
		} catch {}
	}
	showCursor() {
		this.cursorHidden &&= (this.write(`\x1B[?25h`), !1);
	}
	clear(e) {
		if (this.frame = void 0, this.renderedLines !== 0) {
			if (e === void 0) this.write(`\r
`), this.staticFallback = !0;
			else {
				let t = Math.min(this.renderedLines, e.rows - 1);
				this.write(`[${t}A\r[J`);
			}
			this.renderedLines = 0;
		}
	}
	render(e, t) {
		let n = this.readSize();
		if (n === void 0) {
			this.clear(n), this.showCursor(), this.lines.size > 0 && (this.staticFallback = !0);
			let r = e ?? t?.label;
			r !== void 0 && this.write(`${r}
`);
			return;
		}
		let r = [...this.lines].flatMap((e) => e.text === void 0 ? [] : [e.text]), i = n.rows - 1, a = r.length <= i ? r : [...r.slice(0, i - 1), `${r.length - i + 1} more activities`], o = a.map((e) => `\r${e}
`).join(``);
		e === void 0 && this.cursorHidden && this.renderedLines === a.length && this.frame?.text === o && this.frame.columns === n.columns && this.frame.rows === n.rows || (this.clear(n), e !== void 0 && this.write(`${e}
`), a.length === 0 ? this.showCursor() : (this.cursorHidden ||= (this.write(`\x1B[?25l`), !0), this.write(`[?7l${o}\r[?7h`), this.renderedLines = a.length, this.frame = {
			text: o,
			columns: n.columns,
			rows: n.rows
		}));
	}
};
function resolveOutputPolicy(e) {
	return {
		jsonMode: e.jsonMode,
		isTTY: e.isTTY,
		verbosity: e.verbosity
	};
}
function resolveTextStream(e) {
	return e.jsonMode ? `stderr` : `stdout`;
}
function shouldEmitInfo(e) {
	return e.verbosity !== `quiet`;
}
function resolveTableFormat(e, t) {
	switch (t?.format) {
		case `json`: return `json`;
		case `text`: return `text`;
		case `auto`:
		case void 0: return e.jsonMode ? `json` : `text`;
	}
}
function resolveTableTextStream(e, t) {
	return t?.format === `text` && `stream` in t && t.stream !== void 0 ? t.stream : resolveTextStream(e);
}
function resolveActivityRenderMode(e, t) {
	return e.jsonMode || e.verbosity === `quiet` ? `noop` : e.isTTY ? `tty` : t === `static` ? `static` : `noop`;
}
function resolveSpinnerPolicy(e, t) {
	let n = resolveActivityRenderMode(e, t);
	return {
		mode: n,
		stream: `stderr`,
		cleanup: n === `noop` ? `none` : `stop`
	};
}
function resolveProgressPolicy(e, t) {
	let n = resolveActivityRenderMode(e, t);
	return {
		mode: n,
		stream: `stderr`,
		cleanup: n === `noop` ? `none` : `done`
	};
}
function colorJson(e, t) {
	let n = [], r = 0, i = 0;
	for (; i < e.length;) {
		let a = i, o = e.charAt(i), s;
		if (o === `"`) {
			for (i++; i < e.length && e[i] !== `"`;) i += e[i] === `\\` ? 2 : 1;
			if (i >= e.length) break;
			i++;
			let n = i;
			for (; e.charCodeAt(n) <= 32;) n++;
			s = e[n] === `:` ? t.cyan : t.green;
		} else if (o === `-` || o >= `0` && o <= `9`) {
			for (i++; i < e.length && `0123456789.eE+-`.includes(e.charAt(i));) i++;
			s = t.yellow;
		} else if (o === `t` || o === `f` || o === `n`) i += o === `f` ? 5 : 4, s = t.magenta;
		else {
			i++;
			continue;
		}
		n.push(e.slice(r, a), s(e.slice(a, i))), r = i;
	}
	return n.push(e.slice(r)), n.join(``);
}
function resolveWriterForStream(e, t) {
	return t === `stderr` ? e.stderr : e.stdout;
}
function createSpinnerHandleFromPolicy(e, t, n, r, i) {
	if (e.mode === `noop`) return {
		handle: noopSpinnerHandle,
		cleanup: void 0
	};
	if (e.mode === `tty`) {
		let e = new TTYSpinnerHandle(t, n, r, i);
		return {
			handle: e,
			cleanup: () => e.stop()
		};
	}
	let a = new StaticSpinnerHandle(t, n, r);
	return {
		handle: a,
		cleanup: () => a.stop()
	};
}
function createProgressHandleFromPolicy(e, t, n, r, i) {
	if (e.mode === `noop`) return {
		handle: noopProgressHandle,
		cleanup: void 0
	};
	if (e.mode === `tty`) {
		let e = new TTYProgressHandle(t, n, r, i);
		return {
			handle: e,
			cleanup: () => e.done()
		};
	}
	let a = new StaticProgressHandle(t.label, n, r);
	return {
		handle: a,
		cleanup: () => a.done()
	};
}
const noopWrite$1 = () => {};
const requestedExitCodes = /* @__PURE__ */ new WeakMap();
function validateExitCode(e) {
	if (!Number.isInteger(e) || e < 0 || e > 255) throw RangeError(`Exit code must be an integer from 0 to 255`);
	return e;
}
function setRequestedExitCode(e, t) {
	requestedExitCodes.set(e, validateExitCode(t));
}
function getRequestedExitCode(e) {
	return requestedExitCodes.get(e);
}
function clearRequestedExitCode(e) {
	requestedExitCodes.delete(e);
}
function resolveHyperlinkOverride(e, t) {
	if (includesBeforeSeparator(t, `--no-hyperlinks`)) return !1;
	if (includesBeforeSeparator(t, `--hyperlinks`)) return !0;
	if (e.NO_HYPERLINKS) return !1;
	if (e.FORCE_HYPERLINKS) return !0;
}
function resolveOptions$2(e) {
	let t = e?.isTTY ?? !1, n = e?.jsonMode ?? !1, r = e?.terminalSize === void 0 ? void 0 : { ...e.terminalSize };
	return {
		...e?.getTerminalSize === void 0 ? {} : { getTerminalSize: e.getTerminalSize },
		...r === void 0 ? {} : { terminalSize: r },
		stdout: e?.stdout ?? noopWrite$1,
		stderr: e?.stderr ?? noopWrite$1,
		isTTY: t,
		verbosity: e?.verbosity ?? `normal`,
		jsonMode: n,
		color: e?.color ?? (t && !n && he),
		isHyperlinkSupported: e?.hyperlinks ?? t
	};
}
var OutputChannel = class {
	options;
	policy;
	jsonMode;
	verbosity;
	isTTY;
	terminalSize;
	color;
	isHyperlinkSupported;
	activityWrite;
	constructor(e) {
		this.activityWrite = e.stderr, this.options = {
			...e,
			stdout: (t) => this.writeMessage(e.stdout, t),
			stderr: (t) => this.writeMessage(e.stderr, t)
		}, this.policy = resolveOutputPolicy(e), this.jsonMode = e.jsonMode, this.verbosity = this.policy.verbosity, this.isTTY = e.isTTY, this.terminalSize = e.terminalSize, this.color = O(e.color), this.isHyperlinkSupported = e.isHyperlinkSupported, bindMethods(this);
	}
	log(e) {
		writeLine(resolveWriterForStream(this.options, resolveTextStream(this.policy)), e);
	}
	info(e) {
		shouldEmitInfo(this.policy) && writeLine(resolveWriterForStream(this.options, resolveTextStream(this.policy)), e);
	}
	status(e) {
		shouldEmitInfo(this.policy) && writeLine(this.options.stderr, e);
	}
	warn(e) {
		writeLine(this.options.stderr, e);
	}
	error(e) {
		writeLine(this.options.stderr, e);
	}
	setExitCode(e) {
		setRequestedExitCode(this, e);
	}
	json(e) {
		let t = this.isTTY && !this.jsonMode, n = JSON.stringify(e, null, t ? 2 : void 0);
		writeLine(this.options.stdout, t && n !== void 0 ? colorJson(n, this.color) : n);
	}
	table(e, t, n) {
		let { columns: r, options: i } = resolveTableArgs(t, n), a = resolveTableFormat(this.policy, i), o = r ?? inferColumns(e);
		if (a === `json`) {
			writeLine(this.options.stdout, JSON.stringify(projectTableRows(e, o)));
			return;
		}
		let s = formatTable(e, o);
		s.length !== 0 && writeLine(resolveTextTableWriter(this.options, this.policy, a, i), s);
	}
	activeCleanups = /* @__PURE__ */ new Map();
	concurrent = !1;
	activityBlock;
	writeMessage(e, t) {
		this.activityBlock === void 0 ? e(t) : this.activityBlock.writeMessage(e, t);
	}
	stopActive() {
		for (let e of [...this.activeCleanups.values()]) e();
		this.activeCleanups.clear();
	}
	startActivity(e, t) {
		this.activeCleanups.size > 0 && (!e || !this.concurrent) && this.stopActive(), this.concurrent = e;
		let n = {}, r = t(() => this.activeCleanups.delete(n));
		return r.cleanup !== void 0 && this.activeCleanups.set(n, r.cleanup), r.handle;
	}
	concurrentLine(e) {
		return this.activityBlock ??= new ActivityBlock(this.activityWrite, this.options.getTerminalSize), this.activityBlock.line(e);
	}
	spinner(e, t) {
		let n = resolveSpinnerPolicy(this.policy, t?.fallback ?? `silent`);
		return n.mode === `noop` ? createSpinnerHandleFromPolicy(n, e, this.activityWrite).handle : this.startActivity(t?.concurrent ?? !1, (r) => createSpinnerHandleFromPolicy(n, e, this.activityWrite, r, t?.concurrent && n.mode === `tty` ? this.concurrentLine(e) : void 0));
	}
	progress(e) {
		let t = resolveProgressPolicy(this.policy, e.fallback ?? `silent`);
		return t.mode === `noop` ? createProgressHandleFromPolicy(t, e, this.activityWrite).handle : this.startActivity(e.concurrent ?? !1, (n) => createProgressHandleFromPolicy(t, e, this.activityWrite, n, e.concurrent && t.mode === `tty` ? this.concurrentLine(e.label) : void 0));
	}
};
var CaptureOutputChannel = class extends OutputChannel {
	activity;
	constructor(e, t) {
		super(e), this.activity = t;
	}
	spinner(e, t) {
		return this.startActivity(t?.concurrent ?? !1, (t) => {
			let n = new CaptureSpinnerHandle(e, this.activity, t);
			return {
				handle: n,
				cleanup: n.stop
			};
		});
	}
	progress(e) {
		return this.startActivity(e.concurrent ?? !1, (t) => {
			let n = new CaptureProgressHandle(e, this.activity, t);
			return {
				handle: n,
				cleanup: n.done
			};
		});
	}
};
function inferColumns(e) {
	let t = e[0];
	return t === void 0 ? [] : Object.keys(t).map((e) => ({ key: e }));
}
function isTableColumns(e) {
	return Array.isArray(e);
}
function resolveTableArgs(e, t) {
	return t === void 0 ? isTableColumns(e) ? {
		columns: e,
		options: t
	} : {
		columns: void 0,
		options: e
	} : {
		columns: isTableColumns(e) ? e : void 0,
		options: t
	};
}
function cellKeyHolder(e, t) {
	for (let n = e; n !== null; n = Object.getPrototypeOf(n)) if (Object.hasOwn(n, t)) return n;
	return null;
}
function cellValue(e, t) {
	let n = cellKeyHolder(e, t);
	return n === null || n === Object.prototype ? void 0 : e[t];
}
function projectTableRows(e, t) {
	return e.map((e) => Object.fromEntries(t.map((t) => [t.key, cellValue(e, t.key)])));
}
function resolveTextTableWriter(e, t, n, r) {
	return n === `json` ? e.stdout : resolveWriterForStream(e, resolveTableTextStream(t, r));
}
function cellToString(e) {
	return formatDisplayValue(e);
}
function formatTable(e, t) {
	if (e.length === 0 || t.length === 0) return ``;
	let n = t.map((e) => e.header ?? e.key), r = e.map((e) => t.map((t) => cellToString(cellValue(e, t.key)))), i = n.map((e, t) => {
		let n = visibleWidth(e);
		for (let e of r) {
			let r = e[t];
			r !== void 0 && (n = Math.max(n, visibleWidth(r)));
		}
		return n;
	});
	return [
		n.map((e, t) => padEnd(e, i[t] ?? 0)).join(`  `),
		i.map((e) => `-`.repeat(e)).join(`  `),
		...r.map((e) => e.map((e, t) => padEnd(e, i[t] ?? 0)).join(`  `))
	].join(`
`);
}
function createOutput(e) {
	return new OutputChannel(resolveOptions$2(e));
}
function createCaptureOutput(e) {
	let t = {
		stdout: [],
		stderr: [],
		activity: []
	};
	return [new CaptureOutputChannel(resolveOptions$2({
		...e,
		stdout: (e) => t.stdout.push(e),
		stderr: (e) => t.stderr.push(e)
	}), t.activity), t];
}
const sensitiveDiagnostics = /* @__PURE__ */ new WeakMap();
function sensitivityError(e, t) {
	let n = t(e);
	return e || sensitiveDiagnostics.set(n, () => t(!0)), n;
}
function redactCoercionError(e) {
	return sensitiveDiagnostics.get(e)?.() ?? e;
}
function sourceLabel(e) {
	switch (e.kind) {
		case `stdin`: return `from stdin`;
		case `env`: return `from env ${e.envVar}`;
		case `env-indexed`: return e.index === void 0 ? `from env entries counted by ${e.count}` : `from env entry ${e.index} (${e.envVars.join(`, `)})`;
		case `config`: return `from config ${e.configPath}`;
		case `prompt`: return `from prompt`;
	}
}
function indexedEnvSubject(e) {
	return e.index === void 0 ? `the entries counted by ${e.count}` : e.envVars.join(` and `);
}
function sourceDetails(e) {
	switch (e.kind) {
		case `stdin`: return { source: `stdin` };
		case `env`: return {
			source: `env`,
			envVar: e.envVar
		};
		case `env-indexed`: return {
			source: `env`,
			countVar: e.count,
			...e.index === void 0 ? {} : { index: e.index },
			envVars: [...e.envVars]
		};
		case `config`: return {
			source: `config`,
			configPath: e.configPath
		};
		case `prompt`: return { source: `prompt` };
	}
}
function suggestBySource(e, t) {
	switch (e.kind) {
		case `stdin`: return t.stdin;
		case `env`: return t.env(e.envVar);
		case `env-indexed`: return t.env(indexedEnvSubject(e));
		case `config`: return t.config(e.configPath);
		case `prompt`: return t.prompt;
	}
}
function coercionError(e, t, n, r, i, a, o, s) {
	return new ValidationError(`${a(i.text)} ${sourceLabel(t)} for flag --${e}`, {
		code: n,
		details: {
			flag: e,
			...sourceDetails(t),
			...i.kind === `visible` ? { value: i.value } : {},
			expected: r,
			...s
		},
		suggest: o
	});
}
function diagnosticSourceOf(e) {
	switch (e.stage) {
		case `stdin`: return { kind: `stdin` };
		case `env`: return {
			kind: `env`,
			envVar: e.envVar
		};
		case `config`: return {
			kind: `config`,
			configPath: e.configPath
		};
		case `prompt`: return { kind: `prompt` };
	}
}
function coerceValue(e, t, n, r) {
	let i = diagnosticSourceOf(t), a = flagCardinality(r);
	if (a.kind === `count`) return coerceCount(e, i, n, r.sensitive);
	if (a.kind === `one`) {
		let a = flagValueSchema(r);
		return coerceValueSchema(e, i, trimmedStdinValue(t, n, a), a, r.sensitive);
	}
	return coerceCollection(a, i, t.split, n, (t) => coerceValueSchema(e, i, t, flagValueSchema(r), r.sensitive), (t) => sensitivityError(r.sensitive, (n) => flagCollectionErrors(e, i, n)(t)), (t, n) => sensitivityError(r.sensitive, (r) => flagAggregationErrors(e, r)(t, n)));
}
function trimmedStdinValue(e, t, n) {
	return e.stage !== `stdin` || !e.trim || typeof t != `string` ? t : keepsStdinTerminator(n) ? stripTerminator(t) : t;
}
function coerceCount(e, t, n, r) {
	let i = typeof n == `string` ? n.trim() === `` ? NaN : Number(n) : n;
	return typeof i == `number` && Number.isInteger(i) && i >= 0 ? {
		ok: !0,
		value: i
	} : {
		ok: !1,
		error: sensitivityError(r, (r) => coercionError(e, t, `TYPE_MISMATCH`, `count`, diagnosticValue(r, n), (e) => `Invalid count value '${e}'`, suggestBySource(t, {
			stdin: `Pipe a non-negative integer to stdin for --${e}`,
			env: (e) => `Set ${e} to a non-negative integer`,
			config: (e) => `Set ${e} to a non-negative integer in your config`,
			prompt: `Enter a non-negative integer for --${e}`
		})))
	};
}
function sourceClause(e) {
	return e.kind === `cli` ? `` : `${sourceLabel(e)} `;
}
function aggregationSourceDetails(e) {
	return e.kind === `cli` ? {} : sourceDetails(e);
}
function duplicateKeyReport(e, t) {
	let n = diagnosticValue(e, t);
	return n.kind === `visible` ? {
		quoted: `'${n.text}'`,
		details: { key: n.value },
		subject: `'${n.text}'`
	} : {
		quoted: `'${n.text}'`,
		details: {},
		subject: `the repeated key`
	};
}
function coerceCollection(e, t, n, r, i, a, o) {
	if (e.kind === `many`) {
		let e = readManyParts(t, r, n);
		if (!e.ok) return {
			ok: !1,
			error: a(e.fault)
		};
		let o = [];
		for (let t of e.parts) {
			let e = i(t);
			if (!e.ok) return e;
			o.push(e.value);
		}
		return {
			ok: !0,
			value: o
		};
	}
	let s = readEntryPairs(r, n);
	if (!s.ok) return {
		ok: !1,
		error: a(s.fault)
	};
	let c = [];
	for (let [e, t] of s.pairs) {
		let n = i(t);
		if (!n.ok) return n;
		c.push([e, n.value]);
	}
	let l = foldEntries(c, e.duplicateKeys);
	return l.ok ? {
		ok: !0,
		value: l.value
	} : {
		ok: !1,
		error: o({
			kind: `duplicate-key`,
			key: l.duplicateKey
		}, t)
	};
}
function splitFault(e, t) {
	switch (e.kind) {
		case `json`: return {
			kind: `json`,
			error: e.error,
			raw: t
		};
		case `json-shape`: return {
			kind: `json-shape`,
			expected: e.expected,
			raw: t
		};
		case `pair`: return {
			kind: `pair`,
			segment: e.raw
		};
	}
}
function readManyParts(e, t, n) {
	if (Array.isArray(t)) return {
		ok: !0,
		parts: t
	};
	if (typeof t != `string`) return {
		ok: !1,
		fault: {
			kind: `shape`,
			expected: `array`,
			raw: t
		}
	};
	let r = splitManyText(n, t);
	return r.ok ? {
		ok: !0,
		parts: e.kind === `prompt` ? r.parts.map(trimStringPart) : r.parts
	} : {
		ok: !1,
		fault: splitFault(r.failure, t)
	};
}
function readEntryPairs(e, t) {
	if (isPairList(e)) return {
		ok: !0,
		pairs: e
	};
	if (typeof e == `object` && e && !Array.isArray(e)) return {
		ok: !0,
		pairs: Object.entries(e)
	};
	if (typeof e != `string`) return {
		ok: !1,
		fault: {
			kind: `shape`,
			expected: `object`,
			raw: e
		}
	};
	let n = splitEntriesText(t, e);
	return n.ok ? {
		ok: !0,
		pairs: n.parts
	} : {
		ok: !1,
		fault: splitFault(n.failure, e)
	};
}
function isPairList(e) {
	return Array.isArray(e) && e.every((e) => Array.isArray(e) && e.length === 2 && typeof e[0] == `string`);
}
function trimStringPart(e) {
	return typeof e == `string` ? e.trim() : e;
}
function thrownMessage(e) {
	return e instanceof Error ? e.message : String(e);
}
function flagCollectionErrors(e, t, n) {
	return (r) => {
		switch (r.kind) {
			case `shape`: {
				let i = r.expected === `array` ? `values` : `KEY=VALUE pairs`, a = diagnosticValue(n, r.raw);
				return coercionError(e, t, `TYPE_MISMATCH`, r.expected, a, (e) => `Invalid ${r.expected} value '${e}'`, suggestBySource(t, {
					stdin: `Pipe ${i} to stdin for --${e}`,
					env: (e) => `Set ${e} to comma-separated ${i}`,
					config: (e) => `Set ${e} to an ${r.expected} in your config`,
					prompt: `Provide valid ${i} for --${e}`
				}));
			}
			case `pair`: {
				let i = diagnosticValue(n, r.segment);
				return new ValidationError(`Invalid key-value pair '${i.text}' ${sourceLabel(t)} for flag --${e}`, {
					code: `TYPE_MISMATCH`,
					details: {
						flag: e,
						...sourceDetails(t),
						...i.kind === `visible` ? { segment: i.value } : {},
						expected: `key=value`
					},
					suggest: suggestBySource(t, {
						stdin: `Pipe KEY=VALUE pairs to stdin for --${e}`,
						env: (e) => `Set ${e} to comma-separated KEY=VALUE pairs`,
						config: (e) => `Set ${e} to an object with string values`,
						prompt: `Use KEY=VALUE for --${e}`
					})
				});
			}
			case `json`: {
				let i = diagnosticValue(n, r.raw), a = i.kind === `visible` ? thrownMessage(r.error) : void 0;
				return new ValidationError(`Invalid JSON value '${i.text}' ${sourceLabel(t)} for flag --${e}${a === void 0 ? `` : `: ${a}`}`, {
					code: `TYPE_MISMATCH`,
					details: {
						flag: e,
						...sourceDetails(t),
						...i.kind === `visible` ? {
							value: i.value,
							cause: thrownMessage(r.error)
						} : {},
						expected: `json`
					},
					suggest: `Provide valid JSON for --${e}`
				});
			}
			case `json-shape`: {
				let i = diagnosticValue(n, r.raw);
				return new ValidationError(`Invalid JSON value '${i.text}' ${sourceLabel(t)} for flag --${e}, expected an ${r.expected}`, {
					code: `TYPE_MISMATCH`,
					details: {
						flag: e,
						...sourceDetails(t),
						...i.kind === `visible` ? { value: i.value } : {},
						expected: r.expected
					},
					suggest: `Provide a JSON ${r.expected} for --${e}`
				});
			}
		}
	};
}
function flagAggregationErrors(e, t) {
	return (n, r) => {
		if (n.kind === `dash-without-stdin`) return new ValidationError(`No piped stdin for the '-' occurrence of flag --${e}`, {
			code: `MISSING_STDIN`,
			details: {
				flag: e,
				source: `stdin`
			},
			suggest: `Pipe a value to stdin, or drop the '-' occurrence of --${e}`
		});
		if (n.kind === `shape`) {
			let i = n.expected === `array` ? `values` : `KEY=VALUE pairs`, a = diagnosticValue(t, n.raw);
			return new ValidationError(`Invalid ${n.expected} value '${a.text}' ${sourceClause(r)}for flag --${e}`, {
				code: `TYPE_MISMATCH`,
				details: {
					flag: e,
					...aggregationSourceDetails(r),
					...a.kind === `visible` ? { value: a.value } : {},
					expected: n.expected
				},
				suggest: `Provide ${i} for --${e}`
			});
		}
		let i = duplicateKeyReport(t, n.key);
		return new ValidationError(`Duplicate key ${i.quoted} ${sourceClause(r)}for flag --${e}`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				flag: e,
				...aggregationSourceDetails(r),
				...i.details
			},
			suggest: `Set ${i.subject} once for --${e}`
		});
	};
}
function argCollectionErrors(e, t, n) {
	return (r) => {
		switch (r.kind) {
			case `shape`: {
				let i = diagnosticValue(n, r.raw);
				return new ValidationError(`Invalid ${r.expected} value '${i.text}' ${argSourceLabel(t)} for argument <${e}>`, {
					code: `TYPE_MISMATCH`,
					details: {
						arg: e,
						...argSourceDetails(t),
						...i.kind === `visible` ? { value: i.value } : {},
						expected: r.expected
					},
					suggest: r.expected === `object` ? `Use KEY=VALUE for <${e}>` : `Provide values for <${e}>`
				});
			}
			case `pair`: {
				let i = diagnosticValue(n, r.segment);
				return new ValidationError(`Invalid key-value pair '${i.text}' ${argSourceLabel(t)} for argument <${e}>`, {
					code: `TYPE_MISMATCH`,
					details: {
						arg: e,
						...argSourceDetails(t),
						...i.kind === `visible` ? { segment: i.value } : {},
						expected: `key=value`
					},
					suggest: `Use KEY=VALUE for <${e}>`
				});
			}
			case `json`: {
				let i = diagnosticValue(n, r.raw), a = i.kind === `visible` ? thrownMessage(r.error) : void 0;
				return new ValidationError(`Invalid JSON value '${i.text}' ${argSourceLabel(t)} for argument <${e}>${a === void 0 ? `` : `: ${a}`}`, {
					code: `TYPE_MISMATCH`,
					details: {
						arg: e,
						...argSourceDetails(t),
						...i.kind === `visible` ? {
							value: i.value,
							cause: thrownMessage(r.error)
						} : {},
						expected: `json`
					},
					suggest: `Provide valid JSON for <${e}>`
				});
			}
			case `json-shape`: {
				let i = diagnosticValue(n, r.raw);
				return new ValidationError(`Invalid JSON value '${i.text}' ${argSourceLabel(t)} for argument <${e}>, expected an ${r.expected}`, {
					code: `TYPE_MISMATCH`,
					details: {
						arg: e,
						...argSourceDetails(t),
						...i.kind === `visible` ? { value: i.value } : {},
						expected: r.expected
					},
					suggest: `Provide a JSON ${r.expected} for <${e}>`
				});
			}
		}
	};
}
function argAggregationErrors(e, t) {
	return (n, r) => {
		if (n.kind === `dash-without-stdin`) return new ValidationError(`No piped stdin for the '-' occurrence of argument <${e}>`, {
			code: `MISSING_STDIN`,
			details: {
				arg: e,
				source: `stdin`
			},
			suggest: `Pipe a value to stdin, or drop the '-' from <${e}>`
		});
		if (n.kind === `shape`) {
			let i = diagnosticValue(t, n.raw);
			return new ValidationError(`Invalid ${n.expected} value '${i.text}' ${sourceClause(r)}for argument <${e}>`, {
				code: `TYPE_MISMATCH`,
				details: {
					arg: e,
					...aggregationSourceDetails(r),
					...i.kind === `visible` ? { value: i.value } : {},
					expected: n.expected
				},
				suggest: `Provide KEY=VALUE pairs for <${e}>`
			});
		}
		let i = duplicateKeyReport(t, n.key);
		return new ValidationError(`Duplicate key ${i.quoted} ${sourceClause(r)}for argument <${e}>`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				arg: e,
				...aggregationSourceDetails(r),
				...i.details
			},
			suggest: `Set ${i.subject} once for <${e}>`
		});
	};
}
function coerceValueSchema(e, t, n, r, i) {
	let a = decodeValue(r, n, valueInputOf(t));
	return a.ok ? {
		ok: !0,
		value: a.value
	} : {
		ok: !1,
		error: sensitivityError(i, (r) => valueCoercionError(e, t, n, a.failure, r))
	};
}
function valueInputOf(e) {
	return e.kind === `env-indexed` ? `env` : e.kind;
}
function valueCoercionError(e, t, n, r, i) {
	let a = diagnosticValue(i, n);
	switch (r.kind) {
		case `type`: return typeCoercionError(e, t, r.expected, a);
		case `enum`: {
			let n = r.enumValues ?? [];
			return new ValidationError(`Invalid value '${a.text}' ${sourceLabel(t)} for flag --${e}. Allowed: ${n.join(`, `)}`, {
				code: `INVALID_ENUM`,
				details: {
					flag: e,
					...sourceDetails(t),
					...a.kind === `visible` ? { value: a.value } : {},
					allowed: n
				},
				suggest: suggestBySource(t, {
					stdin: `Pipe one of: ${n.join(`, `)}`,
					env: (e) => `Set ${e} to one of: ${n.join(`, `)}`,
					config: (e) => `Set ${e} to one of: ${n.join(`, `)}`,
					prompt: `Select one of: ${n.join(`, `)}`
				})
			});
		}
		case `string-constraint`: return new ValidationError(`Invalid value '${a.text}' ${sourceLabel(t)} for flag --${e}: ${describeStringConstraintViolation(r.violation)}`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				flag: e,
				...sourceDetails(t),
				...a.kind === `visible` ? { value: a.value } : {},
				expected: `string`,
				...stringConstraintDetails(r.violation)
			},
			suggest: suggestBySource(t, {
				stdin: `Pipe a valid string to stdin for --${e}`,
				env: (e) => `Set ${e} to a valid string`,
				config: (e) => `Set ${e} to a valid string in your config`,
				prompt: `Enter a valid value for --${e}`
			})
		});
		case `number-constraint`: return new ValidationError(`Invalid number value '${a.text}' ${sourceLabel(t)} for flag --${e}: ${describeNumberConstraintViolation(r.violation)}`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				flag: e,
				...sourceDetails(t),
				...a.kind === `visible` ? { value: a.value } : {},
				expected: `number`,
				constraint: r.violation.kind,
				...`bound` in r.violation ? { bound: r.violation.bound } : {}
			},
			suggest: suggestBySource(t, {
				stdin: `Pipe a valid number to stdin for --${e}`,
				env: (e) => `Set ${e} to a valid number`,
				config: (e) => `Set ${e} to a valid number in your config`,
				prompt: `Enter a valid number for --${e}`
			})
		});
		case `thrown`: {
			let n = thrownMessage(r.error);
			return new ValidationError(`Failed to parse ${suggestBySource(t, {
				stdin: `stdin`,
				env: (e) => `env ${e}`,
				config: (e) => `config ${e}`,
				prompt: `prompt`
			})} for flag --${e} value '${a.text}': ${n}`, {
				code: `TYPE_MISMATCH`,
				details: {
					flag: e,
					...sourceDetails(t),
					...a.kind === `visible` ? { value: a.value } : {},
					expected: `custom`
				},
				suggest: suggestBySource(t, {
					stdin: `Pipe a valid value to stdin for --${e}`,
					env: (t) => `Set ${t} to a valid value for --${e}`,
					config: (t) => `Set ${t} to a valid value for --${e} in your config`,
					prompt: `Enter a valid value for --${e}`
				})
			});
		}
	}
}
function typeCoercionError(e, t, n, r) {
	return n === `string` ? coercionError(e, t, `TYPE_MISMATCH`, `string`, r, (e) => `Invalid string value '${e}'`, suggestBySource(t, {
		stdin: `Pipe a valid string to stdin for --${e}`,
		env: (e) => `Set ${e} to a valid string`,
		config: (e) => `Set ${e} to a string in your config`,
		prompt: `Enter a valid string for --${e}`
	})) : n === `number` ? coercionError(e, t, `TYPE_MISMATCH`, `number`, r, (e) => `Invalid number value '${e}'`, suggestBySource(t, {
		stdin: `Pipe a valid number to stdin for --${e}`,
		env: (e) => `Set ${e} to a valid number`,
		config: (e) => `Set ${e} to a valid number in your config`,
		prompt: `Enter a valid number for --${e}`
	})) : coercionError(e, t, `TYPE_MISMATCH`, `boolean`, r, (e) => `Invalid boolean value '${e}'`, suggestBySource(t, {
		stdin: `Pipe true/false, 1/0, or yes/no to stdin for --${e}`,
		env: (e) => `Set ${e} to true/false, 1/0, or yes/no`,
		config: (e) => `Set ${e} to true or false in your config`,
		prompt: `Answer yes or no for --${e}`
	}));
}
function argSourceLabel(e) {
	return sourceLabel(e);
}
function argSourceDetails(e) {
	return sourceDetails(e);
}
function buildArgCoercionSuggest(e, t, n) {
	let r = n === `custom` ? `value` : n;
	return suggestBySource(t, {
		stdin: `Pipe a valid ${r} to stdin for <${e}>`,
		env: (t) => n === `custom` ? `Set ${t} to a valid value for <${e}>` : `Set ${t} to a valid ${n}`,
		config: (t) => `Set ${t} to a valid ${r} for <${e}>`,
		prompt: `Enter a valid ${r} for <${e}>`
	});
}
function argBooleanSuggest(e, t) {
	return suggestBySource(t, {
		stdin: `Pipe true/false, 1/0, or yes/no to stdin for <${e}>`,
		env: (e) => `Set ${e} to true/false, 1/0, or yes/no`,
		config: (e) => `Set ${e} to true or false in your config`,
		prompt: `Answer yes or no for <${e}>`
	});
}
function argValueCoercionError(e, t, n, r, i) {
	let a = `${argSourceLabel(t)} for argument <${e}>`, o = diagnosticValue(i, n);
	switch (r.kind) {
		case `type`: return argTypeCoercionError(e, t, r.expected, o);
		case `enum`: {
			let n = r.enumValues ?? [], i = n.join(`, `);
			return new ValidationError(`Invalid value '${o.text}' ${a}. Allowed: ${i}`, {
				code: `INVALID_ENUM`,
				details: {
					arg: e,
					...argSourceDetails(t),
					...o.kind === `visible` ? { value: o.value } : {},
					allowed: n
				},
				suggest: suggestBySource(t, {
					stdin: `Provide one of: ${i}`,
					env: (e) => `Set ${e} to one of: ${i}`,
					config: (e) => `Set ${e} to one of: ${i}`,
					prompt: `Provide one of: ${i}`
				})
			});
		}
		case `string-constraint`: return new ValidationError(`Invalid value '${o.text}' ${a}: ${describeStringConstraintViolation(r.violation)}`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				arg: e,
				...argSourceDetails(t),
				...o.kind === `visible` ? { value: o.value } : {},
				expected: `string`,
				...stringConstraintDetails(r.violation)
			},
			suggest: buildArgCoercionSuggest(e, t, `string`)
		});
		case `number-constraint`: return new ValidationError(`Invalid number value '${o.text}' ${a}: ${describeNumberConstraintViolation(r.violation)}`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				arg: e,
				...argSourceDetails(t),
				...o.kind === `visible` ? { value: o.value } : {},
				expected: `number`,
				constraint: r.violation.kind,
				...`bound` in r.violation ? { bound: r.violation.bound } : {}
			},
			suggest: buildArgCoercionSuggest(e, t, `number`)
		});
		case `thrown`: {
			let n = thrownMessage(r.error);
			return new ValidationError(`Failed to parse ${suggestBySource(t, {
				stdin: `stdin`,
				env: (e) => `env ${e}`,
				config: (e) => `config ${e}`,
				prompt: `prompt`
			})} for argument <${e}> value '${o.text}': ${n}`, {
				code: `TYPE_MISMATCH`,
				details: {
					arg: e,
					...argSourceDetails(t),
					...o.kind === `visible` ? { value: o.value } : {},
					expected: `custom`
				},
				suggest: buildArgCoercionSuggest(e, t, `custom`)
			});
		}
	}
}
function argTypeCoercionError(e, t, n, r) {
	let i = `${argSourceLabel(t)} for argument <${e}>`, a = {
		arg: e,
		...argSourceDetails(t),
		...r.kind === `visible` ? { value: r.value } : {},
		expected: n
	};
	return n === `string` ? new ValidationError(`Invalid string value '${r.text}' ${i}`, {
		code: `TYPE_MISMATCH`,
		details: a,
		suggest: buildArgCoercionSuggest(e, t, `string`)
	}) : n === `number` ? new ValidationError(`Invalid number value '${r.text}' ${i}`, {
		code: `TYPE_MISMATCH`,
		details: a,
		suggest: buildArgCoercionSuggest(e, t, `number`)
	}) : new ValidationError(`Invalid boolean value '${r.text}' ${i}`, {
		code: `TYPE_MISMATCH`,
		details: a,
		suggest: argBooleanSuggest(e, t)
	});
}
function coerceArgValue(e, t, n, r) {
	let i = diagnosticSourceOf(t), a = argCardinality(r);
	return isCollection(a) ? coerceCollection(a, i, t.split, n, (t) => coerceArgElement(e, i, t, r), argCollectionErrors(e, i, r.sensitive), argAggregationErrors(e, r.sensitive)) : coerceArgElement(e, i, trimmedStdinValue(t, n, argValueSchema(r)), r);
}
function coerceArgElement(e, t, n, r) {
	let i = decodeValue(argValueSchema(r), n, valueInputOf(t));
	return i.ok ? {
		ok: !0,
		value: i.value
	} : {
		ok: !1,
		error: argValueCoercionError(e, t, n, i.failure, r.sensitive)
	};
}
function indexedEnvFaultError(e, t, n) {
	let r = e.kind === `flag` ? `flag --${e.name}` : `argument <${e.name}>`, i = e.kind === `flag` ? { flag: e.name } : { arg: e.name };
	switch (t.kind) {
		case `count`: {
			let e = diagnosticValue(n, t.raw);
			return new ValidationError(`Invalid indexed env count '${e.text}' from env ${t.countVar} for ${r}`, {
				code: `TYPE_MISMATCH`,
				details: {
					...i,
					source: `env`,
					envVar: t.countVar,
					...e.kind === `visible` ? { value: e.value } : {},
					expected: `count`
				},
				suggest: `Set ${t.countVar} to a non-negative integer without a sign or leading zeros`
			});
		}
		case `limit`: {
			let e = diagnosticValue(n, t.raw);
			return new ValidationError(`Indexed env count '${e.text}' from env ${t.countVar} for ${r} exceeds the limit of ${t.max}`, {
				code: `CONSTRAINT_VIOLATED`,
				details: {
					...i,
					source: `env`,
					envVar: t.countVar,
					...e.kind === `visible` ? { value: e.value } : {},
					constraint: `maxCount`,
					max: t.max
				},
				suggest: `Set ${t.countVar} to at most ${t.max}`
			});
		}
		case `member`: {
			let e = t.count === 1 ? `entry` : `entries`;
			return new ValidationError(`Env ${t.countVar} declares ${t.count} ${e} for ${r}, but ${t.envVar} is not set`, {
				code: `CONSTRAINT_VIOLATED`,
				details: {
					...i,
					source: `env`,
					envVar: t.envVar,
					countVar: t.countVar,
					count: t.count,
					index: t.index,
					...t.field === void 0 ? {} : { field: t.field },
					constraint: `indexedMember`
				},
				suggest: `Set ${t.envVar}, or set ${t.countVar} to ${t.index}`
			});
		}
	}
}
function coerceIndexedEntries(e, t, n, r) {
	if (!e) return r({
		kind: `env-indexed`,
		count: t.count,
		index: void 0,
		envVars: n.entries.flatMap((e) => e.envVars)
	}, n.entries.map((e) => e.raw));
	let i = [];
	for (let e of n.entries) {
		let n = r(t.fields === void 0 ? {
			kind: `env`,
			envVar: e.envVars[0] ?? t.count
		} : {
			kind: `env-indexed`,
			count: t.count,
			index: e.index,
			envVars: e.envVars
		}, e.raw);
		if (!n.ok) return n;
		i.push(n.value);
	}
	return {
		ok: !0,
		value: i
	};
}
function coerceIndexedFlagValue(e, t, n, r) {
	if (n.kind === `fault`) return {
		ok: !1,
		error: sensitivityError(r.sensitive, (t) => indexedEnvFaultError({
			kind: `flag`,
			name: e
		}, n.fault, t))
	};
	let i = flagValueSchema(r);
	return coerceIndexedEntries(flagCardinality(r).kind === `many`, t.indexed, n, (t, n) => coerceValueSchema(e, t, n, i, r.sensitive));
}
function coerceIndexedArgValue(e, t, n, r) {
	return n.kind === `fault` ? {
		ok: !1,
		error: indexedEnvFaultError({
			kind: `arg`,
			name: e
		}, n.fault, r.sensitive)
	} : coerceIndexedEntries(argCardinality(r).kind === `many`, t.indexed, n, (t, n) => coerceArgElement(e, t, n, r));
}
function finishCliFlagValue(e, t, n, r, i) {
	let a = flagCardinality(t);
	return isCollection(a) ? spliceCliCollection(a, n, r, i, (n) => coerceValueSchema(e, { kind: `stdin` }, n, flagValueSchema(t), t.sensitive), (n) => sensitivityError(t.sensitive, (t) => flagCollectionErrors(e, { kind: `stdin` }, t)(n)), (n, r) => sensitivityError(t.sensitive, (t) => flagAggregationErrors(e, t)(n, r))) : {
		kind: `value`,
		value: n,
		viaStdin: !1
	};
}
function finishCliArgValue(e, t, n, r, i) {
	let a = argCardinality(t);
	return isCollection(a) ? spliceCliCollection(a, n, r, i, (n) => coerceArgElement(e, { kind: `stdin` }, n, t), argCollectionErrors(e, { kind: `stdin` }, t.sensitive), argAggregationErrors(e, t.sensitive)) : {
		kind: `value`,
		value: n,
		viaStdin: !1
	};
}
const CLI_SOURCE = { kind: `cli` };
const STDIN_SOURCE = { kind: `stdin` };
function spliceCliCollection(e, t, n, r, i, a, o) {
	let s = liftOccurrences(e, t, r !== void 0 && stdinReadsOnDash(r)), c = readAggregated(s);
	if (c !== void 0) return {
		kind: `value`,
		value: c.value,
		viaStdin: !1
	};
	let l = [], u = 0, d = !1;
	for (let t of s) {
		if (t.kind !== `stdin`) {
			l.push({
				occurrence: t,
				source: CLI_SOURCE
			});
			continue;
		}
		if (u += 1, r === void 0 || typeof n != `string`) continue;
		let o = readStdinOccurrence(e, r.split, n, i, a);
		if (o.kind !== `value`) return o;
		d = !0;
		for (let e of o.occurrences) l.push({
			occurrence: e,
			source: STDIN_SOURCE
		});
	}
	if (u > 0 && typeof n != `string`) return u === s.length ? { kind: `absent` } : {
		kind: `error`,
		error: o({ kind: `dash-without-stdin` }, CLI_SOURCE)
	};
	if (e.kind === `many`) return {
		kind: `value`,
		value: l.map((e) => occurrenceValue(e.occurrence)),
		viaStdin: d
	};
	let f = [];
	for (let e of l) {
		if (e.occurrence.kind !== `entry`) return {
			kind: `error`,
			error: o({
				kind: `shape`,
				expected: `object`,
				raw: occurrenceValue(e.occurrence)
			}, e.source)
		};
		f.push(e);
	}
	let p = foldEntries(entryPairsOf(f.map((e) => e.occurrence)), e.duplicateKeys);
	return p.ok ? {
		kind: `value`,
		value: p.value,
		viaStdin: d
	} : {
		kind: `error`,
		error: o({
			kind: `duplicate-key`,
			key: p.duplicateKey
		}, f[p.at]?.source ?? CLI_SOURCE)
	};
}
function readStdinOccurrence(e, t, n, r, i) {
	let a = { kind: `stdin` };
	if (e.kind === `many`) {
		let e = readManyParts(a, n, t);
		if (!e.ok) return {
			kind: `error`,
			error: i(e.fault)
		};
		let o = [];
		for (let t of e.parts) {
			let e = r(t);
			if (!e.ok) return {
				kind: `error`,
				error: e.error
			};
			o.push({
				kind: `value`,
				value: e.value
			});
		}
		return {
			kind: `value`,
			occurrences: o
		};
	}
	let o = readEntryPairs(n, t);
	if (!o.ok) return {
		kind: `error`,
		error: i(o.fault)
	};
	let s = [];
	for (let [e, t] of o.pairs) {
		let n = r(t);
		if (!n.ok) return {
			kind: `error`,
			error: n.error
		};
		s.push({
			kind: `entry`,
			key: e,
			value: n.value
		});
	}
	return {
		kind: `value`,
		occurrences: s
	};
}
const ENV_ACCESS_HINT = Symbol.for(`@kjanat/dreamcli/env-access-hint`);
function envAccessHint(e, t) {
	let n = Reflect.get(e, ENV_ACCESS_HINT);
	if (typeof n != `function`) return;
	let r = n(t);
	return typeof r == `string` ? r : void 0;
}
function isRecord(e) {
	return typeof e == `object` && !!e && !Array.isArray(e);
}
function readStringProperty(e, t) {
	let n = Reflect.get(e, t);
	return typeof n == `string` ? n : void 0;
}
function describeIssueSource(e) {
	switch (readStringProperty(e, `source`)) {
		case `stdin`: return {
			kind: `stdin`,
			label: `stdin`
		};
		case `prompt`: return {
			kind: `prompt`,
			label: `prompt`
		};
		case `env`: {
			let t = readStringProperty(e, `envVar`);
			if (t !== void 0) return {
				kind: `env`,
				label: `env ${t}`
			};
			let n = readStringProperty(e, `countVar`);
			if (n === void 0) return;
			let r = Reflect.get(e, `index`);
			return {
				kind: `env`,
				label: typeof r == `number` ? `env ${n}[${r}]` : `env ${n}`
			};
		}
		case `config`: {
			let t = readStringProperty(e, `configPath`);
			return t === void 0 ? void 0 : {
				kind: `config`,
				label: `config ${t}`
			};
		}
		default: return;
	}
}
function summarizeValidationError(e) {
	let t = e.details;
	if (!isRecord(t)) return {
		code: e.code,
		inputKind: `input`,
		label: `input`,
		message: e.message
	};
	let n = readStringProperty(t, `flag`);
	if (n !== void 0) {
		let r = describeIssueSource(t);
		return {
			code: e.code,
			inputKind: `flag`,
			name: n,
			label: `flag --${n}`,
			message: e.message,
			...r === void 0 ? {} : {
				sourceKind: r.kind,
				sourceLabel: r.label
			}
		};
	}
	let r = readStringProperty(t, `arg`);
	if (r !== void 0) {
		let n = describeIssueSource(t);
		return {
			code: e.code,
			inputKind: `arg`,
			name: r,
			label: `argument <${r}>`,
			message: e.message,
			...n === void 0 ? {} : {
				sourceKind: n.kind,
				sourceLabel: n.label
			}
		};
	}
	return {
		code: e.code,
		inputKind: `input`,
		label: `input`,
		message: e.message
	};
}
function formatAggregateHeadline(e) {
	let t = e.filter((e) => e.inputKind === `flag`).length, n = e.filter((e) => e.inputKind === `arg`).length, r = e.length - t - n, i = [];
	return t > 0 && i.push(`${t} flag${t === 1 ? `` : `s`}`), n > 0 && i.push(`${n} arg${n === 1 ? `` : `s`}`), r > 0 && i.push(`${r} input${r === 1 ? `` : `s`}`), i.length === 0 ? `Multiple validation errors (${e.length})` : `Multiple validation errors (${i.join(`, `)})`;
}
function formatAggregateLine(e) {
	let t = e.sourceLabel === void 0 ? `` : ` [${e.sourceLabel}]`;
	return `${e.label}${t}: ${e.message}`;
}
function requiredEnvSuggestion(e, t) {
	let n = `envVar` in e ? e.envVar : e.indexed.count, r = `envVar` in e ? `set ${n}` : `set ${n} and its entries`, i = envAccessHint(t, n);
	return i === void 0 ? r : `${r} (${i})`;
}
function isNonEmpty(e) {
	return e.length > 0;
}
function isValidationErrorJson(e) {
	return !(typeof e != `object` || !e || !(`code` in e) || !(`message` in e) || !(`exitCode` in e) || typeof e.code != `string` || typeof e.message != `string` || typeof e.exitCode != `number` || `suggest` in e && e.suggest !== void 0 && typeof e.suggest != `string` || `details` in e && e.details !== void 0 && (e.details === null || typeof e.details != `object`));
}
function collectValidationErrors(e) {
	let t = e.details?.errors;
	if (!Array.isArray(t)) return [e];
	let n = [];
	for (let r of t) {
		if (!isValidationErrorJson(r)) return [e];
		n.push(new ValidationError(r.message, {
			code: r.code,
			exitCode: r.exitCode,
			...r.suggest === void 0 ? {} : { suggest: r.suggest },
			...r.details === void 0 ? {} : { details: r.details }
		}));
	}
	return n;
}
function throwAggregatedErrors(e) {
	if (e.length === 1) throw e[0];
	let t = e.map(summarizeValidationError), n = t.map(formatAggregateLine);
	throw new ValidationError(`${formatAggregateHeadline(t)}:
  - ${n.join(`
  - `)}`, {
		code: e[0].code,
		details: {
			errors: e.map((e) => e.toJSON()),
			count: e.length,
			issues: t
		},
		suggest: `Fix the listed validation errors and retry`
	});
}
function subjectLabel(e) {
	return e.kind === `flag` ? `flag --${e.name}` : `argument <${e.name}>`;
}
function subjectReference(e) {
	return e.kind === `flag` ? `--${e.name}` : `<${e.name}>`;
}
function subjectDetails(e) {
	return e.kind === `flag` ? { flag: e.name } : { arg: e.name };
}
async function validatePathChecks(e, t, n, r, i, a) {
	let o = subjectLabel(e), s = subjectReference(e), c = subjectDetails(e), l = diagnosticValue(a, t), u = {
		violation: void 0,
		createSkipped: !1
	}, d = (e, t = !1) => ({
		violation: e,
		createSkipped: t
	}), f;
	try {
		f = await r(t);
	} catch (e) {
		if (l.kind === `redacted`) return d(new ValidationError(`Failed to inspect path '${l.text}' for ${o}`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				...c,
				constraint: `stat`
			},
			suggest: `Provide an accessible path for ${s}`
		}));
		let t = e instanceof Error ? e.message : String(e);
		return d(new ValidationError(`Failed to inspect path '${l.text}' for ${o}: ${t}`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				...c,
				value: l.value,
				constraint: `stat`,
				cause: t
			},
			suggest: `Provide an accessible path for ${s}`,
			cause: e
		}));
	}
	if (f === null) {
		if (n.create && i !== void 0) try {
			return await i(t), u;
		} catch (e) {
			if (l.kind === `redacted`) return d(new ValidationError(`Failed to create directory '${l.text}' for ${o}`, {
				code: `CONSTRAINT_VIOLATED`,
				details: {
					...c,
					constraint: `create`
				},
				suggest: `Provide a creatable or existing directory path for ${s}`
			}));
			let t = e instanceof Error ? e.message : String(e);
			return d(new ValidationError(`Failed to create directory '${l.text}' for ${o}: ${t}`, {
				code: `CONSTRAINT_VIOLATED`,
				details: {
					...c,
					value: l.value,
					constraint: `create`,
					cause: t
				},
				suggest: `Provide a creatable or existing directory path for ${s}`,
				cause: e
			}));
		}
		let e = n.create;
		return n.mustExist ? d(new ValidationError(`Path '${l.text}' for ${o} does not exist`, {
			code: `CONSTRAINT_VIOLATED`,
			details: {
				...c,
				...l.kind === `visible` ? { value: l.value } : {},
				constraint: `mustExist`
			},
			suggest: `Provide an existing path for ${s}`
		}), e) : {
			violation: void 0,
			createSkipped: e
		};
	}
	return n.type !== void 0 && f !== n.type ? d(new ValidationError(`Path '${l.text}' for ${o} is a ${f}, expected a ${n.type}`, {
		code: `CONSTRAINT_VIOLATED`,
		details: {
			...c,
			...l.kind === `visible` ? { value: l.value } : {},
			constraint: `pathType`,
			expected: n.type
		},
		suggest: `Provide a ${n.type} path for ${s}`
	})) : u;
}
async function checkResolvedPath(e, t, n, r, i, a) {
	let o = pathValuesOf(t);
	if (o.length === 0) return;
	if (i.stat === void 0) {
		a.skipped.push({
			kind: e.kind,
			name: e.name,
			checks: n,
			missing: `stat`
		});
		return;
	}
	let s = !1;
	for (let t of o) {
		let o = await validatePathChecks(e, t, n, i.stat, i.mkdir, r);
		o.violation !== void 0 && a.errors.push(o.violation), s ||= o.createSkipped;
	}
	s && a.skipped.push({
		kind: e.kind,
		name: e.name,
		checks: n,
		missing: `mkdir`
	});
}
function describeSkippedPathCheck(e) {
	let t = subjectLabel(e);
	return e.missing === `stat` ? `${t}: no stat probe was supplied` : `${t}: no mkdir was supplied for create`;
}
function pathChecksSkippedError(e) {
	let t = `Pass stat (and mkdir for create) in run options to exercise the checks, or drop pathChecks: 'strict'`, n = { skipped: e.map((e) => ({
		kind: e.kind,
		name: e.name,
		missing: e.missing,
		checks: {
			mustExist: e.checks.mustExist,
			...e.checks.type === void 0 ? {} : { type: e.checks.type },
			create: e.checks.create
		}
	})) };
	if (e.length === 1) return new CLIError(`Filesystem checks were skipped for ${describeSkippedPathCheck(e[0])}`, {
		code: `PATH_CHECK_SKIPPED`,
		details: n,
		suggest: t
	});
	let r = e.map((e) => `  - ${describeSkippedPathCheck(e)}`);
	return new CLIError(`Filesystem checks were skipped for ${e.length} inputs:
${r.join(`
`)}`, {
		code: `PATH_CHECK_SKIPPED`,
		details: n,
		suggest: t
	});
}
function pathValuesOf(e) {
	return typeof e == `string` ? [e] : Array.isArray(e) ? e.filter((e) => typeof e == `string`) : typeof e == `object` && e ? Object.values(e).filter((e) => typeof e == `string`) : [];
}
function resolveConfigPath(e, t) {
	let n = t.split(`.`), r = e;
	for (let e of n) {
		if (typeof r != `object` || !r || !Object.hasOwn(r, e)) return;
		r = r[e];
	}
	return r;
}
const CANONICAL_COUNT = /^(?:0|[1-9][0-9]*)$/;
function readEnv(e, t, n) {
	let r = Object.hasOwn(e, t) ? e[t] : void 0;
	return r === `` && n === `missing` ? void 0 : r;
}
function readIndexedEnv(e, t, n) {
	let r = e.count, i = readEnv(t, r, n);
	if (i === void 0) return { kind: `absent` };
	if (!CANONICAL_COUNT.test(i)) return {
		kind: `fault`,
		fault: {
			kind: `count`,
			countVar: r,
			raw: i
		}
	};
	let a = Number(i);
	if (a > 1e4) return {
		kind: `fault`,
		fault: {
			kind: `limit`,
			countVar: r,
			raw: i,
			max: MAX_INDEXED_ENV_COUNT
		}
	};
	let o = indexedEnvMembers(e), s = [];
	for (let n = 0; n < a; n++) {
		let i = [], c = [];
		for (let [e, s] of o) {
			let o = expandEnvTemplate(s, n), l = readEnv(t, o);
			if (l === void 0) return {
				kind: `fault`,
				fault: {
					kind: `member`,
					countVar: r,
					count: a,
					index: n,
					field: e,
					envVar: o
				}
			};
			i.push(o), c.push([e, l]);
		}
		let l = e.fields === void 0 ? c[0]?.[1] ?? `` : Object.fromEntries(c);
		s.push({
			index: n,
			raw: l,
			envVars: i
		});
	}
	return {
		kind: `entries`,
		countVar: r,
		entries: s
	};
}
const ABSENT = { kind: `absent` };
async function runStages(e, t, n) {
	let r = stdinBindingOf(e);
	for (let i of e) {
		let e = await (i.stage === `prompt` ? promptStage(i, t, n) : runNonPromptStage(i, r, t, n));
		if (e.kind !== `absent`) return e;
	}
	return ABSENT;
}
function runEarlyStages(e, t, n) {
	let r = stdinBindingOf(e);
	for (let i of e) {
		if (i.stage === `prompt` || i.stage === "default") break;
		let e = runNonPromptStage(i, r, t, n);
		if (e.kind !== `absent`) return e;
	}
	return ABSENT;
}
function runNonPromptStage(e, t, n, r) {
	switch (e.stage) {
		case `cli`: return cliStage(t, n, r);
		case `stdin`: return stdinStage(e, n, r);
		case `env`: return envStage(e, n, r);
		case `config`: return configStage(e, n, r);
		case `default`: return {
			kind: `value`,
			value: e.defaultValue,
			provenance: { stage: `default` }
		};
	}
}
function cliStage(e, t, n) {
	if (t.cli.kind === `dash`) {
		let r = n.stdinData;
		return e === void 0 || typeof r != `string` ? ABSENT : coerced(t, e, r, {
			stage: `cli`,
			via: `stdin`,
			trigger: `dash`
		});
	}
	if (t.cli.kind === `value`) {
		let r = t.finishCli(t.cli.value, n.stdinData, e);
		return r.kind === `absent` ? ABSENT : r.kind === `error` ? {
			kind: `error`,
			error: r.error
		} : {
			kind: `value`,
			value: r.value,
			provenance: cliProvenance(r.viaStdin)
		};
	}
	return ABSENT;
}
function cliProvenance(e) {
	return e ? {
		stage: `cli`,
		via: `stdin`,
		trigger: `dash`
	} : { stage: `cli` };
}
function stdinStage(e, t, n) {
	if (!stdinReadsWhenMissing(e) || t.cli.kind !== `absent`) return ABSENT;
	let r = n.stdinData;
	return typeof r == `string` ? coerced(t, e, r, {
		stage: `stdin`,
		via: `stdin`,
		trigger: `fallback`
	}) : ABSENT;
}
function envStage(e, t, n) {
	if (`indexed` in e) {
		let r = readIndexedEnv(e.indexed, n.env, e.empty);
		if (r.kind === `absent`) return ABSENT;
		let i = t.coerceIndexed(e, r);
		if (!i.ok) return {
			kind: `error`,
			error: i.error
		};
		let a = r.kind === `entries` ? r.entries : [];
		return {
			kind: `value`,
			value: i.value,
			provenance: {
				stage: `env`,
				via: `indexed`,
				count: e.indexed.count,
				envVars: a.flatMap((e) => e.envVars)
			}
		};
	}
	let r = e.envVar, i = readEnv(n.env, r, e.empty);
	return i === void 0 ? ABSENT : coerced(t, e, i, {
		stage: `env`,
		envVar: r
	});
}
function configStage(e, t, n) {
	let r = e.configPath, i = resolveConfigPath(n.config, r);
	return i === void 0 ? ABSENT : coerced(t, e, i, {
		stage: `config`,
		configPath: r
	});
}
async function promptStage(e, t, n) {
	if (!n.canPrompt) return ABSENT;
	let r = await t.runPrompt(e);
	return r.ok ? {
		kind: `value`,
		value: r.value,
		provenance: { stage: `prompt` }
	} : r.error === void 0 ? ABSENT : {
		kind: `error`,
		error: r.error
	};
}
function coerced(e, t, n, r) {
	let i = e.coerce(t, n);
	return i.ok ? {
		kind: `value`,
		value: i.value,
		provenance: r
	} : {
		kind: `error`,
		error: i.error
	};
}
function readCliValue(e, t, n) {
	if (!e || t === void 0 || !n.some((e) => e.stage === `cli`)) return { kind: `absent` };
	let r = stdinBindingOf(n);
	return t === `-` && r !== void 0 && stdinReadsOnDash(r) ? { kind: `dash` } : {
		kind: `value`,
		value: t
	};
}
async function resolveFlags(e, t, n) {
	let r = {}, i = [], a = /* @__PURE__ */ new Set(), o = /* @__PURE__ */ new Map(), s = /* @__PURE__ */ new Map(), c = pendingFlagErrors(t), l = pendingFlagReads(t), u = /* @__PURE__ */ new Map(), d = !1, f = {
		env: n.env,
		config: n.config,
		stdinData: n.stdinData,
		canPrompt: n.prompter !== void 0
	};
	for (let [o, p] of Object.entries(e)) {
		if (c?.has(o)) continue;
		let e = sourceBindings(p, n.envPrefix);
		if (c?.size && flagValueSchema(p).codec.name === `custom`) {
			let i = !1, a;
			Object.defineProperty(r, o, {
				enumerable: !0,
				configurable: !0,
				get: () => {
					if (!i) {
						i = !0;
						try {
							let i = l?.get(o), s = i === void 0 ? t : { [o]: i() }, c = runEarlyStages(bindingsBeforePrompt(e), stageInput$1(o, p, s, e, n.prompter), f);
							c.kind === `value` && (a = c.value), c.kind === `absent` && delete r[o], c.kind === `error` && (d = !0);
						} catch {
							d = !0;
						}
					}
					return a;
				}
			}), u.set(o, () => r[o]);
			continue;
		}
		let m = await runStages(bindingsBeforePrompt(e), stageInput$1(o, p, t, e, n.prompter), f);
		m.kind === `error` && s.set(o, i.length), record(o, p, m, r, i, a, n);
	}
	let p;
	try {
		let e = u.size ? new Proxy(r, {
			ownKeys: (e) => {
				for (let e of u.values()) e();
				return Reflect.ownKeys(e);
			},
			has: (e, t) => (u.get(t)?.(), Reflect.has(e, t)),
			getOwnPropertyDescriptor: (e, t) => (u.get(t)?.(), Reflect.getOwnPropertyDescriptor(e, t))
		}) : r;
		p = n.interactive?.({ flags: e });
	} catch (e) {
		if (!c?.size) throw e;
		d = !0;
	}
	if (c !== void 0) for (let [t, n] of c) {
		let r = e[t];
		if (r === void 0) throw n;
		let i = effectivePromptConfig(t, r, p);
		throw d || r.sensitive || i?.kind === `password` || i?.sensitive === !0 ? redactFlagParseError(n) : n;
	}
	for (let [c, l] of Object.entries(e)) {
		let e = effectivePromptConfig(c, l, p), u = l.sensitive || e?.kind === `password` || e?.sensitive === !0, d = u ? {
			...l,
			sensitive: !0
		} : l;
		u && n.sensitiveInputs?.add(c), o.set(c, d);
		let m = s.get(c), h = m === void 0 ? void 0 : i[m];
		if (u && m !== void 0 && h !== void 0 && (i[m] = redactCoercionError(h)), Object.hasOwn(r, c) || a.has(c)) continue;
		let g = withPromptBinding(d, sourceBindings(d, n.envPrefix), e);
		if (record(c, d, await runStages(bindingsFromPrompt(g), stageInput$1(c, d, t, g, n.prompter), f), r, i, a, n), !(Object.hasOwn(r, c) || a.has(c))) {
			if (d.kind === `array` && d.presence !== `required`) r[c] = [], n.provenance[c] = { stage: `default` };
			else if (d.kind === `keyValue` && d.presence !== `required`) r[c] = {}, n.provenance[c] = { stage: `default` };
			else if (d.presence === `required`) {
				let e = {
					flag: c,
					kind: d.kind
				}, t = envBindingOf(sourceBindings(d, n.envPrefix));
				t !== void 0 && `envVar` in t && (e.envVar = t.envVar), t !== void 0 && `indexed` in t && (e.envIndexed = t.indexed), d.configPath !== void 0 && (e.configPath = d.configPath), i.push(new ValidationError(`Missing required flag --${c}`, {
					code: `REQUIRED_FLAG`,
					details: e,
					suggest: buildRequiredFlagSuggest(c, d, t, n.env)
				}));
			} else r[c] = void 0;
		}
	}
	for (let [t, a] of Object.entries(e)) {
		let e = o.get(t) ?? a, s = Object.hasOwn(r, t) ? r[t] : void 0, c = flagValueSchema(e).pathChecks;
		e.kind === `array` && e.unique && Array.isArray(s) && (r[t] = [...dedupe(s)]), c !== void 0 && await checkResolvedPath({
			kind: `flag`,
			name: t
		}, Object.hasOwn(r, t) ? r[t] : void 0, c, e.sensitive, {
			stat: n.stat,
			mkdir: n.mkdir
		}, {
			errors: i,
			skipped: n.skippedPathChecks
		});
	}
	return isNonEmpty(i) && throwAggregatedErrors(i), r;
}
function stageInput$1(e, t, n, r, i) {
	let a = Object.hasOwn(n, e);
	return {
		cli: readCliValue(a, a ? n[e] : void 0, r),
		coerce: (n, r) => coerceValue(e, n, r, t),
		coerceIndexed: (n, r) => coerceIndexedFlagValue(e, n, r, t),
		finishCli: (n, r, i) => finishCliFlagValue(e, t, n, r, i),
		runPrompt: async (n) => i === void 0 ? {
			ok: !1,
			error: void 0
		} : resolvePromptValueWithConfig(e, t, n, i)
	};
}
function record(e, t, n, r, i, a, o) {
	n.kind === `error` ? (i.push(n.error), a.add(e)) : n.kind !== `absent` && (t.deprecated !== void 0 && n.provenance.stage !== "default" && o.deprecations.push({
		kind: `flag`,
		name: e,
		message: t.deprecated
	}), r[e] = n.value, o.provenance[e] = n.provenance);
}
function effectivePromptConfig(e, t, n) {
	let r = n !== void 0 && Object.hasOwn(n, e) ? n[e] : void 0;
	if (r !== !1) return r == null || r === 0 || r === `` ? t.prompt : r;
}
const COMPATIBLE_PROMPT_KINDS = {
	boolean: [`confirm`],
	string: [
		`input`,
		`password`,
		`select`
	],
	number: [`input`],
	enum: [`select`, `input`],
	array: [`multiselect`],
	custom: [
		`input`,
		`password`,
		`select`,
		`confirm`,
		`multiselect`
	],
	count: [],
	keyValue: []
};
function promptCompatibilityError(e, t, n, r) {
	let i = {
		...e.details,
		promptKind: n,
		allowed: r
	}, a = `Prompt kind '${n}' is not compatible with ${t} ${e.singular} ${e.reference}.`, o = r[0];
	return o === void 0 ? new ValidationError(`${a} ${t} ${e.plural} are not promptable`, {
		code: `CONSTRAINT_VIOLATED`,
		details: i,
		suggest: `Remove the prompt config for ${e.reference}`
	}) : new ValidationError(`${a} Use '${o}' instead`, {
		code: `CONSTRAINT_VIOLATED`,
		details: i,
		suggest: `Change the prompt to { kind: '${o}' } for ${e.reference}`
	});
}
function validatePromptFlagCompatibility(e, t, n) {
	let r = COMPATIBLE_PROMPT_KINDS[t];
	if (!r.includes(n)) return promptCompatibilityError({
		reference: `--${e}`,
		singular: `flag`,
		plural: `flags`,
		details: {
			flag: e,
			flagKind: t
		}
	}, t, n, r);
}
async function resolvePromptValueWithConfig(e, t, n, r) {
	let i = {
		...n.prompt,
		sensitive: t.sensitive || n.prompt.sensitive === !0 || n.prompt.kind === `password`
	}, a = validatePromptFlagCompatibility(e, t.kind, i.kind);
	if (a !== void 0) return {
		ok: !1,
		error: a
	};
	let o = resolvePromptConfig(i, valueEnumValues(flagValueSchema(t))), s = await r.promptOne(o);
	if (!s.answered) {
		if (s.reason === `invalid`) throw new CLIError(`Too many invalid prompt answers`, {
			code: `PROMPT_INVALID`,
			exitCode: 2
		});
		if (i.kind === `password`) throw new PromptCancelledError();
		return {
			ok: !1,
			error: void 0
		};
	}
	return i.kind === `input` && i.default === void 0 && (i.empty ?? `skip`) === `skip` && typeof s.value == `string` && (i.trim === !1 ? s.value : s.value.trim()) === `` ? {
		ok: !1,
		error: void 0
	} : coerceValue(e, n, s.value, i.sensitive ? {
		...t,
		sensitive: !0
	} : t);
}
function buildRequiredFlagSuggest(e, t, n, r) {
	let i = [], a = t.kind !== `boolean` && t.kind !== `count`;
	acceptsArgv(t) && i.push(`Provide --${e}${a ? ` <value>` : ``}`);
	let o = t.stdin;
	if (o !== void 0 && i.push(acceptsArgv(t) ? o.when === `dash` ? `pass --${e} - to read stdin` : o.when === `missing` ? `pipe a value to stdin` : `pipe a value to stdin or pass --${e} -` : `Pipe a value to stdin`), n !== void 0 && i.push(requiredEnvSuggestion(n, r)), t.configPath !== void 0 && i.push(`add ${t.configPath} to config`), i.length <= 1) return i.join(``);
	let s = i.slice(0, -1), c = i.slice(-1).join(``);
	return i.length === 2 ? `${s.join(``)} or ${c}` : `${s.join(`, `)}, or ${c}`;
}
async function resolveArgs(e, t, n) {
	let r = {}, i = [], a = {
		env: n.env,
		config: n.config,
		stdinData: n.stdinData,
		canPrompt: n.prompter !== void 0
	};
	for (let { name: o, schema: s } of e) {
		let e = sourceBindings(s, n.envPrefix), c = envBindingOf(e), l = await runStages(e, stageInput(o, s, t, e, n.prompter), a);
		if (l.kind === `error`) {
			i.push(l.error);
			continue;
		}
		if (l.kind === `value`) {
			s.deprecated !== void 0 && l.provenance.stage !== "default" && n.deprecations.push({
				kind: `arg`,
				name: o,
				message: s.deprecated
			}), r[o] = l.value, n.provenance[o] = l.provenance;
			continue;
		}
		let u = argCardinality(s);
		if (u.kind === `many` || u.kind === `entries`) {
			if (s.presence === `required`) {
				i.push(new ValidationError(`Missing required argument <${o}>`, {
					code: `REQUIRED_ARG`,
					details: {
						arg: o,
						...s.variadic ? { variadic: !0 } : {}
					},
					suggest: buildRequiredArgSuggest(o, s, c, n.env, s.variadic)
				}));
				continue;
			}
			r[o] = u.kind === `many` ? [] : {}, n.provenance[o] = { stage: `default` };
		} else s.presence === `required` ? i.push(new ValidationError(`Missing required argument <${o}>`, {
			code: `REQUIRED_ARG`,
			details: { arg: o },
			suggest: buildRequiredArgSuggest(o, s, c, n.env)
		})) : r[o] = void 0;
	}
	for (let { name: t, schema: n } of e) {
		if (!n.unique) continue;
		let e = Object.hasOwn(r, t) ? r[t] : void 0;
		Array.isArray(e) && (r[t] = [...dedupe(e)]);
	}
	for (let { name: t, schema: a } of e) {
		let e = argValueSchema(a).pathChecks;
		e !== void 0 && await checkResolvedPath({
			kind: `arg`,
			name: t
		}, Object.hasOwn(r, t) ? r[t] : void 0, e, a.sensitive, {
			stat: n.stat,
			mkdir: n.mkdir
		}, {
			errors: i,
			skipped: n.skippedPathChecks
		});
	}
	return isNonEmpty(i) && throwAggregatedErrors(i), r;
}
function stageInput(e, t, n, r, i) {
	let a = Object.hasOwn(n, e), o = a ? n[e] : void 0;
	return {
		cli: argCollectedNothing(t, o) ? { kind: `absent` } : readCliValue(a, o, r),
		coerce: (n, r) => coerceArgValue(e, n, r, t),
		coerceIndexed: (n, r) => coerceIndexedArgValue(e, n, r, t),
		finishCli: (n, r, i) => finishCliArgValue(e, t, n, r, i),
		runPrompt: async (n) => i === void 0 ? {
			ok: !1,
			error: void 0
		} : resolveArgPromptValue(e, t, n, i)
	};
}
function argPromptCompatibility(e) {
	return argCardinality(e).kind === `many` ? {
		allowed: COMPATIBLE_PROMPT_KINDS.array,
		kindWord: `variadic ${e.kind}`
	} : {
		allowed: COMPATIBLE_PROMPT_KINDS[e.kind],
		kindWord: e.kind
	};
}
async function resolveArgPromptValue(e, t, n, r) {
	let i = {
		...n.prompt,
		sensitive: t.sensitive || n.prompt.sensitive === !0 || n.prompt.kind === `password`
	}, { allowed: a, kindWord: o } = argPromptCompatibility(t);
	if (!a.includes(i.kind)) return {
		ok: !1,
		error: promptCompatibilityError({
			reference: `<${e}>`,
			singular: `argument`,
			plural: `arguments`,
			details: {
				arg: e,
				argKind: t.kind
			}
		}, o, i.kind, a)
	};
	let s = resolvePromptConfig(i, valueEnumValues(argValueSchema(t))), c = await r.promptOne(s);
	if (!c.answered) {
		if (c.reason === `invalid`) throw new CLIError(`Too many invalid prompt answers`, {
			code: `PROMPT_INVALID`,
			exitCode: 2
		});
		if (i.kind === `password`) throw new PromptCancelledError();
		return {
			ok: !1,
			error: void 0
		};
	}
	return i.kind === `input` && i.default === void 0 && (i.empty ?? `skip`) === `skip` && typeof c.value == `string` && (i.trim === !1 ? c.value : c.value.trim()) === `` ? {
		ok: !1,
		error: void 0
	} : coerceArgValue(e, n, c.value, i.sensitive ? {
		...t,
		sensitive: !0
	} : t);
}
function buildRequiredArgSuggest(e, t, n, r, i) {
	let a = acceptsArgv(t) ? [i ? `Provide at least one value for <${e}>` : `Provide a value for <${e}>`] : [], o = t.stdin;
	return o !== void 0 && a.push(acceptsArgv(t) ? o.when === `dash` ? `pass '-' to read stdin` : o.when === `missing` ? `pipe a value to stdin` : `pipe a value to stdin or pass '-'` : `Pipe a value to stdin`), n !== void 0 && a.push(requiredEnvSuggestion(n, r)), t.configPath !== void 0 && a.push(`add ${t.configPath} to config`), a.length === 1 ? a.join(``) : a.length === 2 ? `${a[0]} or ${a[1]}` : `${a.slice(0, -1).join(`, `)}, or ${a[a.length - 1]}`;
}
function formatIssuePath(e, t) {
	if (!(t || e === void 0 || e.length === 0)) return e.map((e) => {
		let t = typeof e == `object` ? e.key : e;
		return typeof t == `number` ? String(t) : diagnosticValue(!1, t).text;
	}).join(`.`);
}
function issuesMessage(e, t, n) {
	return `${e} failed validation: ${t.map((e) => {
		let t = formatIssuePath(e.path, n);
		return t === void 0 ? e.message : `${t}: ${e.message}`;
	}).join(`; `)}`;
}
async function validateValue(e, t, n, r) {
	let i;
	try {
		i = await n[`~standard`].validate(t);
	} catch (n) {
		let i = n instanceof Error ? n.message : String(n), a = diagnosticValue(r, t);
		return {
			ok: !1,
			error: new ValidationError(`${e} validator threw: ${i}`, {
				code: `CONSTRAINT_VIOLATED`,
				...a.kind === `visible` ? { details: {
					value: a.value,
					cause: i
				} } : {},
				suggest: `Fix the validator for ${e}, or provide a value it can process`
			})
		};
	}
	if (i.issues !== void 0) {
		let n = diagnosticValue(r, t);
		return {
			ok: !1,
			error: new ValidationError(issuesMessage(e, i.issues, r), {
				code: `CONSTRAINT_VIOLATED`,
				details: {
					...n.kind === `visible` ? { value: n.value } : {},
					issues: i.issues.map((e) => e.message)
				},
				suggest: `Provide a value for ${e} that satisfies its validator`
			})
		};
	}
	return {
		ok: !0,
		value: i.value
	};
}
function resolvedValue(e, t) {
	return Object.hasOwn(e, t) ? e[t] : void 0;
}
async function applyStandardValidators(e, t, n, r) {
	let i = [], a = { ...t };
	for (let [n, o] of Object.entries(e.flags)) {
		let e = resolvedValue(t, n);
		if (e === void 0) continue;
		let s = await validateInput(`--${n}`, e, isCollection(flagCardinality(o)), flagValueSchema(o).standard, flagAggregateStandard(o), i, o.sensitive || r?.has(n) === !0);
		s.changed && (a[n] = s.value);
	}
	let o = { ...n };
	for (let t of e.args) {
		let e = resolvedValue(n, t.name);
		if (e === void 0) continue;
		let r = await validateInput(`<${t.name}>`, e, isCollection(argCardinality(t.schema)), argValueSchema(t.schema).standard, argAggregateStandard(t.schema), i, t.schema.sensitive);
		r.changed && (o[t.name] = r.value);
	}
	return {
		flags: a,
		args: o,
		errors: i
	};
}
async function validateInput(e, t, n, r, i, a, o) {
	let s = t, c = !1, l = a.length;
	if (r !== void 0) {
		let t = n ? await validateElements(e, s, r, a, o) : await validateOne(e, s, r, a, o);
		s = t.value, c ||= t.changed;
	}
	if (i !== void 0 && a.length === l) {
		let t = await validateValue(e, s, i, o);
		t.ok ? (s = t.value, c = !0) : a.push(t.error);
	}
	return {
		changed: c,
		value: s
	};
}
async function validateElements(e, t, n, r, i) {
	if (Array.isArray(t)) {
		let a = [];
		for (let [o, s] of t.entries()) {
			let t = await validateValue(`${e}[${o}]`, s, n, i);
			t.ok ? a.push(t.value) : (a.push(s), r.push(t.error));
		}
		return {
			changed: !0,
			value: a
		};
	}
	if (isPlainRecord(t)) {
		let a = /* @__PURE__ */ new Map();
		for (let [o, s] of Object.entries(t)) {
			let t = await validateValue(i ? e : `${e}.${diagnosticValue(!1, o).text}`, s, n, i);
			a.set(o, t.ok ? t.value : s), t.ok || r.push(t.error);
		}
		return {
			changed: !0,
			value: Object.fromEntries(a)
		};
	}
	return validateOne(e, t, n, r, i);
}
async function validateOne(e, t, n, r, i) {
	let a = await validateValue(e, t, n, i);
	return a.ok ? {
		changed: !0,
		value: a.value
	} : (r.push(a.error), {
		changed: !1,
		value: t
	});
}
function isPlainRecord(e) {
	if (typeof e != `object` || !e || Array.isArray(e)) return !1;
	let t = Object.getPrototypeOf(e);
	return t === Object.prototype || t === null;
}
const sensitiveFlagsByResult = /* @__PURE__ */ new WeakMap();
function resolvedSensitiveFlags(e) {
	return sensitiveFlagsByResult.get(e);
}
async function resolve(e, t, n) {
	let r = [], i = [], a = provenanceRecord(), o = provenanceRecord(), s = /* @__PURE__ */ new Set(), c = {
		env: n?.env ?? {},
		config: n?.config ?? {},
		stdinData: n?.stdinData,
		prompter: n?.prompter,
		deprecations: r,
		stat: n?.stat,
		mkdir: n?.mkdir,
		envPrefix: n?.envPrefix === void 0 ? void 0 : normalizeEnvPrefix(n.envPrefix),
		skippedPathChecks: i
	}, l = {}, u = {}, d = [];
	try {
		l = await resolveFlags(e.flags, t.flags, {
			...c,
			interactive: e.interactive,
			provenance: a,
			sensitiveInputs: s
		});
	} catch (e) {
		if (!isValidationError(e)) throw e;
		d.push(...collectValidationErrors(e));
	}
	try {
		u = await resolveArgs(e.args, t.args, {
			...c,
			provenance: o
		});
	} catch (e) {
		if (!isValidationError(e)) throw e;
		d.push(...collectValidationErrors(e));
	}
	let f = await applyStandardValidators(e, l, u, s);
	if (l = f.flags, u = f.args, d.push(...f.errors), n?.pathChecks === `strict` && isNonEmpty(i)) throw pathChecksSkippedError(i);
	isNonEmpty(d) && throwAggregatedErrors(d);
	let p = {
		flags: l,
		args: u,
		deprecations: r,
		skippedPathChecks: i,
		provenance: {
			flags: a,
			args: o
		}
	};
	return s.size > 0 && sensitiveFlagsByResult.set(p, s), p;
}
function provenanceRecord() {
	return Object.create(null);
}
function isSupplied(e, t, n) {
	let r = e.kind === `flag` ? `flags` : `args`, i = n.provenance[r];
	return !Object.hasOwn(i, e.name) || !wasExplicit(i[e.name]) ? !1 : e.kind !== `flag` || t.flags[e.name]?.kind !== `boolean` || n.flags[e.name] === !0;
}
function constraintError(e, t) {
	let n = e.inputs.filter(t), r = (t) => new CLIError(describeConstraint(e), {
		code: t,
		details: {
			constraint: e,
			supplied: n
		}
	});
	switch (e.kind) {
		case `conflicts`: return n.length === 2 ? r(`CONFLICTING_FLAGS`) : void 0;
		case `requires`: return n[0] === e.inputs[0] && n.length === 1 ? r(`MISSING_DEPENDENT_FLAG`) : void 0;
		case `exactlyOne`: return n.length === 1 ? void 0 : r(`EXACTLY_ONE_REQUIRED`);
		case `atMostOne`: return n.length > 1 ? r(`CONFLICTING_FLAGS`) : void 0;
		case `allOrNone`: return n.length !== 0 && n.length !== e.inputs.length ? r(`INCOMPLETE_INPUT_GROUP`) : void 0;
	}
}
function validationIssue(e, t, n, r) {
	let i = (e.path ?? []).map((e) => String(typeof e == `object` ? e.key : e)), a = t && i[0] === `sources` ? 1 : 0, o = t ? i[a] : `flags`, s = t ? a + 1 : 0, c = i[s];
	if (c === void 0 || o !== `flags` && o !== `args`) return {
		message: e.message,
		path: i
	};
	let l = o === `flags` ? r?.has(c) || n.flags[c]?.sensitive : n.args.find((e) => e.name === c)?.schema.sensitive;
	return {
		message: e.message,
		path: l ? i.slice(0, s + 1) : i,
		label: o === `flags` ? `--${c}` : `<${c}>`
	};
}
async function validateCommandInputs(e, t) {
	for (let n of e.constraints ?? []) {
		let r = constraintError(n, (n) => isSupplied(n, e, t));
		if (r !== void 0) throw r;
	}
	for (let n of e.validators ?? []) {
		let r = n.input === `resolved`, i = { ...t.flags }, a = r ? {
			flags: i,
			args: { ...t.args },
			sources: t.provenance
		} : i, o;
		try {
			o = (await n.schema[`~standard`].validate(a)).issues;
		} catch (e) {
			throw new CLIError(`Command validator threw`, {
				code: `COMMAND_VALIDATION_FAILED`,
				cause: e
			});
		}
		if (o === void 0) continue;
		let s = resolvedSensitiveFlags(t), c = o.map((t) => validationIssue(t, r, e, s));
		throw new CLIError(c.map(({ message: e, label: t }) => t === void 0 ? e : `${t}: ${e}`).join(`
`) || `Command inputs failed validation`, {
			code: `COMMAND_VALIDATION_FAILED`,
			details: { issues: c }
		});
	}
}
function resolveExecutionColor(e) {
	if (e.color !== void 0) return e.color;
	if (e.jsonMode) return !1;
	let t = e.env ?? {};
	return t.NO_COLOR ? !1 : t.FORCE_COLOR === void 0 ? e.isTTY ?? !1 : t.FORCE_COLOR !== `0`;
}
async function exitAfterFlush(e, t) {
	let n = t;
	try {
		await e.flush?.();
	} catch {
		n = t === 0 ? 1 : t;
	}
	return e.exit(n);
}
function detectRuntime(e) {
	let t = e ?? globalThis;
	return typeof t.Bun?.version == `string` ? `bun` : typeof t.Deno?.version?.deno == `string` ? `deno` : typeof t.process?.versions?.node == `string` ? `node` : `unknown`;
}
async function importConfigModule(e) {
	let { pathToFileURL: t } = await import(`node:url`);
	return (await import(
		/* @vite-ignore */
		t(e).href
)).default;
}
async function importFreshConfigModule(e, t = 3e4) {
	if (!Number.isInteger(t) || t < 1 || t > 0x7fffffff) throw RangeError(`Config worker timeoutMs must be an integer between 1 and 2147483647`);
	let n = await import(`node:worker_threads`), { pathToFileURL: r } = await import(`node:url`), i = { workerData: r(e).href };
	detectRuntime() === `deno` && (i.env = n.SHARE_ENV);
	let a = new n.Worker(new URL(`data:text/javascript,${encodeURIComponent(`
import { parentPort, workerData } from 'node:worker_threads';
const replyPort = await new Promise(resolve => parentPort.once('message', resolve));
try {
	const { default: config } = await import(workerData);
	if (config === null || typeof config !== 'object' ||
		![Object.prototype, null].includes(Object.getPrototypeOf(config))) {
		throw new TypeError('Config loader must return a plain object');
	}
	replyPort.postMessage({ ok: true, config });
} catch (error) {
	replyPort.postMessage({ ok: false, message: error instanceof Error ? error.message : String(error) });
} finally {
	replyPort.close();
}
`)}`), i), { port1: o, port2: s } = new n.MessageChannel(), c;
	try {
		return await new Promise((e, n) => {
			c = setTimeout(() => n(/* @__PURE__ */ Error(`Config worker timed out after ${t} ms`)), t), o.once(`message`, (t) => {
				if (t && typeof t == `object` && `ok` in t) {
					if (t.ok === !0 && `config` in t) return e(t.config);
					if (t.ok === !1 && `message` in t && typeof t.message == `string`) return n(Error(t.message));
				}
				n(/* @__PURE__ */ Error(`Invalid reply from config worker`));
			}), o.once(`messageerror`, n), a.once(`error`, n), a.once(`exit`, (e) => n(/* @__PURE__ */ Error(`Config worker exited before returning its export (code ${e})`))), a.postMessage(s, [s]);
		});
	} finally {
		clearTimeout(c), o.close(), s.close(), await a.terminate();
	}
}
function createInputReader(e, t) {
	let n = ``, r = !1, i = !1, a = !1, o = !1, s = async (t) => {
		for (; n === `` && !i;) {
			let a = await e();
			a === null ? i = !0 : (n = a, r = t);
		}
		return o && n !== `` && (n.startsWith(`
`) && (n = n.slice(1)), o = !1, n === `` && !i) ? s(t) : n !== ``;
	}, c = async (e) => {
		if (a) throw new CLIError(`An input read is already active`, { code: `PROMPT_BUSY` });
		a = !0;
		let i;
		try {
			e && (i = t?.(), r || (n = ``, o = !1));
			let a = ``;
			for (;;) {
				if (!await s(e)) return e || a === `` ? null : a;
				if (!e) {
					let e = n.indexOf(`
`);
					if (e !== -1) {
						let t = a + n.slice(0, e);
						return n = n.slice(e + 1), t.replace(/\r$/, ``);
					}
					a += n, n = ``;
					continue;
				}
				let t = String.fromCodePoint(n.codePointAt(0) ?? 0);
				switch (n = n.slice(t.length), t) {
					case `\r`: return o = !0, a;
					case `
`: return a;
					case ``: throw new PromptCancelledError(`interrupt`);
					case `\x1B`: throw new PromptCancelledError(`escape`);
					case ``:
					case ``: return null;
					case ``:
					case `\b`:
						a = Array.from(a).slice(0, -1).join(``);
						break;
					case ``:
						a = ``;
						break;
					case ``:
						a = a.replace(/\s*\S+\s*$/, ``);
						break;
					default: (t >= ` ` || t === `	`) && (a += t);
				}
			}
		} finally {
			try {
				i?.();
			} finally {
				a = !1;
			}
		}
	};
	return {
		readLine: () => c(!1),
		...t === void 0 ? {} : { readSecret: () => c(!0) }
	};
}
function resolveHomeDirectory(e, t) {
	return t ? e.USERPROFILE ? e.USERPROFILE : e.HOMEDRIVE && e.HOMEPATH ? e.HOMEDRIVE + e.HOMEPATH : e.HOME || `C:\\` : e.HOME || `/`;
}
function resolveConfigDirectory(e, t, n) {
	if (t) return e.APPDATA !== void 0 && e.APPDATA !== `` ? e.APPDATA : `${stripTrailing(n, [47, 92]) || n}\\AppData\\Roaming`;
	let r = stripTrailing(n, [47]);
	return e.XDG_CONFIG_HOME !== void 0 && e.XDG_CONFIG_HOME !== `` ? e.XDG_CONFIG_HOME : r.length === 0 ? `/.config` : `${r}/.config`;
}
function isDenoErrorNamed(e, t) {
	if (typeof e != `object` || !e || !(`name` in e)) return !1;
	let n = e;
	return typeof n.name == `string` && n.name === t;
}
function isDenoPermissionError(e) {
	return isDenoErrorNamed(e, `NotCapable`) || isDenoErrorNamed(e, `PermissionDenied`);
}
function envGranted(e, t) {
	let n = e.permissions?.querySync;
	if (n === void 0) return;
	let r = t === void 0 ? { name: `env` } : {
		name: `env`,
		variable: t
	};
	return n.call(e.permissions, r).state === `granted`;
}
function readGrantedEnv(e, t) {
	if (envGranted(e, t) !== !1) try {
		return e.env.get(t);
	} catch (e) {
		if (isDenoPermissionError(e)) return;
		throw e;
	}
}
function scopedDenoEnv(e) {
	let t = /* @__PURE__ */ new Map(), n = (n) => (t.has(n) || t.set(n, readGrantedEnv(e, n)), t.get(n)), r = (t) => envGranted(e, t) === !1 ? `Deno has not granted access to ${t}; run with --allow-env=${t}` : void 0;
	return new Proxy(Object.create(null), {
		get: (e, t) => typeof t == `string` ? n(t) : t === ENV_ACCESS_HINT ? r : void 0,
		has: (e, t) => typeof t == `string` && n(t) !== void 0,
		getOwnPropertyDescriptor: (e, t) => {
			if (typeof t != `string`) return;
			let r = n(t);
			return r === void 0 ? void 0 : {
				value: r,
				writable: !1,
				enumerable: !0,
				configurable: !0
			};
		},
		ownKeys: () => [],
		set: () => !1,
		defineProperty: () => !1,
		deleteProperty: () => !1
	});
}
function readDenoEnv(e) {
	if (envGranted(e) !== !1) try {
		return e.env.toObject();
	} catch (e) {
		if (!isDenoPermissionError(e)) throw e;
	}
	return scopedDenoEnv(e);
}
function safeCwd(e) {
	try {
		return e.cwd();
	} catch (e) {
		if (isDenoPermissionError(e)) return `/`;
		throw e;
	}
}
function createDenoAdapter(e) {
	let t = e ?? getDenoNamespace(), n = new TextEncoder(), r = [
		`deno`,
		`run`,
		...t.args
	], i = readDenoEnv(t), a = safeCwd(t), o = (e) => {
		t.stdout.writeSync(n.encode(e));
	}, s = (e) => {
		t.stderr.writeSync(n.encode(e));
	}, c = createDenoInput(t), l = async (e) => {
		try {
			return await t.readTextFile(e);
		} catch (e) {
			if (isDenoErrorNamed(e, `NotFound`) || isDenoPermissionError(e)) return null;
			throw e;
		}
	}, u = async (e) => {
		try {
			return (await t.stat(e)).isDirectory ? `directory` : `file`;
		} catch (e) {
			if (isDenoErrorNamed(e, `NotFound`)) return null;
			throw e;
		}
	}, d = resolveDenoHomedir(i, t.build.os === `windows`), f = resolveDenoConfigDir(i, d, t.build.os === `windows`), p = t.stdin.isTerminal();
	return {
		argv: r,
		env: i,
		cwd: a,
		stdout: o,
		stderr: s,
		stdin: c.readLine,
		...c.readSecret === void 0 ? {} : { readSecret: c.readSecret },
		readStdin: () => readDenoStdinAll(t, p),
		isTTY: t.stdout.isTerminal(),
		stdinIsTTY: p,
		getTerminalSize: () => readDenoTerminalSize(t),
		onTerminalResize: (e) => onDenoTerminalResize(t, e),
		exit: (e) => t.exit(e),
		readFile: l,
		configFileExists: async (e, t) => {
			try {
				return await u(e) === `file`;
			} catch (e) {
				if (!t && isDenoPermissionError(e)) return !1;
				throw e;
			}
		},
		importConfigModule,
		importFreshConfigModule,
		stat: u,
		mkdir: (e) => t.mkdir(e, { recursive: !0 }),
		homedir: d,
		configDir: f,
		userConfigDirs: t.build.os === `darwin` ? [f, `${d}/Library/Application Support`] : [f],
		systemConfigDirs: t.build.os === `windows` ? [] : [`/etc`]
	};
}
function normalizeTerminalSize$1(e, t) {
	if (e !== void 0 && t !== void 0 && Number.isFinite(e) && Number.isFinite(t) && !(e <= 0 || t <= 0)) return {
		columns: e,
		rows: t
	};
}
function readDenoTerminalSize(e) {
	if (e.stdout.isTerminal() && e.consoleSize !== void 0) try {
		let t = e.consoleSize();
		return normalizeTerminalSize$1(t.columns, t.rows);
	} catch {
		return;
	}
}
function onDenoTerminalResize(e, t) {
	if (e.stdout.isTerminal() && e.build.os !== `windows` && e.addSignalListener !== void 0 && e.removeSignalListener !== void 0) {
		try {
			e.addSignalListener(`SIGWINCH`, t);
		} catch {
			return;
		}
		return () => {
			e.removeSignalListener?.(`SIGWINCH`, t);
		};
	}
}
function getDenoNamespace() {
	return globalThis.Deno;
}
async function readDenoStdinAll(e, t) {
	if (t) return null;
	let n = e.stdin.readable.getReader(), r = new TextDecoder(), i = [];
	try {
		for (;;) {
			let { value: e, done: t } = await n.read();
			if (t) {
				i.push(r.decode());
				break;
			}
			i.push(r.decode(e, { stream: !0 }));
		}
	} finally {
		n.releaseLock();
	}
	return i.join(``);
}
function createDenoInput(e) {
	let t = new TextDecoder(), n = !1;
	return createInputReader(async () => {
		if (n) return null;
		let r = e.stdin.readable.getReader();
		try {
			let e = await r.read();
			return e.done ? (n = !0, t.decode() || null) : t.decode(e.value, { stream: !0 });
		} finally {
			r.releaseLock();
		}
	}, e.stdin.isTerminal() && e.stdin.setRaw !== void 0 ? () => (e.stdin.setRaw?.(!0), () => {
		e.stdin.setRaw?.(!1);
	}) : void 0);
}
function resolveDenoHomedir(e, t) {
	return resolveHomeDirectory(e, t);
}
function resolveDenoConfigDir(e, t, n) {
	return resolveConfigDirectory(e, n, t);
}
function getNodeProcess() {
	return globalThis.process;
}
function isNodeSystemError(e) {
	return typeof e != `object` || !e || !(`code` in e) ? !1 : typeof e.code == `string`;
}
function resolveHomedir(e, t) {
	return resolveHomeDirectory(e, t === `win32`);
}
function resolveConfigDir(e, t, n) {
	return resolveConfigDirectory(e, t === `win32`, n);
}
function createNodeAdapter(e) {
	let t = e ?? getNodeProcess(), n = 0, r = [], i = () => {
		if (n !== 0) return;
		let e = r;
		r = [];
		let i = outputFailure(t);
		for (let t of e) i === void 0 ? t.resolve() : t.reject(i.error);
	}, a = (e) => (t) => {
		n += 1;
		let r = !1, a = (t) => {
			r || (r = !0, t != null && recordStreamError(e, t), --n, i());
		};
		try {
			e.write(t, a);
		} catch (e) {
			throw a(), e;
		}
	};
	watchStreamErrors(t.stdout), watchStreamErrors(t.stderr);
	let o = a(t.stdout), s = a(t.stderr), c = () => new Promise((e, t) => {
		r.push({
			resolve: e,
			reject: t
		}), i();
	}), l = createNodeInput(t), u = async (e) => {
		let t = await import(`node:fs/promises`);
		try {
			return await t.readFile(e, `utf8`);
		} catch (e) {
			if (isNodeSystemError(e) && e.code === `ENOENT`) return null;
			throw e;
		}
	}, d = async (e) => {
		let t = await import(`node:fs/promises`);
		try {
			return (await t.stat(e)).isDirectory() ? `directory` : `file`;
		} catch (e) {
			if (isNodeSystemError(e) && (e.code === `ENOENT` || e.code === `ENOTDIR`)) return null;
			throw e;
		}
	}, f = async (e) => {
		await (await import(`node:fs/promises`)).mkdir(e, { recursive: !0 });
	}, p = resolveHomedir(t.env, t.platform), m = resolveConfigDir(t.env, t.platform, p), h = t.platform === `darwin` ? [m, `${p}/Library/Application Support`] : [m], g = t.platform === `win32` ? [] : [`/etc`], _ = t.stdin.isTTY === !0;
	return {
		argv: t.argv,
		env: t.env,
		cwd: t.cwd(),
		stdout: o,
		stderr: s,
		flush: c,
		stdin: l.readLine,
		...l.readSecret === void 0 ? {} : { readSecret: l.readSecret },
		readStdin: () => readNodeStdinAll(t, _),
		isTTY: t.stdout.isTTY === !0,
		stdinIsTTY: _,
		getTerminalSize: () => readNodeTerminalSize(t),
		onTerminalResize: (e) => onNodeTerminalResize(t, e),
		exit: (e) => t.exit(e),
		readFile: u,
		configFileExists: async (e) => await d(e) === `file`,
		importConfigModule,
		importFreshConfigModule,
		stat: d,
		mkdir: f,
		homedir: p,
		configDir: m,
		userConfigDirs: h,
		systemConfigDirs: g
	};
}
const streamStates = /* @__PURE__ */ new WeakMap();
function recordStreamError(e, t) {
	streamStates.get(e) === void 0 && streamStates.set(e, isNodeSystemError(t) && t.code === `EPIPE` ? { kind: `closed` } : {
		kind: `failed`,
		error: t
	});
}
function watchStreamErrors(e) {
	streamStates.has(e) || (streamStates.set(e, void 0), e.on?.(`error`, (t) => recordStreamError(e, t)));
}
function outputFailure(e) {
	for (let t of [e.stdout, e.stderr]) {
		let e = streamStates.get(t);
		if (e?.kind === `failed`) return e;
	}
}
function normalizeTerminalSize(e, t) {
	if (e !== void 0 && t !== void 0 && Number.isFinite(e) && Number.isFinite(t) && !(e <= 0 || t <= 0)) return {
		columns: e,
		rows: t
	};
}
function readNodeTerminalSize(e) {
	if (e.stdout.isTTY === !0) {
		try {
			let t = e.stdout.getWindowSize?.();
			if (t !== void 0) {
				let [e, n] = t, r = normalizeTerminalSize(e, n);
				if (r !== void 0) return r;
			}
		} catch {}
		return normalizeTerminalSize(e.stdout.columns, e.stdout.rows);
	}
}
function onNodeTerminalResize(e, t) {
	if (e.stdout.isTTY === !0 && e.stdout.on !== void 0) {
		if (e.stdout.off !== void 0) return e.stdout.on(`resize`, t), () => {
			e.stdout.off?.(`resize`, t);
		};
		if (e.stdout.removeListener !== void 0) return e.stdout.on(`resize`, t), () => {
			e.stdout.removeListener?.(`resize`, t);
		};
	}
}
async function readNodeStdinAll(e, t) {
	if (t) return null;
	let n = [], r = new TextDecoder();
	for await (let t of e.stdin) n.push(r.decode(t, { stream: !0 }));
	return n.push(r.decode()), n.join(``);
}
function createNodeInput(e) {
	let t, n = new TextDecoder(), r = !1;
	return createInputReader(async () => {
		if (r) return null;
		t ??= e.stdin[Symbol.asyncIterator]();
		let i = await t.next();
		return i.done ? (r = !0, n.decode() || null) : n.decode(i.value, { stream: !0 });
	}, e.stdin.isTTY === !0 && e.stdin.setRawMode !== void 0 ? () => {
		let t = e.stdin.isRaw === !0;
		return e.stdin.setRawMode?.(!0), () => {
			e.stdin.setRawMode?.(t);
		};
	} : void 0);
}
function isDenoNamespace(e) {
	if (typeof e != `object` || !e) return !1;
	let t = e;
	return Array.isArray(t.args) && typeof t.cwd == `function` && typeof t.exit == `function` && typeof t.readTextFile == `function` && typeof t.env?.get == `function` && typeof t.env.toObject == `function` && typeof t.stdout?.writeSync == `function` && typeof t.stdout.isTerminal == `function` && typeof t.stderr?.writeSync == `function` && typeof t.stdin?.isTerminal == `function` && typeof t.stdin?.readable?.getReader == `function`;
}
function getInjectedDenoNamespace(e) {
	let t = e.Deno;
	return isDenoNamespace(t) ? t : void 0;
}
function createAdapter(e) {
	let t = e ?? globalThis, n = detectRuntime(t);
	switch (n) {
		case `deno`: return createDenoAdapter(getInjectedDenoNamespace(t));
		case `bun`:
		case `node`:
		case `unknown`: return createNodeAdapter();
		default: return n;
	}
}
function commandRoutes(e) {
	return [e.name, ...e.aliases];
}
function assertNoSiblingRouteConflict(e, t, n, r) {
	let i = t.get(n);
	if (i !== void 0) {
		let t = i === r;
		throw new CLIError(t ? `Command '${r}' reuses route '${n}' under '${e}'` : `Duplicate command route '${n}' under '${e}' (${i} and ${r})`, {
			code: `DUPLICATE_COMMAND`,
			suggest: t ? `Remove route '${n}' from the aliases of '${r}'` : `Ensure sibling command names and aliases are unique`
		});
	}
	t.set(n, r);
}
function compileCommand(e) {
	let t = /* @__PURE__ */ new Map(), n = /* @__PURE__ */ new Map();
	for (let r of e._subcommands) {
		let i = commandRoutes(r.schema);
		for (let t of i) assertNoSiblingRouteConflict(e.schema.name, n, t, r.schema.name);
		let a = compileCommand(r);
		for (let e of i) t.set(e, a);
	}
	return {
		schema: e.schema,
		handler: e.handler,
		steps: e._executionSteps,
		subcommands: t
	};
}
function releaseTagUrl(e, t) {
	let n;
	try {
		n = new URL(e).hostname;
	} catch {
		return;
	}
	if (n === `github.com`) return `${e}/releases/tag/v${t}`;
	if (n === `gitlab.com`) return `${e}/-/releases/v${t}`;
}
function deriveHelpLinks(e, t, n) {
	if (e === void 0) return;
	if (t === void 0 || e.name !== void 0 && e.version !== void 0) return e;
	let r = packageRepositoryUrl(t);
	return {
		name: e.name ?? r ?? t.homepage,
		version: e.version ?? (r !== void 0 && n !== void 0 ? releaseTagUrl(r, n) : void 0)
	};
}
async function inspectCommand(e, t, n) {
	let r = commandHelpMode(e);
	if (r !== void 0) return {
		kind: `command-help`,
		path: n,
		schema: e.schema,
		mode: r
	};
	if (!e.command.handler) return {
		kind: `dispatch-error`,
		error: missingActionError(e.schema)
	};
	try {
		let r = await prepareCommandInputs(e);
		if (r.kind === `command-error`) return {
			...r,
			path: n
		};
		let i;
		return {
			kind: `match`,
			path: n,
			...r.resolved,
			meta: Object.freeze({ ...e.meta }),
			flags: Object.freeze({ ...r.resolved.flags }),
			args: Object.freeze({ ...r.resolved.args }),
			parse: r.parse,
			execute: () => i ??= Promise.resolve().then(() => executeCommand(e, r)).then((e) => buildRunResult(e, t))
		};
	} finally {
		e.out.stopActive();
	}
}
const RENAME = `Rename the flag`;
const STRIPPED = `The root strips that token before dispatch`;
function releaseRemedy(e, ...t) {
	return [
		RENAME,
		...t,
		`release the built-in with .builtins({ ${e}: 'off' }) before registering the command`
	].join(`, or `);
}
const BUILTIN_EFFECTS = {
	help: `A help request renders before flags are parsed`,
	json: STRIPPED,
	quiet: STRIPPED
};
const BUILTIN_REMEDIES = {
	help: releaseRemedy(`help`),
	json: releaseRemedy(`json`),
	quiet: releaseRemedy(`quiet`, `use out.status() for output that root --quiet suppresses`)
};
const VERSION_RESERVED = {
	rootSpelling: `--version`,
	effect: `The root intercepts that token before dispatch`,
	remedy: RENAME
};
function reservedTokens(e, t, n, r) {
	let i = /* @__PURE__ */ new Map();
	for (let e of BUILTIN_NAMES) {
		if (!builtinEnabled(t, e)) continue;
		let n = {
			rootSpelling: builtinSpelling(e),
			effect: BUILTIN_EFFECTS[e],
			remedy: BUILTIN_REMEDIES[e]
		};
		for (let t of builtinTokens(e)) i.set(t, n);
	}
	if (e !== void 0) {
		if (!/^[a-z]$/iu.test(r)) throw new CLIError(`Version alias must be one ASCII letter`, { code: `INVALID_SCHEMA` });
		if (i.has(r)) throw new CLIError(`Version alias -${r} conflicts with a built-in flag`, { code: `RESERVED_FLAG` });
		i.set(`version`, VERSION_RESERVED), i.set(r, VERSION_RESERVED);
	}
	return n && i.set(`no-config`, {
		rootSpelling: `--no-config`,
		effect: STRIPPED,
		remedy: RENAME
	}), i;
}
function spellingOf(e) {
	return e.length === 1 ? `-${e}` : `--${e}`;
}
function flagSpellings(e, t) {
	let n = [[e, `name`]];
	for (let e of getFlagAliasNames(t, { includeHidden: !0 })) n.push([e, `alias`]);
	let r = getFlagNegatedName(e, t);
	return r !== void 0 && n.push([r, `negation`]), n;
}
function findReservedCollision(e, t, n) {
	for (let [n, r] of Object.entries(e.flags)) if (acceptsArgv(r)) for (let [i, a] of flagSpellings(n, r)) {
		let r = t.get(i);
		if (r !== void 0) return {
			commandName: e.name,
			flagName: n,
			spelling: spellingOf(i),
			origin: a,
			reserved: r
		};
	}
	let r = t.get(`no-config`);
	if (r !== void 0 && n?.caseParity !== !1) {
		let t = buildFlagLookup(e.flags, n).get(`no-config`);
		if (t?.parity === !0) return {
			commandName: e.name,
			flagName: t.name,
			spelling: `--no-config`,
			origin: `parity`,
			reserved: r
		};
	}
	for (let r of e.commands) {
		let e = findReservedCollision(r, t, n);
		if (e !== void 0) return e;
	}
}
function subjectOf(e) {
	switch (e.origin) {
		case `name`: return `defines a '${e.spelling}' flag`;
		case `alias`: return `defines a '${e.spelling}' alias on flag '${e.flagName}'`;
		case `negation`: return `defines a '${e.spelling}' negated spelling on flag '${e.flagName}'`;
		case `parity`: return `accepts '${e.spelling}' as a case-parity spelling of flag '${e.flagName}'`;
	}
}
function reservedFlagError(e) {
	return new CLIError(`Command '${e.commandName}' ${subjectOf(e)}, which is reserved by the root '${e.reserved.rootSpelling}' flag. ${e.reserved.effect}, so the command can never receive it`, {
		code: `RESERVED_FLAG`,
		details: {
			command: e.commandName,
			flag: e.flagName
		},
		suggest: e.reserved.remedy
	});
}
function assertNoReservedFlagCollisions(e, t, n, r = !1, i, a = `V`) {
	let o = reservedTokens(e, n, r, a);
	for (let e of t) {
		if (e === void 0) continue;
		let t = findReservedCollision(e, o, i);
		if (t !== void 0) throw reservedFlagError(t);
	}
}
function formatRootHelp(e, t) {
	let n = t?.width ?? 80, r = t?.binName ?? e.name, i = t?.hyperlinks === !0, a = t?.inlineDefault ?? !0, o = t?.showDefaultInCommands ?? !1, s = resolveHelpTheme(t?.colors, t?.theme), c = resolveRootSurface(e), l = c.visibleDefaultCommand, u = !c.hasVisibleSubcommands && e.completionsFlag === void 0, d = a || u || t?.showAdvanced === !0 ? l : void 0, f = resolveSurfaceCommand(e, d), p = f !== void 0, m = [formatProgramHeader(e, i, s)];
	e.description !== void 0 && m.push(e.description);
	let h = c.hasVisibleSubcommands ? l === void 0 ? `<command>` : `[command]` : ``, g = s.sectionTitle(`Usage:`), _ = h.length > 0 ? `${g} ${s.usageBin(r)} ${s.placeholder(h)} ${s.placeholder(`[options]`)}` : `${g} ${s.usageBin(r)} ${s.placeholder(`[options]`)}`, v = [];
	p && f !== void 0 && (v = [...formatHelpSections(f, {
		...t,
		binName: r,
		isDefaultHelp: !0
	})]);
	let y = v.shift();
	p && y !== void 0 && d !== void 0 ? m.push(c.hasVisibleSubcommands ? mergeUsageSections(_, y, g) : y) : m.push(_);
	let b = l !== void 0 && (c.defaultRouted || o), x = b ? [...c.visibleSubcommands, l] : c.visibleSubcommands;
	x.length > 0 && m.push(formatRootCommandsSection(x, b ? l?.name : void 0, n, s)), p && f !== void 0 && (f.description !== void 0 && f.description === e.description && v[0] === f.description && v.shift(), m.push(...v));
	let S = formatGlobalOptionsSection(e, n, s);
	if (S.length > 0 && m.push(S), builtinEnabled(e.builtins, `help`) && (t?.footer ?? c.hasVisibleSubcommands)) {
		let e = c.hasVisibleSubcommands ? l === void 0 ? ` <command>` : ` [command]` : ``;
		m.push(`Run '${r}${e} --help' for more information.`);
	}
	return `${m.join(`

`)}
`;
}
function resolveSurfaceCommand(e, t) {
	if (e.completionsFlag === void 0) return t;
	let n = t ?? command(e.name).schema, r = {
		completions: completionsFlagSchema(e.completionsFlag.shells),
		...n.flags
	};
	return {
		...n,
		flags: r,
		flagDeclarationOrder: flagOrderOverride(r, [`completions`, ...declaredFlagNames(n)])
	};
}
function completionsFlagSchema(e) {
	return createFlagSchema(`enum`, {
		description: `Print a shell completion script and exit`,
		enumValues: e
	});
}
function formatRootCommandsSection(e, t, n, r) {
	let i = [r.sectionTitle(`Commands:`)], a = 0;
	for (let n of e) {
		let e = n.name === t ? 10 : 0, r = n.name.length + e;
		r > a && (a = r);
	}
	let o = 2 + a + 2;
	for (let a of e) {
		let e = padEnd(`  ${a.name === t ? `${r.command(a.name)}${r.annotation(` (default)`)}` : r.command(a.name)}`, o), s = a.description ?? ``;
		s.length === 0 ? i.push(e.trimEnd()) : i.push(`${e}${wrapText(s, n, o)}`);
	}
	return i.join(`
`);
}
function formatGlobalOptionsSection(e, t, n) {
	let r = [], i = (t) => {
		builtinEnabled(e.builtins, t) && r.push({
			left: n.flag(builtinFlagForms(t)),
			description: BUILTIN_SPECS[t].description
		});
	};
	for (let t of BUILTIN_NAMES) i(t), t === `help` && e.version !== void 0 && r.push({
		left: n.flag(`-${e.versionAlias ?? `V`}, --version`),
		description: `Print the version number and exit`
	});
	return e.configSettings !== void 0 && r.push({
		left: `${n.flag(`--config`)} ${n.placeholder(`<path>`)}`,
		description: `Load configuration from the given file`
	}), e.configSettings?.noConfigFlag === !0 && r.push({
		left: n.flag(`--no-config`),
		description: `Skip configuration file discovery`
	}), r.length === 0 ? `` : formatFlagEntriesBlock(n.sectionTitle(`Global options:`), r, t);
}
function mergeUsageSections(e, t, n) {
	let r = `${n} `, i = t.startsWith(r) ? t.slice(r.length) : t;
	return `${e}
${` `.repeat(7)}${i}`;
}
// node_modules/@kjanat/dreamcli/dist/rolldown-runtime-0adef0f9.mjs
var __defProp = Object.defineProperty;
var __exportAll = (e, t) => {
	let n = Object.setPrototypeOf({}, null);
	for (var r in e) __defProp(n, r, {
		get: e[r],
		enumerable: !0
	});
	return t & 1 || __defProp(n, Symbol.toStringTag, { value: `Module` }), t & 2 ? n : Object.preventExtensions(n);
};
// node_modules/@kjanat/dreamcli/dist/dynamic-5dce3cb2.mjs
function interceptsCandidate(e, t, n, r) {
	return !t.startsWith(`-`) || t === `-` ? !1 : matchRootToken(t, e.builtins).kind !== `unrelated` || builtinEnabled(e.builtins, `help`) && t.startsWith(`--help=`) && requestedHelpMode([t], r) !== void 0 || e.version !== void 0 && (t === `--version` || t === `-${e.versionAlias ?? `V`}`) || e.completionsFlag !== void 0 && (t === `--completions` || t.startsWith(`--completions=`)) ? !0 : e.configSettings !== void 0 && (e.configSettings.noConfigFlag === !0 && t === `--no-config` || n === void 0 && t.startsWith(`--config=`) && t !== `--config=`);
}
function completionPosition(e, t, n, r) {
	let i = e.configSettings === void 0 ? void 0 : extractConfigFlag(n, e.configSettings.noConfigFlag), o = readRootOutputFlags(i?.filteredArgv ?? n, e.builtins).argv, s = resolveRootSurface(e).visibleDefaultCommand, l = dispatch(o, buildRootCommandMap(e.defaultCommandRouted && t.defaultCommand !== void 0 ? [...t.commands, t.defaultCommand] : t.commands), [], buildFlagLookup(e.defaultCommand?.flags ?? {}, e.flagSettings), e.flagSettings);
	if (l.kind === `unknown` && (l.parentPath.length > 0 || s === void 0 || t.defaultCommand === void 0 || !canDelegateUnknownRootToDefault(t.defaultCommand, l.input) || l.input !== `` && findClosestCommand(l.input, l.candidates) !== void 0)) return;
	let u = l.kind === `unknown` ? s : l.command.schema;
	if (u === void 0) return;
	let d = l.kind === `unknown` ? [] : l.commandPath, f = l.kind === `unknown` ? o : l.remainingArgv, p = {
		...collectPropagatedFlags(d),
		...u.flags
	}, m = u.args.filter((e) => acceptsArgv(e.schema)), h = 0, g = !1, _, v = buildFlagLookup(p, e.flagSettings), y = u.constraints?.some(excludesOtherInputs) ? /* @__PURE__ */ new Map() : void 0, b = 0;
	for (let [t, n] of f.entries()) if (b > 0) b--;
	else if (!g && n === `--`) g = !0;
	else if (!g && n.startsWith(`-`) && n !== `-`) {
		if (BUILTIN_NAMES.some((t) => builtinEnabled(e.builtins, t) && (BUILTIN_SPECS[t].short.includes(n) || BUILTIN_SPECS[t].long.some((e) => n === e || n.startsWith(`${e}=`)))) || e.version !== void 0 && (n === `--version` || n === `-${e.versionAlias ?? `V`}`)) continue;
		let a = matchFlag(n, v);
		if (a === void 0 || a.entry.negated && a.inline !== void 0) return;
		let o = adjacentArgvValue(f, t), s = a.inline === void 0 && n.startsWith(`--`) && consumesSeparateBoolean(a.entry, o) ? o : void 0;
		if (y !== void 0) {
			if (!n.startsWith(`--`)) for (let e of n.slice(1)) {
				let t = v.get(e);
				if (t === void 0 || flagExpectsValue(t.schema)) break;
				recordActiveFlag(y, t, void 0);
			}
			recordActiveFlag(y, a.entry, a.inline ?? s);
		}
		if (n.startsWith(`--`) && a.entry.schema.variadic === !0) {
			if (b = variadicLongValueCount(f, t, v, a.inline !== void 0), t + b === f.length - 1 && r !== void 0 && variadicLongValueCount(f, t, v, a.inline !== void 0, r) > b) {
				let t = a.inline === void 0 && b === 0, n = a.entry.schema.allowHyphenValues === !0;
				_ = {
					entry: a.entry,
					accepts: (r) => acceptsVariadicValue(r, v, t, n) && (n || !interceptsCandidate(e, r, i?.configPath, u.helpTopics))
				};
				break;
			}
		} else a.inline === void 0 && (s === void 0 ? flagExpectsValue(a.entry.schema) && separateFlagValue(f, t + 1, a.entry.schema, r) !== void 0 && (t + 1 === f.length ? _ = {
			entry: a.entry,
			accepts: (e) => separateFlagValue(f, t + 1, a.entry.schema, e) !== void 0
		} : b = 1) : b = 1);
	} else {
		if (m[h] === void 0 && !m[m.length - 1]?.schema.variadic) return;
		h++;
	}
	return {
		command: u,
		path: d,
		result: l,
		flags: p,
		args: m,
		positional: h,
		afterSeparator: g,
		pending: _,
		lookup: v,
		activeFlags: y
	};
}
function recordActiveFlag(e, t, n) {
	let { name: r, schema: i, negated: a } = t;
	if (i.duplicates === `first` && e.has(r)) return;
	let o = !a;
	if (i.kind === `boolean` && n !== void 0) try {
		o = coerceFlagValue(r, n, i) === !0;
	} catch {
		return;
	}
	e.set(r, o);
}
function blockedFlagNames(e) {
	let t = /* @__PURE__ */ new Set();
	if (e.activeFlags === void 0 || e.afterSeparator) return t;
	let n = new Set(e.args.slice(0, e.positional).map(({ name: e }) => e));
	for (let r of e.command.constraints ?? []) {
		if (!excludesOtherInputs(r)) continue;
		let i = r.inputs.filter(({ kind: t, name: r }) => t === `flag` ? e.activeFlags?.get(r) === !0 : n.has(r));
		for (let e of r.inputs) e.kind === `flag` && i.some((t) => t !== e) && t.add(e.name);
	}
	return t;
}
function findCompletion(e, t, n) {
	let { args: r, path: i, result: a, positional: o, afterSeparator: s, pending: c, lookup: l } = e, u = t[t.length - 1] ?? ``, d = ``, f, p, m = [];
	if (c !== void 0) f = {
		kind: `flag`,
		name: c.entry.name
	}, p = c.entry.schema.completion;
	else if (!s && u.startsWith(`-`)) {
		let e = matchFlag(u, l);
		if (e?.inline === void 0 || e.entry.negated) return;
		f = {
			kind: `flag`,
			name: e.entry.name
		}, p = e.entry.schema.completion, d = u.slice(0, u.length - e.inline.length), u = e.inline;
	} else {
		let e = r[o] ?? (r[r.length - 1]?.schema.variadic ? r[r.length - 1] : void 0);
		if (e === void 0) return;
		o === 0 && !s && (m = (a.kind === `unknown` ? a.candidates : [...new Set(a.command.subcommands.values())]).filter((e) => !e.schema.hidden).flatMap((e) => [e.schema.name, ...e.schema.aliases])), f = {
			kind: `arg`,
			name: e.name
		}, p = e.schema.completion;
	}
	if (p !== void 0) return {
		handler: p,
		tokenPrefix: d,
		commandCandidates: m,
		context: {
			prefix: u,
			commandPath: i.map((e) => e.name),
			input: f,
			argv: t,
			env: n
		}
	};
}
function matchFlag(e, t) {
	if (e.startsWith(`--`)) {
		let n = e.indexOf(`=`), r = t.get(e.slice(2, n < 0 ? void 0 : n));
		return r === void 0 ? void 0 : {
			entry: r,
			inline: n < 0 ? void 0 : e.slice(n + 1)
		};
	}
	for (let n = 1; n < e.length; n++) {
		let r = t.get(e[n] ?? ``);
		if (r === void 0) return;
		if (flagExpectsValue(r.schema) || n === e.length - 1) return {
			entry: r,
			inline: n === e.length - 1 ? void 0 : e.slice(n + 1)
		};
	}
}
async function completeValues(e, t, n, r, i) {
	if (e.configSettings?.noConfigFlag === !0 && extractConfigFlag(n, !0).error !== void 0) return {
		exitCode: 0,
		candidates: []
	};
	let a = n.length === 0 ? void 0 : completionPosition(e, t, sliceArgvHead(n, n.length - 1), n.at(-1));
	if (a === void 0) return {
		exitCode: 1,
		candidates: []
	};
	let o = findCompletion(a, n, r);
	if (o === void 0) {
		let t = n[n.length - 1] ?? ``, r = blockedFlagNames(a);
		if (i !== `all` || a.afterSeparator || r.size === 0 || a.pending !== void 0 || t !== `` && !t.startsWith(`-`) || t.includes(`=`)) return {
			exitCode: 1,
			candidates: []
		};
		let o = Object.entries(a.flags).flatMap(([e, t]) => {
			if (!acceptsArgv(t)) return [];
			let n = getVisibleNegatedName(e, t);
			return [...r.has(e) ? [] : [`--${e}`, ...getFlagAliasNames(t).map((e) => e.length === 1 ? `-${e}` : `--${e}`)], ...n === void 0 ? [] : [`--${n}`]];
		}), s = a.result.kind === `unknown` ? a.result.candidates : [...new Set(a.result.command.subcommands.values())], c = a.positional === 0 ? s.filter((e) => !e.schema.hidden).flatMap(({ schema: e }) => [e.name, ...e.aliases]) : [], l = a.result.kind === `unknown` ? [...builtinEnabled(e.builtins, `help`) ? [`--help`] : [], ...e.version === void 0 ? [] : [`--version`, ...e.versionAlias === void 0 ? [] : [`-${e.versionAlias}`]]] : [];
		return {
			exitCode: 0,
			candidates: [.../* @__PURE__ */ new Set([
				...c,
				...l,
				...o
			])].filter((e) => !/\p{Cc}/u.test(e) && e.startsWith(t))
		};
	}
	try {
		let e = await o.handler(o.context);
		return {
			exitCode: 0,
			candidates: [.../* @__PURE__ */ new Set([...o.commandCandidates, ...e])].filter((e) => typeof e == `string` && e.length > 0 && !/\p{Cc}/u.test(e) && e.startsWith(o.context.prefix) && (a.pending?.accepts(e) ?? !0)).map((e) => i === `value-only` ? e : o.tokenPrefix + e)
		};
	} catch {
		return {
			exitCode: 0,
			candidates: o.commandCandidates.filter((e) => e.startsWith(o.context.prefix) && (a.pending?.accepts(e) ?? !0))
		};
	}
}
async function completeRequest(e, t, n, r) {
	let i = n[1] === `--` && [
		`--blocked-flags`,
		`--value-only`,
		`--values`
	].includes(n[0] ?? ``), a = invocationArgv(n.slice(i ? 2 : +(n[0] === `--`)), t, e, void 0, e.configSettings !== void 0);
	if (i && n[0] === `--blocked-flags`) {
		let n = completionPosition(e, t, a);
		return {
			exitCode: 0,
			candidates: n === void 0 ? [] : [...blockedFlagNames(n)]
		};
	}
	return completeValues(e, t, a, r, i && n[0] === `--values` ? `values` : i ? `value-only` : `all`);
}
// node_modules/@kjanat/dreamcli/dist/version.mjs
const DREAMCLI_VERSION = `5.9.0`;
const DREAMCLI_REVISION = `994b45f`;
// node_modules/@kjanat/dreamcli/dist/completion-9cb5cda2.mjs
function versionTag() {
	let e = ` (${DREAMCLI_REVISION})`;
	return `@kjanat/dreamcli v${DREAMCLI_VERSION}${e}`;
}
function programTag(e) {
	return e.version === void 0 ? e.name : `${e.name} v${e.version}`;
}
function completionInvocation(e) {
	return `${e.name} ${e.completionsFlag === void 0 ? `completions` : `--completions`}`;
}
function resolveRootCompletionSurface(e, t = `subcommands`) {
	let n = resolveRootSurface(e), r = createRootFlags(builtinEnabled(e.builtins, `help`), e.version !== void 0, e.versionAlias), i = n.visibleDefaultCommand?.flags ?? {}, a = t === `surface` ? n.hasVisibleDefault : n.hasVisibleDefault && !n.hasVisibleSubcommands, o = n.visibleDefaultCommand, s = o !== void 0 && n.visibleCommands.some((e) => e.name === o.name);
	return {
		visibleCommands: n.defaultRouted && o !== void 0 && !s ? [o, ...n.visibleCommands] : n.defaultRouted ? n.visibleCommands : n.visibleSubcommands,
		visibleDefaultCommand: n.visibleDefaultCommand,
		rootFlags: r,
		defaultFlags: i,
		includeDefaultFlags: a
	};
}
function createRootFlags(e, t, n) {
	return {
		...e ? { help: createSyntheticRootFlag(`Show help text`) } : {},
		...t ? { version: createFlagSchema(`boolean`, {
			description: `Show version`,
			aliases: n === void 0 ? [] : [n]
		}) } : {}
	};
}
function createSyntheticRootFlag(e) {
	return createFlagSchema(`boolean`, { description: e });
}
function walkCommandTree(e, t = []) {
	let n = [];
	for (let r of e) {
		if (r.hidden) continue;
		let e = [...t, r], i = collectPropagatedFlags(e), a = {
			...i,
			...r.flags
		}, o = r.commands.filter((e) => !e.hidden);
		n.push({
			path: e.map((e) => e.name),
			schema: r,
			propagatedFlags: i,
			mergedFlags: a,
			children: o
		}), o.length > 0 && n.push(...walkCommandTree(o, e));
	}
	return n;
}
function sanitizeShellIdentifier(e) {
	let t = e.replace(/[^a-zA-Z0-9_]/g, `_`);
	if (t === e) return t;
	let n = 0x811c9dc5;
	for (let t = 0; t < e.length; t += 1) n ^= e.charCodeAt(t), n = Math.imul(n, 16777619);
	return `${t}_${(n >>> 0).toString(16).padStart(8, `0`)}`;
}
function quoteShellArg(e) {
	return /^[a-zA-Z0-9_\-.]+$/.test(e) ? e : `'${e.replace(/'/g, `'\\''`)}'`;
}
function staticFlagCandidates(e) {
	return e.completionValues === void 0 ? e.kind === `keyValue` ? void 0 : valueEnumValues(flagValueSchema(e)) : [...new Set(e.completionValues)].filter((e) => e.length > 0 && !/\p{Cc}/u.test(e));
}
function hasDynamicCompletion(e) {
	let t = (e) => e.constraints?.some(excludesOtherInputs) || Object.values(e.flags).some((e) => acceptsArgv(e) && e.completion !== void 0) || e.args.some((e) => acceptsArgv(e.schema) && e.schema.completion !== void 0) || e.commands.some(t);
	return e.commands.some(t) || e.defaultCommand !== void 0 && t(e.defaultCommand);
}
function hasCompletionConflicts(e) {
	let t = (e) => (e.constraints?.some(excludesOtherInputs) ?? !1) || e.commands.some(t);
	return e.commands.some(t) || e.defaultCommand !== void 0 && t(e.defaultCommand);
}
function separateBooleanForms(e, t) {
	return [...buildFlagLookup(e, t)].flatMap(([e, t]) => !t.negated && t.schema.separateValue === !0 ? [`--${e}`] : []);
}
function generateBashCompletion(e, t) {
	let n = `_${sanitizeShellIdentifier(t?.functionPrefix ?? e.name)}_completions`, r = resolveRootCompletionSurface(e, t?.rootMode), i = r.visibleCommands, a = walkCommandTree(i), o = {
		...r.rootFlags,
		...r.includeDefaultFlags ? r.defaultFlags : {}
	}, s = r.defaultFlags, c = builtinEnabled(e.builtins, `help`), l = e.configSettings, u = [`json`, `quiet`].filter((t) => builtinEnabled(e.builtins, t)).flatMap((e) => {
		let { long: t, short: n } = BUILTIN_SPECS[e];
		return [...n.map(escapeBashCasePatternValue), ...t.flatMap((e) => {
			let t = escapeBashCasePatternValue(e);
			return [t, `${t}=*`];
		})];
	}), d = l !== void 0 || u.length > 0, f = [
		...u,
		...l?.noConfigFlag === !0 ? [`--no-config`] : [],
		...e.version === void 0 ? [] : [`--version`, escapeBashCasePatternValue(`-${e.versionAlias ?? `V`}`)],
		...e.completionsFlag === void 0 ? [] : [`--completions`, `--completions=*`]
	], p = a.some(({ mergedFlags: e }) => Object.values(e).some((e) => e.allowHyphenValues)), m = d && Object.values(s).some((e) => e.allowHyphenValues), h = hasDynamicCompletion(e), g = [];
	if (g.push(`#!/usr/bin/env bash
# Bash completion for ${programTag(e)}
# Generated by ${versionTag()}
#
# Usage:  source <(${completionInvocation(e)} bash)
#
# Install permanently:
#   ${completionInvocation(e)} bash > /etc/bash_completion.d/${e.name}    # Linux
#   ${completionInvocation(e)} bash > $(brew --prefix)/etc/bash_completion.d/${e.name}  # macOS
#
# Requires: bash-completion (provides _init_completion)
`), emitBashReadlineHelpers(g, n), g.push(`${n}() {
	local cur prev words cword
	_init_completion -n =:/, || return
	COMPREPLY=()
	local readline_prefix="" readline_quote="" unquoted quote word
	if [[ $# -ge 2 && "$cur" == *"$2" ]]; then
		readline_prefix="\${cur%"$2"}"
	fi
	${n}_unquote "$readline_prefix"
	readline_prefix="$unquoted" readline_quote="$quote"
	local -a argv=()
	for word in "\${words[@]:1:cword-1}" "$cur"; do
		${n}_unquote "$word"
		argv+=("$unquoted")
	done
	cur="$unquoted"`), h && (g.push(`	local dynamic candidate`), g.push(`	if dynamic=$(command ${quoteShellArg(e.name)} __complete -- "\${argv[@]}" 2>/dev/null); then`), g.push(`		while IFS= read -r candidate; do`), g.push(`			[[ -n "$candidate" ]] || continue`), g.push(`			${n}_reply "$candidate"`), g.push(`		done <<< "$dynamic"`), g.push(`		return`), g.push(`	fi`)), g.push(``), emitBashOptionScan(g, n, a.length > 0, p, m, d, l), i.length > 0) {
		g.push(`	# Complete flags and subcommands for the active path`), g.push(`	case "$subcmd_path" in`);
		for (let e of a) {
			let t = e.path.join(` `), r = e.mergedFlags, i = collectFlagWords(r), a = dedupeWords(e.children.flatMap((e) => [e.name, ...e.aliases])).map(escapeForSingleQuote).join(` `), o = i.split(` `).filter(Boolean).map(escapeForSingleQuote).join(` `), s = a.length > 0 ? `${a} ${o}` : o;
			g.push(`		${quoteShellCasePattern(t)})`), emitBashValueCompletions(g, n, r, `			`, c ? e.schema.helpTopics : void 0), g.push(`			COMPREPLY=($(compgen -W '${s.trim()}' -- "$cur"))`), g.push(`			return`), g.push(`			;;`);
		}
		g.push(`		*)`), g.push(`			;;`), g.push(`	esac`), g.push(``);
	}
	emitBashValueCompletions(g, n, o, `	`, c ? r.visibleDefaultCommand?.helpTopics : void 0);
	let _ = dedupeWords([...i.flatMap((e) => [e.name, ...e.aliases]), ...collectFlagWords(o).split(` `).filter(Boolean)]).map(escapeForSingleQuote).join(` `);
	return g.push(`	COMPREPLY=($(compgen -W '${_}' -- "$cur"))`), g.push(`}`), g.push(``), emitBashOptionHelpers(g, n, s, a, e.flagSettings, l, f), d && emitBashPreflightFilter(g, n, l, u), a.length > 0 && emitBashPathDetection(g, n, i, a, d), (p || m) && emitBashMarkOperands(g, n), p && emitBashHyphenRouting(g, n), g.push(`complete -F ${n} ${quoteShellArg(e.name)}`), g.push(``), g.join(`
`);
}
function emitBashReadlineHelpers(e, t) {
	e.push(`${t}_unquote() {
	local text="$1" char escaped=0 i
	unquoted="" quote=""
	for ((i = 0; i < \${#text}; i++)); do
		char="\${text:i:1}"
		if ((escaped)); then
			[[ "$quote" == '"' && "$char" != [\\\\\\"\\$\\\`] ]] && unquoted+='\\'
			unquoted+="$char"; escaped=0
		elif [[ "$char" == '\\' && "$quote" != "'" ]]; then
			escaped=1
		elif [[ -n "$quote" ]]; then
			if [[ "$char" == "$quote" ]]; then quote=""; else unquoted+="$char"; fi
		elif [[ "$char" == "'" || "$char" == '"' ]]; then
			quote="$char"
		else
			unquoted+="$char"
		fi
	done
	((escaped)) && unquoted+='\\'
	return 0
}

${t}_reply() {
	local candidate="\${1#"$readline_prefix"}" quoted char i
	compopt -o noquote 2>/dev/null || :
	if [[ -z "$readline_quote" ]]; then
		printf -v candidate %q "$candidate"
	else
		quoted="$readline_quote"
		for ((i = 0; i < \${#candidate}; i++)); do
			char="\${candidate:i:1}"
			if [[ "$readline_quote" == '"' && "$char" == ! ]]; then quoted+='"\\!"'; continue; fi
			if [[ "$readline_quote" == '"' && "$char" == [\\\\\\"\\$\\\`] ]]; then quoted+='\\'; fi
			if [[ "$readline_quote" == "'" && "$char" == "'" ]]; then quoted+="'\\\\''"; else quoted+="$char"; fi
		done
		candidate="$quoted"
	fi
	COMPREPLY+=("$candidate")
}
`);
}
function emitBashOptionScan(e, t, n, r, i, a, o) {
	e.push(`	local subcmd_path="" cursor_index=$((cword - 1))
	local -a removed_words=() hyphen_operands=()
	local i token option_spelling option_kind option_prefix option_allows_hyphen
	local value_flag="" value_kind="" value_prefix="" value_allows_hyphen=0 first_variadic=0
	for ((i = 0; i < cursor_index; i++)); do
		[[ "\${argv[i]}" == -- ]] && return 0
	done`), o !== void 0 && e.push(`	local config_seen=0 no_config_seen=0`), n && e.push(`	local resolved_path`), r && e.push(`	if ! ${t}_find_operand_route "" 0; then`);
	let s = r ? `		` : `	`;
	i ? e.push(`${s}${t}_mark_operands "" || :`) : r && e.push(`${s}hyphen_operands=()`), n ? (e.push(`${s}${t}_route`), i && e.push(`${s}if [[ -n "$resolved_path" ]]; then
${s}	hyphen_operands=()
${s}	${t}_route
${s}fi`)) : a && e.push(`	${t}_filter_preflight`), r && e.push(`	fi`), n && e.push(`	subcmd_path="$resolved_path"`), a && (e.push("	[[ -n \"${removed_words[cursor_index]-}\" ]] && return 0"), o?.noConfigFlag === !0 && e.push(`	((config_seen && no_config_seen)) && return 0`)), e.push(`
	for ((i = 0; i <= cursor_index; i++)); do
		if [[ -n "\${removed_words[i]-}" ]]; then
			[[ "$value_kind" == value ]] || value_kind=""
			value_allows_hyphen=0
			continue
		fi
		token="\${argv[i]}"
		if ((i == cursor_index)) && [[ "$value_kind" == boolean && "$token" != -* ]]; then break; fi
		if [[ -n "$value_kind" ]] && ${t}_owns_operand "$token"; then
			((i == cursor_index)) && break
			first_variadic=0
			[[ "$value_kind" != variadic ]] && value_kind=""
			continue
		fi
		value_kind=""
		if ((i == cursor_index)); then
			if ${t}_option "$token" && [[ -n "$option_prefix" ]]; then
				value_flag="$option_spelling" value_kind="$option_kind" value_prefix="$option_prefix"
			fi
			break
		fi
		${t}_option "$token" && ${t}_start_operand
	done`), e.push(``);
}
function emitBashOptionHelpers(e, t, n, r, i, a, o) {
	e.push(`${t}_flag() {
	option_allows_hyphen=0
	case "$subcmd_path" in`);
	for (let { path: t, mergedFlags: a } of [{
		path: [],
		mergedFlags: n
	}, ...r]) {
		let n = buildFlagLookup(a, i);
		if (n.size !== 0) {
			e.push(`		${quoteShellCasePattern(t.join(` `))})`), e.push(`			case "$1" in`);
			for (let [t, r] of n) {
				let n = escapeBashCasePatternValue(`--${t}`), i = escapeBashCasePatternValue(`-${t}`), a = flagExpectsValue(r.schema), o = a ? r.schema.variadic ? `variadic` : `value` : !r.negated && r.schema.separateValue ? `boolean` : `switch`, s = a ? `value` : `switch`, c = quoteShellArg(r.negated ? `` : `--${r.name}`), l = r.schema.allowHyphenValues ? ` option_allows_hyphen=1` : ``, u = (e) => `option_spelling=${c} option_kind=${e}${l}; return 0 ;;`;
				t.length === 1 && o === s ? e.push(`				${n}|${i}) ${u(o)}`) : (e.push(`				${n}) ${u(o)}`), t.length === 1 && e.push(`				${i}) ${u(s)}`));
			}
			e.push(`			esac`), e.push(`			;;`);
		}
	}
	e.push(`	esac
	return 1
}

${t}_option() {
	local token="$1" short i
	option_prefix=""
	case "$token" in
		--) return 1 ;;
		--*)
			${t}_flag "\${token%%=*}" || return
			[[ "$token" == *=* ]] && option_prefix="\${token%%=*}="
			return 0
			;;
		-?*)
			short="\${token:1}"
			for ((i = 0; i < \${#short}; i++)); do
				${t}_flag "-\${short:i:1}" || return
				if [[ "$option_kind" == value ]]; then
					((i + 1 < \${#short})) && option_prefix="\${token:0:i+2}"
					break
				fi
			done
			return 0
			;;
	esac
	return 1
}

${t}_start_operand() {
	value_flag="$option_spelling" value_kind="$option_kind" value_allows_hyphen="$option_allows_hyphen"
	first_variadic=0
	if [[ "$option_kind" == variadic ]]; then
		[[ -z "$option_prefix" ]] && first_variadic=1
	elif [[ -n "$option_prefix" || "$option_kind" == switch ]]; then
		value_kind=""
	fi
	return 0
}

${t}_owns_operand() {
	local token="$1"
	[[ "$token" == -- ]] && return 1
	if [[ "$value_kind" == boolean ]]; then
		[[ "$token" == true || "$token" == false || "$token" == 1 || "$token" == 0 ]]
		return
	fi
	[[ "$token" == - || "$token" != -* ]] && return 0
	if ((value_allows_hyphen)) && [[ "$value_kind" != variadic || "$first_variadic" == 1 ]]; then
		return 0
	fi
	((first_variadic)) || return 1`), (a !== void 0 || o.length > 0) && (e.push(`	# A proposed standalone value would be subject to framework filtering.
	if (( $# > 1 )); then
		case "$token" in`), o.length > 0 && e.push(`			${o.join(`|`)}) return 1 ;;`), a !== void 0 && e.push(`			--config=?*) ((config_seen)) || return 1 ;;`), e.push(`		esac`), e.push(`	fi`)), e.push(`	case "$token" in
		-h|--help|--help=all) return 1 ;;
		--*) ! ${t}_flag "\${token%%=*}" ;;
		*) ! ${t}_flag "\${token:0:2}" ;;
	esac
}

`);
}
function emitBashValueCompletions(e, t, n, r, i) {
	e.push(`${r}if [[ -n "$value_kind" ]]; then`);
	let a = new Set(Object.keys(i ?? {}).map((e) => `--help=${e}`)), o = Object.entries(n).flatMap(([e, t]) => {
		let n = acceptsArgv(t) ? staticFlagCandidates(t) : void 0;
		return n === void 0 ? [] : [{
			name: e,
			values: n,
			blockedTopics: t.variadic && !t.allowHyphenValues ? n.filter((e) => a.has(e)) : []
		}];
	});
	if (o.length > 0) {
		e.push(`${r}	local enum_cur="\${cur#"$value_prefix"}"`), e.push(`${r}	case "$value_flag" in`);
		for (let { name: n, values: i, blockedTopics: a } of o) e.push(`${r}		${escapeBashCasePatternValue(`--${n}`)})`), e.push(formatBashEnumCompletion(i, a, `${r}			`, t)), e.push(`${r}			;;`);
		e.push(`${r}	esac`);
	}
	e.push(`${r}	if [[ "$value_kind" != boolean || -n "$value_prefix" ]] || ((\${#COMPREPLY[@]})) || ${t}_owns_operand "$cur"; then return 0; fi`), e.push(`${r}fi`);
}
function emitBashPreflightFilter(e, t, n, r) {
	e.push(`${t}_filter_preflight() {
	local i token`), n !== void 0 && e.push(`	config_seen=0 no_config_seen=0`), e.push(`
	for ((i = 0; i <= cursor_index; i++)); do
		[[ -n "\${hyphen_operands[i]-}" ]] && continue
		token="\${argv[i]}"
		case "$token" in
			--) break ;;`), r.length > 0 && e.push(`			${r.join(`|`)})
				removed_words[i]=1
				;;`), n?.noConfigFlag === !0 && e.push(`			--no-config)
				no_config_seen=1
				removed_words[i]=1
				;;`), n !== void 0 && e.push(`			--config=*)
				((config_seen)) && continue
				if [[ "$token" != --config= ]]; then
					config_seen=1
				elif ((i != cursor_index)); then
					continue
				fi
				removed_words[i]=1
				;;
			--config)
				((!config_seen && i < cursor_index)) || continue
				[[ "\${argv[i+1]}" != -* ]] || continue
				config_seen=1
				removed_words[i]=1
				((++i))
				removed_words[i]=1
				;;`), e.push(`		esac
	done
}

`);
}
function emitBashPathDetection(e, t, n, r, i) {
	e.push(`${t}_subcommand() {
	local subcmd_path="$1"
	case "$subcmd_path" in`);
	for (let { path: t, children: i } of [{
		path: [],
		children: n
	}, ...r]) if (i.length !== 0) {
		e.push(`		${quoteShellCasePattern(t.join(` `))})`), e.push(`			case "$2" in`);
		for (let n of i) {
			let r = [n.name, ...n.aliases].map(escapeBashCasePatternValue), i = `"${t.length > 0 ? `$subcmd_path ` : ``}${escapeBashDoubleQuotedValue(n.name)}"`, a = +!!n.commands.some((e) => !e.hidden);
			e.push(`				${r.join(`|`)})`), e.push(`					subcmd_path=${i}`), e.push(`					next_path="$subcmd_path" next_has_children=${a} next_has_action=${+!!n.hasAction}`), e.push(`					return 0 ;;`);
		}
		e.push(`			esac`), e.push(`			;;`);
	}
	e.push(`	esac
	return 1
}

${t}_route() {
	local subcmd_path="" i token next_path next_has_children next_has_action fallback_path=""
	local -a tentative_commands=()
	local option_spelling option_kind option_prefix option_allows_hyphen
	local value_flag value_kind value_allows_hyphen first_variadic
	resolved_path=""
	removed_words=()`), i && e.push(`	${t}_filter_preflight`), e.push(`	while :; do
		for ((i = 0; i < cursor_index; i++)); do
			[[ -n "\${removed_words[i]-}" || -n "\${hyphen_operands[i]-}" ]] && continue
			token="\${argv[i]}"
			if [[ "$token" != -* ]]; then
				if ! ${t}_subcommand "$subcmd_path" "$token"; then
					if [[ -n "$token" && -n "$fallback_path" ]]; then
						resolved_path="$fallback_path"
						for i in "\${tentative_commands[@]}"; do unset 'removed_words[i]'; done
					fi
					return 0
				fi
				removed_words[i]=1
				resolved_path="$next_path"
				((next_has_children)) || return 0
				if ((next_has_action)); then
					fallback_path="$next_path"
					tentative_commands=()
				else
					tentative_commands+=("$i")
				fi
				subcmd_path="$next_path"
				continue 2
			fi
			${t}_option "$token" || continue
			${t}_start_operand
			if [[ "$value_kind" == value ]]; then
				while [[ -n "\${removed_words[i+1]-}" ]]; do ((++i)); done
				((++i))
				continue
			fi
			[[ -n "$value_kind" ]] || continue
			while ((i + 1 < cursor_index)) && [[ -z "\${removed_words[i+1]-}" ]]; do
				if ((first_variadic)) && [[ -n "\${hyphen_operands[i+1]-}" ]]; then
					:
				elif ! ${t}_owns_operand "\${argv[i+1]}"; then
					break
				fi
				((++i))
				first_variadic=0
				[[ "$value_kind" == variadic ]] || break
			done
		done
		return 0
	done
}

`);
}
function emitBashMarkOperands(e, t) {
	e.push(`${t}_mark_operands() {
	local subcmd_path="$1" i token next marked=1
	local option_spelling option_kind option_prefix option_allows_hyphen
	local value_kind=variadic value_allows_hyphen=0 first_variadic=1
	hyphen_operands=()
	for ((i = 0; i < cursor_index; i++)); do
		token="\${argv[i]}" next="\${argv[i+1]}"
		[[ "$token" == -* && "$next" == -?* && "$next" != -- ]] || continue
		${t}_option "$token" && [[ -z "$option_prefix" ]] || continue
		if ((option_allows_hyphen)); then
			((++i))
			hyphen_operands[i]=1
			marked=0
		elif [[ "$option_kind" == variadic ]] && ${t}_owns_operand "$next"; then
			# A first variadic operand cannot itself own a subsequent operand.
			((++i))
		fi
	done
	return "$marked"
}

`);
}
function emitBashHyphenRouting(e, t) {
	e.push(`${t}_find_operand_route() {
	local parent="$1" start="$2" i next_path next_has_children next_has_action visited
	local -a visited_paths=()
	for ((i = start; i < cursor_index; i++)); do
		${t}_subcommand "$parent" "\${argv[i]}" || continue
		for visited in "\${visited_paths[@]}"; do
			[[ "$visited" == "$next_path" ]] && continue 2
		done
		visited_paths+=("$next_path")
		if ((next_has_children)) && ${t}_find_operand_route "$next_path" "$((i + 1))"; then
			return 0
		fi
		${t}_mark_operands "$next_path" || continue
		${t}_route
		[[ "$resolved_path" == "$next_path" ]] && return 0
	done
	return 1
}

`);
}
function quoteShellCasePattern(e) {
	return e === `` ? `''` : e.includes(` `) ? `"${escapeBashDoubleQuotedValue(e)}"` : escapeBashCasePatternValue(e);
}
function escapeBashCasePatternValue(e) {
	return /^[a-zA-Z0-9_\-.]+$/.test(e) ? e : e.replace(/\\/g, `\\\\`).replace(/'/g, `\\'`).replace(/"/g, `\\"`).replace(/[$`;&<>]/g, `\\$&`).replace(/\|/g, `\\|`).replace(/\*/g, `\\*`).replace(/\?/g, `\\?`).replace(/\[/g, `\\[`).replace(/\]/g, `\\]`).replace(/\(/g, `\\(`).replace(/\)/g, `\\)`).replace(/\{/g, `\\{`).replace(/\}/g, `\\}`).replace(/\+/g, `\\+`).replace(/!/g, `\\!`).replace(/@/g, `\\@`).replace(/#/g, `\\#`).replace(/~/g, `\\~`).replace(/\s/g, (e) => e === ` ` ? `\\ ` : `\\${e}`);
}
function escapeBashDoubleQuotedValue(e) {
	return e.replace(/\\/g, `\\\\`).replace(/"/g, `\\"`).replace(/\$/g, `\\$`).replace(/`/g, "\\`");
}
function escapeForSingleQuote(e) {
	return /^[a-zA-Z0-9_\-.]+$/.test(e) ? e : e.replace(/'/g, `'\\''`);
}
function formatBashEnumCompletion(e, t, n, r) {
	let i = e.every((e) => /^[a-zA-Z0-9_\-.]+$/.test(e)) ? e.join(` `) : e.map((e) => `$'${escapeBashDollarQuote(e)}'`).join(` `), a = t.length === 0 ? [] : [
		`${n}	if [[ -z "$value_prefix" ]]; then`,
		`${n}		case "$candidate" in`,
		`${n}			${t.map(escapeBashCasePatternValue).join(`|`)}) continue ;;`,
		`${n}		esac`,
		`${n}	fi`
	];
	return [
		`${n}local candidate`,
		`${n}for candidate in ${i}; do`,
		`${n}	[[ "$candidate" == "$enum_cur"* ]] || continue`,
		...a,
		`${n}	[[ -n "$value_prefix" ]] || ${r}_owns_operand "$candidate" candidate || continue`,
		`${n}	${r}_reply "$value_prefix$candidate"`,
		`${n}done`
	].join(`
`);
}
function escapeBashDollarQuote(e) {
	return e.replace(/\\/g, `\\\\`).replace(/'/g, `\\'`).replace(/\n/g, `\\n`);
}
function collectFlagWords(e) {
	let t = [];
	for (let [n, r] of Object.entries(e)) {
		if (!acceptsArgv(r)) continue;
		t.push(`--${n}`);
		for (let e of getFlagAliasNames(r)) t.push(e.length === 1 ? `-${e}` : `--${e}`);
		let e = getVisibleNegatedName(n, r);
		e !== void 0 && t.push(`--${e}`);
	}
	return t.join(` `);
}
function dedupeWords(e) {
	return [...new Set(e)];
}
function generateFishCompletion(e, t) {
	let n = `__${sanitizeShellIdentifier(t?.functionPrefix ?? e.name)}_completions`, r = `${n}_path`, i = `${n}_path_is`, a = `${n}_allows_flag`, o = resolveRootCompletionSurface(e, t?.rootMode), s = o.visibleCommands, c = walkCommandTree(s), l = quoteShellArg(e.name), u = [];
	u.push(`# Fish completion for ${programTag(e)}`), u.push(`# Generated by ${versionTag()}`), u.push(`#`), u.push(`# Usage:  source (${completionInvocation(e)} fish | psub)`), u.push(`#`), u.push(`# Install permanently:`), u.push(`#   ${completionInvocation(e)} fish > ~/.config/fish/completions/${e.name}.fish`), u.push(``), u.push(`complete -c ${l} -f`), u.push(``), hasDynamicCompletion(e) && (u.push(`function ${n}_dynamic`), u.push(`	set -l words (commandline -xpc)`), u.push(`	set -l raw (commandline -ct)`), u.push(`	set -l prefix (commandline --input "$raw" --tokens-expanded)`), u.push(`	command ${l} __complete --value-only -- $words[2..-1] "$prefix" 2>/dev/null`), u.push(`end`), u.push(`complete -c ${l} -f -a '(${n}_dynamic)'`), u.push(``)), hasCompletionConflicts(e) && (u.push(`function ${a}`), u.push(`	set -l words (commandline -xpc)`), u.push(`	not contains -- "$argv[1]" (command ${l} __complete --blocked-flags -- $words[2..-1] 2>/dev/null)`), u.push(`end`), u.push(``)), emitFishPathHelpers(u, r, i, s, c, o, e.flagSettings), appendFishCommandCompletions(u, l, i, ``, s), appendFishFlagCompletions(u, l, i, ``, o.rootFlags, `${n}_dynamic`), o.includeDefaultFlags && appendFishFlagCompletions(u, l, i, ``, o.defaultFlags, `${n}_dynamic`, fishFlagGuard(a, o.visibleDefaultCommand));
	for (let e of c) {
		let t = e.path.join(` `);
		appendFishCommandCompletions(u, l, i, t, e.children), appendFishFlagCompletions(u, l, i, t, e.mergedFlags, `${n}_dynamic`, fishFlagGuard(a, e.schema));
	}
	return u.join(`
`);
}
function fishFlagGuard(e, t) {
	return {
		helper: e,
		names: new Set(t?.constraints?.filter(excludesOtherInputs).flatMap(({ inputs: e }) => e.filter(({ kind: e }) => e === `flag`).map(({ name: e }) => e)))
	};
}
function emitFishPathHelpers(e, t, n, r, i, a, o) {
	let s = collectFishValueFlagPatterns(i, a, o);
	e.push(`function ${t}`), e.push(`	set -l words (commandline -xpc)`), e.push(`	if test (count $words) -gt 0`), e.push(`		set -e words[1]`), e.push(`	end`), e.push(`	set -l subcmd_path ''`), e.push(`	set -l expect_value 0`), e.push(`	for word in $words`), e.push(`		if test $expect_value -eq 1`), e.push(`			set expect_value 0`), e.push(`			continue`), e.push(`		end`), s.separate.length > 0 && (e.push(`		if test $expect_value -eq 2`), e.push(`			set expect_value 0`), e.push(`			if contains -- "$word" true false 1 0`), e.push(`				continue`), e.push(`			end`), e.push(`		end`)), e.push(`		switch $word`), e.push(`			case '--'`), e.push(`				break`), s.exact.length > 0 && (e.push(`			case ${s.exact.map(quoteShellArg).join(` `)}`), e.push(`				set expect_value 1`), e.push(`				continue`)), s.separate.length > 0 && (e.push(`			case ${s.separate.map(quoteShellArg).join(` `)}`), e.push(`				set expect_value 2`), e.push(`				continue`)), s.prefix.length > 0 && (e.push(`			case ${s.prefix.map(quoteShellArg).join(` `)}`), e.push(`				continue`)), e.push(`			case '-*'`), e.push(`				continue`), e.push(`		end`), e.push(`		switch "$subcmd_path|$word"`);
	for (let t of r) for (let n of [t.name, ...t.aliases]) e.push(`			case ${quoteShellArg(`|${n}`)}`), e.push(`				set subcmd_path ${quoteShellArg(t.name)}`);
	for (let t of i) for (let n of t.children) for (let r of [n.name, ...n.aliases]) e.push(`			case ${quoteShellArg(`${t.path.join(` `)}|${r}`)}`), e.push(`				set subcmd_path ${quoteShellArg(`${t.path.join(` `)} ${n.name}`)}`);
	e.push(`			case '*'`), e.push(`				break`), e.push(`		end`), e.push(`	end`), e.push(`	printf '%s\\n' "$subcmd_path"`), e.push(`end`), e.push(``), e.push(`function ${n}`), e.push(`	set -l expected "$argv[1]"`), e.push(`	test (${t}) = "$expected"`), e.push(`end`), e.push(``);
}
function appendFishCommandCompletions(e, t, n, r, i) {
	let a = buildFishCondition(n, r);
	for (let n of i) {
		let r = quoteShellArg(resolvePlainHelpDescription(n.description ?? n.name));
		for (let i of [n.name, ...n.aliases]) e.push(`complete -c ${t} -n "${a}" -a ${quoteShellArg(i)} -d ${r}`);
	}
	i.length > 0 && e.push(``);
}
function appendFishFlagCompletions(e, t, n, r, i, a, o) {
	let s = buildFishCondition(n, r);
	for (let [n, r] of Object.entries(i)) {
		if (!acceptsArgv(r)) continue;
		let i = o?.names.has(n) === !0, c = [`complete -c ${t}`, i ? `-n ${quoteShellArg(`${s}; and ${o.helper} ${quoteShellArg(n)}`)}` : `-n "${s}"`];
		for (let e of getFlagAliasNames(r, { kind: `short` })) c.push(`-s ${quoteShellArg(e)}`);
		c.push(`-l ${quoteShellArg(n)}`);
		for (let e of getFlagAliasNames(r, { kind: `long` })) c.push(`-l ${quoteShellArg(e)}`);
		let l = getVisibleNegatedName(n, r);
		if (l !== void 0 && !i && c.push(`-l ${quoteShellArg(l)}`), c.push(`-d ${quoteShellArg(r.description === void 0 ? n : resolvePlainHelpDescription(r.description))}`), l !== void 0 && i) {
			let i = quoteShellArg(r.description === void 0 ? n : resolvePlainHelpDescription(r.description));
			e.push(`complete -c ${t} -n "${s}" -l ${quoteShellArg(l)} -d ${i}`);
		}
		flagExpectsValue(r) && c.push(`-r`, `-f`), r.completion !== void 0 && c.push(`-a '(${a})'`);
		let u = staticFlagCandidates(r);
		if (u !== void 0 && u.length > 0 && r.completion === void 0) for (let t of u) {
			let n = quoteFishWord(t);
			e.push([...c, `-a ${quoteFishWord(n)}`].join(` `));
		}
		else e.push(c.join(` `));
	}
	Object.keys(i).length > 0 && e.push(``);
}
function collectFishValueFlagPatterns(e, t, n) {
	let r = /* @__PURE__ */ new Set(), i = /* @__PURE__ */ new Set(), a = [
		t.rootFlags,
		...t.includeDefaultFlags ? [t.defaultFlags] : [],
		...e.map((e) => e.mergedFlags)
	];
	for (let e of a) for (let [t, n] of Object.entries(e)) if (acceptsArgv(n) && flagExpectsValue(n)) {
		r.add(`--${t}`), i.add(`--${t}=*`);
		for (let e of getFlagAliasNames(n, {
			kind: `short`,
			includeHidden: !0
		})) r.add(`-${e}`), i.add(`-${e}*`);
		for (let e of getFlagAliasNames(n, {
			kind: `long`,
			includeHidden: !0
		})) r.add(`--${e}`), i.add(`--${e}=*`);
	}
	return {
		exact: [...r],
		prefix: [...i],
		separate: [...new Set([t.defaultFlags, ...e.map((e) => e.mergedFlags)].flatMap((e) => separateBooleanForms(e, n)))]
	};
}
function quoteFishWord(e) {
	return /^[a-zA-Z0-9_.-]+$/.test(e) ? e : `'${e.replace(/[\\']/g, `\\$&`)}'`;
}
function buildFishCondition(e, t) {
	return `${e} ${quoteShellArg(t)}`;
}
function generatePowerShellCompletion(e, t) {
	let n = `__${sanitizeShellIdentifier(t?.functionPrefix ?? e.name)}_completions`, r = `${n}_paths`, i = resolveRootCompletionSurface(e, t?.rootMode), a = walkCommandTree(i.visibleCommands), o = hasCompletionConflicts(e), s = [];
	s.push(`# PowerShell completion for ${programTag(e)}`), s.push(`# Generated by ${versionTag()}`), s.push(`#`), s.push(`# Install for the current session:`), s.push(`#   ${completionInvocation(e)} powershell | Out-String | Invoke-Expression`), s.push(`#`), s.push(`# Install permanently:`), s.push(`#   ${completionInvocation(e)} powershell > $PROFILE.CurrentUserCurrentHost`), s.push(``), s.push(`using namespace System.Management.Automation`), s.push(`using namespace System.Management.Automation.Language`), s.push(``), emitPowerShellPathTable(s, r, i, a, o, e.flagSettings), s.push(``), emitPowerShellHelpers(s, n, r, o), s.push(``), s.push(`Register-ArgumentCompleter -Native -CommandName ${quotePowerShellString(e.name)} -ScriptBlock {`), s.push(`	param($wordToComplete, $commandAst, $cursorPosition)`), hasDynamicCompletion(e) && (s.push(`	$dynamicArgs = [System.Collections.Generic.List[string]]::new()`), s.push(`	$dynamicArgs.Add('__complete')`), o && s.push(`	$dynamicArgs.Add('--values')`), s.push(`	$dynamicArgs.Add('--')`), s.push(`	$currentText = $wordToComplete`), s.push(`	foreach ($element in $commandAst.CommandElements | Select-Object -Skip 1) {`), s.push(`		if ($element.Extent.StartOffset -gt $cursorPosition) { break }`), s.push(`		if ($element.Extent.EndOffset -ge $cursorPosition) {`), s.push(`			$currentText = $element.Extent.Text.Substring(0, $cursorPosition - $element.Extent.StartOffset)`), s.push(`			break`), s.push(`		}`), s.push(`		$dynamicArgs.Add((${n}_UnquoteToken $element.Extent.Text))`), s.push(`	}`), s.push(`	$dynamicArgs.Add((${n}_UnquoteToken $currentText))`), s.push(`	$dynamic = & ${quotePowerShellString(e.name)} @dynamicArgs 2>$null`), s.push(`	if ($LASTEXITCODE -eq 0) {`), s.push(`		foreach ($candidate in $dynamic) {`), s.push(`			$text = ${n}_FormatCompletionValue -Value $candidate`), s.push(`			[CompletionResult]::new($text, $candidate, [CompletionResultType]::ParameterValue, $candidate)`), s.push(`		}`), s.push(`		return`), s.push(`	}`)), s.push(`	$state = ${n}_GetState -CommandAst $commandAst -CursorPosition $cursorPosition`), s.push(`	if ($null -eq $state.PathData) {`), s.push(`		return`), s.push(`	}`), s.push(``), s.push(`	$results = [System.Collections.Generic.List[CompletionResult]]::new()`), s.push(`	if ($state.AfterSeparator) {`), s.push(`		return $results`), s.push(`	}`), s.push(``), s.push(`	$wordPrefix = if ([string]::IsNullOrEmpty($wordToComplete)) { '' } else { $wordToComplete }`), s.push(``), s.push(`	if ($state.ExpectingValue) {`), s.push(`		${n}_AddEnumResults -Results $results -Flag $state.ValueFlag -WordToComplete $wordPrefix`), s.push(`		return $results`), s.push(`	}`), s.push(``), s.push(`	$inlineValue = ${n}_ResolveInlineValueCompletion -PathData $state.PathData -WordToComplete $wordPrefix`), s.push(`	if ($null -ne $inlineValue) {`), s.push(`		${n}_AddInlineEnumResults -Results $results -InlineValue $inlineValue -WordToComplete $wordPrefix`), s.push(`		return $results`), s.push(`	}`), s.push(``), o && (s.push(`	$dynamicArgs.RemoveAt($dynamicArgs.Count - 1)`), s.push(`	$dynamicArgs[1] = '--blocked-flags'`), s.push(`	$blockedFlags = @(& ${quotePowerShellString(e.name)} @dynamicArgs 2>$null)`));
	let c = o ? ` -BlockedFlags $blockedFlags` : ``;
	return s.push(`	if ($wordPrefix.StartsWith('-')) {`), s.push(`		${n}_AddFlagResults -Results $results -PathData $state.PathData -WordToComplete $wordPrefix${c}`), s.push(`		return $results`), s.push(`	}`), s.push(``), s.push(`	${n}_AddCommandResults -Results $results -PathData $state.PathData -WordToComplete $wordPrefix`), s.push(`	${n}_AddFlagResults -Results $results -PathData $state.PathData -WordToComplete $wordPrefix${c}`), s.push(`	return $results`), s.push(`}`), s.join(`
`);
}
function emitPowerShellPathTable(e, t, n, r, i, a) {
	e.push(`$script:${t} = @{`), appendPowerShellPathEntry(e, ``, n.visibleCommands, {
		...n.rootFlags,
		...n.includeDefaultFlags ? n.defaultFlags : {}
	}, i, a, n.defaultFlags);
	for (let t of r) appendPowerShellPathEntry(e, t.path.join(` `), t.children, t.mergedFlags, i, a);
	e.push(`}`);
}
function appendPowerShellPathEntry(e, t, n, r, i, a, o = r) {
	e.push(`	${quotePowerShellString(t)} = @{`), e.push(`		SeparateBooleanForms = ${formatPowerShellArray(separateBooleanForms(o, a))}`), e.push(`		Commands = @(`);
	for (let t of n) e.push(`			@{`), e.push(`				CanonicalName = ${quotePowerShellString(t.name)}`), e.push(`				Names = ${formatPowerShellArray([t.name, ...t.aliases])}`), e.push(`				Description = ${quotePowerShellString(resolvePlainHelpDescription(t.description ?? t.name))}`), e.push(`			}`);
	e.push(`		)`), e.push(`		Flags = @(`);
	for (let [t, n] of Object.entries(r)) {
		if (!acceptsArgv(n)) continue;
		let r = getVisibleNegatedName(t, n), a = getFlagNegatedName(t, n), o = dedupeValues([
			`--${t}`,
			...getFlagAliasNames(n, { kind: `short` }).map((e) => `-${e}`),
			...getFlagAliasNames(n, { kind: `long` }).map((e) => `--${e}`),
			...r === void 0 ? [] : [`--${r}`]
		]), s = dedupeValues([
			`--${t}`,
			...getFlagAliasNames(n, {
				kind: `short`,
				includeHidden: !0
			}).map((e) => `-${e}`),
			...getFlagAliasNames(n, {
				kind: `long`,
				includeHidden: !0
			}).map((e) => `--${e}`),
			...a === void 0 ? [] : [`--${a}`]
		]);
		if (e.push(`			@{`), e.push(`				CanonicalName = ${quotePowerShellString(t)}`), e.push(`				Forms = ${formatPowerShellArray(o)}`), i) {
			let t = r === void 0 ? `$null` : quotePowerShellString(`--${r}`);
			e.push(`				NegatedForm = ${t}`);
		}
		e.push(`				ParseForms = ${formatPowerShellArray(s)}`), e.push(`				RequiresValue = ${flagExpectsValue(n) ? `$true` : `$false`}`), e.push(`				Description = ${quotePowerShellString(n.description === void 0 ? t : resolvePlainHelpDescription(n.description))}`), e.push(`				EnumValues = ${formatPowerShellArray(staticFlagCandidates(n) ?? [])}`), e.push(`			}`);
	}
	e.push(`		)`), e.push(`	}`);
}
function emitPowerShellHelpers(e, t, n, r) {
	e.push(`function ${t}_UnquoteToken {`), e.push(`	param([string]$TokenText)`), e.push(...String.raw`
	$result = [System.Text.StringBuilder]::new()
	$quote = [char]0
	for ($i = 0; $i -lt $TokenText.Length; $i++) {
		$char = $TokenText[$i]
		if ($quote -eq "'") {
			if ($char -eq "'") {
				if ($i + 1 -lt $TokenText.Length -and $TokenText[$i + 1] -eq "'") {
					[void]$result.Append("'")
					$i++
				} else { $quote = [char]0 }
			} else { [void]$result.Append($char) }
		} elseif ($char -eq [char]96) {
			if ($i + 1 -lt $TokenText.Length) {
				$i++
				$escaped = $TokenText[$i]
				$decoded = switch -CaseSensitive ($escaped) {
					'0' { [char]0 }
					'a' { [char]7 }
					'b' { [char]8 }
					'e' { [char]27 }
					'f' { [char]12 }
					'n' { [char]10 }
					'r' { [char]13 }
					't' { [char]9 }
					'v' { [char]11 }
					'u' {
						$match = [regex]::Match($TokenText.Substring($i + 1), '^\{([0-9a-fA-F]{1,6})\}')
						if ($match.Success) {
							$codepoint = [Convert]::ToInt32($match.Groups[1].Value, 16)
							if ($codepoint -le 0x10ffff -and ($codepoint -lt 0xd800 -or $codepoint -gt 0xdfff)) {
								$i += $match.Length
								[char]::ConvertFromUtf32($codepoint)
							} else { $escaped }
						} else { $escaped }
					}
					default { $escaped }
				}
				[void]$result.Append($decoded)
			} else { [void]$result.Append($char) }
		} elseif ($quote -eq '"') {
			if ($char -eq '"') {
				if ($i + 1 -lt $TokenText.Length -and $TokenText[$i + 1] -eq '"') {
					[void]$result.Append('"')
					$i++
				} else { $quote = [char]0 }
			} else { [void]$result.Append($char) }
		} elseif ($char -eq "'" -or $char -eq '"') {
			$quote = $char
		} else { [void]$result.Append($char) }
	}
	return $result.ToString()
`.trimEnd().split(`
`).slice(1)), e.push(`}`), e.push(``), e.push(`function ${t}_FindCommand {`), e.push(`	param($PathData, [string]$Token)`), e.push(`	foreach ($command in $PathData.Commands) {`), e.push(`		foreach ($name in $command.Names) {`), e.push(`			if ($name -eq $Token) {`), e.push(`				return $command`), e.push(`			}`), e.push(`		}`), e.push(`	}`), e.push(`	return $null`), e.push(`}`), e.push(``), e.push(`function ${t}_ResolveFlagToken {`), e.push(`	param($PathData, [string]$Token)`), e.push(`	foreach ($flag in $PathData.Flags) {`), e.push(`		foreach ($form in $flag.ParseForms) {`), e.push(`			if ($Token -eq $form) {`), e.push(`				return @{ Flag = $flag; InlinePrefix = $null }`), e.push(`			}`), e.push(``), e.push(`			if (-not $flag.RequiresValue) {`), e.push(`				continue`), e.push(`			}`), e.push(``), e.push(`			if ($form.StartsWith('--') -and $Token.StartsWith("$form=")) {`), e.push(`				return @{ Flag = $flag; InlinePrefix = "$form=" }`), e.push(`			}`), e.push(``), e.push(`			if ($form.StartsWith('-') -and -not $form.StartsWith('--') -and $Token.StartsWith($form) -and $Token.Length -gt $form.Length) {`), e.push(`				return @{ Flag = $flag; InlinePrefix = $form }`), e.push(`			}`), e.push(`		}`), e.push(`	}`), e.push(`	return $null`), e.push(`}`), e.push(``), e.push(`function ${t}_GetState {`), e.push(`	param([CommandAst]$CommandAst, [int]$CursorPosition)`), e.push(`	$pathData = $script:${n}[${quotePowerShellString(``)}]`), e.push(`	$path = ""`), e.push(`	$afterSeparator = $false`), e.push(`	$expectingValue = $false`), e.push(`	$maybeBooleanValue = $false`), e.push(`	$valueFlag = $null`), e.push(`	$tokens = [System.Collections.Generic.List[string]]::new()`), e.push(``), e.push(`	foreach ($element in $CommandAst.CommandElements | Select-Object -Skip 1) {`), e.push(`		if ($element.Extent.EndOffset -ge $CursorPosition) {`), e.push(`			break`), e.push(`		}`), e.push(`		$tokenText = ${t}_UnquoteToken $element.Extent.Text`), e.push(`		[void]$tokens.Add($tokenText)`), e.push(`	}`), e.push(``), e.push(`	foreach ($token in $tokens) {`), e.push(`		if ($maybeBooleanValue) {`), e.push(`			$maybeBooleanValue = $false`), e.push(`			if (@('true', 'false', '1', '0') -ccontains $token) { continue }`), e.push(`		}`), e.push(`		if ($expectingValue) {`), e.push(`			$expectingValue = $false`), e.push(`			$valueFlag = $null`), e.push(`			continue`), e.push(`		}`), e.push(``), e.push(`		if ($token -eq '--') {`), e.push(`			$afterSeparator = $true`), e.push(`			break`), e.push(`		}`), e.push(``), e.push(`		if ($pathData.SeparateBooleanForms -ccontains $token) {`), e.push(`			$maybeBooleanValue = $true`), e.push(`			continue`), e.push(`		}`), e.push(`		$flagMatch = ${t}_ResolveFlagToken -PathData $pathData -Token $token`), e.push(`		if ($null -ne $flagMatch) {`), e.push(`			if ($flagMatch.InlinePrefix -eq $null -and $flagMatch.Flag.RequiresValue) {`), e.push(`				$expectingValue = $true`), e.push(`				$valueFlag = $flagMatch.Flag`), e.push(`			}`), e.push(`			continue`), e.push(`		}`), e.push(``), e.push(`		if ($token.StartsWith('-')) {`), e.push(`			continue`), e.push(`		}`), e.push(``), e.push(`		$command = ${t}_FindCommand -PathData $pathData -Token $token`), e.push(`		if ($null -eq $command) {`), e.push(`			break`), e.push(`		}`), e.push(``), e.push(`		$path = if ([string]::IsNullOrEmpty($path)) {`), e.push(`			$command.CanonicalName`), e.push(`		} else {`), e.push(`			"$path $($command.CanonicalName)"`), e.push(`		}`), e.push(`		$nextPathData = $script:${n}[$path]`), e.push(`		if ($null -eq $nextPathData) {`), e.push(`			break`), e.push(`		}`), e.push(`		$pathData = $nextPathData`), e.push(`	}`), e.push(``), e.push(`	return @{`), e.push(`		Path = $path`), e.push(`		PathData = $pathData`), e.push(`		AfterSeparator = $afterSeparator`), e.push(`		ExpectingValue = $expectingValue`), e.push(`		ValueFlag = $valueFlag`), e.push(`	}`), e.push(`}`), e.push(``), e.push(`function ${t}_ResolveInlineValueCompletion {`), e.push(`	param($PathData, [string]$WordToComplete)`), e.push(`	$flagMatch = ${t}_ResolveFlagToken -PathData $PathData -Token $WordToComplete`), e.push(`	if ($null -eq $flagMatch -or $flagMatch.InlinePrefix -eq $null) {`), e.push(`		return $null`), e.push(`	}`), e.push(`	return $flagMatch`), e.push(`}`), e.push(``), e.push(`function ${t}_FormatCompletionValue {`), e.push(`	param([string]$Value)`), e.push(`	if ($Value.Length -eq 0) {`), e.push(`		return "''"`), e.push(`	}`), e.push(``), e.push(`	if ($Value -match '^[a-zA-Z0-9_./:\\\\-]+$') {`), e.push(`		return $Value`), e.push(`	}`), e.push(``), e.push(`	return "'$([CodeGeneration]::EscapeSingleQuotedStringContent($Value))'"`), e.push(`}`), e.push(``), e.push(`function ${t}_MatchesCompletionPrefix {`), e.push(`	param([string]$WordToComplete, [string]$RawText, [string]$CompletionText)`), e.push(`	if ([string]::IsNullOrEmpty($WordToComplete)) {`), e.push(`		return $true`), e.push(`	}`), e.push(``), e.push(`	return $RawText.StartsWith($WordToComplete, [System.StringComparison]::OrdinalIgnoreCase) -or $CompletionText.StartsWith($WordToComplete, [System.StringComparison]::OrdinalIgnoreCase)`), e.push(`}`), e.push(``), e.push(`function ${t}_AddCommandResults {`), e.push(`	param($Results, $PathData, [string]$WordToComplete)`), e.push(`	foreach ($command in $PathData.Commands) {`), e.push(`		foreach ($name in $command.Names) {`), e.push(`			if (-not [string]::IsNullOrEmpty($WordToComplete) -and -not $name.StartsWith($WordToComplete, [System.StringComparison]::OrdinalIgnoreCase)) {`), e.push(`				continue`), e.push(`			}`), e.push(``), e.push(`			$Results.Add([CompletionResult]::new(`), e.push(`				$name,`), e.push(`				$name,`), e.push(`				[CompletionResultType]::Command,`), e.push(`				$command.Description`), e.push(`			))`), e.push(`		}`), e.push(`	}`), e.push(`}`), e.push(``), e.push(`function ${t}_AddFlagResults {`), e.push(r ? `	param($Results, $PathData, [string]$WordToComplete, [string[]]$BlockedFlags)` : `	param($Results, $PathData, [string]$WordToComplete)`), e.push(`	foreach ($flag in $PathData.Flags) {`), e.push(`		foreach ($form in $flag.Forms) {`), r && e.push(`			if ($BlockedFlags -ccontains $flag.CanonicalName -and $form -cne $flag.NegatedForm) { continue }`), e.push(`			if (-not [string]::IsNullOrEmpty($WordToComplete) -and -not $form.StartsWith($WordToComplete, [System.StringComparison]::OrdinalIgnoreCase)) {`), e.push(`				continue`), e.push(`			}`), e.push(``), e.push(`			$Results.Add([CompletionResult]::new(`), e.push(`				$form,`), e.push(`				$form,`), e.push(`				[CompletionResultType]::ParameterName,`), e.push(`				$flag.Description`), e.push(`			))`), e.push(`		}`), e.push(`	}`), e.push(`}`), e.push(``), e.push(`function ${t}_AddEnumResults {`), e.push(`	param($Results, $Flag, [string]$WordToComplete)`), e.push(`	foreach ($value in $Flag.EnumValues) {`), e.push(`		$completionText = ${t}_FormatCompletionValue -Value $value`), e.push(`		if (-not (${t}_MatchesCompletionPrefix -WordToComplete $WordToComplete -RawText $value -CompletionText $completionText)) {`), e.push(`			continue`), e.push(`		}`), e.push(``), e.push(`		$Results.Add([CompletionResult]::new(`), e.push(`			$completionText,`), e.push(`			$value,`), e.push(`			[CompletionResultType]::ParameterValue,`), e.push(`			$Flag.Description`), e.push(`		))`), e.push(`	}`), e.push(`}`), e.push(``), e.push(`function ${t}_AddInlineEnumResults {`), e.push(`	param($Results, $InlineValue, [string]$WordToComplete)`), e.push(`	foreach ($value in $InlineValue.Flag.EnumValues) {`), e.push(`		$rawCompletion = "$($InlineValue.InlinePrefix)$value"`), e.push(`		$formattedValue = ${t}_FormatCompletionValue -Value $value`), e.push(`		$completionText = "$($InlineValue.InlinePrefix)$formattedValue"`), e.push(`		if (-not (${t}_MatchesCompletionPrefix -WordToComplete $WordToComplete -RawText $rawCompletion -CompletionText $completionText)) {`), e.push(`			continue`), e.push(`		}`), e.push(``), e.push(`		$Results.Add([CompletionResult]::new(`), e.push(`			$completionText,`), e.push(`			$value,`), e.push(`			[CompletionResultType]::ParameterValue,`), e.push(`			$InlineValue.Flag.Description`), e.push(`		))`), e.push(`	}`), e.push(`}`);
}
function quotePowerShellString(e) {
	return `'${e.replace(/'/g, `''`)}'`;
}
function formatPowerShellArray(e) {
	return e.length === 0 ? `@()` : `@(${e.map(quotePowerShellString).join(`, `)})`;
}
function dedupeValues(e) {
	return [...new Set(e)];
}
function generateZshCompletion(e, t) {
	let n = `_${sanitizeShellIdentifier(t?.functionPrefix ?? e.name)}`, r = resolveRootCompletionSurface(e, t?.rootMode), i = r.visibleCommands, a = walkCommandTree(i), o = [];
	o.push(`#compdef ${quoteShellArg(e.name)}`), o.push(`# Zsh completion for ${programTag(e)}`), o.push(`# Generated by ${versionTag()}`), o.push(`#`), o.push(`# Usage:  source <(${completionInvocation(e)} zsh)`), o.push(`#`), o.push(`# Install permanently:`), o.push(`#   ${completionInvocation(e)} zsh > "\${fpath[1]}/_${e.name}"`), o.push(`#   # Then restart your shell`), o.push(``);
	let s = a.filter((e) => e.children.length > 0), c = a.filter((e) => e.children.length === 0);
	for (let e of c) e.path.length < 2 || emitZshLeafFunction(o, `${n}_${e.path.map(sanitizeShellIdentifier).join(`_`)}`, e);
	let l = [...s].sort((e, t) => t.path.length - e.path.length);
	for (let e of l) emitZshGroupFunction(o, `${n}_${e.path.map(sanitizeShellIdentifier).join(`_`)}`, n, e);
	if (o.push(`${n}() {`), hasDynamicCompletion(e) && (o.push(`	local dynamic word current_prefix=$PREFIX`), o.push(`	local -a dynamic_words=()`), o.push("	for word in \"${words[@]:1:$((CURRENT-2))}\"; do"), o.push("		dynamic_words+=(\"${(Q)word}\")"), o.push(`	done`), o.push(`	if [[ $compstate[quoting] = (single|double) ]]; then`), o.push(`		current_prefix="$compstate[quote]$PREFIX$compstate[quote]"`), o.push(`	fi`), o.push("	dynamic_words+=(\"${(Q)current_prefix}\")"), o.push(`	if dynamic=$(command ${quoteShellArg(e.name)} __complete -- "\${dynamic_words[@]}" 2>/dev/null); then`), o.push(`		local -a candidates`), o.push(`		if [[ -n "$dynamic" ]]; then`), o.push("			candidates=(\"${(@f)dynamic}\")"), o.push(`			compadd -a candidates`), o.push(`		fi`), o.push(`		return`), o.push(`	fi`)), i.length > 0) {
		o.push(`	local -a subcmds`), o.push(`	local line state`), o.push(``);
		let e = buildZshFlagSpecsFromFlags({
			...r.rootFlags,
			...r.includeDefaultFlags ? r.defaultFlags : {}
		});
		o.push(`	_arguments -C \\`);
		for (let t of e) o.push(`		${t} \\`);
		o.push(`		'1: :->subcmd' \\`), o.push(`		'*::arg:->args'`), o.push(``), o.push(`	case "$state" in`), o.push(`		subcmd)`), o.push(`			subcmds=(`), appendZshCommandCandidates(o, i, `				`), o.push(`			)`), o.push(`			_describe 'command' subcmds`), o.push(`			;;`), o.push(`		args)`), o.push(`			case "$line[1]" in`);
		for (let e of i) {
			let t = [e.name, ...e.aliases].map(escapeZshCasePatternValue), r = e.commands.filter((e) => !e.hidden);
			if (o.push(`				${t.join(`|`)})`), r.length > 0) {
				let t = `${n}_${sanitizeShellIdentifier(e.name)}`;
				o.push(`					${t}`);
			} else {
				let t = a.find((t) => t.path.length === 1 && t.schema.name === e.name);
				if (t === void 0) throw new CLIError(`Missing completion node for command '${e.name}'`, { code: `UNEXPECTED_ERROR` });
				let n = buildZshFlagSpecsFromFlags(t.mergedFlags);
				if (n.length > 0) {
					o.push(`					_arguments \\`);
					for (let e = 0; e < n.length; e++) {
						let t = e < n.length - 1 ? ` \\` : ``;
						o.push(`						${n[e]}${t}`);
					}
				}
			}
			o.push(`					;;`);
		}
		o.push(`			esac`), o.push(`			;;`), o.push(`	esac`);
	} else {
		let e = buildZshFlagSpecsFromFlags({
			...r.rootFlags,
			...r.includeDefaultFlags ? r.defaultFlags : {}
		});
		o.push(`	_arguments \\`);
		for (let t = 0; t < e.length; t++) {
			let n = t < e.length - 1 ? ` \\` : ``;
			o.push(`		${e[t]}${n}`);
		}
	}
	return o.push(`}`), o.push(``), o.push(`compdef ${n} ${quoteShellArg(e.name)}`), o.push(``), o.join(`
`);
}
function emitZshGroupFunction(e, t, n, r) {
	e.push(`${t}() {`), e.push(`	local -a subcmds`), e.push(`	local line state`), e.push(``);
	let i = buildZshFlagSpecsFromFlags(r.mergedFlags);
	e.push(`	_arguments -C \\`);
	for (let t of i) e.push(`		${t} \\`);
	e.push(`		'1: :->subcmd' \\`), e.push(`		'*::arg:->args'`), e.push(``), e.push(`	case "$state" in`), e.push(`		subcmd)`), e.push(`			subcmds=(`), appendZshCommandCandidates(e, r.children, `				`), e.push(`			)`), e.push(`			_describe 'command' subcmds`), e.push(`			;;`), e.push(`		args)`), e.push(`			case "$line[1]" in`);
	for (let t of r.children) {
		let i = [t.name, ...t.aliases].map(escapeZshCasePatternValue), a = `${n}_${[...r.path, t.name].map(sanitizeShellIdentifier).join(`_`)}`;
		e.push(`				${i.join(`|`)})`), e.push(`					${a}`), e.push(`					;;`);
	}
	e.push(`			esac`), e.push(`			;;`), e.push(`	esac`), e.push(`}`), e.push(``);
}
function emitZshLeafFunction(e, t, n) {
	let r = buildZshFlagSpecsFromFlags(n.mergedFlags);
	if (e.push(`${t}() {`), r.length > 0) {
		e.push(`	_arguments \\`);
		for (let t = 0; t < r.length; t++) {
			let n = t < r.length - 1 ? ` \\` : ``;
			e.push(`		${r[t]}${n}`);
		}
	}
	e.push(`}`), e.push(``);
}
function appendZshCommandCandidates(e, t, n) {
	for (let r of t) {
		let t = resolvePlainHelpDescription(r.description ?? r.name);
		for (let i of [r.name, ...r.aliases]) e.push(`${n}${quoteShellArg(`${i}:${t}`)}`);
	}
}
function escapeZshCasePatternValue(e) {
	return /^[a-zA-Z0-9_\-.]+$/.test(e) ? e : e.replace(/\\/g, `\\\\`).replace(/'/g, `\\'`).replace(/"/g, `\\"`).replace(/`/g, "\\`").replace(/\|/g, `\\|`).replace(/\*/g, `\\*`).replace(/\?/g, `\\?`).replace(/\[/g, `\\[`).replace(/\]/g, `\\]`).replace(/\(/g, `\\(`).replace(/\)/g, `\\)`).replace(/\{/g, `\\{`).replace(/\}/g, `\\}`).replace(/\+/g, `\\+`).replace(/!/g, `\\!`).replace(/@/g, `\\@`).replace(/#/g, `\\#`).replace(/~/g, `\\~`).replace(/\s/g, (e) => e === ` ` ? `\\ ` : `\\${e}`);
}
function escapeZshDescription(e) {
	return e.replace(/\\/g, `\\\\`).replace(/\]/g, `\\]`);
}
function buildZshFlagSpecsFromFlags(e) {
	let t = [];
	for (let [n, r] of Object.entries(e)) {
		if (!acceptsArgv(r)) continue;
		let e = escapeZshDescription(r.description === void 0 ? n : resolvePlainHelpDescription(r.description)), i = `--${n}`, a = getFlagAliasNames(r, { kind: `short` }).map((e) => `-${e}`), o = getFlagAliasNames(r, { kind: `long` }).map((e) => `--${e}`), s = getVisibleNegatedName(n, r), c = s === void 0 ? [] : [`--${s}`], l = [
			...a,
			i,
			...o,
			...c
		], u = staticFlagCandidates(r), d = ``;
		if (flagExpectsValue(r) && (d = u === void 0 ? `:value:` : `:value:(${u.map(escapeZshEnumValue).join(` `)})`), l.length > 1) {
			let n = l.map(escapeZshCasePatternValue).join(`,`);
			t.push(`${quoteShellArg(`(${l.join(` `)})`)}{${n}}${quoteShellArg(`[${e}]${d}`)}`);
		} else t.push(quoteShellArg(`${i}[${e}]${d}`));
	}
	return t;
}
function escapeZshEnumValue(e) {
	return /^[a-zA-Z0-9_\-.]+$/.test(e) ? e : e.replace(/\\/g, `\\\\`).replace(/ /g, `\\ `).replace(/\(/g, `\\(`).replace(/\)/g, `\\)`);
}
function generateCompletion(e, t, n) {
	switch (t) {
		case `bash`: return generateBashCompletion(e, n);
		case `zsh`: return generateZshCompletion(e, n);
		case `fish`: return generateFishCompletion(e, n);
		case `powershell`: return generatePowerShellCompletion(e, n);
	}
}
// node_modules/@kjanat/dreamcli/dist/config-1dc301a0.mjs
function isPlainObject$1(e) {
	if (typeof e != `object` || !e || Array.isArray(e)) return !1;
	let t = Object.getPrototypeOf(e);
	return t === Object.prototype || t === null;
}
const jsonLoader = {
	extensions: [`json`],
	parse: (e) => {
		let t = JSON.parse(e);
		if (typeof t != `object` || !t || Array.isArray(t)) throw Error(`Config must be a JSON object`);
		return t;
	}
};
function joinPath$1(e, ...t) {
	let n = e.includes(`\\`) ? `\\` : `/`;
	return [e.endsWith(n) ? e.slice(0, -1) : e, ...t].join(n);
}
function ancestorDirs(e) {
	let t = e.includes(`\\`) ? `\\` : `/`, n = e;
	for (; n.length > 1 && n.endsWith(t) && !n.endsWith(`:${t}`);) n = n.slice(0, -1);
	let r = [n];
	for (;;) {
		let e = n.lastIndexOf(t);
		if (e < 0) break;
		let i = n.slice(0, e);
		if (i === `` ? i = t : /^[A-Za-z]:$/.test(i) && (i = `${i}${t}`), i === n) break;
		r.push(i), n = i;
	}
	return r;
}
function getExtension(e) {
	let t = e.lastIndexOf(`.`);
	return t <= Math.max(e.lastIndexOf(`/`), e.lastIndexOf(`\\`)) ? `` : e.slice(t + 1).toLowerCase();
}
function buildConfigSearchPaths(e, t) {
	let n = buildExtensionList(t.loaders), r = [];
	for (let i of ancestorDirs(t.baseDir)) {
		for (let t of n) r.push(joinPath$1(i, `.${e}.${t}`));
		for (let t of n) r.push(joinPath$1(i, `${e}.config.${t}`));
		for (let t of n) r.push(joinPath$1(i, `.config`, `${e}.${t}`));
	}
	for (let i of t.userConfigDirs) for (let t of n) r.push(joinPath$1(i, e, `config.${t}`));
	for (let i of t.systemConfigDirs ?? []) for (let t of n) r.push(joinPath$1(i, e, `config.${t}`));
	return r;
}
function buildExtensionList(e) {
	let t = /* @__PURE__ */ new Set(), n = [];
	for (let e of jsonLoader.extensions) {
		let r = e.toLowerCase();
		t.has(r) || (t.add(r), n.push(r));
	}
	if (e !== void 0) for (let r of e) for (let e of r.extensions) {
		let r = e.toLowerCase();
		t.has(r) || (t.add(r), n.push(r));
	}
	return n;
}
function buildLoaderMap(e) {
	let t = /* @__PURE__ */ new Map();
	for (let e of jsonLoader.extensions) t.set(e.toLowerCase(), jsonLoader);
	if (e !== void 0) for (let n of e) for (let e of n.extensions) t.set(e.toLowerCase(), n);
	return t;
}
async function discoverConfig(e, t, n) {
	let r = buildLoaderMap(n?.loaders), i = n?.configPath === void 0 ? n?.searchPaths ?? buildConfigSearchPaths(e, {
		baseDir: n?.baseDir ?? t.cwd,
		userConfigDirs: t.userConfigDirs ?? [t.configDir],
		systemConfigDirs: t.systemConfigDirs ?? [],
		...n?.loaders === void 0 ? {} : { loaders: n.loaders }
	}) : [n.configPath];
	for (let e of i) {
		let i = getExtension(e), a = r.get(i), o = ``, s;
		if (a && !(`parse` in a) && t.configFileExists) try {
			s = await t.configFileExists(e, n?.configPath !== void 0);
		} catch (t) {
			throw new CLIError(`Cannot access config file: ${e}`, {
				code: `CONFIG_READ_ERROR`,
				cause: t,
				details: { path: e }
			});
		}
		else {
			let n = await t.readFile(e);
			s = n !== null, n !== null && (o = n);
		}
		if (s) {
			if (a === void 0) throw new CLIError(`No loader registered for config format: .${i}`, {
				code: `CONFIG_UNKNOWN_FORMAT`,
				details: {
					path: e,
					extension: i
				},
				suggest: `Supported formats: ${[...r.keys()].join(`, `)}`
			});
			try {
				let n = `parse` in a ? a.parse(o) : await a.load(e, t);
				if (!isPlainObject$1(n)) throw Error(`Config loader must return a plain object`);
				return {
					found: !0,
					path: e,
					data: n,
					format: i
				};
			} catch (t) {
				throw new CLIError(`Failed to parse config file: ${e}`, {
					code: `CONFIG_PARSE_ERROR`,
					cause: t,
					details: {
						path: e,
						format: i,
						message: t instanceof Error ? t.message : String(t)
					},
					suggest: `parse` in a ? `Check the config file for syntax errors` : `Check that the config loader can load this file and returns a plain object`
				});
			}
		}
		if (n?.configPath !== void 0) throw new CLIError(`Config file not found: ${e}`, {
			code: `CONFIG_NOT_FOUND`,
			details: { path: e },
			suggest: `Create the config file or remove the --config flag`
		});
	}
	return { found: !1 };
}
// node_modules/@kjanat/dreamcli/dist/package-json-ebf7cc21.mjs
var package_json_exports = /* @__PURE__ */ __exportAll({
	discoverManifest: () => discoverManifest,
	inferCliName: () => inferCliName
});
function isPlainObject(e) {
	return typeof e == `object` && !!e && !Array.isArray(e);
}
function parentDir(e) {
	let t = e.lastIndexOf(`/`), n = e.lastIndexOf(`\\`), r = Math.max(t, n), i = n > t ? `\\` : `/`;
	if (r < 0) return;
	if (r === 0) return e.length > 1 ? i : void 0;
	let a = e.slice(0, r);
	if (a.length === 2 && a[1] === `:`) {
		let t = `${a}${i}`;
		return t === e ? void 0 : t;
	}
	return a;
}
function joinPath(e, t) {
	let n = e.includes(`\\`) ? `\\` : `/`;
	return e.endsWith(n) ? `${e}${t}` : `${e}${n}${t}`;
}
const DEFAULT_MANIFEST_FILES$1 = [`package.json`];
function manifestHasMetadata(e) {
	return e.name !== void 0 || e.version !== void 0 || e.description !== void 0 || e.bin !== void 0 || e.homepage !== void 0 || e.repository !== void 0;
}
async function discoverManifest(e, t = {}) {
	let n = t.files ?? DEFAULT_MANIFEST_FILES$1, r = t.startDir ?? e.cwd;
	for (; r !== void 0;) {
		for (let t of n) {
			let n = null;
			try {
				n = await e.readFile(joinPath(r, t));
			} catch {}
			if (n !== null) {
				let e = parsePackageJson(n);
				if (e !== null && manifestHasMetadata(e)) return e;
			}
		}
		r = parentDir(r);
	}
	return null;
}
function isJsonWhitespace(e) {
	return e === ` ` || e === `	` || e === `
` || e === `\r`;
}
function stripJsonc(e) {
	let t = ``, n = !1, r = !1;
	for (let i = 0; i < e.length; i += 1) {
		let a = e[i] ?? ``;
		if (n) t += a, r ? r = !1 : a === `\\` ? r = !0 : a === `"` && (n = !1);
		else if (a === `"`) n = !0, t += a;
		else if (a === `/` && e[i + 1] === `/`) {
			for (i += 2; i < e.length && e[i] !== `
`;) i += 1;
			--i;
		} else if (a === `/` && e[i + 1] === `*`) {
			for (i += 2; i < e.length && (e[i] !== `*` || e[i + 1] !== `/`);) i += 1;
			i += 1;
		} else t += a;
	}
	let i = ``;
	n = !1, r = !1;
	for (let e = 0; e < t.length; e += 1) {
		let a = t[e] ?? ``;
		if (n) i += a, r ? r = !1 : a === `\\` ? r = !0 : a === `"` && (n = !1);
		else if (a === `"`) n = !0, i += a;
		else {
			if (a === `,`) {
				let n = e + 1;
				for (; n < t.length && isJsonWhitespace(t[n] ?? ``);) n += 1;
				let r = t[n];
				if (r === `}` || r === `]`) continue;
			}
			i += a;
		}
	}
	return i;
}
function parsePackageJson(e) {
	let t;
	try {
		t = JSON.parse(e);
	} catch {
		try {
			t = JSON.parse(stripJsonc(e));
		} catch {
			return null;
		}
	}
	try {
		if (!isPlainObject(t)) return null;
		let e = typeof t.name == `string` ? t.name : void 0, n = typeof t.version == `string` ? t.version : void 0, r = typeof t.description == `string` ? t.description : void 0, i = parseBinField(t.bin), a = typeof t.homepage == `string` ? t.homepage : void 0, o = parseRepositoryField(t.repository);
		return {
			...e === void 0 ? {} : { name: e },
			...n === void 0 ? {} : { version: n },
			...r === void 0 ? {} : { description: r },
			...i === void 0 ? {} : { bin: i },
			...a === void 0 ? {} : { homepage: a },
			...o === void 0 ? {} : { repository: o }
		};
	} catch {
		return null;
	}
}
function parseBinField(e) {
	if (typeof e == `string`) return e;
	if (!isPlainObject(e)) return;
	let t = {};
	for (let [n, r] of Object.entries(e)) {
		if (typeof r != `string`) return;
		t[n] = r;
	}
	return t;
}
function parseRepositoryField(e) {
	if (typeof e == `string`) return e;
	if (!isPlainObject(e)) return;
	let t = typeof e.type == `string` ? e.type : void 0, n = typeof e.url == `string` ? e.url : void 0, r = typeof e.directory == `string` ? e.directory : void 0;
	if (t !== void 0 || n !== void 0 || r !== void 0) return {
		...t === void 0 ? {} : { type: t },
		...n === void 0 ? {} : { url: n },
		...r === void 0 ? {} : { directory: r }
	};
}
function inferCliName(e, t = {}) {
	if (typeof e.bin == `object`) {
		let t = Object.keys(e.bin);
		if (t.length > 0 && t[0] !== void 0) return t[0];
	}
	if (e.name !== void 0) {
		if (t.stripScope === !1) return e.name;
		let n = e.name.indexOf(`/`);
		return n >= 0 ? e.name.slice(n + 1) : e.name;
	}
}
// node_modules/@kjanat/dreamcli/dist/constants-7a082d70.mjs
const DEFINITION_SCHEMA_URL = `https://dreamcli.kjanat.dev/schemas/definition/v1.schema.json`;
// node_modules/@kjanat/dreamcli/dist/json-schema-e927de45.mjs
function resolveOptions(e) {
	return {
		includeHidden: e?.includeHidden ?? !0,
		includePrompts: e?.includePrompts ?? !0,
		envPrefix: e?.envPrefix
	};
}
function generateSchema(e, t, n) {
	let r = resolveOptions(t), i = r.envPrefix ?? e.envPrefix, a = t?.groupOrder ?? e.helpConfig?.groupOrder, o = n ?? {
		name: e.name,
		version: e.version
	}, s = e.defaultCommand !== void 0 && (r.includeHidden || !e.defaultCommand.hidden) ? serializeCommand(e.defaultCommand, r, o) : void 0;
	return {
		$schema: DEFINITION_SCHEMA_URL,
		schemaVersion: 1,
		name: e.name,
		...e.version === void 0 ? {} : { version: e.version },
		...e.description === void 0 ? {} : { description: resolvePlainHelpDescription(e.description) },
		...i === void 0 ? {} : { envPrefix: i },
		...a === void 0 ? {} : { groupOrder: [...a] },
		...s === void 0 ? {} : { defaultCommand: s },
		commands: e.commands.filter((e) => r.includeHidden || !e.hidden).map((e) => serializeCommand(e, r, o))
	};
}
function generateCommandSchema(e, t, n) {
	let r = n ?? {
		name: e.name,
		version: void 0
	}, i = resolveOptions(t);
	return {
		schemaVersion: 1,
		...i.envPrefix === void 0 ? {} : { envPrefix: i.envPrefix },
		...t?.groupOrder === void 0 ? {} : { groupOrder: [...t.groupOrder] },
		...serializeCommand(e, i, r)
	};
}
function serializeCommand(e, t, n) {
	let r = {};
	for (let [n, i] of Object.entries(e.flags)) r[n] = serializeFlag(i, t);
	return {
		name: e.name,
		...e.description === void 0 ? {} : { description: resolvePlainHelpDescription(e.description) },
		...e.details === void 0 ? {} : { details: resolvePlainHelpDescription(e.details) },
		...e.aliases.length > 0 ? { aliases: [...e.aliases] } : {},
		...e.hidden ? { hidden: !0 } : {},
		...e.examples.length > 0 ? { examples: e.examples.map((e) => serializeExample(e, n)) } : {},
		flags: r,
		...e.flagDeclarationOrder === void 0 ? {} : { flagDeclarationOrder: [...e.flagDeclarationOrder] },
		args: e.args.map((e) => serializeArgEntry(e, t)),
		...e.constraints?.length ? { constraints: e.constraints } : {},
		commands: e.commands.filter((e) => t.includeHidden || !e.hidden).map((e) => serializeCommand(e, t, n))
	};
}
function serializeFlag(e, t, n = !1) {
	let r = getFlagAliasNames(e), i = e.stringConstraints, a = e.pathChecks, o = e.negation, s = n || e.sensitive;
	return {
		kind: e.kind,
		presence: e.presence,
		...!s && isJsonSerializable(e.defaultValue) ? { defaultValue: e.defaultValue } : {},
		...e.defaultDescription === void 0 ? {} : { defaultDescription: e.defaultDescription },
		...e.sensitive ? { sensitive: !0 } : {},
		...r.length > 0 ? { aliases: [...r] } : {},
		...e.stdin === void 0 ? {} : { stdin: serializeStdin(e.stdin) },
		...e.envVar === void 0 ? {} : { envVar: e.envVar },
		...e.envIndexed === void 0 ? {} : { envIndexed: serializeEnvIndexed(e.envIndexed) },
		...e.envAbsolute ? { envAbsolute: !0 } : {},
		...e.envEmpty === void 0 ? {} : { envEmpty: e.envEmpty },
		...e.configPath === void 0 ? {} : { configPath: e.configPath },
		...e.description === void 0 ? {} : { description: resolvePlainHelpDescription(e.description) },
		...e.group === void 0 ? {} : { group: e.group },
		...e.advanced ? { advanced: !0 } : {},
		...e.completionValues === void 0 ? {} : { completionValues: [...e.completionValues] },
		...e.enumValues === void 0 ? {} : { enumValues: [...e.enumValues] },
		...e.numberConstraints === void 0 ? {} : { numberConstraints: { ...e.numberConstraints } },
		...i === void 0 ? {} : { stringConstraints: serializeStringConstraints(i) },
		...e.elementSchema === void 0 ? {} : { elementSchema: serializeFlag(e.elementSchema, t, s) },
		...e.separator === void 0 ? {} : { separator: e.separator },
		...e.split === void 0 ? {} : { split: serializeSplit(e.split) },
		...e.duplicateKeys === `last` ? {} : { duplicateKeys: e.duplicateKeys },
		...e.unique ? { unique: !0 } : {},
		...a === void 0 ? {} : { pathChecks: serializePathChecks(a) },
		...e.valueHint === void 0 ? {} : { valueHint: e.valueHint },
		...t.includePrompts && e.prompt !== void 0 ? { prompt: serializePrompt(e.prompt) } : {},
		...e.deprecated === void 0 ? {} : { deprecated: e.deprecated },
		...e.propagate ? { propagate: !0 } : {},
		...o === void 0 ? {} : { negation: {
			...o.alias === void 0 ? {} : { alias: o.alias },
			...o.hidden ? { hidden: !0 } : {}
		} },
		...e.duplicates === `last` ? {} : { duplicates: e.duplicates },
		...e.allowHyphenValues ? { allowHyphenValues: !0 } : {},
		...e.separateValue === !0 ? { separateValue: !0 } : {},
		...e.variadic === !0 ? { variadic: !0 } : {}
	};
}
function serializeStringConstraints(e) {
	let t = e.pattern;
	return {
		...e.nonEmpty === void 0 ? {} : { nonEmpty: e.nonEmpty },
		...e.minLength === void 0 ? {} : { minLength: e.minLength },
		...e.maxLength === void 0 ? {} : { maxLength: e.maxLength },
		...t === void 0 ? {} : { pattern: {
			source: t.source,
			flags: t.flags
		} }
	};
}
function serializeEnvIndexed(e) {
	return e.fields === void 0 ? {
		count: e.count,
		value: e.value
	} : {
		count: e.count,
		fields: { ...e.fields }
	};
}
function serializePathChecks(e) {
	return {
		mustExist: e.mustExist,
		...e.type === void 0 ? {} : { type: e.type },
		...e.create ? { create: !0 } : {}
	};
}
function serializeArgEntry(e, t) {
	return {
		name: e.name,
		...serializeArgValue(e.schema, t)
	};
}
function serializeArgValue(e, t) {
	let n = e.stringConstraints, r = e.pathChecks;
	return {
		kind: e.kind,
		presence: e.presence,
		...e.variadic ? { variadic: !0 } : {},
		...e.stdin === void 0 ? {} : { stdin: serializeStdin(e.stdin) },
		...!e.sensitive && isJsonSerializable(e.defaultValue) ? { defaultValue: e.defaultValue } : {},
		...e.defaultDescription === void 0 ? {} : { defaultDescription: e.defaultDescription },
		...e.sensitive ? { sensitive: !0 } : {},
		...e.description === void 0 ? {} : { description: resolvePlainHelpDescription(e.description) },
		...e.group === void 0 ? {} : { group: e.group },
		...e.envVar === void 0 ? {} : { envVar: e.envVar },
		...e.envIndexed === void 0 ? {} : { envIndexed: serializeEnvIndexed(e.envIndexed) },
		...e.envAbsolute ? { envAbsolute: !0 } : {},
		...e.envEmpty === void 0 ? {} : { envEmpty: e.envEmpty },
		...e.configPath === void 0 ? {} : { configPath: e.configPath },
		...e.enumValues === void 0 ? {} : { enumValues: [...e.enumValues] },
		...e.elementSchema === void 0 ? {} : { elementSchema: serializeArgElementValue(e.elementSchema) },
		...e.numberConstraints === void 0 ? {} : { numberConstraints: { ...e.numberConstraints } },
		...n === void 0 ? {} : { stringConstraints: serializeStringConstraints(n) },
		...r === void 0 ? {} : { pathChecks: serializePathChecks(r) },
		...e.valueHint === void 0 ? {} : { valueHint: e.valueHint },
		...e.separator === void 0 ? {} : { separator: e.separator },
		...e.split === void 0 ? {} : { split: serializeSplit(e.split) },
		...e.duplicateKeys === `last` ? {} : { duplicateKeys: e.duplicateKeys },
		...e.unique ? { unique: !0 } : {},
		...t.includePrompts && e.prompt !== void 0 ? { prompt: serializePrompt(e.prompt) } : {},
		...e.deprecated === void 0 ? {} : { deprecated: e.deprecated }
	};
}
function serializeArgElementValue(e) {
	if (e.kind === `keyValue`) throw TypeError(`Arg element schema kind 'keyValue' is not supported`);
	return {
		kind: e.kind,
		presence: `required`,
		...e.enumValues === void 0 ? {} : { enumValues: [...e.enumValues] },
		...e.numberConstraints === void 0 ? {} : { numberConstraints: { ...e.numberConstraints } },
		...e.stringConstraints === void 0 ? {} : { stringConstraints: serializeStringConstraints(e.stringConstraints) },
		...e.pathChecks === void 0 ? {} : { pathChecks: serializePathChecks(e.pathChecks) },
		...e.valueHint === void 0 ? {} : { valueHint: e.valueHint }
	};
}
function serializeSplit(e) {
	return {
		...e.env === void 0 ? {} : { env: { ...e.env } },
		...e.stdin === void 0 ? {} : { stdin: { ...e.stdin } }
	};
}
function serializeStdin(e) {
	return {
		when: e.when,
		consume: e.consume,
		trim: e.trim,
		...e.argv === !1 ? { argv: !1 } : {}
	};
}
function serializePrompt(e) {
	let t = { ...e.sensitive === !0 || e.kind === `password` ? { sensitive: !0 } : {} };
	switch (e.kind) {
		case `input`: return {
			kind: e.kind,
			message: e.message,
			...t,
			...e.empty === void 0 ? {} : { empty: e.empty },
			...e.trim === void 0 ? {} : { trim: e.trim },
			...e.placeholder === void 0 ? {} : { placeholder: e.placeholder }
		};
		case `password`: return {
			kind: e.kind,
			message: e.message,
			...t,
			...e.empty === void 0 ? {} : { empty: e.empty }
		};
		case `select`: return {
			kind: e.kind,
			message: e.message,
			...t,
			...e.choices === void 0 ? {} : { choices: e.choices.map(serializeChoice) }
		};
		case `multiselect`: return {
			kind: e.kind,
			message: e.message,
			...t,
			...e.choices === void 0 ? {} : { choices: e.choices.map(serializeChoice) },
			...e.min === void 0 ? {} : { min: e.min },
			...e.max === void 0 ? {} : { max: e.max }
		};
		case `confirm`: return {
			kind: e.kind,
			message: e.message,
			...t
		};
	}
}
function serializeChoice(e) {
	return {
		value: e.value,
		...e.label === void 0 ? {} : { label: e.label },
		...e.description === void 0 ? {} : { description: e.description }
	};
}
function serializeExample(e, t) {
	return {
		command: resolveExampleCommand(e.command, t),
		...e.description === void 0 ? {} : { description: e.description }
	};
}
function isJsonSerializable(e, t = /* @__PURE__ */ new WeakSet()) {
	if (e === void 0) return !1;
	if (e === null) return !0;
	let n = typeof e;
	if (n === `string` || n === `boolean`) return !0;
	if (n === `number`) return Number.isFinite(e);
	if (n === `function` || n === `symbol` || n === `bigint`) return !1;
	if (Array.isArray(e)) {
		if (t.has(e)) return !1;
		t.add(e);
		try {
			return e.every((e) => isJsonSerializable(e, t));
		} finally {
			t.delete(e);
		}
	}
	if (n === `object`) {
		let n = e;
		if (!isPlainJsonObject(n) || t.has(n)) return !1;
		t.add(n);
		try {
			return Object.values(n).every((e) => isJsonSerializable(e, t));
		} finally {
			t.delete(n);
		}
	}
	return !1;
}
function isPlainJsonObject(e) {
	let t = Object.getPrototypeOf(e);
	return t === Object.prototype || t === null;
}
// node_modules/@kjanat/dreamcli/dist/session-5abd6f18.mjs
function createPromptSession(e) {
	let t = !1;
	return { ask: async (n) => {
		if (t) throw new CLIError(`A prompt is already active in this session`, { code: `PROMPT_BUSY` });
		if (e.prompter === void 0) throw new CLIError(`Interactive input is unavailable`, {
			code: `PROMPT_UNAVAILABLE`,
			suggest: `Supply input through command arguments, environment, or config, or run in an interactive terminal`
		});
		t = !0;
		try {
			let t = resolvePromptConfig(n, void 0), r = { ...t };
			(r.kind === `input` || r.kind === `password`) && (delete r.validate, r.empty = `accept`, r.kind === `input` && (r.trim = !1, r.default !== void 0 && (r.sensitive || (r.placeholder = [r.placeholder, `default: ${r.default}`].filter((e) => e !== void 0).join(`, `)), delete r.default)));
			for (let i = 0; i < 10; i++) {
				let i = await e.prompter.promptOne(r);
				if (!i.answered) throw i.reason === `invalid` ? new CLIError(`Too many invalid prompt answers`, {
					code: `PROMPT_INVALID`,
					exitCode: 2
				}) : new PromptCancelledError();
				let a = i.value, o;
				if (n.kind === `input` || n.kind === `password`) {
					if (typeof a != `string`) o = `Please enter text.`;
					else {
						let e = await prepareTextAnswer(n, a);
						e.ok ? a = e.value : o = e.message;
					}
				} else if (n.kind === `confirm`) typeof a != `boolean` && (o = `Please answer yes or no.`);
				else {
					let e = t.kind === `select` || t.kind === `multiselect` ? t.choices : [];
					if (n.kind === `select`) e.some((e) => e.value === a) || (o = `Please select an available choice.`);
					else if (!Array.isArray(a) || !a.every((t) => e.some((e) => e.value === t))) o = `Please select available choices.`;
					else {
						let e = [...new Set(a)];
						a = e, n.min !== void 0 && e.length < n.min && (o = `Please select at least ${n.min}.`), n.max !== void 0 && e.length > n.max && (o = `Please select at most ${n.max}.`);
					}
				}
				if (o === void 0) return a;
				e.write?.(`${o}
`);
			}
			throw new CLIError(`Too many invalid prompt answers`, {
				code: `PROMPT_INVALID`,
				exitCode: 2
			});
		} finally {
			t = !1;
		}
	} };
}
// node_modules/@kjanat/dreamcli/dist/terminal-5daaac2a.mjs
function createTerminalPrompter(e, t, n) {
	return { promptOne(r) {
		switch (r.kind) {
			case `confirm`: return promptConfirm(r, e, t);
			case `input`: return promptInput(r, e, t);
			case `password`: {
				let e = n?.readSecret;
				return e === void 0 ? Promise.reject(new CLIError(`Hidden password input is unavailable`, {
					code: `PROMPT_UNSUPPORTED`,
					suggest: `Use a runtime adapter or prompt engine with hidden-input support`
				})) : promptInput(r, async () => {
					try {
						let t = await e();
						if (t === null) throw new PromptCancelledError(`eof`);
						return t;
					} finally {
						t(`
`);
					}
				}, t);
			}
			case `select`: return promptSelect(r, e, t);
			case `multiselect`: return promptMultiselect(r, e, t);
		}
	} };
}
async function promptConfirm(e, t, n) {
	let r = e.default ?? !0, i = 0;
	for (; i < 10;) {
		let a = e.sensitive ? `(y/n)` : r ? `(Y/n)` : `(y/N)`;
		n(`${e.message} ${a} `);
		let o = await t();
		if (o === null) return { answered: !1 };
		let s = o.trim().toLowerCase();
		if (s === ``) return {
			answered: !0,
			value: r
		};
		if (s === `y` || s === `yes`) return {
			answered: !0,
			value: !0
		};
		if (s === `n` || s === `no`) return {
			answered: !0,
			value: !1
		};
		n(`Please answer y or n.
`), i += 1;
	}
	return n(`Too many invalid attempts.
`), {
		answered: !1,
		reason: `invalid`
	};
}
async function promptInput(e, t, n) {
	let r = 0, i = [];
	e.kind === `input` && e.placeholder !== void 0 && i.push(e.placeholder), e.kind === `input` && e.default !== void 0 && !e.sensitive && i.push(`default: ${e.default}`);
	let a = i.length > 0 ? ` (${i.join(`, `)})` : ``;
	for (; r < 10;) {
		n(`${e.message}${a}: `);
		let i = await t();
		if (i === null) return { answered: !1 };
		let o = await prepareTextAnswer(e, i);
		if (o.ok) return {
			answered: !0,
			value: o.value
		};
		n(`${o.message}
`), r += 1;
	}
	if (e.kind === `password`) throw new CLIError(`Too many invalid prompt answers`, {
		code: `PROMPT_INVALID`,
		exitCode: 2
	});
	return n(`Too many invalid attempts.
`), {
		answered: !1,
		reason: `invalid`
	};
}
async function promptSelect(e, t, n) {
	let r = 0;
	for (; r < 10;) {
		n(`${e.message}
`);
		for (let t = 0; t < e.choices.length; t += 1) {
			let r = e.choices[t];
			if (r === void 0) continue;
			let i = r.label ?? r.value, a = r.description === void 0 ? `` : ` - ${r.description}`;
			n(`  ${t + 1}) ${i}${a}
`);
		}
		n(`Enter number: `);
		let i = await t();
		if (i === null) return { answered: !1 };
		let a = Number(i.trim());
		if (Number.isNaN(a) || !Number.isInteger(a) || a < 1 || a > e.choices.length) {
			n(`Please enter a number between 1 and ${e.choices.length}.
`), r += 1;
			continue;
		}
		let o = e.choices[a - 1];
		if (o === void 0) r += 1;
		else return {
			answered: !0,
			value: o.value
		};
	}
	return n(`Too many invalid attempts.
`), {
		answered: !1,
		reason: `invalid`
	};
}
async function promptMultiselect(e, t, n) {
	let r = 0;
	for (; r < 10;) {
		n(`${e.message}
`);
		for (let t = 0; t < e.choices.length; t += 1) {
			let r = e.choices[t];
			if (r === void 0) continue;
			let i = r.label ?? r.value, a = r.description === void 0 ? `` : ` - ${r.description}`;
			n(`  ${t + 1}) ${i}${a}
`);
		}
		n(`Enter numbers separated by commas (e.g. 1,3${e.min === void 0 ? `` : `, min: ${e.min}`}${e.max === void 0 ? `` : `, max: ${e.max}`}): `);
		let i = await t();
		if (i === null) return { answered: !1 };
		let a = i.trim();
		if (a === ``) {
			if (e.min !== void 0 && e.min > 0) {
				n(`Please select at least ${e.min}.
`), r += 1;
				continue;
			}
			return {
				answered: !0,
				value: []
			};
		}
		let o = a.split(`,`).map((e) => e.trim()), s = [], c = !0;
		for (let t of o) {
			let r = Number(t);
			if (Number.isNaN(r) || !Number.isInteger(r) || r < 1 || r > e.choices.length) {
				n(`Invalid selection '${t}'. Use numbers between 1 and ${e.choices.length}.
`), c = !1;
				break;
			}
			s.push(r);
		}
		if (!c) {
			r += 1;
			continue;
		}
		let l = [...new Set(s)];
		if (e.min !== void 0 && l.length < e.min) n(`Please select at least ${e.min}.
`), r += 1;
		else if (e.max !== void 0 && l.length > e.max) n(`Please select at most ${e.max}.
`), r += 1;
		else return {
			answered: !0,
			value: l.map((t) => e.choices[t - 1]?.value ?? ``)
		};
	}
	return n(`Too many invalid attempts.
`), {
		answered: !1,
		reason: `invalid`
	};
}
// node_modules/@kjanat/dreamcli/dist/test-prompter-5bbdb9ae.mjs
const PROMPT_CANCEL = Symbol.for(`dreamcli.prompt.cancel`);
function createTestPrompter(e, t) {
	let n = 0;
	return { async promptOne(r) {
		for (let i = 0; i < 10; i++) {
			if (n >= e.length) return t?.onExhausted === `cancel` ? Promise.resolve({ answered: !1 }) : Promise.reject(/* @__PURE__ */ Error(`Test prompter exhausted: expected at most ${e.length} prompts, got prompt #${n + 1}`));
			let i = e[n];
			if (n += 1, i === PROMPT_CANCEL) {
				if (r.kind === `password`) throw new PromptCancelledError();
				return Promise.resolve({ answered: !1 });
			}
			if ((r.kind === `input` || r.kind === `password`) && typeof i == `string`) {
				let e = await prepareTextAnswer(r, i);
				if (!e.ok && (r.kind === `password` || e.reason !== `validation`)) continue;
				return e.ok ? {
					answered: !0,
					value: e.value
				} : { answered: !1 };
			}
			return Promise.resolve({
				answered: !0,
				value: i
			});
		}
		if (r.kind !== `password`) return {
			answered: !1,
			reason: `invalid`
		};
		throw new CLIError(`Too many invalid prompt answers`, {
			code: `PROMPT_INVALID`,
			exitCode: 2
		});
	} };
}
// node_modules/@kjanat/dreamcli/dist/bundle-features.mjs
const loadCompletion = async () => generateCompletion;
const loadDynamicCompletion = async () => completeRequest;
const loadConfig = async () => discoverConfig;
const loadManifest = async () => package_json_exports;
const loadJsonSchema = async () => ({
	generateSchema,
	generateCommandSchema
});
const loadPromptSession = async () => createPromptSession;
const loadTerminal = async () => createTerminalPrompter;
const loadTestPrompter = async () => createTestPrompter;
// node_modules/@kjanat/dreamcli/dist/execution-fd8c9df8.mjs
async function executeCommand(e, t) {
	let { command: n, meta: r, options: i, out: a, schema: o } = e;
	t || clearRequestedExitCode(a);
	let s = [];
	try {
		let c = t ? void 0 : commandHelpMode(e);
		if (c !== void 0) {
			if (a.jsonMode || i?.jsonMode === !0) {
				let { generateCommandSchema: e } = await loadJsonSchema();
				return a.json(e(o, {
					envPrefix: i?.envPrefix,
					groupOrder: i?.help?.groupOrder
				}, {
					name: i?.help?.binName ?? o.name,
					version: i?.help?.version
				})), {
					exitCode: 0,
					error: void 0
				};
			}
			let e = i?.flags?.caseParity ?? i?.help?.caseParity, t = i?.help?.width ?? a.terminalSize?.columns, n = {
				...i?.help,
				...t === void 0 ? {} : { width: t },
				...c === `all` ? { showAdvanced: !0 } : {},
				...i?.envPrefix !== void 0 && i.help?.envPrefix === void 0 ? { envPrefix: i.envPrefix } : {},
				...e === void 0 ? {} : { caseParity: e }
			}, r = n.colors === void 0 ? {
				...n,
				colors: a.color
			} : n;
			if (typeof c == `object`) {
				let e = formatHelpTopic(o, c.group, r);
				if (e === void 0) throw new CLIError(`Help topic '${c.name}' has no flags in group '${c.group}'`, {
					code: `INVALID_SCHEMA`,
					details: {
						command: o.name,
						topic: c.name,
						group: c.group
					}
				});
				a.log(e);
			} else a.log(formatHelp(o, r));
			return {
				exitCode: 0,
				error: void 0
			};
		}
		let l = n.handler;
		if (l === void 0) {
			let e = missingActionError(o);
			return a.error(e.message), {
				exitCode: 1,
				error: e
			};
		}
		let u = t ?? await prepareCommandInputs(e);
		if (u.kind === `command-error`) throw u.error;
		let { resolved: d, parse: f, effectivePrompter: p } = u;
		s = d.skippedPathChecks;
		let m = {
			parse: f,
			args: d.args,
			flags: d.flags,
			deprecations: d.deprecations,
			skippedPathChecks: s,
			command: o,
			meta: r,
			out: a
		};
		await runResolvedHooks(i?.plugins, `afterResolve`, m), (o.constraints !== void 0 || o.validators !== void 0) && await validateCommandInputs(o, d);
		for (let e of d.deprecations) a.warn(formatDeprecation(e));
		await runResolvedHooks(i?.plugins, `beforeAction`, m);
		let h;
		return await executeWithExecutionSteps(n, l, d, f, a, r, async (e) => (a.stopActive(), h ??= loadPromptSession().then((e) => e({
			...p === void 0 ? {} : { prompter: p },
			write: (e) => a.error(e.replace(/\n$/, ``))
		})), (await h).ask(e))), await runResolvedHooks(i?.plugins, `afterAction`, m), {
			exitCode: getRequestedExitCode(a) ?? 0,
			error: void 0,
			skippedPathChecks: s
		};
	} catch (e) {
		let t = asCLIError(e);
		return i?.jsonMode === !0 ? a.json({ error: t.toJSON() }) : (a.error(t.message), t.suggest !== void 0 && a.error(`Suggestion: ${t.suggest}`)), {
			exitCode: t.exitCode,
			error: t,
			skippedPathChecks: s
		};
	} finally {
		a.stopActive(), clearRequestedExitCode(a);
	}
}
function commandHelpMode({ options: e, argv: t, schema: n }) {
	return builtinEnabled(e?.builtins, `help`) ? requestedHelpMode(t, n.helpTopics) : void 0;
}
function missingActionError(e) {
	return new CLIError(`Command '${e.name}' has no action handler`, {
		code: `NO_ACTION`,
		suggest: `Add an .action() handler to the '${e.name}' command`
	});
}
function asCLIError(e) {
	return e instanceof CLIError ? e : new CLIError(`Unexpected error: ${e instanceof Error ? e.message : String(e)}`, {
		code: `UNEXPECTED_ERROR`,
		cause: e
	});
}
async function prepareCommandInputs({ argv: e, meta: t, options: n, out: r, schema: i }) {
	let a;
	try {
		let o = await prepareCommandArgv(n?.plugins, {
			argv: e,
			command: i,
			meta: t,
			out: r
		}), { parsed: s, context: c } = parseForExecution(i, o.argv, o.metadata, n?.flags);
		a = c;
		let l = n?.readStdin && !pendingFlagErrors(s.flags)?.size && invocationSelectsStdin(i.flags, i.args, s) ? await n.readStdin() : n?.stdinData, u = n?.prompter ?? await scriptedPrompter(n?.answers);
		return {
			kind: `prepared`,
			resolved: await resolve(i, s, {
				...l === void 0 ? {} : { stdinData: l },
				...n?.env === void 0 ? {} : { env: n.env },
				...n?.config === void 0 ? {} : { config: n.config },
				...u === void 0 ? {} : { prompter: u },
				...n?.stat === void 0 ? {} : { stat: n.stat },
				...n?.mkdir === void 0 ? {} : { mkdir: n.mkdir },
				...n?.pathChecks === void 0 ? {} : { pathChecks: n.pathChecks },
				...n?.envPrefix === void 0 ? {} : { envPrefix: n.envPrefix }
			}),
			parse: a,
			effectivePrompter: u
		};
	} catch (e) {
		return {
			kind: `command-error`,
			stage: a === void 0 || e instanceof ParseError ? `parse` : `resolve`,
			error: asCLIError(e),
			...a ? { parse: a } : {}
		};
	}
}
async function scriptedPrompter(e) {
	if (e !== void 0) return (await loadTestPrompter())(e);
}
const emptyMetadata = Object.freeze({ __proto__: null });
async function prepareCommandArgv(e, t) {
	let n = t.argv, r = emptyMetadata;
	if (!e?.length) return {
		argv: n,
		metadata: r
	};
	for (let { hooks: n } of e) {
		let { beforeParse: e } = n;
		e !== void 0 && await e(t);
	}
	for (let { hooks: i } of e) {
		if (!i.transformArgv) continue;
		n === t.argv && (n = Object.freeze(sliceArgv(n, 0)));
		let e = await i.transformArgv({
			...t,
			argv: n,
			metadata: r
		});
		e?.argv !== void 0 && e.argv !== n && (n = Object.freeze(copyTransformedArgv(n, e.argv))), e?.metadata !== void 0 && (r = Object.freeze({
			__proto__: null,
			...r,
			...e.metadata
		}));
	}
	return {
		argv: n,
		metadata: r
	};
}
async function runResolvedHooks(e, t, n) {
	if (e !== void 0) for (let r of e) {
		let e = r.hooks[t];
		e !== void 0 && await e(n);
	}
}
async function executeWithExecutionSteps(e, t, n, r, i, a, o) {
	let s = e.steps, { args: c, flags: l } = n, u = {
		args: c,
		flags: l,
		sources: n.provenance,
		parse: r,
		out: i,
		meta: a,
		ask: o
	}, d = async (e) => {
		await t({
			...u,
			ctx: e
		});
	};
	for (let e = s.length - 1; e >= 0; e--) {
		let t = s[e];
		if (t === void 0) continue;
		let n = d;
		switch (t.kind) {
			case `derive`:
				d = async (e) => {
					let r = await t.handler({
						...u,
						ctx: e
					});
					if (r === void 0) await n(e);
					else {
						if (typeof r != `object` || !r || Array.isArray(r)) throw new CLIError(`derive() must return an object or undefined`, {
							code: `INVALID_BUILDER_STATE`,
							suggest: `Return an object to add context, or return nothing for validation-only derive handlers`
						});
						await n({
							...e,
							...r
						});
					}
				};
				break;
			case `middleware`: d = async (e) => {
				await t.handler({
					...u,
					ctx: e,
					next: async (t) => {
						await n({
							...e,
							...t
						});
					}
				});
			};
		}
	}
	await d({});
}
function buildRunResult(e, t) {
	return {
		exitCode: e.exitCode,
		stdout: t.stdout,
		stderr: t.stderr,
		activity: t.activity,
		error: e.error,
		skippedPathChecks: e.skippedPathChecks ?? []
	};
}
function formatDeprecation(e) {
	let t = e.kind === `flag` ? `flag --${e.name}` : `argument <${e.name}>`;
	return typeof e.message == `string` ? `Warning: ${t} is deprecated: ${e.message}` : `Warning: ${t} is deprecated`;
}
const PRECHECK_OUTPUT = {
	jsonMode: !1,
	isTTY: !1,
	verbosity: `normal`
};
function commandInvocationNeedsStdin(e, t, n, r) {
	if (builtinEnabled(r, `help`) && requestsHelp(t, e.helpTopics)) return !1;
	try {
		let r = parse$1(e, t, n);
		return invocationSelectsStdin(e.flags, e.args, r);
	} catch (e) {
		if (e instanceof ParseError) return !1;
		throw e;
	}
}
function invocationNeedsStdin(e, t, n) {
	let r = planInvocation({
		schema: e,
		compiled: t,
		argv: n,
		help: { binName: e.name },
		output: PRECHECK_OUTPUT
	});
	switch (r.kind) {
		case `match`: return commandInvocationNeedsStdin(r.plan.mergedSchema, r.plan.argv, e.flagSettings, e.builtins);
		case `dispatch-error`:
		case `needs-subcommand`:
		case `root-help`:
		case `root-version`:
		case `root-completions`: return !1;
	}
}
function isCompletionsInvocation(e, t, n) {
	if (!e.hasBuiltInCompletions) return !1;
	let r = planInvocation({
		schema: e,
		compiled: t,
		argv: n,
		help: { binName: e.name },
		output: PRECHECK_OUTPUT
	});
	return r.kind === `root-completions` || r.kind === `match` && r.plan.command.schema.name === `completions`;
}
async function discoverManifestData(e, t) {
	let { discoverManifest: n } = await loadManifest();
	return n(e, {
		...t.from === void 0 ? {} : { startDir: t.from },
		files: t.files
	});
}
async function inferManifestCliName(e, t) {
	let { inferCliName: n } = await loadManifest();
	return n(e, { stripScope: t });
}
async function applyPackageJsonDiscovery(e, t, n, r) {
	let i = e.packageJsonSettings, a = i !== void 0 && !r ? await (async () => {
		let n = i.data ?? await discoverManifestData(t, i);
		if (n === null) return e;
		let r = i.inferName ? await inferManifestCliName(n, i.stripScope) : void 0;
		return {
			...e,
			...e.version === void 0 && n.version !== void 0 ? { version: n.version } : {},
			...e.description === void 0 && n.description !== void 0 ? { description: n.description } : {},
			...r === void 0 ? {} : { name: r },
			helpLinks: deriveHelpLinks(e.helpLinks, n, e.version ?? n.version)
		};
	})() : e;
	return n === void 0 ? a : {
		...a,
		name: n
	};
}
function runtimeReservedFlagCollision(e, t, n, r) {
	let i = e.configSettings?.noConfigFlag === !0, a = i && t.flagSettings?.caseParity === !1 && r?.caseParity !== !1;
	if (e.version !== t.version || a) try {
		assertNoReservedFlagCollisions(e.version, [n.defaultCommand?.schema, ...n.commands.map((e) => e.schema)], e.builtins, i, r, e.versionAlias);
		return;
	} catch (e) {
		if (e instanceof CLIError) return e;
		throw e;
	}
}
async function loadRuntimeConfig(e, t, n, r, i) {
	if (e.configSettings === void 0 || r || i !== void 0) return i;
	try {
		let r = await (await loadConfig())(e.configSettings.appName, t, {
			...n === void 0 ? {} : { configPath: n },
			...e.configSettings.loaders === void 0 ? {} : { loaders: e.configSettings.loaders }
		});
		return r.found ? r.data : void 0;
	} catch (e) {
		if (e instanceof CLIError) return e;
		throw e;
	}
}
function createLazyTerminalPrompter(e) {
	let t;
	return { async promptOne(n) {
		return t ??= loadTerminal().then((t) => t(e.stdin, e.stderr, e.readSecret === void 0 ? {} : { readSecret: e.readSecret })), (await t).promptOne(n);
	} };
}
async function prepareRuntimePreflight(e) {
	let t = invocationArgv(e.adapter.argv.slice(2), e.compiled, {
		...e.schema,
		flagSettings: e.options?.flags ?? e.schema.flagSettings
	}, e.schema.helpConfig?.outputFlags, !0), { configPath: n, filteredArgv: r, skipDiscovery: i, error: a } = e.schema.configSettings === void 0 ? {
		configPath: void 0,
		filteredArgv: t,
		skipDiscovery: void 0,
		error: void 0
	} : extractConfigFlag(t, e.schema.configSettings.noConfigFlag), o = readRootOutputFlags(r, e.schema.builtins), s = resolveRootJsonMode(o, e.options?.jsonMode);
	if (a !== void 0) return {
		kind: `startup-error`,
		error: a,
		jsonMode: s
	};
	let c = resolveRootVerbosity(o, e.options?.verbosity) ?? `normal`, l = isCompletionsInvocation(e.schema, e.compiled, r), u = await applyPackageJsonDiscovery(e.schema, e.adapter, e.inheritedName, l), d = runtimeReservedFlagCollision(u, e.schema, e.compiled, e.options?.flags ?? e.schema.flagSettings);
	if (d !== void 0) return {
		kind: `startup-error`,
		error: d,
		jsonMode: s
	};
	let f = u.configSettings !== void 0 && isPlannedHelp(planInvocationWithHelpOutput({
		schema: {
			...u,
			flagSettings: e.options?.flags ?? u.flagSettings
		},
		compiled: e.compiled,
		argv: r,
		help: { binName: u.name },
		output: PRECHECK_OUTPUT
	}, u.helpConfig?.outputFlags).plan, u.builtins), p = i || f ? e.options?.config : await loadRuntimeConfig(u, e.adapter, n, l, e.options?.config);
	if (p instanceof CLIError) return {
		kind: `startup-error`,
		error: p,
		jsonMode: s
	};
	let m = e.options?.prompter === void 0 && e.options?.answers === void 0 && e.adapter.stdinIsTTY ? createLazyTerminalPrompter(e.adapter) : void 0, h = e.options?.stdinData === void 0 && e.compiled.plugins.some(({ hooks: e }) => e.transformArgv !== void 0), g = !h && e.options?.stdinData === void 0 && invocationNeedsStdin(u, e.compiled, r) ? await e.adapter.readStdin() : e.options?.stdinData;
	return {
		kind: `ready`,
		schema: u,
		filteredArgv: r,
		inputs: {
			env: e.options?.env ?? e.adapter.env,
			isTTY: e.options?.isTTY ?? e.adapter.isTTY,
			jsonMode: s,
			verbosity: c,
			stat: e.options?.stat ?? e.adapter.stat,
			mkdir: e.options?.mkdir ?? e.adapter.mkdir,
			...g === void 0 ? {} : { stdinData: g },
			...h ? { readStdin: () => e.adapter.readStdin() } : {},
			...e.options?.prompter === void 0 ? m === void 0 ? {} : { prompter: m } : { prompter: e.options.prompter },
			...p === void 0 ? {} : { config: p }
		}
	};
}
const COMPLETIONS_FLAG_NAME = `completions`;
function commandReservesCompletionsFlag(e) {
	for (let [t, n] of Object.entries(e.flags)) if (acceptsArgv(n) && (t === COMPLETIONS_FLAG_NAME || getFlagAliasNames(n, {
		kind: `long`,
		includeHidden: !0
	}).includes(COMPLETIONS_FLAG_NAME) || getFlagNegatedName(t, n) === COMPLETIONS_FLAG_NAME)) return !0;
	return e.commands.some(commandReservesCompletionsFlag);
}
function assertNoCompletionsFlagCollision(e, t) {
	if (t === `hidden` && commandRoutes(e).includes(COMPLETIONS_FLAG_NAME)) throw new CLIError(`Command route 'completions' conflicts with the hidden completions alias`, {
		code: `DUPLICATE_COMMAND`,
		suggest: `Remove alias: 'hidden' or rename the command route`
	});
	if (commandReservesCompletionsFlag(e)) throw new CLIError(`Command '${e.name}' defines a '--${COMPLETIONS_FLAG_NAME}' flag, which is reserved by .completions({ as: 'flag' })`, {
		code: `RESERVED_FLAG`,
		suggest: `Rename the flag, or register completions as a subcommand with .completions() instead of { as: 'flag' }`
	});
}
function assertNoTopLevelRouteConflict(e, t, n) {
	if (commandRoutes(t).includes(`__complete`)) throw new CLIError(`Command route '__complete' is reserved for value completion`, { code: `INVALID_SCHEMA` });
	let r = /* @__PURE__ */ new Map(), i = n === void 0 ? e : [...e, n];
	for (let e of i) for (let t of commandRoutes(e)) assertNoSiblingRouteConflict(`root`, r, t, e.name);
	for (let e of commandRoutes(t)) {
		let n = r.get(e);
		if (n !== void 0) throw new CLIError(`Command route '${e}' is already registered by '${n}'`, {
			code: `DUPLICATE_COMMAND`,
			suggest: n === t.name ? `Ensure command '${t.name}' does not reuse route '${e}'` : `Rename '${t.name}' or remove route '${e}' from '${n}'`
		});
		r.set(e, t.name);
	}
}
const compiledStates = /* @__PURE__ */ new WeakMap();
const completionCommands = /* @__PURE__ */ new WeakSet();
const completionSchemas = /* @__PURE__ */ new WeakMap();
function compiledStateOf(e) {
	let t = compiledStates.get(e);
	if (t === void 0) throw new CLIError(`CLI builder carries no compiled command graph`, {
		code: `INVALID_BUILDER_STATE`,
		suggest: `Create CLI builders with cli()`
	});
	return t;
}
function rebuild(e, t) {
	return CLIBuilder._from(t, compiledStateOf(e));
}
function completionGeneratorOptions(e) {
	if (e !== void 0) return {
		...e.functionPrefix === void 0 ? {} : { functionPrefix: e.functionPrefix },
		...e.rootMode === void 0 ? {} : { rootMode: e.rootMode }
	};
}
function isConfigLoaderList(e) {
	return Array.isArray(e);
}
function sealCLISchema(e) {
	return e;
}
function buildCLISchema(e) {
	let t = e.configSettings;
	return sealCLISchema({
		name: e.name,
		inheritName: e.inheritName ?? !1,
		version: e.version,
		versionAlias: e.versionAlias,
		description: e.description,
		commands: (e.commands ?? []).map((e) => createCommandSchema(e)),
		defaultCommand: e.defaultCommand === void 0 ? void 0 : createCommandSchema(e.defaultCommand),
		defaultCommandRouted: e.defaultCommandRouted ?? !1,
		configSettings: t === void 0 ? void 0 : {
			appName: t.appName,
			loaders: t.loaders,
			...t.noConfigFlag === !0 ? { noConfigFlag: !0 } : {}
		},
		packageJsonSettings: e.packageJsonSettings,
		helpLinks: e.helpLinks,
		hasBuiltInCompletions: e.hasBuiltInCompletions ?? !1,
		completionsFlag: e.completionsFlag,
		helpConfig: e.helpConfig,
		flagSettings: e.flagSettings,
		builtins: normalizeBuiltins(e.builtins),
		envPrefix: e.envPrefix === void 0 ? void 0 : normalizeEnvPrefix(e.envPrefix)
	});
}
function createCLISchema(e) {
	if (e.name === ``) throw new CLIError(`CLI schema requires a non-empty name`, {
		code: `INVALID_SCHEMA`,
		details: { name: e.name },
		suggest: `Pass a program name such as { name: "mycli" }`
	});
	let t = buildCLISchema(e), n = [];
	for (let e of t.commands) assertNoTopLevelRouteConflict(n, e), n.push(e);
	let r = e.defaultCommand !== void 0 && e.commands?.includes(e.defaultCommand) === !0;
	t.defaultCommand !== void 0 && !r && assertNoTopLevelRouteConflict(n, t.defaultCommand);
	let i = [t.defaultCommand, ...t.commands];
	if (assertNoReservedFlagCollisions(t.version, i, t.builtins, t.configSettings?.noConfigFlag, t.flagSettings, t.versionAlias), t.completionsFlag !== void 0) for (let e of i) e !== void 0 && assertNoCompletionsFlagCollision(e, t.completionsFlag.alias);
	return t;
}
function hyperlinksOption(e) {
	return e === void 0 ? {} : { hyperlinks: e };
}
function resolveEffectiveHyperlinkOverride(e, t, n, r) {
	return e?.hyperlinks ?? t?.hyperlinks ?? resolveHyperlinkOverride(n, r);
}
function buildCommandRunOptions(e, t, n) {
	return {
		help: t,
		...n === void 0 ? {} : { meta: n },
		...e?.plugins === void 0 ? {} : { plugins: e.plugins },
		...e?.builtins === void 0 ? {} : { builtins: e.builtins },
		...e?.env === void 0 ? {} : { env: e.env },
		...e?.config === void 0 ? {} : { config: e.config },
		...e?.stdinData === void 0 ? {} : { stdinData: e.stdinData },
		...e?.readStdin === void 0 ? {} : { readStdin: e.readStdin },
		...e?.prompter === void 0 ? {} : { prompter: e.prompter },
		...e?.answers === void 0 ? {} : { answers: e.answers },
		...e?.stat === void 0 ? {} : { stat: e.stat },
		...e?.mkdir === void 0 ? {} : { mkdir: e.mkdir },
		...e?.pathChecks === void 0 ? {} : { pathChecks: e.pathChecks },
		...e?.envPrefix === void 0 ? {} : { envPrefix: e.envPrefix },
		...e?.verbosity === void 0 ? {} : { verbosity: e.verbosity },
		...e?.jsonMode === void 0 ? {} : { jsonMode: e.jsonMode },
		...e?.isTTY === void 0 ? {} : { isTTY: e.isTTY },
		...e?.color === void 0 ? {} : { color: e.color },
		...e?.out === void 0 ? {} : { out: e.out },
		...e?.captured === void 0 ? {} : { captured: e.captured },
		...e?.flags === void 0 ? {} : { flags: e.flags }
	};
}
var CLIBuilder = class e {
	schema;
	constructor(e) {
		this.schema = e;
	}
	static _from(t, n) {
		let r = new e(t);
		return compiledStates.set(r, n), r;
	}
	version(e, t) {
		let n = t?.alias;
		return assertNoReservedFlagCollisions(e, [this.schema.defaultCommand, ...this.schema.commands], this.schema.builtins, !1, void 0, n), rebuild(this, {
			...this.schema,
			version: e,
			versionAlias: n
		});
	}
	envPrefix(e) {
		return rebuild(this, {
			...this.schema,
			envPrefix: e === void 0 ? deriveEnvPrefix(this.schema.name) : normalizeEnvPrefix(e)
		});
	}
	builtins(e) {
		let t = {
			...e.help === void 0 ? {} : { help: e.help },
			...e.json === void 0 ? {} : { json: e.json },
			...e.quiet === void 0 ? {} : { quiet: e.quiet }
		}, n = normalizeBuiltins({
			...this.schema.builtins,
			...t
		});
		return assertNoReservedFlagCollisions(this.schema.version, [this.schema.defaultCommand, ...this.schema.commands], n, !1, void 0, this.schema.versionAlias), rebuild(this, sealCLISchema({
			...this.schema,
			builtins: n
		}));
	}
	description(e) {
		return rebuild(this, {
			...this.schema,
			description: e
		});
	}
	links(e) {
		return rebuild(this, {
			...this.schema,
			helpLinks: {
				name: toUrlString(e?.name),
				version: toUrlString(e?.version)
			}
		});
	}
	help(e) {
		return rebuild(this, {
			...this.schema,
			helpConfig: {
				...this.schema.helpConfig,
				...e
			}
		});
	}
	config(e, t = {}) {
		let n = isConfigLoaderList(t) ? { loaders: t } : t;
		return n.noConfigFlag === !0 && assertNoReservedFlagCollisions(this.schema.version, [this.schema.defaultCommand, ...this.schema.commands], this.schema.builtins, !0, this.schema.flagSettings, this.schema.versionAlias), rebuild(this, sealCLISchema({
			...this.schema,
			configSettings: {
				appName: e,
				loaders: n.loaders,
				...n.noConfigFlag === !0 ? { noConfigFlag: !0 } : {}
			}
		}));
	}
	configLoader(e) {
		if (this.schema.configSettings === void 0) throw new CLIError(`.configLoader() requires .config() to be called first`, {
			code: `INVALID_BUILDER_STATE`,
			suggest: `Call .config(appName) before .configLoader()`
		});
		let t = this.schema.configSettings.loaders ?? [];
		return rebuild(this, sealCLISchema({
			...this.schema,
			configSettings: {
				...this.schema.configSettings,
				loaders: [...t, e]
			}
		}));
	}
	manifest(e) {
		let t = buildManifestSchema(this.schema, e, DEFAULT_MANIFEST_FILES);
		return assertNoReservedFlagCollisions(t.version, [t.defaultCommand, ...t.commands], t.builtins, !1, void 0, t.versionAlias), rebuild(this, t);
	}
	command(t) {
		assertNoTopLevelRouteConflict(this.schema.commands, t.schema, this.schema.defaultCommand), assertNoReservedFlagCollisions(this.schema.version, [t.schema], this.schema.builtins, this.schema.configSettings?.noConfigFlag, this.schema.flagSettings, this.schema.versionAlias), this.schema.completionsFlag !== void 0 && assertNoCompletionsFlagCollision(t.schema, this.schema.completionsFlag.alias);
		let n = compiledStateOf(this);
		return e._from({
			...this.schema,
			commands: [...this.schema.commands, t.schema]
		}, {
			...n,
			commands: [...n.commands, compileCommand(t)]
		});
	}
	default(t, n) {
		if (this.schema.defaultCommand !== void 0) throw new CLIError(`Only one default command is allowed`, {
			code: `DUPLICATE_DEFAULT`,
			suggest: `Call .default() only once when building the CLI`
		});
		assertNoTopLevelRouteConflict(this.schema.commands, t.schema), assertNoReservedFlagCollisions(this.schema.version, [t.schema], this.schema.builtins, this.schema.configSettings?.noConfigFlag, this.schema.flagSettings, this.schema.versionAlias), this.schema.completionsFlag !== void 0 && assertNoCompletionsFlagCollision(t.schema, this.schema.completionsFlag.alias);
		let r = compiledStateOf(this);
		return e._from({
			...this.schema,
			defaultCommand: t.schema,
			defaultCommandRouted: n?.route ?? !1
		}, {
			...r,
			defaultCommand: compileCommand(t)
		});
	}
	plugin(t) {
		let n = compiledStateOf(this);
		return e._from(this.schema, {
			...n,
			plugins: [...n.plugins, t]
		});
	}
	completions(e) {
		if (this.schema.hasBuiltInCompletions) throw new CLIError(`.completions() has already been called`, {
			code: `DUPLICATE_COMMAND`,
			suggest: `Call .completions() only once when building the CLI`
		});
		if (e?.as === `flag`) {
			this.schema.defaultCommand !== void 0 && assertNoCompletionsFlagCollision(this.schema.defaultCommand, e.alias);
			for (let t of this.schema.commands) assertNoCompletionsFlagCollision(t, e.alias);
			return rebuild(this, {
				...this.schema,
				hasBuiltInCompletions: !0,
				completionsFlag: {
					shells: SHELLS,
					options: completionGeneratorOptions(e),
					...e.alias === void 0 ? {} : { alias: e.alias }
				}
			});
		}
		let t = completionGeneratorOptions(e), n = command(`completions`).alias(`completion`).description(`Generate shell completion script`).arg(`shell`, arg.custom((e) => {
			let t = normalizeShell(e);
			if (t === void 0) throw Error(`Unknown shell '${e}'. Valid shells: ${SHELLS.join(`, `)}`);
			return t;
		}).env(`SHELL`, { absolute: !0 }).describe(`Target shell (${SHELLS.join(`, `)})`)).action(async ({ args: e, meta: n, out: r }) => {
			let i = completionSchemas.get(n);
			if (i === void 0) throw new CLIError(`Missing completion schema`, { code: `INVALID_BUILDER_STATE` });
			let a = {
				...i,
				name: n.bin,
				commands: i.commands.filter((e) => !completionCommands.has(e))
			}, o = (await loadCompletion())(a, e.shell, t);
			r.jsonMode ? r.json({
				shell: e.shell,
				script: o
			}) : r.log(o);
		});
		completionCommands.add(n.schema);
		let r = this.command(n);
		return rebuild(r, {
			...r.schema,
			hasBuiltInCompletions: !0
		});
	}
	async execute(e, t) {
		return executeCLI(this, e, t);
	}
	async inspect(e, t) {
		if (e[0] === `__complete`) return {
			kind: `dynamic-completion`,
			argv: e.slice(1)
		};
		let { planned: n, captured: r, commandRequest: i, helpOptions: a } = prepareCLI(this, e, t);
		switch (n.kind) {
			case `root-version`:
			case `dispatch-error`: return n;
			case `root-help`: return {
				kind: `root-help`,
				schema: this.schema,
				mode: n.help.showAdvanced ? `all` : `short`
			};
			case `needs-subcommand`: return {
				kind: `command-help`,
				schema: n.command.schema,
				path: n.commandPath.map((e) => e.name),
				mode: n.help.showAdvanced ? `all` : `short`
			};
			case `root-completions`: {
				let e = n.shell ?? detectShell(t?.env ?? {});
				return e === void 0 ? {
					kind: `dispatch-error`,
					error: missingShellError(a.binName)
				} : {
					kind: `root-completions`,
					shell: e
				};
			}
			case `match`: return inspectCommand(i(n.plan), r, n.plan.commandPath.map((e) => e.name));
		}
	}
	async run(e) {
		let t = e?.adapter ?? createAdapter();
		if (t.argv[2] === `__complete`) {
			let n = await (await loadDynamicCompletion())(e?.flags === void 0 ? this.schema : {
				...this.schema,
				flagSettings: e.flags
			}, compiledStateOf(this), t.argv.slice(3), e?.env ?? t.env);
			for (let e of n.candidates) t.stdout(`${e}
`);
			return exitAfterFlush(t, n.exitCode);
		}
		let n = this.schema.inheritName ? inferInvocationName(t.argv) : void 0, r = compiledStateOf(this), i = await prepareRuntimePreflight({
			schema: this.schema,
			compiled: r,
			adapter: t,
			options: e,
			inheritedName: n
		});
		if (i.kind === `startup-error`) return i.jsonMode ? t.stdout(`${JSON.stringify({ error: i.error.toJSON() })}
`) : (t.stderr(`Error: ${i.error.message}
`), i.error.suggest !== void 0 && t.stderr(`Suggestion: ${i.error.suggest}
`)), exitAfterFlush(t, i.error.exitCode);
		let a = i.schema === this.schema ? this : rebuild(this, sealCLISchema({
			...this.schema,
			...i.schema
		})), o = e?.terminalSize ?? t.getTerminalSize(), s = resolveEffectiveHyperlinkOverride(e?.help, a.schema.helpConfig, t.env, i.filteredArgv), c = {
			...e,
			...i.inputs,
			out: createOutput({
				stdout: t.stdout,
				stderr: t.stderr,
				...o === void 0 ? {} : { terminalSize: o },
				getTerminalSize: () => t.getTerminalSize(),
				jsonMode: i.inputs.jsonMode,
				isTTY: i.inputs.isTTY,
				color: resolveExecutionColor({
					...e,
					...i.inputs
				}),
				...i.inputs.verbosity === `normal` ? {} : { verbosity: i.inputs.verbosity },
				...hyperlinksOption(s)
			})
		}, l = await executeCLI(a, i.filteredArgv, c);
		for (let e of l.stdout) t.stdout(e);
		for (let e of l.stderr) t.stderr(e);
		return exitAfterFlush(t, l.exitCode);
	}
};
async function executeCLI(e, t, n) {
	if (t[0] === `__complete`) {
		let r = await (await loadDynamicCompletion())(n?.flags === void 0 ? e.schema : {
			...e.schema,
			flagSettings: n.flags
		}, compiledStateOf(e), t.slice(1), n?.env ?? {}), i = n?.captured ?? {
			stdout: [],
			stderr: [],
			activity: []
		};
		for (let e of r.candidates) n?.out === void 0 ? i.stdout.push(`${e}
`) : n.out.log(e);
		return buildRunResult({
			exitCode: r.exitCode,
			error: void 0
		}, i);
	}
	let { planned: r, out: i, captured: a, jsonMode: o, envPrefix: s, helpOptions: c, renderHelpOptions: l, commandRequest: u } = prepareCLI(e, t, n);
	switch (r.kind) {
		case `root-version`: return i.log(r.version), buildRunResult({
			exitCode: 0,
			error: void 0
		}, a);
		case `root-completions`: {
			let t = r.shell ?? detectShell(n?.env ?? {});
			if (t === void 0) {
				let e = missingShellError(c.binName);
				return o ? i.json({ error: e.toJSON() }) : (i.error(e.message), i.error(`Suggestion: ${e.suggest}`)), buildRunResult({
					exitCode: e.exitCode,
					error: e
				}, a);
			}
			let s = c.binName === void 0 || c.binName === e.schema.name ? e.schema : {
				...e.schema,
				name: c.binName
			}, l = (await loadCompletion())(s, t, r.options);
			return o ? i.json({
				shell: t,
				script: l
			}) : i.log(l), buildRunResult({
				exitCode: 0,
				error: void 0
			}, a);
		}
		case `root-help`:
			if (o) {
				let { generateSchema: t } = await loadJsonSchema();
				i.json(t(e.schema, {
					envPrefix: s,
					groupOrder: r.help.groupOrder
				}, {
					name: r.help.binName ?? e.schema.name,
					version: r.help.version ?? e.schema.version
				}));
			} else {
				let t = formatRootHelp(resolveHelpLinksSchema(e.schema), l(r.help));
				i.log(t);
			}
			return buildRunResult({
				exitCode: 0,
				error: void 0
			}, a);
		case `dispatch-error`: return o ? i.json({ error: r.error.toJSON() }) : (i.error(r.error.message), r.error.suggest !== void 0 && r.error.code !== `NO_ACTION` && i.error(`Suggestion: ${r.error.suggest}`)), buildRunResult({
			exitCode: r.error.exitCode,
			error: r.error
		}, a);
		case `needs-subcommand`:
			if (o) {
				let { generateCommandSchema: e } = await loadJsonSchema();
				i.json(e(r.command.schema, {
					envPrefix: s,
					groupOrder: r.help.groupOrder
				}, {
					name: r.help.binName ?? r.command.schema.name,
					version: r.help.version
				}));
			} else {
				let e = formatHelp(r.command.schema, l(r.help, !0));
				i.log(e);
			}
			return buildRunResult({
				exitCode: 0,
				error: void 0
			}, a);
		case `match`: return buildRunResult(await executeCommand(u(r.plan)), a);
	}
}
function prepareCLI(e, t, n) {
	let r = compiledStateOf(e), i = n?.flags ?? e.schema.flagSettings, a = n?.flags === void 0 ? e.schema : {
		...e.schema,
		flagSettings: i
	}, o = e.schema.helpConfig, s = invocationArgv(t, r, a, o?.outputFlags), c = readRootOutputFlags(s, e.schema.builtins), l = resolveRootJsonMode(c, n?.jsonMode), u = resolveRootVerbosity(c, n?.verbosity), d = resolveEffectiveHyperlinkOverride(n?.help, e.schema.helpConfig, n?.env ?? {}, s), f = {
		color: resolveExecutionColor({
			...n,
			jsonMode: l
		}),
		...u === void 0 ? {} : { verbosity: u },
		...l ? { jsonMode: l } : {},
		...n?.isTTY === void 0 ? {} : { isTTY: n.isTTY },
		...n?.terminalSize === void 0 ? {} : { terminalSize: n.terminalSize },
		...hyperlinksOption(d)
	}, p, m;
	n?.out === void 0 ? [p, m] = createCaptureOutput(Object.keys(f).length > 0 ? f : void 0) : (p = n.out, m = n.captured ?? {
		stdout: [],
		stderr: [],
		activity: []
	}), clearRequestedExitCode(p);
	let h = n?.help?.version ?? e.schema.version, g = n?.envPrefix ?? e.schema.envPrefix, _ = n?.help?.width ?? e.schema.helpConfig?.width ?? p.terminalSize?.columns, v = {
		...e.schema.helpConfig,
		...n?.help,
		..._ === void 0 ? {} : { width: _ },
		...g === void 0 ? {} : { envPrefix: g },
		...i?.caseParity === void 0 ? {} : { caseParity: i.caseParity },
		binName: n?.help?.binName ?? e.schema.name,
		hyperlinks: p.isHyperlinkSupported,
		colors: n?.help?.colors ?? p.color,
		...h === void 0 ? {} : { version: h }
	}, y = {
		...n,
		...g === void 0 ? {} : { envPrefix: g },
		plugins: r.plugins,
		builtins: e.schema.builtins,
		...l ? { jsonMode: l } : {},
		...u === void 0 ? {} : { verbosity: u },
		...i === void 0 ? {} : { flags: i }
	}, { plan: x, helpOutput: S } = planInvocationWithHelpOutput({
		schema: a,
		compiled: r,
		argv: s,
		help: v,
		output: {
			jsonMode: l,
			isTTY: p.isTTY,
			verbosity: u ?? `normal`
		}
	}, o?.outputFlags), C = (t, r = !1) => {
		let i = S?.color, a = S?.hyperlinks, c = a === `auto` ? resolveEffectiveHyperlinkOverride(n?.help, o, n?.env ?? {}, S?.fallbackArgv ?? s) ?? p.isTTY : a === void 0 ? t.hyperlinks === !0 : a === `always`;
		return {
			...t,
			...i === `always` || i === `never` ? { colors: O(i === `always`) } : {},
			hyperlinks: c,
			...r && o?.commandHeader === !0 ? { programHeader: resolveHelpLinksSchema(e.schema) } : {}
		};
	};
	return {
		planned: x,
		out: p,
		captured: m,
		jsonMode: l,
		envPrefix: g,
		helpOptions: v,
		renderHelpOptions: C,
		commandRequest: (t) => {
			completionCommands.has(t.command.schema) && completionSchemas.set(t.meta, e.schema);
			let n = t.help ?? v, r = buildCommandRunOptions(y, !l && !p.jsonMode && isPlannedHelp({
				kind: `match`,
				plan: t
			}, a.builtins) ? C(n, !0) : n, t.meta);
			return {
				command: {
					handler: t.command.handler,
					steps: t.command.steps
				},
				argv: t.argv,
				out: p,
				schema: t.mergedSchema,
				meta: t.meta,
				options: r
			};
		}
	};
}
function missingShellError(e) {
	return new CLIError(`Could not detect shell`, {
		code: `MISSING_VALUE`,
		suggest: `Pass one explicitly, e.g. '${e} --completions zsh'`
	});
}
const RUNTIME_BINARIES = /* @__PURE__ */ new Set([
	`bun`,
	`deno`,
	`node`,
	`tsx`
]);
function basename(e) {
	let t = stripTrailing(e, [47, 92]);
	if (t.length === 0) return;
	let n = Math.max(t.lastIndexOf(`/`), t.lastIndexOf(`\\`)), r = n >= 0 ? t.slice(n + 1) : t;
	return r.length > 0 ? r : void 0;
}
function isRuntimeBinaryName(e) {
	let t = e.toLowerCase().replace(/\.exe$/i, ``);
	return RUNTIME_BINARIES.has(t);
}
function inferInvocationName(e) {
	let t = e[0], n = e[1], r = t === void 0 ? void 0 : basename(t);
	if (r !== void 0 && isRuntimeBinaryName(r)) {
		if (r === `bun` && n === `run`) {
			let t = e[2];
			return t === void 0 || t.startsWith(`-`) ? void 0 : basename(t);
		}
		return r === `deno` && n === `run` || n === void 0 || n.startsWith(`-`) ? void 0 : basename(n);
	}
	return t === void 0 ? void 0 : basename(t);
}
function toUrlString(e) {
	if (e !== void 0) return e instanceof URL ? e.href : e;
}
function resolveHelpLinksSchema(e) {
	return e.helpLinks === void 0 ? e : {
		...e,
		helpLinks: deriveHelpLinks(e.helpLinks, e.packageJsonSettings?.data, e.version)
	};
}
const DEFAULT_MANIFEST_FILES = [`package.json`];
function normalizeInferName(e) {
	return e === void 0 || e === !1 ? {
		inferName: !1,
		stripScope: !0
	} : e === !0 ? {
		inferName: !0,
		stripScope: !0
	} : {
		inferName: !0,
		stripScope: e.scope !== `keep`
	};
}
function buildManifestSchema(e, t, n) {
	if (isPackageJsonData(t)) return {
		...e,
		...e.version === void 0 && t.version !== void 0 ? { version: t.version } : {},
		...e.description === void 0 && t.description !== void 0 ? { description: t.description } : {},
		packageJsonSettings: {
			inferName: !1,
			stripScope: !0,
			from: void 0,
			files: n,
			data: t
		}
	};
	let { inferName: r, stripScope: i } = normalizeInferName(t?.inferName), a = t?.files ?? n;
	return {
		...e,
		packageJsonSettings: {
			inferName: r,
			stripScope: i,
			from: normalizeFromSetting(t?.from),
			files: a,
			data: void 0
		}
	};
}
function normalizeFromSetting(e) {
	if (e === void 0) return;
	let t = typeof e == `object` && !(e instanceof URL) ? e.url : e;
	if (t instanceof URL) {
		if (t.protocol !== `file:`) return t.href;
	} else if (!t.startsWith(`file:`)) return t;
	let n = decodeURIComponent(new URL(t).pathname);
	return /^\/[A-Za-z]:/.test(n) ? n.slice(1).replace(/\//g, `\\`) : n;
}
function isPackageJsonData(e) {
	return typeof e != `object` || !e || Array.isArray(e) ? !1 : `name` in e || `version` in e || `description` in e || `bin` in e || `homepage` in e || `repository` in e;
}
function cli(e, t) {
	let n = typeof e == `string` ? {
		name: e,
		...t
	} : e, r = n.name ?? `cli`, i = n.inherit ?? !1;
	return CLIBuilder._from(createCLISchema({
		name: r,
		inheritName: i,
		flagSettings: n.flags
	}), {
		commands: [],
		defaultCommand: void 0,
		plugins: []
	});
}
// packages/host/src/files.ts
var HostFailure = class extends TaggedError("HostFailure") {};
function hostFailure(message, cause) {
	return new HostFailure({
		message,
		cause
	});
}
const attemptPromise = awaitWith(hostFailure);
const parse = parseWith((cause) => hostFailure(errorMessage(cause), cause));
function readJson(path) {
	return attemptPromise(() => Bun.file(path).json());
}
function readText(path) {
	return attemptPromise(() => readFile(path, "utf8"));
}
// packages/publication/src/distribution/assets.ts
const stableVersion = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function parseChecksums(source) {
	return gen(function* () {
		const result = /* @__PURE__ */ new Map();
		for (const [index, line] of splitFields(source, re2(/\r?\n/)).entries()) {
			if (!line) continue;
			const match = re2(/^([a-fA-F0-9]{64}) [ *](\S+)$/).exec(line);
			if (!match?.[1] || !match[2]) return yield* precondition(`Malformed checksum line ${index + 1}`);
			if (result.has(match[2])) return yield* precondition(`Duplicate checksum for ${match[2]}`);
			result.set(match[2], match[1].toLowerCase());
		}
		return result;
	});
}
function expand(value, variables) {
	const unknown = [...findAll(value, re2(/\{([^{}]+)\}/g))].map((match) => match[1] ?? "").find((key) => !Object.hasOwn(variables, key));
	return unknown === void 0 ? succeed(value.replace(re2(/\{([^{}]+)\}/g), (_match, key) => variables[key] ?? "")) : fail(precondition(`Unknown template variable ${unknown}`));
}
function https(value) {
	return sync(() => URL.parse(value)).pipe(filterOrFail((url) => url !== null && url.protocol === "https:" && !url.username && !url.password && !url.hash, () => precondition("Expected an HTTPS release URL")), as(value));
}
function releaseTag(version, tag) {
	const resolved = tag ?? `v${version}`;
	if (!stableVersion.test(version)) return fail(precondition("Expected stable MAJOR.MINOR.PATCH version"));
	if (!resolved || [...resolved].some((character) => character <= " " || character === "?" || character === "#")) return fail(precondition("Invalid release tag"));
	return succeed(resolved);
}
function assetName(template, variables) {
	return expand(template, variables).pipe(filterOrFail((asset) => Boolean(asset) && !re2(/[\\/]/).test(asset) && asset !== "." && asset !== "..", () => precondition("Expected an asset filename")));
}
function checksumOf(checksums, asset) {
	const digest = checksums.get(asset);
	return digest ? succeed(digest) : fail(precondition(`Checksum missing for ${asset}`));
}
export { parseChecksums as a, HostFailure as c, readJson as d, readText as f, flag as h, https as i, attemptPromise as l, command as m, checksumOf as n, releaseTag as o, cli as p, expand as r, stableVersion as s, assetName as t, parse as u };

//# sourceMappingURL=assets-7beb2065.js.map