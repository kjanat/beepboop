import { dirname, join, relative, resolve } from 'node:path';
import type { Effect } from 'effect';
import { build } from 'tsdown';
import type { ToolFailure } from '@/tooling/runtime.ts';
import { attemptPromise } from '@/tooling/runtime.ts';

const root = resolve(import.meta.dir, '../../..');
export const entrypoints = [
	'changelog-notes',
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
	return attemptPromise(async () => {
		await build({
			cwd: root,
			entry: Object.fromEntries(entrypoints.map(name => [name, `packages/actions/src/${name}.ts`])),
			outDir: output,
			tsconfig: join(root, 'tsconfig.json'),
			platform: 'node',
			format: 'esm',
			sourcemap: true,
			dts: false,
			clean: false,
			logLevel: 'silent',
			outExtensions: () => ({ js: '.ts' }),
			deps: { alwaysBundle: [/.*/], neverBundle: ['@kjanat/re2-wasm', /^bun:/], onlyBundle: false },
			outputOptions: {
				banner: '// @bun',
				chunkFileNames: 'shared/[name]-[hash].js',
				sourcemapPathTransform: (source, map) => {
					const directory = dirname(map);
					return relative(join(root, 'actions/runtime', relative(output, directory)), resolve(directory, source));
				},
			},
		});
	});
}
