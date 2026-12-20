import type { Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { workflowFilePattern } from '@/domain/catalog.ts';
import type {
	RegistryGrant,
	RuntimeGrant,
	SecretGrant,
	WorkflowGrant,
	WorkflowRuntimeGrant,
} from '@/domain/credential-grants.ts';
import { Grant, registryAliases, unresolvedLegacyReleaseGrantOperation } from '@/domain/credential-grants.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { decodeRequest } from '@/domain/problems/domain-error.ts';
import { matchesRef, refNamespace } from '@/domain/ref-pattern.ts';
import { repositoryNameParts } from '@/domain/repository-name.ts';
import { workflowDirectory, workflowRef } from '@/domain/workflow-path.ts';
import { decodeSync, encodeSync } from '@/kernel/schema/structs.ts';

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

// Older installations may still have the original registry aliases without a policy.
export function legacyRegistryAlias(alias: string): boolean {
	return Object.values(registryAliases).some(name => name === alias);
}

export function missingRuntimeGrantPrefix(workflow: string | undefined): string {
	return `no runtime grant for ${workflow}: `;
}

export function coversWorkflow(
	grant: WorkflowGrant | RegistryGrant,
	repository: string,
	file: string,
	ref: string,
): grant is WorkflowRuntimeGrant | RegistryGrant {
	const parts = repositoryNameParts(repository);
	if (!parts || grant.delivery !== 'runtime') return false;
	const target = grant.repositoryId === null ? `${parts.owner}/*` : repository;
	return grant.repository.toLowerCase() === target.toLowerCase()
		&& (!grant.workflow || grant.workflow === file)
		&& (!grant.ref || matchesRef(grant.ref, ref));
}

export function workflowGrantAllows(
	grant: WorkflowGrant | RegistryGrant,
	run: RunIdentity,
): grant is WorkflowRuntimeGrant | RegistryGrant {
	if (grant.ownerId !== run.ownerId || (grant.repositoryId !== null && grant.repositoryId !== run.repositoryId)) {
		return false;
	}
	if (run.event === 'pull_request' || !refNamespace(run.ref)) return false;
	const prefix = `${run.repository}/${workflowDirectory}`;
	const suffix = `@${run.ref}`;
	const file = run.workflowRef.slice(prefix.length, -suffix.length);
	return run.workflowRef.startsWith(prefix) && run.workflowRef.endsWith(suffix) && workflowFilePattern.test(file)
		&& coversWorkflow(grant, run.repository, file, run.ref)
		&& (!grant.environment || grant.environment === run.deploymentEnvironment);
}
export function runtimeGrantFor(grant: Grant, operation: string, repository: string, ref: string): boolean {
	return isRuntimeGrant(grant) && !grant.bootstrap && matchesOperation(grant, operation, repository, ref);
}
function matchesOperation(grant: RuntimeGrant, operation: string, repository: string, ref: string): boolean {
	return grant.operation !== unresolvedLegacyReleaseGrantOperation
		&& grant.operation === operation && grant.repository === repository
		&& matchesRef(grant.ref, ref);
}
export function sameRuntimeGrant(grant: Grant, other: Grant): boolean {
	return isRuntimeGrant(grant) && isRuntimeGrant(other) && grant.alias === other.alias
		&& grant.operation === other.operation && grant.workflow === other.workflow && grant.ref === other.ref
		&& grant.environment === other.environment
		&& grant.bootstrap?.manager === other.bootstrap?.manager
		&& grant.bootstrap?.stream === other.bootstrap?.stream
		&& grant.bootstrap?.packages.join('\n') === other.bootstrap?.packages.join('\n');
}

export type GrantedRun = Pick<RunIdentity, 'repository' | 'ref' | 'workflowRef' | 'deploymentEnvironment'>;
export function allowsRun(grant: Grant, operation: string, run: GrantedRun): boolean {
	return isRuntimeGrant(grant) && !grant.bootstrap && matchesRun(grant, operation, run);
}
export function matchesRun(grant: RuntimeGrant, operation: string, run: GrantedRun): boolean {
	return matchesOperation(grant, operation, run.repository, run.ref)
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
export function secretGrants(
	grants: readonly Grant[],
	workflow: string,
	secretNames: readonly string[],
): SecretGrant[] {
	return grants.filter((grant): grant is SecretGrant =>
		!isRuntimeGrant(grant) && grant.workflow === workflow && secretNames.includes(grant.secretName)
	);
}
