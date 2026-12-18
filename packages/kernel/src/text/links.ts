import { LinkifyIt } from 'linkify-it';

const explicitLinks = new LinkifyIt({ fuzzyLink: false, fuzzyEmail: false, urlAuth: true });
const fuzzyLinks = new LinkifyIt({ fuzzyLink: true, fuzzyEmail: false, urlAuth: true });

export function httpLinks(text: string, fuzzyLink = false) {
	return ((fuzzyLink ? fuzzyLinks : explicitLinks).match(text) ?? []).flatMap(match => {
		if (match.schema !== 'http:' && match.schema !== 'https:' && !(fuzzyLink && match.schema === '')) return [];
		const url = URL.parse(match.schema === '' ? match.url : match.raw);
		return url ? [{ index: match.index, lastIndex: match.lastIndex, url }] : [];
	});
}
