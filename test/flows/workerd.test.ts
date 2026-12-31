import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { Effect } from 'effect';
import { digestText } from '@/domain/compact-edit.ts';
import { capture } from '@/tooling/runtime.ts';

test('Beepboop verifies artifacts, resolves action refs, translates RPC errors and cancels registration in Workerd', async () => {
	const built = await Bun.build({
		entrypoints: [join(import.meta.dir, '../fixtures/workerd/worker.ts')],
		target: 'browser',
		conditions: ['workerd'],
		external: ['cloudflare:workers', 'node:*', '*.wasm'],
	});
	if (!built.success) throw new AggregateError(built.logs, 'Workerd bundle failed');
	const output = built.outputs[0];
	if (!output) throw new Error('Worker fixture bundle was not emitted');
	const stdout = await Effect.runPromise(
		capture(['node', '--experimental-strip-types', join(import.meta.dir, '../fixtures/workerd/runtime.ts')], {
			stdin: await output.text(),
		}).pipe(Effect.timeout('30 seconds')),
	);
	const responses: unknown = JSON.parse(stdout);
	const internalError = {
		error: expect.stringMatching(/^Internal error /),
		problem: { code: 'internal', incident: expect.any(String) },
	};
	expect(responses).toEqual([
		{ kind: 'action-ref', status: 200, body: 'actions/checkout@v7' },
		{ kind: 'archive', status: 200, body: 'archive-1.0.0.crate' },
		{ kind: 'redirect', status: 200, body: 'redirect-1.0.0.crate' },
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
		{ kind: 'defect', status: 500, body: internalError },
		{ kind: 'malformed', status: 500, body: internalError },
		{
			kind: 'registration',
			status: 200,
			body: { interrupted: true, state: 'dispatching', runId: null, unchanged: true },
		},
		{
			kind: 'r2',
			status: 200,
			body: { oid: digestText('π'.repeat(600_000)), unchanged: true, afterDelete: ['retirement-fixture/b'] },
		},
	]);
	expect(stdout).not.toContain('server-only');
});
