import type { ApprovalReadiness } from '@/domain/approval-readiness.ts';
import { formatActor } from '@/domain/audit.ts';
import type { GateFinding, GateSkip, ReleaseGate } from '@/domain/release-gates.ts';
import { gateFindingsReason, gateFindingText, gateLabel, sameGate } from '@/domain/release-gates.ts';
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
	run: GateOutcome['run'];
}
export interface CommitGateFindings {
	pending: GateFinding[];
	failed: GateFinding[];
	skipped: string[];
	runningChecks: CheckOutcome[];
	failedChecks: CheckOutcome[];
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
	const runningChecks = checks.filter(check => check.state === 'waiting').map(({ name, run }) => ({ name, run }));
	if (runningChecks.length) pending.push({ kind: 'checks-running', checks: runningChecks.map(check => check.name) });
	const failedChecks = checks.filter(check => check.state === 'failed').map(({ name, fact, run }) => ({
		name: fact === 'failure' ? name : `${name} (${fact})`,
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
	return { pending, failed, skipped, runningChecks, failedChecks };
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
			return checks.map(({ name, run }) => {
				const label = run?.workflow ? `${run.workflow} / ${name}` : name;
				const message = waiting ? `Waiting for check ${label}` : `Check failed: ${label}`;
				return run ? { message, runId: run.id } : { message };
			});
		});
	}
	return { pending: messages(findings.pending), failed: messages(findings.failed) };
}

export function stoppedByGateFindings(execution: Execution, findings: GateFinding[]): Execution {
	return { ...execution, reason: gateFindingsReason(findings), gateFindings: findings };
}
