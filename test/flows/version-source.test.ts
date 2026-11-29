import { expect, test } from 'bun:test';
import type { VersionSource } from '@/domain/version-tags.ts';
import { parseVersionSource } from '@/domain/version-tags.ts';

test.each<[string, VersionSource]>([
	['tags:v', { kind: 'tags', prefix: 'v' }],
	['tags:', { kind: 'tags', prefix: '' }],
	['package.json#version', { kind: 'file', file: 'package.json', key: 'version' }],
	['Cargo.toml#workspace.package.version', { kind: 'file', file: 'Cargo.toml', key: 'workspace.package.version' }],
	['VERSION', { kind: 'file', file: 'VERSION', key: undefined }],
])('version source %s parses into its kind', (source, parsed) => {
	expect(parseVersionSource(source)).toEqual(parsed);
});
