import { observedReleaseWorkflowName, releaseOperation } from '@/domain/release-operation.ts';

export const previousReleaseStageName = 'promote';
export const previousObservedReleaseWorkflowName = releaseOperation;
export const previousOperationNames: Readonly<Record<string, string>> = {
	[previousReleaseStageName]: releaseOperation,
	[previousObservedReleaseWorkflowName]: observedReleaseWorkflowName,
};
export const legacyStreamKeyOfStreamKey = {
	versionScope: 'versioning',
	startFrom: 'start',
	mustPublish: 'required',
	publicationNeeds: 'needs',
	distTags: 'channels',
} as const;
const legacyStreamKeys: Readonly<Record<string, string>> = legacyStreamKeyOfStreamKey;
export function legacyStreamKey(field: string): string | undefined {
	return legacyStreamKeys[field];
}
