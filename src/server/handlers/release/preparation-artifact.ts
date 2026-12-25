import { Clock, Effect } from 'effect';
import { verifyReplay } from '@/automation/preparation-artifacts.ts';
import type { AutomationService } from '@/automation/service.ts';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import { isLockfile } from '@/domain/catalog.ts';
import { digestText, maxVersionFileBytes } from '@/domain/compact-edit.ts';
import { artifactRefSchema } from '@/domain/edit-splice.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { decodeRequest, forbidden, precondition } from '@/domain/problems/domain-error.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';
import { enrolledWorkflow, identify } from '@/server/handlers/kit.ts';
import { boundExecution } from '@/server/handlers/release/workflow.ts';

const query = mutableStruct({
	executionId: executionIdentifier,
	path: textSchema,
	digest: artifactRefSchema.fields.digest,
});

// Binary bodies bypass the JSON parser, never workflow authentication or run binding.
export const preparationArtifact = Effect.fnUntraced(function*(request: Request, service: AutomationService) {
	const context = { request, service, env: service.env, startedAt: yield* Clock.currentTimeMillis };
	const identity = yield* identify(context);
	const enrolled = yield* enrolledWorkflow({ ...context, identity });
	const { executionId, path, digest } = yield* decodeRequest(
		query,
		Object.fromEntries(new URL(request.url).searchParams),
	);
	const execution = yield* boundExecution(enrolled, executionId);
	const preparation = execution.preparation;
	if (
		execution.operation !== prepareOperation || preparation?._tag !== 'Delegated'
		|| execution.state !== 'running' || execution.releaseCancelledBy
	) return yield* forbidden('Expected a running delegated preparation');
	const store = service.artifacts(execution.repositoryId, execution.id);
	const planned = preparation.plan.edits.find(edit => edit.path === path);
	if (request.method === 'GET') {
		const ref = planned?.splice?.artifact;
		if (!ref || ref.digest !== digest) return yield* forbidden('No matching planned artifact');
		return new Response(yield* store.open(ref), {
			headers: { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'private, no-store' },
		});
	}
	if (planned || !isLockfile(path)) return yield* forbidden('Only lockfiles selected for regeneration can be uploaded');
	let allowed = preparation.plan.lockfiles;
	if (!allowed) {
		const source = yield* service.gateway.snapshotSource(
			execution.repository,
			execution.repositoryId,
			execution.sourceSha,
		);
		allowed = Object.keys((yield* buildSnapshot(source, preparation.plan.edits.map(edit => edit.path))).files);
	}
	if (!allowed.includes(path)) {
		return yield* forbidden('Only lockfiles selected for regeneration can be uploaded');
	}
	const length = request.headers.get('content-length');
	const size = Number(length);
	if (
		length !== String(size) || !Number.isSafeInteger(size) || size <= 0 || size > maxVersionFileBytes || !request.body
	) {
		return yield* precondition('Expected a nonempty preparation artifact of at most 4 MiB with Content-Length');
	}
	const artifact = { digest, size };
	if (preparation.edits) {
		const saved = preparation.edits.find(edit => edit.path === path);
		if (!saved) return yield* precondition('Missing saved lockfile');
		const splice = saved.splice;
		const ref = splice?.artifact;
		// Before publication, restore only the exact referenced whole-file object.
		// Inline edits and partial inserts never admit a new object on binary replay.
		const restored = !preparation.result && splice && ref && splice.offset === 0 && splice.remove === splice.size
			&& ref.digest === artifact.digest && ref.size === artifact.size
			&& (yield* store.restoreMissing(request.body, ref));
		if (!restored) yield* verifyReplay(request.body, artifact, splice?.afterOid ?? digestText(saved.after));
	} else {
		yield* service.coordinators.reserveUploads(execution.repositoryId, execution.id, identity, [{ path, artifact }]);
		yield* store.upload(request.body, artifact);
	}
	return Response.json({ artifact });
});
