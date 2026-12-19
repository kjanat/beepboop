import { beforeEach, expect, spyOn, test } from 'bun:test';
import { runAction } from '@root/test/support/actions.ts';
import { runCli, savedClient } from '@root/test/support/cli.ts';
import { discoveredWidget } from '@root/test/support/client.ts';
import { eachDirectory } from '@root/test/support/directories.ts';
import type { Repository } from '@root/test/support/github.ts';
import { installationId, ownerId } from '@root/test/support/github.ts';
import type { Api } from '@root/test/support/http.ts';
import { bearer } from '@root/test/support/http.ts';
import { one } from '@root/test/support/lists.ts';
import type { FakeWorkflowRunIdentity, World } from '@root/test/support/world.ts';
import { eachWorld, epoch } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import { credentialsView } from '@/contract/views.ts';
import type { CredentialPolicy } from '@/domain/credential-policy.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';

let world: World, directory: string, client: Client, admin: Api;
eachWorld(created => {
	world = created;
});
eachDirectory('beepboop-workflow-grants-', created => {
	directory = created;
});
beforeEach(async () => {
	const session = await savedClient(world, directory);
	admin = bearer(world, session.token);
	client = session.client;
	spyOn(client, 'elevated').mockImplementation(() =>
		Effect.promise(async () => {
			await world.elevate();
			return 'proof';
		})
	);
});

async function store(alias: string, value: string, policy?: CredentialPolicy) {
	await world.elevate();
	const saved = await admin('/api/credentials/replace', { alias, value, policy, proof: 'proof' });
	expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}

async function secrets(...args: string[]) {
	const result = await runCli(['secrets', ...args]);
	expect([result.exitCode, result.stderr.join('')]).toEqual([0, '']);
	return result.stdout.join('');
}

async function list() {
	return decodeSync(credentialsView, JSON.parse(await secrets('list', '--json')));
}

async function grant(target: string, alias: string, repositoryId: number | null) {
	const mark = world.network.mark();
	await secrets('grant', target, alias);
	expect(client.elevated).toHaveBeenCalledTimes(1);
	if (target === 'octo/*') {
		expect(
			world.network.since(mark).filter(call =>
				call.host === 'api.github.com' && /\/repos(?:itories)?(?:\/|$)/.test(new URL(call.url).pathname)
			),
		).toEqual([]);
	}
	expect(await secrets('list')).toContain(target);
	const listed = await list();
	expect(listed.deliveries).toEqual([]);
	const entry = one(listed.grants, 'workflow grant');
	expect(entry).toMatchObject({ alias, repository: target, ownerId, repositoryId });
	expect((await admin('/api/repositories')).body).toEqual([]);
	return entry.id;
}

function run(repository: Repository, file: string, event = 'workflow_dispatch') {
	return { repository, file, event, sha: world.github.head(repository), runId: 42 };
}

test('one owner grant serves triage in existing and future repositories without enrollment', async () => {
	const existing = world.github.create('octo/widget', {});
	await store('TYPESAFE_API_KEY', 'fixture-classifier');
	await grant('octo/*', 'TYPESAFE_API_KEY', null);
	const future = world.github.create('octo/gadget', {}, 'main');
	for (const identity of [
		run(existing, 'label-issues.yml', 'issues'),
		run(future, 'review.yml', 'pull_request_target'),
	]) {
		const result = await runAction(world, 'triage', identity, {});
		expect(result.outputs).toEqual({ 'typesafe-api-key': 'fixture-classifier' });
	}
	const other = world.github.create('other/widget', {});
	for (const identity of [run(other, 'label-issues.yml', 'issues'), run(existing, 'label-issues.yml', 'push')]) {
		const outside = bearer(world, await world.runToken(identity));
		expect((await outside('/api/workflow/triage', {})).status).toBe(403);
	}
});

