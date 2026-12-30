import { createTransport, pushWithOptions, WORKER_LIMITS, ZERO_OID } from 'ply';
import { refNamespace } from '@/domain/ref-pattern.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';

export interface RefUpdate {
	readonly ref: string;
	readonly expected: string | null;
	readonly oid: string;
}

interface RefPush {
	readonly url: string;
	readonly token: string;
	readonly updates: readonly RefUpdate[];
	readonly signal: AbortSignal;
	readonly fetchImpl: Fetcher;
}

/**
 * Submit the whole frozen batch once, as an atomic push that compares every ref with its expected object. GitHub's
 * `updateRefs` mutation cannot do this: it refuses annotated tag objects. Only the publisher can reconcile an
 * ambiguous result.
 */
export async function pushRefs({ url, token, updates, signal, fetchImpl }: RefPush): Promise<void> {
	const seen = new Set<string>();
	const commands = updates.map(({ ref, expected, oid }) => {
		if (
			!refNamespace(ref) || seen.has(ref) || !shaPattern.test(oid) || oid === ZERO_OID
			|| (expected !== null && (!shaPattern.test(expected) || expected === ZERO_OID))
		) throw new Error(`Invalid release ref update for ${ref}`);
		seen.add(ref);
		return { ref, oldOid: expected ?? ZERO_OID, newOid: oid };
	});
	const [first, ...rest] = commands;
	if (!first) return;
	const transport = createTransport(url, { auth: { token }, signal, fetchImpl, limits: WORKER_LIMITS });
	if (!transport.ok) throw transport.error;
	// The objects are already on GitHub, so the pack is empty.
	const pushed = await pushWithOptions(transport.value, { commands: [first, ...rest], objects: [], atomic: true });
	if (pushed.ok) return;
	const { error } = pushed;
	const refused = 'report' in error && error.report && 'refs' in error.report
		? error.report.refs.filter(({ ok, reason }) => !ok && reason !== 'atomic push failure')
		: [];
	if (!refused.length) throw error;
	const explanation = 'hookOutput' in error ? (error.hookOutput ?? '').trim() : '';
	const reasons = refused.map(({ ref, reason }) => `${ref} refused (${reason})`).join(', ')
		+ (explanation && `: ${explanation}`);
	throw Object.assign(new Error(reasons, { cause: error }), { code: error.code });
}
