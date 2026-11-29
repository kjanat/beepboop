import { Schema } from 'effect';
import { binaryBuild, binaryTargets } from '@/domain/binary-platforms.ts';
import { reservedOperations } from '@/domain/release-operation.ts';
import { configurableStarts, startOriginSchema } from '@/domain/release-start.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import type { TriggerHandover, Versioning } from '@/domain/setup-terms.ts';
import {
	approvalPolicies,
	streamVersioning,
	versionLandingRouteSchema,
	versionPrMergeSchema,
} from '@/domain/setup-terms.ts';
import { streamNameSchema } from '@/domain/stream-name.ts';
import { workflowTriggers } from '@/domain/workflow-setup.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mapped, mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';

export type SetupWorkflow = NonNullable<SetupChoices['streams'][number]['release']>;
export type SetupPreparationWorkflow = NonNullable<SetupChoices['streams'][number]['prepare']>;
export type SetupOperation = NonNullable<SetupChoices['streams'][number]['operations']>[number];

export type { TriggerHandover, Versioning };

const binaryTarget = Schema.Literals(binaryTargets);
const reservedOperation = Schema.Literals(reservedOperations);
export const setupOptionSchema = Schema.Union([
	mutableStruct({ kind: Schema.Literal('package'), stream: streamNameSchema, package: Schema.String }),
	mutableStruct({
		kind: Schema.Literal('workflow'),
		stream: streamNameSchema,
		operation: reservedOperation,
		file: Schema.String,
		job: Schema.optional(Schema.String),
	}),
	mutableStruct({
		kind: Schema.Literal('versioning'),
		stream: streamNameSchema,
		value: Schema.Literals(streamVersioning),
	}),
	mutableStruct({
		kind: Schema.Literal('approval'),
		stream: streamNameSchema,
		value: Schema.Literals(approvalPolicies),
	}),
	mutableStruct({
		kind: Schema.Literal('start'),
		stream: streamNameSchema,
		value: Schema.Literals(configurableStarts),
	}),
	mutableStruct({ kind: Schema.Literal('bump'), stream: streamNameSchema, value: versionLandingRouteSchema }),
	mutableStruct({ kind: Schema.Literal('versionPrMerge'), stream: streamNameSchema, value: versionPrMergeSchema }),
	mutableStruct({
		kind: Schema.Literal('triggers'),
		stream: streamNameSchema,
		operation: reservedOperation,
		value: Schema.Literals(workflowTriggers),
	}),
	mutableStruct({
		kind: Schema.Literal('binary'),
		stream: streamNameSchema,
		build: binaryBuild,
		targets: mutableArray(binaryTarget),
	}),
	mutableStruct({ kind: Schema.Literal('target'), stream: streamNameSchema, target: binaryTarget }),
]);
export type SetupOption = Decoded<typeof setupOptionSchema>;
const retiredSetupOptionSchema = Schema.Union([
	mutableStruct({ kind: Schema.Literal('required'), stream: Schema.String, package: Schema.String }),
	mutableStruct({ kind: Schema.Literal('start'), stream: Schema.String, value: startOriginSchema }),
]);
export const savedSetupOptionsCodec = mapped(
	mutableArray(Schema.Union([setupOptionSchema, retiredSetupOptionSchema])),
	Schema.toType(mutableArray(setupOptionSchema)),
	options => options.filter(Schema.is(Schema.toType(setupOptionSchema))),
	options => options,
);
export interface SetupEdit {
	repositoryId: number;
	number: number;
	head: string;
	body: string;
	choices: SetupChoices;
	due: number;
}
