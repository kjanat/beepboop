import type { Status, Tone } from '@/contract/views';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import type { Readiness } from '@/domain/repository';
import { readiness } from '@/domain/repository';
import type { DeliveryState, NotificationDelivery } from '@/notifications/notification.ts';
import type { Publication } from '@/publication/publication.ts';
import type { WinGetSubmission } from '@/publication/winget/submission.ts';
import type { ExecutionState } from '@/release/domain/execution/types.ts';
import type { ReleaseSetState, releaseSummaries } from '@/release/domain/summaries.ts';
import { activeStates, checksPolicy, publishesAutomatically, runStateLabel } from '@/release/domain/summaries.ts';

export const executionTone = {
	pending: 'waiting',
	'awaiting-approval': 'warn',
	blocked: 'warn',
	ready: 'active',
	dispatching: 'active',
	running: 'active',
	verifying: 'waiting',
	succeeded: 'ok',
	failed: 'error',
	cancelled: 'error',
	uncertain: 'warn',
} as const satisfies Record<ExecutionState, Tone>;

export const publicationTone = {
	waiting: 'waiting',
	pending: 'waiting',
	'rate-limited': 'waiting',
	succeeded: 'ok',
	failed: 'error',
	cancelled: 'error',
	uncertain: 'warn',
	skipped: 'neutral',
} as const satisfies Record<Publication['outcome'] | 'waiting', Tone>;

export const submissionTone = {
	pending: 'waiting',
	open: 'active',
	merged: 'ok',
	closed: 'warn',
	failed: 'error',
} as const satisfies Record<WinGetSubmission['state'], Tone>;

export const releaseSetTone = {
	succeeded: 'ok',
	'needs attention': 'warn',
	'waiting for you to publish': 'waiting',
	'in progress': 'active',
} as const satisfies Record<ReleaseSetState, Tone>;

const deliveryTone = {
	pending: 'waiting',
	sending: 'active',
	delivered: 'ok',
	failed: 'error',
} as const satisfies Record<DeliveryState, Tone>;

export function deliveryStatus(delivery: NotificationDelivery): Status {
	const label = delivery.state === 'delivered'
		? 'Delivered'
		: delivery.state === 'sending'
		? `Sending (${delivery.attempts})`
		: delivery.state === 'failed'
		? 'Failed'
		: `Retrying (${delivery.attempts})`;
	return { tone: deliveryTone[delivery.state], label };
}

export function shownReason(reason: string | undefined): string | undefined {
	return reason?.replace(/\b[0-9a-f]{32,64}\b/g, id => id.slice(0, 12));
}

function releaseState(release: ReturnType<typeof releaseSummaries>[number]): Status {
	const { latest } = release;
	if (publishesAutomatically(latest)) {
		return { tone: 'active', label: shownReason(latest.reason) ?? runStateLabel(latest), detail: checksPolicy };
	}
	if (latest.state === 'awaiting-approval') return { tone: 'warn', label: 'Waiting for you to publish' };
	if (release.attention) return { tone: 'warn', label: 'Needs attention' };
	if (activeStates.includes(latest.state)) return { tone: 'active', label: 'In progress' };
	if (latest.state === 'pending') return { tone: 'waiting', label: 'Waiting to start' };
	if (release.publications.length && release.verified === release.publications.length) {
		return { tone: 'ok', label: release.version ? `✓ ${release.version}` : '✓' };
	}
	if (release.publishing) return { tone: 'active', label: 'Publishing' };
	if (latest.state === 'succeeded' && latest.operation === prepareOperation) {
		return { tone: 'waiting', label: 'Prepared', detail: 'No publication run yet' };
	}
	return { tone: executionTone[latest.state], label: runStateLabel(latest) };
}

export function releaseStatus(release: ReturnType<typeof releaseSummaries>[number]): Status {
	const status = releaseState(release);
	const count = release.publications.length
		? `${release.verified} of ${release.publications.length} required publications verified`
		: 'No required publications are configured for this stream. Workflow success alone does not establish release completeness.';
	return { ...status, detail: status.detail ? `${status.detail}\n${count}` : count };
}

export function runLabel(operation: string): string {
	return operation === prepareOperation
		? 'Preparation run'
		: operation === releaseOperation
		? 'Release run'
		: `${operation} run`;
}

const repositoryStatuses = {
	ready: { tone: 'ok', label: 'Configured' },
	suspended: { tone: 'warn', label: 'App access unavailable' },
	unconfigured: { tone: 'neutral', label: 'Not configured' },
	invalid: { tone: 'warn', label: 'Setup needed' },
} as const satisfies Record<Readiness['kind'], Status>;

export function repositoryStatus(repository: RepositoryRecord): Status {
	return repositoryStatuses[readiness(repository).kind];
}

export function destinationStatus(enabled: boolean): Status {
	return enabled ? { tone: 'ok', label: 'Enabled' } : { tone: 'neutral', label: 'Paused' };
}
