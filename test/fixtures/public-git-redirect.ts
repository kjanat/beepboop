#!/usr/bin/env node
import { convertV4MiniflareOptions, Miniflare, Response as MiniflareResponse } from 'miniflare';
import cloudflare from '../../cloudflare.config.ts';

const source = 'https://github.com/actions/checkout.git/info/refs?service=git-upload-pack';
const target = 'https://redirect-target.test/info/refs?service=git-upload-pack';
const options = { redirect: process.argv[2] ?? 'follow' };
const runtime = new Miniflare(convertV4MiniflareOptions({
	cf: false,
	compatibilityDate: cloudflare.worker.compatibilityDate,
	compatibilityFlags: cloudflare.worker.compatibilityFlags,
	modules: true,
	script: `export default { fetch: () => fetch(${JSON.stringify(source)}, ${JSON.stringify(options)}) };`,
	outboundService: async request => {
		if (request.url === source) return MiniflareResponse.redirect(target, 302);
		if (request.url === target) return new MiniflareResponse('ok');
		return new MiniflareResponse('Unexpected request', { status: 500 });
	},
}));

try {
	const response = await runtime.dispatchFetch('https://probe.test/');
	const body = await response.text();
	if (!response.ok) throw new Error(body);
	process.stdout.write(body);
} finally {
	await runtime.dispose();
}
