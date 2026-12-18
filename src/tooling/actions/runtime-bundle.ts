import { mkdir } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import { Effect } from 'effect';
import type { ToolFailure } from '@/tooling/runtime.ts';
import { attemptPromise, refuse } from '@/tooling/runtime.ts';

const root = resolve(import.meta.dir, '../../..');
export const entrypoints = [
	'client',
	'generate-homebrew',
	'generate-scoop',
	'generate-winget',
	'prepare',
	'publish',
	'pull-request',
	'refs',
	'upload-release-assets',
] as const;

export function runtimeEnvironment(home: string) {
	const { PATH, HTTPS_PROXY, NODE_EXTRA_CA_CERTS, BUN_INSTALL_CACHE_DIR } = process.env;
	return { HOME: home, PATH, HTTPS_PROXY, NODE_EXTRA_CA_CERTS, BUN_INSTALL_CACHE_DIR };
}

export function bundleRuntime(output: string): Effect.Effect<void, ToolFailure> {
	return Effect.gen(function*() {
		yield* attemptPromise(() => mkdir(output, { recursive: true }));
		const result = yield* attemptPromise(() => Bun.build({
			entrypoints: entrypoints.map(entry => join(root, 'packages/actions/src', `${entry}.ts`)),
			target: 'bun',
			format: 'esm',
			sourcemap: 'linked',
			naming: '[name].ts',
			tsconfig: join(root, 'tsconfig.json'),
			external: ['@kjanat/re2-wasm'],
		}));
		if (!result.success || result.outputs.length !== entrypoints.length * 2) {
			return yield* refuse(`Bundling action runtimes failed: ${result.logs.join('\n')}`);
		}
		for (const artifact of result.outputs) {
			yield* attemptPromise(async () => {
				const destination = join(output, basename(artifact.path));
				if (artifact.kind === 'sourcemap') {
					// Bun emits sources relative to the build cwd. The runner loads maps from actions/runtime.
					const map: { sources: string[] } = await artifact.json();
					map.sources = map.sources.map(source => relative(join(root, 'actions/runtime'), resolve(source)));
					return Bun.write(destination, JSON.stringify(map));
				}
				return Bun.write(destination, artifact);
			});
		}
	});
}
