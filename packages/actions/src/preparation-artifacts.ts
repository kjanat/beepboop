import { createHash } from 'node:crypto';
import { closeSync, constants, fstatSync, openSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { Effect } from 'effect';
import { lockArtifact, preparationTarget } from '@/actions/preparation-files.ts';
import type { Environment } from '@/actions/protocol.ts';
import {
	ActionFailure,
	attempt,
	attemptAsync,
	fail,
	failureOf,
	modeRoutes,
	required,
	retried,
} from '@/actions/protocol.ts';
import { post } from '@/actions/session.ts';
import type { ResponseOf, Routes } from '@/contract/routes.ts';
import { isLockfile } from '@/domain/catalog.ts';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import { artifactRefSchema } from '@/domain/edit-splice.ts';
import { decode } from '@/domain/parsing/schema-result.ts';
import { scopedResponse } from '@/kernel/http/body.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';

function artifactUrl(origin: URL, executionId: string, path: string, digest: string) {
	const url = new URL('/api/workflow/preparation-artifact', origin);
	url.search = new URLSearchParams({ executionId, path, digest }).toString();
	return url;
}

async function saveInsert(response: Response, target: string, artifact: ArtifactRef, signal: AbortSignal) {
	if (!response.body) throw new Error('Missing preparation artifact body');
	const fd = openSync(target, 'wx', 0o600);
	let verified = false;
	try {
		const hash = createHash('sha256');
		let size = 0;
		await response.body.pipeTo(
			new WritableStream({
				write(bytes) {
					size += bytes.byteLength;
					if (size > artifact.size) throw new Error('Preparation artifact exceeds declared size');
					hash.update(bytes);
					writeFileSync(fd, bytes);
				},
			}),
			{ signal },
		);
		if (size !== artifact.size || hash.digest('hex') !== artifact.digest) {
			throw new Error('Preparation artifact size or SHA-256 mismatch');
		}
		verified = true;
	} finally {
		closeSync(fd);
		if (!verified) rmSync(target, { force: true });
	}
}

export const downloadInserts = Effect.fnUntraced(function*(
	origin: URL,
	token: string,
	begun: ResponseOf<Routes['workflowBegin']>,
	contextFile: string,
) {
	const saved = new Set<string>();
	for (const { path, splice } of begun.plan?.edits ?? []) {
		const artifact = splice?.artifact;
		if (!artifact || saved.has(artifact.digest)) continue;
		const response = yield* scopedResponse(post(artifactUrl(origin, begun.id, path, artifact.digest), {
			headers: { authorization: `Bearer ${token}` },
			redirect: 'error',
			signal: AbortSignal.timeout(30_000),
		}));
		if (!response.ok) return yield* new ActionFailure(yield* failureOf(response));
		yield* attemptAsync(signal => saveInsert(response, `${contextFile}.${artifact.digest}`, artifact, signal));
		saved.add(artifact.digest);
	}
}, Effect.scoped);

const receipt = mutableStruct({ artifact: artifactRefSchema });

export const uploadLocks = Effect.fnUntraced(function*(
	origin: URL,
	token: string,
	request: unknown,
	environment: Environment,
) {
	const { executionId, files } = yield* Effect.fromResult(decode(modeRoutes.prepared.request, request));
	for (const file of files) {
		if (!('artifact' in file)) continue;
		const { path, artifact } = file;
		if (!isLockfile(path)) return yield* fail(`Cannot upload an unplanned file: ${path}`);
		const workspace = yield* Effect.fromResult(required(environment, 'GITHUB_WORKSPACE'));
		const target = yield* Effect.fromResult(attempt(() => preparationTarget(realpathSync(workspace), path)));
		const url = artifactUrl(origin, executionId, path, artifact.digest);
		const send = Effect.acquireUseRelease(
			Effect.suspend(() =>
				Effect.fromResult(attempt(() => openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW)))
			),
			fd => Effect.gen(function*() {
				const stat = yield* Effect.fromResult(attempt(() => fstatSync(fd)));
				if (!stat.isFile() || stat.size !== artifact.size) return yield* fail(`Lockfile changed: ${path}`);
				const current = yield* Effect.fromResult(attempt(() => lockArtifact(fd, stat.size)));
				if (current.digest !== artifact.digest) return yield* fail(`Lockfile changed: ${path}`);
				return yield* post(url, {
					method: 'PUT',
					headers: {
						authorization: `Bearer ${token}`,
						'content-type': 'application/octet-stream',
						'content-length': String(artifact.size),
					},
					body: Bun.file(fd),
					redirect: 'error',
					signal: AbortSignal.timeout(30_000),
				});
			}),
			fd => Effect.sync(() => closeSync(fd)),
		);
		const value = yield* retried(send, true, 3);
		const { artifact: stored } = yield* Effect.fromResult(decode(receipt, value));
		if (stored.digest !== artifact.digest || stored.size !== artifact.size) {
			return yield* fail(`Incorrect artifact receipt for ${path}`);
		}
	}
});
