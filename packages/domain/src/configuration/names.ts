import { releaseOperation } from '@/domain/release-operation.ts';
import {
	approvalOfPublishWhen,
	bumpOfVersionLands,
	existingTriggersNames,
	publishWhenNames,
	triggersOfExistingTriggers,
	versioningOfVersionScope,
	versionLandsNames,
	versionScopeNames,
} from '@/domain/setup-terms.ts';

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
		{ from: 'versionScope', to: 'versioning', values: versioningOfVersionScope },
		{ from: 'startFrom', to: 'start', values: unchanged },
		{ from: 'mustPublish', to: 'required', values: unchanged },
	],
	prepare: [{ from: 'versionLands', to: 'bump', values: bumpOfVersionLands }],
	release: [{ from: 'publishWhen', to: 'approval', values: approvalOfPublishWhen }],
	setup: [{ from: 'existingTriggers', to: 'triggers', values: triggersOfExistingTriggers }],
};
const toReadable: Names = {
	winner: 'to',
	stream: [
		{ from: 'versioning', to: 'versionScope', values: versionScopeNames },
		{ from: 'start', to: 'startFrom', values: unchanged },
		{ from: 'required', to: 'mustPublish', values: unchanged },
	],
	prepare: [{ from: 'bump', to: 'versionLands', values: versionLandsNames }],
	release: [{ from: 'approval', to: 'publishWhen', values: publishWhenNames }],
	setup: [{ from: 'triggers', to: 'existingTriggers', values: existingTriggersNames }],
};

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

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

function role(value: unknown, renames: readonly Rename[], names: Names): unknown {
	if (!isRecord(value)) return value;
	const row = renamed(value, renames, names.winner);
	return 'workflow' in row ? { ...row, workflow: binding(row.workflow, names) } : row;
}

function stream(value: unknown, names: Names): unknown {
	if (!isRecord(value)) return value;
	const row = renamed(value, names.stream, names.winner);
	const workflows = row.workflows;
	return {
		...row,
		...('prepare' in row ? { prepare: role(row.prepare, names.prepare, names) } : {}),
		...('release' in row ? { release: role(row.release, names.release, names) } : {}),
		...(isRecord(workflows)
			? {
				workflows: Object.fromEntries(Object.entries(workflows).map(([name, entry]) => [name, binding(entry, names)])),
			}
			: {}),
	};
}

const previousReleaseStageName = 'promote';
const previousAdoptedReleaseWorkflowName = 'release';
const adoptedReleaseWorkflowName = 'observe-release';

function renamedKey(value: Record<string, unknown>, from: string, to: string): Record<string, unknown> {
	if (!Object.hasOwn(value, from) || Object.hasOwn(value, to)) return value;
	return Object.fromEntries(Object.entries(value).map(([key, field]) => [key === from ? to : key, field]));
}

function renamedReferences(value: unknown, references: Readonly<Record<string, string>>): unknown {
	return Array.isArray(value)
		? value.map(entry => typeof entry === 'string' && Object.hasOwn(references, entry) ? references[entry] : entry)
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
		...(Object.hasOwn(workflows, previousAdoptedReleaseWorkflowName)
			? { [previousAdoptedReleaseWorkflowName]: adoptedReleaseWorkflowName }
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
		? renamedKey(row.workflows, previousAdoptedReleaseWorkflowName, adoptedReleaseWorkflowName)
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
	const stream = streams[value.stream];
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

export function legacyConfiguration(value: unknown): unknown {
	return convert(value, toLegacy);
}

export function readableConfiguration(value: unknown): unknown {
	return convert(value, toReadable);
}
