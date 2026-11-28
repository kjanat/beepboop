export const prepareOperation = 'prepare';
export const releaseOperation = 'release';
export const reservedOperations = [prepareOperation, releaseOperation] as const;
export type Operation = (typeof reservedOperations)[number];
