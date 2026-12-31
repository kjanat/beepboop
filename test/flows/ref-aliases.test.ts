import { expect, test } from 'bun:test';
import { streamName } from '@root/test/support/streams.ts';
import { Effect, Result } from 'effect';
import { parseRepositoryConfiguration } from '@/domain/configuration/presets.ts';
import { refPolicyValue } from '@/domain/ref-policy.ts';
import type { RefPolicy } from '@/domain/refs.ts';
import { decodeSync, schemaIssues } from '@/kernel/schema/structs.ts';
import { planRefs } from '@/release/domain/refs.ts';

const commit = 'a'.repeat(40), previous = 'b'.repeat(40), newer = 'c'.repeat(40);
const version = { name: 'rshellcheck-v3.0.0', oid: 'd'.repeat(40), commit };
const old = { name: 'upstream-0.12.0', oid: 'e'.repeat(40), commit: previous };
const metadata = { file: 'tools/oracle.json', key: 'version' };
const alias = { prefix: 'upstream-', metadata, kind: 'annotated', signed: true } as const;
const policy: RefPolicy = {
	phase: 'aliases',
	promotionJob: 'Promote all stable registry aliases',
	prefix: 'rshellcheck-v',
	aliases: [alias, 'major', { series: 'minor', prefix: 'cli/v', kind: 'annotated', signed: false }],
};
const refs = [version, { name: 'rshellcheck-v2.9.9', commit: previous, oid: previous }, old];

function configuration(refs: unknown) {
	return {
		streams: {
			main: {
				release: { workflow: { file: 'release.yml' } },
				workflows: { aliases: { file: 'aliases.yml', mode: 'observe', needs: ['release'], refs } },
			},
		},
	};
}

function decodedPolicy(refs: unknown) {
	const streams = Result.getOrThrow(parseRepositoryConfiguration(configuration(refs))).streams;
	const decoded = streams[streamName('main')]?.workflows.aliases?.refs;
	if (!decoded) throw new Error('Missing decoded alias policy');
	return decoded;
}

test('the compact JSON selector in existing workflow policies survives configuration and storage', () => {
	const decoded = decodedPolicy(policy);
	expect(decoded).toEqual(policy);
	expect(decodeSync(refPolicyValue, JSON.parse(JSON.stringify(decoded)))).toEqual(policy);
});

const withMetadata = (metadata: unknown) => ({ aliases: [{ ...alias, metadata }] });

test.each([
	{
		reason: 'unsafe legacy path',
		input: withMetadata({ ...metadata, file: '../oracle.json' }),
		field: 'aliases.0.metadata.file',
		message: 'repository-relative path',
	},
	{
		reason: 'unsafe selector path',
		input: withMetadata({ format: 'yaml', path: '.git/config', key: ['version'] }),
		field: 'aliases.0.metadata.path',
		message: 'repository-relative path',
	},
	{
		reason: 'invalid tag prefix',
		input: { aliases: [{ ...alias, prefix: '../bad' }] },
		field: 'aliases.0.prefix',
		message: 'Invalid tag prefix',
	},
	{
		reason: 'two series selectors',
		input: { aliases: [{ ...alias, series: 'major' }] },
		field: 'aliases.0',
		message: 'Expected no excess property',
	},
	{ reason: 'duplicate aliases', input: { aliases: [alias, alias] }, field: 'aliases', message: 'Duplicate alias' },
	{
		reason: 'signing a lightweight tag',
		input: { kind: 'lightweight', signed: true },
		field: 'signed',
		message: 'Only an annotated tag can be signed',
	},
	{
		reason: 'empty promotion job',
		input: { promotionJob: '' },
		field: 'promotionJob',
		message: 'length of at least 1',
	},
	{
		reason: 'promotion job on a version tag',
		input: { phase: 'version' },
		field: 'promotionJob',
		message: 'Only alias publication',
	},
])('configuration identifies $reason at $field', ({ input, field, message }) => {
	const result = parseRepositoryConfiguration(configuration({ ...policy, ...input }));
	if (Result.isSuccess(result)) throw new Error('Unexpectedly accepted invalid alias policy');
	expect(schemaIssues(result.failure).map(issue => issue.path.join('.'))).toContain(
		`streams.main.workflows.aliases.refs.${field}`,
	);
	expect(result.failure.message).toContain(message);
});

