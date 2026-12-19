import { mock } from 'bun:test';
import { join } from 'node:path';
import { transform } from '@astrojs/compiler-rs';
import * as workers from '@root/test/support/cloudflare-workers.ts';
import type { BunPlugin } from 'bun';
import { plugin } from 'bun';

const runtime = join(import.meta.dir, 'astro-runtime.ts');

const astroPlugin: BunPlugin = {
	name: 'astro components',
	setup(build) {
		build.onLoad({ filter: /\.astro$/ }, async args => {
			const result = transform(await Bun.file(args.path).text(), {
				filename: args.path,
				internalURL: runtime,
				resultScopedSlot: true,
			});
			const error = result.diagnostics.find(diagnostic => diagnostic.severity === 'error');
			if (error) throw new Error(`${args.path}: ${error.text}`);
			return { contents: result.code, loader: 'ts' };
		});
		build.onLoad({ filter: /\.(png|svg|ico)$/ }, args => ({
			contents: `export default ${
				JSON.stringify({ src: `/_astro/${args.path.split('/').at(-1)}`, width: 36, height: 36, format: 'png' })
			};`,
			loader: 'js',
		}));
		build.onLoad({ filter: /\.css$/ }, () => ({ contents: '', loader: 'js' }));
	},
};

export function installAstroRuntime(): void {
	mock.module('cloudflare:workers', () => workers);
	mock.module('astro:middleware', () => ({ defineMiddleware: <T>(handler: T) => handler }));
	plugin(astroPlugin);
}
