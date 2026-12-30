import { expect, test } from 'bun:test';
import { widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { prepareActions } from '@/automation/actions-distribution.ts';
import { TagSigning } from '@/automation/tag-signing.ts';
import { actionsRuntimeEntrypoints } from '@/domain/beepboop-repository-layout.ts';
import { tagObjectId } from '@/domain/refs.ts';
import { RepositoryGateway } from '@/github/repository-gateway.ts';
import { TagSigner } from '@/github/signing.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const signer = {
	identity: Effect.succeed({ userId: 'Bot <bot@example.com>', publicKey: 'key' }),
	sign: () => Effect.succeed('-----BEGIN PGP SIGNATURE-----\nmock\n-----END PGP SIGNATURE-----\n'),
};

function refWriter() {
	return world.run(
		Effect.service(TagSigning).pipe(
			Effect.provide(TagSigning.layer),
			Effect.provideService(TagSigner, { current: Effect.succeedSome(signer) }),
		),
	);
}

test('preparing an annotated object checks its bytes and signature without publishing a ref', async () => {
	const repository = widget(world.github, { configured: false });
	const gateway = new RepositoryGateway(world.env, Number(world.env.OWNER_ID));
	const commit = world.github.head(repository);
	const message = 'Release 1.0.0\n';
	const raw = `object ${commit}\ntype commit\ntag v1\ntagger Bot <bot@example.com> 1735689600 +0000\n\n${message}`;
	const expectedOid = await Effect.runPromise(tagObjectId(raw));
	const request = {
		name: 'v1',
		commit,
		tagger: { name: 'Bot', email: 'bot@example.com', date: '2025-01-01T00:00:00Z' },
		message,
		signed: false,
		expectedOid,
	};
	const prepare = (tag: typeof request) => Effect.runPromise(gateway.prepareTag(repository.name, repository.id, tag));
	await expect(prepare({ ...request, signed: true })).rejects.toThrow(/did not verify/);
	await expect(prepare({ ...request, message: 'Different message\n' })).rejects.toThrow(/different tag object/);
	await prepare(request);
	expect(repository.tagObjects.get(expectedOid)?.raw).toBe(raw);
	expect(repository.refs.has('tags/v1')).toBe(false);
	const verify = (tag: string, target: string, signed: boolean) =>
		Effect.runPromise(gateway.verifyTag(repository.name, repository.id, expectedOid, tag, target, signed));
	await verify('v1', commit, false);
	await expect(verify('v1', commit, true)).rejects.toThrow(/did not verify/);
	await expect(verify('v2', commit, false)).rejects.toThrow(/different tag object/);
	await expect(verify('v1', 'e'.repeat(40), false)).rejects.toThrow(/does not point directly/);
	// GitHub can omit the verification record. Only unsigned policy permits that response.
	world.network.serve('api.github.com', request =>
		new URL(request.url).pathname.endsWith('/git/tags/' + expectedOid)
			? Promise.resolve(Response.json({ tag: 'v1', sha: expectedOid, object: { type: 'commit', sha: commit } }))
			: world.github.handle(request));
	await verify('v1', commit, false);
	await expect(verify('v1', commit, true)).rejects.toThrow(/did not verify/);
});

