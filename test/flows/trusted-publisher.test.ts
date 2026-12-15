import { expect, test } from 'bun:test';
import { Effect } from 'effect';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { trustedPublisherRun, unpublishedPackage } from '@/publication/registries/trusted-publisher.ts';

const repository = 'owner/repo';
const workflow = 'release.yml';
const github = `https://github.com/${repository}`;
const slsa = 'https://slsa.dev/provenance/v1';
const npm = { manager: 'npm', name: '@owner/widget', version: '1.2.3' };
const cargo = { manager: 'cargo', name: 'widget', version: '1.2.3' };
const integrity = `sha512-${btoa('a'.repeat(64))}`;
const npmEntry = {
	name: npm.name,
	version: npm.version,
	dist: { integrity },
	_npmUser: { trustedPublisher: { id: 'github' } },
};
function attestations(path = '.github/workflows/release.yml', run = 123) {
	const payload = btoa(JSON.stringify({
		predicateType: slsa,
		subject: [{ name: 'pkg:npm/%40owner/widget@1.2.3', digest: { sha512: '61'.repeat(64) } }],
		predicate: {
			buildDefinition: { externalParameters: { workflow: { repository: github, path } } },
			runDetails: { metadata: { invocationId: `${github}/actions/runs/${run}/attempts/2` } },
		},
	}));
	return { attestations: [{ predicateType: slsa, bundle: { dsseEnvelope: { payload } } }] };
}
function checkNpm(entry: unknown, evidence: unknown) {
	const request: Fetcher = async url => {
		if (url === 'https://registry.npmjs.org/%40owner%2Fwidget/1.2.3') return Response.json(entry);
		if (url === 'https://registry.npmjs.org/-/npm/v1/attestations/%40owner%2Fwidget@1.2.3') {
			return Response.json(evidence);
		}
		return new Response(null, { status: 404 });
	};
	return Effect.runPromise(trustedPublisherRun(npm, repository, workflow, request));
}

test('npm requires both registry trusted publishing and provenance tied to this workflow, run and tarball', async () => {
	expect(await checkNpm(npmEntry, attestations())).toBe(123);
	expect(await checkNpm({ ...npmEntry, _npmUser: {} }, attestations())).toBeUndefined();
	expect(await checkNpm({ ...npmEntry, version: '1.2.4' }, attestations())).toBeUndefined();
	expect(await checkNpm({ ...npmEntry, dist: { integrity: 'sha512-other' } }, attestations())).toBeUndefined();
	expect(await checkNpm(npmEntry, attestations('.github/workflows/other.yml'))).toBeUndefined();
	expect(await checkNpm(npmEntry, attestations(undefined, 1234))).toBe(1234);
	expect(await checkNpm(npmEntry, { attestations: [] })).toBeUndefined();
});

test('crates.io requires an unyanked matching version published by the same repository and run', async () => {
	const entry = {
		crate: cargo.name,
		num: cargo.version,
		checksum: 'abcd',
		yanked: false,
		trustpub_data: { provider: 'github', repository, run_id: '123' },
	};
	const check = (version: unknown) =>
		Effect.runPromise(trustedPublisherRun(cargo, repository, workflow, async () => Response.json({ version })));
	expect(await check(entry)).toBe(123);
	expect(await check({ ...entry, yanked: true })).toBeUndefined();
	expect(await check({ ...entry, num: '1.2.4' })).toBeUndefined();
	expect(await check({ ...entry, trustpub_data: null })).toBeUndefined();
	expect(await check({ ...entry, trustpub_data: { ...entry.trustpub_data, run_id: '124' } })).toBe(124);
	expect(await check({ ...entry, trustpub_data: { ...entry.trustpub_data, repository: 'another/repo' } }))
		.toBeUndefined();
});

test('only a package-level 404 establishes absence and never proves trusted publishing', async () => {
	for (const manager of ['npm', 'cargo'] as const) {
		const publication = manager === 'npm' ? npm : cargo;
		const url = manager === 'npm'
			? 'https://registry.npmjs.org/%40owner%2Fwidget'
			: 'https://crates.io/api/v1/crates/widget';
		for (const status of [200, 302, 401, 403, 404, 429, 503]) {
			const request: Fetcher = async input => new Response(null, { status: input === url ? status : 404 });
			expect(await Effect.runPromise(unpublishedPackage(manager, publication.name, request))).toBe(status === 404);
			expect(await Effect.runPromise(trustedPublisherRun(publication, repository, workflow, request))).toBeUndefined();
		}
		const offline: Fetcher = () => Promise.reject(new Error('offline'));
		expect(await Effect.runPromise(unpublishedPackage(manager, publication.name, offline))).toBe(false);
		expect(await Effect.runPromise(trustedPublisherRun(publication, repository, workflow, offline))).toBeUndefined();
	}
});
