import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import type { DownstreamManifest } from '@/domain/destinations.ts';
import type { Package } from '@/domain/inventory.ts';
import { fileSource } from '@/domain/version-tags.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { resolvePublished } from '@/publication/registries/verify.ts';

function pkg(manager: Package['manager'], name: string): Package {
	return {
		manager,
		name,
		manifest: 'manifest',
		versionSource: fileSource('manifest'),
		publication: { kind: 'registry' },
		dependencies: [],
	};
}

const registries: Fetcher = async input => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.host === 'registry.npmjs.org') {
		return Response.json({ 'dist-tags': { latest: '1.2.0' }, versions: { '1.2.0': {} } });
	}
	if (url.host === 'pypi.org') return new Response(null, { status: 500 });
	if (url.host === 'aur.archlinux.org') {
		return Response.json({ type: 'multi', results: [{ Name: 'widget-bin', Version: '1:1.4.0-2' }] });
	}
	if (url.host === 'raw.githubusercontent.com' && url.pathname.endsWith('.rb')) {
		return new Response(null, { status: 500 });
	}
	if (url.host === 'proxy.golang.org') {
		const latest = {
			'/example.com/tool/@latest': 'v1.9.0',
			'/example.com/tool/v2/@latest': 'v2.1.0',
			'/example.com/down/v3/@latest': 'v3.0.0-20261229113644-9695af1ae03f',
			'/example.com/tool/v3/@latest': 'v3.0.0-20261229113644-9695af1ae03f',
		}[url.pathname];
		if (url.pathname === '/example.com/down/v2/@latest') return new Response(null, { status: 503 });
		return latest ? Response.json({ Version: latest }) : new Response(null, { status: 404 });
	}
	return new Response(null, { status: 404 });
};

test('published lookups set the status, the version, every destination and the previous module', async () => {
	const inventory = await Effect.runPromise(resolvePublished({
		packages: [
			pkg('npm', 'widget'),
			pkg('cargo', 'widget-core'),
			pkg('pypi', 'widget-py'),
			pkg('go', 'example.com/tool/v2'),
		],
		workflows: [],
		managers: [],
		diagnostics: [],
		publicationOrder: [],
	}, registries));
	const [npm, cargo, pypi, go] = inventory.packages;
	expect([npm?.publicationStatus, npm?.published, npm?.destinations]).toEqual([
		'published',
		'1.2.0',
		[{ destination: 'npm', state: 'published', version: '1.2.0' }],
	]);
	expect([cargo?.publicationStatus, cargo?.published, cargo?.destinations]).toEqual([
		'missing',
		undefined,
		[{ destination: 'crates-io', state: 'missing' }],
	]);
	expect([pypi?.publicationStatus, pypi?.destinations]).toEqual([
		'failed',
		[{ destination: 'pypi', state: 'failed', reason: 'HTTP 500' }],
	]);
	expect([go?.publicationStatus, go?.published, go?.previousModule]).toEqual([
		'published',
		'2.1.0',
		{ name: 'example.com/tool', version: '1.9.0' },
	]);
	expect(inventory.diagnostics).toEqual([{
		code: 'lookup-failed',
		severity: 'warning',
		subject: { kind: 'package', key: 'pkg:pypi/widget-py' },
		message: 'pypi:widget-py: HTTP 500 from https://pypi.org/pypi/widget-py/json',
	}]);
});

test('a Go module without a release is missing, and continues from the major version before it', async () => {
	const inventory = await Effect.runPromise(resolvePublished({
		packages: [pkg('go', 'example.com/tool/v3')],
		workflows: [],
		managers: [],
		diagnostics: [],
		publicationOrder: [],
	}, registries));
	const [go] = inventory.packages;
	expect([go?.publicationStatus, go?.published, go?.previousModule]).toEqual([
		'missing',
		undefined,
		{ name: 'example.com/tool/v2', version: '2.1.0' },
	]);
	expect(inventory.diagnostics).toEqual([]);
});

test('repository downstream manifests report a published AUR package, a missing Scoop manifest and a failed tap lookup', async () => {
	const aur: DownstreamManifest = { destination: 'aur', name: 'widget-bin', manifest: 'PKGBUILD' };
	const scoop: DownstreamManifest = {
		destination: 'scoop',
		repository: 'octo/bucket',
		directory: 'bucket',
		name: 'widget',
		manifest: '.goreleaser.yaml',
	};
	const tap: DownstreamManifest = {
		destination: 'homebrew',
		kind: 'cask',
		repository: 'octo/homebrew-tap',
		directory: 'Casks',
		name: 'widget',
		manifest: '.goreleaser.yaml',
	};
	const inventory = await Effect.runPromise(resolvePublished({
		packages: [],
		workflows: [],
		managers: [],
		diagnostics: [],
		publicationOrder: [],
		downstreamManifests: [aur, scoop, tap],
	}, registries));
	expect(inventory.destinations).toEqual([
		{ ...aur, state: 'published', version: '1.4.0' },
		{ ...scoop, state: 'missing' },
		{ ...tap, state: 'failed', reason: 'HTTP 500' },
	]);
	expect(inventory.diagnostics).toEqual([{
		code: 'lookup-failed',
		severity: 'warning',
		message: '.goreleaser.yaml: HTTP 500 from https://raw.githubusercontent.com/octo/homebrew-tap/HEAD/Casks/widget.rb',
	}]);
});

test('a failed lookup of the module before it is a failure, and no first release', async () => {
	const inventory = await Effect.runPromise(resolvePublished({
		packages: [pkg('go', 'example.com/down/v3')],
		workflows: [],
		managers: [],
		diagnostics: [],
		publicationOrder: [],
	}, registries));
	expect(inventory.packages[0]?.publicationStatus).toBe('failed');
	expect(inventory.diagnostics).toEqual([{
		code: 'lookup-failed',
		severity: 'warning',
		subject: { kind: 'package', key: 'pkg:golang/example.com/down/v3' },
		message: 'go:example.com/down/v3: HTTP 503 from https://proxy.golang.org/example.com/down/v2/@latest',
	}]);
});
