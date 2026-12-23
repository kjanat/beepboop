import { expect, test } from 'bun:test';
import { plyError } from 'ply';
import { packFailure } from '@/github/pack-failure.ts';

test('a failed pack stream retains its cause chain and context without retaining credentials', () => {
	const token = 'ghs_testInstallationToken';
	const basic = btoa(`x-access-token:${token}`);
	const stream = Object.assign(new Error(`disconnect ${basic}`, { cause: `socket reset ${token}` }), {
		code: 'ECONNRESET',
		headers: { authorization: 'private-header' },
	});
	const failure = packFailure(
		plyError('internal', 'pushPack: the pack stream failed; it was not sent whole', {
			what: 'push pack',
			got: 1024,
			cause: stream,
		}),
		token,
	);

	expect(failure.problem.code).toBe('upstream');
	expect(failure.message).toContain('ECONNRESET: disconnect [redacted]: socket reset [redacted]');
	expect(failure.cause).toMatchObject({
		code: 'internal',
		what: 'push pack',
		got: 1024,
		cause: { code: 'ECONNRESET', message: 'disconnect [redacted]', cause: { message: 'socket reset [redacted]' } },
	});
	const serialized = JSON.stringify([failure.message, failure.problem, failure.cause]);
	for (const secret of [token, basic, 'private-header']) expect(serialized).not.toContain(secret);
});

test('pack preconditions preserve limits, scrub context and terminate cyclic causes', () => {
	const token = 'ghs_hidden';
	const error: Error = plyError('limit_exceeded', `pack too large: ${token}`, {
		what: 'object size',
		got: 4096,
		max: 2048,
		path: `src/${token}/parser.c`,
	});
	error.cause = error;
	const failure = packFailure(error, token);

	expect(failure.problem).toMatchObject({ code: 'precondition', diagnostics: [{ message: failure.message }] });
	expect(failure.cause).toMatchObject({ what: 'object size', got: 4096, max: 2048, path: 'src/[redacted]/parser.c' });
	expect(JSON.stringify([failure.message, failure.problem, failure.cause])).not.toContain(token);
});
