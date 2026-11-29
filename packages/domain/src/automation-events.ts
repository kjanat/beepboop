export const packageVersionChangedEvent = 'package.version.changed';
export const automationEventKinds = ['release', 'workflow_run', packageVersionChangedEvent] as const;
export type AutomationEventKind = (typeof automationEventKinds)[number];
