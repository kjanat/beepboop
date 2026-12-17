import type { ApprovalCheck, ApprovalReadiness } from '@/domain/approval-readiness.ts';
import { formatActor } from '@/domain/audit.ts';
import type { GateFinding, GateSkip, ReleaseGate } from '@/domain/release-gates.ts';
import { gateFindingsReason, gateFindingText, gateLabel, sameGate } from '@/domain/release-gates.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

export interface GateOutcome {
	gate: ReleaseGate;
	state: 'passed' | 'waiting' | 'failed';
	fact: string;
	detail?: string;
	run?: { id: number; done: boolean; attempt?: number; workflow?: string };
}
export interface CommitGates {
	manifest: string[];
	truncated: boolean;
	runs: number;
	outcomes: GateOutcome[];
}
interface CheckOutcome {
	name: string;
	checkName: string | undefined;
	run: GateOutcome['run'];
}
export interface CommitGateFindings {
	pending: GateFinding[];
	failed: GateFinding[];
	skipped: string[];
	runningChecks: CheckOutcome[];
	failedChecks: CheckOutcome[];
	ambiguousCheckNames: string[];
}

const gateRank = { passed: 0, waiting: 1, failed: 2 } as const;

export function mergedOutcomes(outcomes: readonly GateOutcome[]): GateOutcome[] {
	const merged: GateOutcome[] = [];
	for (const outcome of outcomes) {
		const index = merged.findIndex(entry => sameGate(entry.gate, outcome.gate));
		const prior = merged[index];
		if (!prior) merged.push(outcome);
		else if (gateRank[outcome.state] > gateRank[prior.state]) merged[index] = outcome;
	}
	return merged;
}

function skippedNote(gate: ReleaseGate, fact: string, skip: GateSkip): string {
	return `${gateLabel(gate)} ${fact}, skipped by ${formatActor(skip.actor)}`;
}

export function commitGateFindings(
	{ manifest, truncated, runs, outcomes }: CommitGates,
	skips: readonly GateSkip[],
	metadataIncomplete: boolean,
): CommitGateFindings {
	const skipOf = (gate: ReleaseGate) => skips.find(skip => sameGate(skip.gate, gate));
	const kept = outcomes.filter(outcome => !skipOf(outcome.gate));
	const failed: GateFinding[] = manifest.map(problem => ({ kind: 'manifest-problem', problem }));
	const pending: GateFinding[] = [];
	if (kept.some(outcome => outcome.gate.kind === 'signature' && outcome.state === 'failed')) {
		failed.push({ kind: 'signature-unverified' });
	}
	if (truncated) failed.push({ kind: 'too-many-check-runs' });
	if (!runs) pending.push({ kind: 'no-checks-yet' });
	else if (!outcomes.some(outcome => outcome.gate.kind === 'check')) {
		pending.push({ kind: 'no-verification-check-yet' });
	}
	const checks = kept.flatMap(outcome =>
		outcome.gate.kind === 'check' ? [{ ...outcome, name: outcome.gate.name }] : []
	);
	// Stream policy identifies a check by its raw name. Do not offer an individual
	// toggle when multiple observed checks share that name.
	const counts = new Map<string, number>();
	for (const { gate } of outcomes) {
		if (gate.kind === 'check') counts.set(gate.name, (counts.get(gate.name) ?? 0) + 1);
	}
	const checkNameOf = (name: string) => counts.get(name) === 1 ? name : undefined;
	const runningChecks = checks.filter(check => check.state === 'waiting').map(({ name, run }) => ({
		name,
		checkName: checkNameOf(name),
		run,
	}));
	if (runningChecks.length) pending.push({ kind: 'checks-running', checks: runningChecks.map(check => check.name) });
	const failedChecks = checks.filter(check => check.state === 'failed').map(({ name, fact, run }) => ({
		name: fact === 'failure' ? name : `${name} (${fact})`,
		checkName: checkNameOf(name),
		run,
	}));
	if (failedChecks.length) failed.push({ kind: 'checks-failed', checks: failedChecks.map(check => check.name) });
	const status = kept.find(outcome => outcome.gate.kind === 'status');
	if (status && status.state !== 'passed') {
		const waits = status.state === 'waiting';
		(waits ? pending : failed).push({ kind: 'commit-status', state: status.fact, waiting: waits });
	}
	const skipped = mergedOutcomes(outcomes).flatMap(outcome => {
		const skip = skipOf(outcome.gate);
		return skip && outcome.state !== 'passed' ? [skippedNote(outcome.gate, outcome.fact, skip)] : [];
	});
	const metadata = skipOf({ kind: 'metadata' });
	if (metadata && metadataIncomplete) skipped.push(skippedNote({ kind: 'metadata' }, 'incomplete', metadata));
	const ambiguousCheckNames = [...counts].flatMap(([name, count]) => count > 1 ? [name] : []);
	return { pending, failed, skipped, runningChecks, failedChecks, ambiguousCheckNames };
}

// Keep workflow names and links out of stored gate identities. Different workflows
// can have a job with the same name and each one should link to its own run.
export function approvalChecks(findings: CommitGateFindings): Pick<ApprovalReadiness, 'pending' | 'failed'> {
	function messages(entries: GateFinding[]) {
		return entries.flatMap(entry => {
			if (entry.kind !== 'checks-running' && entry.kind !== 'checks-failed') {
				return [{ message: gateFindingText(entry) }];
			}
			const waiting = entry.kind === 'checks-running';
			const checks = waiting ? findings.runningChecks : findings.failedChecks;
			return checks.map(({ name, run, checkName }) => {
				const label = run?.workflow ? `${run.workflow} / ${name}` : name;
				const message = waiting ? `Waiting for check ${label}` : `Check failed: ${label}`;
				return { message, ...(run ? { runId: run.id } : {}), ...(checkName ? { checkName } : {}) };
			});
		});
	}
	return { pending: messages(findings.pending), failed: messages(findings.failed) };
}

export function stoppedByGateFindings(execution: Execution, findings: GateFinding[]): Execution {
	return { ...execution, reason: gateFindingsReason(findings), gateFindings: findings };
}

/** Retain the named gates even after the transient wait reason is cleared. */
export function rememberWaitingChecks(execution: Execution, findings: CommitGateFindings): Execution {
	const { pending, failed } = approvalChecks(findings);
	const checks = [...pending, ...failed].filter((item): item is ApprovalCheck & { checkName: string } =>
		item.checkName !== undefined
	);
	if (!checks.length && !findings.ambiguousCheckNames.length) return execution;
	const history = new Map(execution.waitedChecks?.map(check => [check.checkName, check]));
	for (const check of checks) history.set(check.checkName, check);
	for (const name of findings.ambiguousCheckNames) history.delete(name);
	const waitedChecks = [...history.values()].slice(-100);
	return structurallyEqual(waitedChecks, execution.waitedChecks ?? []) ? execution : { ...execution, waitedChecks };
}
