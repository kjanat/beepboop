import { observedReleaseWorkflowName, releaseOperation } from '@/domain/release-operation.ts';

export const previousReleaseStageName = 'promote';
export const previousObservedReleaseWorkflowName = releaseOperation;
export const previousOperationNames: ReadonlyMap<string, string> = new Map([
	[previousReleaseStageName, releaseOperation],
	[previousObservedReleaseWorkflowName, observedReleaseWorkflowName],
]);
export const legacyStreamKeyOfStreamKey = {
	versionScope: 'versioning',
	startFrom: 'start',
	mustPublish: 'required',
	publicationNeeds: 'needs',
	distTags: 'channels',
} as const;
const legacyStreamKeys: ReadonlyMap<string, string> = new Map(Object.entries(legacyStreamKeyOfStreamKey));
export function legacyStreamKey(field: string): string | undefined {
	return legacyStreamKeys.get(field);
}
