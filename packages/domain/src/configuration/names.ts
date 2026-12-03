import {
	legacyStreamKeyOfStreamKey,
	previousObservedReleaseWorkflowName,
	previousReleaseStageName,
} from '@/domain/configuration/legacy-names.ts';
import { observedReleaseWorkflowName, releaseOperation } from '@/domain/release-operation.ts';
import {
	existingTriggersOfLegacyTriggers,
	legacyApprovalOfPublishWhen,
	legacyBumpOfVersionLanding,
	legacyTriggersOfExistingTriggers,
	legacyVersioningOfVersionScope,
	publishWhenOfLegacyApproval,
	versionLandingOfLegacyBump,
	versionScopeOfLegacyVersioning,
} from '@/domain/setup-terms.ts';
import { isRecord } from '@/kernel/collections/records.ts';

interface Rename {
	from: string;
	to: string;
	values: Readonly<Record<string, string>>;
}
type Winner = 'from' | 'to';
interface Names {
	winner: Winner;
	stream: readonly Rename[];
	prepare: readonly Rename[];
	release: readonly Rename[];
	setup: readonly Rename[];
}

const unchanged: Readonly<Record<string, string>> = {};
const toLegacy: Names = {
	winner: 'from',
	stream: [
		{ from: 'versionScope', to: legacyStreamKeyOfStreamKey.versionScope, values: legacyVersioningOfVersionScope },
		{ from: 'startFrom', to: legacyStreamKeyOfStreamKey.startFrom, values: unchanged },
		{ from: 'mustPublish', to: legacyStreamKeyOfStreamKey.mustPublish, values: unchanged },
		{ from: 'publicationNeeds', to: legacyStreamKeyOfStreamKey.publicationNeeds, values: unchanged },
		{ from: 'distTags', to: legacyStreamKeyOfStreamKey.distTags, values: unchanged },
	],
	prepare: [{ from: 'versionLands', to: 'bump', values: legacyBumpOfVersionLanding }],
	release: [{ from: 'publishWhen', to: 'approval', values: legacyApprovalOfPublishWhen }],
	setup: [{ from: 'existingTriggers', to: 'triggers', values: legacyTriggersOfExistingTriggers }],
};
const toReadable: Names = {
	winner: 'to',
	stream: [
		{ from: legacyStreamKeyOfStreamKey.versionScope, to: 'versionScope', values: versionScopeOfLegacyVersioning },
		{ from: legacyStreamKeyOfStreamKey.startFrom, to: 'startFrom', values: unchanged },
		{ from: legacyStreamKeyOfStreamKey.mustPublish, to: 'mustPublish', values: unchanged },
		{ from: legacyStreamKeyOfStreamKey.publicationNeeds, to: 'publicationNeeds', values: unchanged },
		{ from: legacyStreamKeyOfStreamKey.distTags, to: 'distTags', values: unchanged },
	],
	prepare: [{ from: 'bump', to: 'versionLands', values: versionLandingOfLegacyBump }],
	release: [{ from: 'approval', to: 'publishWhen', values: publishWhenOfLegacyApproval }],
	setup: [{ from: 'triggers', to: 'existingTriggers', values: existingTriggersOfLegacyTriggers }],
};

function renamed(value: Record<string, unknown>, renames: readonly Rename[], winner: Winner): Record<string, unknown> {
	const both = renames.filter(rename => Object.hasOwn(value, rename.from) && Object.hasOwn(value, rename.to));
	const dropped = new Set(both.map(rename => winner === 'from' ? rename.to : rename.from));
	return Object.fromEntries(
		Object.entries(value).flatMap(([key, field]): [string, unknown][] => {
			if (dropped.has(key)) return [];
			const rename = renames.find(entry => entry.from === key);
			if (!rename) return [[key, field]];
			const mapped = typeof field === 'string' && Object.hasOwn(rename.values, field) ? rename.values[field] : field;
			return [[rename.to, mapped]];
		}),
	);
}

function binding(value: unknown, names: Names): unknown {
	return isRecord(value) && isRecord(value.setup)
		? { ...value, setup: renamed(value.setup, names.setup, names.winner) }
		: value;
}

const removedPrepareKeys = ['version'];

function role(value: unknown, renames: readonly Rename[], names: Names, removed: readonly string[] = []): unknown {
	if (!isRecord(value)) return value;
	const row = Object.fromEntries(
		Object.entries(renamed(value, renames, names.winner)).filter(([key]) => !removed.includes(key)),
	);
	return 'workflow' in row ? { ...row, workflow: binding(row.workflow, names) } : row;
}