test('a single conditional mutation creates companion refs, moves an alias and advances ancestry together', async () => {
	const repository = widget(world.github, { configured: false });
	const gateway = new RepositoryGateway(world.env, Number(world.env.OWNER_ID));
	const old = world.github.head(repository);
	const oid = world.github.push(repository, { 'README.md': 'release' }, 'Release').sha;
	repository.refs.set('heads/ancestry', old);
	repository.refs.set('tags/v1', old);
	const updates = [
		{ ref: 'refs/tags/v1.2.3', expected: null, oid, force: false },
		{ ref: 'refs/tags/go/v1.2.3', expected: null, oid, force: false },
		{ ref: 'refs/tags/v1', expected: old, oid, force: true },
		{ ref: 'refs/heads/ancestry', expected: old, oid, force: false },
	];
	const publish = () => Effect.runPromise(gateway.updateRefs(repository.name, repository.id, updates));
	repository.refs.set('heads/ancestry', oid);
	const stale = new Map(repository.refs);
	await expect(publish()).rejects.toThrow(/changed concurrently/);
	expect(repository.refs).toEqual(stale);
	repository.refs.set('heads/ancestry', old);
	repository.protectedBranches.add('ancestry');
	const protectedRefs = new Map(repository.refs);
	await expect(publish()).rejects.toThrow(/Protected branch/);
	expect(repository.refs).toEqual(protectedRefs);
	repository.protectedBranches.delete('ancestry');
	const mutations: unknown[] = [];
	world.network.serve('api.github.com', async request => {
		if (new URL(request.url).pathname === '/graphql') mutations.push(await request.clone().json());
		return world.github.handle(request);
	});
	await publish();
	expect(mutations).toEqual([expect.objectContaining({
		operationName: 'UpdateRefs',
		variables: {
			input: {
				repositoryId: `R_${repository.id}`,
				refUpdates: updates.map(update => ({
					name: update.ref,
					beforeOid: update.expected ?? '0'.repeat(40),
					afterOid: oid,
					force: update.force,
				})),
			},
		},
	})]);
	for (const { ref } of updates) expect(repository.refs.get(ref.slice(5))).toBe(oid);
	expect(world.github.tokenPermissions).toContainEqual({ contents: 'write', workflows: 'write' });
});

test('Actions publication freezes a signed distribution and its series, and rejects stale or out-of-tree input', async () => {
	const manifest = 'runs: { using: composite, steps: [] }';
	const repository = world.github.create('octo/widget', {
		'packages/actions/actions/publish/action.yml': manifest,
		'actions/obsolete': 'old',
		'README.md': 'retained',
	});
	const gateway = new RepositoryGateway(world.env, Number(world.env.OWNER_ID));
	const source = world.github.head(repository);
	const identity = { repository: repository.name, repositoryId: repository.id, sha: source, runId: 7 };
	const file = (path: string, value: string) => ({
		mode: '100644' as const,
		path,
		content: Buffer.from(value).toString('base64'),
	});
	const files = actionsRuntimeEntrypoints.map(name => file(`actions/runtime/${name}.ts`, name));
	const prepare = (previous: string | null, input = files) =>
		Effect.runPromise(prepareActions(gateway, identity, input, previous, signer));
	await expect(prepare(null, [...files, file('README.md', 'overwritten')])).rejects.toThrow(/Unexpected Actions file/);
	await expect(prepare(null, [...files, file('actions/publish/action.yml', 'name: replacement')])).rejects.toThrow(
		/Unexpected Actions file/,
	);
	await expect(prepare(null, files.slice(1))).rejects.toThrow(/Missing Actions runtime/);
	const first = await prepare(null);
	if (!first) throw new Error('Expected distribution');
	const { oid } = first.branch;
	expect(first.branch).toEqual({ ref: 'refs/heads/actions', expected: null, oid, force: false });
	expect(first.plan.changes.map(change => change.name)).toEqual(['v1.0.0', 'v1', 'v1.0']);
	expect(first.plan.changes[0]?.signed).toBe(true);
	expect(repository.commits.get(oid)).toMatchObject({ parents: [source], verified: true });
	expect(world.github.file(repository, 'actions/obsolete', oid)).toBeUndefined();
	expect(world.github.file(repository, 'README.md', oid)).toBe('retained');
	expect(world.github.file(repository, 'actions/runtime/client.ts', oid)).toBe('client');
	expect(repository.refs.has('heads/actions')).toBe(false);
	const writer = await refWriter();
	const frozen = await Effect.runPromise(writer.sign(first.plan));
	const publish = () => Effect.runPromise(writer.publish(repository.id, frozen, first.branch));
	repository.protectedBranches.add('actions');
	const before = new Map(repository.refs);
	await expect(publish()).rejects.toThrow(/Protected branch/);
	expect(repository.refs).toEqual(before);
	repository.protectedBranches.delete('actions');
	let writes = 0;
	world.network.serve('api.github.com', async request => {
		const mutation = new URL(request.url).pathname === '/graphql'
			&& (await request.clone().json() as { operationName: string }).operationName === 'UpdateRefs';
		const response = await world.github.handle(request);
		if (!mutation) return response;
		writes++;
		return new Response('Lost response', { status: 504 });
	});
	await publish();
	await publish();
	expect(writes).toBe(1);
	expect(repository.refs.get('heads/actions')).toBe(oid);
	expect(repository.refs.get('tags/v1')).toBe(oid);
	expect(repository.refs.get('tags/v1.0')).toBe(oid);
	const tag = frozen.changes[0]?.object;
	if (!tag) throw new Error('Missing signed Actions tag');
	expect(repository.refs.get('tags/v1.0.0')).toBe(await Effect.runPromise(tagObjectId(tag)));
	await expect(prepare(null)).rejects.toThrow(/changed during the build/);
	expect(await prepare(oid)).toBeUndefined();
	const runtime = [...files, file('actions/runtime/shared/client.js', 'bundle')];
	expect((await prepare(oid, runtime))?.plan.version).toBe('1.0.1');
	identity.sha = world.github.push(repository, {
		'packages/actions/actions/publish/action.yml': `inputs: { optional: { required: false } }\n${manifest}`,
	}, 'Add an input').sha;
	const next = await prepare(oid, runtime);
	if (!next) throw new Error('Expected new distribution');
	expect(repository.commits.get(next.branch.oid)?.parents).toEqual([identity.sha, oid]);
	expect(next.branch.expected).toBe(oid);
	expect(next.plan.changes.map(({ name, expected }) => [name, expected])).toEqual([
		['v1.1.0', null],
		['v1', oid],
		['v1.1', null],
	]);
	const second = await Effect.runPromise(writer.sign(next.plan));
	await Effect.runPromise(writer.publish(repository.id, second, next.branch));
	expect(writes).toBe(2);
	expect(repository.refs.get('heads/actions')).toBe(next.branch.oid);
	expect(repository.refs.get('tags/v1')).toBe(next.branch.oid);
	expect(repository.refs.get('tags/v1.1')).toBe(next.branch.oid);
	expect(repository.refs.get('tags/v1.0')).toBe(oid);
	identity.sha = world.github.push(repository, {
		'packages/actions/actions/publish/action.yml': manifest,
	}, 'Remove an input').sha;
	expect((await prepare(next.branch.oid, runtime))?.plan.version).toBe('2.0.0');
});

