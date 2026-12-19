import { Schema } from 'effect';
import { validRef, workflowFilePattern } from '@/domain/catalog.ts';
import { credentialAlias, githubSecretNamePattern } from '@/domain/credential-names.ts';
import { RegistryPermission } from '@/domain/credential-policy.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { refNamespace } from '@/domain/ref-pattern.ts';
import { operationName } from '@/domain/release-operation.ts';
import { repositoryNamePattern, validRepository } from '@/domain/repository-name.ts';
import { streamNameSchema } from '@/domain/stream-name.ts';
import {
	matchesPattern,
	mutableArray,
	mutableStruct,
	refined,
	strictStruct,
	withValidation,
} from '@/kernel/schema/structs.ts';

export const grantDeliveries = ['runtime', 'repository', 'environment'] as const;
export type GrantDelivery = (typeof grantDeliveries)[number];
export const unresolvedLegacyReleaseGrantOperation = 'legacy:release';

const grantFields = {
	id: textSchema,
	alias: credentialAlias,
	repositoryId: Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThan(0)),
	repository: Schema.String.check(matchesPattern(repositoryNamePattern)),
	operation: Schema.Union([operationName, Schema.Literal(unresolvedLegacyReleaseGrantOperation)]),
	workflow: Schema.String.check(matchesPattern(workflowFilePattern)),
	ref: Schema.String.check(Schema.isStartingWith('refs/')),
};
const secretName = Schema.String.check(matchesPattern(githubSecretNamePattern, { message: 'Secret name required' }))
	.annotateKey({ messageMissingKey: 'Secret name required' });
const environment = Schema.String.check(Schema.isMinLength(1, { message: 'Environment required' }));

const registryManager = Schema.Literals(['npm', 'cargo']);
const bootstrapOnly = strictStruct({
	stream: streamNameSchema,
	operation: refined(operationName, value => value !== 'prepare', 'Choose a publishing operation'),
});
const workflowRepository = refined(
	textSchema,
	value => validRepository(value) || /^[a-zA-Z0-9][a-zA-Z0-9-]*\/\*$/.test(value),
	'Use OWNER/REPO or OWNER/*',
);
const workflowFilters = {
	workflow: Schema.optional(grantFields.workflow),
	ref: Schema.optional(
		refined(
			textSchema,
			value => refNamespace(value) !== undefined && validRef(value) && !value.endsWith('/'),
			'Use refs/heads/BRANCH or refs/tags/TAG with an optional trailing *',
		),
	),
	environment: Schema.optional(environment),
};

const registryTarget = {
	repository: refined(textSchema, validRepository, 'Choose one repository for registry access'),
	registry: RegistryPermission,
	bootstrapOnly: Schema.optional(bootstrapOnly),
	...workflowFilters,
};

function validRegistryTarget(target: { registry: RegistryPermission; bootstrapOnly?: typeof bootstrapOnly.Type }) {
	const { registry, bootstrapOnly } = target;
	return bootstrapOnly
		? registry.access === 'write' && !registry.organization
		: registry.package !== '*';
}

const registryScopeMessage =
	'Use a package, npm scope or organization. Only first publication grants can cover all packages and they require write access.';
export const RegistryGrantTarget = refined(strictStruct(registryTarget), validRegistryTarget, registryScopeMessage);
export type RegistryGrantTarget = typeof RegistryGrantTarget.Type;
export const RegistryGrant = refined(
	strictStruct({
		...registryTarget,
		id: grantFields.id,
		ownerId: grantFields.repositoryId,
		repositoryId: grantFields.repositoryId,
		delivery: Schema.Literal('runtime'),
	}),
	validRegistryTarget,
	registryScopeMessage,
);
export type RegistryGrant = typeof RegistryGrant.Type;

