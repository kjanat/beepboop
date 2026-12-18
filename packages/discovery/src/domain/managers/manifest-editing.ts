import { Result } from 'effect';
import { parse as parseToml } from 'smol-toml';
import { matchesPathGlob } from '@/discovery/domain/globs.ts';
import { record } from '@/domain/parsing/schema-result.ts';
import { escapeRegExp } from '@/kernel/text/patterns.ts';
import { re2 } from '@/kernel/text/re2.ts';
export function object(value: unknown): Record<string, unknown> {
	return Result.getOrElse(record(value), () => ({}));
}
export function tomlTable(source: string | undefined): Record<string, unknown> | undefined {
	if (source === undefined) return undefined;
	const parsed = Result.try(() => object(parseToml(source)));
	return Result.isSuccess(parsed) ? parsed.success : undefined;
}
export function inWorkspace(path: string, members: string[], exclusions: string[]): boolean {
	return (
		members.some((pattern) => matchesPathGlob(pattern.replace(re2(/\/$/), ''), path))
		&& !exclusions.some((pattern) => matchesPathGlob(pattern, path))
	);
}
export function jsonIndent(source: string): string {
	return re2(/\n([\t ]+)"/).exec(source)?.[1] ?? '  ';
}
export function editTomlVersion(
	before: string,
	inSection: (heading: string) => boolean,
	version: string,
	key = 'version',
): string | undefined {
	const keyPattern = key.split('.').map(escapeRegExp).join(String.raw`[ \t]*\.[ \t]*`);
	const assignment = new RegExp(
		String.raw`^([ \t]*${keyPattern}[ \t]*=[ \t]*)(["'])([^"'\r\n]*)\2([ \t]*(?:#[^\r\n]*)?\r?)$`,
	);
	let current = '', count = 0;
	const after = before.split('\n').map(line => {
		const heading = re2(/^\s*\[([^\]]+)\]/).exec(line);
		if (heading) current = heading[1] ?? '';
		if (!inSection(current)) return line;
		return line.replace(assignment, (_, prefix: string, quote: string, _prior: string, suffix: string) => {
			count++;
			return `${prefix}${quote}${version}${quote}${suffix}`;
		});
	}).join('\n');
	return count === 1 ? after : undefined;
}
