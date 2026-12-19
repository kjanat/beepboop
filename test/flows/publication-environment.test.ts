import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import { publishRunnerPaths } from '@/domain/publication-ledger-protocol.ts';
import { commandEnvironment, publicationEnvironment } from '@/publication/runner/publish.ts';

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
