import { Buffer } from 'node:buffer';
import { Effect, Schema } from 'effect';
import { artifactPrefix, withPreparationBucket } from '@/automation/preparation-artifacts.ts';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { logFailure } from '@/domain/problems/failure-log.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';
import type { SqlDatabase } from '@/persistence/d1/database.ts';
import { optionalColumn, sql } from '@/persistence/d1/database.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

const day = 86_400_000;
const grace = 7 * day;
const minimumRecoveryDays = 30;
const sweepPosition = mutableStruct({ cursor: Schema.String });
const objectName = /^v1\/([1-9]\d*)\/([\w-]+)\/([0-9a-f]{64})$/;
type PreparationRecord = Pick<Execution, 'id' | 'repositoryId' | 'operation' | 'state' | 'updatedAt' | 'preparation'>;
export interface RetirementBucket {
	list(
		options: R2ListOptions,
	): Promise<{ objects: readonly Pick<R2Object, 'key' | 'size' | 'uploaded'>[]; truncated: boolean; cursor?: string }>;
	delete(key: string): Promise<void>;
	head(key: string): Promise<{ size: number } | null>;
}

function artifactAddress(key: string) {
	const match = objectName.exec(key);
	if (!match) return;
	const [, repo, encoded, digest] = match;
	if (!repo || !encoded || !digest) return;
	const repositoryId = Number(repo);
	const id = Buffer.from(encoded, 'base64url').toString('utf8');
	if (!Number.isSafeInteger(repositoryId) || !id) return;
	const prefix = artifactPrefix(repositoryId, id);
	if (key !== prefix + digest) return;
	return { repositoryId, id: executionIdentifier.make(id), prefix, digest };
}

function referencesOf(preparation: NonNullable<PreparationRecord['preparation']>) {
	const refs = new Map<string, ArtifactRef>();
	const add = (ref?: ArtifactRef) => {
		if (ref) refs.set(ref.digest, ref);
	};
	for (const edit of preparation.plan.edits) add(edit.splice?.artifact);
	if (preparation._tag === 'Delegated') {
		for (const edit of preparation.edits ?? []) add(edit.splice?.artifact);
		for (const upload of preparation.uploads ?? []) add(upload.artifact);
	}
	return refs;
}

// The coordinator's successful result seals the saved inputs. Failed and
// cancelled preparations can still retry, and a missing record can be a plan
// whose upload completed before enqueue. Neither is evidence of retirement.
function finalized(record: PreparationRecord) {
	const preparation = record.preparation;
	return record.state === 'succeeded' && preparation?.result !== undefined
		&& (preparation._tag === 'Managed' || preparation.edits !== undefined);
}

