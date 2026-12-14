import cloudflare from '@astrojs/cloudflare';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'astro/config';

export default defineConfig({
	output: 'server',
	compressHTML: true,
	devToolbar: { enabled: false },
	session: false,
	server: { host: 'localhost', port: 4321 },
	vite: {
		server: { strictPort: true },
		resolve: {
			alias: [{
				find: /^@kjanat\/re2-wasm$/,
				replacement: fileURLToPath(new URL('./src/server/re2-worker.ts', import.meta.url)),
			}],
		},
		environments: {
			ssr: {
				// Run SimpleWebAuthn's Reflect polyfill before its X.509 dependency.
				build: { rolldownOptions: { output: { strictExecutionOrder: true } } },
			},
		},
	},
	adapter: cloudflare({ imageService: 'passthrough', persistState: { path: '.wrangler/state' } }),
});
