import { beforeEach, describe, expect, test } from 'bun:test';
import type { Api } from '@root/test/support/http.ts';
import { bearer } from '@root/test/support/http.ts';
import type { World } from '@root/test/support/world.ts';
import { adminSubject, eachWorld } from '@root/test/support/world.ts';
import type { Grant } from '@/domain/credential-grants.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { loaders } from '@/server/loaders.ts';
import { secretsPage } from '@/server/views/secrets.ts';

describe('Workflow grants without release setup', () => {
	let world: World;
	let api: Api;
	eachWorld(created => {
		world = created;
	});
	beforeEach(async () => {
		api = bearer(world, await world.cliSession());
	});

	async function save(path: string, body: Record<string, unknown>) {
		await world.elevate();
		const response = await api(path, { ...body, proof: 'proof' });
		expect(response.status, JSON.stringify(response.body)).toBe(200);
	}
	async function saveCredential(body: Record<string, unknown>) {
		const response = await api('/api/credentials/replace', body);
		expect(response.status, JSON.stringify(response.body)).toBe(200);
	}

	async function page() {
		return secretsPage(await world.run(loaders.secrets({ env: world.env, actor: adminSubject, query: {} })));
	}

	test('registry grants can be listed and revoked before the first credential is stored', async () => {
		const { name: repository } = world.github.create('octo/tools', {});
		const registry = { ecosystem: 'npm', organization: 'octo', access: 'read' };
		await save('/api/credentials/grant/registry', { target: { repository, registry } });
		const before = await page();
		expect(before.secrets).toEqual([]);
		expect(before.registryGrants).toEqual([expect.objectContaining({ repository, registry })]);
		await save('/api/grants/revoke', { grantId: before.registryGrants[0]?.id });
		expect((await page()).registryGrants).toEqual([]);
	});

	test('a renamed legacy registry credential still needs a policy before workflow access', async () => {
		const alias = 'npm-token';
		const newAlias = 'publishing';
		await saveCredential({ alias, value: 'sample' });
		await save('/api/credentials/rename', { alias, newAlias, expectedVersion: 1 });
		expect((await page()).secrets).toEqual([expect.objectContaining({ alias: newAlias, needsRegistry: true })]);
	});

	test('stale edits from a credential card cannot change a different credential at the same alias and version', async () => {
		const alias = 'signing-key';
		await saveCredential({ alias, value: 'first' });
		const stale = (await page()).secrets.find(secret => secret.alias === alias);
		expect(stale?.version).toBe(1);
		await save('/api/credentials/rename', { alias, newAlias: 'previous-key', expectedVersion: stale?.version });
		await saveCredential({ alias, value: 'new', expectedVersion: null });
		const current = (await page()).secrets.find(secret => secret.alias === alias);
		expect(current).toMatchObject({ version: stale?.version, generation: expect.any(String) });
		const edit = { alias, expectedVersion: stale?.version, expectedGeneration: stale?.generation };
		expect((await api('/api/credentials/replace', { ...edit, value: 'stale' })).status).toBe(409);
		await world.elevate();
		expect((await api('/api/credentials/rename', { ...edit, newAlias: 'other', proof: 'proof' })).status).toBe(409);
		expect((await api('/api/credentials/reveal', { alias, proof: 'proof' })).body)
			.toEqual({ version: current?.version, value: 'new' });
	});

	test('Credentials lists runtime scopes and GitHub destinations and removes revoked grants', async () => {
		const alias = 'team:ci_key';
		const { name: repository } = world.github.create('octo/tools', {});
		const policy = { description: 'CI key', allowedIpRanges: ['192.0.2.0/24'] };
		await saveCredential({ alias, value: 'sample', policy });
		const scope = { workflow: 'ci.yml', ref: 'refs/heads/main', environment: 'production' };
		await save('/api/credentials/grant/workflow', { target: { alias, repository, ...scope }, expectedVersion: 1 });
		await save('/api/credentials/grant/workflow', {
			target: { alias, repository, delivery: 'repository', secretName: 'CI_TOKEN' },
			expectedVersion: 1,
		});
		const before = await page();
		expect(before.configured).toEqual([]);
		const copy = before.secrets[0]?.grants.find(grant => grant.delivery === 'repository');
		expect(copy).toMatchObject({ repository, secretName: 'CI_TOKEN' });
		expect(before.secrets[0]?.synchronized).toBe(true);
		await save('/api/grants/revoke', { grantId: copy?.id });
		await saveCredential({ alias, value: 'rotated', expectedVersion: 1 });
		const after = await page();
		expect(after.secrets[0]?.grants).toEqual([expect.objectContaining({ repository, ...scope })]);
		expect(after.secrets[0]?.version).toBe(2);
		expect(after.secrets[0]?.policy).toEqual(policy);
		expect(after.secrets[0]?.synchronized).toBe(false);
	});
});

test('the secrets view shows the first copy state of each grant for the active secret version', () => {
	const grant: Grant = {
		id: 'grant-1',
		alias: 'npm-token',
		repositoryId: 42,
		repository: 'octo/widget',
		operation: 'release',
		workflow: 'release.yml',
		ref: 'refs/heads/master',
		delivery: 'repository',
		secretName: 'NPM_TOKEN',
	};
	const page = secretsPage({
		section: 'secrets',
		keys: [],
		registryGrants: [],
		secrets: [{ alias: 'npm-token', version: 2, createdAt: 1 }],
		grants: [grant, { ...grant, id: 'grant-2' }],
		deliveries: [
			{ grantId: 'grant-1', version: 1, state: 'failed', updatedAt: 1 },
			{ grantId: 'grant-1', version: 2, state: 'succeeded', updatedAt: 3 },
			{ grantId: 'grant-1', version: 2, state: 'failed', updatedAt: 2 },
		],
		repositories: [],
	});
	expect(page.secrets.map(secret => secret.grants.map(entry => [entry.id, entry.copy]))).toEqual([[
		['grant-1', 'succeeded'],
		['grant-2', undefined],
	]]);
	expect(JSON.parse(page.revisions)).toEqual({ 'npm-token': { version: 2 } });
	expect(page.secrets[0]?.needsRegistry).toBe(true);
});

test('the secrets view identifies the packages covered by temporary publishing access', () => {
	const page = secretsPage({
		section: 'secrets',
		keys: [],
		registryGrants: [],
		secrets: [{ alias: 'starter', version: 1, createdAt: 1 }],
		grants: [{
			id: 'grant-1',
			alias: 'starter',
			repositoryId: 42,
			repository: 'octo/widget',
			operation: 'release',
			workflow: 'release.yml',
			ref: 'refs/heads/master',
			delivery: 'runtime',
			bootstrap: { manager: 'cargo', stream: defaultStreamName, packages: ['pkg:cargo/foo', 'pkg:cargo/bar'] },
		}],
		deliveries: [],
		repositories: [],
	});
	const secret = page.secrets[0];
	expect(secret?.synchronized).toBe(false);
	expect(secret?.needsRegistry).toBe(true);
	expect(secret?.grants[0]?.runtimeHint).toContain(
		'cargo bootstrap only on main. First publication of pkg:cargo/foo, pkg:cargo/bar',
	);
});
