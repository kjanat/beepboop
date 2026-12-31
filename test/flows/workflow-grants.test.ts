import { beforeEach, expect, spyOn, test } from 'bun:test';
import { runAction, runIdentity } from '@root/test/support/actions.ts';
import { runCli, savedClient } from '@root/test/support/cli.ts';
import { discoveredWidget } from '@root/test/support/client.ts';
import { eachDirectory } from '@root/test/support/directories.ts';
import type { Repository } from '@root/test/support/github.ts';
import { installationId, ownerId } from '@root/test/support/github.ts';
import type { Api } from '@root/test/support/http.ts';
import { bearer, text } from '@root/test/support/http.ts';
import { one } from '@root/test/support/lists.ts';
import { editableConfiguration, widget } from '@root/test/support/repositories.ts';
import type { FakeWorkflowRunIdentity, World } from '@root/test/support/world.ts';
import { eachWorld, epoch } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { Automation } from '@/automation/service.ts';
import type { Client } from '@/cli/client/api.ts';
import { credentialsView } from '@/contract/views.ts';
import type { CredentialPolicy } from '@/domain/credential-policy.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { createExecution } from '@/release/domain/execution/execution.ts';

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
	const saved = await admin('/api/credentials/replace', { alias, value, policy });
	expect(saved.status, JSON.stringify(saved.body)).toBe(200);
}

