import { parse, patch } from '@decimalturn/toml-patch';
import { Result } from 'effect';
import { matchesPathGlob } from '@/discovery/domain/globs.ts';
import { versionFieldAt } from '@/discovery/domain/version-fields/key.ts';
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
		if (!(cause instanceof Error && 'line' in cause && 'column' in cause && typeof cause.column === 'number')) {
			throw cause;
		}
		const { message, problem } = precondition(`Invalid TOML at line ${cause.line}, column ${cause.column + 1}`);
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

export function editTomlVersion(
	source: string,
	path: readonly (string | number)[],
	version: string,
	parsed?: Record<string, unknown>,
) {
	return fromSync(() => {
		const document = parsed ?? parseToml(source);
		const { parent, key, value } = versionFieldAt(document, path);
		if (value === version) return source;
		if (!Reflect.set(parent, key, version)) throw precondition('Cannot write TOML version field');
		const result = patchToml(source, document);
		if (result === undefined) throw precondition('Cannot safely edit TOML version field');
		return result;
	});
}
