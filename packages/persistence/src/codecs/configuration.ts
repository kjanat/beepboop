import { Schema, Struct } from 'effect';
import type { Configuration } from '@/domain/configuration/schema.ts';
import {
	bindingValue,
	configurationValue,
	defaultDistTags,
	streamPrepareFields,
	streamReleaseFields,
	streamValueFields,
} from '@/domain/configuration/schema.ts';
import { stringsSchema as strings, textSchema } from '@/domain/parsing/schema-result.ts';
import { storedReleaseStarts } from '@/domain/release-start.ts';
import {
	approvalPolicies,
	defaultPublishWhen,
	defaultVersionScope,
	publishWhenNames,
	publishWhenSchema,
	streamVersioning,
	versionLandingRouteSchema,
	versionLandsNames,
	versionScopeNames,
	versionScopeSchema,
} from '@/domain/setup-terms.ts';
import { streamNameSchema } from '@/domain/stream-name.ts';
import { encodeSync, mapped, mutableRecord, mutableStruct } from '@/kernel/schema/structs.ts';

const storedDistTags = mutableStruct({ stable: textSchema, prerelease: textSchema });
const storedStreamInput = mutableStruct({
	...Struct.omit(streamValueFields, ['versionScope', 'prepare', 'release', 'mustPublish', 'distTags']),
	versionScope: Schema.optional(versionScopeSchema),
	versioning: Schema.optional(Schema.Literals(streamVersioning)),
	prepare: mutableStruct({
		...streamPrepareFields,
		version: Schema.optional(Schema.Literal('manual')),
		bump: Schema.optional(versionLandingRouteSchema),
	}),
	release: mutableStruct({
		...Struct.omit(streamReleaseFields, ['publishWhen']),
		publishWhen: Schema.optional(publishWhenSchema),
		approval: Schema.optional(Schema.Literals(approvalPolicies)),
	}),
	mustPublish: Schema.optional(strings),
	required: Schema.optional(strings),
	needs: Schema.optional(mutableRecord(Schema.String, strings)),
	distTags: Schema.optional(storedDistTags),
	channels: Schema.optional(storedDistTags),
	start: Schema.optional(storedReleaseStarts),
});

const storedStream = mapped(
	storedStreamInput,
	Schema.toType(mutableStruct(streamValueFields)),
	stream => {
		const { prepare, release } = stream;
		const versionLands = prepare.versionLands ?? (prepare.bump ? versionLandsNames[prepare.bump] : undefined);
		const publicationNeeds = stream.publicationNeeds ?? stream.needs;
		const startFrom = stream.startFrom ?? stream.start;
		return {
			...(stream.versionFiles === undefined ? {} : { versionFiles: stream.versionFiles }),
			...(stream.versionSource === undefined ? {} : { versionSource: stream.versionSource }),
			...(stream.packages === undefined ? {} : { packages: stream.packages }),
			...(stream.companionModules === undefined ? {} : { companionModules: stream.companionModules }),
			...(stream.packageTags === undefined ? {} : { packageTags: stream.packageTags }),
			versionScope: stream.versionScope
				?? (stream.versioning ? versionScopeNames[stream.versioning] : defaultVersionScope),
			concurrency: stream.concurrency,
			prepare: {
				...(prepare.strategy === undefined ? {} : { strategy: prepare.strategy }),
				...(prepare.workflow === undefined ? {} : { workflow: prepare.workflow }),
				...(versionLands === undefined ? {} : { versionLands }),
				...(prepare.versionPrMerge === undefined ? {} : { versionPrMerge: prepare.versionPrMerge }),
			},
			release: {
				publishWhen: release.publishWhen
					?? (release.approval ? publishWhenNames[release.approval] : defaultPublishWhen),
				...(release.workflow === undefined ? {} : { workflow: release.workflow }),
			},
			...(startFrom === undefined ? {} : { startFrom }),
			workflows: stream.workflows,
			mustPublish: stream.mustPublish ?? stream.required ?? [],
			...(publicationNeeds === undefined ? {} : { publicationNeeds }),
			credentials: stream.credentials,
			distTags: stream.distTags ?? stream.channels ?? defaultDistTags,
		};
	},
	stream => stream,
);

const { winget, extends: extended, managers, subscriptions } = configurationValue.fields;
export const storedConfiguration = mutableStruct({
	winget,
	extends: extended,
	managers,
	streams: mutableRecord(streamNameSchema, storedStream),
	subscriptions,
});
export const storedBinding = bindingValue;

export function encodeConfigurationV1(configuration: Configuration) {
	return encodeSync(storedConfiguration, configuration);
}
