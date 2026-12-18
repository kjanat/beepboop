// @bun
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ca as flatMap$1, In as fail, Mr as sync, N as re2, P as splitFields, Xn as gen, Yn as fromResult, _n as acquireUseRelease, dr as orElseSucceed, j as shaPattern, kr as succeed, nr as map, vn as andThen, yn as as, zn as flatMap } from "./shared/host-environment-cd153f10.js";
import { O as repositoryNamePattern, n as ActionFailure, r as attempt, t as runMain, u as refuse, v as refPlanSchema } from "./shared/main-6fd5ef42.js";
import { r as decode } from "./shared/schema-result-78f62f07.js";
import { r as githubWebOrigin } from "./shared/origins-c7f0794e.js";
import { n as git } from "./shared/git-b220bed9.js";
import { n as writeOutput } from "./shared/github-output-c24c4998.js";
// node_modules/uc.micro/build/index.mjs
const Any = /[\0-\uD7FF\uE000-\uFFFF]|[\uD800-\uDBFF][\uDC00-\uDFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?:[^\uD800-\uDBFF]|^)[\uDC00-\uDFFF]/;
const Cc = /[\0-\x1F\x7F-\x9F]/;
const P = /[!-#%-\*,-\/:;\?@\[-\]_\{\}\xA1\xA7\xAB\xB6\xB7\xBB\xBF\u037E\u0387\u055A-\u055F\u0589\u058A\u05BE\u05C0\u05C3\u05C6\u05F3\u05F4\u0609\u060A\u060C\u060D\u061B\u061D-\u061F\u066A-\u066D\u06D4\u0700-\u070D\u07F7-\u07F9\u0830-\u083E\u085E\u0964\u0965\u0970\u09FD\u0A76\u0AF0\u0C77\u0C84\u0DF4\u0E4F\u0E5A\u0E5B\u0F04-\u0F12\u0F14\u0F3A-\u0F3D\u0F85\u0FD0-\u0FD4\u0FD9\u0FDA\u104A-\u104F\u10FB\u1360-\u1368\u1400\u166E\u169B\u169C\u16EB-\u16ED\u1735\u1736\u17D4-\u17D6\u17D8-\u17DA\u1800-\u180A\u1944\u1945\u1A1E\u1A1F\u1AA0-\u1AA6\u1AA8-\u1AAD\u1B4E\u1B4F\u1B5A-\u1B60\u1B7D-\u1B7F\u1BFC-\u1BFF\u1C3B-\u1C3F\u1C7E\u1C7F\u1CC0-\u1CC7\u1CD3\u2010-\u2027\u2030-\u2043\u2045-\u2051\u2053-\u205E\u207D\u207E\u208D\u208E\u2308-\u230B\u2329\u232A\u2768-\u2775\u27C5\u27C6\u27E6-\u27EF\u2983-\u2998\u29D8-\u29DB\u29FC\u29FD\u2CF9-\u2CFC\u2CFE\u2CFF\u2D70\u2E00-\u2E2E\u2E30-\u2E4F\u2E52-\u2E5D\u3001-\u3003\u3008-\u3011\u3014-\u301F\u3030\u303D\u30A0\u30FB\uA4FE\uA4FF\uA60D-\uA60F\uA673\uA67E\uA6F2-\uA6F7\uA874-\uA877\uA8CE\uA8CF\uA8F8-\uA8FA\uA8FC\uA92E\uA92F\uA95F\uA9C1-\uA9CD\uA9DE\uA9DF\uAA5C-\uAA5F\uAADE\uAADF\uAAF0\uAAF1\uABEB\uFD3E\uFD3F\uFE10-\uFE19\uFE30-\uFE52\uFE54-\uFE61\uFE63\uFE68\uFE6A\uFE6B\uFF01-\uFF03\uFF05-\uFF0A\uFF0C-\uFF0F\uFF1A\uFF1B\uFF1F\uFF20\uFF3B-\uFF3D\uFF3F\uFF5B\uFF5D\uFF5F-\uFF65]|\uD800[\uDD00-\uDD02\uDF9F\uDFD0]|\uD801\uDD6F|\uD802[\uDC57\uDD1F\uDD3F\uDE50-\uDE58\uDE7F\uDEF0-\uDEF6\uDF39-\uDF3F\uDF99-\uDF9C]|\uD803[\uDD6E\uDEAD\uDED0\uDF55-\uDF59\uDF86-\uDF89]|\uD804[\uDC47-\uDC4D\uDCBB\uDCBC\uDCBE-\uDCC1\uDD40-\uDD43\uDD74\uDD75\uDDC5-\uDDC8\uDDCD\uDDDB\uDDDD-\uDDDF\uDE38-\uDE3D\uDEA9\uDFD4\uDFD5\uDFD7\uDFD8]|\uD805[\uDC4B-\uDC4F\uDC5A\uDC5B\uDC5D\uDCC6\uDDC1-\uDDD7\uDE41-\uDE43\uDE60-\uDE6C\uDEB9\uDF3C-\uDF3E]|\uD806[\uDC3B\uDD44-\uDD46\uDDE2\uDE3F-\uDE46\uDE9A-\uDE9C\uDE9E-\uDEA2\uDF00-\uDF09\uDFE1]|\uD807[\uDC41-\uDC45\uDC70\uDC71\uDEF7\uDEF8\uDF43-\uDF4F\uDFFF]|\uD809[\uDC70-\uDC74]|\uD80B[\uDFF1\uDFF2]|\uD81A[\uDE6E\uDE6F\uDEF5\uDF37-\uDF3B\uDF44]|\uD81B[\uDD6D-\uDD6F\uDE97-\uDE9A\uDFE2]|\uD82F\uDC9F|\uD836[\uDE87-\uDE8B]|\uD839\uDDFF|\uD83A[\uDD5E\uDD5F]/;
const Z = /[ \xA0\u1680\u2000-\u200A\u2028\u2029\u202F\u205F\u3000]/;
// node_modules/linkify-it/build/index.mjs
var REBuilder = class {
	src_Any = Any.source;
	src_Cc = Cc.source;
	src_Z = Z.source;
	src_P = P.source;
	src_ZPCc = [
		this.src_Z,
		this.src_P,
		this.src_Cc
	].join("|");
	src_ZCc = [this.src_Z, this.src_Cc].join("|");
	cache = {};
	opts = {
		maxLength: 1e4,
		urlAuth: false,
		schema_names: []
	};
	constructor(opts = {}) {
		this.opts = {
			...this.opts,
			...opts
		};
	}
	set(opts = {}) {
		this.opts = {
			...this.opts,
			...opts
		};
		this.cache = {};
		return this;
	}
	escapeRE(str) {
		return str.replace(/[.?*+^$[\]\\(){}|-]/g, "\\$&");
	}
	nestedPairRE(open, close, depth = 4) {
		const openRE = this.escapeRE(open);
		const closeRE = this.escapeRE(close);
		const atom = `(?:(?!${this.src_ZCc}|${openRE}|${closeRE}).)`;
		let pair = `${openRE}${atom}{0,1000}${closeRE}`;
		for (let level = 2; level <= depth; level++) pair = `${openRE}(?:${atom}|${pair}){0,1000}${closeRE}`;
		return pair;
	}
	get_text_separators() {
		return this.cache.text_separators ??= /[><\uff5c]/;
	}
	get_pseudo_letter() {
		return this.cache.src_pseudo_letter ??= new RegExp(`(?:(?!${this.get_text_separators().source}|${this.src_ZPCc})(?:${this.src_Any}))`);
	}
	get_ipv4_addr() {
		return this.cache.src_ip4 ??= /* @__PURE__ */ new RegExp("(?:(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])[.]){3}(?:25[0-5]|2[0-4][0-9]|1[0-9]{2}|[1-9][0-9]|[0-9])");
	}
	get_ipv6_addr() {
		const h16 = "[0-9A-Fa-f]{1,4}";
		const ls32 = `(?:(?:${h16}:${h16})|${this.get_ipv4_addr().source})`;
		return this.cache.src_ip6_addr ??= new RegExp(`(?:(?:${h16}:){6}${ls32}|::(?:${h16}:){5}${ls32}|(?:${h16})?::(?:${h16}:){4}${ls32}|(?:(?:${h16}:){0,1}${h16})?::(?:${h16}:){3}${ls32}|(?:(?:${h16}:){0,2}${h16})?::(?:${h16}:){2}${ls32}|(?:(?:${h16}:){0,3}${h16})?::${h16}:${ls32}|(?:(?:${h16}:){0,4}${h16})?::${ls32}|(?:(?:${h16}:){0,5}${h16})?::${h16}|(?:(?:${h16}:){0,6}${h16})?::)`);
	}
	get_ipv6_url_host() {
		return this.cache.src_ip6_host ??= new RegExp(`\\[${this.get_ipv6_addr().source}\\]`);
	}
	get_ipv6_mail_host() {
		return this.cache.src_ipv6_mail_host ??= new RegExp(`\\[IPv6:${this.get_ipv6_addr().source}\\]`);
	}
	get_auth() {
		return this.cache.src_auth ??= new RegExp(`(?:(?:(?!${this.src_ZCc}|[@/\\[\\]()]).){1,50}@)?`);
	}
	get_port() {
		return this.cache.src_port ??= /* @__PURE__ */ new RegExp("(?::(?:6(?:[0-4]\\d{3}|5(?:[0-4]\\d{2}|5(?:[0-2]\\d|3[0-5])))|[1-5]?\\d{1,4}))?");
	}
	get_host_terminator() {
		return this.cache.src_host_terminator ??= new RegExp(`(?=$|${this.get_text_separators().source}|${this.src_ZPCc})(?!${this.opts["---"] ? "-(?!--)|" : "-|"}_|:\\d|\\.-|\\.(?!$|${this.src_ZPCc}))`);
	}
	get_path_terminator() {
		return this.cache.src_path_terminator ??= new RegExp(`${this.src_ZPCc}|${this.get_text_separators().source}`);
	}
	get_path() {
		return this.cache.src_path ??= new RegExp(`(?:[/?#](?:${this.nestedPairRE("[", "]")}|${this.nestedPairRE("(", ")")}|${this.nestedPairRE("{", "}")}|\\"(?:(?!${this.src_ZCc}|["]).){1,100}\\"|\\'(?:(?!${this.src_ZCc}|[']).){1,100}\\'|\\'(?=${this.get_pseudo_letter().source}|[-]|:[a-zA-Z0-9])|\\.{2,20}[:]?[a-zA-Z0-9%/&]|\\.(?!${this.src_ZCc}|[.)]|$)|` + (this.opts["---"] ? "\\-(?!--(?:[^-]|$))(?:-{0,19})|" : "\\-{1,20}|") + `,(?!${this.src_ZCc}|$)|;(?!${this.src_ZCc}|$)|\\!{1,20}(?!${this.src_ZCc}|[!]|$)|\\?(?!${this.src_ZCc}|[?]|$)|` + this.get_path_extra().source + `[\\\\/:%@#&=_~*]|(?!${this.get_path_terminator().source}).){1,${this.opts.maxLength}}|\\/)?`);
	}
	get_mail_name() {
		return this.cache.src_mail_name ??= /* @__PURE__ */ new RegExp("[-!#$%&'*+/=?^_`{|}~a-zA-Z0-9](?:[-!#$%&'*+/=?^_`{|}~a-zA-Z0-9]|[.](?=[-!#$%&'*+/=?^_`{|}~a-zA-Z0-9])){0,63}");
	}
	get_xn() {
		return this.cache.src_xn ??= /* @__PURE__ */ new RegExp("xn--[a-z0-9\\-]{1,59}");
	}
	get_tld() {
		if (this.cache.tld) return this.cache.tld;
		const tlds_src = [...new Set(this.opts.tlds || [])].sort().reverse().join("|");
		this.cache.tld = new RegExp(`${tlds_src || "$#none#$"}|${this.get_xn().source}`);
		return this.cache.tld;
	}
	get_domain_root() {
		return this.cache.src_domain_root ??= new RegExp("(?:" + this.get_xn().source + `|${this.get_pseudo_letter().source}{1,63})`);
	}
	get_domain() {
		return this.cache.src_domain ??= new RegExp(`(?:(?:${this.get_pseudo_letter().source})|(?:${this.get_pseudo_letter().source}(?:-|${this.get_pseudo_letter().source}){0,61}${this.get_pseudo_letter().source}))`);
	}
	get_url_host_port() {
		return this.cache.url_host_port ??= new RegExp("(?:" + this.get_ipv6_url_host().source + `|(?:(?:(?:${this.get_domain().source})\\.){0,10}${this.get_domain().source}))` + this.get_port().source + this.get_host_terminator().source);
	}
	get_fuzzy_url_host() {
		return this.cache.fuzzy_url_host ??= new RegExp(`(?:(?:${this.get_domain().source})\\.){1,10}(?:${this.get_tld().source})` + this.get_host_terminator().source, "i");
	}
	get_mail_host() {
		return this.cache.src_mail_host ??= new RegExp("(?:" + this.get_ipv6_mail_host().source + `|(?:(?:(?:${this.get_domain().source})\\.){0,4}${this.get_domain().source}))` + this.get_host_terminator().source);
	}
	get_fuzzy_mail_host() {
		return this.cache.src_fuzzy_mail_host ??= new RegExp("(?:" + this.get_ipv6_mail_host().source + `|(?:(?:(?:${this.get_domain().source})[.]){1,4}${this.get_domain_root().source}))` + this.get_host_terminator().source);
	}
	get_path_extra() {
		return this.cache.src_path_extra ??= /* @__PURE__ */ new RegExp("");
	}
	get_fuzzy_mail_host_search() {
		return this.cache.mail_fuzzy_host_search ??= new RegExp(`@${this.get_fuzzy_mail_host().source}`, "ig");
	}
	get_tld_search() {
		return this.cache.tld_search ??= new RegExp(`\\.(?:${this.get_tld().source})` + this.get_host_terminator().source, "ig");
	}
	get_fuzzy_ipv4_search() {
		return this.cache.fuzzy_ipv4_search ??= new RegExp(`(?:^|(?![.:/\\-_@])(?:[$+<=>^\`|\uff5c]|${this.src_ZPCc}))(${this.get_ipv4_addr().source})` + this.get_host_terminator().source, "ig");
	}
	get_fuzzy_link_host_validator() {
		return this.cache.fuzzy_link_host_validator ??= new RegExp(`(?![.:/\\-_@])(?:[$+<=>^\`|\uff5c]|${this.src_ZPCc})((?![$+<=>^\`|\uff5c])${this.get_fuzzy_url_host().source})$`, "i");
	}
	get_fuzzy_link_host_at_start_validator() {
		return this.cache.fuzzy_link_host_at_start_validator ??= new RegExp(`(?:^|(?![.:/\\-_@])(?:[$+<=>^\`|\uff5c]|${this.src_ZPCc}))((?![$+<=>^\`|\uff5c])${this.get_fuzzy_url_host().source})$`, "i");
	}
	get_path_validator() {
		return this.cache.path_validator ??= new RegExp(this.get_path().source, "iy");
	}
	get_http_validator() {
		return this.cache.http_validator ??= new RegExp("\\/\\/" + (this.opts.urlAuth ? this.get_auth().source : "") + this.get_url_host_port().source + this.get_path().source, "iy");
	}
	get_relative_proto_validator() {
		return this.cache.relative_proto_validator ??= new RegExp((this.opts.urlAuth ? this.get_auth().source : "") + `(?:localhost|${this.get_ipv6_url_host().source}|(?:(?:${this.get_domain().source})[.]){1,10}${this.get_domain_root().source})` + this.get_port().source + this.get_host_terminator().source + this.get_path().source, "iy");
	}
	get_mail_name_validator() {
		return this.cache.mail_name_validator ??= new RegExp(`(?:^|${this.get_text_separators().source}|"|\\(|${this.src_ZCc})(${this.get_mail_name().source})$`);
	}
	get_mailto_validator() {
		return this.cache.mailto_validator ??= new RegExp(`${this.get_mail_name().source}@${this.get_mail_host().source}`, "iy");
	}
	get_schema_names() {
		return this.cache.schema_names ??= new RegExp((this.opts.schema_names || []).map((name) => this.escapeRE(name)).join("|"));
	}
	get_schema_search() {
		return this.cache.schema_search ??= new RegExp(`(^|(?!_)(?:[><\uff5c]|${this.src_ZPCc}))(${this.get_schema_names().source})`, "ig");
	}
	get_schema_at_start() {
		return this.cache.schema_at_start ??= new RegExp(`^${this.get_schema_search().source}`, "i");
	}
};
var web_schema = {
	validate: (text, pos, self) => {
		const re = self.re.get_http_validator();
		re.lastIndex = pos;
		const m = re.exec(text);
		return m ? m[0].length : 0;
	},
	normalize: (match, self) => self.normalize(match)
};
var defaultSchemas = {
	"http:": web_schema,
	"https:": web_schema,
	"ftp:": web_schema,
	"//": {
		validate: function(text, pos, self) {
			if (pos >= 3 && (text[pos - 3] === ":" || text[pos - 3] === "/")) return 0;
			const re = self.re.get_relative_proto_validator();
			re.lastIndex = pos;
			const m = re.exec(text);
			return m ? m[0].length : 0;
		},
		normalize: (match, self) => self.normalize(match)
	},
	"mailto:": {
		validate: function(text, pos, self) {
			const re = self.re.get_mailto_validator();
			re.lastIndex = pos;
			const m = re.exec(text);
			return m ? m[0].length : 0;
		},
		normalize: (match, self) => self.normalize(match)
	}
};
var tlds_2ch = "a:cdefgilmnoqrstuwxz|b:abdefghijmnorstvwyz|c:acdfghiklmnoruvwxyz|d:ejkmoz|e:cegrstu|f:ijkmor|g:abdefghilmnpqrstuwy|h:kmnrtu|i:delmnoqrst|j:emop|k:eghimnprwyz|l:abcikrstuvy|m:acdeghklmnopqrstuvwxyz|n:acefgilopruz|o:m|p:aefghklmnrstwy|q:a|r:eosuw|s:abcdeghijklmnortuvxyz|t:cdfghjklmnortvwz|u:agksyz|v:aceginu|w:fs|y:et|z:amw";
var tlds_default = "biz|com|edu|gov|net|org|pro|web|xxx|aero|asia|coop|info|museum|name|shop|рф";
function unpackTlds() {
	const result = tlds_default.split("|");
	tlds_2ch.split("|").forEach((item) => {
		const sep = item.indexOf(":");
		const prefix = item.slice(0, sep);
		for (const suffix of item.slice(sep + 1)) result.push(prefix + suffix);
	});
	return result;
}
var defaultOptions = {
	fuzzyLink: false,
	fuzzyEmail: true,
	fuzzyIP: false,
	"---": false,
	tlds: unpackTlds(),
	urlAuth: false,
	maxLength: 1e4
};
/**
* Match result returned by {@link LinkifyIt.match} and
* {@link LinkifyIt.matchAtStart}.
*
* @category types
*/
var Match = class {
	/** Prefix (protocol) for matched string. Empty for fuzzy links. */
	schema;
	/** First position of matched string. */
	index;
	/** Next position after matched string. */
	lastIndex;
	/** Matched string. */
	raw;
	/** Normalized text of matched string. */
	text;
	/** Normalized URL of matched string. */
	url;
	constructor(text, schema, index, lastIndex) {
		const raw = text.slice(index, lastIndex);
		this.schema = schema.toLowerCase();
		this.index = index;
		this.lastIndex = lastIndex;
		this.raw = raw;
		this.text = raw;
		this.url = raw;
	}
};
/** Linkifier instance. */
var LinkifyIt = class {
	__opts__;
	__schemas__;
	re;
	/**
	* Creates new linkifier instance.
	*
	* By default understands:
	*
	* - `http(s)://...` , `ftp://...`, `mailto:...` & `//...` links
	* - "fuzzy" emails (foo@bar.com).
	*
	* See {@link LinkifyConstructorOptions} for available options.
	*
	* @param options Recognition options.
	*
	* @example
	* ```javascript
	* import { LinkifyIt } from 'linkify-it'
	*
	* const linkify = new LinkifyIt({ fuzzyLink: true })
	*
	* linkify
	*   .tlds(require('tlds'))       // Reload with full TLD list
	*   .tlds('onion', true)         // Add unofficial `.onion` domain
	*   .add('ftp:', null)           // Disable `ftp:` protocol
	*   .set({ fuzzyIP: true })      // Enable IPs in fuzzy links
	*
	* console.log(linkify.test('Site github.com!')) // true
	* console.log(linkify.match('Site github.com!'))
	* ```
	*/
	constructor(options = {}) {
		const { rebuilder, ...linkifyOptions } = options;
		this.__opts__ = {
			...defaultOptions,
			...linkifyOptions
		};
		this.__schemas__ = { ...defaultSchemas };
		this.re = rebuilder || new REBuilder();
		this.re.set({
			...this.__opts__,
			schema_names: Object.keys(this.__schemas__)
		});
	}
	/**
	* Add new rule definition.
	*
	* `schema` is a link prefix (usually, protocol name with `:` at the end,
	* `skype:` for example). `linkify-it` makes sure that prefix is not
	* preceded with alphanumeric char and symbols. Only whitespaces and
	* punctuation allowed.
	*
	* `definition` is a rule to check tail after link prefix. To disable an
	* existing rule, pass `null`.
	*
	* @param schema Rule name (fixed pattern prefix).
	* @param definition Schema definition, or `null` to disable the rule.
	*
	* See [twitter mentions example](https://github.com/markdown-it/linkify-it/blob/master/examples/twitter.mjs).
	*/
	add(schema, definition = null) {
		if (!definition) delete this.__schemas__[schema];
		else {
			const def = {
				normalize: (match, self) => self.normalize(match),
				...definition
			};
			this.__schemas__[schema] = def;
		}
		this.re.set({
			...this.__opts__,
			schema_names: Object.keys(this.__schemas__)
		});
		return this;
	}
	/**
	* Set recognition options for links without schema.
	*
	* @param options Recognition options.
	*/
	set(options = {}) {
		this.__opts__ = {
			...this.__opts__,
			...options
		};
		this.re.set({
			...this.__opts__,
			schema_names: Object.keys(this.__schemas__)
		});
		return this;
	}
	/**
	* Searches linkifiable pattern and returns `true` on success or `false` on fail.
	*
	* @param text Text to scan.
	*/
	test(text) {
		if (!text.length) return false;
		let m, re;
		re = this.re.get_schema_search();
		re.lastIndex = 0;
		while ((m = re.exec(text)) !== null) if (this.testSchemaAt(text, m[2], re.lastIndex)) return true;
		if (this.__opts__.fuzzyLink && this.__schemas__["http:"]) {
			if (this.__opts__.fuzzyIP) {
				re = this.re.get_fuzzy_ipv4_search();
				re.lastIndex = 0;
				if (re.test(text)) return true;
			}
			if (this.findFuzzyLinkHost(text, 0)) return true;
		}
		if (this.__opts__.fuzzyEmail && this.__schemas__["mailto:"]) {
			if (text.indexOf("@") >= 0) {
				const mailHostRe = this.re.get_fuzzy_mail_host_search();
				const mailNameRe = this.re.get_mail_name_validator();
				mailHostRe.lastIndex = 0;
				while ((m = mailHostRe.exec(text)) !== null) {
					const name = text.slice(Math.max(0, m.index - 65), m.index);
					if (mailNameRe.test(name)) return true;
				}
			}
		}
		return false;
	}
	findFuzzyLinkHost(text, pos) {
		const re = this.re.get_tld_search();
		re.lastIndex = pos;
		let m;
		while ((m = re.exec(text)) !== null) {
			let start = Math.max(0, pos - 2, m.index - 64);
			if (start > 0 && text.charCodeAt(start) >= 56320 && text.charCodeAt(start) <= 57343 && text.charCodeAt(start - 1) >= 55296 && text.charCodeAt(start - 1) <= 56319) start--;
			const host = (start === 0 ? this.re.get_fuzzy_link_host_at_start_validator() : this.re.get_fuzzy_link_host_validator()).exec(text.slice(start, re.lastIndex));
			if (!host) continue;
			const index = re.lastIndex - host[1].length;
			if (index < pos) continue;
			if (this.__opts__["---"] && text[re.lastIndex] === "-") {
				const fullHost = this.re.get_fuzzy_url_host().exec(text.slice(index));
				if (fullHost && fullHost[0].length > host[1].length) continue;
			}
			return {
				schema: "",
				index,
				lastIndex: re.lastIndex
			};
		}
	}
	/**
	* Similar to {@link LinkifyIt.test} but checks only specific protocol tail exactly
	* at given position. Returns length of found pattern (0 on fail).
	*
	* @param text Text to scan.
	* @param schema Rule (schema) name.
	* @param pos Text offset to check from.
	*/
	testSchemaAt(text, schema, pos) {
		if (!this.__schemas__[schema.toLowerCase()]) return 0;
		return this.__schemas__[schema.toLowerCase()].validate(text.slice(0, pos + this.__opts__.maxLength), pos, this);
	}
	/**
	* Returns array of found link descriptions or `null` on fail. We strongly
	* recommend to use {@link LinkifyIt.test} first, for best speed.
	*
	* @param text Text to scan.
	*/
	match(text) {
		const result = [];
		const schemaRe = this.re.get_schema_search();
		let fuzzyIPRe;
		let mailHostRe;
		let mailNameRe;
		let fuzzyDomainCandidate;
		let fuzzyIPCandidate;
		let fuzzyLinkCandidate;
		let fuzzyEmailCandidate;
		let schemaPrefix;
		let schemaDone = false;
		let fuzzyDomainDone = !this.__opts__.fuzzyLink || !this.__schemas__["http:"];
		let fuzzyIPDone = fuzzyDomainDone || !this.__opts__.fuzzyIP;
		let fuzzyEmailDone = false;
		let pos = 0;
		if (!text.length) return null;
		schemaRe.lastIndex = 0;
		if (!fuzzyIPDone) {
			fuzzyIPRe = this.re.get_fuzzy_ipv4_search();
			fuzzyIPRe.lastIndex = 0;
		}
		if (this.__opts__.fuzzyEmail && this.__schemas__["mailto:"]) {
			mailHostRe = this.re.get_fuzzy_mail_host_search();
			mailHostRe.lastIndex = 0;
			mailNameRe = this.re.get_mail_name_validator();
		}
		for (;;) {
			const scanFrom = Math.max(pos - 1, 0);
			if (mailHostRe && mailNameRe && !fuzzyEmailDone && (!fuzzyEmailCandidate || fuzzyEmailCandidate.index < pos)) {
				if (mailHostRe.lastIndex < scanFrom) mailHostRe.lastIndex = scanFrom;
				for (;;) {
					const m = mailHostRe.exec(text);
					if (!m) {
						fuzzyEmailDone = true;
						fuzzyEmailCandidate = void 0;
						break;
					}
					const name = mailNameRe.exec(text.slice(Math.max(0, m.index - 65), m.index));
					if (!name) continue;
					fuzzyEmailCandidate = {
						schema: "mailto:",
						index: m.index - name[1].length,
						lastIndex: m.index + m[0].length
					};
					if (fuzzyEmailCandidate.index >= pos) break;
					if (mailHostRe.lastIndex < scanFrom) mailHostRe.lastIndex = scanFrom;
				}
			}
			if ((!fuzzyDomainDone || !fuzzyIPDone) && (!fuzzyLinkCandidate || fuzzyLinkCandidate.index < pos)) {
				if (!fuzzyDomainDone && (!fuzzyDomainCandidate || fuzzyDomainCandidate.index < pos)) {
					fuzzyDomainCandidate = this.findFuzzyLinkHost(text, pos);
					if (!fuzzyDomainCandidate) fuzzyDomainDone = true;
				}
				if (fuzzyIPRe && !fuzzyIPDone && (!fuzzyIPCandidate || fuzzyIPCandidate.index < pos)) {
					if (fuzzyIPRe.lastIndex < pos - 2) fuzzyIPRe.lastIndex = pos - 2;
					for (;;) {
						const m = fuzzyIPRe.exec(text);
						if (!m) {
							fuzzyIPDone = true;
							fuzzyIPCandidate = void 0;
							break;
						}
						fuzzyIPCandidate = {
							schema: "",
							index: fuzzyIPRe.lastIndex - m[1].length,
							lastIndex: fuzzyIPRe.lastIndex
						};
						if (fuzzyIPCandidate.index >= pos) break;
					}
				}
				fuzzyLinkCandidate = fuzzyDomainCandidate;
				if (fuzzyIPCandidate && (!fuzzyLinkCandidate || fuzzyIPCandidate.index <= fuzzyLinkCandidate.index)) fuzzyLinkCandidate = fuzzyIPCandidate;
			}
			let fuzzyCandidate = fuzzyEmailCandidate;
			if (!fuzzyCandidate || fuzzyLinkCandidate && fuzzyLinkCandidate.index < fuzzyCandidate.index) fuzzyCandidate = fuzzyLinkCandidate;
			let schemaCandidate;
			if (!schemaDone) for (;;) {
				if (!schemaPrefix) {
					if (schemaRe.lastIndex < scanFrom) schemaRe.lastIndex = scanFrom;
					const m = schemaRe.exec(text);
					if (!m) {
						schemaDone = true;
						break;
					}
					schemaPrefix = {
						schema: m[2],
						index: m.index + m[1].length,
						lastIndex: m.index + m[0].length
					};
				}
				if (schemaPrefix.index < pos) {
					schemaPrefix = void 0;
					continue;
				}
				if (fuzzyCandidate && schemaPrefix.index > fuzzyCandidate.index) break;
				const prefix = schemaPrefix;
				schemaPrefix = void 0;
				const len = this.testSchemaAt(text, prefix.schema, prefix.lastIndex);
				if (len) {
					schemaCandidate = {
						schema: prefix.schema,
						index: prefix.index,
						lastIndex: prefix.lastIndex + len
					};
					break;
				}
			}
			let candidate = schemaCandidate;
			if (!candidate || fuzzyEmailCandidate && (fuzzyEmailCandidate.index < candidate.index || fuzzyEmailCandidate.index === candidate.index && fuzzyEmailCandidate.lastIndex > candidate.lastIndex)) candidate = fuzzyEmailCandidate;
			if (fuzzyLinkCandidate && (!candidate || fuzzyLinkCandidate.index <= candidate.index)) {
				const pathRe = this.re.get_path_validator();
				pathRe.lastIndex = fuzzyLinkCandidate.lastIndex;
				const path = pathRe.exec(text);
				fuzzyLinkCandidate = {
					schema: "",
					index: fuzzyLinkCandidate.index,
					lastIndex: path ? pathRe.lastIndex : fuzzyLinkCandidate.lastIndex
				};
			}
			if (!candidate || fuzzyLinkCandidate && (fuzzyLinkCandidate.index < candidate.index || fuzzyLinkCandidate.index === candidate.index && fuzzyLinkCandidate.lastIndex > candidate.lastIndex)) candidate = fuzzyLinkCandidate;
			if (!candidate) break;
			if (candidate === fuzzyEmailCandidate) fuzzyEmailCandidate = void 0;
			else if (candidate === fuzzyLinkCandidate) fuzzyLinkCandidate = void 0;
			const match = new Match(text, candidate.schema, candidate.index, candidate.lastIndex);
			if (match.schema) this.__schemas__[match.schema].normalize(match, this);
			else this.normalize(match);
			result.push(match);
			pos = candidate.lastIndex;
		}
		if (result.length) return result;
		return null;
	}
	/**
	* Returns fully-formed (not fuzzy) link if it starts at the beginning
	* of the string, and null otherwise.
	*
	* @param text Text to scan.
	*/
	matchAtStart(text) {
		if (!text.length) return null;
		const m = this.re.get_schema_at_start().exec(text);
		if (!m) return null;
		const len = this.testSchemaAt(text, m[2], m[0].length);
		if (!len) return null;
		const match = new Match(text, m[2], m.index + m[1].length, m.index + m[0].length + len);
		this.__schemas__[match.schema].normalize(match, this);
		return match;
	}
	/**
	* Load (or merge) new TLDs list. Those are used for fuzzy links (without
	* prefix) to avoid false positives. By default this algorithm is used:
	*
	* - hostname with any 2-letter root zones are ok.
	* - biz|com|edu|gov|net|org|pro|web|xxx|aero|asia|coop|info|museum|name|shop|рф
	*   are ok.
	* - encoded (`xn--...`) root zones are ok.
	*
	* If list is replaced, then exact match for 2-chars root zones will be checked.
	*
	* @param list List of TLDs.
	* @param keepOld Merge with current list if `true` (`false` by default).
	*/
	tlds(list, keepOld = false) {
		list = Array.isArray(list) ? list : [list];
		if (!keepOld) this.__opts__.tlds = list;
		else this.__opts__.tlds = this.__opts__.tlds.concat(list);
		this.re.set({
			...this.__opts__,
			schema_names: Object.keys(this.__schemas__)
		});
		return this;
	}
	/**
	* Default normalizer (if schema does not define its own).
	*
	* @param match Match to normalize.
	*/
	normalize(match) {
		if (!match.schema) match.url = `http://${match.url}`;
		if (match.schema === "mailto:" && !/^mailto:/i.test(match.url)) match.url = `mailto:${match.url}`;
	}
};
// packages/kernel/src/text/links.ts
const explicitLinks = new LinkifyIt({
	fuzzyLink: false,
	fuzzyEmail: false,
	urlAuth: true
});
const fuzzyLinks = new LinkifyIt({
	fuzzyLink: true,
	fuzzyEmail: false,
	urlAuth: true
});
function httpLinks(text, fuzzyLink = false) {
	return ((fuzzyLink ? fuzzyLinks : explicitLinks).match(text) ?? []).flatMap((match) => {
		if (match.schema !== "http:" && match.schema !== "https:" && !(fuzzyLink && match.schema === "")) return [];
		const url = URL.parse(match.schema === "" ? match.url : match.raw);
		return url ? [{
			index: match.index,
			lastIndex: match.lastIndex,
			url
		}] : [];
	});
}
// packages/actions/src/refs.ts
function redactGitDiagnostic(value, token) {
	for (const { url, index, lastIndex } of httpLinks(value).reverse()) {
		if (!url.username && !url.password) continue;
		if (url.username) url.username = "REDACTED";
		if (url.password) url.password = "REDACTED";
		value = value.slice(0, index) + url.href + value.slice(lastIndex);
	}
	if (token) for (const secret of [token, Buffer.from(`x-access-token:${token}`).toString("base64")]) value = value.replaceAll(secret, "[REDACTED]");
	return value.replace(re2(/(authorization:[ \t]*)[^\r\n]+/gi), "$1[REDACTED]");
}
function gitFailure(command, result, token) {
	const status = result.status === null ? result.signal ? `signal ${result.signal}` : "could not complete" : `exit ${result.status}`;
	const detail = [...new Set([
		result.error,
		result.stderr,
		result.stdout
	].map((value) => value?.trim()).filter(Boolean))].join("\n");
	return new ActionFailure({ message: `Git ${command} failed (${status}): ${detail ? redactGitDiagnostic(detail, token) : "no diagnostic output"}` });
}
function createGit(root, token, keyring) {
	const env = { ...process.env };
	if (token) {
		env.GIT_CONFIG_COUNT = "1";
		env.GIT_CONFIG_KEY_0 = `http.${githubWebOrigin}/.extraheader`;
		env.GIT_CONFIG_VALUE_0 = `AUTHORIZATION: basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
	}
	if (keyring) env.GNUPGHOME = keyring;
	const run = (input, args) => sync(() => git(args, {
		cwd: root,
		env,
		...input === void 0 ? {} : { input }
	}));
	const output = (input, args) => run(input, args).pipe(flatMap((result) => result.ok && args[0] === "push" && re2(/bypass(?:ed|ing)?[^\r\n]*(?:rule|protect)|(?:rule|protect)[^\r\n]*bypass/i).test(result.stderr) ? fail(new ActionFailure({ message: `Git push reported a repository protection bypass; stop and inspect the remote state: ${redactGitDiagnostic(result.stderr.trim(), token)}` })) : result.ok ? succeed(result.stdout) : fail(gitFailure(args[0], result, token))));
	return {
		read: (...args) => output(void 0, args),
		write: (input, ...args) => output(input, args),
		exists: (ref) => run(void 0, [
			"rev-parse",
			"--verify",
			ref
		]).pipe(map((result) => result.ok))
	};
}
function importKey(keyring, publicKey) {
	return gen(function* () {
		yield* fromResult(attempt(() => writeFileSync(join(keyring, "gpg.conf"), "no-autostart\n")));
		if ((yield* sync(() => spawnSync("gpg", [
			"--batch",
			"--no-tty",
			"--import"
		], {
			env: {
				...process.env,
				GNUPGHOME: keyring
			},
			encoding: "utf8",
			input: publicKey
		}))).status !== 0) return yield* new ActionFailure({ message: "Could not import the signing key" });
	});
}
function verifyTag(git, ref, change, message) {
	return gen(function* () {
		if ((yield* git.read("cat-file", "-t", ref)) !== "tag" || (yield* git.read("rev-parse", `${ref}^{commit}`)) !== change.commit) return yield* new ActionFailure({ message });
		if (change.signed) yield* git.read("verify-tag", ref);
	});
}
function verifyPublishedTag(git, remote, ref, change) {
	return gen(function* () {
		yield* git.read("fetch", "--no-tags", remote, ref);
		if ((yield* git.read("rev-parse", "FETCH_HEAD")) !== change.expected) return yield* new ActionFailure({ message: "Published version tag changed" });
		yield* verifyTag(git, "FETCH_HEAD", change, "Published version tag changed");
	});
}
function createTag(git, ref, change, version) {
	return gen(function* () {
		if (change.object === void 0) {
			yield* git.read("tag", change.signed ? "-s" : "-a", "-m", `Release ${version}`, "--", change.name, change.commit);
			return;
		}
		yield* git.read("update-ref", ref, yield* git.write(change.object, "mktag"), "");
	});
}
function publishedTag(git, remote, ref, change) {
	return gen(function* () {
		if (!splitFields(yield* git.read("ls-remote", remote, ref), re2(/\s+/))[0]) return false;
		yield* git.read("fetch", "--no-tags", remote, ref);
		return yield* verifyTag(git, "FETCH_HEAD", change, "Published tag differs from the ref plan").pipe(as(true), orElseSucceed(() => false));
	});
}
function prepareTag(git, remote, ref, change, version) {
	return gen(function* () {
		if (change.replaces && (yield* git.exists(ref)) && (yield* git.read("rev-parse", `${ref}^{commit}`)) !== change.commit) yield* git.read("update-ref", "-d", ref);
		if (!(yield* git.exists(ref)) && (yield* publishedTag(git, remote, ref, change))) yield* git.read("update-ref", ref, "FETCH_HEAD", "");
		if (yield* git.exists(ref)) yield* verifyTag(git, ref, change, "Local tag differs from the ref plan");
		else {
			yield* createTag(git, ref, change, version);
			yield* verifyTag(git, ref, change, "Created tag differs from the ref plan");
		}
		return yield* git.read("rev-parse", ref);
	});
}
function prepareAncestry(evidence, git, remote) {
	return gen(function* () {
		if (![
			evidence.sourceSha,
			evidence.commit,
			evidence.tree,
			evidence.ancestryCommit,
			evidence.expected
		].every((value) => shaPattern.test(value)) || evidence.sourceSha !== evidence.expected) return yield* new ActionFailure({ message: "Invalid distribution evidence" });
		const ref = `refs/heads/${evidence.branch}`;
		yield* git.read("check-ref-format", ref);
		for (const commit of [evidence.commit, evidence.ancestryCommit]) {
			yield* git.read("fetch", "--no-tags", remote, commit);
			yield* git.read("verify-commit", commit);
		}
		if ((yield* git.read("rev-parse", `${evidence.commit}^{tree}`)) !== evidence.tree || (yield* git.read("show", "-s", "--format=%P", evidence.commit)) !== evidence.sourceSha || (yield* git.read("show", "-s", "--format=%P", evidence.ancestryCommit)) !== `${evidence.sourceSha} ${evidence.commit}` || (yield* git.read("rev-parse", `${evidence.ancestryCommit}^{tree}`)) !== (yield* git.read("rev-parse", `${evidence.sourceSha}^{tree}`))) return yield* new ActionFailure({ message: "Distribution ancestry proof differs from the plan" });
		const current = splitFields(yield* git.read("ls-remote", remote, ref), re2(/\s+/))[0];
		if (current === evidence.expected) return true;
		if (current === evidence.ancestryCommit) return false;
		if (current) {
			yield* git.read("fetch", "--no-tags", remote, ref);
			yield* git.read("merge-base", "--is-ancestor", evidence.ancestryCommit, "FETCH_HEAD");
			return false;
		}
		return yield* new ActionFailure({ message: "Distribution source branch disappeared" });
	});
}
function publish(plan, git, remote) {
	return gen(function* () {
		if (plan.distribution && (plan.changes.some((change) => change.commit !== plan.distribution?.commit) || !plan.changes.some((change) => change.annotated))) return yield* new ActionFailure({ message: "Distribution refs must target the authorized distribution commit" });
		const leases = [];
		const refspecs = [];
		let versionTag;
		if (plan.distribution && (yield* prepareAncestry(plan.distribution, git, remote))) {
			const ref = `refs/heads/${plan.distribution.branch}`;
			leases.push(`--force-with-lease=${ref}:${plan.distribution.expected}`);
			refspecs.push(`${plan.distribution.ancestryCommit}:${ref}`);
		}
		for (const change of plan.changes) {
			if (!shaPattern.test(change.commit) || change.expected !== null && !shaPattern.test(change.expected)) return yield* new ActionFailure({ message: "Invalid ref object" });
			const ref = `refs/tags/${change.name}`;
			yield* git.read("check-ref-format", ref);
			if (!(yield* git.exists(`${change.commit}^{commit}`))) yield* git.read("fetch", "--no-tags", remote, change.commit);
			yield* git.read("cat-file", "-e", `${change.commit}^{commit}`);
			if (change.annotated && change.expected !== null && !change.replaces) {
				yield* verifyPublishedTag(git, remote, ref, change);
				continue;
			}
			const object = change.annotated ? yield* prepareTag(git, remote, ref, change, plan.version) : change.commit;
			if (change === plan.changes[0] && change.annotated && change.object === void 0) versionTag = {
				name: change.name,
				commit: change.commit,
				oid: object
			};
			if (plan.distribution && splitFields(yield* git.read("ls-remote", remote, ref), re2(/\s+/))[0] === object) continue;
			leases.push(`--force-with-lease=${ref}:${change.expected ?? ""}`);
			refspecs.push(`${object}:${ref}`);
		}
		if (refspecs.length) yield* git.read("push", "--atomic", ...leases, remote, ...refspecs);
		return versionTag;
	});
}
function scratchRepository(root) {
	return gen(function* () {
		if (git(["rev-parse", "--git-dir"], { cwd: root }).ok) return void 0;
		const scratch = join(process.env.RUNNER_TEMP || tmpdir(), `beepboop-refs-${randomUUID()}`);
		if (git([
			"init",
			"--quiet",
			scratch
		]).ok) return scratch;
		return yield* new ActionFailure({ message: "Could not create a repository for the release refs" });
	});
}
function publishRefs(plan, root, remote, token) {
	const publicKey = plan.publicKey;
	if (plan.distribution && publicKey === void 0) return fail(new ActionFailure({ message: "Distribution publication requires the signing key" }));
	return acquireUseRelease(scratchRepository(root), (scratch) => {
		const repository = scratch ?? root;
		if (publicKey === void 0) return publish(plan, createGit(repository, token), remote);
		return acquireUseRelease(fromResult(attempt(() => mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), "beepboop-gnupg-")))), (keyring) => importKey(keyring, publicKey).pipe(andThen(publish(plan, createGit(repository, token, keyring), remote))), (keyring) => sync(() => rmSync(keyring, {
			recursive: true,
			force: true
		})));
	}, (scratch) => sync(() => scratch && rmSync(scratch, {
		recursive: true,
		force: true
	})));
}
if (import.meta.main) await runMain(gen(function* () {
	const { REF_PLAN, REF_TOKEN, GITHUB_WORKSPACE } = process.env;
	if (!REF_PLAN) return yield* fromResult(refuse("Ref plan required"));
	if (!REF_TOKEN) return yield* fromResult(refuse("Repository token required"));
	if (!GITHUB_WORKSPACE) return yield* fromResult(refuse("Checkout directory required"));
	const plan = yield* fromResult(attempt(() => JSON.parse(REF_PLAN)).pipe(flatMap$1((value) => decode(refPlanSchema, value))));
	if (!repositoryNamePattern.test(plan.repository)) return yield* fromResult(refuse("Invalid repository in the ref plan"));
	const versionTag = yield* publishRefs(plan, GITHUB_WORKSPACE, `${githubWebOrigin}/${plan.repository}.git`, REF_TOKEN);
	if (versionTag) yield* writeOutput("version-tag", JSON.stringify(versionTag));
}));
export { publishRefs };

//# sourceMappingURL=refs.ts.map