/** The server resolves GitHub IDs. Callers cannot supply an owner or repository ID. */
export const WorkflowGrantTarget = withValidation(
	strictStruct({
		repository: workflowRepository,
		alias: credentialAlias,
		delivery: Schema.optional(Schema.Literals(grantDeliveries)),
		...workflowFilters,
		secretName: Schema.optional(secretName),
	}),
	(target, ctx) => {
		if (!target.delivery || target.delivery === 'runtime') {
			if (target.secretName) ctx.addIssue({ message: 'Runtime grants do not copy GitHub secrets' });
			return;
		}
		if (target.repository.endsWith('/*')) {
			ctx.addIssue({ message: 'GitHub secret delivery requires a single repository' });
		}
		if (target.workflow || target.ref) {
			ctx.addIssue({ message: 'GitHub secrets cannot be restricted by workflow or ref' });
		}
		if (!target.secretName) ctx.addIssue({ message: 'Secret name required' });
		if (target.delivery === 'environment' && !target.environment) ctx.addIssue({ message: 'Environment required' });
		if (target.delivery === 'repository' && target.environment) {
			ctx.addIssue({ message: 'Choose environment delivery for an environment secret' });
		}
	},
);
export type WorkflowGrantTarget = typeof WorkflowGrantTarget.Type;

const workflowGrantFields = {
	id: grantFields.id,
	alias: credentialAlias,
	ownerId: grantFields.repositoryId,
};
const copyFields = {
	...workflowGrantFields,
	repository: grantFields.repository,
	repositoryId: grantFields.repositoryId,
	secretName,
};
export const WorkflowGrant = Schema.Union([
	refined(
		strictStruct({
			...workflowGrantFields,
			delivery: Schema.Literal('runtime'),
			repository: workflowRepository,
			repositoryId: Schema.NullOr(grantFields.repositoryId),
			...workflowFilters,
		}),
		grant => grant.repository.endsWith('/*') === (grant.repositoryId === null),
		'Invalid grant scope',
	),
	strictStruct({ ...copyFields, delivery: Schema.Literal('repository') }),
	strictStruct({ ...copyFields, delivery: Schema.Literal('environment'), environment }),
]);
export type WorkflowGrant = typeof WorkflowGrant.Type;

export type RegistryManager = typeof registryManager.Type;
// Legacy names identify a registry for bootstrap. Delivery always requires a grant.
export const registryAliases = { npm: 'npm-token', cargo: 'crates-io' } as const satisfies Record<
	RegistryManager,
	string
>;
const bootstrapScope = mutableStruct({
	manager: registryManager,
	stream: streamNameSchema,
	packages: mutableArray(textSchema).check(Schema.isMinLength(1)),
});

export const Grant = Schema.Union([
	mutableStruct({
		...grantFields,
		delivery: Schema.Literal('runtime'),
		bootstrap: Schema.optional(bootstrapScope),
		environment: Schema.optional(textSchema),
	}),
	mutableStruct({
		...grantFields,
		delivery: Schema.Literal('repository'),
		environment: Schema.optional(textSchema),
		secretName,
	}),
	mutableStruct({ ...grantFields, delivery: Schema.Literal('environment'), environment, secretName }),
]);
export type Grant = typeof Grant.Type;
export const CredentialGrant = Schema.Union([WorkflowGrant, Grant]);
export type CredentialGrant = typeof CredentialGrant.Type;
export type WorkflowRuntimeGrant = Extract<WorkflowGrant, { delivery: 'runtime' }>;
export type WorkflowSecretGrant = Exclude<WorkflowGrant, WorkflowRuntimeGrant>;
export type RuntimeGrant = Extract<Grant, { readonly delivery: 'runtime' }>;
export type SecretGrant = Exclude<Grant, RuntimeGrant>;

export const GrantSelection = mutableStruct({
	stream: streamNameSchema,
	operation: operationName,
	alias: credentialAlias,
	delivery: Schema.Literals(grantDeliveries),
	bootstrap: Schema.optional(registryManager),
	environment: Schema.optional(Schema.String),
	secretName: Schema.optional(Schema.String),
});
export type GrantSelection = typeof GrantSelection.Type;

export const GrantApproval = mutableStruct({
	...GrantSelection.fields,
	workflow: grantFields.workflow,
	ref: grantFields.ref,
});
export type GrantApproval = typeof GrantApproval.Type;

export const secretDeliveryStates = ['succeeded', 'failed'] as const;
export type SecretDeliveryState = (typeof secretDeliveryStates)[number];
