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

function releaseHeadings(source: string, children = markdown.parse(source).children) {
	return children.flatMap(node => {
		if (node.type !== 'heading' || node.depth !== 2) return [];
		const start = node.position?.start.offset, end = node.position?.end.offset;
		return start === undefined || end === undefined
			? []
			: [{ start, end, text: source.slice(start, end).trimEnd() }];
	});
}

function trimBlankLines(source: string) {
	const lines = source.split('\n');
	let start = 0, end = lines.length;
	while (start < end && !lines[start]?.trim()) start++;
	while (end > start && !lines[end - 1]?.trim()) end--;
	return lines.slice(start, end).join('\n');
}

// A line break can continue a paragraph, code block or list item. Only split
// at a top-level entry, including sibling items in the same list.
function addedNotes(body: string, prior: string) {
	const appended = body.startsWith(`${prior}\n`), prepended = body.endsWith(`\n${prior}`);
	if (!appended && !prepended) return;
	const count = prior.split('\n').length;
	const suffixStart = body.split('\n').length - count + 1;
	for (const node of markdown.parse(body).children) {
		for (const { position } of node.type === 'list' ? node.children : [node]) {
			if (appended && position?.end.line === count) return trimBlankLines(body.slice(prior.length));
			if (prepended && position?.start.line === suffixStart) return trimBlankLines(body.slice(0, -prior.length));
		}
	}
}

function noteSections(source: string) {
	const headings = markdown.parse(source).children.flatMap(node =>
		node.type === 'heading' && node.depth === 3 && node.position?.start.offset !== undefined
			&& node.position.end.offset !== undefined
			? [node.position]
			: []
	);
	return [
		{ heading: '', body: trimBlankLines(source.slice(0, headings[0]?.start.offset)) },
		...headings.map(({ start, end }, index) => ({
			heading: source.slice(start.offset, end.offset),
			body: trimBlankLines(source.slice(end.offset, headings[index + 1]?.start.offset)),
		})),
	];
}

/** Move notes added after preparation under the existing version heading. */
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
		const previous = trimBlankLines(
			prepared.slice(preparedUnreleased.end, preparedRelease.start).replaceAll('\r\n', '\n'),
		);
		const current = trimBlankLines(selected.slice(unreleased.end, release.start).replaceAll('\r\n', '\n'));
		if (!current || current === previous) return selected;
		// Only trailing definitions form a footer. References between notes stay
		// in their original category.
		let end = next?.start ?? selected.length;
		for (const node of children.slice().reverse()) {
			const start = node.position?.start;
			if (start?.offset === undefined || start.offset >= end) continue;
			if (node.type !== 'definition') break;
			end = start.offset - start.column + 1;
		}
		const original = noteSections(previous);
		const unreleasedSections = noteSections(current);
		const releaseSections = noteSections(selected.slice(release.end, end).replaceAll('\r\n', '\n'));
		if (
			[original, unreleasedSections, releaseSections].some(sections =>
				new Set(sections.map(section => section.heading)).size < sections.length
			)
		) return yield* Result.fail(precondition('Cannot reconcile repeated changelog categories'));
		const remaining: typeof unreleasedSections = [];
		for (const { heading, body } of unreleasedSections) {
			const prior = original.find(section => section.heading === heading)?.body ?? '';
			const added = prior && body && body !== prior ? addedNotes(body, prior) : body;
			if (added === undefined) {
				return yield* Result.fail(
					precondition('Cannot distinguish new notes from edits to the existing Unreleased notes'),
				);
			}
			if (body === prior || (body && prior)) remaining.push({ heading, body: prior });
			if (!added || added === prior) continue;
			const target = releaseSections.find(section => section.heading === heading);
			if (!target) releaseSections.push({ heading, body: added });
			else if (target.body !== added) target.body = [target.body, added].filter(Boolean).join('\n\n');
		}
		const notes = (sections: typeof releaseSections) =>
			sections.flatMap(({ heading, body }) => [heading, body].filter(Boolean)).join('\n\n');
		const block = (value: string) =>
			value ? `${eol.repeat(2)}${value.replaceAll('\r\n', '\n').replaceAll('\n', eol)}` : '';
		return selected.slice(0, unreleased.end) + block(notes(remaining)) + eol.repeat(2)
			+ selected.slice(release.start, release.end) + block(notes(releaseSections))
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