test.each([
	{ format: 'json', selector: { key: ['tools', 0, 'version'] }, source: '\uFEFF{"tools":[{"version":"0.12.0"}]}' },
	{ format: 'yaml', selector: { key: ['tools', 0, 'version'] }, source: 'tools:\n  - version: 0.12.0\n' },
	{
		format: 'toml',
		selector: { key: ['tools', 0, 'upstream.version'] },
		source: '[[tools]]\n"upstream.version" = "0.12.0"\n',
	},
	{ format: 'text', selector: { prefix: 'upstream="', suffix: '"' }, source: 'upstream="0.12.0"\n' },
	{ format: 'text', selector: { pattern: '^upstream=(?<version>[0-9.]+)$' }, source: 'upstream=0.12.0\n' },
])('a $format versionFiles selector $selector selects the release series', async ({ format, selector, source }) => {
	const path = `tools/oracle.${format}`;
	const selected = decodedPolicy({ ...policy, ...withMetadata({ path, format, ...selector }) });
	const changes = await Effect.runPromise(
		planRefs(selected, '3.0.0', commit, refs, [], [], () => Effect.succeed(source)),
	);
	expect(changes).toEqual([{
		name: old.name,
		expected: old.oid,
		commit,
		annotated: true,
		signed: true,
		replaces: true,
	}]);
});

test('two fields in one file share a read per commit and use the correct historical version', async () => {
	const path = 'tools/versions.yaml';
	const aliases = ['upstream-', 'other-'].map(prefix => ({
		prefix,
		metadata: { path, format: 'yaml', key: [prefix] },
	}));
	const selected = decodedPolicy({ ...policy, aliases });
	const calls: string[] = [];
	const other = { ...old, name: 'other-2.0.0' };
	const newerRelease = { name: 'rshellcheck-v3.0.1', commit: newer, oid: newer };
	const changes = await Effect.runPromise(
		planRefs(selected, '3.0.0', commit, [...refs, other, newerRelease], [], [], (file, sha) => {
			calls.push(`${sha}:${file}`);
			return Effect.succeed(sha === newer ? 'upstream-: 0.13.0\nother-: 3.0.0' : 'upstream-: 0.12.0\nother-: 2.0.0');
		}),
	);
	expect(calls).toEqual([commit, previous, newer].map(sha => `${sha}:${path}`));
	expect(changes.map(change => change.name)).toEqual([old.name, other.name]);
});

test.each([
	{ reason: 'a missing file', source: null, message: 'Missing metadata file' },
	{ reason: 'invalid JSON', source: 'invalid', message: 'Invalid JSON' },
	{ reason: 'duplicate JSON keys', source: '{"version":"0.13.0","version":"0.12.0"}', message: 'DUPLICATE_KEY' },
	{ reason: 'a missing field', source: '{}', message: 'Version field is missing' },
	{ reason: 'a numeric field', source: '{"version":12}', message: 'scalar string' },
	{ reason: 'a tag path', source: '{"version":"../main"}', message: 'stable version' },
	{ reason: 'a prerelease', source: '{"version":"0.12.0-rc.1"}', message: 'stable version' },
])('refuse $reason at the previous target with the path and commit', async ({ source, message }) => {
	const result = await Effect.runPromise(
		Effect.flip(
			planRefs(
				policy,
				'3.0.0',
				commit,
				refs,
				[],
				[],
				(_, sha) => Effect.succeed(sha === commit ? '{"version":"0.12.0"}' : source),
			),
		),
	);
	expect(result.message).toContain(message);
	expect(result.message).toContain(`${metadata.file} at ${previous}`);
});

