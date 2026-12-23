import { readFileSync } from 'node:fs';
import { generateKeyPair } from 'micro509/keys';
import { convertV4MiniflareOptions, Log, LogLevel, Miniflare, Response } from 'miniflare';
import cloudflare from '../../../cloudflare.config.ts';

const repository = 'https://github.com/actions/checkout.git';
const advertisement = 'https://redirect-target.test/info/refs?service=git-upload-pack';
const appKey = await generateKeyPair({ kind: 'rsa' });

const runtime = new Miniflare(convertV4MiniflareOptions({
	cf: false,
	log: new Log(LogLevel.NONE),
	modules: [
		{ type: 'ESModule', path: 'worker.mjs', contents: readFileSync(0, 'utf8') },
		{
			type: 'CompiledWasm',
			path: 're2.wasm',
			contents: readFileSync(new URL(import.meta.resolve('@kjanat/re2-wasm/re2.wasm'))),
		},
		{
			type: 'CompiledWasm',
			path: 'wasm/git_remote_refs_wasm_bg.wasm',
			contents: readFileSync(new URL(import.meta.resolve('git-remote-refs/wasm'))),
		},
	],
	compatibilityDate: cloudflare.worker.compatibilityDate,
	compatibilityFlags: cloudflare.worker.compatibilityFlags,
	durableObjects: { PROBE: 'Probe', AUTOMATION: { className: 'RegistrationCoordinator', useSQLite: true } },
	d1Databases: ['DB'],
	r2Buckets: ['PREPARATION_ARTIFACTS'],
	bindings: {
		OWNER_ID: '2',
		GITHUB_APP_ID: '1',
		GITHUB_APP_PRIVATE_KEY: await appKey.exportPkcs8Pem(),
		VAULT_KEYS: JSON.stringify({ v1: Buffer.alloc(32, 7).toString('base64') }),
		VAULT_ACTIVE_KEY: 'v1',
		OPENAUTH_ISSUER: 'https://issuer.test',
	},
	outboundService: async request => {
		const archive = 'https://static.crates.io/crates/archive/archive-1.0.0.crate';
		if (request.url === archive) return new Response('verified archive');
		if (request.url === 'https://static.crates.io/crates/redirect/redirect-1.0.0.crate') {
			return Response.redirect(archive, 302);
		}
		if (request.url === `${repository}/info/refs?service=git-upload-pack`) {
			return Response.redirect(advertisement, 302);
		}
		if (request.url === advertisement) {
			return new Response('000eversion 2\n0013ls-refs=unborn\n0017object-format=sha1\n0000', {
				headers: { 'content-type': 'application/x-git-upload-pack-advertisement' },
			});
		}
		if (request.url === `${repository}/git-upload-pack` && request.method === 'POST') {
			return new Response(`003a${'a'.repeat(40)} refs/tags/v7\n0000`, {
				headers: { 'content-type': 'application/x-git-upload-pack-result' },
			});
		}
		return new Response('Unexpected request', { status: 500 });
	},
}));
try {
	await runtime.ready;
	// Leave time for Miniflare to reap Workerd before the parent terminates Node.
	const signal = AbortSignal.timeout(12_000);
	const responses = await Promise.all(
		['action-ref', 'archive', 'redirect', 'precondition', 'upstream', 'defect', 'malformed', 'registration', 'r2'].map(async kind => {
			const init = kind === 'r2' ? { method: 'PUT', body: 'π'.repeat(600_000) } : {};
			const response = await runtime.dispatchFetch(`https://probe.test/${kind}`, { ...init, signal });
			return { kind, status: response.status, body: await response.json() };
		}),
	);
	process.stdout.write(JSON.stringify(responses));
} finally {
	await runtime.dispose();
}
