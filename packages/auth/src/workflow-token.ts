import { Effect, Option, Result } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import type { AuditAction } from '@/domain/audit.ts';
import { runActor } from '@/domain/audit.ts';
import { actionsPublicationSourcePaths } from '@/domain/beepboop-repository-layout.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import type { ExecutionState } from '@/domain/execution-states.ts';
import { shortRefName } from '@/domain/git-ref-names.ts';
import { array, record } from '@/domain/parsing/schema-result.ts';
import { yaml } from '@/domain/parsing/yaml.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { forbidden, invalid } from '@/domain/problems/domain-error.ts';
import { workflowPath, workflowRef } from '@/domain/workflow-path.ts';
import type { TokenPurpose } from '@/domain/workflow-token-purposes.ts';
import { publishActionsPurpose } from '@/domain/workflow-token-purposes.ts';
import type { Permissions } from '@/github/app.ts';
import type { BotIdentity } from '@/github/bot-identity.ts';
import type { RevisionFiles } from '@/github/contents.ts';
import type { WorkflowEventName } from '@/github/events.ts';

export const issuablePermissions = ['contents', 'pull_requests', 'issues', 'checks', 'statuses', 'metadata'] as const;
export type IssuablePermission = (typeof issuablePermissions)[number];
function isIssuablePermission(name: string): name is IssuablePermission {
	return issuablePermissions.some(permission => permission === name);
}

export interface TokenIssuer {
	readonly botIdentity: Effect.Effect<BotIdentity, DomainError>;
	defaultRevision(name: string, id: number): Effect.Effect<{ ref: string; sha: string }, DomainError>;
	revisionFiles(name: string, id: number, sha: string): Effect.Effect<RevisionFiles, DomainError>;
	freshInstallationToken(name: string, id: number, permissions: Permissions): Effect.Effect<string, DomainError>;
	workflowRun(name: string, id: number, runId: number): Effect.Effect<{ title: string; path: string }, DomainError>;
}

const publishWorkflowFile = 'publish-actions.yml';
const publishWorkflow = workflowPath(publishWorkflowFile);
const publishEvents: ReadonlySet<WorkflowEventName> = new Set(['workflow_dispatch', 'push']);

function objects(value: unknown): Record<string, unknown>[] {
	const items = Result.getOrElse(array(value), () => [value]);
	return items.flatMap(item => Result.match(record(item), { onFailure: () => [], onSuccess: found => [found] }));
}

function within(path: string, file: string): boolean {
	return path === '' || file === path || file.startsWith(`${path}/`);
}

function localUses(source: string): Option.Option<string[]> {
	const parsed = yaml(source);
	if (Result.isFailure(parsed)) return Option.none();
	const document = parsed.success;
	const holders = [
		...objects(Object.values(Result.getOrElse(record(document.jobs), () => ({})))),
		...objects(document.runs),
	];
	return Option.some(
		holders.flatMap(holder => [holder, ...objects(holder.steps)]).flatMap(entry => {
			const uses = entry.uses;
			return typeof uses === 'string' && /^[$.]\//.test(uses) ? [uses.slice(2).replace(/\/$/, '')] : [];
		}),
	);
}

const definitionPaths = Effect.fnUntraced(function*(
	files: RevisionFiles,
): Effect.fn.Return<Option.Option<ReadonlySet<string>>, DomainError> {
	const covered = new Set<string>(actionsPublicationSourcePaths);
	if (actionsPublicationSourcePaths.some(path => !files.entries.has(path))) return Option.none();
	const pending = [publishWorkflow];
	const isFile = (path: string) => /^1[02]0\d{3} /.test(files.entries.get(path) ?? '');
	for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
		if (covered.has(path)) continue;
		covered.add(path);
		if (![...files.entries.keys()].some(file => within(path, file))) return Option.none();
		const manifests = isFile(path)
			? [path]
			: [`${path ? `${path}/` : ''}action.yml`, `${path ? `${path}/` : ''}action.yaml`].filter(isFile);
		for (const manifest of manifests) {
			const source = yield* files.read(manifest);
			const uses = source === null ? Option.none<string[]>() : localUses(source);
			if (Option.isNone(uses)) return Option.none();
			pending.push(...uses.value);
		}
	}
	return Option.some(covered);
});

function definition(files: RevisionFiles, paths: ReadonlySet<string>): string {
	return JSON.stringify(
		[...paths].sort().map(path =>
			files.entries.get(path)
				?? [...files.entries].filter(([file]) => within(path, file)).sort(([a], [b]) => a.localeCompare(b))
		),
	);
}

const sameDefinition = Effect.fnUntraced(function*(
	identity: RunIdentity,
	head: string,
	issuer: TokenIssuer,
): Effect.fn.Return<boolean, DomainError> {
	const current = yield* issuer.revisionFiles(identity.repository, identity.repositoryId, head);
	const run = yield* issuer.revisionFiles(identity.repository, identity.repositoryId, identity.sha);
	const paths = yield* definitionPaths(current);
	return Option.isSome(paths) && definition(current, paths.value) === definition(run, paths.value);
});

