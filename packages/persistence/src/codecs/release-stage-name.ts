import {
	previousObservedReleaseWorkflowName,
	previousOperationNames,
	previousReleaseStageName,
} from '@/domain/configuration/legacy-names.ts';
import { observedReleaseWorkflowName, releaseOperation } from '@/domain/release-operation.ts';
import { isRecord } from '@/kernel/collections/records.ts';

const renamedPublicationIds: Readonly<Record<string, string>> = {
	[`refs:${previousReleaseStageName}`]: `refs:${releaseOperation}`,
	[`refs:${previousObservedReleaseWorkflowName}`]: `refs:${observedReleaseWorkflowName}`,
};
const operationListKeys = ['operations', 'observe'];

type Key = string | number | undefined;

function namesOperation(key: Key, parentKey: Key, grandparentKey: Key): boolean {
	return key === 'operation' || parentKey === 'needs'
		|| ((key === 'id' || key === 'name') && typeof grandparentKey === 'string'
			&& operationListKeys.includes(grandparentKey));
}

function renamedMemberKey(memberKey: string, member: unknown, objectKey: Key, objectParentKey: Key): string {
	if (!isRecord(member)) return memberKey;
	if (memberKey === previousReleaseStageName && objectParentKey === 'streams') return releaseOperation;
	if (memberKey === previousObservedReleaseWorkflowName && objectKey === 'workflows') {
		return observedReleaseWorkflowName;
	}
	return memberKey;
}

function renamed(value: unknown, key: Key, parentKey: Key, grandparentKey: Key): unknown {
	if (typeof value === 'string') {
		const publication = renamedPublicationIds[value];
		if (publication !== undefined) return publication;
		const operation = previousOperationNames[value];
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