export const inspectPreparationArtifacts = Effect.fnUntraced(function*(
	bucket: RetirementBucket,
	load: (repositoryId: number, id: ExecutionId) => Effect.Effect<PreparationRecord | undefined, DomainError>,
	now: number,
	recoveryDays: number | undefined,
	cursor?: string,
) {
	const page = yield* withPreparationBucket(() => bucket.list({
		prefix: 'v1/',
		limit: 50,
		cursor,
	}));
	const cutoff = now - grace - (recoveryDays ?? minimumRecoveryDays) * day;
	const report = {
		scanned: page.objects.length,
		scannedBytes: 0,
		eligible: 0,
		retired: 0,
		retiredBytes: 0,
		retainedBytes: 0,
		unknown: 0,
		missing: 0,
		failures: 0,
		oldestUnreferencedAt: undefined as number | undefined,
	};
	// R2 orders keys lexically. Load the authoritative coordinator once per prefix.
	let group: {
		prefix: string;
		record?: PreparationRecord;
		refs: Map<string, ArtifactRef>;
		incomplete: boolean;
	} | undefined;
	for (const object of page.objects) {
		report.scannedBytes += object.size;
		const address = artifactAddress(object.key);
		if (!address) {
			report.unknown++;
			continue;
		}
		if (group?.prefix !== address.prefix) {
			const record = yield* load(address.repositoryId, address.id).pipe(Effect.result);
			group = { prefix: address.prefix, refs: new Map(), incomplete: false };
			if (record._tag === 'Failure') {
				report.failures++;
				yield* logFailure('preparation-artifacts.lookup-failed', record.failure, { prefix: address.prefix });
			} else if (
				record.success?.repositoryId === address.repositoryId && record.success.id === address.id
				&& record.success.operation === prepareOperation && record.success.preparation
			) {
				group.record = record.success;
				group.refs = referencesOf(record.success.preparation);
				for (const ref of group.refs.values()) {
					const key = address.prefix + ref.digest;
					const metadata = yield* withPreparationBucket(() => bucket.head(key)).pipe(Effect.result);
					if (metadata._tag === 'Failure') {
						group.incomplete = true;
						report.failures++;
						yield* logFailure('preparation-artifacts.inspect-failed', metadata.failure, { key });
					} else if (metadata.success?.size !== ref.size) {
						group.incomplete = true;
						report.missing++;
						yield* Effect.logWarning('preparation-artifacts.reference-missing-or-wrong-size').pipe(
							Effect.annotateLogs({ key, expectedSize: ref.size, actualSize: metadata.success?.size }),
						);
					}
				}
			}
		}
		if (!group.record) {
			report.unknown++;
			continue;
		}
		if (group.refs.has(address.digest)) continue;
		const uploaded = object.uploaded.getTime();
		report.oldestUnreferencedAt = Math.min(report.oldestUnreferencedAt ?? uploaded, uploaded);
		if (!finalized(group.record) || group.incomplete || !(uploaded < cutoff) || !(group.record.updatedAt < cutoff)) {
			continue;
		}
		report.eligible++;
		if (recoveryDays === undefined) continue;
		const deleted = yield* withPreparationBucket(() => bucket.delete(object.key)).pipe(Effect.result);
		if (deleted._tag === 'Failure') {
			report.failures++;
			yield* logFailure('preparation-artifacts.delete-failed', deleted.failure, { key: object.key });
			continue;
		}
		report.retired++;
		report.retiredBytes += object.size;
	}
	report.retainedBytes = report.scannedBytes - report.retiredBytes;
	return { report, next: page.truncated ? page.cursor : undefined };
});

export const sweepPreparationArtifacts = Effect.fnUntraced(function*(
	db: SqlDatabase | ReturnType<typeof sql>,
	bucket: RetirementBucket,
	load: Parameters<typeof inspectPreparationArtifacts>[1],
	now: number,
	configuredRecoveryDays: string | undefined,
) {
	const database = sql(db);
	const after = yield* database.first('SELECT cursor FROM preparation_artifact_sweep WHERE id=1').pipe(
		Effect.flatMap(optionalColumn(sweepPosition, row => row.cursor)),
	);
	const configured = configuredRecoveryDays === undefined || configuredRecoveryDays === 'report'
		? undefined
		: Number(configuredRecoveryDays);
	const recoveryDays = configured !== undefined && Number.isSafeInteger(configured) && configured >= minimumRecoveryDays
			&& configured <= Math.floor(Number.MAX_SAFE_INTEGER / day) - 7
		? configured
		: undefined;
	if (configured !== undefined && recoveryDays === undefined) {
		yield* Effect.logWarning('preparation-artifacts.invalid-recovery-window');
	}
	const { report, next } = yield* inspectPreparationArtifacts(bucket, load, now, recoveryDays, after);
	if (next === undefined) yield* database.run('DELETE FROM preparation_artifact_sweep WHERE id=1');
	else {
		yield* database.run(
			'INSERT INTO preparation_artifact_sweep(id,cursor) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET cursor=excluded.cursor',
			next,
		);
	}
	yield* Effect.logInfo('preparation-artifacts.sweep').pipe(Effect.annotateLogs({ ...report, recoveryDays }));
});
