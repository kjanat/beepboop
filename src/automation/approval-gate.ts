import { Array as Arr, Clock, Context, Effect, Layer, Result } from 'effect';
import { RefPublication } from '@/automation/ref-publication.ts';
import { ReleaseCommits } from '@/automation/release-commits.ts';
import { ReleaseSets } from '@/automation/release-sets.ts';
import { Automation } from '@/automation/service.ts';
import { wakeUp } from '@/automation/wake-up.ts';
import type { GateView, StreamGates } from '@/contract/views.ts';
import type { OperationBinding } from '@/credentials/grant.ts';
import { coversBinding, coversWorkflow, missingRuntimeGrantPrefix } from '@/credentials/grant.ts';
import { metadataProblems } from '@/discovery/domain/analysis/package-metadata.ts';
import type { CheckJob } from '@/discovery/domain/workflow-analysis/deployment-jobs.ts';
import { checkJobs, deploys } from '@/discovery/domain/workflow-analysis/deployment-jobs.ts';
import type { Actor } from '@/domain/audit.ts';
import { runners } from '@/domain/configuration/schema.ts';
import { credentialExpired } from '@/domain/credential-policy.ts';
import { startApprover } from '@/domain/execution-approvers.ts';
import {
	settledStates,
	statesTakingACheckChoice,
	statesThatANewerReleaseSupersedes,
} from '@/domain/execution-state-groups.ts';
import { matchesPackage, packageId, publishablePackages } from '@/domain/package-identity.ts';
import { recover } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { notFound, precondition } from '@/domain/problems/domain-error.ts';
import type { LedgerPackage } from '@/domain/publication-ledger-protocol.ts';
import type { CheckChoice, GateFinding, GateSkip, ReleaseGate } from '@/domain/release-gates.ts';
import { currentGateFindings, gatedRelease, gateFindingsReason, gateLabel, sameGate } from '@/domain/release-gates.ts';
import type { Operation } from '@/domain/release-operation.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { operationInput } from '@/domain/workflow-inputs.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { listLatestCommitCheckRuns, readCombinedCommitStatus, readExistingCommit } from '@/github/commit-resources.ts';
import type { GitHubWorkflowRun } from '@/github/resources.ts';
import { listWorkflowRunsForCommit, rerunFailedWorkflowRunJobs } from '@/github/workflow-run-resources.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import type { ApprovalMode } from '@/release/domain/execution/approval-mode.ts';
import { inState, withoutReason } from '@/release/domain/execution/execution.ts';
import {
	admittedToPublish,
	reopenedForApproval,
	supersededBy,
	withoutApprovalRequest,
} from '@/release/domain/execution/transitions.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import type { CommitGates, GateOutcome } from '@/release/domain/gate-evaluation.ts';
import {
	ambiguousChecks,
	approvalChecks,
	commitGateFindings,
	mergedOutcomes,
	rememberWaitingChecks,
	stoppedByGateFindings,
} from '@/release/domain/gate-evaluation.ts';
import { publishedDuringApproval } from '@/release/domain/summaries.ts';
import { manifestProblems } from '@/release/domain/version.ts';
import { AlarmPlanner } from '@/release/services/coordinator/alarm-planner.ts';
import { Executions } from '@/release/services/coordinator/executions.ts';
import { workflowCredentials } from '@/setup/workflows/integrate.ts';

const passingConclusions = ['success', 'neutral', 'skipped'];

type GateSubject =
	& Pick<Execution, 'repository' | 'repositoryId' | 'sourceSha' | 'configuration' | 'stream'>
	& Partial<Pick<Execution, 'reruns'>>;
export type ReconcileStep = 'continue' | 'stop';