async function secrets(...args: string[]) {
	const result = await runCli(['credentials', ...args]);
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
	const result = await runCli(['credentials', 'grant', 'other/*', alias]);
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

test('credentials infers standalone grants across registries and follows token rename and rotation', async () => {
	const repo = world.github.create('octo/packages', {});
	const job = run(repo, 'ci.yml');
	for (
		const [ecosystem, name, token] of [
			['npm', '@octo/sdk', 'reader'],
			['cargo', 'octo-cli', 'rust'],
		] as const
	) {
		await secrets('grant', repo.name, '--registry', ecosystem, '--package', name, '--access', 'read');
		await store(token, `fixture-${token}`, { ecosystem, packageAccess: 'read', packages: [name] });
	}
	await secrets('rename', 'reader', 'npm-reader');
	const credentials = await runAction(world, 'credentials', job, {});
	expect(JSON.parse(credentials.outputs.auth ?? '{}')).toEqual({
		NODE_AUTH_TOKEN: 'fixture-reader',
		NPM_TOKEN: 'fixture-reader',
		CARGO_REGISTRY_TOKEN: 'fixture-rust',
	});
	expect(credentials.environment).toBe('');
	expect(credentials.logs).toContain('::add-mask::fixture-reader');
	expect(credentials.logs).toContain('::add-mask::fixture-rust');
	const bun = await runAction(world, 'credentials', job, { PUBLISHER: 'bun' });
	expect(JSON.parse(bun.outputs.auth ?? '{}')).toEqual({ NPM_CONFIG_TOKEN: 'fixture-reader' });
	expect(bun.logs.join('')).not.toContain('fixture-rust');
	await store('npm-reader', 'fixture-rotated');
	const workflow = bearer(world, await world.runToken(job));
	const automatic = () => workflow('/api/workflow/credentials', { auth: true, aliases: [] });
	expect((await automatic()).body).toEqual({ npm: 'fixture-rotated', cargo: 'fixture-rust' });
	expect((await workflow('/api/workflow/credentials', { auth: true, aliases: ['npm-reader'] })).status).toBe(400);
	expect((await admin('/api/repositories')).body).toEqual([]);
	await secrets('grant', repo.name, '--registry', 'npm', '--package', 'extra', '--access', 'read');
	await store('unrelated', 'fixture-extra', { ecosystem: 'npm', packageAccess: 'read', packages: ['extra'] });
	const incompatible = await automatic();
	expect(incompatible.status).toBe(403);
	expect(JSON.stringify(incompatible.body)).toContain('No single unexpired npm token');
});

test('a verification run without publications gets no standalone registry grants once it is registered', async () => {
	const repo = widget(world.github);
	const config = editableConfiguration();
	config.streams.main.workflows = { verify: { file: 'ci.yml' } };
	world.github.push(repo, {
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/ci.yml':
			'on: { workflow_dispatch: { inputs: { beepboop_execution_id: { type: string }, beepboop_title: { type: string } } } }\njobs: { check: { runs-on: ubuntu-latest, steps: [{ run: npm test }] } }\n',
	}, 'Add verification');
	world.npm.publish('widget', '1.0.0');
	const ready = await world.run(
		Automation.use(automation => automation.catalog.discover(repo.name, repo.id).pipe(Effect.flatMap(requireReady))),
	);
	await secrets('grant', repo.name, '--registry', 'npm', '--package', 'widget', '--access', 'write');
	await store('publisher', 'fixture-publish', { ecosystem: 'npm', packageAccess: 'write', packages: ['widget'] });

	const execution = await world.coordinator(repo).enqueue(
		await world.run(createExecution(ready, {
			stream: defaultStreamName,
			operation: 'verify',
			trigger: { kind: 'schedule', tick: epoch },
			sourceSha: ready.sha,
		})),
	);
	await world.wait(16_000);
	const started = one(repo.runs, 'verification run');
	started.status = 'in_progress';
	const job = runIdentity(repo, started, 'ci.yml');
	const workflow = bearer(world, await world.runToken(job));
	const auth = { auth: true, aliases: [] };
	expect((await workflow('/api/workflow/credentials', auth)).body).toEqual({ npm: 'fixture-publish' });
	const begun = await workflow('/api/workflow/begin', { executionId: execution.id });
	expect(begun.body).toMatchObject({ operation: 'verify', state: 'running' });
	const bound = await workflow('/api/workflow/credentials', { ...auth, executionId: text(begun.body, 'id') });
	expect(bound.status).toBe(403);
	expect(bound.body).toMatchObject({ error: 'No matching registry access for this workflow' });
});

test.each(['branch', 'tag'] as const)(
	'credentials uses the configured publisher on a %s without an execution ID',
	async on => {
		const repo = on === 'branch'
			? await discoveredWidget(world, await world.cliSession())
			: widget(world.github, { configured: false });
		let job: FakeWorkflowRunIdentity = run(repo, 'publish.yml');
		if (on === 'tag') {
			const configuration = editableConfiguration();
			world.github.push(repo, {
				'.github/beepboop.json': JSON.stringify({
					...configuration,
					streams: {
						main: {
							...configuration.streams.main,
							workflows: {
								'release-on-tag': {
									file: 'tag.yml',
									ref: 'refs/tags/v*',
									needs: ['release'],
									publications: ['pkg:npm/widget'],
								},
							},
						},
					},
				}),
				'.github/workflows/tag.yml':
					'on: { workflow_dispatch: { inputs: { beepboop_execution_id: { type: string }, beepboop_title: { type: string } } } }\njobs: { tag: { runs-on: ubuntu-latest, steps: [{ run: npm publish }] } }\n',
			}, 'Publish on the tag');
			world.npm.publish('widget', '1.0.0');
			const discovered = await admin('/api/repositories/discover', { repository: repo.name });
			expect(discovered.status).toBe(200);
			job = { ...run(repo, 'tag.yml'), ref: 'refs/tags/v1.0.0' };
		}
		const workflow = bearer(world, await world.runToken(job));
		await secrets('grant', repo.name, '--registry', 'npm', '--package', 'other', '--access', 'write');
		await store('sibling', 'fixture-other', { ecosystem: 'npm', packageAccess: 'write', packages: ['other'] });
		const denied = await workflow('/api/workflow/credentials', { auth: true, aliases: [] });
		expect(denied.status).toBe(403);
		await secrets('grant', repo.name, '--registry', 'npm', '--package', 'widget', '--access', 'write');
		await store('publisher', 'fixture-publish', { ecosystem: 'npm', packageAccess: 'write', packages: ['widget'] });
		const credentials = await runAction(world, 'credentials', job, {});
		expect(JSON.parse(credentials.outputs.auth ?? '{}')).toEqual({
			NODE_AUTH_TOKEN: 'fixture-publish',
			NPM_TOKEN: 'fixture-publish',
		});
		expect(credentials.logs.join('')).not.toContain('fixture-other');
	},
);

test('a package grant withholds tokens with broader native permissions', async () => {
	const repo = world.github.create('octo/packages', {});
	await secrets('grant', repo.name, '--registry', 'npm', '--package', '@octo/sdk', '--access', 'read');
	const request = await registryRequest(repo);
	const pkg = { ecosystem: 'npm', package: '@octo/sdk', access: 'read' };
	const policy: CredentialPolicy = { ecosystem: 'npm', packageAccess: 'read', packages: [pkg.package] };
	await store('writer', 'fixture-write', { ...policy, packageAccess: 'write' });
	await store('stager', 'fixture-stage', { ...policy, packageAccess: 'stage' });
	await store('sibling', 'fixture-extra', { ...policy, packages: [pkg.package, 'extra'] });
	await store('scope', 'fixture-scope', { ...policy, scopes: ['@octo'] });
	await store('all', 'fixture-all', { ...policy, packages: ['*'] });
	await store('team', 'fixture-team', { ...policy, organizationAccess: 'read', organizations: ['octo'] });
	expect((await request(pkg)).status).toBe(403);
	await store('reader', 'fixture-download', policy);
	expect((await request(pkg)).body).toEqual({ token: 'fixture-download' });
	const sibling = await registryRequest(world.github.create('octo/another', {}));
	expect((await sibling(pkg)).status).toBe(403);
	const pullRequest = await registryRequest(repo, 'pull_request_target');
	expect((await pullRequest(pkg)).status).toBe(403);
	const workflow = bearer(world, await world.runToken(run(repo, 'packages.yml')));
	expect((await workflow('/api/workflow/credentials', { aliases: ['reader'] })).status).toBe(403);
	expect((await workflow('/api/workflow/credentials', { registry: pkg, aliases: ['reader'] })).status).toBe(400);
});

test('only grants matching the same workflow combine to cover an npm token', async () => {
	const repo = world.github.create('octo/packages', {});
	await store('docs-publisher', 'fixture-combined', {
		ecosystem: 'npm',
		packageAccess: 'stage',
		packages: ['widget'],
		scopes: ['@docs'],
		organizationAccess: 'read',
		organizations: ['octo'],
	});
	const grantNpm = (...flags: string[]) => secrets('grant', repo.name, '--registry', 'npm', ...flags);
	await grantNpm('--package', 'widget', '--access', 'stage');
	await grantNpm('--scope', '@docs', '--access', 'stage');
	await grantNpm('--organization', 'octo', '--access', 'read', '--workflow', 'other.yml');
	const request = await registryRequest(repo);
	const read = { ecosystem: 'npm', access: 'read' };
	const pkg = { ...read, package: 'widget', access: 'stage' };
	const org = { ...read, organization: 'octo' };
	expect((await request(pkg)).status).toBe(403);
	await grantNpm('--organization', 'octo', '--access', 'read', '--workflow', 'packages.yml');
	expect((await request(pkg)).body).toEqual({ token: 'fixture-combined' });
	expect((await request({ ...read, package: '@docs/api' })).body).toEqual({ token: 'fixture-combined' });
	expect((await request(org)).body).toEqual({ token: 'fixture-combined' });
	for (const denied of [
		{ ...read, package: 'unrelated' },
		{ ...read, package: '@docs-extra/api' },
		{ ...read, organization: 'other' },
		{ ...read, ecosystem: 'cargo', package: 'widget' },
		{ ...pkg, access: 'write' },
		{ ...org, access: 'write' },
	]) expect((await request(denied)).status, JSON.stringify(denied)).toBe(403);
	expect((await request(read)).status).toBe(400);
	expect((await request({ ...pkg, ...org })).status).toBe(400);
});

test('one Cargo grant covers future credentials until the grant is revoked', async () => {
	const repo = world.github.create('octo/crates', {});
	await secrets('grant', repo.name, '--registry', 'cargo', '--package', 'widget', '--access', 'write');
	expect(client.elevated).toHaveBeenCalledTimes(1);
	const request = await registryRequest(repo);
	const publish = { ecosystem: 'cargo', access: 'write', package: 'widget' };
	const listed = await list();
	expect(listed.credentials).toEqual([]);
	expect(listed.grants).toEqual([]);
	const entry = one(listed.registryGrants, 'registry grant');
	expect(entry).toMatchObject({ repository: repo.name, repositoryId: repo.id, registry: publish });
	expect(entry).not.toHaveProperty('alias');
	expect((await request(publish)).status).toBe(403);
	const policy: CredentialPolicy = { ecosystem: 'cargo', packageAccess: 'write', packages: ['widget'] };
	await store('publisher', 'fixture-original', { ...policy, expiresAt: epoch + 60_000 });
	expect((await request(publish)).body).toEqual({ token: 'fixture-original' });
	await store('publisher', 'fixture-rotated');
	expect((await request(publish)).body).toEqual({ token: 'fixture-rotated' });
	world.advance(60_001);
	expect(await secrets('list')).toContain('expired');
	expect((await request(publish)).status).toBe(403);
	await store('replacement', 'fixture-new', policy);
	expect((await request(publish)).body).toEqual({ token: 'fixture-new' });
	await secrets('revoke', entry.id);
	expect((await request(publish)).status).toBe(403);
	expect((await list()).registryGrants).toEqual([]);
});

test('registry grants require one repository and reserve all packages for first publication', async () => {
	const repository = world.github.create('octo/widget', {}).name;
	const bootstrapOnly = { stream: 'main', operation: 'release' };
	const write = { ecosystem: 'npm', access: 'write' };
	for (const target of [
		{ repository: 'octo/*', registry: { ...write, package: 'widget' } },
		{ repository, registry: { ...write, package: '*' } },
		{ repository, registry: { ...write, package: '*', access: 'read' }, bootstrapOnly },
		{ repository, registry: { ...write, organization: 'octo' }, bootstrapOnly },
		{ repository, registry: { ...write, package: 'widget', scope: '@octo' } },
	]) {
		const denied = await admin('/api/credentials/grant/registry', { target });
		expect(denied.status, JSON.stringify(target)).toBe(400);
	}
});

test('registry credentials cannot inherit an existing owner grant', async () => {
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
});

test('a configured release grant does not authorize direct registry requests', async () => {
	const repo = await discoveredWidget(world, await world.cliSession());
	await store('npm-token', 'fixture-release');
	await secrets('grant', repo.name, 'npm-token', '--stream', 'main');
	await store('npm-token', 'fixture-registry', { ecosystem: 'npm', packageAccess: 'write', packages: ['widget'] });
	const current = one((await list()).credentials.filter(row => row.active), 'active registry token');
	const named = await admin('/api/credentials/grant', {
		expectedVersion: current.version,
		expectedGeneration: current.generation,
		selection: {
			repositoryId: repo.id,
			stream: 'main',
			operation: 'release',
			workflow: 'publish.yml',
			ref: `refs/heads/${repo.defaultBranch}`,
			delivery: 'runtime',
			bootstrap: 'npm',
			alias: 'npm-token',
		},
	});
	expect(named.status).toBe(403);
	expect(JSON.stringify(named.body)).toContain('Grant registry access by ecosystem');
	const request = await registryRequest(repo, 'workflow_dispatch', 'publish.yml');
	expect((await request({ ecosystem: 'npm', package: 'widget', access: 'write' })).status).toBe(403);
});
