import { Result, Schema } from 'effect';
import type { Parsed } from '@/domain/parsing/schema-result.ts';
import { record } from '@/domain/parsing/schema-result.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { decodeSync, mutableRecord, mutableStruct } from '@/kernel/schema/structs.ts';

export interface WinGetPlan {
	id: string;
	repositoryId: number;
	repository: string;
	releaseId: number;
	tag: string;
	version: string;
	packageIdentifier: string;
	sourceSha: string;
	configurationSha: string;
	files: Record<string, string>;
	digest: string;
	releaseUrl: string;
}

export const winGetSubmissionStates = ['pending', 'open', 'merged', 'closed', 'failed'] as const;
export type WinGetSubmissionState = (typeof winGetSubmissionStates)[number];
const [pendingState, openState, mergedState, closedState, failedState] = winGetSubmissionStates;
export const openWinGetSubmissionStates = [pendingState, openState] as const;
const pullRequestWinGetSubmissionStates = [openState, mergedState, closedState] as const;
export type PullRequestWinGetSubmissionState = (typeof pullRequestWinGetSubmissionStates)[number];

export const winGetSubmissionCheckOutcomes = ['pending', 'failed', 'passed'] as const;
export type WinGetSubmissionCheckOutcome = (typeof winGetSubmissionCheckOutcomes)[number];
export const winGetSubmissionReviewOutcomes = ['changes-requested', 'awaiting-review'] as const;
export type WinGetSubmissionReviewOutcome = (typeof winGetSubmissionReviewOutcomes)[number];
const legacyWinGetSubmissionReviewLabels = ['Changes requested', 'Awaiting review'] as const;
type LegacyWinGetSubmissionReviewLabel = (typeof legacyWinGetSubmissionReviewLabels)[number];

export interface WinGetSubmissionPullRequest {
	number: number;
	url: string;
	head: string;
}
export interface PendingWinGetSubmission {
	plan: WinGetPlan;
	state: typeof pendingState;
	updatedAt: number;
}
export interface PullRequestWinGetSubmission extends WinGetSubmissionPullRequest {
	plan: WinGetPlan;
	state: PullRequestWinGetSubmissionState;
	checks?: WinGetSubmissionCheckOutcome;
	reviews?: WinGetSubmissionReviewOutcome;
	updatedAt: number;
}
export interface FailedWinGetSubmissionWithoutPullRequest {
	plan: WinGetPlan;
	state: typeof failedState;
	reason: string;
	updatedAt: number;
}
export interface FailedWinGetSubmissionWithPullRequest extends WinGetSubmissionPullRequest {
	plan: WinGetPlan;
	state: typeof failedState;
	reason: string;
	updatedAt: number;
}
export type FailedWinGetSubmission = FailedWinGetSubmissionWithoutPullRequest | FailedWinGetSubmissionWithPullRequest;
export type WinGetSubmission = PendingWinGetSubmission | PullRequestWinGetSubmission | FailedWinGetSubmission;

export interface WinGetRelease {
	id: number;
	tag: string;
	name: string;
	publishedAt: number;
}

export interface WinGetPullRequestSnapshot {
	number: number;
	html_url: string;
	head: { sha: string };
	merged_at?: unknown;
	state?: unknown;
}
export interface WinGetCommitCheckRuns {
	total_count: number;
	check_runs: readonly { status: string; conclusion: string | null }[];
}
export interface WinGetCommitStatus {
	state: string;
	total_count: number;
}
export interface WinGetPullRequestReview {
	state?: unknown;
	user?: unknown;
}

const winGetPlanSchema: Schema.Codec<WinGetPlan, unknown> = mutableStruct({
	id: Schema.String,
	repositoryId: Schema.Finite,
	repository: Schema.String,
	releaseId: Schema.Finite,
	tag: Schema.String,
	version: Schema.String,
	packageIdentifier: Schema.String,
	sourceSha: Schema.String,
	configurationSha: Schema.String,
	files: mutableRecord(Schema.String, Schema.String),
	releaseUrl: Schema.String,
	digest: Schema.String,
});
const winGetSubmissionPullRequestFields = { number: Schema.Finite, url: Schema.String, head: Schema.String };
const winGetSubmissionSchema: Schema.Codec<WinGetSubmission, unknown> = Schema.Union([
	mutableStruct({ plan: winGetPlanSchema, state: Schema.Literal(pendingState), updatedAt: Schema.Finite }),
	mutableStruct({
		plan: winGetPlanSchema,
		state: Schema.Literals(pullRequestWinGetSubmissionStates),
		...winGetSubmissionPullRequestFields,
		checks: Schema.optional(Schema.Literals(winGetSubmissionCheckOutcomes)),
		reviews: Schema.optional(Schema.Literals(winGetSubmissionReviewOutcomes)),
		updatedAt: Schema.Finite,
	}),
	mutableStruct({
		plan: winGetPlanSchema,
		state: Schema.Literal(failedState),
		...winGetSubmissionPullRequestFields,
		reason: Schema.String,
		updatedAt: Schema.Finite,
	}),
	mutableStruct({
		plan: winGetPlanSchema,
		state: Schema.Literal(failedState),
		reason: Schema.String,
		updatedAt: Schema.Finite,
	}),
]);
const storedWinGetSubmissionSchema = mutableStruct({
	plan: winGetPlanSchema,
	state: Schema.Literals(winGetSubmissionStates),
	number: Schema.optional(Schema.Finite),
	url: Schema.optional(Schema.String),
	head: Schema.optional(Schema.String),
	checks: Schema.optional(Schema.Literals(winGetSubmissionCheckOutcomes)),
	reviews: Schema.optional(
		Schema.Literals([...winGetSubmissionReviewOutcomes, ...legacyWinGetSubmissionReviewLabels]),
	),
	reason: Schema.optional(Schema.String),
	updatedAt: Schema.Finite,
});
type StoredWinGetSubmission = Decoded<typeof storedWinGetSubmissionSchema>;
const storedWinGetSubmissionDocument = Schema.fromJsonString(storedWinGetSubmissionSchema);

