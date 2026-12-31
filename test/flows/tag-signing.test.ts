import { describe, expect, test } from 'bun:test';
import { begin, runAction, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { bearer } from '@root/test/support/http.ts';
import { prepareRelease } from '@root/test/support/releases.ts';
import { dispatchedPublishWorkflow, npmManifest, passChecks } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Result } from 'effect';
import { readableConfiguration } from '@/domain/configuration/names.ts';
import { mergeConfiguration, parseRepositoryConfiguration } from '@/domain/configuration/presets.ts';
import { record } from '@/domain/parsing/schema-result.ts';
import { refPolicy } from '@/domain/ref-policy.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync, safeDecode } from '@/kernel/schema/structs.ts';
import { storedBinding } from '@/persistence/codecs/configuration.ts';

let world: World;
eachWorld(created => {
	world = created;
});

async function release(refs: Record<string, unknown>, signer: 'available' | 'missing') {
	if (signer === 'missing') Reflect.deleteProperty(world.env, 'SIGNER');
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', '1.0.0'),
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'.github/beepboop.json': JSON.stringify({
			managers: ['npm', 'workflow'],
			streams: {
				main: {
					packages: ['pkg:npm/widget'],
					mustPublish: ['pkg:npm/widget'],
					prepare: { strategy: 'managed' },
					release: { workflow: { file: 'publish.yml', publications: [], refs: { phase: 'version', ...refs } } },
					workflows: {
						npm: { file: 'npm.yml', needs: ['release'], publications: ['pkg:npm/widget'] },
					},
				},
			},
		}),
		'.github/workflows/publish.yml': dispatchedPublishWorkflow('Publish', 'main', 'release', ''),
		'.github/workflows/npm.yml': dispatchedPublishWorkflow('npm', 'main', 'npm', ''),
	});
	world.npm.publish('widget', '1.0.0');
	const api = bearer(world, await world.cliSession());
	await api('/api/repositories/discover', { repository: repository.name });
	const request = { repositoryId: repository.id, stream: 'main', version: '1.1.0' };
	await prepareRelease(api, request, { start: false });
	await world.wait(16_000);
	passChecks(repository, world.github.merge(repository, defined(repository.pulls.at(-1)).number).sha);
	await world.push(repository);
	await world.wait(16_000);
	await prepareRelease(api, request, { start: true });
	await world.wait(16_000);
	const run = defined(repository.runs.findLast(entry => entry.path === '.github/workflows/publish.yml'));
	run.status = 'in_progress';
	const identity = runIdentity(repository, run, 'publish.yml');
	const id = defined(run.inputs.beepboop_execution_id);
	await begin(world, identity, id, 'main', 'release');
	await runAction(world, 'refs-plan', identity, { EXECUTION_ID: id });
	return repository.tagObjects.get(defined(repository.refs.get('tags/v1.1.0')));
}

describe('an annotated version tag', () => {
	test.each(
		[
			{ refs: {}, signer: 'available', verified: true },
			{ refs: {}, signer: 'missing', verified: false },
			{ refs: { kind: 'annotated' }, signer: 'available', verified: true },
			{ refs: { kind: 'annotated' }, signer: 'missing', verified: false },
			{ refs: { signed: true }, signer: 'available', verified: true },
			{ refs: { signed: false }, signer: 'available', verified: false },
		] as const,
	)('refs $refs, signer $signer: signed $verified', async ({ refs, signer, verified }) => {
		expect(await release(refs, signer)).toMatchObject({ name: 'v1.1.0', verified });
	});

	test('is refused when it must be signed and there is no signer', async () => {
		await expect(release({ signed: true }, 'missing')).rejects.toThrow('signing service');
	});
});

test('a lightweight version tag has no tag object', async () => {
	expect(await release({ kind: 'lightweight' }, 'available')).toBeUndefined();
});

test('a repository that sets the old `annotated: true` still signs when its preset says so', () => {
	const layer = (refs: object) =>
		readableConfiguration({ streams: { main: { release: { workflow: { file: 'publish.yml', refs } } } } });
	const merged = Result.getOrThrow(
		mergeConfiguration(
			Result.getOrThrow(record(layer({ phase: 'version', signed: true }))),
			Result.getOrThrow(record(layer({ annotated: true }))),
		),
	);
	const configuration = Result.getOrThrow(parseRepositoryConfiguration(merged));
	expect(configuration.streams[defaultStreamName]?.release.workflow?.refs).toMatchObject({
		kind: 'annotated',
		signed: true,
	});
});

describe('the written policy', () => {
	test.each([
		{ written: {}, read: {} },
		{ written: { kind: 'annotated', signed: true }, read: { kind: 'annotated', signed: true } },
		{ written: { kind: 'lightweight' }, read: { kind: 'lightweight' } },
		{ written: { signed: false }, read: { kind: 'annotated', signed: false } },
		{ written: { annotated: false }, read: { kind: 'lightweight' } },
		{ written: { annotated: true }, read: { kind: 'annotated' } },
	])('$written is read as $read', ({ written, read }) => {
		expect(decodeSync(refPolicy, { phase: 'version', ...written })).toEqual({
			phase: 'version',
			prefix: 'v',
			aliases: [],
			...read,
		});
	});

	test('a policy stored with the old default "signed: false" leaves signing open', () => {
		const stored = { file: 'publish.yml', refs: { phase: 'version', prefix: 'v', aliases: [], signed: false } };
		expect(decodeSync(storedBinding, stored).refs).toEqual({ phase: 'version', prefix: 'v', aliases: [] });
	});

	test('an alias with the old kind "signed" is an annotated tag that must be signed', () => {
		const { aliases } = decodeSync(refPolicy, { phase: 'aliases', aliases: [{ series: 'major', kind: 'signed' }] });
		expect(aliases).toEqual([{ series: 'major', kind: 'annotated', signed: true }]);
	});

	test.each([
		{ phase: 'version', kind: 'lightweight', signed: true },
		{ phase: 'version', annotated: false, signed: true },
		{ phase: 'aliases', aliases: [{ series: 'major', kind: 'lightweight', signed: true }] },
	])('%j is refused, because a lightweight tag has nothing to sign', written => {
		expect(safeDecode(refPolicy, written).success).toBe(false);
	});
});