function stream(value: unknown, names: Names): unknown {
	if (!isRecord(value)) return value;
	const row = renamed(value, names.stream, names.winner);
	const workflows = row.workflows;
	return {
		...row,
		...('prepare' in row
			? { prepare: role(row.prepare, names.prepare, names, names.winner === 'to' ? removedPrepareKeys : []) }
			: {}),
		...('release' in row ? { release: role(row.release, names.release, names) } : {}),
		...(isRecord(workflows)
			? {
				workflows: Object.fromEntries(Object.entries(workflows).map(([name, entry]) => [name, binding(entry, names)])),
			}
			: {}),
	};
}

function renamedKey(value: Record<string, unknown>, from: string, to: string): Record<string, unknown> {
	if (!Object.hasOwn(value, from) || Object.hasOwn(value, to)) return value;
	return Object.fromEntries(Object.entries(value).map(([key, field]) => [key === from ? to : key, field]));
}

function renamedReferences(value: unknown, references: Readonly<Record<string, string>>): unknown {
	return Array.isArray(value)
		? value.map(entry => typeof entry === 'string' && Object.hasOwn(references, entry) ? references[entry] : entry)
		: value;
}

function renamedReferenceKeys(value: unknown, references: Readonly<Record<string, string>>): unknown {
	return isRecord(value)
		? Object.fromEntries(
			Object.entries(value).map(([key, entry]) => [Object.hasOwn(references, key) ? references[key] : key, entry]),
		)
		: value;
}

function bindingWithRenamedReferences(
	value: unknown,
	operations: Readonly<Record<string, string>>,
	publications: Readonly<Record<string, string>>,
): unknown {
	if (!isRecord(value)) return value;
	return {
		...value,
		...('needs' in value ? { needs: renamedReferences(value.needs, operations) } : {}),
		...('needsJobs' in value ? { needsJobs: renamedReferenceKeys(value.needsJobs, operations) } : {}),
		...('publications' in value ? { publications: renamedReferences(value.publications, publications) } : {}),
		...(Array.isArray(value.artifactInputs)
			? {
				artifactInputs: value.artifactInputs.map(input =>
					isRecord(input) && typeof input.operation === 'string' && Object.hasOwn(operations, input.operation)
						? { ...input, operation: operations[input.operation] }
						: input
				),
			}
			: {}),
	};
}

function roleWithRenamedReferences(
	value: unknown,
	operations: Readonly<Record<string, string>>,
	publications: Readonly<Record<string, string>>,
): unknown {
	return isRecord(value) && 'workflow' in value
		? { ...value, workflow: bindingWithRenamedReferences(value.workflow, operations, publications) }
		: value;
}

function operationRenamesOfStream(value: Record<string, unknown>): Record<string, string> {
	const workflows = isRecord(value.workflows) ? value.workflows : {};
	return {
		...(Object.hasOwn(workflows, previousObservedReleaseWorkflowName)
			? { [previousObservedReleaseWorkflowName]: observedReleaseWorkflowName }
			: {}),
		...(Object.hasOwn(workflows, previousReleaseStageName) ? {} : { [previousReleaseStageName]: releaseOperation }),
	};
}

function streamWithReleaseStageName(value: unknown): unknown {
	if (!isRecord(value)) return value;
	const operations = operationRenamesOfStream(value);
	const publications = Object.fromEntries(
		Object.entries(operations).map(([from, to]) => [`refs:${from}`, `refs:${to}`]),
	);
	const row = renamedKey(value, previousReleaseStageName, releaseOperation);
	const workflows = isRecord(row.workflows)
		? renamedKey(row.workflows, previousObservedReleaseWorkflowName, observedReleaseWorkflowName)
		: row.workflows;
	return {
		...row,
		...('prepare' in row ? { prepare: roleWithRenamedReferences(row.prepare, operations, publications) } : {}),
		...(releaseOperation in row
			? { [releaseOperation]: roleWithRenamedReferences(row[releaseOperation], operations, publications) }
			: {}),
		...(isRecord(workflows)
			? {
				workflows: Object.fromEntries(
					Object.entries(workflows).map((
						[name, entry],
					) => [name, bindingWithRenamedReferences(entry, operations, publications)]),
				),
			}
			: {}),
		...('mustPublish' in row ? { mustPublish: renamedReferences(row.mustPublish, publications) } : {}),
		...('required' in row ? { required: renamedReferences(row.required, publications) } : {}),
	};
}

function subscriptionWithReleaseStageName(value: unknown, streams: Record<string, unknown>): unknown {
	if (!isRecord(value) || typeof value.stream !== 'string' || typeof value.operation !== 'string') return value;
	const stream = Object.hasOwn(streams, value.stream) ? streams[value.stream] : undefined;
	const operations = isRecord(stream) ? operationRenamesOfStream(stream) : {};
	return Object.hasOwn(operations, value.operation) ? { ...value, operation: operations[value.operation] } : value;
}