const alias = 'DOCS_TOKEN';
test.each(['octo/*', 'octo/docs'])('workflows covered by %s see rotation and lose access on revoke', async target => {
	const docs = world.github.create('octo/docs', {});
	await store(alias, 'fixture-before');
	await store('OTHER_TOKEN', 'fixture-private');
	const id = await grant(target, alias, target === docs.name ? docs.id : null);
	const publish = run(docs, 'deploy-docs.yml');
	const action = await runAction(world, 'credentials', publish, { ALIASES: JSON.stringify([alias]) });
	expect(JSON.parse(action.outputs.values ?? '{}')).toEqual({ [alias]: 'fixture-before' });
	await store(alias, 'fixture-after');
	const read = async (repository: Repository, aliases = [alias]) => {
		const workflow = bearer(world, await world.runToken(run(repository, 'refresh-index.yml')));
		return workflow('/api/workflow/credentials', { aliases });
	};
	expect((await read(docs)).body).toEqual({ [alias]: 'fixture-after' });
	expect((await read(docs, [alias, 'OTHER_TOKEN'])).status).toBe(403);
	const sibling = await read(world.github.create('octo/docs-preview', {}));
	if (target === docs.name) expect(sibling.status).toBe(403);
	else expect(sibling.body).toEqual({ [alias]: 'fixture-after' });
	await secrets('revoke', id);
	expect(client.elevated).toHaveBeenCalledTimes(2);
	expect((await read(docs)).status).toBe(403);
	expect((await list()).grants).toEqual([]);
});

test('an owner grant for another account is rejected before the security key prompt', async () => {
	await store(alias, 'fixture-docs');
	const result = await runCli(['secrets', 'grant', 'other/*', alias]);
	expect(result.exitCode).not.toBe(0);
	expect(client.elevated).not.toHaveBeenCalled();
	expect((await list()).grants).toEqual([]);
});

test('runtime grants require a matching workflow, ref and environment on an active repository', async () => {
	const repo = await discoveredWidget(world, await world.cliSession());
	await store(alias, 'fixture-docs');
	const filters = ['--workflow', 'publish.yml', '--ref', 'refs/heads/master', '--environment', 'production'];
	await secrets('grant', repo.name, alias, ...filters);
	const read = async (identity: FakeWorkflowRunIdentity) =>
		bearer(world, await world.runToken(identity))('/api/workflow/credentials', { aliases: [alias] });
	const base = run(repo, 'publish.yml');
	const matching = { ...base, environment: 'production' };
	expect((await read(matching)).body).toEqual({ [alias]: 'fixture-docs' });
	for (const identity of [
		base,
		{ ...matching, file: 'ci.yml' },
		{ ...matching, ref: 'refs/heads/preview' },
		{ ...matching, environment: 'preview' },
		{ ...matching, event: 'pull_request' },
	]) expect((await read(identity)).status).toBe(403);
	world.github.suspend();
	const installation = { id: installationId, account: { id: ownerId } };
	expect((await world.webhook('installation', { action: 'suspend', installation })).status).toBe(202);
	expect((await read(matching)).status).toBe(403);
});

async function registryRequest(repository: Repository, event?: string, file = 'packages.yml') {
	const workflow = bearer(world, await world.runToken(run(repository, file, event)));
	return (registry: Record<string, string>) => workflow('/api/workflow/credentials', { aliases: [], registry });
}

test('registry requests select the granted alias by ecosystem, package, scope, organization and access', async () => {
	const repo = world.github.create('octo/packages', {});
	await store('docs-reader', 'fixture-download', {
		ecosystem: 'npm',
		packageAccess: 'read',
		packages: ['widget'],
		scopes: ['@docs'],
	});
	await store('team-reader', 'fixture-team', {
		ecosystem: 'npm',
		organizationAccess: 'read',
		organizations: ['octo'],
	});
	await secrets('grant', repo.name, 'docs-reader');
	await secrets('grant', repo.name, 'team-reader');
	const request = await registryRequest(repo);
	const read = { ecosystem: 'npm', access: 'read' };
	const pkg = { ...read, package: 'widget' };
	const org = { ...read, organization: 'octo' };
	expect((await request(pkg)).body).toEqual({ token: 'fixture-download' });
	expect((await request({ ...read, package: '@docs/api' })).body).toEqual({ token: 'fixture-download' });
	expect((await request(org)).body).toEqual({ token: 'fixture-team' });
	for (const denied of [
		{ ...read, package: 'unrelated' },
		{ ...read, package: '@docs-extra/api' },
		{ ...read, organization: 'other' },
		{ ...pkg, ecosystem: 'cargo' },
		{ ...pkg, access: 'stage' },
		{ ...pkg, access: 'write' },
		{ ...org, access: 'write' },
	]) expect((await request(denied)).status, JSON.stringify(denied)).toBe(403);
	expect((await request(read)).status).toBe(400);
	expect((await request({ ...pkg, ...org })).status).toBe(400);
	const sibling = await registryRequest(world.github.create('octo/another', {}));
	expect((await sibling(pkg)).status).toBe(403);
	const pullRequest = await registryRequest(repo, 'pull_request_target');
	expect((await pullRequest(pkg)).status).toBe(403);
	const workflow = bearer(world, await world.runToken(run(repo, 'packages.yml')));
	expect((await workflow('/api/workflow/credentials', { aliases: ['docs-reader'] })).status).toBe(403);
	expect((await workflow('/api/workflow/credentials', { registry: pkg, aliases: ['docs-reader'] })).status).toBe(400);

	await store('archive-writer', 'fixture-upload', { ecosystem: 'npm', packageAccess: 'write', packages: ['widget'] });
	await secrets('grant', repo.name, 'archive-writer');
	expect((await request(pkg)).body).toEqual({ token: 'fixture-download' });
	expect((await request({ ...pkg, access: 'write' })).body).toEqual({ token: 'fixture-upload' });
});

