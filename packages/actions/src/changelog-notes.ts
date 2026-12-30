import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Effect } from 'effect';
import type { Nodes as PageNodes } from 'hast';
import type { Nodes, Paragraph, Root } from 'mdast';
import rehypeRaw from 'rehype-raw';
import { remark } from 'remark';
import remarkGfm from 'remark-gfm';
import remarkRehype from 'remark-rehype';
import type { Environment } from '@/actions/protocol.ts';
import { attempt, fail, required } from '@/actions/protocol.ts';
import { releaseHeadings } from '@/discovery/domain/editing/keep-a-changelog.ts';
import { readText } from '@/host/files.ts';
import { writeOutputTo } from '@/host/github-output.ts';
import { runMain } from '@/host/main.ts';
import { re2 } from '@/kernel/text/re2.ts';

const markdown = remark().use(remarkGfm).freeze();
const versionInTag = re2(/(?:^|[^0-9.])([0-9]+\.[0-9]+\.[0-9]+(?:[-+].*)?)$/);
const page = remark().use(remarkRehype, { allowDangerousHtml: true }).use(rehypeRaw).freeze();
const alertMarker = re2(/^\[![A-Za-z]+\]$/);

type Part = { start: number; end: number };

const offsets = ({ position }: Nodes | PageNodes): Part => ({
	start: position?.start.offset ?? 0,
	end: position?.end?.offset ?? 0,
});

/** The parts of the source whose line endings show on the page: line breaks and preformatted HTML. */
function writtenLines(node: PageNodes, preformatted = false): Part[] {
	const tag = node.type === 'element' ? node.tagName : undefined;
	if (tag === 'br' || preformatted && node.type === 'text') return [offsets(node)];
	const inside = preformatted || tag === 'pre' || tag === 'textarea';
	return 'children' in node ? node.children.flatMap(child => writtenLines(child, inside)) : [];
}

function paragraphs(node: Nodes, quotes = 0): { paragraph: Paragraph; quotes: number }[] {
	if (node.type === 'paragraph') return [{ paragraph: node, quotes }];
	const inside = node.type === 'blockquote' ? quotes + 1 : quotes;
	return 'children' in node ? node.children.flatMap(child => paragraphs(child, inside)) : [];
}

function onOneLine(source: string, paragraph: Paragraph, quotes: number, written: Part[]): string {
	const { start, end } = offsets(paragraph);
	const lineEnding = re2(new RegExp(`[ \\t]*\\n(?:[ \\t]*>){0,${quotes}}[ \\t]*`, 'g'));
	return source.slice(start, end).replace(lineEnding, (ending: string, offset: number, text: string) => {
		const newline = start + offset + ending.indexOf('\n');
		const isWritten = written.some(part => part.start <= newline && newline < part.end);
		return isWritten || quotes && alertMarker.test(text.slice(0, offset)) ? ending : ' ';
	});
}

function section(source: string, name: string): string {
	const tree = markdown.parse(source);
	const headings = releaseHeadings(source, tree.children);
	const index = headings.findIndex(({ text }) => text === `## [${name}]` || text.startsWith(`## [${name}] `));
	const heading = headings[index];
	if (!heading) return '';
	const end = headings[index + 1]?.start ?? source.length;
	const content: Root = {
		type: 'root',
		children: tree.children.filter(node => offsets(node).start >= heading.end && offsets(node).start < end),
	};
	const written = writtenLines(page.runSync(content, source));
	let notes = '', copied = heading.end;
	for (const { paragraph, quotes } of paragraphs(content)) {
		const { start, end: next } = offsets(paragraph);
		notes += source.slice(copied, start) + onOneLine(source, paragraph, quotes, written);
		copied = next;
	}
	return (notes + source.slice(copied, end)).replace(re2(/^[ \t]*\n/), '').trimEnd();
}

/**
 * The notes under `## [<tag>]`, or under the version in the tag. GitHub shows every line break of
 * release notes, so each wrapped paragraph becomes one line.
 */
export function changelogNotes(changelog: string, tag: string): string {
	const source = changelog.replaceAll('\r\n', '\n');
	const version = versionInTag.exec(tag)?.[1];
	return section(source, tag) || (version === undefined ? '' : section(source, version));
}

export const writeChangelogNotes = Effect.fnUntraced(function*(environment: Environment) {
	if (environment.RELEASE_NOTES_FILE) return yield* fail('Set changelog or notes-file, not both.');
	const changelog = yield* Effect.fromResult(required(environment, 'RELEASE_CHANGELOG'));
	const workspace = yield* Effect.fromResult(required(environment, 'GITHUB_WORKSPACE'));
	const tag = yield* Effect.fromResult(required(environment, 'GITHUB_REF_NAME'));
	const directory = yield* Effect.fromResult(required(environment, 'RUNNER_TEMP'));
	const notes = changelogNotes(yield* readText(resolve(workspace, changelog)), tag);
	if (!notes.trim()) return yield* fail(`Changelog has no notes for ${tag}.`);
	const file = join(directory, `release-notes-${crypto.randomUUID()}.md`);
	yield* Effect.fromResult(attempt(() => writeFileSync(file, `${notes}\n`)));
	yield* writeOutputTo(environment.GITHUB_OUTPUT, 'file', file);
});

if (import.meta.main) await runMain(writeChangelogNotes(process.env));
