import { Schema } from 'effect';
import { identifierPattern } from '@/kernel/schema/ids.ts';
import { matchesPattern } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';

export const prepareOperation = 'prepare';
export const releaseOperation = 'release';
export const reservedOperations = [prepareOperation, releaseOperation] as const;
export type ReservedOperation = (typeof reservedOperations)[number];
export const observedWorkflowPrefix = 'observe-';
export const observedReleaseWorkflowName = `${observedWorkflowPrefix}${releaseOperation}`;
export const observedReleaseWorkflowWithSuffix = re2(`^${observedReleaseWorkflowName}-[0-9]+$`);
export function isLegacyReleaseWorkflow(name: string): boolean {
	return name === observedReleaseWorkflowName || observedReleaseWorkflowWithSuffix.test(name);
}
export const configuredOperation = Schema.String.check(matchesPattern(identifierPattern)).pipe(
	Schema.brand('ConfiguredOperation'),
);
export const operationName = Schema.Union([Schema.Literals(reservedOperations), configuredOperation]);
export type ConfiguredOperation = typeof configuredOperation.Type;
export type Operation = ReservedOperation | ConfiguredOperation;
const isConfiguredOperation = Schema.is(configuredOperation);
export function parseOperation(name: string): Operation | undefined {
	return reservedOperations.find(reserved => reserved === name) ?? (isConfiguredOperation(name) ? name : undefined);
}
