import { expect, test } from 'bun:test';
import { runAction } from '@root/test/support/actions.ts';
import type { Reply } from '@root/test/support/http.ts';
import { bearer } from '@root/test/support/http.ts';
import { editableConfiguration, widget, widgetConfiguration } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Cause, Effect, Exit, Schema } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { deliverCredentials } from '@/credentials/http/credentials.ts';
import { triageOperation } from '@/credentials/triage.ts';
import { GrantSelection } from '@/domain/credential-grants.ts';
import { DomainError, errorEnvelope } from '@/domain/problems/domain-error.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';

let world: World;
eachWorld(created => {
	world = created;
});

function refusal(response: Reply): [number, string] {
	return [response.status, decodeSync(errorEnvelope, response.body).error];
}

test('credential endpoints refuse unknown aliases and grants and serve a namespaced alias', async () => {
	const repository = widget(world.github);
	const configuration = editableConfiguration();
	world.npm.publish('widget', '1.0.0');
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({
			...configuration,
			streams: { main: { ...configuration.streams.main, credentials: ['github:user:beepboop-by-kjanat'] } },
		}),
	}, 'Configure namespaced credential');
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	const elevated = async (path: string, body: Record<string, unknown>) => {
		await world.db.prepare('DELETE FROM ephemeral_documents WHERE id=?').bind('proof').run();
		await world.elevate();
		return api(path, { ...body, proof: 'proof' });
	};
	const selection = {
		alias: 'github:user:beepboop-by-kjanat',
		repositoryId: repository.id,
		stream: 'main',
		operation: releaseOperation,
		workflow: 'publish.yml',
		ref: 'refs/heads/master',
		delivery: 'runtime',
	};
	const missing: [number, string] = [404, 'No stored value under this credential alias'];

	expect(refusal(await elevated('/api/credentials/reveal', { alias: 'github:user:beepboop-by-kjanat' }))).toEqual(
		missing,
	);
	expect(refusal(await elevated('/api/credentials/deliver-secrets', { alias: 'github:user:beepboop-by-kjanat' })))
		.toEqual(
			missing,
		);
	expect(refusal(await elevated('/api/credentials/grant', { selection, expectedVersion: 1 }))).toEqual([
		422,
		'Store a value under this credential alias before granting access',
	]);
	expect(refusal(await elevated('/api/grants/revoke', { grantId: 'missing' }))).toEqual([404, 'Unknown grant']);
	expect(
		refusal(
			await elevated('/api/credentials/grant', { expectedVersion: 1, selection: { ...selection, repositoryId: 999 } }),
		),
	)
		.toEqual([404, 'Repository is not enrolled']);
	expect(await world.db.prepare('SELECT id FROM ephemeral_documents WHERE id=?').bind('proof').first()).toEqual({
		id: 'proof',
	});

	expect(
		(await elevated('/api/credentials/replace', { alias: 'github:user:beepboop-by-kjanat', value: 'secret' })).body,
	).toEqual({
		version: 1,
	});
	expect(refusal(
		await elevated('/api/credentials/replace', {
			alias: 'github:user:beepboop-by-kjanat',
			value: 'newer',
			expectedVersion: null,
		}),
	)).toEqual([409, 'github:user:beepboop-by-kjanat changed since you checked it; review it again']);
	expect((await elevated('/api/credentials/reveal', { alias: 'github:user:beepboop-by-kjanat' })).body).toEqual({
		value: 'secret',
		version: 1,
	});
	for (const missing of [{ workflow: undefined }, { ref: undefined }]) {
		expect(
			(await elevated('/api/credentials/grant', { expectedVersion: 1, selection: { ...selection, ...missing } }))
				.status,
		).toBe(400);
	}
	expect((await elevated('/api/credentials/grant', { selection, expectedVersion: 1 })).body).toEqual({ granted: true });
	expect((await elevated('/api/credentials/deliver-secrets', { alias: 'github:user:beepboop-by-kjanat' })).body)
		.toEqual([]);
	const listed = await api('/api/credentials');
	expect(listed.body).toMatchObject({
		credentials: [{ alias: 'github:user:beepboop-by-kjanat', version: 1, active: true }],
		grants: [{ alias: 'github:user:beepboop-by-kjanat', repositoryId: repository.id, delivery: 'runtime' }],
		deliveries: [],
	});
});

