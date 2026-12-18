import { parse, patch } from '@decimalturn/toml-patch';
import { Predicate, Result } from 'effect';
import { matchesPathGlob } from '@/discovery/domain/globs.ts';
import { record } from '@/domain/parsing/schema-result.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { re2 } from '@/kernel/text/re2.ts';

export function object(value: unknown): Record<string, unknown> {
	return Result.getOrElse(record(value), () => ({}));
}

export function parseToml(source: string): Record<string, unknown> {
	try {
		return parse(source);
	} catch (cause) {
		if (!(cause instanceof Error && 'line' in cause && 'column' in cause)) throw cause;
		const { message, problem } = precondition(`Invalid TOML: ${cause.message}`);
		throw new DomainError({ message, problem, cause });
	}
}

export function tomlTable(source: string | undefined) {
	if (source === undefined) return undefined;
	try {
		return parseToml(source);
	} catch (error) {
		if (error instanceof DomainError) return undefined;
		throw error;
	}
}

export function patchToml(source: string, updated: Record<string, unknown>) {
	const result = patch(source, updated);
	return structurallyEqual(tomlTable(result), updated) ? result : undefined;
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

export function editTomlVersion(source: string, path: readonly (string | number)[], version: string) {
	return fromSync(() => {
		const document = parseToml(source);
		let table: unknown = document;
		for (const [index, key] of path.entries()) {
			if (
				!Predicate.isObjectOrArray(table) || Array.isArray(table) !== (typeof key === 'number')
				|| !Object.hasOwn(table, key)
			) {
				throw precondition('Version field is missing');
			}
			const value: unknown = Reflect.get(table, key);
			if (index < path.length - 1) {
				table = value;
				continue;
			}
			if (typeof value !== 'string') throw precondition('TOML version field must be a string');
			if (value === version) return source;
			if (!Reflect.set(table, key, version)) throw precondition('Cannot write TOML version field');
		}
		const result = patchToml(source, document);
		if (result === undefined) throw precondition('Cannot safely edit TOML version field');
		return result;
	});
}