test('concurrent signed alias promotions cannot replace a competing object', async () => {
	const repository = widget(world.github, { configured: false });
	const writer = await refWriter();
	const plan = (version: string, commit: string, expected: string | null) =>
		Effect.runPromise(writer.sign({
			repository: repository.name,
			executionId: version,
			version,
			changes: [
				{ name: 'v1', commit, expected, annotated: true, signed: true, replaces: expected !== null },
			],
		}));
	const first = await plan('1.0.0', world.github.head(repository), null);
	await Effect.runPromise(writer.publish(repository.id, first));
	const initial = repository.refs.get('tags/v1');
	if (!initial) throw new Error('Expected initial signed alias');
	const candidates = await Promise.all(
		['1.0.1', '1.0.2'].map(version =>
			plan(version, world.github.push(repository, { 'README.md': version }, version).sha, initial)
		),
	);
	const outcomes = await Promise.allSettled(
		candidates.map(candidate => Effect.runPromise(writer.publish(repository.id, candidate))),
	);
	expect(outcomes.filter(result => result.status === 'fulfilled')).toHaveLength(1);
	const winner = candidates[outcomes.findIndex(result => result.status === 'fulfilled')];
	const change = winner?.changes[0];
	if (!winner || !change?.object) throw new Error('Expected winning alias object');
	const oid = await Effect.runPromise(tagObjectId(change.object));
	expect(repository.refs.get('tags/v1')).toBe(oid);
	expect(repository.tagObjects.get(oid)).toMatchObject({
		name: 'v1',
		commit: change.commit,
		raw: change.object,
		verified: true,
	});
	expect(change.object).toContain(`object ${change.commit}\ntype commit\ntag v1\n`);
	const mark = world.network.mark();
	await Effect.runPromise(writer.publish(repository.id, winner));
	expect(world.network.since(mark).filter(request => request.method === 'POST' && request.url.endsWith('/git/tags')))
		.toEqual([]);
	const substituted = 'f'.repeat(40);
	world.github.recordTag(repository, 'v1', substituted, change.commit, true);
	await expect(Effect.runPromise(writer.publish(repository.id, winner))).rejects.toThrow(/refs\/tags\/v1/);
	expect(repository.refs.get('tags/v1')).toBe(substituted);
});