function currentWinGetSubmissionReviewOutcome(
	stored: WinGetSubmissionReviewOutcome | LegacyWinGetSubmissionReviewLabel,
): WinGetSubmissionReviewOutcome {
	return stored === 'Changes requested'
		? 'changes-requested'
		: stored === 'Awaiting review'
		? 'awaiting-review'
		: stored;
}

function currentWinGetSubmissionFields(stored: StoredWinGetSubmission): unknown {
	const { plan, state, number, url, head, checks, reviews, reason, updatedAt } = stored;
	if (state === pendingState) return { plan, state, updatedAt };
	if (state === failedState) {
		return number !== undefined && url !== undefined && head !== undefined
			? { plan, state, number, url, head, reason, updatedAt }
			: { plan, state, reason, updatedAt };
	}
	return {
		plan,
		state,
		number,
		url,
		head,
		...(checks === undefined ? {} : { checks }),
		...(reviews === undefined ? {} : { reviews: currentWinGetSubmissionReviewOutcome(reviews) }),
		updatedAt,
	};
}

export function parseSubmission(document: string): WinGetSubmission {
	return decodeSync(
		winGetSubmissionSchema,
		currentWinGetSubmissionFields(decodeSync(storedWinGetSubmissionDocument, document)),
	);
}

export function submissionBranch(plan: WinGetPlan): string {
	return `winget/${plan.packageIdentifier}/${plan.version}/${plan.digest.slice(0, 16)}`;
}

export function winGetSubmissionId(repositoryId: number, releaseId: number): string {
	return `${repositoryId}:${releaseId}`;
}

export function winGetSubmissionRetryable(submission: WinGetSubmission): boolean {
	return submission.state === failedState || submission.state === pendingState;
}

export function winGetSubmissionOpen(submission: WinGetSubmission): boolean {
	return openWinGetSubmissionStates.some(state => state === submission.state);
}

export function winGetSubmissionPullRequest(submission: WinGetSubmission): WinGetSubmissionPullRequest | undefined {
	return 'number' in submission ? { number: submission.number, url: submission.url, head: submission.head } : undefined;
}

export function failedWinGetSubmission(
	attempted: WinGetSubmission,
	reason: string,
	updatedAt: number,
): FailedWinGetSubmission {
	const pullRequest = winGetSubmissionPullRequest(attempted);
	return pullRequest
		? { plan: attempted.plan, state: failedState, ...pullRequest, reason, updatedAt }
		: { plan: attempted.plan, state: failedState, reason, updatedAt };
}

export function winGetSubmissionFromPullRequest(
	plan: WinGetPlan,
	pullRequest: WinGetPullRequestSnapshot,
	updatedAt: number,
): PullRequestWinGetSubmission {
	return {
		plan,
		number: pullRequest.number,
		url: pullRequest.html_url,
		head: pullRequest.head.sha,
		state: pullRequest.merged_at ? mergedState : pullRequest.state === 'closed' ? closedState : openState,
		updatedAt,
	};
}

const passingCheckRunConclusions = ['success', 'neutral', 'skipped'];

export function winGetSubmissionCheckOutcomeOfCommit(
	checkRuns: WinGetCommitCheckRuns,
	commitStatus: WinGetCommitStatus,
): WinGetSubmissionCheckOutcome {
	const runs = checkRuns.check_runs;
	if (checkRuns.total_count > 100 || commitStatus.state === 'pending' && commitStatus.total_count > 0) return 'pending';
	if (commitStatus.state === 'failure' || commitStatus.state === 'error') return 'failed';
	if (runs.some(run => run.status !== 'completed')) return 'pending';
	if (runs.some(run => !passingCheckRunConclusions.some(conclusion => conclusion === run.conclusion))) return 'failed';
	return runs.length || commitStatus.state === 'success' && commitStatus.total_count > 0 ? 'passed' : 'pending';
}

const decidingReviewStates = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'];

export function winGetSubmissionReviewOutcomeOfPullRequestReviews(
	reviews: readonly WinGetPullRequestReview[],
): Parsed<WinGetSubmissionReviewOutcome> {
	const decidingReviews = reviews.filter(review => decidingReviewStates.some(state => state === review.state));
	return Result.all(
		decidingReviews.map(review =>
			record(review.user).pipe(Result.map((user): [string, string] => [String(user.login), String(review.state)]))
		),
	).pipe(
		Result.map(latestReviewStateByReviewer =>
			[...new Map(latestReviewStateByReviewer).values()].includes('CHANGES_REQUESTED')
				? 'changes-requested'
				: 'awaiting-review'
		),
	);
}
