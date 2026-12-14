import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Effect } from 'effect';
import { convertV4MiniflareOptions, Miniflare } from 'miniflare';

// A dry run packages the Worker without evaluating its module graph in workerd.
const startWorker = Effect.sync(() => {
	const output = '.cloudflare/output/v1/workers/default';
	const { compatibilityDate, compatibilityFlags, manifest } = JSON.parse(
		readFileSync(join(output, 'worker.config.json'), 'utf8'),
	);
	const modulesRoot = join(output, 'bundle');
	return new Miniflare(convertV4MiniflareOptions({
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
});

const checkWorker = Effect.gen(function* () {
	const runtime = yield* Effect.acquireRelease(startWorker, worker => Effect.promise(() => worker.dispose()));
	yield* Effect.promise(() => runtime.ready);
});

await Effect.runPromise(Effect.scoped(checkWorker));