test('manual grants require a fresh review after rotation or reuse of the same version number', async () => {
	const repository = widget(world.github);
	const alias = 'SIGNING_KEY';
	world.github.push(repository, {
		'.github/beepboop.json': widgetConfiguration().replace('npm-token', alias),
	}, 'Declare signing key');
	world.npm.publish('widget', '1.0.0');
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	await world.sealCredential(alias);
	const target = { alias, repository: repository.name };
	const selection = {
		alias,
		repositoryId: repository.id,
		stream: 'main',
		operation: 'release',
		workflow: 'publish.yml',
		ref: 'refs/heads/master',
		delivery: 'runtime',
	};
	const grants = [
		['/api/credentials/grant', { selection }],
		['/api/credentials/grant/workflow', { target }],
		['/api/credentials/grant/workflow', { target: { ...target, delivery: 'repository', secretName: alias } }],
	] as const;
	for (const [path, request] of grants) expect((await api(path, request)).status).toBe(400);
	const reviewAgain = async () => {
		for (const [path, request] of grants) {
			const response = await api(path, { ...request, expectedVersion: 1, proof: 'proof' });
			expect(refusal(response)).toEqual([409, `${alias} changed since you checked it; review it again`]);
		}
		expect((await api('/api/credentials')).body).toMatchObject({ grants: [] });
	};
	const save = async (value: string, expectedVersion: number | null) => {
		await world.elevate();
		const result = await api('/api/credentials/replace', { alias, value, expectedVersion, proof: 'proof' });
		expect(result.body).toEqual({ version: (expectedVersion ?? 0) + 1 });
	};
	await save('rotated', 1);
	await world.elevate();
	await reviewAgain();
	const renamed = await api('/api/credentials/rename', {
		alias,
		newAlias: 'previous',
		expectedVersion: 2,
		proof: 'proof',
	});
	expect(renamed.body).toEqual({ renamed: true });
	await save('new', null);
	await world.elevate();
	await reviewAgain();
});

test('standalone grants, owner-wide grants and GitHub copies leave release coordinators asleep', async () => {
	const api = bearer(world, await world.cliSession());
	const configured = widget(world.github);
	const unconfigured = world.github.create('octo/docs', { 'README.md': '# docs' });
	const standalone = world.github.create('octo/tools', {});
	world.npm.publish('widget', '1.0.0');
	for (const { name } of [configured, unconfigured]) {
		expect((await api('/api/repositories/discover', { repository: name })).status).toBe(200);
	}
	const alias = 'BUILD_TOKEN';
	await world.sealCredential(alias);
	const start = world.coordinators.calls.length;
	for (const target of [
		{ alias, repository: standalone.name },
		{ alias, repository: unconfigured.name },
		{ alias, repository: 'octo/*' },
		{ alias, repository: configured.name, delivery: 'repository', secretName: alias },
	]) {
		await world.elevate();
		expect((await api('/api/credentials/grant/workflow', { target, expectedVersion: 1, proof: 'proof' })).body).toEqual(
			{ granted: true },
		);
	}
	expect(world.coordinators.calls.slice(start)).toEqual([]);
});

test('reserved registry names cannot replace a granted workflow alias', async () => {
	const api = bearer(world, await world.cliSession());
	const alias = 'BUILD_TOKEN';
	await world.sealCredential(alias);
	await world.elevate();
	const granted = await api('/api/credentials/grant/workflow', {
		target: { repository: 'octo/*', alias },
		expectedVersion: 1,
		proof: 'proof',
	});
	expect(granted.status).toBe(200);
	await world.elevate();
	for (const newAlias of ['npm-token', 'crates-io']) {
		const renamed = await api('/api/credentials/rename', { alias, newAlias, expectedVersion: 1, proof: 'proof' });
		expect(refusal(renamed)).toEqual([400, 'Choose a name that is not a registry alias']);
	}
	expect((await api('/api/credentials')).body).toMatchObject({ credentials: [{ alias }], grants: [{ alias }] });
});

