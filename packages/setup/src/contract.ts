import { Effect, Schema, Struct } from 'effect';
import { jobKeyPattern, workflowFilePattern } from '@/domain/catalog.ts';
import type { DeprecatedKey } from '@/domain/configuration/names.ts';
import { distributionPathProblem } from '@/domain/distribution-validation.ts';
import { textSchema as text } from '@/domain/parsing/schema-result.ts';
import { reservedOperations } from '@/domain/release-operation.ts';
import type { ConfigurableStart, StartChannel } from '@/domain/release-start.ts';
import { approvalPolicies, configurableStarts, startChannel, versionBump } from '@/domain/release-start.ts';
import type {
	ExistingTriggers,
	TriggerHandover,
} from '@/domain/setup-terms.ts';
import {
	approvalOfPublishWhen,
	bumpOfVersionLands,
	existingTriggers,
	existingTriggersNames,
	publishWhen,
	publishWhenNames,
	streamVersioning,
	triggersOfExistingTriggers,
	versioningOfVersionScope,
	versionLands,
	versionLandsNames,
	versionPrMerge,
	versionScope,
	versionScopeNames,
} from '@/domain/setup-terms.ts';
import { versionFileSchema } from '@/domain/version-files.ts';
import {
	actionsRevisionPattern,
	generatedWorkflow,
	tagPrefixSchema,
	workflowRefSchema,
	workflowTriggers,
} from '@/domain/workflow-setup.ts';
import { isRecord } from '@/kernel/collections/records.ts';
import { identifierPattern } from '@/kernel/schema/ids.ts';
import type { Decoded, ValidationContext } from '@/kernel/schema/structs.ts';
import {
	looseStruct,
	mapped,
	matchesPattern,
	mutableArray,
	mutableRecord,
	mutableStruct,
	refined,
	strictStruct,
} from '@/kernel/schema/structs.ts';

const identifier = Schema.String.check(matchesPattern(identifierPattern));

