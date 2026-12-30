import { Result } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { VersionField } from '@/domain/version-files.ts';
import { textVersionPattern } from '@/domain/version-files.ts';
import type { RE2 } from '@/kernel/text/re2.ts';

export type TextRule = Extract<VersionField, { format: 'text' }>;
export type TextField = { path: string } & ({ pattern: RE2 } | { prefix: string; suffix: string });

export function textField(rule: TextRule): Result.Result<TextField, DomainError> {
	const path = rule.path;
	return 'pattern' in rule
		? textVersionPattern(rule.pattern).pipe(
			Result.map(pattern => ({ path, pattern })),
			Result.mapError(error => precondition(`Invalid text version pattern: ${error.message}`)),
		)
		: Result.succeed({ path, prefix: rule.prefix, suffix: rule.suffix });
}

export function textMatches(source: string, rule: TextField, limit = Infinity) {
	return Result.gen(function*() {
		const spans: { from: number; to: number; value: string }[] = [];
		if ('pattern' in rule) {
			const { pattern } = rule;
			pattern.lastIndex = 0;
			for (let match = pattern.exec(source); match; match = pattern.exec(source)) {
				const span = match.indices?.groups?.version;
				if (!span || span[0] === span[1]) {
					return yield* Result.fail(
						precondition('Text pattern must capture a nonempty named version group in every match'),
					);
				}
				const [from, to] = span;
				const previous = spans.at(-1);
				if (previous && from < previous.to) return yield* Result.fail(precondition('Text version captures overlap'));
				spans.push({ from, to, value: source.slice(from, to) });
				if (spans.length >= limit) break;
			}
		} else {
			let cursor = 0;
			while (cursor < source.length) {
				const start = source.indexOf(rule.prefix, cursor);
				if (start < 0) break;
				const from = start + rule.prefix.length;
				const to = source.indexOf(rule.suffix, from);
				if (to < 0) return yield* Result.fail(precondition('Text suffix is missing'));
				const next = source.indexOf(rule.prefix, from);
				if (next >= 0 && next < to) {
					return yield* Result.fail(precondition('Text prefix appears before the preceding suffix'));
				}
				spans.push({ from, to, value: source.slice(from, to) });
				if (spans.length >= limit) break;
				cursor = to + rule.suffix.length;
			}
		}
		return spans;
	});
}
