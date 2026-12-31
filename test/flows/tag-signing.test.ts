import { describe, expect, test } from 'bun:test';
import { begin, runAction, runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { bearer } from '@root/test/support/http.ts';
import { approveRelease, prepareRelease, releaseExecutions } from '@root/test/support/releases.ts';
import {
	dispatchedPublishWorkflow,
	editableConfiguration,
	npmManifest,
	passChecks,
	widget,
} from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Result } from 'effect';
import { deprecatedKeyMessage, deprecatedKeys, readableConfiguration } from '@/domain/configuration/names.ts';
import { mergeConfiguration, parseRepositoryConfiguration } from '@/domain/configuration/presets.ts';
import { record } from '@/domain/parsing/schema-result.ts';
import { refPolicy, sameRefPolicy, storedRefPolicy, tagForm } from '@/domain/ref-policy.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync, looseStruct, safeDecode } from '@/kernel/schema/structs.ts';
import type { ReleasePlan } from '@/release/domain/execution/types.ts';
import { planIdentity } from '@/release/domain/identity-keys.ts';

let world: World;
eachWorld(created => {
	world = created;
});

interface OlderRelease {
	/** What the preset with the tag settings says once the release runs. */
	presetNow?: Record<string, unknown>;
}

async function release(refs: Record<string, unknown>, signer: 'available' | 'missing', older?: OlderRelease) {
	if (signer === 'missing') Reflect.deleteProperty(world.env, 'SIGNER');
	const tagSettings = (settings: Record<string, unknown>) => ({
		streams: { main: { release: { workflow: { file: 'publish.yml', refs: { phase: 'version', ...settings } } } } },
	});
	const presets = world.github.create('octo/presets', { 'tags.json': JSON.stringify(tagSettings(refs)) });
	const repository = world.github.create('octo/widget', {
		'package.json': npmManifest('widget', '1.0.0'),
		'README.md': '# widget\n',
		LICENSE: 'MIT License\n',
		'.github/beepboop.json': JSON.stringify({
			...(older?.presetNow ? { extends: ['github>octo/presets:tags'] } : {}),
			managers: ['npm', 'workflow'],
			streams: {
				main: {
					packages: ['pkg:npm/widget'],
					mustPublish: ['pkg:npm/widget'],
					prepare: { strategy: 'managed' },
					release: {
						workflow: {
							file: 'publish.yml',
							publications: [],
							...(older?.presetNow ? {} : { refs: { phase: 'version', ...refs } }),
						},
					},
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
	if (older) await storeWithOldDefault(String(repository.id), `execution:${id}`);
	if (older?.presetNow) {
		world.github.push(
			presets,
			{ 'tags.json': JSON.stringify(tagSettings(older.presetNow)) },
			'Change the tag settings',
		);
	}
	await begin(world, identity, id, 'main', 'release');
	await runAction(world, 'refs-plan', identity, { EXECUTION_ID: id });
	return repository.tagObjects.get(defined(repository.refs.get('tags/v1.1.0')));
}

/** Before tag kinds, Beepboop stored `signed: false` for an unsigned tag and for a policy that did not mention signing. */
async function storeWithOldDefault(repositoryId: string, key: string) {
	const { storage } = world.coordinators.instance(repositoryId);
	const binding = looseStruct({ refs: looseStruct({}) });
	const stored = decodeSync(
		looseStruct({
			workflow: binding,
			configuration: looseStruct({
				streams: looseStruct({ main: looseStruct({ release: looseStruct({ workflow: binding }) }) }),
			}),
		}),
		await storage.get(key),
	);
	for (const { refs } of [stored.workflow, stored.configuration.streams.main.release.workflow]) {
		Reflect.deleteProperty(refs, 'kind');
		Object.assign(refs, { signed: false });
	}
	await storage.put(key, stored);
}

test.each([{ refs: {} }, { refs: { signed: false } }])(
	'a release that an older Beepboop stored with the written $refs stays the only one after an unrelated push',
	async ({ refs }) => {
		const repository = widget(world.github);
		const configuration = editableConfiguration();
		Object.assign(configuration.streams.main.release.workflow, { refs: { phase: 'version', ...refs } });
		world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Tag releases');
		world.npm.publish('widget', '1.0.0');
		const api = bearer(world, await world.cliSession());
		await api('/api/repositories/discover', { repository: repository.name });
		const released = world.github.push(repository, { 'package.json': npmManifest('widget', '1.1.0') }, 'Release 1.1.0');
		passChecks(repository, released.sha);
		await world.push(repository);
		await world.wait(16_000);
		const [waiting] = await releaseExecutions(api);
		expect(waiting?.state).toBe('awaiting-approval');
		await storeWithOldDefault(String(repository.id), `execution:${defined(waiting).id}`);

		const later = world.github.push(repository, { 'docs/notes.md': 'Notes\n' }, 'Add notes');
		passChecks(repository, later.sha);
		await world.push(repository);
		await world.wait(16_000);
		expect((await releaseExecutions(api)).map(release => release.sourceSha)).toEqual([released.sha]);

		await approveRelease(api, released.sha);
		await world.wait(16_000);
		expect(repository.runs.filter(run => run.path === '.github/workflows/publish.yml')).toHaveLength(1);
	},
);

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

	test.each([
		{ refs: {}, verified: true },
		{ refs: { signed: false }, verified: false },
	])('of a release stored by an older Beepboop follows the written $refs', async ({ refs, verified }) => {
		expect(await release(refs, 'available', {})).toMatchObject({ verified });
	});

	test.each([
		{ refs: {}, presetNow: { signed: false }, verified: true },
		{ refs: { signed: false }, presetNow: {}, verified: false },
	])(
		'of a release stored by an older Beepboop follows its preset $refs, not the later $presetNow',
		async ({ refs, presetNow, verified }) => {
			expect(await release(refs, 'available', { presetNow })).toMatchObject({ verified });
		},
	);

	test('is refused when it must be signed and there is no signer', async () => {
		await expect(release({ signed: true }, 'missing')).rejects.toThrow('signing service');
	});
});

test('a lightweight version tag has no tag object', async () => {
	expect(await release({ kind: 'lightweight' }, 'available')).toBeUndefined();
});

test.each([
	{ phase: 'version', annotated: false, form: { kind: 'lightweight', signed: false } },
	{ phase: 'version', annotated: true, form: { kind: 'annotated', signed: undefined } },
	{ phase: 'aliases', annotated: false, form: { kind: 'lightweight', signed: false } },
	{ phase: 'aliases', annotated: true, form: { kind: 'annotated', signed: undefined } },
])(
	'a stored $phase policy with the old `annotated: $annotated` makes the same kind of tag',
	({ phase, annotated, form }) => {
		expect(tagForm(decodeSync(storedRefPolicy, { phase, annotated, signed: false }))).toEqual(form);
	},
);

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

test.each([
	{ written: {}, same: true },
	{ written: { signed: false }, same: true },
	{ written: { signed: true }, same: false },
	{ written: { kind: 'lightweight' }, same: false },
	{ written: { prefix: 'release-' }, same: false },
])(
	'a policy that an older Beepboop stored without a tag kind equals the written $written: $same',
	({ written, same }) => {
		const stored = decodeSync(storedRefPolicy, { phase: 'version', signed: false });
		const current = decodeSync(refPolicy, { phase: 'version', ...written });
		expect([sameRefPolicy(stored, current), sameRefPolicy(current, stored)]).toEqual([same, same]);
	},
);

test('policies that say whether to sign differ when only one of them refuses signing', () => {
	const policy = (written: object) => decodeSync(refPolicy, { phase: 'version', ...written });
	expect(sameRefPolicy(policy({}), policy({ signed: false }))).toBe(false);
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

	test('an alias with the old kind "signed" is an annotated tag that must be signed', () => {
		const { aliases } = decodeSync(refPolicy, { phase: 'aliases', aliases: [{ series: 'major', kind: 'signed' }] });
		expect(aliases).toEqual([{ series: 'major', kind: 'annotated', signed: true }]);
	});

	test('the old alias kind "signed" gives a notice that says what to write', () => {
		const refs = { phase: 'aliases', aliases: ['minor', { series: 'major', kind: 'signed' }] };
		const document = { streams: { main: { workflows: { move: { file: 'move.yml', refs } } } } };
		expect(deprecatedKeys(document).map(key => deprecatedKeyMessage('beepboop.json', key))).toEqual([
			'beepboop.json: streams.main.workflows.move.refs.aliases[1].kind "signed" is deprecated. Use kind "annotated" with signed true.',
		]);
	});

	test.each([
		{ phase: 'version', kind: 'lightweight', signed: true },
		{ phase: 'version', annotated: false, signed: true },
		{ phase: 'aliases', aliases: [{ series: 'major', kind: 'lightweight', signed: true }] },
	])('%j is refused, because a lightweight tag has nothing to sign', written => {
		expect(safeDecode(refPolicy, written).success).toBe(false);
	});
});

test.each<{ refs: Record<string, unknown>; identity: string }>([
	{ refs: { phase: 'version' }, identity: 'fd60577b9306badbb31f05be99ee05fd2c48bcf24bbaeeb554e5d7510cbe1176' },
	{
		refs: { phase: 'version', signed: true },
		identity: '3f60277fc26b1cd0cd47331b362296c5ffd47d41423e29833fa5272763db9c2c',
	},
	{
		refs: { phase: 'version', annotated: true },
		identity: '1c204682e5a880791a44cbe7390d17e97e139f90c92480b2620a2a83a13307ce',
	},
	{
		refs: { phase: 'version', annotated: true, signed: true },
		identity: '9fc426fd355aa82532a8003de30274e98877bfe1c8dbc167ec02a4b335796048',
	},
	{
		refs: { phase: 'version', annotated: false },
		identity: 'aedb78daf5ea34f1a7bd05c568131d5ae5f91c2c8213f76ed96197ef459eac76',
	},
	{
		refs: { phase: 'aliases', aliases: ['major'], signed: true },
		identity: '3e5d4ce68e1c4ebdd67267da99be7cd8e175d1924e297acc5a0c0205833f01e5',
	},
	{
		refs: { phase: 'aliases', aliases: ['major'], annotated: true },
		identity: '8d31ba8c85df782bd6dbdaed96da2813fe4a9d49c026f8907f06cd6ffeba2e22',
	},
	{
		refs: { phase: 'aliases', aliases: ['major'], annotated: true, signed: true },
		identity: '3a7194e06a236c5aa0ff1e09aca55e0ed93c9a8f277498ccfe73568da77afcc8',
	},
	{
		refs: { phase: 'aliases', aliases: ['major'], annotated: false },
		identity: '600c38336bb7c1b87599e61d04ead8aad4572a979276829422aa1bcc2af18e7d',
	},
	{
		refs: { phase: 'aliases', aliases: [{ series: 'major', kind: 'signed' }] },
		identity: 'f273f7e20e5a96c469739ebce19a47176e8cf5c8e6d03775bceb80a822223b60',
	},
])('the plan identity of $refs is the one from before tag kinds', async ({ refs, identity }) => {
	const release = { workflow: { file: 'release.yml', ...(refs.phase === 'version' ? { refs } : {}) } };
	const workflows = refs.phase === 'version'
		? {}
		: { workflows: { move: { file: 'move.yml', needs: ['release'], refs } } };
	const configuration = Result.getOrThrow(
		parseRepositoryConfiguration(readableConfiguration({ streams: { main: { release, ...workflows } } })),
	);
	const plan: ReleasePlan = {
		_tag: 'Release',
		version: '1.1.0',
		sourceSha: 'a'.repeat(40),
		edits: [],
		packages: [],
		diagnostics: [],
		requiresPreparation: false,
	};
	// Captured by running the same plan on master before tag kinds.
	expect(await Effect.runPromise(planIdentity(plan, { configuration, presetShas: {} }))).toBe(identity);
});
