import { DateTime, Effect, Result } from 'effect';
import { isScalar } from 'yaml';
import { rotateKeepAChangelog } from '@/discovery/domain/editing/keep-a-changelog.ts';
import { editTomlVersion, parseToml } from '@/discovery/domain/managers/manifest-editing.ts';
import type { Snapshot } from '@/domain/inventory.ts';
import { parseJsonFile } from '@/domain/parsing/json.ts';
import { validYaml, yamlData, yamlDocument } from '@/domain/parsing/yaml.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { bareSemverPattern } from '@/domain/semver.ts';
import type { VersionFile } from '@/domain/version-files.ts';
import { textVersionPattern } from '@/domain/version-files.ts';

function valueAt(data: unknown, key: (string | number)[]): Effect.Effect<unknown, DomainError> {
	return Effect.gen(function*() {
		for (const part of key) {
			if (!data || typeof data !== 'object' || !Object.hasOwn(data, part)) {
				return yield* precondition('Version field is missing');
			}
			data = Reflect.get(data, part);
		}
		return data;
	});
}

function textMatches(source: string, rule: Extract<VersionFile, { format: 'text' }>) {
	return Result.gen(function*() {
		const spans: { from: number; to: number; value: string }[] = [];
		if ('pattern' in rule) {
			const pattern = yield* textVersionPattern(rule.pattern).pipe(
				Result.mapError(() => precondition('Invalid text version pattern')),
			);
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
				cursor = to + rule.suffix.length;
			}
		}
		if (!spans.length) return yield* Result.fail(precondition('Text version rule must match at least once'));
		return spans;
	});
}

type StructuredVersionFile = Exclude<VersionFile, { format: 'text' | 'keep-a-changelog' }>;

function edit(source: string, rule: StructuredVersionFile, value: string): Effect.Effect<string, DomainError> {
	return Effect.gen(function*() {
		if (rule.format === 'toml') return yield* editTomlVersion(source, rule.key, value);
		if (rule.format === 'json') yield* fromSync((): unknown => parseJsonFile(source));
		const document = yield* Effect.fromResult(validYaml(source, 'Invalid version document'));
		const node = document.getIn(rule.key, true);
		if (!isScalar(node) || typeof node.value !== 'string' || !node.range) {
			return yield* precondition('Version field must be a scalar string');
		}
		if (node.anchor || node.tag || node.type === 'BLOCK_LITERAL' || node.type === 'BLOCK_FOLDED') {
			return yield* precondition('Version field cannot use anchors, tags, or block scalars');
		}
		const result = source.slice(0, node.range[0]) + JSON.stringify(value) + source.slice(node.range[1]);
		const updated = yield* Effect.fromResult(validYaml(result, 'Version edit produced invalid syntax'));
		const data = yield* fromSync((): unknown => rule.format === 'json' ? parseJsonFile(result) : yamlData(updated));
		if ((yield* valueAt(data, rule.key)) !== value) {
			return yield* precondition('Version edit did not update the selected field');
		}
		return result;
	});
}

function currentValue(source: string, rule: StructuredVersionFile): Effect.Effect<unknown, DomainError> {
	const data = rule.format === 'toml'
		? fromSync(() => parseToml(source))
		: fromSync((): unknown => rule.format === 'json' ? parseJsonFile(source) : yamlData(yamlDocument(source)));
	return data.pipe(Effect.flatMap(data => valueAt(data, rule.key)));
}

/** Compose version fields without overwriting a different adapter's chosen version. */
export const applyVersionFiles = Effect.fn('applyVersionFiles')(function*(
	snapshot: Snapshot,
	files: Record<string, string>,
	rules: VersionFile[],
	versions: Record<string, string>,
): Effect.fn.Return<void, DomainError> {
	const selected = new Set<string>();
	let utcDate: string | undefined;
	for (const rule of rules) {
		const group = rule.group ?? (Object.keys(versions).length === 1 ? Object.keys(versions)[0] : undefined);
		const version = group && Object.hasOwn(versions, group) ? versions[group] : undefined;
		if (!version) return yield* precondition(`Version file needs a known version group: ${rule.path}`);
		const selector = rule.format === 'text'
			? 'pattern' in rule ? rule.pattern : [rule.prefix, rule.suffix]
			: rule.format === 'keep-a-changelog'
			? rule.format
			: rule.key;
		const identity = JSON.stringify([rule.path, selector]);
		if (selected.has(identity)) return yield* precondition(`Duplicate version field: ${rule.path}`);
		selected.add(identity);
		const original = snapshot.files[rule.path];
		const current = files[rule.path];
		if (original === undefined || current === undefined) {
			return yield* precondition(`Version file is missing: ${rule.path}`);
		}
		if (rule.format === 'keep-a-changelog') {
			utcDate ??= DateTime.formatIsoDateUtc(yield* DateTime.now);
			const updated = yield* Effect.fromResult(rotateKeepAChangelog(original, version, utcDate));
			if (original !== current && current !== updated) {
				return yield* precondition(`Conflicting version edit: ${rule.path}`);
			}
			files[rule.path] = updated;
			continue;
		}
		const parts = bareSemverPattern.exec(version);
		if (!parts?.[1] || !parts[2] || !parts[3]) {
			return yield* precondition(`Invalid semantic version for version file: ${rule.path}`);
		}
		const target = rule.template.replaceAll('{version}', version)
			.replaceAll('{major}', parts[1])
			.replaceAll('{minor}', parts[2])
			.replaceAll('{patch}', parts[3]);
		if (rule.format === 'text') {
			const prior = yield* Effect.fromResult(textMatches(original, rule));
			const existing = original === current ? prior : yield* Effect.fromResult(textMatches(current, rule));
			if (
				prior.length !== existing.length
				|| existing.some((match, index) => match.value !== prior[index]?.value && match.value !== target)
			) {
				return yield* precondition(`Conflicting version edit: ${rule.path}`);
			}
			let result = '', cursor = 0;
			for (const { from, to } of existing) {
				result += current.slice(cursor, from) + target;
				cursor = to;
			}
			files[rule.path] = result + current.slice(cursor);
			continue;
		}
		const edited = yield* edit(original, rule, target);
		if (current === original) {
			files[rule.path] = edited;
			continue;
		}
		const prior = yield* currentValue(original, rule), existing = yield* currentValue(current, rule);
		if (prior !== existing && existing !== target) {
			return yield* precondition(`Conflicting version edit: ${rule.path}`);
		}
		files[rule.path] = yield* edit(current, rule, target);
	}
});
