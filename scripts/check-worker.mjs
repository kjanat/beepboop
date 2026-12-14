import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

// A dry run packages the Worker without evaluating its module graph in workerd.
const output = '.cloudflare/output/v1/workers/default';
const { compatibilityDate, compatibilityFlags, manifest } = JSON.parse(
	readFileSync(join(output, 'worker.config.json'), 'utf8'),
);
const modulesRoot = join(output, 'bundle');
const runtime = new Miniflare(convertV4MiniflareOptions({
	cf: false,
	compatibilityDate,
	compatibilityFlags,
	modulesRoot,
	modules: [
		{ type: 'ESModule', path: join(modulesRoot, manifest.mainModule) },
		...readdirSync(modulesRoot, { recursive: true })
			.filter(path => path !== manifest.mainModule && /\.(mjs|wasm)$/.test(path))
			.map(path => ({ type: path.endsWith('.wasm') ? 'CompiledWasm' : 'ESModule', path: join(modulesRoot, path) })),
	],
}));
try {
	await runtime.ready;
} finally {
	await runtime.dispose();
}
