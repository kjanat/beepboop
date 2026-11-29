import { Effect, Schema } from 'effect';
import { jobKeyPattern, workflowFilePattern } from '@/domain/catalog.ts';
import { distributionPathProblem } from '@/domain/distribution-validation.ts';
import { textSchema as text } from '@/domain/parsing/schema-result.ts';
import { reservedOperations } from '@/domain/release-operation.ts';
import { approvalPolicies, startChannel, versionBump } from '@/domain/release-start.ts';
import { streamVersioning, versionPrMerge } from '@/domain/setup-terms.ts';
import { versionFileSchema } from '@/domain/version-files.ts';
import {
	actionsRevisionPattern,
	generatedWorkflow,
	tagPrefixSchema,
	workflowRefSchema,
} from '@/domain/workflow-setup.ts';
import { identifierPattern } from '@/kernel/schema/ids.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import {
	looseStruct,
	matchesPattern,
	mutableArray,
	mutableRecord,
	mutableStruct,
	refined,
	strictStruct,
} from '@/kernel/schema/structs.ts';

const identifier = Schema.String.check(matchesPattern(identifierPattern));

export { streamVersioning as streamVersionings } from '@/domain/setup-terms.ts';

const observed = strictStruct(
	mutableStruct({
		name: identifier,
		file: Schema.String.check(matchesPattern(workflowFilePattern)),
		ref: Schema.optional(workflowRefSchema),
		publications: mutableArray(Schema.String).pipe(Schema.withDecodingDefault(Effect.succeed([]))),
		needs: Schema.optional(mutableArray(identifier)),
	}).fields,
);
const operation = strictStruct(
	mutableStruct({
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
	}).fields,
).check(Schema.makeFilter(operation =>
	operation.backfill
		? (operation.needs.length === 0 && !operation.needsJobs
			? undefined
			: 'A backfill cannot depend on release operations')
		: (operation.needs.length > 0 ? undefined : 'Select a dependency or enable backfill')
));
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
export const setupStream = strictStruct(
	mutableStruct({
		name: identifier,
		packages: mutableArray(Schema.String),
		versioning: Schema.Literals(streamVersioning),
		approval: Schema.optional(Schema.Literals(approvalPolicies)),
		start: Schema.optional(mutableArray(startChannel)),
		bump: Schema.optional(versionBump),
		versionPrMerge: Schema.optional(versionPrMerge),
		actionRelease: Schema.optional(actionRelease),
		required: mutableArray(Schema.String),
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
export const setupChoicesSchema = strictStruct(
	mutableStruct({
		streams: mutableArray(setupStream),
		/** Full commit of the published Actions distribution, required for external actions. */
		actionsRevision: Schema.optional(Schema.String.check(matchesPattern(actionsRevisionPattern))),
	}).fields,
);
export type SetupChoices = Decoded<typeof setupChoicesSchema>;
export const setupPreviewRequest = mutableStruct({ repository: text, choices: Schema.optional(Schema.Unknown) });
export const setupApplyRequest = mutableStruct({
	repository: text,
	choices: Schema.optional(Schema.Unknown),
	planId: Schema.String,
	sourceSha: Schema.String,
	setupHead: Schema.NullOr(Schema.String),
	takeOver: Schema.optional(Schema.Boolean),
});
export const setupApplyResponse = looseStruct({ url: Schema.String });
