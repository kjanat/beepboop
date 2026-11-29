import type { Effect } from 'effect';
import { Schema } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { workflowFilePattern } from '@/domain/catalog.ts';
import { credentialAliasPattern, githubSecretNamePattern } from '@/domain/credential-names.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { decodeRequest } from '@/domain/problems/domain-error.ts';
import { matchesRef } from '@/domain/ref-policy.ts';
import { operationName } from '@/domain/release-operation.ts';
import { repositoryNamePattern } from '@/domain/repository-name.ts';
import { workflowRef } from '@/domain/workflow-path.ts';
import { decodeSync, encodeSync, matchesPattern, mutableStruct } from '@/kernel/schema/structs.ts';

export const grantDeliveries = ['runtime', 'repository', 'environment'] as const;
export type GrantDelivery = (typeof grantDeliveries)[number];

const credentialAlias = Schema.String.check(matchesPattern(credentialAliasPattern));
const grantFields = {
	id: textSchema,
	alias: credentialAlias,
	repositoryId: Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThan(0)),
	repository: Schema.String.check(matchesPattern(repositoryNamePattern)),
	operation: operationName,
	workflow: Schema.String.check(matchesPattern(workflowFilePattern)),
	ref: Schema.String.check(Schema.isStartingWith('refs/')),
};
const secretName = Schema.String.check(matchesPattern(githubSecretNamePattern, { message: 'Secret name required' }))
	.annotateKey({ messageMissingKey: 'Secret name required' });
const environment = Schema.String.check(Schema.isMinLength(1, { message: 'Environment required' }));

export const Grant = Schema.Union([
	mutableStruct({ ...grantFields, delivery: Schema.Literal('runtime'), environment: Schema.optional(textSchema) }),
	mutableStruct({
		...grantFields,
		delivery: Schema.Literal('repository'),
		environment: Schema.optional(textSchema),
		secretName,
	}),
	mutableStruct({ ...grantFields, delivery: Schema.Literal('environment'), environment, secretName }),
]);
export type Grant = typeof Grant.Type;
export type RuntimeGrant = Extract<Grant, { readonly delivery: 'runtime' }>;
export type SecretGrant = Exclude<Grant, RuntimeGrant>;

export const GrantSelection = mutableStruct({
	stream: textSchema,
	operation: operationName,
	alias: credentialAlias,
	delivery: Schema.Literals(grantDeliveries),
	environment: Schema.optional(Schema.String),
	secretName: Schema.optional(Schema.String),
});
export type GrantSelection = typeof GrantSelection.Type;

export function parseGrant(value: unknown): Effect.Effect<Grant, DomainError> {
	return fromSync(() => decodeSync(Grant, value));
}
export function requestGrant(value: unknown): Effect.Effect<Grant, DomainError> {
	return decodeRequest(Grant, value);
}
export function encodeGrant(grant: Grant): typeof Grant.Encoded {
	return encodeSync(Grant, grant);
}
export function isRuntimeGrant(grant: Grant): grant is RuntimeGrant {
	return grant.delivery === 'runtime';
}
export function runtimeGrantFor(grant: Grant, operation: string, repository: string, ref: string): boolean {
	return isRuntimeGrant(grant) && grant.operation === operation && grant.repository === repository
		&& matchesRef(grant.ref, ref);
}
export function sameRuntimeGrant(grant: Grant, other: Grant): boolean {
	return isRuntimeGrant(grant) && isRuntimeGrant(other) && grant.alias === other.alias
		&& grant.operation === other.operation && grant.workflow === other.workflow && grant.ref === other.ref
		&& grant.environment === other.environment;
}

export type GrantedRun = Pick<RunIdentity, 'repository' | 'ref' | 'workflowRef' | 'deploymentEnvironment'>;
export function allowsRun(grant: Grant, operation: string, run: GrantedRun): boolean {
	return runtimeGrantFor(grant, operation, run.repository, run.ref)
		&& (grant.environment ?? null) === run.deploymentEnvironment
		&& run.workflowRef === workflowRef(run.repository, grant.workflow, run.ref);
}
export interface OperationBinding {
	readonly operation: string;
	readonly file: string;
	readonly ref: string;
}
export function coversBinding(
	grants: readonly Grant[],
	bindings: readonly OperationBinding[],
	repository: string,
): boolean {
	return bindings.some(binding =>
		grants.some(grant =>
			grant.workflow === binding.file && runtimeGrantFor(grant, binding.operation, repository, binding.ref)
		)
	);
}
export function secretAliases(grants: readonly Grant[], workflow: string, secretNames: readonly string[]): string[] {
	return grants.filter(grant =>
		!isRuntimeGrant(grant) && grant.workflow === workflow && secretNames.includes(grant.secretName)
	).map(grant => grant.alias);
}