test('a stream cannot request additional aliases without an independent workflow grant', async () => {
	const read: string[] = [];
	const vault = {
		workflow: () => Effect.undefined,
		runtime: (alias: string) =>
			Effect.sync(() => {
				read.push(alias);
				return `${alias}-value`;
			}),
	};
	const run: RunIdentity = {
		repositoryId: 42,
		repository: 'octo/widget',
		ownerId: 7,
		actorId: 7,
		runId: 7,
		runAttempt: 1,
		sha: 'a'.repeat(40),
		workflowSha: 'a'.repeat(40),
		reusableWorkflowSha: null,
		ref: 'refs/heads/master',
		workflowRef: 'octo/widget/.github/workflows/release.yml@refs/heads/master',
		deploymentEnvironment: null,
		event: 'workflow_dispatch',
	};
	expect(
		await Effect.runPromise(
			deliverCredentials(vault, { allowed: ['npm-token'], aliases: ['npm-token'], operation: releaseOperation, run }),
		),
	).toEqual({ 'npm-token': 'npm-token-value' });
	const exit = await Effect.runPromiseExit(
		deliverCredentials(vault, {
			allowed: ['npm-token'],
			aliases: ['npm-token', 'cargo-token'],
			operation: releaseOperation,
			run,
		}),
	);
	const error = Exit.isFailure(exit) ? Cause.squash(exit.cause) : undefined;
	expect(error instanceof DomainError ? [error.problem.code, error.message] : error).toEqual([
		'forbidden',
		'Credential alias not requested by the stream',
	]);
	expect(read).toEqual(['npm-token']);
});

test('triage delivers only its granted credential to the configured default-branch workflow', async () => {
	const repository = widget(world.github);
	const configuration = editableConfiguration();
	world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify({
			...configuration,
			streams: {
				main: {
					...configuration.streams.main,
					credentials: ['npm-token', 'TYPESAFE_API_KEY'],
					workflows: { triage: { file: 'triage.yml', mode: 'observe', required: false } },
				},
			},
		}),
		'.github/workflows/triage.yml': `\
name: Triage
on: { issues: { types: [opened] } }
jobs:
  triage:
    runs-on: ubuntu-latest
    steps:
      - run: echo ready
`,
	}, 'Configure triage');
	const api = bearer(world, await world.cliSession());
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);

	const elevated = async (path: string, body: Record<string, unknown>) => {
		await world.db.prepare('DELETE FROM ephemeral_documents WHERE id=?').bind('proof').run();
		await world.elevate();
		return api(path, { ...body, proof: 'proof' });
	};
	const run = { repository, sha: world.github.head(repository), file: 'triage.yml', runId: 42, event: 'issues' };
	const triage = async (overrides: Partial<typeof run> & { ref?: string } = {}) =>
		bearer(world, await world.runToken({ ...run, ...overrides }))('/api/workflow/triage', {});

	const credentials = [['TYPESAFE_API_KEY', 'test-classifier-key'], ['npm-token', 'test-release-key']];
	for (const [alias, value] of credentials) {
		expect((await elevated('/api/credentials/replace', { alias, value })).status).toBe(200);
	}
	expect(refusal(await triage())).toEqual([403, 'Credential grant denied']);
	for (const [alias] of credentials) {
		expect(
			(await elevated('/api/credentials/grant', {
				expectedVersion: 1,
				selection: {
					...Schema.decodeUnknownSync(GrantSelection)({
						alias,
						stream: 'main',
						operation: triageOperation,
						delivery: 'runtime',
					}),
					workflow: 'triage.yml',
					ref: 'refs/heads/master',
					repositoryId: repository.id,
				},
			})).body,
		).toEqual({ granted: true });
	}
	for (const event of ['issues', 'pull_request_target', 'workflow_dispatch']) {
		const token = await world.runToken({ ...run, event });
		const result = await bearer(world, token)('/api/workflow/triage', { aliases: ['npm-token'] });
		expect(result.status).toBe(200);
		expect(result.body).toEqual({ key: 'test-classifier-key' });
	}
	expect(refusal(await triage({ file: 'ci.yml' }))).toEqual([403, 'Workflow is not configured for triage credentials']);
	for (const overrides of [{ ref: 'refs/heads/feature' }, { event: 'pull_request' }, { event: 'push' }]) {
		expect(refusal(await triage(overrides)), JSON.stringify(overrides)).toEqual([
			403,
			'Triage requires an issue, target pull request or manual run from the default branch',
		]);
	}
	const pullRequestTarget = bearer(world, await world.runToken({ ...run, event: 'pull_request_target' }));
	expect(
		refusal(await pullRequestTarget('/api/workflow/credentials', { executionId: 'x', aliases: ['TYPESAFE_API_KEY'] })),
	)
		.toEqual([403, 'Workflow identity is not eligible']);
	expect(refusal(await pullRequestTarget('/api/workflow/token', {}))).toEqual([
		403,
		'Workflow identity is not eligible',
	]);
});