export interface DispatchedExecution {
	readonly repositoryId: number;
	readonly state: ExecutionState;
	readonly runId?: number;
	readonly workflow?: { readonly file: string; readonly ref: string };
	readonly runTitle: string;
}

export interface TokenAudit {
	audit(actor: string, action: AuditAction, target: string): Effect.Effect<void, DomainError>;
	execution(id: ExecutionId): Effect.Effect<DispatchedExecution | undefined, DomainError>;
}

const dispatchedStates: readonly ExecutionState[] = ['dispatching', 'running', 'uncertain'];

function dispatchedByBeepboop(
	identity: RunIdentity,
	executionId: ExecutionId | undefined,
	issuer: TokenIssuer,
	log: TokenAudit,
): Effect.Effect<boolean, DomainError> {
	return Effect.gen(function*() {
		if (executionId === undefined || identity.event !== 'workflow_dispatch') return false;
		if (identity.actorId !== (yield* issuer.botIdentity).id) return false;
		const execution = yield* log.execution(executionId);
		const workflow = execution?.workflow;
		if (
			!execution || !workflow || execution.repositoryId !== identity.repositoryId
			|| !dispatchedStates.includes(execution.state)
			|| (execution.runId !== undefined && execution.runId !== identity.runId)
			|| identity.workflowRef !== workflowRef(identity.repository, workflow.file, identity.ref)
			|| shortRefName(identity.ref) !== shortRefName(workflow.ref)
		) {
			return false;
		}
		const run = yield* issuer.workflowRun(identity.repository, identity.repositoryId, identity.runId);
		return (execution.runId === identity.runId || run.title === execution.runTitle)
			&& run.path === workflowPath(workflow.file);
	});
}

export function tokenPermissions(requested: Permissions | undefined): Effect.Effect<Permissions, DomainError> {
	return Effect.gen(function*() {
		const entries = Object.entries(requested ?? {});
		if (!entries.length) return yield* invalid('Token permissions required', ['permissions']);
		const refused = entries.find(([name]) => !isIssuablePermission(name));
		if (refused) return yield* invalid('Invalid token permission', ['permissions', refused[0]]);
		return Object.fromEntries(entries);
	});
}

export interface TokenRequest {
	readonly permissions?: Permissions | undefined;
	readonly purpose?: TokenPurpose | undefined;
	readonly includeBotIdentity: boolean;
	readonly executionId?: ExecutionId | undefined;
}

export function issueWorkflowToken(
	identity: RunIdentity,
	body: TokenRequest,
	ownerId: number,
	issuer: TokenIssuer,
	log: TokenAudit,
): Effect.Effect<{ token: string; bot?: BotIdentity }, DomainError> {
	return Effect.gen(function*() {
		if (identity.actorId !== ownerId && body.purpose !== publishActionsPurpose) {
			if (!(yield* dispatchedByBeepboop(identity, body.executionId, issuer, log))) {
				return yield* forbidden('Workflow run was not started by the owner or a Beepboop operation');
			}
		}
		let permissions: Permissions;
		if (body.purpose === publishActionsPurpose) {
			if (
				!publishEvents.has(identity.event) || identity.reusableWorkflowSha !== null
				|| identity.workflowSha !== identity.sha
				|| identity.workflowRef !== workflowRef(identity.repository, publishWorkflowFile, identity.ref)
			) {
				return yield* forbidden('Actions publication requires its own workflow on the default branch');
			}
			if (
				identity.actorId !== ownerId
				&& (identity.event !== 'push' || identity.actorId !== (yield* issuer.botIdentity).id)
			) {
				return yield* forbidden('Actions publication requires the owner or a Beepboop push');
			}
			const requested = body.permissions ?? {};
			if (Object.keys(requested).length !== 2 || requested.contents !== 'write' || requested.workflows !== 'write') {
				return yield* forbidden('Actions publication requires only contents:write and workflows:write');
			}
			const source = yield* issuer.defaultRevision(identity.repository, identity.repositoryId);
			if (
				source.ref !== identity.ref
				|| (source.sha !== identity.sha && !(yield* sameDefinition(identity, source.sha, issuer)))
			) {
				return yield* forbidden('Actions publication requires the workflow of the current default branch revision');
			}
			permissions = { contents: 'write', workflows: 'write' };
		} else {
			permissions = yield* tokenPermissions(body.permissions);
		}
		const bot = body.includeBotIdentity ? yield* issuer.botIdentity : undefined;
		const token = yield* issuer.freshInstallationToken(identity.repository, identity.repositoryId, permissions);
		const granted = Object.entries(permissions).map(([name, level]) => `${name}:${level}`).join(',');
		yield* log.audit(runActor(identity), 'token.issued', `${identity.repository} ${granted}`);
		return { token, ...(bot ? { bot } : {}) };
	});
}
