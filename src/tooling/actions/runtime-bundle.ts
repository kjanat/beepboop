import { mkdir } from 'node:fs/promises';
import { basename, join, relative, resolve } from 'node:path';
import type { BunPlugin } from 'bun';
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

// Embed RE2 so Actions run with bun --no-install and an empty cache.
const embeddedRe2: BunPlugin = {
	name: 'embedded-re2',
	setup(build) {
		build.onResolve({ filter: /^@kjanat\/re2-wasm$/ }, () => ({ path: 're2', namespace: 'embedded-re2' }));
		build.onLoad({ filter: /^re2$/, namespace: 'embedded-re2' }, async () => {
			const module = Bun.resolveSync('@kjanat/re2-wasm/module', root);
			const wasm = await Bun.file(new URL(import.meta.resolve('@kjanat/re2-wasm/re2.wasm'))).bytes();
			return {
				loader: 'js',
				contents: `
import { initializeRE2 } from ${JSON.stringify(module)};
const bytes = Buffer.from('${wasm.toBase64()}', 'base64');
export const RE2 = await initializeRE2(await WebAssembly.compile(bytes));
`,
			};
		});
	},
};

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
			plugins: [embeddedRe2],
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
