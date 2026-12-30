import { Result } from 'effect';
import { remark } from 'remark';
import { validTagPrefix } from '@/domain/catalog.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { bareSemverPattern, compareVersions } from '@/domain/semver.ts';
import { re2 } from '@/kernel/text/re2.ts';

const markdown = remark().freeze();
const unreleasedHeading = '## [Unreleased]';
const datedReleaseHeading = re2(/^## \[([^\]]+)\] - \d{4}-\d{2}-\d{2}(?: \[YANKED\])?$/);
const unreleasedComparison = re2(/^(\/[^/]+\/[^/]+\/compare\/)(.+)\.\.\.HEAD$/);

export function releaseHeadings(source: string, children = markdown.parse(source).children) {
	return children.flatMap(node => {
		if (node.type !== 'heading' || node.depth !== 2) return [];
		const start = node.position?.start.offset, end = node.position?.end.offset;
		return start === undefined || end === undefined
			? []
			: [{ start, end, text: source.slice(start, end).trimEnd() }];
	});
}

type NoteSection = { heading: string; entries: { separator: string; text: string; definition: boolean }[] };

// Keep each top-level block or list item intact, including its indentation,
// nested lists and continuation lines. Definitions between notes are blocks too.
function noteSections(source: string) {
	let section: NoteSection = { heading: '', entries: [] };
	const sections = [section];
	let end = 0;
	for (const node of markdown.parse(source).children) {
		for (const { position } of node.type === 'list' ? node.children : [node]) {
			if (position?.start.offset === undefined || position.end.offset === undefined) continue;
			const start = position.start.offset - position.start.column + 1;
			const text = source.slice(start, position.end.offset);
			if (node.type === 'heading' && node.depth === 3) {
				section = { heading: text, entries: [] };
				sections.push(section);
			} else {
				section.entries.push({ separator: source.slice(end, start), text, definition: node.type === 'definition' });
			}
			end = position.end.offset;
		}
	}
	return sections;
}

function notesByHeading(sections: NoteSection[]) {
	const notes = new Map<string, { section: NoteSection; texts: Set<string> }>();
	for (const section of sections) {
		const key = section.heading.trim().toLowerCase();
		const category = notes.get(key) ?? { section, texts: new Set<string>() };
		for (const entry of section.entries) category.texts.add(entry.text);
		notes.set(key, category);
	}
	return notes;
}

function renderNotes(sections: NoteSection[]) {
	return sections.flatMap(({ heading, entries }) => [
		heading,
		entries.map(({ separator, text }, index) => index ? separator + text : text).join(''),
	]).filter(Boolean).join('\n\n');
}

/** Move new and edited notes under the prepared version, preserving the selected order. */
export function reconcilePreparedChangelog(prepared: string, selected: string, version: string) {
	if (prepared === selected) return Result.succeed(selected);
	return Result.gen(function*() {
		yield* rotateKeepAChangelog(selected, version);
		const [preparedUnreleased, preparedRelease] = releaseHeadings(prepared);
		const children = markdown.parse(selected).children;
		const [unreleased, release, next] = releaseHeadings(selected, children);
		if (preparedUnreleased?.text !== unreleasedHeading || !preparedRelease || !unreleased || !release) {
			return yield* Result.fail(precondition('Cannot locate both versions of the Unreleased section'));
		}
		const eol = selected.slice(unreleased.end).startsWith('\r\n') ? '\r\n' : '\n';
		const previous = prepared.slice(preparedUnreleased.end, preparedRelease.start).replaceAll('\r\n', '\n');
		const current = selected.slice(unreleased.end, release.start).replaceAll('\r\n', '\n');
		if (!current.trim() || current === previous) return selected;
		// Only trailing definitions form a footer. References between notes stay
		// in their original category.
		let end = next?.start ?? selected.length;
		for (const node of children.slice().reverse()) {
			const start = node.position?.start;
			if (start?.offset === undefined || start.offset >= end) continue;
			if (node.type !== 'definition') break;
			end = start.offset - start.column + 1;
		}
		const prior = notesByHeading(noteSections(previous));
		const releaseSections = noteSections(selected.slice(release.end, end).replaceAll('\r\n', '\n'));
		const published = notesByHeading(releaseSections);
		const remaining: NoteSection[] = [];
		let changed = false;
		for (const { heading, entries } of noteSections(current)) {
			const key = heading.trim().toLowerCase();
			const known = prior.get(key)?.texts;
			const kept: NoteSection = { heading, entries: [] };
			let target = published.get(key);
			let first = true;
			for (const entry of entries) {
				if (entry.definition || known?.has(entry.text)) {
					kept.entries.push(entry);
					continue;
				}
				changed = true;
				if (target?.texts.has(entry.text)) continue;
				if (!target) {
					target = { section: { heading, entries: [] }, texts: new Set() };
					releaseSections.push(target.section);
					published.set(key, target);
				}
				target.section.entries.push(first ? { ...entry, separator: '\n\n' } : entry);
				target.texts.add(entry.text);
				first = false;
			}
			if (kept.entries.length || !entries.length) remaining.push(kept);
		}
		if (!changed) return selected;
		const block = (value: string) =>
			value ? `${eol.repeat(2)}${value.replaceAll('\r\n', '\n').replaceAll('\n', eol)}` : '';
		return selected.slice(0, unreleased.end) + block(renderNotes(remaining)) + eol.repeat(2)
			+ selected.slice(release.start, release.end) + block(renderNotes(releaseSections))
			+ (end === selected.length ? eol : eol.repeat(2) + selected.slice(end));
	});
}

export function rotateKeepAChangelog(source: string, version: string, utcDate?: string) {
	const { children } = markdown.parse(source);
	const headings = releaseHeadings(source, children);
	const [unreleased, previous] = headings;
	if (
		unreleased?.text !== unreleasedHeading
		|| headings.slice(1).some(heading => heading.text === unreleasedHeading)
		|| !previous
	) return Result.fail(precondition('Expected one Unreleased heading followed by a dated release'));
	const priorVersion = datedReleaseHeading.exec(previous.text)?.[1];
	if (!priorVersion || !bareSemverPattern.test(priorVersion)) {
		return Result.fail(precondition('Expected a dated release after Unreleased'));
	}

	const definitions = children.filter(node => node.type === 'definition');
	const [comparison, duplicate] = definitions.filter(node => node.identifier === 'unreleased');
	const comparisonStart = comparison?.position?.start.offset, comparisonEnd = comparison?.position?.end.offset;
	const url = comparison ? URL.parse(comparison.url) : null;
	const [, comparePath, priorTag] = unreleasedComparison.exec(url?.pathname ?? '') ?? [];
	if (
		!comparison || duplicate || comparisonStart === undefined || comparisonEnd === undefined
		|| comparisonStart <= previous.end
		|| url?.protocol !== 'https:' || url.search || url.hash
		|| !comparePath || !priorTag?.endsWith(priorVersion)
	) return Result.fail(precondition('Expected one Unreleased comparison link from the latest release tag to HEAD'));
	url.pathname = comparePath;
	url.search = '';
	url.hash = '';
	const compareUrl = url.href;
	const tagPrefix = priorTag.slice(0, -priorVersion.length);
	if (!validTagPrefix(tagPrefix) || re2(/\d$/).test(tagPrefix)) {
		return Result.fail(precondition('The Unreleased comparison link has an invalid or ambiguous tag prefix'));
	}

	const releaseLinks = definitions.filter(node => node.identifier === version.toLowerCase());
	const matchingHeadings = headings.filter(heading => datedReleaseHeading.exec(heading.text)?.[1] === version);
	if (priorVersion === version) {
		const [releaseLink, duplicateReleaseLink] = releaseLinks;
		const tagPath = `${comparePath.slice(0, -'compare/'.length)}releases/tag/${priorTag}`;
		const releaseUrl = releaseLink ? URL.parse(releaseLink.url) : null;
		const suffix = `...${priorTag}`;
		const comparedTag = releaseUrl?.pathname.startsWith(comparePath) && releaseUrl.pathname.endsWith(suffix)
			&& releaseUrl.pathname.length > comparePath.length + suffix.length;
		return !duplicateReleaseLink && matchingHeadings.length === 1
				&& releaseUrl?.origin === url.origin && releaseUrl.username === url.username
				&& releaseUrl.password === url.password && !releaseUrl.search && !releaseUrl.hash
				&& (releaseUrl.pathname === tagPath || comparedTag)
			? Result.succeed(source)
			: Result.fail(precondition('The prepared release needs one heading and a link to its tag'));
	}
	if (releaseLinks.length || matchingHeadings.length || compareVersions(version, priorVersion) <= 0) {
		return Result.fail(precondition('The changelog already contains this version or a newer release'));
	}
	if (utcDate === undefined) return Result.fail(precondition(`The ${version} release section needs preparation`));

	const lineEnding = source.slice(unreleased.end).startsWith('\r\n') ? '\r\n' : '\n';
	const tag = tagPrefix + version;
	const comparisonSource = source.slice(comparisonStart, comparisonEnd);
	if (!comparisonSource.includes(comparison.url)) {
		return Result.fail(precondition('Cannot safely locate the Unreleased comparison URL'));
	}
	const comparisonLines = [
		comparisonSource.replace(comparison.url, () => `${compareUrl}${tag}...HEAD`),
		`[${version}]: ${compareUrl}${priorTag}...${tag}`,
	].join(lineEnding);
	return Result.succeed(
		source.slice(0, unreleased.end) + lineEnding.repeat(2) + `## [${version}] - ${utcDate}`
			+ source.slice(unreleased.end, comparisonStart) + comparisonLines + source.slice(comparisonEnd),
	);
}
