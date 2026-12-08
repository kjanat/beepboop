import {
	previousObservedReleaseWorkflowName,
	previousOperationNames,
	previousReleaseStageName,
} from '@/domain/configuration/legacy-names.ts';
import { observedReleaseWorkflowName, releaseOperation } from '@/domain/release-operation.ts';
import { isRecord } from '@/kernel/collections/records.ts';

const renamedPublicationIds: ReadonlyMap<string, string> = new Map([
	[`refs:${previousReleaseStageName}`, `refs:${releaseOperation}`],
	[`refs:${previousObservedReleaseWorkflowName}`, `refs:${observedReleaseWorkflowName}`],
]);
const operationListKeys = ['operations', 'observe'];

type Key = string | number | undefined;

function namesOperation(key: Key, parentKey: Key, grandparentKey: Key): boolean {
	return key === 'operation' || parentKey === 'needs'
		|| ((key === 'id' || key === 'name') && typeof grandparentKey === 'string'
			&& operationListKeys.includes(grandparentKey));
}

function renamedMemberKey(memberKey: string, member: unknown, objectKey: Key, objectParentKey: Key): string {
	if (objectKey === 'needsJobs') return previousOperationNames.get(memberKey) ?? memberKey;
	if (!isRecord(member)) return memberKey;
	if (memberKey === previousReleaseStageName && objectParentKey === 'streams') return releaseOperation;
	if (memberKey === previousObservedReleaseWorkflowName && objectKey === 'workflows') {
		return observedReleaseWorkflowName;
	}
	return memberKey;
}

function renamed(value: unknown, key: Key, parentKey: Key, grandparentKey: Key): unknown {
	if (typeof value === 'string') {
		const publication = renamedPublicationIds.get(value);
		if (publication !== undefined) return publication;
		const operation = previousOperationNames.get(value);
		return operation !== undefined && namesOperation(key, parentKey, grandparentKey) ? operation : value;
	}
	if (Array.isArray(value)) return value.map((entry, index) => renamed(entry, index, key, parentKey));
	if (!isRecord(value)) return value;
	return Object.fromEntries(
		Object.entries(value).map(([memberKey, member]) => [
			renamedMemberKey(memberKey, member, key, parentKey),
			renamed(member, memberKey, key, parentKey),
		]),
	);
}

export function storedWithPreviousReleaseStageName(execution: unknown): boolean {
	const configuration = isRecord(execution) ? execution.configuration : undefined;
	const streams = isRecord(configuration) ? configuration.streams : undefined;
	return isRecord(streams)
		&& Object.values(streams).some(stream => isRecord(stream) && Object.hasOwn(stream, previousReleaseStageName));
}

export function storedDocumentWithReleaseStageName(document: unknown): unknown {
	return renamed(document, undefined, undefined, undefined);
}

function needsJobsKeysLeftBehindByReleaseStageRename(binding: Record<string, unknown>): boolean {
	const { needs, needsJobs } = binding;
	if (!Array.isArray(needs) || !isRecord(needsJobs)) return false;
	return Object.keys(needsJobs).some(needed => {
		const renamedOperation = previousOperationNames.get(needed);
		return renamedOperation !== undefined && !needs.includes(needed) && needs.includes(renamedOperation);
	});
}

export function storedDocumentWithNeedsJobsKeysRepairedAfterReleaseStageRename(value: unknown): unknown {
	if (Array.isArray(value)) return value.map(storedDocumentWithNeedsJobsKeysRepairedAfterReleaseStageRename);
	if (!isRecord(value)) return value;
	const repaired = Object.fromEntries(
		Object.entries(value).map(([memberKey, member]) => [
			memberKey,
			storedDocumentWithNeedsJobsKeysRepairedAfterReleaseStageRename(member),
		]),
	);
	const { needsJobs } = repaired;
	return isRecord(needsJobs) && needsJobsKeysLeftBehindByReleaseStageRename(repaired)
		? {
			...repaired,
			needsJobs: Object.fromEntries(
				Object.entries(needsJobs).map(([needed, jobs]) => [previousOperationNames.get(needed) ?? needed, jobs]),
			),
		}
		: repaired;
}

export function storedWithNeedsJobsKeysLeftBehindByReleaseStageRename(document: unknown): boolean {
	if (Array.isArray(document)) return document.some(storedWithNeedsJobsKeysLeftBehindByReleaseStageRename);
	if (!isRecord(document)) return false;
	return needsJobsKeysLeftBehindByReleaseStageRename(document)
		|| Object.values(document).some(storedWithNeedsJobsKeysLeftBehindByReleaseStageRename);
}
