import { Effect } from 'effect';
import type { Document } from 'yaml';
import { isMap, isScalar, isSeq } from 'yaml';
import { parseToml } from '@/discovery/domain/managers/manifest-editing.ts';
import { versionFieldAt } from '@/discovery/domain/version-fields/key.ts';
import { textField, textMatches } from '@/discovery/domain/version-fields/text.ts';
import { yamlData, yamlDocument } from '@/domain/parsing/yaml.ts';
import { fromJson, fromSync } from '@/domain/problems/classify.ts';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import type { VersionField } from '@/domain/version-files.ts';

export type StructuredField = Exclude<VersionField, { format: 'text' }>;

function invalidDocument(message: string, cause: unknown) {
	return new DomainError({ problem: precondition(message).problem, message, cause });
}

function syntaxTree(source: string, format: 'json' | 'yaml') {
	const tree = yamlDocument(source);
	const error = tree.errors[0];
	if (error) {
		const start = error.linePos?.[0];
		const at = start ? `line ${start.line}, column ${start.col}` : `offset ${error.pos[0]}`;
		// The pretty parser message can include the source line. Keep it in the cause only.
		throw invalidDocument(`Invalid ${format.toUpperCase()} version document at ${at} (${error.code})`, error);
	}
	// Validate unresolved aliases and expansion limits, without using coerced JS keys for selection.
	if (format === 'yaml' && source.includes('*')) {
		try {
			yamlData(tree);
		} catch (cause) {
			if (!(cause instanceof DomainError)) throw cause;
			throw invalidDocument('Invalid YAML alias or excessive alias expansion', cause);
		}
	}
	return tree;
}

function scalarAt(tree: Document.Parsed, key: readonly (string | number)[]) {
	let node: unknown = tree.contents;
	for (const part of key) {
		if (typeof part === 'number' && isSeq(node)) node = node.get(part, true);
		else if (typeof part === 'string' && isMap(node)) node = node.get(part, true);
		else throw precondition('Version field is missing');
	}
	if (node === undefined) throw precondition('Version field is missing');
	if (!isScalar(node) || typeof node.value !== 'string') throw precondition('Version field must be a scalar string');
	return { node, value: node.value };
}

/** An immutable file can supply several fields. Parse each requested format once per revision. */
export function versionReader(source: string) {
	let toml: Record<string, unknown> | undefined;
	let tree: Document.Parsed | undefined;
	let jsonValidated = false;
	const select = Effect.fnUntraced(function*({ format, key }: StructuredField) {
		if (format === 'toml') {
			toml ??= yield* fromSync(() => parseToml(source));
			const document = toml;
			const value = yield* fromSync(() => versionFieldAt(document, key).value);
			return { document, value };
		}
		// JSON.parse enforces JSON syntax. The tree also detects duplicate keys and gives edit ranges.
		if (format === 'json' && !jsonValidated) {
			yield* fromJson(source).pipe(Effect.mapError(error => invalidDocument('Invalid JSON version document', error)));
			jsonValidated = true;
		}
		tree ??= yield* fromSync(() => syntaxTree(source, format));
		const parsed = tree;
		return yield* fromSync(() => scalarAt(parsed, key));
	});
	const read = Effect.fnUntraced(function*(rule: VersionField): Effect.fn.Return<string, DomainError> {
		if (rule.format !== 'text') return (yield* select(rule)).value;
		const field = yield* Effect.fromResult(textField(rule));
		const matches = yield* Effect.fromResult(textMatches(source, field, 2));
		const [match] = matches;
		if (!match || matches.length !== 1) return yield* precondition('Expected exactly one text version match');
		return match.value;
	});
	return { select, read };
}