test('an exact Cargo grant follows the active credential through expiry, rotation and revocation', async () => {
	const repo = world.github.create('octo/crates', {});
	const policy: CredentialPolicy = { ecosystem: 'cargo', packageAccess: 'write', packages: ['widget'] };
	await store('publisher', 'fixture-original', { ...policy, expiresAt: epoch + 60_000 });
	const id = await grant(repo.name, 'publisher', repo.id);
	const request = await registryRequest(repo);
	const publish = { ecosystem: 'cargo', access: 'write', package: 'widget' };
	expect((await request(publish)).body).toEqual({ token: 'fixture-original' });
	await store('publisher', 'fixture-rotated');
	expect((await request(publish)).body).toEqual({ token: 'fixture-rotated' });
	world.advance(60_001);
	expect((await request(publish)).status).toBe(403);
	expect(await secrets('list')).toContain('expired');
	await store('publisher', 'fixture-new', { ...policy, packages: ['helper'] });
	expect((await request(publish)).status).toBe(403);
	const helper = { ...publish, package: 'helper' };
	expect((await request(helper)).body).toEqual({ token: 'fixture-new' });
	await secrets('revoke', id);
	expect((await request(helper)).status).toBe(403);
});

test('registry credentials reject new owner grants and cannot inherit an existing owner grant', async () => {
	const repo = world.github.create('octo/widget', {});
	const policy: CredentialPolicy = { ecosystem: 'npm', packageAccess: 'read', packages: ['widget'] };
	await store('shared', 'fixture-general');
	await grant('octo/*', 'shared', null);
	const workflow = bearer(world, await world.runToken(run(repo, 'packages.yml')));
	const byAlias = () => workflow('/api/workflow/credentials', { aliases: ['shared'] });
	expect((await byAlias()).body).toEqual({ shared: 'fixture-general' });
	await store('shared', 'fixture-restricted', policy);
	expect((await byAlias()).status).toBe(403);
	const request = await registryRequest(repo);
	expect((await request({ ecosystem: 'npm', package: 'widget', access: 'read' })).status).toBe(403);
	await store('private', 'fixture-private', policy);
	await world.elevate();
	const denied = await admin('/api/credentials/grant/workflow', {
		target: { repository: 'octo/*', alias: 'private' },
		proof: 'proof',
	});
	expect(denied.status).toBe(403);
	expect((await list()).grants.map(grant => grant.alias)).not.toContain('private');
});

test('a configured release grant does not authorize direct registry requests', async () => {
	const repo = await discoveredWidget(world, await world.cliSession());
	await store('npm-token', 'fixture-release');
	await secrets('grant', repo.name, 'npm-token', '--stream', 'main');
	await store('npm-token', 'fixture-registry', { ecosystem: 'npm', packageAccess: 'write', packages: ['widget'] });
	const request = await registryRequest(repo, 'workflow_dispatch', 'publish.yml');
	expect((await request({ ecosystem: 'npm', package: 'widget', access: 'write' })).status).toBe(403);
});
