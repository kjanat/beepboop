import { expect, test } from 'bun:test';
import { Effect, Result } from 'effect';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { npmManager } from '@/publication/registries/npm.ts';
import type { NpmPublicationTarget } from '@/publication/registries/npm-publication.ts';
import { planNpmPublication, verifyNpmPublication } from '@/publication/registries/npm-publication.ts';

const target: NpmPublicationTarget = {
	name: '@octo/widget',
	version: '1.2.3',
	digest: 'sha512-tested',
	distTag: 'latest',
	allowNewer: false,
};
function entry(version = target.version, digest = target.digest) {
	return { name: target.name, version, dist: { integrity: digest } };
}
function registry(
	versions: Record<string, unknown> = {},
	tags: Record<string, string> = {},
): Fetcher {
	return async () => Response.json({
		name: target.name,
		versions,
		'dist-tags': tags,
	});
}
const published = { [target.version]: entry() };

test('a registry 404 requires explicit bootstrap opt-in', async () => {
	let requests = 0, cancellations = 0;
	const request: Fetcher = async (url, init) => {
		requests++;
		expect(String(url)).toBe('https://registry.npmjs.org/%40octo%2Fwidget');
		const headers = new Headers(init?.headers);
		expect(headers.get('accept')).toBe('application/vnd.npm.install-v1+json');
		expect(headers.get('authorization')).toBeNull();
		return new Response(
			new ReadableStream<Uint8Array>({
				cancel: () => {
					cancellations++;
				},
			}),
			{ status: 404 },
		);
	};
	await expect(Effect.runPromise(planNpmPublication(target, request))).rejects.toThrow(
		'Check the package name and visibility',
	);
	expect(await Effect.runPromise(planNpmPublication({ ...target, bootstrap: true }, request))).toEqual({
		published: false,
		bootstrap: true,
		distTag: 'latest',
	});
	expect(requests).toBe(2);
	expect(cancellations).toBe(2);
	await expect(Effect.runPromise(verifyNpmPublication(target, request))).rejects.toThrow('is not published');
});

test('npm registry transport, HTTP and response failures do not imply absence', async () => {
	for (const status of [401, 403, 429, 500, 503]) {
		await expect(Effect.runPromise(planNpmPublication(target, async () => new Response(null, { status }))))
			.rejects.toThrow(`HTTP ${status}`);
	}
	for (const request of [
		async () => new Response('not json'),
		async () => Response.json({ error: 'invalid metadata' }),
		async () => Response.json({ name: 'other', versions: {}, 'dist-tags': {} }),
	]) {
		await expect(Effect.runPromise(planNpmPublication(target, request))).rejects.toThrow('npm registry');
	}
	const cause = new Error('network unavailable');
	const result = await Effect.runPromise(Effect.result(planNpmPublication(target, async () => {
		throw cause;
	})));
	expect(Result.isFailure(result) && result.failure.cause).toBe(cause);
	expect(Result.isFailure(result) && result.failure.message).toContain(cause.message);
});

test('npm HTTP errors preserve bounded registry diagnostics with secrets removed', async () => {
	const response = await Effect.runPromise(Effect.result(planNpmPublication(target, async () =>
		new Response(
			'Rate limit exceeded. npm_secret https://registry.npmjs.org/help?token=secret ' + 'x'.repeat(2048) + 'end marker',
			{ status: 429 },
		))));
	if (!Result.isFailure(response)) throw new Error('Expected npm lookup to fail');
	expect(response.failure.message).toContain('HTTP 429');
	expect(response.failure.message).toContain('Rate limit exceeded.');
	expect(response.failure.message).toContain('https://registry.npmjs.org/help');
	expect(response.failure.message).not.toMatch(/secret|end marker/);
});

test('an unpublished version of an existing package uses its requested channel', async () => {
	const request = registry({ '1.2.2': entry('1.2.2') }, { latest: '1.2.2' });
	expect(await Effect.runPromise(planNpmPublication(target, request))).toEqual({
		published: false,
		bootstrap: false,
		distTag: 'latest',
	});
});

test('backfill requires a separate channel and refuses to downgrade either channel', async () => {
	const versions = { '1.2.4': entry('1.2.4') };
	const request = registry(versions, { latest: '1.2.4' });
	await expect(Effect.runPromise(planNpmPublication(target, request))).rejects.toThrow('select a backfill dist-tag');
	await expect(Effect.runPromise(planNpmPublication({ ...target, backfillTag: 'latest' }, request)))
		.rejects.toThrow('must differ');
	const backfill = { ...target, backfillTag: 'backfill' };
	expect(await Effect.runPromise(planNpmPublication(backfill, request))).toEqual({
		published: false,
		bootstrap: false,
		distTag: 'backfill',
	});
	await expect(Effect.runPromise(planNpmPublication(
		backfill,
		registry(versions, {
			latest: '1.2.4',
			backfill: '1.2.4',
		}),
	))).rejects.toThrow('npm backfill dist-tag backfill points to newer version');
});

