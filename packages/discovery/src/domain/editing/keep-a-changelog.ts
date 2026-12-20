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

export function preparedChangelogProblem(prepared: string, selected: string, version: string): string | undefined {
	if (selected === prepared) return undefined;
	const checked = rotateKeepAChangelog(selected, version);
	if (Result.isFailure(checked)) return checked.failure.message;
	const unreleasedNotes = (source: string) => {
		const [unreleased, previous] = releaseHeadings(source);
		return unreleased?.text === unreleasedHeading && previous
			? source.slice(unreleased.end, previous.start).replaceAll('\r\n', '\n').trim()
			: undefined;
	};
	const current = unreleasedNotes(selected);
	if (current && current !== unreleasedNotes(prepared)) return 'The Unreleased notes have changed since preparation';
	return undefined;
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