test('the credentials action masks registry tokens and returns step-scoped publisher variables', async () => {
	const origin = 'https://credentials.test';
	const identity = 'fixture-identity';
	const cargo = 'fixture-"cargo';
	const npm = 'fixture-npm';
	const registry = { ecosystem: 'npm', access: 'read', package: '@octo/sdk' };
	const aliases = { token: 'fixture-generic', 'docs:build': 'fixture-docs' };
	const credentials = (inputs: Record<string, string>, expected: object, values: Record<string, string>) => {
		world.network.serve('credentials.test', async request => {
			expect(request.url).toBe(`${origin}/api/workflow/credentials`);
			expect(request.headers.get('Authorization')).toBe(`Bearer ${identity}`);
			expect(await request.json()).toEqual(expected);
			return Response.json(values);
		});
		return runAction(world, 'credentials', identity, { SERVICE_ORIGIN: origin, ...inputs });
	};

	const auth = { aliases: [], auth: true };
	const automatic = await credentials({}, auth, { npm, cargo });
	expect(automatic.outputs).toEqual({
		auth: JSON.stringify({ NODE_AUTH_TOKEN: npm, NPM_TOKEN: npm, CARGO_REGISTRY_TOKEN: cargo }),
	});
	expect(automatic.logs).toEqual(
		[identity, npm, cargo, JSON.stringify(cargo).slice(1, -1)].map(value => `::add-mask::${value}`),
	);
	expect(automatic.environment).toBe('');
	const node = await credentials({ PUBLISHER: 'npm' }, { ...auth, ecosystem: 'npm' }, { npm });
	expect(node.outputs).toEqual({ auth: JSON.stringify({ NODE_AUTH_TOKEN: npm, NPM_TOKEN: npm }) });
	const bun = await credentials({ PUBLISHER: 'bun' }, { ...auth, ecosystem: 'npm' }, { npm });
	expect(bun.outputs).toEqual({ auth: JSON.stringify({ NPM_CONFIG_TOKEN: npm }) });
	const begun = await credentials(
		{ BEEPBOOP_EXECUTION_ID: 'e1', PUBLISHER: 'cargo' },
		{ ...auth, executionId: 'e1', ecosystem: 'cargo' },
		{ cargo },
	);
	expect(begun.outputs).toEqual({ auth: JSON.stringify({ CARGO_REGISTRY_TOKEN: cargo }) });

	const selected = await credentials(
		{ REGISTRY: JSON.stringify(registry) },
		{ aliases: [], registry },
		{ token: npm },
	);
	expect(selected.outputs).toEqual({ auth: JSON.stringify({ NODE_AUTH_TOKEN: npm, NPM_TOKEN: npm }) });
	expect(selected.logs).toEqual([`::add-mask::${identity}`, `::add-mask::${npm}`]);
	expect(selected.environment).toBe('');
	const keys = Object.keys(aliases);
	const named = await credentials({ ALIASES: JSON.stringify(keys) }, { aliases: keys }, aliases);
	expect(named.outputs).toEqual({ values: JSON.stringify(aliases) });
	expect(named.logs).toEqual([`::add-mask::${identity}`, '::add-mask::fixture-generic', '::add-mask::fixture-docs']);
});

const deactivatedTypeSafeKeys = [
	[
		'first',
		'apikey_211647c1719f14c74be089009b9b5666587e_a9231087badd7e233b5a7676cda2df2dea9c76553ebeaf9224eb6e397be5386f',
	],
	[
		'second',
		'apikey_211655573ff2144d438784bf8c5f83ff30a6_521aff90f9ca1c77a490d337a50b088b2532ae305df1aab012a79160838f0a53',
	],
] as const;

test.each(deactivatedTypeSafeKeys)(
	'triage action masks the OIDC token and the %s TypeSafe key',
	async (_, typeSafeKey) => {
		const oidcToken = 'fake-triage-oidc-token';
		world.network.serve('triage.test', async request => {
			expect(request.method).toBe('POST');
			expect(new URL(request.url).pathname).toBe('/api/workflow/triage');
			expect(request.headers.get('Authorization')).toBe(`Bearer ${oidcToken}`);
			expect(await request.json()).toEqual({});
			return Response.json({ key: typeSafeKey });
		});
		const action = await runAction(world, 'triage', oidcToken, { SERVICE_ORIGIN: 'https://triage.test' });
		expect(action.outputs).toEqual({ 'typesafe-api-key': typeSafeKey });
		expect(action.logs).toEqual([`::add-mask::${oidcToken}`, `::add-mask::${typeSafeKey}`]);
		expect(action.environment).toBe('');
	},
);
