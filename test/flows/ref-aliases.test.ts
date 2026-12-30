import { expect, test } from 'bun:test';
import { streamName } from '@root/test/support/streams.ts';
import { Effect, Result } from 'effect';
import { parseRepositoryConfiguration } from '@/domain/configuration/presets.ts';
import type { RefPolicy } from '@/domain/refs.ts';
import { planRefs } from '@/release/domain/refs.ts';

const commit = 'a'.repeat(40), previous = 'b'.repeat(40), newer = 'c'.repeat(40);
const version = { name: 'rshellcheck-v3.0.0', oid: 'd'.repeat(40), commit };
const old = { name: 'upstream-0.12.0', oid: 'e'.repeat(40), commit: previous };
const metadata = { file: 'tools/oracle.json', key: 'version' };
const alias = { prefix: 'upstream-', metadata, kind: 'signed' } as const;
const policy: RefPolicy = {
	phase: 'aliases',
	promotionJob: 'Promote all stable registry aliases',
	prefix: 'rshellcheck-v',
	aliases: [alias, 'major', { series: 'minor', prefix: 'cli/v', kind: 'annotated' }],
	signed: false,
};
const refs = [version, { name: 'rshellcheck-v2.9.9', commit: previous, oid: previous }, old];

test('alias policies decode in workflows and reject unsafe metadata and contradictory tag options', () => {
	const parse = (input: unknown) => parseRepositoryConfiguration({
		streams: {
			main: {
				release: { workflow: { file: 'release.yml' } },
				workflows: { aliases: { file: 'aliases.yml', mode: 'observe', needs: ['release'], refs: input } },
			},
		},
	});
	expect(Result.getOrThrow(parse(policy)).streams[streamName('main')]?.workflows.aliases?.refs).toEqual(policy);
	for (const invalid of [
		{ ...policy, aliases: [{ ...alias, metadata: { ...metadata, file: '../oracle.json' } }] },
		{ ...policy, aliases: [{ ...alias, prefix: '../bad' }] },
		{ ...policy, aliases: [{ ...alias, series: 'major' }] },
		{ ...policy, aliases: [alias, alias] },
		{ ...policy, signed: true, annotated: false },
		{ ...policy, promotionJob: '' },
		{ ...policy, phase: 'version' },
	]) expect(Result.isFailure(parse(invalid))).toBe(true);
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

test('metadata aliases cannot leave their series, downgrade it, collide with a version or use untrusted names', async () => {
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
	for (const input of [null, '{}', 'invalid', '{"version":"../main"}', '{"version":"0.12.0-rc.1"}']) {
		await expect(plan(input)).rejects.toThrow('tools/oracle.json');
	}
});

test('prereleases skip metadata lookups and lightweight companion tags follow the version policy', async () => {
	const prerelease = '3.0.0-beta.1';
	expect(
		await Effect.runPromise(planRefs(policy, prerelease, commit, [{ ...version, name: policy.prefix + prerelease }])),
	).toEqual([]);
	const lightweight = { ...policy, phase: 'version', annotated: false, promotionJob: undefined } as const;
	const changes = await Effect.runPromise(planRefs(lightweight, '3.0.0', commit, [], ['go/v']));
	expect(changes.map(change => [change.name, change.annotated, change.signed])).toEqual([
		['rshellcheck-v3.0.0', false, false],
		['go/v3.0.0', false, false],
	]);
});