const observed = strictStruct(
	mutableStruct({
		name: identifier,
		file: Schema.String.check(matchesPattern(workflowFilePattern)),
		ref: Schema.optional(workflowRefSchema),
		publications: mutableArray(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
		needs: Schema.optional(mutableArray(identifier)),
	}).fields,
);
const operationFields = {
	...generatedWorkflow.fields,
	...{
		name: refined(
			identifier,
			name => !reservedOperations.some(reserved => reserved === name),
			'prepare and release are reserved operation names',
		),
		backfill: Schema.optional(Schema.Literal(true)),
		needs: mutableArray(identifier),
		needsJobs: Schema.optional(
			mutableRecord(
				identifier,
				mutableArray(Schema.String.check(matchesPattern(jobKeyPattern))).check(Schema.isMinLength(1)),
			),
		),
		publications: mutableArray(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
	},
};
function operationDependencyProblem(
	operation: { readonly backfill?: true; readonly needs: readonly string[]; readonly needsJobs?: unknown },
): string | undefined {
	if (operation.backfill) {
		return operation.needs.length === 0 && !operation.needsJobs
			? undefined
			: 'A backfill cannot depend on release operations';
	}
	return operation.needs.length > 0 ? undefined : 'Select a dependency or enable backfill';
}
const operation = strictStruct(mutableStruct(operationFields).fields).check(
	Schema.makeFilter(operationDependencyProblem),
);
export const actionReleaseWorkflowFile = 'release.yml';
export const actionReleaseKinds = ['source', 'distribution'] as const;
export const actionReleaseKind = Schema.Literals(actionReleaseKinds);
/** Opt in to immutable patch releases and mutable major/minor action refs. */
export const actionRelease = Schema.Union([
	strictStruct({ kind: Schema.Literal('source') }),
	strictStruct({
		kind: Schema.Literal('distribution'),
		files: refined(
			mutableArray(Schema.String.check(matchesPattern(/^(?:[\w.-]+\/)*[\w.-]+$/))).check(Schema.isMinLength(1)),
			files => distributionPathProblem(files) === undefined,
			'Use distinct, non-overlapping repository-relative distribution file paths outside Git and workflows',
		),
	}),
]);
const sharedStreamFields = {
	name: identifier,
	packages: mutableArray(Schema.String),
	versionPrMerge: Schema.optional(versionPrMerge),
	actionRelease: Schema.optional(actionRelease),
	versionSource: Schema.optional(strictStruct(
		mutableStruct({
			kind: Schema.Literal('tags'),
			prefix: tagPrefixSchema,
		}).fields,
	)),
	versionFiles: Schema.optional(mutableArray(versionFileSchema)),
	companionModules: Schema.optional(mutableArray(Schema.String)),
	observe: Schema.optional(mutableArray(observed)),
	needs: Schema.optional(mutableRecord(Schema.String, mutableArray(Schema.String))),
};
export const setupStream = strictStruct(
	mutableStruct({
		...sharedStreamFields,
		versioning: Schema.Literals(streamVersioning),
		approval: Schema.optional(Schema.Literals(approvalPolicies)),
		start: Schema.optional(mutableArray(Schema.Literals(configurableStarts))),
		bump: Schema.optional(versionBump),
		required: mutableArray(Schema.String),
		prepare: Schema.optional(generatedWorkflow),
		release: Schema.optional(generatedWorkflow),
		operations: Schema.optional(mutableArray(operation)),
	}).fields,
);
type SetupStream = Decoded<typeof setupStream>;
export function bumpable(stream: SetupStream): boolean {
	return !!stream.release && stream.versionSource?.kind !== 'tags';
}
export function startable(stream: SetupStream): boolean {
	return !!stream.release && stream.versioning !== 'independent';
}
const actionsRevisionField = Schema.optional(Schema.String.check(matchesPattern(actionsRevisionPattern)));
export const setupChoicesSchema = strictStruct(
	mutableStruct({
		streams: mutableArray(setupStream),
		/** Full commit of the published Actions distribution, required for external actions. */
		actionsRevision: actionsRevisionField,
	}).fields,
);
export type SetupChoices = Decoded<typeof setupChoicesSchema>;

const readableTriggerFields = {
	existingTriggers: Schema.optional(existingTriggers),
	triggers: Schema.optional(Schema.Literals(workflowTriggers)).annotate({ deprecated: true }),
};
function internalTriggers<T extends { existingTriggers?: ExistingTriggers; triggers?: TriggerHandover }>(
	{ existingTriggers: handover, triggers, ...rest }: T,
) {
	return { ...rest, triggers: handover ? triggersOfExistingTriggers[handover] : triggers ?? 'review' };
}
function readableTriggers<T extends { triggers: TriggerHandover }>({ triggers, ...rest }: T) {
	return { ...rest, existingTriggers: existingTriggersNames[triggers] };
}
export const setupWorkflowReadableCodec = mapped(
	strictStruct({ ...Struct.omit(generatedWorkflow.fields, ['triggers']), ...readableTriggerFields }),
	Schema.toType(generatedWorkflow),
	internalTriggers,
	readableTriggers,
);
export const setupOperationReadableCodec = mapped(
	strictStruct({ ...Struct.omit(operationFields, ['triggers']), ...readableTriggerFields }).check(
		Schema.makeFilter(operationDependencyProblem),
	),
	Schema.toType(operation),
	internalTriggers,
	readableTriggers,
);
const readableStream = strictStruct(
	mutableStruct({
		...sharedStreamFields,
		versionScope: Schema.optional(versionScope),
		versioning: Schema.optional(Schema.Literals(streamVersioning)).annotate({ deprecated: true }),
		publishWhen: Schema.optional(publishWhen),
		approval: Schema.optional(Schema.Literals(approvalPolicies)).annotate({ deprecated: true }),
		startFrom: Schema.optional(mutableArray(startChannel)),
		start: Schema.optional(mutableArray(startChannel)).annotate({ deprecated: true }),
		versionLands: Schema.optional(versionLands),
		bump: Schema.optional(versionBump).annotate({ deprecated: true }),
		mustPublish: Schema.optional(mutableArray(Schema.String)),
		required: Schema.optional(mutableArray(Schema.String)).annotate({ deprecated: true }),
		prepare: Schema.optional(setupWorkflowReadableCodec),
		release: Schema.optional(setupWorkflowReadableCodec),
		operations: Schema.optional(mutableArray(setupOperationReadableCodec)),
	}).fields,
);
type ReadableStream = Decoded<typeof readableStream>;
function configurableStartsOf(channels: readonly StartChannel[]): ConfigurableStart[] {
	return configurableStarts.filter(start => channels.includes(start));
}
function internalStream(stream: ReadableStream, context: ValidationContext): SetupStream {
	const {
		versionScope: scope,
		versioning,
		publishWhen: when,
		approval,
		startFrom,
		start,
		versionLands: lands,
		bump,
		mustPublish,
		required,
		...rest
	} = stream;
	const chosenVersioning = scope ? versioningOfVersionScope[scope] : versioning;
	const chosenRequired = mustPublish ?? required;
	if (!chosenVersioning) context.addIssue({ path: ['versionScope'], message: 'Missing key: versionScope' });
	if (!chosenRequired) context.addIssue({ path: ['mustPublish'], message: 'Missing key: mustPublish' });
	const policy = when ? approvalOfPublishWhen[when] : approval;
	const landing = lands ? bumpOfVersionLands[lands] : bump;
	const channels = startFrom ?? start;
	return {
		...rest,
		versioning: chosenVersioning ?? 'workspace',
		required: chosenRequired ?? [],
		...(policy ? { approval: policy } : {}),
		...(channels ? { start: configurableStartsOf(channels) } : {}),
		...(landing ? { bump: landing } : {}),
	};
}
function readableStreamOf({ versioning, approval, start, bump, required, ...rest }: SetupStream): ReadableStream {
	return {
		...rest,
		versionScope: versionScopeNames[versioning],
		mustPublish: required,
		...(approval ? { publishWhen: publishWhenNames[approval] } : {}),
		...(start ? { startFrom: start } : {}),
		...(bump ? { versionLands: versionLandsNames[bump] } : {}),
	};
}
export const setupStreamReadableCodec = mapped(
	readableStream,
	Schema.toType(setupStream),
	internalStream,
	readableStreamOf,
);
export const setupChoicesReadableCodec = strictStruct(
	mutableStruct({
		streams: mutableArray(setupStreamReadableCodec),
		/** Full commit of the published Actions distribution, required for external actions. */
		actionsRevision: actionsRevisionField,
	}).fields,
);
export type ReadableSetupChoices = typeof setupChoicesReadableCodec.Encoded;

const deprecatedStreamKeys = [
	{ key: 'versioning', replacement: 'versionScope' },
	{ key: 'approval', replacement: 'publishWhen' },
	{ key: 'start', replacement: 'startFrom' },
	{ key: 'bump', replacement: 'versionLands' },
	{ key: 'required', replacement: 'mustPublish' },
] as const;
function deprecatedWorkflowKeys(value: unknown, path: string): DeprecatedKey[] {
	return isRecord(value) && Object.hasOwn(value, 'triggers')
		? [{ key: `${path}.triggers`, replacement: `${path}.existingTriggers` }]
		: [];
}
function deprecatedStreamKeysOf(stream: unknown, path: string): DeprecatedKey[] {
	if (!isRecord(stream)) return [];
	const operations = Array.isArray(stream.operations) ? stream.operations : [];
	return [
		...deprecatedStreamKeys.flatMap(entry =>
			Object.hasOwn(stream, entry.key)
				? [{ key: `${path}.${entry.key}`, replacement: `${path}.${entry.replacement}` }]
				: []
		),
		...deprecatedWorkflowKeys(stream.prepare, `${path}.prepare`),
		...deprecatedWorkflowKeys(stream.release, `${path}.release`),
		...operations.flatMap((entry, index) => deprecatedWorkflowKeys(entry, `${path}.operations[${index}]`)),
	];
}
export function deprecatedSetupChoiceKeys(choices: unknown): DeprecatedKey[] {
	if (!isRecord(choices) || !Array.isArray(choices.streams)) return [];
	return choices.streams.flatMap((stream, index) => deprecatedStreamKeysOf(stream, `streams[${index}]`));
}
export function deprecatedSetupChoiceWarnings(origin: string, choices: unknown): string[] {
	return deprecatedSetupChoiceKeys(choices).map(entry =>
		`${origin}: ${entry.key} is deprecated. Use ${entry.replacement}.`
	);
}

export const setupPreviewRequest = mutableStruct({
	repository: text,
	choices: Schema.optional(setupChoicesReadableCodec),
});
export const setupApplyRequest = mutableStruct({
	repository: text,
	choices: Schema.optional(setupChoicesReadableCodec),
	planId: Schema.String,
	sourceSha: Schema.String,
	setupHead: Schema.NullOr(Schema.String),
	takeOver: Schema.optional(Schema.Boolean),
});
export const setupApplyResponse = looseStruct({ url: Schema.String });
