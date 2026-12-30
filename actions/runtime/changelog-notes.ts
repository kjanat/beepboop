// @bun
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fnUntraced, fromResult, re2 } from "./shared/host-environment-4fc41d00.js";
import { remark, remarkGfm } from "./shared/lib-2e28753d.js";
import { attempt, fail, required, runMain } from "./shared/main-470d142b.js";
import { readText } from "./shared/files-f891ec5c.js";
import { writeOutputTo } from "./shared/github-output-93ecf82c.js";
// packages/discovery/src/domain/editing/keep-a-changelog.ts
const markdown$1 = remark().freeze();
re2(/^## \[([^\]]+)\] - \d{4}-\d{2}-\d{2}(?: \[YANKED\])?$/);
re2(/^(\/[^/]+\/[^/]+\/compare\/)(.+)\.\.\.HEAD$/);
function releaseHeadings(source, children = markdown$1.parse(source).children) {
	return children.flatMap((node) => {
		if (node.type !== "heading" || node.depth !== 2) return [];
		const start = node.position?.start.offset, end = node.position?.end.offset;
		return start === void 0 || end === void 0 ? [] : [{
			start,
			end,
			text: source.slice(start, end).trimEnd()
		}];
	});
}
// packages/actions/src/changelog-notes.ts
const markdown = remark().use(remarkGfm).freeze();
const versionInTag = re2(/(?:^|[^0-9.])([0-9]+\.[0-9]+\.[0-9]+(?:[-+].*)?)$/);
const preformattedTag = re2(/^<(pre|textarea)[\s>]/i);
const alertMarker = re2(/^\[![A-Za-z]+\]$/);
const offsets = ({ position }) => ({
	start: position?.start.offset ?? 0,
	end: position?.end.offset ?? 0
});
const descendants = (node) => "children" in node ? node.children.flatMap((child) => [child, ...descendants(child)]) : [];
/** The parts of a section whose line endings show on the page: line breaks and preformatted HTML. */
function writtenLines(nodes, end) {
	return nodes.flatMap((node, index) => {
		if (node.type === "break") return [offsets(node)];
		const tag = node.type === "html" ? preformattedTag.exec(node.value)?.[1] : void 0;
		if (tag === void 0) return [];
		const closingTag = re2(new RegExp(`</${tag}\\s*>`, "i"));
		const closing = nodes.slice(index).find((other) => other.type === "html" && closingTag.test(other.value));
		return [{
			start: offsets(node).start,
			end: closing ? offsets(closing).end : end
		}];
	});
}
function paragraphs(node, quotes = 0) {
	if (node.type === "paragraph") return [{
		paragraph: node,
		quotes
	}];
	const inside = node.type === "blockquote" ? quotes + 1 : quotes;
	return "children" in node ? node.children.flatMap((child) => paragraphs(child, inside)) : [];
}
function onOneLine(source, paragraph, quotes, written) {
	const { start, end } = offsets(paragraph);
	const lineEnding = re2(new RegExp(`[ \\t]*\\n(?:[ \\t]*>){0,${quotes}}[ \\t]*`, "g"));
	return source.slice(start, end).replace(lineEnding, (ending, offset, text) => {
		const newline = start + offset + ending.indexOf("\n");
		return written.some((part) => part.start <= newline && newline < part.end) || quotes && alertMarker.test(text.slice(0, offset)) ? ending : " ";
	});
}
function section(source, name) {
	const tree = markdown.parse(source);
	const headings = releaseHeadings(source, tree.children);
	const index = headings.findIndex(({ text }) => text === `## [${name}]` || text.startsWith(`## [${name}] `));
	const heading = headings[index];
	if (!heading) return "";
	const end = headings[index + 1]?.start ?? source.length;
	const inSection = (node) => offsets(node).start >= heading.end && offsets(node).start < end;
	const written = writtenLines(descendants(tree).filter(inSection), end);
	let notes = "", copied = heading.end;
	for (const { paragraph, quotes } of paragraphs(tree)) {
		if (!inSection(paragraph)) continue;
		const { start, end: next } = offsets(paragraph);
		notes += source.slice(copied, start) + onOneLine(source, paragraph, quotes, written);
		copied = next;
	}
	return (notes + source.slice(copied, end)).replace(re2(/^[ \t]*\n/), "").trimEnd();
}
/**
* The notes under `## [<tag>]`, or under the version in the tag. GitHub shows every line break of
* release notes, so each wrapped paragraph becomes one line.
*/
function changelogNotes(changelog, tag) {
	const source = changelog.replaceAll("\r\n", "\n");
	const version = versionInTag.exec(tag)?.[1];
	return section(source, tag) || (version === void 0 ? "" : section(source, version));
}
const writeChangelogNotes = fnUntraced(function* (environment) {
	if (environment.RELEASE_NOTES_FILE) return yield* fail("Set changelog or notes-file, not both.");
	const changelog = yield* fromResult(required(environment, "RELEASE_CHANGELOG"));
	const workspace = yield* fromResult(required(environment, "GITHUB_WORKSPACE"));
	const tag = yield* fromResult(required(environment, "GITHUB_REF_NAME"));
	const directory = yield* fromResult(required(environment, "RUNNER_TEMP"));
	const notes = changelogNotes(yield* readText(resolve(workspace, changelog)), tag);
	if (!notes.trim()) return yield* fail(`Changelog has no notes for ${tag}.`);
	const file = join(directory, `release-notes-${crypto.randomUUID()}.md`);
	yield* fromResult(attempt(() => writeFileSync(file, `${notes}\n`)));
	yield* writeOutputTo(environment.GITHUB_OUTPUT, "file", file);
});
if (import.meta.main) await runMain(writeChangelogNotes(process.env));
export { changelogNotes, writeChangelogNotes };

//# sourceMappingURL=changelog-notes.ts.map