test('an existing immutable version requires matching bytes and the requested exact tag', async () => {
	const request = registry(published, { latest: target.version });
	expect(await Effect.runPromise(planNpmPublication(target, request))).toEqual({
		published: true,
		bootstrap: false,
		distTag: 'latest',
	});
	await Effect.runPromise(verifyNpmPublication(target, request));
	for (const wrong of [
		entry(target.version, 'sha512-other'),
		{ ...entry(), name: 'other' },
		{ ...entry(), version: '1.2.4' },
	]) {
		const conflict = registry({ [target.version]: wrong }, { latest: '1.2.4' });
		const allowNewer = { ...target, allowNewer: true };
		await expect(Effect.runPromise(planNpmPublication(allowNewer, conflict))).rejects.toThrow(
			'publish a new release version',
		);
		await expect(Effect.runPromise(verifyNpmPublication(allowNewer, conflict))).rejects.toThrow(
			'publish a new release version',
		);
	}
	await expect(
		Effect.runPromise(
			planNpmPublication(
				target,
				registry({ [target.version]: { ...entry(), stub: true } }, { latest: target.version }),
			),
		),
	).rejects.toThrow('staged placeholder');
	await expect(
		Effect.runPromise(
			verifyNpmPublication(
				target,
				registry({ [target.version]: { name: target.name, version: target.version } }, { latest: target.version }),
			),
		),
	).rejects.toThrow('npm registry');
});

test('missing or rolled-back dist-tags fail independently of matching integrity', async () => {
	const missingOrOlder: Record<string, string>[] = [{}, { latest: '1.2.2' }];
	for (const tags of [...missingOrOlder, { latest: '1.2.4' }]) {
		const request = registry(published, tags);
		await expect(Effect.runPromise(planNpmPublication(target, request))).rejects.toThrow(
			'npm dist-tag latest points to',
		);
		await expect(Effect.runPromise(verifyNpmPublication(target, request))).rejects.toThrow(
			'npm dist-tag latest points to',
		);
	}
	for (const tags of missingOrOlder) {
		await expect(Effect.runPromise(verifyNpmPublication({ ...target, allowNewer: true }, registry(published, tags))))
			.rejects.toThrow('npm dist-tag latest points to');
	}
	await expect(Effect.runPromise(planNpmPublication(target, registry({}, { latest: 'invalid' }))))
		.rejects.toThrow('invalid version');
});

test('newer installation channels are accepted only by explicit opt-in and SemVer precedence', async () => {
	const advanced = { ...target, version: '1.2.3-rc.2', distTag: 'next', allowNewer: true };
	const request = registry({ [advanced.version]: entry(advanced.version) }, { next: '1.2.3-rc.10' });
	await Effect.runPromise(verifyNpmPublication(advanced, request));
	expect((await Effect.runPromise(planNpmPublication(advanced, request))).published).toBe(true);
	await expect(Effect.runPromise(verifyNpmPublication({ ...advanced, allowNewer: false }, request)))
		.rejects.toThrow('points to 1.2.3-rc.10');
});

test('rerunning an explicit backfill verifies its chosen tag without downgrading the requested channel', async () => {
	const request = registry(published, { latest: '1.2.4', backfill: target.version });
	for (const allowNewer of [false, true]) {
		expect(await Effect.runPromise(planNpmPublication({ ...target, allowNewer, backfillTag: 'backfill' }, request)))
			.toEqual({
				published: true,
				bootstrap: false,
				distTag: 'backfill',
			});
	}
	await Effect.runPromise(verifyNpmPublication({ ...target, distTag: 'backfill' }, request));
	const moved = registry(published, { latest: '1.2.4', backfill: '1.2.4' });
	await expect(Effect.runPromise(planNpmPublication({ ...target, backfillTag: 'backfill' }, moved)))
		.rejects.toThrow('npm dist-tag backfill points to 1.2.4');
	expect(await Effect.runPromise(planNpmPublication({ ...target, allowNewer: true, backfillTag: 'backfill' }, moved)))
		.toEqual({ published: true, bootstrap: false, distTag: 'latest' });
});

test('managed release ledger still requires an exact channel and rejects conflicting bytes', async () => {
	const verify = npmManager.verifyPublication;
	if (!verify) throw new Error('Missing npm verifier');
	for (
		const [digest, tag, status] of [
			[target.digest, target.version, 'Published'],
			[target.digest, '1.2.4', 'Pending'],
			['sha512-other', target.version, 'Rejected'],
		] as const
	) {
		let requests = 0;
		const outcome = await Effect.runPromise(verify(
			{
				id: target.name,
				manager: 'npm',
				name: target.name,
				version: target.version,
				digest: target.digest,
				distTag: target.distTag,
				required: true,
				outcome: 'pending',
			},
			async () =>
				++requests === 1
					? Response.json(entry(target.version, digest))
					: Response.json({ latest: tag }),
		));
		expect(outcome._tag).toBe(status);
	}
});