function configurationWithReleaseStageName(value: Record<string, unknown>, streams: Record<string, unknown>) {
	return {
		...value,
		...(Array.isArray(value.subscriptions)
			? { subscriptions: value.subscriptions.map(entry => subscriptionWithReleaseStageName(entry, streams)) }
			: {}),
		streams: Object.fromEntries(
			Object.entries(streams).map(([name, entry]) => [name, streamWithReleaseStageName(entry)]),
		),
	};
}

function convert(value: unknown, names: Names): unknown {
	if (!isRecord(value) || !isRecord(value.streams)) return value;
	const current = configurationWithReleaseStageName(value, value.streams);
	return {
		...current,
		streams: Object.fromEntries(Object.entries(current.streams).map(([name, entry]) => [name, stream(entry, names)])),
	};
}

export interface RenamedConfigurationKey {
	readonly key: string;
	readonly replacement: string;
}
export const removedConfigurationKeys: readonly string[] = removedPrepareKeys;
export const renamedConfigurationKeys: readonly RenamedConfigurationKey[] = [
	...toReadable.stream,
	...toReadable.prepare,
	...toReadable.release,
	...toReadable.setup,
	{ from: previousReleaseStageName, to: releaseOperation, values: unchanged },
].map(rename => ({ key: rename.from, replacement: rename.to }));

export function legacyConfiguration(value: unknown): unknown {
	return convert(value, toLegacy);
}

export function readableConfiguration(value: unknown): unknown {
	return convert(value, toReadable);
}

export type DeprecatedKey =
	| { readonly kind: 'renamed'; readonly key: string; readonly replacement: string }
	| { readonly kind: 'removed'; readonly key: string };

export function deprecatedKeyMessage(place: string, deprecated: DeprecatedKey): string {
	return deprecated.kind === 'renamed'
		? `${place}: ${deprecated.key} is deprecated. Use ${deprecated.replacement}.`
		: `${place}: ${deprecated.key} is deprecated and has no effect. Remove it.`;
}

function renamedKeysAt(
	value: unknown,
	renames: readonly Rename[],
	path: string,
	replacementPath: string = path,
): DeprecatedKey[] {
	if (!isRecord(value)) return [];
	return renames.flatMap(rename =>
		Object.hasOwn(value, rename.from)
			? [{ kind: 'renamed' as const, key: `${path}.${rename.from}`, replacement: `${replacementPath}.${rename.to}` }]
			: []
	);
}

function removedKeysAt(value: unknown, removed: readonly string[], path: string): DeprecatedKey[] {
	if (!isRecord(value)) return [];
	return removed.flatMap(key => Object.hasOwn(value, key) ? [{ kind: 'removed' as const, key: `${path}.${key}` }] : []);
}

function bindingDeprecations(value: unknown, path: string, replacementPath: string = path): DeprecatedKey[] {
	return isRecord(value)
		? renamedKeysAt(value.setup, toReadable.setup, `${path}.setup`, `${replacementPath}.setup`)
		: [];
}

function roleDeprecations(
	value: unknown,
	renames: readonly Rename[],
	path: string,
	replacementPath: string = path,
): DeprecatedKey[] {
	return [
		...renamedKeysAt(value, renames, path, replacementPath),
		...(isRecord(value)
			? bindingDeprecations(value.workflow, `${path}.workflow`, `${replacementPath}.workflow`)
			: []),
	];
}

function streamDeprecations(value: unknown, path: string): DeprecatedKey[] {
	if (!isRecord(value)) return [];
	const workflows = isRecord(value.workflows) ? value.workflows : {};
	const stage = Object.hasOwn(value, releaseOperation) ? releaseOperation : previousReleaseStageName;
	return [
		...(Object.hasOwn(value, previousReleaseStageName)
			? [{
				kind: 'renamed' as const,
				key: `${path}.${previousReleaseStageName}`,
				replacement: `${path}.${releaseOperation}`,
			}]
			: []),
		...(Object.hasOwn(workflows, previousObservedReleaseWorkflowName)
			? [{
				kind: 'renamed' as const,
				key: `${path}.workflows.${previousObservedReleaseWorkflowName}`,
				replacement: `${path}.workflows.${observedReleaseWorkflowName}`,
			}]
			: []),
		...renamedKeysAt(value, toReadable.stream, path),
		...roleDeprecations(value.prepare, toReadable.prepare, `${path}.prepare`),
		...removedKeysAt(value.prepare, removedPrepareKeys, `${path}.prepare`),
		...roleDeprecations(value[stage], toReadable.release, `${path}.${stage}`, `${path}.${releaseOperation}`),
		...Object.entries(workflows).flatMap(([name, binding]) =>
			bindingDeprecations(binding, `${path}.workflows.${name}`)
		),
	];
}

export function deprecatedKeys(value: unknown): DeprecatedKey[] {
	if (!isRecord(value) || !isRecord(value.streams)) return [];
	return Object.entries(value.streams).flatMap(([name, stream]) => streamDeprecations(stream, `streams.${name}`));
}