export class ApprovalGate extends Context.Service<ApprovalGate, {
	readonly checks: (execution: Execution) => Effect.Effect<ReturnType<typeof approvalChecks>, DomainError>;
	readonly metadataBlocks: (execution: Execution) => Effect.Effect<string[], DomainError>;
	readonly forced: (id: string, pkg: LedgerPackage) => Effect.Effect<LedgerPackage, DomainError>;
	readonly approve: (
		execution: Execution,
		actor: Actor,
		mode: ApprovalMode,
	) => Effect.Effect<Execution, DomainError>;
	readonly review: (
		execution: Execution,
		executions: Execution[],
	) => Effect.Effect<ReconcileStep, DomainError>;
	readonly gates: (repositoryId: number, stream: StreamName) => Effect.Effect<StreamGates, DomainError>;
	readonly resolveChecks: (id: string, choice: CheckChoice, actor: Actor) => Effect.Effect<Execution, DomainError>;
}>()('beepboop/automation/ApprovalGate') {
	static readonly layer = Layer.effect(
		ApprovalGate,
		Effect.gen(function*() {
			const automation = yield* Automation;
			const { gateway, store } = automation;
			const executions = yield* Executions;
			const refs = yield* RefPublication;
			const commits = yield* ReleaseCommits;
			const sets = yield* ReleaseSets;
			const planner = yield* AlarmPlanner;

			const gateSkips = (subject: Pick<Execution, 'repositoryId' | 'stream' | 'skippedGates'>) =>
				store.gateSkips.list(subject.repositoryId, subject.stream).pipe(
					Effect.map((skips): GateSkip[] => [...skips, ...(subject.skippedGates ?? [])]),
				);
			const metadataProblemsOf = Effect.fnUntraced(function*(subject: GateSubject) {
				const record = yield* store.repositories.get(subject.repositoryId);
				if (!record) return [];
				const references = subject.configuration.streams[subject.stream]?.packages;
				return metadataProblems(record.inventory, publishablePackages(record.inventory.packages, references));
			});
			const metadataBlocks = Effect.fnUntraced(function*(execution: Execution) {
				if (execution.operation !== releaseOperation) return [];
				const skips = yield* gateSkips(execution);
				if (skips.some(skip => skip.gate.kind === 'metadata')) return [];
				return yield* metadataProblemsOf(execution);
			});
			const commitGates = Effect.fnUntraced(function*(subject: GateSubject) {
				const token = yield* gateway.token(subject.repository, subject.repositoryId, {
					contents: 'read',
					actions: 'read',
					checks: 'read',
					statuses: 'read',
				});
				const manifest: string[] = [];
				const repository = yield* store.repositories.get(subject.repositoryId);
				const references = subject.configuration.streams[subject.stream]?.packages;
				if (repository) {
					manifest.push(...manifestProblems(
						repository.inventory,
						repository.inventory.packages.filter(pkg =>
							!references || references.some(reference => matchesPackage(reference, pkg))
						),
					));
				}
				const [commit, checks, { workflow_runs: workflowRuns }, status] = yield* Effect.all([
					readExistingCommit(gateway, subject.repository, subject.sourceSha, token),
					listLatestCommitCheckRuns(gateway, subject.repository, subject.sourceSha, token),
					listWorkflowRunsForCommit(gateway, subject.repository, subject.sourceSha, token),
					readCombinedCommitStatus(gateway, subject.repository, subject.sourceSha, token),
				], { concurrency: 'unbounded' });
				const verified = commit.commit.verification.verified === true;
				const outcomes: GateOutcome[] = [{
					gate: { kind: 'signature' },
					state: verified ? 'passed' : 'failed',
					fact: verified ? 'verified' : 'unverified',
				}];
				const runs = checks.check_runs;
				const releaseFiles = new Set(
					Object.values(subject.configuration.streams).flatMap(stream =>
						[stream.prepare.workflow, stream.release.workflow, ...Object.values(stream.workflows)]
							.flatMap(binding => binding?.file === undefined ? [] : [workflowPath(binding.file)])
					),
				);
				// GitHub assigns the suite. A check's details URL is supplied by its
				// producer and cannot establish which workflow, if any, ran it.
				const bySuite = new Map<number, GitHubWorkflowRun | undefined>();
				for (const workflow of workflowRuns) {
					const suite = workflow.check_suite_id;
					if (!suite || workflow.repository.id !== subject.repositoryId || workflow.head_sha !== subject.sourceSha) {
						continue;
					}
					bySuite.set(suite, bySuite.has(suite) ? undefined : workflow);
				}
				const deploying = new Map<string, CheckJob[]>();
				for (const check of runs) {
					const workflow = check.head_sha === subject.sourceSha && check.check_suite
						? bySuite.get(check.check_suite.id)
						: undefined;
					const path = workflow?.path;
					if (path && releaseFiles.has(path)) continue;
					if (path && check.status !== 'completed') {
						if (!deploying.has(path)) {
							const source = yield* gateway.file(subject.repository, path, subject.sourceSha, token);
							deploying.set(path, source === null ? [] : checkJobs(source));
						}
						if (deploys(check.name, deploying.get(path) ?? [])) continue;
					}
					const run = workflow && {
						id: workflow.id,
						done: workflow.status === 'completed',
						attempt: workflow.run_attempt,
						workflow: workflow.name || workflow.path.slice(workflow.path.lastIndexOf('/') + 1),
					};
					const requested = run && subject.reruns?.find(rerun => rerun.id === run.id);
					const conclusion = String(check.conclusion);
					const failed = check.status === 'completed' && !passingConclusions.includes(conclusion);
					const rerunning = failed && run && requested && (!run.done || run.attempt < requested.attempt);
					// External checks can only match the exact check run. Actions jobs
					// can also match the same workflow on a later commit.
					const checkSource = workflow?.workflow_id
						? `workflow:${workflow.workflow_id}`
						: check.id
						? `check:${check.id}`
						: undefined;
					outcomes.push({
						...(run ? { run } : {}),
						...(checkSource ? { checkSource } : {}),
						gate: { kind: 'check', name: check.name },
						state: check.status !== 'completed' || rerunning ? 'waiting' : failed ? 'failed' : 'passed',
						fact: rerunning ? 'rerunning' : check.status === 'completed' ? conclusion : 'running',
					});
				}
				if (Number(status.total_count) > 0) {
					outcomes.push({
						gate: { kind: 'status' },
						state: status.state === 'success' ? 'passed' : status.state === 'pending' ? 'waiting' : 'failed',
						fact: String(status.state),
					});
				}
				return {
					manifest,
					truncated: checks.total_count !== runs.length,
					runs: runs.length,
					outcomes,
				} satisfies CommitGates;
			});
			const commitChecks = Effect.fnUntraced(function*(execution: Execution) {
				const [gates, skips] = yield* Effect.all([
					commitGates(execution),
					gateSkips(execution),
				], { concurrency: 'unbounded' });
				const metadataIncomplete = skips.some(skip => skip.gate.kind === 'metadata')
					&& (yield* metadataProblemsOf(execution)).length > 0;
				return commitGateFindings(gates, skips, metadataIncomplete);
			});
			const supersedeVersion = Effect.fnUntraced(function*(execution: Execution) {
				if (execution.operation !== releaseOperation || !execution.version) return;
				for (const other of yield* executions.all) {
					if (
						other.id !== execution.id && other.operation === releaseOperation && other.stream === execution.stream
						&& other.version === execution.version
						&& statesThatANewerReleaseSupersedes.includes(other.state)
					) {
						yield* executions.put(supersededBy(other, execution.id));
					}
				}
			});
			const admit = Effect.fnUntraced(function*(execution: Execution, actor: Actor, target: string) {
				const clock = yield* Clock.Clock;
				yield* store.audit(actor, 'execution.publish', target);
				const next = admittedToPublish(execution, clock.currentTimeMillisUnsafe());
				yield* supersedeVersion(next);
				yield* executions.put(next);
				return next;
			});
			const approve = Effect.fnUntraced(function*(
				execution: Execution,
				actor: Actor,
				mode: ApprovalMode,
			) {
				const token = yield* gateway.token(execution.repository, execution.repositoryId);
				const head = yield* commits.head(execution, token);
				if (
					head
					&& (head.tag
						? head.sha !== execution.sourceSha
						: !(yield* commits.contains(execution, head.sha, token)))
				) {
					return yield* precondition(
						`${head.ref} is at ${head.sha.slice(0, 12)}. Publish the release for that commit.`,
					);
				}
				const conflict = yield* refs.tagProblem(execution, true);
				if (conflict) return yield* precondition(conflict);
				const incomplete = yield* metadataBlocks(execution);
				if (incomplete.length) return yield* precondition(incomplete.join('; '));
				const findings = yield* commitChecks(execution);
				const { pending, failed, skipped } = findings;
				const checked = rememberWaitingChecks(execution, findings);
				const problems = [...failed, ...pending];
				if (mode !== 'force' && problems.length) {
					const reason = gateFindingsReason(problems);
					if (mode !== 'queue' || failed.length) return yield* precondition(reason);
					const prior = execution.approvalRequest;
					if (prior?.sourceSha === execution.sourceSha && execution.reason === reason && checked === execution) {
						return execution;
					}
					const request = prior?.sourceSha === execution.sourceSha
						? prior
						: { actor, sourceSha: execution.sourceSha };
					const stopped = stoppedByGateFindings(checked, problems);
					const next: Execution = stopped.state === 'awaiting-approval'
						? { ...stopped, approvalRequest: request }
						: stopped;
					yield* executions.put(next);
					return next;
				}
				const target = `${execution.id}:${execution.sourceSha}`;
				const override = problems.length ? ` overriding: ${gateFindingsReason(problems)}` : '';
				const skips = skipped.length ? ` skipping: ${skipped.join('; ')}` : '';
				return yield* admit(checked, actor, target + override + skips);
			});
			const credentialJobs = Effect.fnUntraced(function*(
				{ repository, repositoryId }: Execution,
				bindings: readonly (OperationBinding & { operation: Operation; job?: string; input: string })[],
			) {
				const token = yield* gateway.token(repository, repositoryId, { contents: 'read' });
				const files = Arr.groupBy(bindings, ({ file, ref }) => `${file}@${ref}`);
				const requests = yield* Effect.forEach(Object.values(files), group => Effect.gen(function*() {
					const { file, ref } = group[0];
					const source = yield* gateway.file(repository, workflowPath(file), ref, token);
					return group.flatMap(binding => {
						const input = group.length === 1 ? binding.input : undefined;
						return workflowCredentials(source ?? undefined, binding.operation, binding.job, input).credentials
							.map(request => ({ ...request, binding }));
					});
				}), { concurrency: ioConcurrency });
				return requests.flat();
			});
			const ungranted = Effect.fnUntraced(function*(execution: Execution) {
				const stream = execution.configuration.streams[execution.stream];
				if (!stream?.credentials.length) return undefined;
				const record = yield* store.repositories.get(execution.repositoryId);
				const defaultBranch = record?.defaultBranch ?? execution.workflow?.ref ?? '';
				const bindings = [...runners(stream)].flatMap(([operation, binding]) => {
					if (binding.mode === 'observe') return [];
					const ref = binding.ref ?? defaultBranch;
					return [{
						operation,
						input: String(binding.inputs[operationInput] ?? operation),
						file: binding.file,
						job: binding.setup?.job,
						ref: ref.startsWith('refs/') ? ref : `refs/heads/${ref}`,
					}];
				});
				const missing: string[] = [];
				const { repositoryId, repository } = execution;
				const workflows = (yield* automation.grants.listWorkflow({ ownerId: gateway.ownerId, repositoryId }))
					.filter(grant => grant.delivery === 'runtime');
				const grants = yield* automation.grants.list({ repositoryId });
				const now = yield* Clock.currentTimeMillis;
				const active = new Set(
					(yield* automation.credentials.active(stream.credentials)).filter(row =>
						!row.policy?.ecosystem && !credentialExpired(row.policy, now)
					).map(row => row.alias),
				);
				// A grant on one binding need not cover the job that requests the alias.
				const scoped =
					workflows.some(grant =>
						active.has(grant.alias) && (grant.workflow || grant.ref || grant.environment)
						&& bindings.some(binding => coversWorkflow(grant, repository, binding.file, binding.ref))
					) || grants.some(grant => grant.delivery === 'runtime' && !grant.bootstrap && active.has(grant.alias));
				const jobs = scoped ? yield* credentialJobs(execution, bindings) : [];
				for (const alias of stream.credentials) {
					const release = grants.filter(grant => grant.alias === alias);
					const direct = (binding: OperationBinding, environment?: string) =>
						workflows.some(grant =>
							grant.alias === alias && coversWorkflow(grant, repository, binding.file, binding.ref)
							&& (!grant.environment || grant.environment === environment)
						);
					const consumers = jobs.filter(request => request.alias === alias);
					const covered = consumers.length
						? consumers.every(({ binding, environment }) =>
							direct(binding, environment)
							|| coversBinding(release.filter(grant => grant.environment === environment), [binding], repository)
						)
						: bindings.some(binding => direct(binding)) || coversBinding(release, bindings, repository);
					if (!active.has(alias) || !covered) missing.push(alias);
				}
				const workflow = stream.release.workflow?.file ?? execution.workflow?.file;
				return missing.length ? missingRuntimeGrantPrefix(workflow) + missing.join(', ') : undefined;
			});
			const upstream = Effect.fnUntraced(function*(execution: Execution, all: Execution[]) {
				const record = yield* store.repositories.get(execution.repositoryId);
				if (!record) return undefined;
				const file = execution.workflow?.file;
				if (record.inventory.workflows.some(workflow => workflow.file === file && workflow.ledger)) return undefined;
				const packagesOf = (candidate: Execution) => {
					const references = candidate.configuration.streams[candidate.stream]?.packages;
					return publishablePackages(record.inventory.packages, references);
				};
				const needed = new Set(
					packagesOf(execution).flatMap(pkg => pkg.dependencies.map(name => `${pkg.manager}:${name}`)),
				);
				for (const other of all) {
					if (
						other.id === execution.id || other.operation !== releaseOperation || other.stream === execution.stream
						|| other.repositoryId !== execution.repositoryId
						|| settledStates.includes(other.state)
					) continue;
					const provided = packagesOf(other).filter(pkg =>
						needed.has(`${pkg.manager}:${pkg.name}`)
						&& (other.sourceSha === execution.sourceSha || pkg.version === other.version)
					);
					if (provided.length) {
						return `waiting for ${other.stream}: ${provided.map(packageId).join(', ')}`;
					}
				}
				return undefined;
			});
			const approveFromPush = Effect.fnUntraced(function*(execution: Execution, all: Execution[]) {
				const newer = all.find(other =>
					other.id !== execution.id && other.operation === releaseOperation && other.stream === execution.stream
					&& other.version === execution.version && other.createdAt > execution.createdAt
					&& !settledStates.includes(other.state)
				);
				if (newer) {
					yield* executions.put(supersededBy(execution, newer.id));
					return true;
				}
				const conflict = yield* refs.tagProblem(execution, true);
				if (conflict) {
					yield* executions.put(inState({ ...execution, reason: conflict }, 'cancelled'));
					return true;
				}
				const waiting = (yield* ungranted(execution)) ?? (yield* upstream(execution, all));
				if (waiting) {
					if (execution.reason !== waiting) yield* executions.put({ ...execution, reason: waiting });
					return false;
				}
				const forced = execution.started?.force === true;
				const findings = forced ? undefined : yield* commitChecks(execution);
				const { pending, failed, skipped } = findings ?? { pending: [], failed: [], skipped: [] };
				const checked = findings ? rememberWaitingChecks(execution, findings) : execution;
				if (execution.approvedBy === startApprover && failed.length) {
					yield* executions.put(inState(stoppedByGateFindings(checked, failed), 'failed'));
					return true;
				}
				const problems = [...failed, ...pending];
				if (problems.length) {
					if (execution.reason !== gateFindingsReason(problems) || checked !== execution) {
						yield* executions.put(stoppedByGateFindings(checked, problems));
					}
					return false;
				}
				yield* admit(
					checked,
					{ kind: 'system', component: 'beepboop' },
					`${execution.id}:${execution.sourceSha}:${execution.approvedBy ?? 'push'}${forced ? ':forced' : ''}${
						skipped.length ? ` skipping: ${skipped.join('; ')}` : ''
					}`,
				);
				return true;
			});

			return ApprovalGate.of({
				checks: execution => commitChecks(execution).pipe(Effect.map(approvalChecks)),
				metadataBlocks,
				forced: Effect.fnUntraced(function*(id: string, pkg: LedgerPackage) {
					const execution = yield* executions.get(id);
					const metadata = execution.started?.force === true
						|| (yield* gateSkips(execution)).some(skip => skip.gate.kind === 'metadata');
					return metadata ? { ...pkg, force: true } : pkg;
				}),
				approve,
				review: Effect.fnUntraced(function*(execution: Execution, all: Execution[]) {
					const published = publishedDuringApproval(execution, all);
					if (published) {
						yield* executions.put(supersededBy(execution, published.id));
						return 'continue' as const;
					}
					const request = execution.approvalRequest;
					if (request) {
						const attempt = request.sourceSha === execution.sourceSha
							? approve(execution, request.actor, 'queue')
							: Effect.fail(precondition('The approved source commit changed'));
						const result = yield* Effect.result(attempt);
						if (Result.isFailure(result)) {
							const { failure } = result;
							if (failure.problem.code !== 'precondition') return yield* failure;
							yield* executions.put(withoutApprovalRequest({ ...execution, reason: failure.message }));
							return 'continue' as const;
						}
						if (result.success.state === 'awaiting-approval') return 'continue' as const;
						yield* planner.requestReconcile(yield* Clock.currentTimeMillis);
						return 'stop' as const;
					}
					const incomplete = execution.started?.force ? [] : yield* metadataBlocks(execution);
					const blocked: GateFinding[] = incomplete.length
						? [{ kind: 'metadata-incomplete', problems: incomplete }]
						: [];
					const metadataStopped = currentGateFindings(execution).some(finding =>
						finding.kind === 'metadata-incomplete'
					);
					let current = execution;
					if (blocked.length ? execution.reason !== gateFindingsReason(blocked) : metadataStopped) {
						current = blocked.length ? stoppedByGateFindings(execution, blocked) : withoutReason(execution);
						yield* executions.put(current);
					}
					if (blocked.length && current.approvedBy === startApprover) {
						yield* executions.put(inState(stoppedByGateFindings(current, blocked), 'failed'));
						return 'continue' as const;
					}
					if (blocked.length) return 'continue' as const;
					if (
						current.configuration.streams[current.stream]?.release.publishWhen !== 'version-commit-pushed'
						&& current.approvedBy === undefined
					) return 'continue' as const;
					const approved = current;
					return yield* approveFromPush(approved, all).pipe(
						Effect.flatMap(done =>
							done
								? Clock.currentTimeMillis.pipe(
									Effect.flatMap(now => planner.requestReconcile(now)),
									Effect.as('stop' as const),
								)
								: Effect.succeed('continue' as const)
						),
						recover(error =>
							Effect.gen(function*() {
								const reason = `commit check error: ${decodeError(error)}`;
								if (approved.reason !== reason) yield* executions.put({ ...approved, reason });
								return 'continue' as const;
							})
						),
					);
				}),
				gates: Effect.fnUntraced(function*(repositoryId: number, stream: StreamName) {
					const record = yield* store.repositories.get(repositoryId);
					const configuration = record?.configuration;
					if (!record || !configuration || !Object.hasOwn(configuration.streams, stream)) {
						return yield* notFound('stream', `Unknown stream ${stream}`, stream);
					}
					const release = gatedRelease(yield* executions.all, stream);
					const subject: GateSubject = release
						?? { repository: record.name, repositoryId, sourceSha: record.sha, configuration, stream };
					const [{ outcomes, truncated }, skips, metadata] = yield* Effect.all([
						commitGates(subject),
						store.gateSkips.list(repositoryId, stream),
						metadataProblemsOf(subject),
					], { concurrency: 'unbounded' });
					const ambiguous = ambiguousChecks(outcomes);
					const merged = mergedOutcomes([...outcomes, {
						gate: { kind: 'metadata' },
						state: metadata.length ? 'failed' : 'passed',
						fact: metadata.length ? 'incomplete' : 'complete',
						...(metadata.length ? { detail: metadata.join('; ') } : {}),
					}]);
					const skipOf = (gate: ReleaseGate) => skips.find(skip => sameGate(skip.gate, gate));
					const gates: GateView[] = merged.map(outcome => {
						const skip = skipOf(outcome.gate);
						const { run: _run, checkSource, ...shown } = outcome;
						const unique = outcome.gate.kind === 'check' && !truncated && !ambiguous.has(outcome.gate.name);
						return {
							...shown,
							...(unique && checkSource ? { checkSource } : {}),
							...(skip ? { skipped: { actor: skip.actor, at: skip.at } } : {}),
						};
					});
					for (const skip of skips) {
						if (merged.some(outcome => sameGate(outcome.gate, skip.gate))) continue;
						gates.push({
							gate: skip.gate,
							state: 'absent',
							fact: 'not on this commit',
							skipped: { actor: skip.actor, at: skip.at },
						});
					}
					return {
						stream,
						commit: subject.sourceSha,
						...(release?.version ? { version: release.version } : {}),
						gates,
					};
				}),
				resolveChecks: Effect.fnUntraced(function*(id: string, choice: CheckChoice, actor: Actor) {
					const clock = yield* Clock.Clock;
					const execution = yield* executions.get(id);
					if (execution.operation !== releaseOperation || !statesTakingACheckChoice.includes(execution.state)) {
						return yield* precondition('Only a release that waits on its checks or stopped on them takes this choice');
					}
					if (execution.state === 'failed' && (execution.attempts > 0 || execution.approvedAt !== undefined)) {
						return yield* precondition('This release already ran its workflow; retry it instead');
					}
					const [{ outcomes }, skips, metadata] = yield* Effect.all([
						commitGates(execution),
						gateSkips(execution),
						metadataProblemsOf(execution),
					], { concurrency: 'unbounded' });
					const stopping = mergedOutcomes([
						...outcomes,
						...(metadata.length
							? [{ gate: { kind: 'metadata' as const }, state: 'failed' as const, fact: 'incomplete' }]
							: []),
					]).filter(outcome => outcome.state !== 'passed' && !skips.some(skip => sameGate(skip.gate, outcome.gate)));
					let next = execution.state === 'failed' ? reopenedForApproval(execution) : withoutReason(execution);
					if (!stopping.length) {
						if (execution.state !== 'failed') return yield* precondition('No check stops this release');
						yield* executions.put(next);
						yield* wakeUp(sets, planner);
						return next;
					}
					const at = clock.currentTimeMillisUnsafe();
					if (choice === 'rerun') {
						const runs = new Map(
							outcomes.flatMap(outcome =>
								outcome.state === 'failed' && outcome.run?.done === true
									&& stopping.some(entry => sameGate(entry.gate, outcome.gate))
									? [[outcome.run.id, outcome.run.attempt + 1] as const]
									: []
							),
						);
						if (!runs.size) return yield* precondition('No finished check run failed, so none can rerun');
						const token = yield* gateway.token(execution.repository, execution.repositoryId, {
							contents: 'read',
							actions: 'write',
						});
						for (const [run, attempt] of runs) {
							yield* rerunFailedWorkflowRunJobs(gateway, execution.repository, run, token);
							next = {
								...next,
								reruns: [...(next.reruns ?? []).filter(rerun => rerun.id !== run), { id: run, attempt }],
							};
							yield* executions.put(next);
							yield* store.audit(actor, 'execution.checks.rerun', `${id}: ${run}`);
						}
					} else if (choice === 'skip') {
						next = {
							...next,
							skippedGates: [
								...(execution.skippedGates ?? []),
								...stopping.map(outcome => ({ gate: outcome.gate, actor, at })),
							],
						};
						yield* store.audit(
							actor,
							'execution.checks.skip',
							`${id}: ${stopping.map(outcome => gateLabel(outcome.gate)).join(', ')}`,
						);
					} else {
						const failing = stopping.filter(outcome => outcome.state === 'failed');
						if (!failing.length) return yield* precondition('No failed check to switch off');
						for (const outcome of failing) {
							yield* store.gateSkips.skip(execution.repositoryId, execution.stream, outcome.gate, actor);
							yield* store.audit(
								actor,
								'stream.gate.skip',
								`${execution.repository}:${execution.stream}:${gateLabel(outcome.gate)}`,
							);
						}
					}
					yield* executions.put(next);
					yield* wakeUp(sets, planner);
					return next;
				}),
			});
		}),
	);
}
