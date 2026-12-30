// @bun
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { Clock, mask, runWarning } from "./shared/workflow-commands-856cede9.js";
import { NullOr, String as String$1, TaggedError$1 as TaggedError, Tuple, TupleWithRest, Union, Unknown, acquireRelease, acquireUseRelease, as, attemptWith, awaitWith, catchDecoding, decodeSync, errorMessage, failWith, flatMap, fnUntraced, forEach, fromResult, gen, getOrUndefined, map, mapError, matchesPattern, mutable, mutableArray, mutableRecord, mutableStruct, optional, promise, re2, result, runSync, scoped, sleep, splitFields, succeed, succeedSome, sync, tap, try_ as try_$1, try_$1 as try_, void_ } from "./shared/host-environment-a011892f.js";
import { attempt as attempt$1, claimStep, deprecatedLedgerPackageChannel, executionIdFrom, fail as fail$1, githubSecretNamePattern, ledgerManagers, nextStep, publishRunnerPaths, publisherAuth, registryVariables, releasedState, required, runMain, settledStep } from "./shared/main-5214b116.js";
import { call, serviceOrigin } from "./shared/session-d0e1480b.js";
import { textSchema } from "./shared/schema-result-e8fa657c.js";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, resolve } from "node:path";
import { decodeWith } from "./shared/decode-7ecabb38.js";
import "./shared/relative-path-9bb85d76.js";
// packages/kernel/src/crypto/digest.ts
function hex(bytes) {
	return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function digestHex(algorithm, data) {
	const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
	return hex(new Uint8Array(await crypto.subtle.digest(algorithm, bytes)));
}
// packages/discovery/src/domain/analysis/metadata-fields.ts
const readmeFile = re2(/^readme(?:\.[^/]*)?$/i);
const licenseFile = re2(/^(?:licen[cs]e|copying)[^/]*$/i);
function filled(value) {
	return typeof value === "string" && value.trim() !== "";
}
function lacking(fields) {
	return Object.entries(fields).flatMap(([field, present]) => present ? [] : [field]);
}
// packages/discovery/src/domain/managers/nuget-version.ts
/** NuGet drops build metadata, leading zeros and a fourth part of zero, and adds missing parts. */
function normalizedNugetVersion(version) {
	const [main = ""] = version.split("+");
	const dash = main.indexOf("-");
	const numbers = (dash < 0 ? main : main.slice(0, dash)).split(".");
	if (!numbers.every((part) => re2(/^\d+$/).test(part))) return version;
	const parts = numbers.map((part) => part.replace(re2(/^0+(\d)/), "$1"));
	while (parts.length < 3) parts.push("0");
	if (parts.length === 4 && parts[3] === "0") parts.pop();
	return parts.join(".") + (dash < 0 ? "" : main.slice(dash));
}
// packages/domain/src/nuget-pack.ts
/** `dotnet pack` builds nothing for a project that sets GeneratePackageOnBuild, and then fails on the missing files. */
const nugetPackOptions = [
	"--configuration",
	"Release",
	"-p:GeneratePackageOnBuild=false"
];
// packages/host/src/process.ts
function terminate(child) {
	return promise(async () => {
		if (child.exitCode !== null || child.signalCode !== null) return;
		child.kill("SIGTERM");
		const escalation = setTimeout(() => child.kill("SIGKILL"), 1e3);
		try {
			await child.exited;
		} finally {
			clearTimeout(escalation);
		}
	});
}
// packages/kernel/src/crypto/sha256.ts
function sha256Hex(data) {
	return digestHex("SHA-256", data);
}
// node_modules/@rgrove/parse-xml/dist/lib/StringScanner.js
const emptyString$1 = "";
const surrogatePair = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
/** @private */
var StringScanner = class {
	constructor(string) {
		this.charCount = this.charLength(string, true);
		this.charIndex = 0;
		this.length = string.length;
		this.multiByteMode = this.charCount !== this.length;
		this.string = string;
		if (this.multiByteMode) {
			let charsToBytes = [];
			for (let byteIndex = 0, charIndex = 0; charIndex <= this.charCount; ++charIndex) {
				charsToBytes[charIndex] = byteIndex;
				byteIndex += string.codePointAt(byteIndex) > 65535 ? 2 : 1;
			}
			this.charsToBytes = charsToBytes;
		}
	}
	/**
	* Whether the current character index is at the end of the input string.
	*/
	get isEnd() {
		return this.charIndex >= this.charCount;
	}
	/**
	* Returns the number of characters in the given string, which may differ from
	* the byte length if the string contains multibyte characters.
	*/
	charLength(string, multiByteSafe = this.multiByteMode) {
		return multiByteSafe ? string.replace(surrogatePair, "_").length : string.length;
	}
	/**
	* Advances the scanner by the given number of characters, stopping if the end
	* of the string is reached.
	*/
	advance(count = 1) {
		this.charIndex = Math.min(this.charCount, this.charIndex + count);
	}
	/**
	* Returns the byte index of the given character index in the string. The two
	* may differ in strings that contain multibyte characters.
	*/
	charIndexToByteIndex(charIndex = this.charIndex) {
		return this.multiByteMode ? this.charsToBytes[charIndex] ?? 1e400 : charIndex;
	}
	/**
	* Consumes and returns the given number of characters if possible, advancing
	* the scanner and stopping if the end of the string is reached.
	*
	* If no characters could be consumed, an empty string will be returned.
	*/
	consume(charCount = 1) {
		let chars = this.peek(charCount);
		this.advance(charCount);
		return chars;
	}
	/**
	* Consumes and returns the given number of bytes if possible, advancing the
	* scanner and stopping if the end of the string is reached.
	*
	* It's up to the caller to ensure that the given byte count doesn't split a
	* multibyte character.
	*
	* If no bytes could be consumed, an empty string will be returned.
	*/
	consumeBytes(byteCount) {
		let byteIndex = this.charIndexToByteIndex();
		let result = this.string.slice(byteIndex, byteIndex + byteCount);
		this.advance(this.charLength(result));
		return result;
	}
	/**
	* Consumes and returns all characters for which the given function returns
	* `true`, stopping when `false` is returned or the end of the input is
	* reached.
	*/
	consumeMatchFn(fn) {
		let { length, multiByteMode, string } = this;
		let startByteIndex = this.charIndexToByteIndex();
		let endByteIndex = startByteIndex;
		if (multiByteMode) while (endByteIndex < length) {
			let char = string[endByteIndex];
			let isSurrogatePair = char >= "\ud800" && char <= "\udbff";
			if (isSurrogatePair) char += string[endByteIndex + 1];
			if (!fn(char)) break;
			endByteIndex += isSurrogatePair ? 2 : 1;
		}
		else while (endByteIndex < length && fn(string[endByteIndex])) ++endByteIndex;
		return this.consumeBytes(endByteIndex - startByteIndex);
	}
	/**
	* Consumes the given string if it exists at the current character index, and
	* advances the scanner.
	*
	* If the given string doesn't exist at the current character index, an empty
	* string will be returned and the scanner will not be advanced.
	*/
	consumeString(stringToConsume) {
		let { length } = stringToConsume;
		let byteIndex = this.charIndexToByteIndex();
		if (stringToConsume === this.string.slice(byteIndex, byteIndex + length)) {
			this.advance(length === 1 ? 1 : this.charLength(stringToConsume));
			return stringToConsume;
		}
		return emptyString$1;
	}
	/**
	* Consumes characters until the given global regex is matched, advancing the
	* scanner up to (but not beyond) the beginning of the match. If the regex
	* doesn't match, nothing will be consumed.
	*
	* Returns the consumed string, or an empty string if nothing was consumed.
	*/
	consumeUntilMatch(regex) {
		let matchByteIndex = this.string.slice(this.charIndexToByteIndex()).search(regex);
		return matchByteIndex > 0 ? this.consumeBytes(matchByteIndex) : emptyString$1;
	}
	/**
	* Consumes characters until the given string is found, advancing the scanner
	* up to (but not beyond) that point. If the string is never found, nothing
	* will be consumed.
	*
	* Returns the consumed string, or an empty string if nothing was consumed.
	*/
	consumeUntilString(searchString) {
		let byteIndex = this.charIndexToByteIndex();
		let matchByteIndex = this.string.indexOf(searchString, byteIndex);
		return matchByteIndex > 0 ? this.consumeBytes(matchByteIndex - byteIndex) : emptyString$1;
	}
	/**
	* Returns the given number of characters starting at the current character
	* index, without advancing the scanner and without exceeding the end of the
	* input string.
	*/
	peek(count = 1) {
		let { charIndex, string } = this;
		return this.multiByteMode ? string.slice(this.charIndexToByteIndex(charIndex), this.charIndexToByteIndex(charIndex + count)) : string.slice(charIndex, charIndex + count);
	}
	/**
	* Resets the scanner position to the given character _index_, or to the start
	* of the input string if no index is given.
	*
	* If _index_ is negative, the scanner position will be moved backward by that
	* many characters, stopping if the beginning of the string is reached.
	*/
	reset(index = 0) {
		this.charIndex = index >= 0 ? Math.min(this.charCount, index) : Math.max(0, this.charIndex + index);
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/syntax.js
/**
* Regular expression that matches one or more `AttValue` characters in a
* double-quoted attribute value.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-AttValue
*/
const attValueCharDoubleQuote = /["&<]/;
/**
* Regular expression that matches one or more `AttValue` characters in a
* single-quoted attribute value.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-AttValue
*/
const attValueCharSingleQuote = /['&<]/;
/**
* Regular expression that matches a whitespace character that should be
* normalized to a space character in an attribute value.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#AVNormalize
*/
const attValueNormalizedWhitespace = /\r\n|[\n\r\t]/g;
/**
* Regular expression that matches one or more characters that signal the end of
* XML `CharData` content.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#dt-chardata
*/
const endCharData = /<|&|]]>/;
/**
* Regular expression that matches a CRLF sequence or a lone CR character, both
* of which should be normalized to a single LF character.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-line-ends
*/
const lineBreakToNormalize = /\r\n?/g;
/**
* Regular expression that matches a character that ends a run of unquoted text
* inside a markup declaration in a DTD internal subset.
*
* Quotes begin literals and `>` ends the declaration. `<` and `]` can't appear
* outside a literal in a well-formed markup declaration, so they're matched in
* order to be rejected. The end of the input is matched so that an unclosed
* declaration is consumed (and its characters validated) in full.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-markupdecl
*/
const markupDeclarationDelimiter = /["'<>\]]|$/;
/**
* Mapping of predefined entity names to their replacement values.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-predefined-ent
*/
const predefinedEntities = Object.freeze(Object.assign(Object.create(null), {
	amp: "&",
	apos: "'",
	gt: ">",
	lt: "<",
	quot: "\""
}));
/**
* Returns `true` if _char_ is an XML `NameChar`, `false` if it isn't.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-NameChar
*/
function isNameChar(char) {
	let cp = char.codePointAt(0);
	return cp >= 97 && cp <= 122 || cp >= 65 && cp <= 90 || cp >= 48 && cp <= 57 || cp === 45 || cp === 46 || cp === 183 || cp >= 768 && cp <= 879 || cp === 8255 || cp === 8256 || isNameStartChar(char, cp);
}
/**
* Returns `true` if _char_ is an XML `NameStartChar`, `false` if it isn't.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-NameStartChar
*/
function isNameStartChar(char, cp = char.codePointAt(0)) {
	return cp >= 97 && cp <= 122 || cp >= 65 && cp <= 90 || cp === 58 || cp === 95 || cp >= 192 && cp <= 214 || cp >= 216 && cp <= 246 || cp >= 248 && cp <= 767 || cp >= 880 && cp <= 893 || cp >= 895 && cp <= 8191 || cp === 8204 || cp === 8205 || cp >= 8304 && cp <= 8591 || cp >= 11264 && cp <= 12271 || cp >= 12289 && cp <= 55295 || cp >= 63744 && cp <= 64975 || cp >= 65008 && cp <= 65533 || cp >= 65536 && cp <= 983039;
}
/**
* Returns `true` if _char_ is a valid reference character (which may appear
* between `&` and `;` in a reference), `false` otherwise.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-references
*/
function isReferenceChar(char) {
	return char === "#" || isNameChar(char);
}
/**
* Returns `true` if _char_ is an XML whitespace character, `false` otherwise.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#white
*/
function isWhitespace(char) {
	let cp = char.codePointAt(0);
	return cp === 32 || cp === 9 || cp === 10 || cp === 13;
}
/**
* Returns `true` if _codepoint_ is a valid XML `Char` code point, `false`
* otherwise.
*
* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-Char
*/
function isXmlCodePoint(cp) {
	return cp >= 32 && cp <= 55295 || cp === 10 || cp === 9 || cp === 13 || cp >= 57344 && cp <= 65533 || cp >= 65536 && cp <= 1114111;
}
// node_modules/@rgrove/parse-xml/dist/lib/XmlNode.js
/**
* Base interface for a node in an XML document.
*/
var XmlNode = class XmlNode {
	constructor() {
		/**
		* Parent node of this node, or `null` if this node has no parent.
		*/
		this.parent = null;
		/**
		* Starting byte offset of this node in the original XML string, or `-1` if
		* the offset is unknown.
		*/
		this.start = -1;
		/**
		* Ending byte offset of this node in the original XML string, or `-1` if the
		* offset is unknown.
		*/
		this.end = -1;
	}
	/**
	* Document that contains this node, or `null` if this node is not associated
	* with a document.
	*/
	get document() {
		let node = this.parent;
		while (node !== null) {
			if (node.type === XmlNode.TYPE_DOCUMENT) return node;
			node = node.parent;
		}
		return null;
	}
	/**
	* Whether this node is the root node of the document (also known as the
	* document element).
	*/
	get isRootNode() {
		return this.parent?.type === XmlNode.TYPE_DOCUMENT && this.type === XmlNode.TYPE_ELEMENT;
	}
	/**
	* Whether whitespace should be preserved in the content of this element and
	* its children.
	*
	* This is influenced by the value of the special `xml:space` attribute, and
	* will be `true` for any node whose `xml:space` attribute is set to
	* "preserve". If a node has no such attribute, it will inherit the value of
	* the nearest ancestor that does (if any).
	*
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-white-space
	*/
	get preserveWhitespace() {
		return !!this.parent?.preserveWhitespace;
	}
	/**
	* Type of this node.
	*
	* The value of this property is a string that matches one of the static
	* `TYPE_*` properties on the `XmlNode` class (e.g. `TYPE_ELEMENT`,
	* `TYPE_TEXT`, etc.).
	*
	* The `XmlNode` class itself is a base class and doesn't have its own type
	* name.
	*/
	get type() {
		return "";
	}
	/**
	* Returns a JSON-serializable object representing this node, minus properties
	* that could result in circular references.
	*/
	toJSON() {
		let json = { type: this.type };
		if (this.isRootNode) json.isRootNode = true;
		if (this.preserveWhitespace) json.preserveWhitespace = true;
		if (this.start !== -1) {
			json.start = this.start;
			json.end = this.end;
		}
		return json;
	}
};
/**
* Type value for an `XmlCdata` node.
*/
XmlNode.TYPE_CDATA = "cdata";
/**
* Type value for an `XmlComment` node.
*/
XmlNode.TYPE_COMMENT = "comment";
/**
* Type value for an `XmlDocument` node.
*/
XmlNode.TYPE_DOCUMENT = "document";
/**
* Type value for an `XmlDocumentType` node.
*/
XmlNode.TYPE_DOCUMENT_TYPE = "doctype";
/**
* Type value for an `XmlElement` node.
*/
XmlNode.TYPE_ELEMENT = "element";
/**
* Type value for an `XmlProcessingInstruction` node.
*/
XmlNode.TYPE_PROCESSING_INSTRUCTION = "pi";
/**
* Type value for an `XmlText` node.
*/
XmlNode.TYPE_TEXT = "text";
/**
* Type value for an `XmlDeclaration` node.
*/
XmlNode.TYPE_XML_DECLARATION = "xmldecl";
// node_modules/@rgrove/parse-xml/dist/lib/XmlText.js
/**
* Text content within an XML document.
*/
var XmlText = class extends XmlNode {
	constructor(text = "") {
		super();
		this.text = text;
	}
	get type() {
		return XmlNode.TYPE_TEXT;
	}
	toJSON() {
		return Object.assign(XmlNode.prototype.toJSON.call(this), { text: this.text });
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlCdata.js
/**
* A CDATA section within an XML document.
*/
var XmlCdata = class extends XmlText {
	get type() {
		return XmlNode.TYPE_CDATA;
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlComment.js
/**
* A comment within an XML document.
*/
var XmlComment = class extends XmlNode {
	constructor(content = "") {
		super();
		this.content = content;
	}
	get type() {
		return XmlNode.TYPE_COMMENT;
	}
	toJSON() {
		return Object.assign(XmlNode.prototype.toJSON.call(this), { content: this.content });
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlDeclaration.js
/**
* An XML declaration within an XML document.
*
* @example
*
* ```xml
* <?xml version="1.0" encoding="UTF-8"?>
* ```
*/
var XmlDeclaration = class extends XmlNode {
	constructor(version, encoding, standalone) {
		super();
		this.version = version;
		this.encoding = encoding ?? null;
		this.standalone = standalone ?? null;
	}
	get type() {
		return XmlNode.TYPE_XML_DECLARATION;
	}
	toJSON() {
		let json = XmlNode.prototype.toJSON.call(this);
		json.version = this.version;
		for (let key of ["encoding", "standalone"]) if (this[key] !== null) json[key] = this[key];
		return json;
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlElement.js
/**
* Element in an XML document.
*/
var XmlElement = class XmlElement extends XmlNode {
	constructor(name, attributes = Object.create(null), children = []) {
		super();
		this.name = name;
		this.attributes = attributes;
		this.children = children;
	}
	/**
	* Whether this element is empty (meaning it has no children).
	*/
	get isEmpty() {
		return this.children.length === 0;
	}
	get preserveWhitespace() {
		let node = this;
		while (node instanceof XmlElement) {
			if ("xml:space" in node.attributes) return node.attributes["xml:space"] === "preserve";
			node = node.parent;
		}
		return false;
	}
	/**
	* Text content of this element and all its descendants.
	*/
	get text() {
		return this.children.map((child) => "text" in child ? child.text : "").join("");
	}
	get type() {
		return XmlNode.TYPE_ELEMENT;
	}
	toJSON() {
		return Object.assign(XmlNode.prototype.toJSON.call(this), {
			name: this.name,
			attributes: this.attributes,
			children: this.children.map((child) => child.toJSON())
		});
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlDocument.js
/**
* Represents an XML document. All elements within the document are descendants
* of this node.
*/
var XmlDocument = class extends XmlNode {
	constructor(children = []) {
		super();
		this.children = children;
	}
	get document() {
		return this;
	}
	/**
	* Root element of this document, or `null` if this document is empty.
	*/
	get root() {
		for (let child of this.children) if (child instanceof XmlElement) return child;
		return null;
	}
	/**
	* Text content of this document and all its descendants.
	*/
	get text() {
		return this.children.map((child) => "text" in child ? child.text : "").join("");
	}
	get type() {
		return XmlNode.TYPE_DOCUMENT;
	}
	toJSON() {
		return Object.assign(XmlNode.prototype.toJSON.call(this), { children: this.children.map((child) => child.toJSON()) });
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlDocumentType.js
/**
* A document type declaration within an XML document.
*
* @example
*
* ```xml
* <!DOCTYPE kittens [
*   <!ELEMENT kittens (#PCDATA)>
* ]>
* ```
*/
var XmlDocumentType = class extends XmlNode {
	constructor(name, publicId, systemId, internalSubset) {
		super();
		this.name = name;
		this.publicId = publicId ?? null;
		this.systemId = systemId ?? null;
		this.internalSubset = internalSubset ?? null;
	}
	get type() {
		return XmlNode.TYPE_DOCUMENT_TYPE;
	}
	toJSON() {
		let json = XmlNode.prototype.toJSON.call(this);
		json.name = this.name;
		for (let key of [
			"publicId",
			"systemId",
			"internalSubset"
		]) if (this[key] !== null) json[key] = this[key];
		return json;
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlError.js
/**
* An error that occurred while parsing XML.
*/
var XmlError = class extends Error {
	constructor(message, charIndex, xml) {
		let column = 1;
		let line = 1;
		let lineStart = 0;
		let offset = 0;
		for (let i = 0; i < charIndex; ++i) if (xml[offset] === "\n") {
			column = 1;
			line += 1;
			lineStart = ++offset;
		} else {
			column += 1;
			offset += xml.codePointAt(offset) > 65535 ? 2 : 1;
		}
		let eol = xml.indexOf("\n", offset);
		let chars = [...xml.slice(lineStart, eol === -1 ? xml.length : eol)];
		let excerptStart = chars.length > 50 && column >= 40 ? column - 20 : 0;
		let excerpt = chars.slice(excerptStart, excerptStart + 50).join("");
		super(`${message} (line ${line}, column ${column})\n  ${excerpt}\n` + " ".repeat(column - excerptStart + 1) + "^\n");
		this.column = column;
		this.excerpt = excerpt;
		this.line = line;
		this.name = "XmlError";
		this.pos = charIndex;
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/XmlProcessingInstruction.js
/**
* A processing instruction within an XML document.
*/
var XmlProcessingInstruction = class extends XmlNode {
	constructor(name, content = "") {
		super();
		this.name = name;
		this.content = content;
	}
	get type() {
		return XmlNode.TYPE_PROCESSING_INSTRUCTION;
	}
	toJSON() {
		return Object.assign(XmlNode.prototype.toJSON.call(this), {
			name: this.name,
			content: this.content
		});
	}
};
// node_modules/@rgrove/parse-xml/dist/lib/Parser.js
const defaultMaxElementDepth = 256;
const emptyString = "";
/**
* Parses an XML string into an `XmlDocument`.
*
* @private
*/
var Parser = class {
	/**
	* @param xml XML string to parse.
	* @param options Parser options.
	*/
	constructor(xml, options = {}) {
		this.depth = 0;
		let doc = this.document = new XmlDocument();
		this.currentNode = doc;
		this.maxElementDepth = options.maxElementDepth ?? defaultMaxElementDepth;
		this.options = options;
		this.scanner = new StringScanner(xml);
		if (this.options.includeOffsets) {
			doc.start = 0;
			doc.end = xml.length;
		}
		this.parse();
	}
	/**
	* Adds the given `XmlNode` as a child of `this.currentNode`.
	*/
	addNode(node, charIndex) {
		node.parent = this.currentNode;
		if (this.options.includeOffsets) {
			node.start = this.scanner.charIndexToByteIndex(charIndex);
			node.end = this.scanner.charIndexToByteIndex();
		}
		this.currentNode.children.push(node);
		return true;
	}
	/**
	* Adds the given _text_ to the document, either by appending it to a
	* preceding `XmlText` node (if possible) or by creating a new `XmlText` node.
	*
	* When _normalize_ is `true` (the default), line breaks in _text_ are
	* normalized per section 2.11 of the XML spec. This must be `false` for text
	* that comes from a character or entity reference, since references aren't
	* subject to line break normalization.
	*/
	addText(text, charIndex, normalize = true) {
		let { children } = this.currentNode;
		let { length } = children;
		if (normalize) text = normalizeLineBreaks(text);
		if (length > 0) {
			let prevNode = children[length - 1];
			if (prevNode?.type === XmlNode.TYPE_TEXT) {
				let textNode = prevNode;
				textNode.text += text;
				if (this.options.includeOffsets) textNode.end = this.scanner.charIndexToByteIndex();
				return true;
			}
		}
		return this.addNode(new XmlText(text), charIndex);
	}
	/**
	* Consumes element attributes.
	*
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-starttags
	*/
	consumeAttributes() {
		let attributes = Object.create(null);
		while (this.consumeWhitespace()) {
			let attrName = this.consumeName();
			if (!attrName) break;
			let attrValue = this.consumeEqual() && this.consumeAttributeValue();
			if (attrValue === false) throw this.error("Attribute value expected");
			if (attrName in attributes) throw this.error(`Duplicate attribute: ${attrName}`);
			if (attrName === "xml:space" && attrValue !== "default" && attrValue !== "preserve") throw this.error("Value of the `xml:space` attribute must be \"default\" or \"preserve\"");
			attributes[attrName] = attrValue;
		}
		if (this.options.sortAttributes) {
			let attrNames = Object.keys(attributes).sort();
			let sortedAttributes = Object.create(null);
			for (let i = 0; i < attrNames.length; ++i) {
				let attrName = attrNames[i];
				sortedAttributes[attrName] = attributes[attrName];
			}
			attributes = sortedAttributes;
		}
		return attributes;
	}
	/**
	* Consumes an `AttValue` (attribute value) if possible.
	*
	* @returns
	*   Contents of the `AttValue` minus quotes, or `false` if nothing was
	*   consumed. An empty string indicates that an `AttValue` was consumed but
	*   was empty.
	*
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-AttValue
	*/
	consumeAttributeValue() {
		let { scanner } = this;
		let quote = scanner.peek();
		if (quote !== "\"" && quote !== "'") return false;
		scanner.advance();
		let chars;
		let isClosed = false;
		let value = emptyString;
		let regex = quote === "\"" ? attValueCharDoubleQuote : attValueCharSingleQuote;
		matchLoop: while (!scanner.isEnd) {
			chars = scanner.consumeUntilMatch(regex);
			if (chars) {
				this.validateChars(chars);
				value += chars.replace(attValueNormalizedWhitespace, " ");
			}
			switch (scanner.peek()) {
				case quote:
					isClosed = true;
					break matchLoop;
				case "&":
					value += this.consumeReference();
					continue;
				case "<": throw this.error("Unescaped `<` is not allowed in an attribute value");
				default: break matchLoop;
			}
		}
		if (!isClosed) throw this.error("Unclosed attribute");
		scanner.advance();
		return value;
	}
	/**
	* Consumes a CDATA section if possible.
	*
	* @returns Whether a CDATA section was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-cdata-sect
	*/
	consumeCdataSection() {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		if (!scanner.consumeString("<![CDATA[")) return false;
		let text = scanner.consumeUntilString("]]>");
		this.validateChars(text);
		if (!scanner.consumeString("]]>")) throw this.error("Unclosed CDATA section");
		return this.options.preserveCdata ? this.addNode(new XmlCdata(normalizeLineBreaks(text)), startIndex) : this.addText(text, startIndex);
	}
	/**
	* Consumes character data if possible.
	*
	* @returns Whether character data was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#dt-chardata
	*/
	consumeCharData() {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		let charData = scanner.consumeUntilMatch(endCharData);
		if (!charData) return false;
		this.validateChars(charData);
		if (scanner.peek(3) === "]]>") throw this.error("Element content may not contain the CDATA section close delimiter `]]>`");
		return this.addText(charData, startIndex);
	}
	/**
	* Consumes a comment if possible.
	*
	* @param addToDocument
	*   Whether the comment may be added to the document (subject to the
	*   `preserveComments` option). This should be `false` for comments inside a
	*   DTD internal subset.
	*
	* @returns Whether a comment was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-Comment
	*/
	consumeComment(addToDocument = true) {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		if (!scanner.consumeString("<!--")) return false;
		let content = scanner.consumeUntilString("--");
		this.validateChars(content);
		if (!scanner.consumeString("-->")) {
			if (scanner.peek(2) === "--") throw this.error("The string `--` isn't allowed inside a comment");
			throw this.error("Unclosed comment");
		}
		return addToDocument && this.options.preserveComments ? this.addNode(new XmlComment(normalizeLineBreaks(content)), startIndex) : true;
	}
	/**
	* Consumes a reference in a content context if possible.
	*
	* This differs from `consumeReference()` in that a consumed reference will be
	* added to the document as a text node instead of returned.
	*
	* @returns Whether a reference was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#entproc
	*/
	consumeContentReference() {
		let startIndex = this.scanner.charIndex;
		let ref = this.consumeReference();
		return ref ? this.addText(ref, startIndex, false) : false;
	}
	/**
	* Consumes a doctype declaration if possible.
	*
	* This is a loose implementation since DTDs are otherwise ignored. The
	* internal subset is only scanned closely enough to find where it ends.
	*
	* @returns Whether a doctype declaration was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#dtd
	*/
	consumeDoctypeDeclaration() {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		if (!scanner.consumeString("<!DOCTYPE")) return false;
		let name = this.consumeWhitespace() && this.consumeName();
		if (!name) throw this.error("Expected a name");
		let publicId;
		let systemId;
		if (this.consumeWhitespace()) {
			if (scanner.consumeString("PUBLIC")) {
				publicId = this.consumeWhitespace() && this.consumePubidLiteral();
				if (publicId === false) throw this.error("Expected a public identifier");
			}
			if (publicId !== void 0 || scanner.consumeString("SYSTEM")) {
				systemId = this.consumeWhitespace() && this.consumeSystemLiteral();
				if (systemId === false) throw this.error("Expected a system identifier");
				this.consumeWhitespace();
			}
		}
		let internalSubset;
		if (scanner.consumeString("[")) {
			internalSubset = this.consumeInternalSubset();
			if (!scanner.consumeString("]")) throw this.error("Unclosed internal subset");
			this.consumeWhitespace();
		}
		if (!scanner.consumeString(">")) throw this.error("Unclosed doctype declaration");
		return this.options.preserveDocumentType ? this.addNode(new XmlDocumentType(name, publicId, systemId, internalSubset), startIndex) : true;
	}
	/**
	* Consumes an element if possible.
	*
	* @returns Whether an element was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-element
	*/
	consumeElement() {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		if (!scanner.consumeString("<")) return false;
		let name = this.consumeName();
		if (!name) {
			scanner.reset(startIndex);
			return false;
		}
		if (!(this.depth < this.maxElementDepth)) {
			scanner.reset(startIndex);
			throw this.error(`Maximum element depth of ${this.maxElementDepth} exceeded (see the \`maxElementDepth\` option)`);
		}
		let attributes = this.consumeAttributes();
		let isEmpty = !!scanner.consumeString("/>");
		let element = new XmlElement(name, attributes);
		element.parent = this.currentNode;
		if (!isEmpty) {
			if (!scanner.consumeString(">")) throw this.error(`Unclosed start tag for element \`${name}\``);
			this.currentNode = element;
			this.depth += 1;
			do
				this.consumeCharData();
			while (this.consumeElement() || this.consumeContentReference() || this.consumeCdataSection() || this.consumeProcessingInstruction() || this.consumeComment());
			let endTagMark = scanner.charIndex;
			let endTagName;
			if (!scanner.consumeString("</") || !(endTagName = this.consumeName()) || endTagName !== name) {
				scanner.reset(endTagMark);
				throw this.error(`Missing end tag for element ${name}`);
			}
			this.consumeWhitespace();
			if (!scanner.consumeString(">")) throw this.error(`Unclosed end tag for element ${name}`);
			this.currentNode = element.parent;
			this.depth -= 1;
		}
		return this.addNode(element, startIndex);
	}
	/**
	* Consumes an `Eq` production if possible.
	*
	* @returns Whether an `Eq` production was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-Eq
	*/
	consumeEqual() {
		this.consumeWhitespace();
		if (this.scanner.consumeString("=")) {
			this.consumeWhitespace();
			return true;
		}
		return false;
	}
	/**
	* Consumes the contents of a DTD internal subset, stopping before the closing
	* `]` or at the first content that isn't allowed in an internal subset.
	*
	* The end of the internal subset is the first `]` that isn't inside a
	* comment, processing instruction, or quoted literal, all of which may
	* legally contain `]>`. Since DTDs are otherwise ignored, markup declarations
	* are only scanned closely enough to find where they end.
	*
	* @returns Raw text of the internal subset.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-intSubset
	*/
	consumeInternalSubset() {
		let { scanner } = this;
		let startByteIndex = scanner.charIndexToByteIndex();
		while (this.consumeWhitespace() || this.consumeComment(false) || this.consumeProcessingInstruction(false) || this.consumeMarkupDeclaration() || this.consumeParameterEntityReference());
		return scanner.string.slice(startByteIndex, scanner.charIndexToByteIndex());
	}
	/**
	* Consumes an element, attribute-list, entity, or notation declaration in a
	* DTD internal subset if possible.
	*
	* The declaration isn't fully parsed. Quoted literals are skipped as opaque
	* units, and the declaration ends at the first `>` outside a literal.
	*
	* @returns Whether a markup declaration was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-markupdecl
	*/
	consumeMarkupDeclaration() {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		if (scanner.consumeString("<!ATTLIST")) {
			if (this.options.rejectAttributeListDeclarations) {
				scanner.reset(startIndex);
				throw this.error("Attribute-list declarations aren't allowed when `rejectAttributeListDeclarations` is enabled");
			}
		} else if (!scanner.consumeString("<!ELEMENT") && !scanner.consumeString("<!ENTITY") && !scanner.consumeString("<!NOTATION")) return false;
		for (;;) {
			this.validateChars(scanner.consumeUntilMatch(markupDeclarationDelimiter));
			let char = scanner.peek();
			if (char === ">") {
				scanner.advance();
				return true;
			}
			if (char === "\"" || char === "'") {
				this.consumeSystemLiteral();
				continue;
			}
			throw this.error("Unclosed markup declaration");
		}
	}
	/**
	* Consumes `Misc` content if possible.
	*
	* @returns Whether anything was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-Misc
	*/
	consumeMisc() {
		return this.consumeComment() || this.consumeProcessingInstruction() || this.consumeWhitespace();
	}
	/**
	* Consumes one or more `Name` characters if possible.
	*
	* @returns `Name` characters, or an empty string if none were consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-Name
	*/
	consumeName() {
		return isNameStartChar(this.scanner.peek()) ? this.scanner.consumeMatchFn(isNameChar) : emptyString;
	}
	/**
	* Consumes a parameter entity reference in a DTD internal subset if possible.
	*
	* Since parse-xml doesn't expand parameter entities, a reference is rejected
	* when `rejectAttributeListDeclarations` is enabled, because its replacement
	* text could contain an attribute-list declaration.
	*
	* @returns Whether a parameter entity reference was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-PEReference
	*/
	consumeParameterEntityReference() {
		let { scanner } = this;
		if (scanner.peek() !== "%") return false;
		if (this.options.rejectAttributeListDeclarations) throw this.error("Parameter entity references aren't allowed when `rejectAttributeListDeclarations` is enabled");
		scanner.advance();
		if (!this.consumeName() || !scanner.consumeString(";")) throw this.error("Invalid parameter entity reference");
		return true;
	}
	/**
	* Consumes a processing instruction if possible.
	*
	* @param addToDocument
	*   Whether to add the processing instruction to the document. This should be
	*   `false` for processing instructions inside a DTD internal subset.
	*
	* @returns Whether a processing instruction was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-pi
	*/
	consumeProcessingInstruction(addToDocument = true) {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		if (!scanner.consumeString("<?")) return false;
		let name = this.consumeName();
		if (name) {
			if (name.toLowerCase() === "xml") {
				scanner.reset(startIndex);
				throw this.error("XML declaration isn't allowed here");
			}
		} else throw this.error("Invalid processing instruction");
		if (!this.consumeWhitespace()) {
			if (scanner.consumeString("?>")) return addToDocument ? this.addNode(new XmlProcessingInstruction(name), startIndex) : true;
			throw this.error("Whitespace is required after a processing instruction name");
		}
		let content = scanner.consumeUntilString("?>");
		this.validateChars(content);
		if (!scanner.consumeString("?>")) throw this.error("Unterminated processing instruction");
		return addToDocument ? this.addNode(new XmlProcessingInstruction(name, normalizeLineBreaks(content)), startIndex) : true;
	}
	/**
	* Consumes a prolog if possible.
	*
	* @returns Whether a prolog was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#sec-prolog-dtd
	*/
	consumeProlog() {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		this.consumeXmlDeclaration();
		while (this.consumeMisc());
		if (this.consumeDoctypeDeclaration()) while (this.consumeMisc());
		return startIndex < scanner.charIndex;
	}
	/**
	* Consumes a public identifier literal if possible.
	*
	* @returns
	*   Value of the public identifier literal minus quotes, or `false` if
	*   nothing was consumed. An empty string indicates that a public id literal
	*   was consumed but was empty.
	*
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-PubidLiteral
	*/
	consumePubidLiteral() {
		let startIndex = this.scanner.charIndex;
		let value = this.consumeSystemLiteral();
		if (value !== false && !/^[-\x20\r\na-zA-Z0-9'()+,./:=?;!*#@$_%]*$/.test(value)) {
			this.scanner.reset(startIndex);
			throw this.error("Invalid character in public identifier");
		}
		return value;
	}
	/**
	* Consumes a reference if possible.
	*
	* This differs from `consumeContentReference()` in that a consumed reference
	* will be returned rather than added to the document.
	*
	* @returns
	*   Parsed reference value, or `false` if nothing was consumed (to
	*   distinguish from a reference that resolves to an empty string).
	*
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-Reference
	*/
	consumeReference() {
		let { scanner } = this;
		if (!scanner.consumeString("&")) return false;
		let ref = scanner.consumeMatchFn(isReferenceChar);
		if (scanner.consume() !== ";") throw this.error("Unterminated reference (a reference must end with `;`)");
		let parsedValue;
		if (ref[0] === "#") {
			let codePoint = ref[1] === "x" ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
			if (isNaN(codePoint) || !/^#(?:x[0-9A-Fa-f]+|[0-9]+)$/.test(ref)) throw this.error("Invalid character reference");
			if (!isXmlCodePoint(codePoint)) throw this.error("Character reference resolves to an invalid character");
			parsedValue = String.fromCodePoint(codePoint);
		} else {
			parsedValue = predefinedEntities[ref];
			if (parsedValue === void 0) {
				let { ignoreUndefinedEntities, resolveUndefinedEntity } = this.options;
				let wrappedRef = `&${ref};`;
				if (resolveUndefinedEntity) {
					let resolvedValue = resolveUndefinedEntity(wrappedRef);
					if (resolvedValue !== null && resolvedValue !== void 0) {
						let type = typeof resolvedValue;
						if (type !== "string") throw new TypeError(`\`resolveUndefinedEntity()\` must return a string, \`null\`, or \`undefined\`, but returned a value of type ${type}`);
						return resolvedValue;
					}
				}
				if (ignoreUndefinedEntities) return wrappedRef;
				scanner.reset(-wrappedRef.length);
				throw this.error(`Named entity isn't defined: ${wrappedRef}`);
			}
		}
		return parsedValue;
	}
	/**
	* Consumes a `SystemLiteral` if possible.
	*
	* A `SystemLiteral` is similar to an attribute value, but allows the
	* characters `<` and `&` and doesn't replace references.
	*
	* @returns
	*   Value of the `SystemLiteral` minus quotes, or `false` if nothing was
	*   consumed. An empty string indicates that a `SystemLiteral` was consumed
	*   but was empty.
	*
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-SystemLiteral
	*/
	consumeSystemLiteral() {
		let { scanner } = this;
		let quote = scanner.consumeString("\"") || scanner.consumeString("'");
		if (!quote) return false;
		let value = scanner.consumeUntilString(quote);
		this.validateChars(value);
		if (!scanner.consumeString(quote)) throw this.error("Missing end quote");
		return value;
	}
	/**
	* Consumes one or more whitespace characters if possible.
	*
	* @returns Whether any whitespace characters were consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#white
	*/
	consumeWhitespace() {
		return !!this.scanner.consumeMatchFn(isWhitespace);
	}
	/**
	* Consumes an XML declaration if possible.
	*
	* @returns Whether an XML declaration was consumed.
	* @see https://www.w3.org/TR/2008/REC-xml-20081126/#NT-XMLDecl
	*/
	consumeXmlDeclaration() {
		let { scanner } = this;
		let startIndex = scanner.charIndex;
		if (!scanner.consumeString("<?xml")) return false;
		if (isNameChar(scanner.peek())) {
			scanner.reset(startIndex);
			return false;
		}
		if (!this.consumeWhitespace()) throw this.error("Invalid XML declaration");
		let version = !!scanner.consumeString("version") && this.consumeEqual() && this.consumeSystemLiteral();
		if (version === false) throw this.error("XML version is missing or invalid");
		else if (!/^1\.[0-9]+$/.test(version)) throw this.error("Invalid character in version number");
		let encoding;
		let standalone;
		let hasWhitespace = this.consumeWhitespace();
		if (hasWhitespace && scanner.consumeString("encoding")) {
			let value = this.consumeEqual() && this.consumeSystemLiteral();
			if (value === false) throw this.error("Invalid or unclosed XML declaration");
			else if (!/^[A-Za-z][\w.-]*$/.test(value)) throw this.error("Invalid character in encoding name");
			encoding = value;
			hasWhitespace = this.consumeWhitespace();
		}
		if (hasWhitespace && scanner.consumeString("standalone")) {
			let value = this.consumeEqual() && this.consumeSystemLiteral();
			if (value === false) throw this.error("Invalid or unclosed XML declaration");
			else if (value !== "yes" && value !== "no") throw this.error("Only \"yes\" and \"no\" are permitted as values of `standalone`");
			standalone = value;
			this.consumeWhitespace();
		}
		if (!scanner.consumeString("?>")) throw this.error("Invalid or unclosed XML declaration");
		return this.options.preserveXmlDeclaration ? this.addNode(new XmlDeclaration(version, encoding, standalone), startIndex) : true;
	}
	/**
	* Returns an `XmlError` for the current scanner position.
	*/
	error(message) {
		let { scanner } = this;
		return new XmlError(message, scanner.charIndex, scanner.string);
	}
	/**
	* Parses the XML input.
	*/
	parse() {
		this.scanner.consumeString("﻿");
		this.consumeProlog();
		if (!this.consumeElement()) throw this.error("Root element is missing or invalid");
		while (this.consumeMisc());
		if (!this.scanner.isEnd) throw this.error("Extra content at the end of the document");
	}
	/**
	* Throws an invalid character error if any character in the given _string_
	* isn't a valid XML character.
	*/
	validateChars(string) {
		let { length } = string;
		for (let i = 0; i < length; ++i) {
			let cp = string.codePointAt(i);
			if (!isXmlCodePoint(cp)) {
				this.scanner.reset(-[...string.slice(i)].length);
				throw this.error("Invalid character");
			}
			if (cp > 65535) i += 1;
		}
	}
};
/**
* Normalizes line breaks in the given text by replacing CRLF sequences and lone
* CR characters with LF characters.
*/
function normalizeLineBreaks(text) {
	return text.includes("\r") ? text.replace(lineBreakToNormalize, "\n") : text;
}
// node_modules/@rgrove/parse-xml/dist/index.js
/**
* Parses the given XML string and returns an `XmlDocument` instance
* representing the document tree.
*
* @example
*
* import { parseXml } from '@rgrove/parse-xml';
* let doc = parseXml('<kittens fuzzy="yes">I like fuzzy kittens.</kittens>');
*
* @param xml XML string to parse.
* @param options Parser options.
*/
function parseXml(xml, options) {
	return new Parser(xml, options).document;
}
// packages/discovery/src/domain/managers/msbuild.ts
function elements(parent, name) {
	return parent.children.filter((child) => child instanceof XmlElement && (name === void 0 || child.name === name));
}
// packages/publication/src/runner/metadata.ts
const npmManifest = mutableStruct({
	name: Unknown,
	version: Unknown,
	description: Unknown,
	license: Unknown,
	repository: optional(Union([String$1, mutableStruct({ url: Unknown })])).pipe(catchDecoding(() => succeedSome(void 0))),
	main: optional(Unknown),
	module: optional(Unknown),
	types: optional(Unknown),
	typings: optional(Unknown),
	bin: optional(Unknown),
	exports: optional(Unknown),
	dependencies: optional(Unknown),
	optionalDependencies: optional(Unknown),
	peerDependencies: optional(Unknown)
});
function pythonMissing(metadata, licensed) {
	const [head = "", ...body] = metadata.replace(re2(/\r\n/g), "\n").split("\n\n");
	const headers = head.split("\n").flatMap((line) => {
		const match = re2(/^([\w-]+):\s*(.*)$/).exec(line);
		return match?.[1] && filled(match[2]) ? [match[1].toLowerCase()] : [];
	});
	const has = (...keys) => keys.some((key) => headers.includes(key));
	return lacking({
		README: filled(body.join("\n\n")) || has("description"),
		license: has("license", "license-expression", "license-file"),
		"a license file": licensed,
		urls: has("project-url", "home-page", "download-url")
	});
}
/** Reads the .nuspec that `dotnet pack` wrote. */
function nugetMissing(nuspec) {
	const { root } = parseXml(nuspec);
	const [metadata] = root ? elements(root, "metadata") : [];
	const field = (name) => metadata && elements(metadata, name)[0];
	const text = (name) => field(name)?.text.trim();
	return lacking({
		README: filled(text("readme")),
		description: filled(text("description")) && text("description") !== "Package Description",
		license: filled(text("license")),
		repository: filled(field("repository")?.attributes.url) || filled(text("projectUrl"))
	});
}
function pythonArchiveLicensed(file, entries) {
	if (!file.endsWith(".tar.gz")) return entries.some((entry) => re2(/\.dist-info\/(?:licenses\/[^/]|(?:licen[cs]e|copying)[^/]*$)/i).test(entry));
	return entries.some((entry) => {
		const inner = entry.slice(entry.indexOf("/") + 1);
		return licenseFile.test(inner) || re2(/^LICENSES\/[^/]/).test(inner);
	});
}
const mainProbes = [
	"",
	".js",
	".json",
	".node",
	"/index.js",
	"/index.json",
	"/index.node"
];
const declarationProbes = [
	"",
	".d.ts",
	".ts",
	".tsx",
	"/index.d.ts",
	"/index.ts",
	"/index.tsx"
];
function entryPoints(value) {
	if (typeof value === "string") return [{
		kind: "file",
		path: posix.normalize(value)
	}];
	return value !== null && typeof value === "object" ? Object.values(value).flatMap(entryPoints) : [];
}
function validTarget(value) {
	const forbidden = splitFields(value.slice(2), re2(/[/\\]/)).some((segment) => re2(/^(?:\.{1,2}|node_modules)$/i).test(segment.replace(re2(/%([0-9a-f]{2})/gi), (_, byte) => String.fromCharCode(parseInt(byte, 16)))));
	return value.startsWith("./") && !forbidden && new URL(value, "file:///package/").pathname.startsWith("/package/");
}
function exportTarget(value, pattern) {
	const { href, pathname, search, hash } = new URL(value, "file:///package/");
	const path = posix.normalize(pathname.slice(9));
	if (re2(/%2f|%5c/i).test(href)) return {
		kind: "unusable",
		value
	};
	const decoded = getOrUndefined(try_(() => decodeURIComponent(path)));
	if (pattern && path.includes("*")) return {
		kind: "target",
		entry: {
			kind: "pattern",
			path: decoded ?? path,
			parts: path.split("*"),
			suffix: search + hash
		}
	};
	return decoded === void 0 ? {
		kind: "unusable",
		value
	} : {
		kind: "target",
		entry: {
			kind: "file",
			path: decoded
		}
	};
}
function arrayIndex(key) {
	const index = Number(key);
	return String(index) === key && index >= 0 && index < 0xffffffff;
}
function conditionNames(value, into) {
	if (Array.isArray(value)) for (const fallback of value) conditionNames(fallback, into);
	else if (value !== null && typeof value === "object") for (const [condition, branch] of Object.entries(value)) {
		if (condition !== "default") into.add(condition);
		conditionNames(branch, into);
	}
	return into;
}
function namedLater(outer, later) {
	return conditionNames(later, new Set(outer));
}
function project(world, keep) {
	return {
		active: world.active.filter((name) => keep.has(name)),
		inactive: world.inactive.filter((name) => keep.has(name))
	};
}
function assume(world, condition, active) {
	return active ? {
		active: [...world.active, condition].sort(),
		inactive: world.inactive
	} : {
		active: world.active,
		inactive: [...world.inactive, condition].sort()
	};
}
function distinct(items, key) {
	return [...new Map(items.map((item) => [key(item), item])).values()];
}
const worldKey = (world) => JSON.stringify([world.active, world.inactive]);
function without(world, condition) {
	return {
		active: world.active.filter((name) => name !== condition),
		inactive: world.inactive.filter((name) => name !== condition)
	};
}
function narrower(specific, general) {
	return specific !== general && general.active.every((name) => specific.active.includes(name)) && general.inactive.every((name) => specific.inactive.includes(name));
}
function simplify(worlds) {
	const unique = distinct(worlds, worldKey);
	const keys = new Set(unique.map(worldKey));
	const merged = distinct(unique.map((world) => {
		const condition = [...world.active, ...world.inactive].find((name) => keys.has(worldKey(assume(without(world, name), name, !world.active.includes(name)))));
		return condition === void 0 ? world : without(world, condition);
	}), worldKey);
	const kept = merged.filter((world) => !merged.some((other) => narrower(world, other)));
	return kept.length < unique.length ? simplify(kept) : kept;
}
function simplifyPending(items) {
	const groups = /* @__PURE__ */ new Map();
	for (const item of items) {
		const key = JSON.stringify(item.resolution);
		const group = groups.get(key) ?? {
			resolution: item.resolution,
			worlds: []
		};
		group.worlds.push(item.world);
		groups.set(key, group);
	}
	return [...groups.values()].flatMap((group) => simplify(group.worlds).map((world) => ({
		world,
		resolution: group.resolution
	})));
}
function resolveTargets(value, world, pattern, outer) {
	const settle = (resolution) => ({
		chosen: [],
		pending: [{
			world: project(world, outer),
			resolution
		}]
	});
	if (typeof value === "string") return validTarget(value) ? {
		chosen: [exportTarget(value, pattern)],
		pending: []
	} : settle({
		kind: "invalid",
		value
	});
	if (value === null || Array.isArray(value) && value.length === 0) return settle({ kind: "excluded" });
	if (Array.isArray(value)) {
		const chosen = [];
		const thrown = [];
		let pending = [{
			world: project(world, namedLater(outer, value)),
			resolution: { kind: "unmatched" }
		}];
		for (const [index, fallback] of value.entries()) {
			const keep = namedLater(outer, value.slice(index + 1));
			const next = [];
			for (const previous of pending) {
				const resolved = resolveTargets(fallback, previous.world, pattern, keep);
				chosen.push(...resolved.chosen);
				for (const outcome of resolved.pending) {
					if (outcome.resolution.kind === "malformed") {
						thrown.push({
							world: project(outcome.world, outer),
							resolution: outcome.resolution
						});
						continue;
					}
					const resolution = outcome.resolution.kind === "unmatched" ? previous.resolution : outcome.resolution;
					next.push({
						world: project(outcome.world, keep),
						resolution
					});
				}
			}
			pending = simplifyPending(next);
		}
		return {
			chosen,
			pending: simplifyPending([...thrown, ...pending])
		};
	}
	if (typeof value !== "object") return settle({
		kind: "invalid",
		value
	});
	const numeric = Object.keys(value).find(arrayIndex);
	if (numeric !== void 0) return settle({
		kind: "malformed",
		reason: `numeric key ${JSON.stringify(numeric)}`
	});
	const entries = Object.entries(value);
	const chosen = [];
	const settled = [];
	let unmatched = [project(world, namedLater(outer, value))];
	for (const [index, [condition, branch]] of entries.entries()) {
		const keep = namedLater(outer, Object.fromEntries(entries.slice(index + 1)));
		const next = [];
		for (const current of unmatched) {
			const always = condition === "default" || current.active.includes(condition);
			if (!always && current.inactive.includes(condition)) {
				next.push(project(current, keep));
				continue;
			}
			if (!always) next.push(project(assume(current, condition, false), keep));
			const resolved = resolveTargets(branch, always ? current : assume(current, condition, true), pattern, keep);
			chosen.push(...resolved.chosen);
			for (const outcome of resolved.pending) if (outcome.resolution.kind === "unmatched") next.push(project(outcome.world, keep));
			else settled.push({
				world: project(outcome.world, outer),
				resolution: outcome.resolution
			});
		}
		unmatched = simplify(next);
	}
	return {
		chosen,
		pending: simplifyPending([...settled, ...unmatched.map((current) => ({
			world: project(current, outer),
			resolution: { kind: "unmatched" }
		}))])
	};
}
function exportResolutions(value, pattern) {
	const resolved = resolveTargets(value, {
		active: [],
		inactive: []
	}, pattern, /* @__PURE__ */ new Set());
	return [...resolved.chosen, ...resolved.pending.map((outcome) => outcome.resolution)];
}
function packageExports(field) {
	if (field === void 0) return [];
	if (field === null || typeof field !== "object" || Array.isArray(field)) return exportResolutions(field, false);
	const subpaths = Object.entries(field);
	const subpath = subpaths.find(([key]) => key.startsWith("."));
	const condition = subpaths.find(([key]) => !key.startsWith("."));
	if (subpath && condition) return [{
		kind: "malformed",
		reason: `subpath key ${JSON.stringify(subpath[0])} beside condition key ${JSON.stringify(condition[0])}`
	}];
	return subpath ? subpaths.flatMap(([key, value]) => exportResolutions(value, key.includes("*"))) : exportResolutions(field, false);
}
function urlByteLength(text) {
	return text.length - 2 * (re2(/%/g).match(text)?.length ?? 0);
}
function tripletOffset(length, partial) {
	return 3 * (length + (partial === 1 ? 1 : 0)) + partial;
}
function* wildcardSpellings(raw, partial, suffix) {
	const head = raw.slice(0, partial === 0 ? 0 : 3 - partial);
	const body = raw.slice(head.length).replace(re2(/%([\da-f]{2})/gi), (encoded, hex) => {
		const char = String.fromCharCode(parseInt(hex, 16));
		return re2(/^[\w./~-]$/).test(char) ? char : encoded;
	});
	const first = head.slice(0, 1);
	const second = head.slice(1);
	for (const leading of /* @__PURE__ */ new Set([
		head,
		head.toUpperCase(),
		first.toUpperCase() + second,
		first + second.toUpperCase()
	])) {
		const capture = leading + body;
		yield capture;
		if (suffix.includes("*")) for (const index of [0, 1]) {
			const digit = capture.charAt(index);
			if (re2(/^[\da-f]$/i).test(digit)) yield `${capture.slice(0, index)}%${digit.charCodeAt(0).toString(16)}${capture.slice(index + 1)}`;
		}
	}
}
function patternShipped(files, entry) {
	const [prefix = ""] = entry.parts;
	const [literalPrefix = ""] = prefix.split("%", 1);
	const fixedLength = entry.parts.reduce((sum, part) => sum + urlByteLength(part), 0);
	const prefixLength = urlByteLength(prefix);
	const partial = re2(/%[\da-f]?$/i).exec(prefix)?.[0]?.length ?? 0;
	const start = tripletOffset(prefixLength, partial);
	return [...files].some((file) => {
		if (!file.startsWith(literalPrefix)) return false;
		const bytes = Buffer.from(file);
		const captureLength = (bytes.length - fixedLength) / (entry.parts.length - 1);
		if (!Number.isInteger(captureLength) || start < 0 || start >= bytes.length * 3) return false;
		const triplets = bytes.toString("hex").replace(re2(/../g), "%$&");
		for (const tail of [
			0,
			1,
			2
		]) {
			const end = tripletOffset(prefixLength + captureLength, tail);
			if (end <= start || end > triplets.length) continue;
			for (const capture of wildcardSpellings(triplets.slice(start, end), partial, entry.suffix)) {
				if (!validTarget(`./${capture}`)) continue;
				const path = entry.parts.join(capture);
				if (re2(/%2f|%5c/i).test(path + entry.suffix.replaceAll("*", () => capture))) continue;
				if (getOrUndefined(try_(() => decodeURIComponent(path))) === file) return true;
			}
		}
		return false;
	});
}
function shipped(files, entry, probes) {
	if (entry.kind === "file") return (entry.path.endsWith("/") ? probes.filter((probe) => probe.startsWith("/")) : probes).some((probe) => files.has(posix.normalize(`${entry.path}${probe}`)));
	return patternShipped(files, entry);
}
function unresolved(field) {
	if (field === null || typeof field !== "object") return [];
	return Object.entries(field).flatMap(([name, range]) => typeof range === "string" && re2(/^(?:workspace|catalog):/).test(range) ? [`a published version for ${name} (${range})`] : []);
}
function exportProblem(resolution) {
	switch (resolution.kind) {
		case "invalid": return [`a valid exports target (found ${JSON.stringify(resolution.value)})`];
		case "unusable": return [`a resolvable exports target (found ${JSON.stringify(resolution.value)})`];
		case "malformed": return [`a valid exports map (found ${resolution.reason})`];
		default: return [];
	}
}
function npmMissing(files, manifest) {
	const repository = manifest.repository;
	const packed = new Set(files);
	const main = entryPoints(manifest.main).filter((entry) => !shipped(packed, entry, mainProbes));
	const declarations = [manifest.types, manifest.typings].flatMap((field) => entryPoints(field)).filter((entry) => !shipped(packed, entry, declarationProbes));
	const exports = packageExports(manifest.exports);
	const declared = [...[manifest.module, manifest.bin].flatMap((field) => entryPoints(field)), ...exports.flatMap((resolution) => resolution.kind === "target" ? [resolution.entry] : [])].filter((entry) => !shipped(packed, entry, [""]));
	return [
		...lacking({
			README: files.some((path) => readmeFile.test(path)),
			description: filled(manifest.description),
			license: filled(manifest.license),
			"a license file": files.some((path) => licenseFile.test(path)),
			repository: typeof repository === "string" ? filled(repository) : filled(repository?.url)
		}),
		...new Set([
			...main,
			...declarations,
			...declared
		].map((entry) => entry.path)),
		...new Set(exports.flatMap(exportProblem)),
		...[
			manifest.dependencies,
			manifest.optionalDependencies,
			manifest.peerDependencies
		].flatMap(unresolved)
	];
}
// packages/publication/src/runner/publish.ts
var RunnerFailure = class extends TaggedError("RunnerFailure") {};
function runnerFailure(message) {
	return new RunnerFailure({ message });
}
const fail = failWith(runnerFailure);
const attempt = attemptWith(runnerFailure);
const attemptAsync = awaitWith(runnerFailure);
const longestWait = 18e5;
const workspacePackers = [{
	lockfiles: ["bun.lock", "bun.lockb"],
	command: [
		"bun",
		"pm",
		"pack",
		"--destination"
	]
}, {
	lockfiles: ["pnpm-lock.yaml"],
	command: [
		"pnpm",
		"pack",
		"--pack-destination"
	]
}];
const packageAttempts = 8;
function sha256(path) {
	return fromResult(attempt(() => readFileSync(path))).pipe(flatMap((bytes) => attemptAsync(() => sha256Hex(bytes))));
}
function scratch(name) {
	return acquireRelease(sync(() => attempt(() => mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), `beepboop-${name.replace(re2(/[^\w.-]+/g), "-")}-`)))).pipe(flatMap(fromResult)), (directory) => sync(() => rmSync(directory, {
		recursive: true,
		force: true
	})));
}
const cargoMetadata = mutableStruct({
	target_directory: String$1,
	packages: mutableArray(mutableStruct({
		name: String$1,
		description: optional(NullOr(String$1)),
		license: optional(NullOr(String$1)),
		license_file: optional(NullOr(String$1)),
		repository: optional(NullOr(String$1))
	}))
});
const secretValues = mutableRecord(String$1, String$1);
const tarball = mutableStruct({
	filename: String$1,
	integrity: String$1,
	files: mutableArray(mutableStruct({ path: String$1 }))
});
const packed = mutable(TupleWithRest(Tuple([tarball]), [tarball]));
function checked(runner, command, cwd) {
	return runner.run(command, { cwd }).pipe(flatMap((result) => result.code === 0 ? succeed(result.stdout) : fail(`${command.slice(0, 2).join(" ")} exited ${result.code}\n${result.output.trim()}`)));
}
function packedManifest(runner, file) {
	return checked(runner, [
		"tar",
		"-xzOf",
		file,
		"package/package.json"
	], ".").pipe(flatMap((packaged) => fromResult(attempt(() => decodeSync(npmManifest, JSON.parse(packaged))))));
}
function tarballIndex(runner) {
	return gen(function* () {
		const index = /* @__PURE__ */ new Map();
		if (!runner.tarballs) return index;
		const directory = resolve(runner.tarballs);
		const names = yield* fromResult(attempt(() => readdirSync(directory).filter((name) => name.endsWith(".tgz")).sort()));
		for (const name of names) {
			const file = join(directory, name);
			const manifest = yield* packedManifest(runner, file);
			const key = `${String(manifest.name)}@${String(manifest.version)}`;
			if (index.has(key)) return yield* fail(`${runner.tarballs} holds two tarballs for ${key}`);
			index.set(key, file);
		}
		return index;
	});
}
function prebuilt(runner, file) {
	return gen(function* () {
		const files = (yield* checked(runner, [
			"tar",
			"-tzf",
			file
		], ".")).split("\n").map((line) => line.trim().replace(re2(/^package\//), "")).filter((line) => line !== "" && !line.endsWith("/"));
		const manifest = yield* packedManifest(runner, file);
		const bytes = yield* fromResult(attempt(() => readFileSync(file)));
		return {
			digest: `sha512-${createHash("sha512").update(bytes).digest("base64")}`,
			files: [file],
			missing: npmMissing(files, manifest)
		};
	});
}
function build(runner, pkg, toolchain, tarballs) {
	return gen(function* () {
		const dir = dirname(pkg.manifest);
		if (pkg.manager === "cargo") {
			yield* toolchain;
			const metadata = yield* checked(runner, [
				"cargo",
				"metadata",
				"--format-version",
				"1",
				"--no-deps",
				"--manifest-path",
				pkg.manifest
			], ".");
			const target = yield* fromResult(attempt(() => decodeSync(cargoMetadata, JSON.parse(metadata))));
			const listed = yield* checked(runner, [
				"cargo",
				"package",
				"--list",
				"--manifest-path",
				pkg.manifest
			], ".");
			const own = target.packages.find((entry) => entry.name === pkg.name);
			const lines = listed.split("\n").map((line) => line.trim());
			const missing = lacking({
				README: lines.some((line) => readmeFile.test(line)),
				description: filled(own?.description),
				license: filled(own?.license) || filled(own?.license_file),
				"a license file": lines.some((line) => licenseFile.test(line) || own?.license_file && [own.license_file, basename(own.license_file)].includes(line)),
				repository: filled(own?.repository)
			});
			yield* checked(runner, [
				"cargo",
				"package",
				"--manifest-path",
				pkg.manifest,
				"--locked"
			], ".");
			const file = join(target.target_directory, "package", `${pkg.name}-${pkg.version}.crate`);
			return {
				digest: yield* sha256(file),
				files: [file],
				missing
			};
		}
		if (pkg.manager === "pypi") {
			const out = yield* scratch(pkg.name);
			yield* checked(runner, [
				"uv",
				"build",
				"--project",
				dir,
				"--out-dir",
				out
			], ".");
			const files = yield* fromResult(attempt(() => readdirSync(out).sort().map((file) => join(out, file))));
			const sdist = files.find((file) => file.endsWith(".tar.gz")) ?? files[0];
			if (!sdist) return yield* fail(`uv build produced no distribution for ${pkg.name}`);
			const metadata = yield* checked(runner, sdist.endsWith(".tar.gz") ? [
				"tar",
				"-xzOf",
				sdist,
				`${basename(sdist, ".tar.gz")}/PKG-INFO`
			] : [
				"unzip",
				"-p",
				sdist,
				"*.dist-info/METADATA"
			], ".");
			const listings = yield* forEach(files, (file) => checked(runner, file.endsWith(".tar.gz") ? [
				"tar",
				"-tzf",
				file
			] : [
				"unzip",
				"-Z1",
				file
			], ".").pipe(map((listing) => pythonArchiveLicensed(file, listing.split("\n").map((line) => line.trim())))));
			return {
				digest: yield* sha256(sdist),
				files,
				missing: pythonMissing(metadata, listings.includes(true))
			};
		}
		if (pkg.manager === "nuget") {
			const out = yield* scratch(pkg.name);
			yield* checked(runner, [
				"dotnet",
				"pack",
				pkg.manifest,
				...nugetPackOptions,
				"--output",
				out
			], ".");
			const written = yield* fromResult(attempt(() => readdirSync(out).sort()));
			const expected = `${pkg.name}.${normalizedNugetVersion(pkg.version)}.nupkg`;
			const name = written.find((entry) => entry.toLowerCase() === expected.toLowerCase());
			if (!name) return yield* fail(`dotnet pack wrote ${written.join(", ") || "no files"}, not ${expected}`);
			const file = join(out, name);
			const nuspec = yield* checked(runner, [
				"unzip",
				"-p",
				file,
				"*.nuspec"
			], ".");
			const missing = yield* fromResult(attempt(() => nugetMissing(nuspec)));
			return {
				digest: yield* sha256(file),
				files: [file],
				missing
			};
		}
		const tarball = tarballs.get(`${pkg.name}@${pkg.version}`);
		if (tarball) return yield* prebuilt(runner, tarball);
		if (pkg.generated) return yield* fail(runner.tarballs ? `${runner.tarballs} holds no tarball for ${pkg.name} ${pkg.version}` : `${pkg.name} is generated; pass its tarball through the npm-tarballs input`);
		const out = yield* scratch(pkg.name);
		const packer = workspacePackers.find(({ lockfiles }) => lockfiles.some((file) => runner.exists(file)));
		if (packer) {
			yield* checked(runner, [...packer.command, out], dir);
			const written = yield* fromResult(attempt(() => readdirSync(out).filter((name) => name.endsWith(".tgz"))));
			const [file, ...extra] = written;
			if (!file || extra.length) return yield* fail(`${packer.command.join(" ")} wrote ${written.length} tarballs for ${pkg.name}`);
			return yield* prebuilt(runner, join(out, file));
		}
		const output = yield* checked(runner, [
			"npm",
			"pack",
			"--json",
			"--pack-destination",
			out
		], dir);
		const start = output.startsWith("[") ? 0 : output.lastIndexOf("\n[") + 1;
		const [first] = yield* fromResult(attempt(() => decodeSync(packed, JSON.parse(output.slice(start)))));
		const file = join(out, first.filename);
		const manifest = yield* packedManifest(runner, file);
		const missing = npmMissing(first.files.map((entry) => entry.path), manifest);
		return {
			digest: first.integrity,
			files: [file],
			missing
		};
	});
}
const publishCommands = {
	cargo: ["cargo", "publish"],
	pypi: ["uv", "publish"],
	npm: ["npm", "publish"],
	nuget: [
		"dotnet",
		"nuget",
		"push"
	]
};
function publishesTo(manager, argv) {
	return publishCommands[manager].every((word, index) => argv[index] === word);
}
function publishCommand(pkg, artifact, provenance) {
	const publish = publishCommands[pkg.manager];
	if (pkg.manager === "cargo") return {
		command: [
			...publish,
			"--manifest-path",
			pkg.manifest,
			"--locked",
			"--no-verify"
		],
		cwd: "."
	};
	if (pkg.manager === "pypi") return {
		command: [
			...publish,
			"--check-url",
			"https://pypi.org/simple/",
			...artifact.files
		],
		cwd: "."
	};
	if (pkg.manager === "nuget") return {
		command: [
			...publish,
			...artifact.files,
			"--source",
			"https://api.nuget.org/v3/index.json"
		],
		cwd: "."
	};
	return {
		command: [
			...publish,
			...artifact.files,
			"--access",
			"public",
			...pkg.distTag ? ["--tag", pkg.distTag] : [],
			...provenance ? ["--provenance"] : []
		],
		cwd: dirname(pkg.manifest)
	};
}
const httpDate = String.raw`, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT`;
const retryAfter = re2(`try again after ((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)${httpDate})`, "i");
const retryHeader = re2(String.raw`retry-after:\s*(\d+|[A-Z][a-z]{2}${httpDate})`, "i");
function diagnostic(output) {
	const printed = splitFields(output.trim(), re2(/\r?\n/));
	const help = printed.findIndex((line) => line.startsWith("Usage: dotnet "));
	const lines = help > 0 ? printed.slice(0, help) : printed;
	const start = lines.findIndex((line) => re2(/^npm (?:error|ERR!)\s/i).test(line));
	if (start < 0) return lines.slice(-20).join("\n");
	const errors = lines.slice(start).filter((line) => !re2(/^npm notice\b/i).test(line));
	return (errors.length > 20 ? [
		...errors.slice(0, 10),
		"…",
		...errors.slice(-10)
	] : errors).join("\n");
}
function classify(result) {
	if (result.code === 0) return { outcome: "published" };
	if (re2(/\b429\b|too many requests/i).test(result.output)) {
		const after = retryAfter.exec(result.output)?.[1] ?? retryHeader.exec(result.output)?.[1];
		return {
			outcome: "rate-limited",
			...after ? { retryAfter: after } : {}
		};
	}
	return {
		outcome: "failed",
		message: diagnostic(result.output) || `exited ${result.code}`
	};
}
const registryNames = new Set(Object.values(registryVariables).flat());
function commandEnvironment(argv, ambient, mapped = {}) {
	const env = { ...ambient };
	for (const manager of ledgerManagers) {
		const names = registryVariables[manager];
		if (!publishesTo(manager, argv) || names.some((name) => mapped[name] !== void 0)) for (const name of names) delete env[name];
	}
	return {
		...env,
		...mapped
	};
}
/** `dotnet nuget push` takes its key only from the command line. */
function commandArguments(argv, env) {
	const key = env[registryVariables.nuget[0]];
	return key && publishesTo("nuget", argv) ? [
		...argv,
		"--api-key",
		key
	] : argv;
}
const credentialValues = (response) => decodeWith(secretValues, response, () => runnerFailure("Beepboop returned an invalid credentials response"));
const publicationEnvironment = fnUntraced(function* (runner, pkg) {
	const variables = registryVariables[pkg.manager];
	const mappings = Object.entries(runner.credentials).filter(([name]) => !registryNames.has(name) || variables.some((variable) => variable === name));
	const aliases = [...new Set(mappings.map(([, alias]) => alias))];
	const env = {};
	if (aliases.length) {
		const granted = yield* runner.call(publishRunnerPaths.credentials, {
			executionId: runner.executionId,
			aliases
		});
		const values = yield* credentialValues(granted);
		for (const value of Object.values(values)) yield* mask(value);
		for (const [name, alias] of mappings) {
			const value = values[alias];
			if (value === void 0) return yield* fail(`No credential was returned for ${name}`);
			env[name] = value;
		}
	}
	if (runner.registryAuth !== "job" && publisherAuth(pkg.manager) && !variables.some((name) => env[name] !== void 0)) {
		const granted = yield* runner.call(publishRunnerPaths.credentials, {
			executionId: runner.executionId,
			aliases: [],
			purl: pkg.purl,
			registryToken: true
		});
		const { token, bootstrap } = yield* credentialValues(granted);
		const value = token ?? bootstrap;
		if (value) {
			yield* mask(value);
			for (const name of variables) env[name] = value;
		}
	}
	const npm = env.NODE_AUTH_TOKEN ?? env.NPM_TOKEN;
	if (npm) env["npm_config_//registry.npmjs.org/:_authToken"] = npm;
	return env;
});
function publishPackages(runner) {
	const step = (path, schema, body) => runner.call(path, {
		executionId: runner.executionId,
		...body
	}).pipe(tap((value) => sync(() => {
		const deprecated = deprecatedLedgerPackageChannel(value);
		if (deprecated) runner.log(`::warning::${deprecated}`);
	})), flatMap((value) => fromResult(attempt(() => decodeSync(schema, value))).pipe(mapError(() => new RunnerFailure({ message: `Beepboop answered ${path} with an unknown step` })))));
	const next = () => step(publishRunnerPaths.next, nextStep, {});
	const claim = (pkg, digest) => step(publishRunnerPaths.claim, claimStep, {
		purl: pkg.purl,
		digest
	});
	const report = (pkg, outcome) => step(publishRunnerPaths.report, settledStep, {
		purl: pkg.purl,
		...outcome,
		...outcome.outcome === "published" ? { moveOn: true } : {}
	});
	const show = (entry) => `${entry.state}${"error" in entry ? ` (${entry.error})` : ""}`;
	const deadline = runner.now() + longestWait;
	const sleep = (until, reason) => gen(function* () {
		const wait = until - runner.now();
		runner.log(`${reason}; waiting ${Math.ceil(Math.max(0, wait) / 1e3)}s`);
		if (wait > 0) yield* runner.sleep(wait);
	});
	const pause = (until, reason) => until > deadline ? succeed(false) : sleep(until, reason).pipe(as(true));
	let installed = false;
	const toolchain = gen(function* () {
		if (installed || !["rust-toolchain.toml", "rust-toolchain"].some((file) => runner.exists(file))) return;
		yield* checked(runner, [
			"rustup",
			"toolchain",
			"install"
		], ".");
		installed = true;
	});
	const one = (pkg, tarballs) => gen(function* () {
		runner.log(`Building ${pkg.name} ${pkg.version}`);
		const built = yield* result(build(runner, pkg, toolchain, tarballs));
		if (built._tag === "Failure") {
			const reported = yield* report(pkg, {
				outcome: "failed",
				message: built.failure.message
			});
			if (reported.kind === "settled") runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
			return;
		}
		const artifact = built.success;
		if (artifact.missing.length && !pkg.force) {
			const reported = yield* report(pkg, {
				outcome: "failed",
				message: `The ${pkg.name} ${pkg.version} package lacks ${artifact.missing.join(", ")}`
			});
			if (reported.kind === "settled") runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
			return;
		}
		for (;;) {
			const claimed = yield* claim(pkg, artifact.digest);
			if (claimed.kind === "publish") break;
			if (claimed.kind === "settled") {
				runner.log(`${pkg.name} ${pkg.version}: ${show(claimed.entry)}`);
				return;
			}
			if (!(yield* pause(claimed.until, claimed.reason))) return;
		}
		const environment = yield* result(publicationEnvironment(runner, pkg));
		if (environment._tag === "Failure") {
			const reported = yield* report(pkg, {
				outcome: "failed",
				stage: "credentials",
				message: `Could not resolve publication credentials: ${errorMessage(environment.failure)}`
			});
			runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
			return;
		}
		const { command, cwd } = publishCommand(pkg, artifact, runner.provenance);
		runner.log(`Publishing ${pkg.name} ${pkg.version}`);
		const result$1 = yield* result(runner.run(command, {
			cwd,
			env: environment.success
		}));
		const reported = yield* report(pkg, result$1._tag === "Success" ? classify(result$1.success) : {
			outcome: "failed",
			message: result$1.failure.message,
			stage: result$1.failure.stage
		});
		runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
	}).pipe(scoped);
	return gen(function* () {
		const tarballs = yield* tarballIndex(runner);
		const tries = /* @__PURE__ */ new Map();
		for (;;) {
			const handed = yield* next();
			if (handed.kind === "done") {
				for (const entry of handed.entries) if (!entry.required || releasedState(entry.state)) runner.log(`${entry.purl}: ${show(entry)}`);
				return handed.entries;
			}
			if (handed.kind === "wait") {
				if (yield* pause(handed.until, handed.reason)) continue;
				return yield* fail(`${handed.reason}; the next attempt is due after this run`);
			}
			const count = (tries.get(handed.package.purl) ?? 0) + 1;
			if (count > packageAttempts) return yield* fail(`${handed.package.purl} did not settle in this run`);
			tries.set(handed.package.purl, count);
			yield* one(handed.package, tarballs);
		}
	});
}
function requireAll(entries) {
	const missing = entries.filter((entry) => entry.required && !releasedState(entry.state));
	if (!missing.length) return void_;
	const details = missing.map((entry) => `${entry.purl} [${entry.state}]${"error" in entry ? `\n${diagnostic(entry.error)}` : ""}`);
	if (missing.some((entry) => "error" in entry && re2(/npm (?:error|ERR!) code TLOG_CREATE_ENTRY_ERROR/i).test(entry.error))) details.push("npm could not record publish provenance. Check https://status.npmjs.org/ before retrying the failed publish job.");
	return fail([`${missing.length} required publication${missing.length === 1 ? "" : "s"} did not publish:`, ...details].join("\n"));
}
function publicRepository(privateValue) {
	return privateValue === "false";
}
function command(argv, options) {
	return acquireUseRelease(try_$1({
		try: () => {
			const env = commandEnvironment(argv, process.env, options.env);
			return Bun.spawn(commandArguments(argv, env), {
				cwd: options.cwd,
				env,
				stdout: "pipe",
				stderr: "pipe"
			});
		},
		catch: (cause) => new RunnerFailure({
			stage: "spawn",
			message: errorMessage(cause)
		})
	}), (child) => attemptAsync(async () => {
		const chunks = [], out = [];
		const drain = async (stream, sink, own) => {
			const decoder = new TextDecoder();
			for await (const chunk of stream) {
				sink.write(chunk);
				const text = decoder.decode(chunk, { stream: true });
				chunks.push(text);
				own?.push(text);
			}
		};
		await Promise.all([drain(child.stdout, process.stdout, out), drain(child.stderr, process.stderr)]);
		return {
			code: await child.exited,
			stdout: out.join(""),
			output: chunks.join("")
		};
	}), terminate);
}
// packages/actions/src/publish.ts
const credentialEnvironment = mutableRecord(String$1.check(matchesPattern(githubSecretNamePattern)), textSchema);
function credentialEnvironmentInput(environment) {
	if (!environment.DEPRECATED_CREDENTIALS) return environment.CREDENTIAL_ENV || "{}";
	runSync(runWarning("The credentials input of actions/publish is deprecated; use credential-env"));
	return environment.CREDENTIAL_ENV && environment.CREDENTIAL_ENV !== "{}" ? environment.CREDENTIAL_ENV : environment.DEPRECATED_CREDENTIALS;
}
const main = gen(function* () {
	const clock = yield* Clock;
	const environment = process.env;
	const origin = yield* serviceOrigin;
	const executionId = yield* fromResult(required({ EXECUTION_ID: executionIdFrom(environment) }, "EXECUTION_ID"));
	const registryAuth = environment.REGISTRY_AUTH || "auto";
	if (registryAuth !== "auto" && registryAuth !== "job") return yield* fail$1("registry-auth must be auto or job");
	yield* requireAll(yield* publishPackages({
		executionId,
		registryAuth,
		credentials: yield* fromResult(attempt$1(() => decodeSync(credentialEnvironment, JSON.parse(credentialEnvironmentInput(environment))))),
		provenance: publicRepository(environment.REPOSITORY_PRIVATE),
		...environment.NPM_TARBALLS ? { tarballs: environment.NPM_TARBALLS } : {},
		call: (path, body) => call(origin, path, body),
		run: command,
		sleep: (milliseconds) => sleep(milliseconds),
		exists: (path) => existsSync(path),
		now: () => clock.currentTimeMillisUnsafe(),
		log: (line) => console.log(line)
	}));
});
if (import.meta.main) await runMain(main);
export { credentialEnvironmentInput, main };

//# sourceMappingURL=publish.ts.map