test.each([
	{
		format: 'json',
		selector: { key: ['tools', '0'] },
		source: '{"tools":["0.12.0"]}',
		message: 'Version field is missing',
	},
	{
		format: 'yaml',
		selector: { key: ['version'] },
		source: 'version: 0.12.0\nversion: 0.13.0',
		message: 'Invalid YAML',
	},
	{ format: 'toml', selector: { key: ['version'] }, source: 'version = [', message: 'Invalid TOML' },
	{ format: 'text', selector: { prefix: 'v=', suffix: ';' }, source: 'v=0.12.0;v=0.13.0;', message: 'exactly one' },
	{ format: 'text', selector: { pattern: '^version=(?<version>.+)$' }, source: 'other=0.12.0', message: 'exactly one' },
])('refuse invalid or ambiguous $format selection $selector', async ({ format, selector, source, message }) => {
	const path = 'tools/oracle';
	const selected = decodedPolicy({ ...policy, ...withMetadata({ format, path, ...selector }) });
	const failure = await Effect.runPromise(
		Effect.flip(planRefs(selected, '3.0.0', commit, refs, [], [], () => Effect.succeed(source))),
	);
	expect(failure.message).toContain(message);
	expect(failure.message).toContain(`${path} at ${commit}`);
});

test('metadata comes from the approved release and old series, alongside major and minor aliases', async () => {
	const calls: string[] = [];
	const changes = await Effect.runPromise(planRefs(policy, '3.0.0', commit, refs, [], [], (file, sha) => {
		calls.push(`${sha}:${file}`);
		return Effect.succeed('{"version":"0.12.0"}');
	}));
	expect(calls).toEqual([`${commit}:tools/oracle.json`, `${previous}:tools/oracle.json`]);
	expect(changes).toEqual([
		{ name: old.name, expected: old.oid, commit, annotated: true, signed: true, replaces: true },
		{ name: 'rshellcheck-v3', expected: null, commit, annotated: false, signed: false },
		{ name: 'cli/v3.0', expected: null, commit, annotated: true, signed: false },
	]);
});

test('metadata aliases cannot leave their series, downgrade it or collide with a version', async () => {
	const next = { name: 'rshellcheck-v3.0.1', commit: newer, oid: newer };
	const plan = (other: string | null, tags = refs, prefixes: string[] = []) =>
		Effect.runPromise(
			planRefs(
				{ ...policy, aliases: [alias] },
				'3.0.0',
				commit,
				tags,
				prefixes,
				[],
				(_, sha) => Effect.succeed(sha === commit ? '{"version":"0.12.0"}' : other),
			),
		);
	await expect(plan('{"version":"0.11.0"}')).rejects.toThrow('outside its release series');
	await expect(plan('{"version":"0.12.0"}', [version, next])).rejects.toThrow('downgrade');
	expect((await plan('{"version":"0.13.0"}', [version, next]))[0]?.expected).toBeNull();
	await expect(plan(null, [version], ['upstream-'])).rejects.toThrow('conflicts with a version tag');
});

test('prereleases skip metadata lookups and lightweight companion tags follow the version policy', async () => {
	const prerelease = '3.0.0-beta.1';
	expect(
		await Effect.runPromise(planRefs(policy, prerelease, commit, [{ ...version, name: policy.prefix + prerelease }])),
	).toEqual([]);
	const lightweight = { ...policy, phase: 'version', kind: 'lightweight', promotionJob: undefined } as const;
	const changes = await Effect.runPromise(planRefs(lightweight, '3.0.0', commit, [], ['go/v']));
	expect(changes.map(change => [change.name, change.annotated, change.signed])).toEqual([
		['rshellcheck-v3.0.0', false, false],
		['go/v3.0.0', false, false],
	]);
});
