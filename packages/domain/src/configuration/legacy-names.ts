import { releaseOperation } from '@/domain/release-operation.ts';
import { unusedName } from '@/kernel/text/naming.ts';

export const previousReleaseStageName = 'promote';
/** The name that a workflow got when it was called `release`, like the stage. */
export const observedReleaseWorkflowName = 'observe-release';
export const previousObservedReleaseWorkflowName = releaseOperation;
export const previousOperationNames: ReadonlyMap<string, string> = new Map([
	[previousReleaseStageName, releaseOperation],
	[previousObservedReleaseWorkflowName, observedReleaseWorkflowName],
]);

export function renamedObservedReleaseWorkflow(taken: (name: string) => boolean): string {
	return unusedName(observedReleaseWorkflowName, index => `${observedReleaseWorkflowName}-${index}`, taken);
}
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
