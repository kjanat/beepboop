import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { Effect } from 'effect';
import { capture } from '@/tooling/runtime.ts';

test('Beepboop resolves action refs, translates RPC errors and cancels registration in Workerd', async () => {
	const built = await Bun.build({
		entrypoints: [join(import.meta.dir, '../fixtures/workerd/worker.ts')],
		target: 'browser',
		conditions: ['workerd'],
		external: ['cloudflare:workers', 'node:*', '*.wasm'],
	});
	expect(built.success).toBe(true);
	const output = built.outputs[0];
	if (!output) throw new Error('Worker fixture bundle was not emitted');
	const stdout = await Effect.runPromise(
		capture(['node', '--experimental-strip-types', join(import.meta.dir, '../fixtures/workerd/runtime.ts')], {
			stdin: await output.text(),
		}).pipe(Effect.timeout('30 seconds')),
	);
	const responses: unknown = JSON.parse(stdout);
	expect(responses).toEqual([
		{ kind: 'action-ref', status: 200, body: 'actions/checkout@v7' },
		{
			kind: 'precondition',
			status: 422,
			body: {
				error: 'The crate needs a license',
				problem: {
					code: 'precondition',
					diagnostics: [
						{ code: 'unclassified-precondition', severity: 'blocking', message: 'The crate needs a license' },
					],
				},
			},
		},
		{
			kind: 'upstream',
			status: 502,
			body: { error: 'Registry lookup failed', problem: { code: 'upstream', service: 'registry', retryable: true } },
		},
		{
			kind: 'defect',
			status: 500,
			body: {
				error: expect.stringMatching(/^Internal error /),
				problem: { code: 'internal', incident: expect.any(String) },
			},
		},
		{
			kind: 'malformed',
			status: 500,
			body: {
				error: expect.stringMatching(/^Internal error /),
				problem: { code: 'internal', incident: expect.any(String) },
			},
		},
		{
			kind: 'registration',
			status: 200,
			body: { interrupted: true, state: 'pending', runId: null, unchanged: true },
		},
	]);
	expect(stdout).not.toContain('server-only');
});
