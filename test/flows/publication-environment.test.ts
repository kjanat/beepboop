import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { publishRunnerPaths } from '@/domain/publication-ledger-protocol.ts';
import { commandArguments, commandEnvironment, publicationEnvironment } from '@/publication/runner/publish.ts';

test('bootstrap credentials apply to the requested package only, including mixed registry streams', async () => {
	const requests: unknown[] = [];
	const runner = {
		executionId: 'run',
		credentials: {},
		call(path: string, body: unknown) {
			expect(path).toBe(publishRunnerPaths.credentials);
			requests.push(body);
			return Effect.succeed(requests.length === 2 ? {} : { bootstrap: 'first-release' });
		},
	};
	const env = (manager: 'npm' | 'cargo' | 'pypi', purl: string) =>
		Effect.runPromise(publicationEnvironment(runner, { manager, purl }));
	expect(await env('npm', 'pkg:npm/new@1')).toEqual({
		NODE_AUTH_TOKEN: 'first-release',
		NPM_TOKEN: 'first-release',
		'npm_config_//registry.npmjs.org/:_authToken': 'first-release',
	});
	expect(await env('npm', 'pkg:npm/existing@2')).toEqual({});
	expect(await env('cargo', 'pkg:cargo/new@1')).toEqual({ CARGO_REGISTRY_TOKEN: 'first-release' });
	expect(await env('pypi', 'pkg:pypi/new@1')).toEqual({});
	expect(requests).toEqual(['pkg:npm/new@1', 'pkg:npm/existing@2', 'pkg:cargo/new@1'].map(purl => ({
		executionId: 'run',
		aliases: [],
		purl,
		registryToken: true,
	})));
});

test('explicit registry mappings take precedence and keep arbitrary aliases', async () => {
	const runner = {
		executionId: 'run',
		credentials: { NPM_TOKEN: 'custom-npm', CARGO_REGISTRY_TOKEN: 'custom-crate', EXTRA: 'other' },
		call(_path: string, body: unknown) {
			expect(body).toEqual({ executionId: 'run', aliases: ['custom-crate', 'other'] });
			return Effect.succeed({ 'custom-crate': 'permanent', other: 'value' });
		},
	};
	expect(await Effect.runPromise(publicationEnvironment(runner, { manager: 'cargo', purl: 'pkg:cargo/core@2' })))
		.toEqual({ CARGO_REGISTRY_TOKEN: 'permanent', EXTRA: 'value' });
});

test('job authentication skips registry lookups and still applies explicit mappings per registry', async () => {
	const requests: unknown[] = [];
	const runner = {
		executionId: 'run',
		registryAuth: 'job' as const,
		credentials: { CARGO_REGISTRY_TOKEN: 'custom-crate' },
		call(_path: string, body: unknown) {
			requests.push(body);
			return Effect.succeed({ 'custom-crate': 'explicit' });
		},
	};
	const ambient = { NODE_AUTH_TOKEN: 'job-npm', CARGO_REGISTRY_TOKEN: 'job-cargo' };
	const publish = async (manager: 'npm' | 'cargo') => {
		const env = await Effect.runPromise(publicationEnvironment(runner, { manager, purl: `pkg:${manager}/core@2` }));
		return commandEnvironment([manager, 'publish'], ambient, env);
	};
	expect(await publish('npm')).toEqual({ NODE_AUTH_TOKEN: 'job-npm' });
	expect(await publish('cargo')).toEqual({ CARGO_REGISTRY_TOKEN: 'explicit' });
	expect(requests).toEqual([{ executionId: 'run', aliases: ['custom-crate'] }]);
});

test.each(['automatic', 'explicit'])('malformed %s credentials never appear in diagnostics', async mode => {
	const credentials: Record<string, string> = mode === 'explicit' ? { NPM_TOKEN: 'token' } : {};
	const result = await Effect.runPromise(Effect.result(publicationEnvironment(
		{ executionId: 'run', credentials, call: () => Effect.succeed({ token: { value: 'private' } }) },
		{ manager: 'npm', purl: 'pkg:npm/core@2' },
	)));
	expect(result._tag === 'Failure' && result.failure.message).toBe('Beepboop returned an invalid credentials response');
});

test('failed bootstrap checks abort publication without requesting an alias', async () => {
	const requests: unknown[] = [];
	const result = await Effect.runPromise(
		Effect.result(publicationEnvironment(
			{
				executionId: 'run',
				credentials: {},
				call(_path, body) {
					requests.push(body);
					return Effect.fail('registry unavailable');
				},
			},
			{ manager: 'npm', purl: 'pkg:npm/new@1' },
		)),
	);
	expect(result._tag === 'Failure' && result.failure).toBe('registry unavailable');
	expect(requests).toEqual([{ executionId: 'run', aliases: [], purl: 'pkg:npm/new@1', registryToken: true }]);
});

test('Cargo trusted publisher credentials are confined to cargo publish and bootstrap takes precedence', () => {
	const inherited = { PATH: '/bin', CARGO_REGISTRY_TOKEN: 'trusted', NODE_AUTH_TOKEN: 'npm' };
	expect(commandEnvironment(['cargo', 'package'], inherited)).toEqual({ PATH: '/bin' });
	expect(commandEnvironment(['cargo', 'publish'], inherited)).toEqual({
		PATH: '/bin',
		CARGO_REGISTRY_TOKEN: 'trusted',
	});
	expect(commandEnvironment(['cargo', 'publish'], inherited, { CARGO_REGISTRY_TOKEN: 'first' }))
		.toEqual({ PATH: '/bin', CARGO_REGISTRY_TOKEN: 'first' });
	expect(commandEnvironment(['npm', 'publish'], inherited)).toEqual({ PATH: '/bin', NODE_AUTH_TOKEN: 'npm' });
});

test('the nuget.org key goes only to dotnet nuget push, as an option', () => {
	const inherited = { PATH: '/bin', NUGET_API_KEY: 'login' };
	const push = ['dotnet', 'nuget', 'push', 'Acme.1.0.0.nupkg'];
	expect(commandEnvironment(['dotnet', 'pack'], inherited)).toEqual({ PATH: '/bin' });
	expect(commandArguments(push, commandEnvironment(push, inherited))).toEqual([...push, '--api-key', 'login']);
	expect(commandArguments(['npm', 'publish'], inherited)).toEqual(['npm', 'publish']);
});
