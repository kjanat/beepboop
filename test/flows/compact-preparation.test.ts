import { expect, spyOn, test } from 'bun:test';
import { filesAt } from '@root/test/support/github.ts';
import { widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { commitVersion, pullRequest, restoreManagedSources } from '@/automation/preparation-pull-requests.ts';
import { compactEdit } from '@/domain/compact-edit.ts';
import { upstream } from '@/domain/problems/domain-error.ts';
import { versionFileSchema } from '@/domain/version-files.ts';
import { RepositoryGateway } from '@/github/repository-gateway.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import type { ManagedPreparation, PackedCommit } from '@/release/domain/execution/types.ts';
import { planVersionFiles } from '@/release/domain/planning/editors.ts';

let world: World;
eachWorld(created => {
	world = created;
});

function fixture(lines = 100_000) {
	const repository = widget(world.github);
	const gateway = new RepositoryGateway(world.env, Number(world.env.OWNER_ID));
	const path = 'src/parser.c';
	const before = '/* text */\n'.repeat(lines) + 'patch = 8\n';
	const after = before.replace('patch = 8', 'patch = 10');
	const source = world.github.push(repository, { [path]: before }, 'Release input');
	const snapshot = {
		repository: { name: repository.name, id: repository.id, defaultBranch: repository.defaultBranch },
		sha: source.sha,
	};
	const draft = {
		snapshot,
		createdAt: 1797940604000,
		edits: [compactEdit({ path, before, after })],
		branch: 'release/main/test',
		title: 'Version',
		body: 'Reviewed edits',
	};
	return { repository, gateway, path, after, draft };
}

test('replay checks the recorded head, reconciles a lost push reply and protects user edits', async () => {
	const { repository, gateway, path, after, draft } = fixture();
	const branch = 'heads/' + draft.branch;
	repository.refs.set(branch, draft.snapshot.sha);
	const { sha: head } = world.github.push(repository, { [path]: after }, draft.title, draft.branch);
	repository.refs.delete(branch);
	const events: string[] = [];
	let dropBefore = true;
	const pack = spyOn(gateway, 'preparePack').mockImplementation(() => Effect.succeed({
		head,
		push: (ref, old) => Effect.gen(function*() {
			expect(ref).toBe('refs/' + branch);
			expect(old).toBe('0'.repeat(40));
			events.push('push');
			if (!dropBefore) repository.refs.set(branch, head);
			return yield* upstream('github', 'lost connection');
		}),
	}));
	let packed: PackedCommit | undefined;
	const checkpoint = (oid: string, commit?: PackedCommit) => Effect.sync(() => {
		expect(commit?.message).toContain('Co-authored-by: octo');
		expect(commit?.author).toContain('1797940604 +0000');
		packed = commit;
		expect(oid).toBe(head);
		events.push('checkpoint');
	});
	const open = (packedHead?: string) =>
		Effect.runPromise(pullRequest(gateway, { ...draft, coAuthored: true, checkpoint, packedHead, packed }));
	await expect(open()).rejects.toThrow('lost connection');
	expect(events).toEqual(['checkpoint', 'push']);
	const owner = spyOn(gateway, 'ownerLogin').mockReturnValue(Effect.succeed('renamed'));
	Object.defineProperty(gateway, 'botIdentity', { value: Effect.fail(upstream('github', 'bot unavailable')) });
	await expect(open('c'.repeat(40))).rejects.toThrow('differs from the preparation checkpoint');
	expect(repository.pulls.length).toBe(0);
	expect(owner).not.toHaveBeenCalled();
	dropBefore = false;
	const created = await open(head);
	expect(created.head).toBe(head);
	expect(await open(head)).toEqual(created);
	expect(repository.pulls.length).toBe(1);
	world.github.push(repository, { 'NOTES': 'user change' }, 'update', draft.branch);
	await expect(open(head)).rejects.toThrow('preserve user edits');
	expect(events).toEqual(['checkpoint', 'push', 'checkpoint', 'push']);
	expect(pack).toHaveBeenCalledTimes(3);
	if (!packed) throw new Error('Missing packed commit checkpoint');
	for (const call of pack.mock.calls) expect(call.slice(4)).toEqual([packed.message, packed.author]);
});

test('signature-protected version branches use a verified GitHub commit for a compact edit', async () => {
	const { repository, gateway, path, after, draft } = fixture();
	repository.signatures = true;
	const pack = spyOn(gateway, 'preparePack');
	const { head } = await Effect.runPromise(pullRequest(gateway, draft));
	expect(pack).not.toHaveBeenCalled();
	expect(repository.commits.get(head)?.verified).toBe(true);
	expect(filesAt(repository, head)[path] === after).toBe(true);
});

test('new signature rules replace an unpublished packed checkpoint with a verified commit', async () => {
	const { repository, gateway, path, after, draft } = fixture();
	repository.signatures = true;
	const pack = spyOn(gateway, 'preparePack');
	const packedHead = 'c'.repeat(40);
	const checkpoints: string[] = [];
	const { head } = await Effect.runPromise(pullRequest(gateway, {
		...draft,
		packedHead,
		packed: { message: 'Original message', author: 'bot <bot@example.com> 123 +0000' },
		checkpoint: (oid, packed) => Effect.sync(() => {
			expect(packed).toBeUndefined();
			expect(repository.refs.has('heads/' + draft.branch)).toBe(false);
			checkpoints.push(oid);
		}),
	}));
	expect(pack).not.toHaveBeenCalled();
	expect(head).not.toBe(packedHead);
	expect(checkpoints).toEqual([head]);
	expect(repository.commits.get(head)).toMatchObject({ verified: true, message: 'Original message' });
	expect(filesAt(repository, head)[path] === after).toBe(true);
});

test('inline signed edits require complete directories even when a recursive tree would truncate', async () => {
	const { repository, gateway, path, draft } = fixture(1);
	repository.signatures = true;
	expect(draft.edits[0]?.splice).toBeUndefined();
	const source = repository.commits.get(draft.snapshot.sha);
	const entry = source && repository.trees.get(source.tree)?.get(path);
	if (!entry) throw new Error('Missing source file');
	entry.mode = '100755';
	let truncated = true;
	const listings: string[] = [];
	world.network.serve('api.github.com', request => {
		const url = new URL(request.url);
		if (request.method === 'GET' && url.pathname.includes('/git/trees/')) {
			listings.push(url.pathname);
			if (truncated || url.searchParams.has('recursive')) return Response.json({ truncated: true, tree: [] });
		}
		return world.github.handle(request);
	});
	const commits = repository.commits.size;
	await expect(Effect.runPromise(pullRequest(gateway, draft))).rejects.toThrow('truncated Git tree');
	expect(repository.commits.size).toBe(commits);
	expect(repository.refs.has('heads/' + draft.branch)).toBe(false);
	truncated = false;
	listings.length = 0;
	const sibling = { path: 'src/VERSION', before: '', after: '1' };
	const { head } = await Effect.runPromise(pullRequest(gateway, { ...draft, edits: [...draft.edits, sibling] }));
	expect(listings).toHaveLength(2);
	expect(filesAt(repository, head)[sibling.path]).toBe('1');
	const commit = repository.commits.get(head);
	expect(commit?.verified).toBe(true);
	expect(commit && repository.trees.get(commit.tree)?.get(path)?.mode).toBe('100755');
});

test('retry leaves a published unsigned checkpoint intact until a maintainer reconciles the ref', async () => {
	const { repository, gateway, path, after, draft } = fixture();
	const branch = 'heads/' + draft.branch;
	repository.refs.set(branch, draft.snapshot.sha);
	const unsigned = world.github.push(repository, { [path]: after }, draft.title, draft.branch);
	unsigned.verified = false;
	repository.signatures = true;
	const retry = () => Effect.runPromise(pullRequest(gateway, {
		...draft,
		packedHead: unsigned.sha,
		packed: { message: draft.title, author: 'bot <bot@example.com> 123 +0000' },
	}));
	await expect(retry()).rejects.toThrow('signature is not verified');
	expect(repository.refs.get(branch)).toBe(unsigned.sha);
	expect(repository.pulls.length).toBe(0);
	repository.refs.delete(branch);
	const { head } = await retry();
	expect(repository.commits.get(head)?.verified).toBe(true);
	expect(repository.refs.get(branch)).toBe(head);
});

test('public version files preserve their BOM from the CDN through a direct commit', async () => {
	const { repository, gateway } = fixture(1);
	repository.private = false;
	const path = 'VERSION';
	const before = '\uFEFFversion="1.0.0"\n';
	const { sha } = world.github.push(repository, { [path]: before }, 'Public BOM source');
	const source = await Effect.runPromise(gateway.snapshotSource(repository.name, repository.id, sha));
	const text = await Effect.runPromise(source.read(path));
	if (text !== before) throw new Error('Public reader lost source bytes');
	const snapshot = { repository: source.repository, sha, files: { [path]: text }, paths: [path] };
	const rule = decodeSync(versionFileSchema, { path, format: 'text', prefix: 'version="', suffix: '"' });
	const plan = await Effect.runPromise(planVersionFiles(snapshot, '1.0.1', [rule]));
	expect(plan.edits[0]?.before).toBe(before);
	const { head } = await Effect.runPromise(
		commitVersion(gateway, snapshot, 'Version', plan.edits, undefined, () => Effect.void),
	);
	expect(filesAt(repository, head)[path]).toBe('\uFEFFversion="1.0.1"\n');
});

test.each(['1.0.1\n', '\uFEFF1.0.1\n'])(
	'legacy managed plans repair only the source BOM and commit the reviewed output %j',
	async after => {
		const { repository, gateway, draft } = fixture(1);
		repository.private = true;
		const path = 'VERSION';
		const before = '1.0.0\n';
		const source = world.github.push(repository, { [path]: '\uFEFF' + before }, 'BOM source');
		const snapshot = { ...draft.snapshot, sha: source.sha };
		const legacy: ManagedPreparation = {
			_tag: 'Managed',
			branch: draft.branch,
			title: draft.title,
			body: draft.body,
			plan: {
				_tag: 'Release',
				version: '1.0.1',
				sourceSha: source.sha,
				edits: [{ path, before, after }],
				packages: [],
				diagnostics: [],
				requiresPreparation: false,
			},
		};
		const token = await Effect.runPromise(gateway.token(repository.name, repository.id, { contents: 'read' }));
		const restore = (prep: ManagedPreparation) =>
			Effect.runPromise(restoreManagedSources(gateway, repository.name, token, prep));
		await expect(restore({ ...legacy, plan: { ...legacy.plan, edits: [{ path, before: 'other', after }] } }))
			.rejects.toThrow('File changed');
		const exact = await restore({ ...legacy, byteExact: true });
		await expect(Effect.runPromise(pullRequest(gateway, { ...draft, snapshot, edits: exact.plan.edits })))
			.rejects.toThrow('File changed');
		const recovered = await restore(legacy);
		expect(recovered.plan.edits).toEqual([{ path, before: '\uFEFF' + before, after }]);
		expect(await restore(recovered)).toBe(recovered);
		const { head } = await Effect.runPromise(pullRequest(gateway, { ...draft, snapshot, edits: recovered.plan.edits }));
		expect(filesAt(repository, head)[path]).toBe(after);
	},
);
