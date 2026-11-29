import type { Status, Tone } from '@/contract/views.ts';
import { executionTone } from '@/contract/views.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import type { Readiness } from '@/domain/repository.ts';
import { readiness } from '@/domain/repository.ts';
import type { DeliveryState, NotificationDelivery } from '@/notifications/notification.ts';
import type { WinGetSubmissionState } from '@/publication/winget/submission.ts';
import { activeStates } from '@/release/domain/execution/states.ts';
import type { ReleaseSetState, releaseSummaries } from '@/release/domain/summaries.ts';
import { checksPolicy, publishesAutomatically, runStateLabel } from '@/release/domain/summaries.ts';

export const submissionTone = {
	pending: 'waiting',
	open: 'active',
	merged: 'ok',
	closed: 'warn',
	failed: 'error',
} as const satisfies Record<WinGetSubmissionState, Tone>;

export const releaseSetTone = {
	succeeded: 'ok',
	attention: 'warn',
	'awaiting-approval': 'waiting',
	'in-progress': 'active',
} as const satisfies Record<ReleaseSetState, Tone>;

export const releaseSetLabels = {
	succeeded: 'succeeded',
	attention: 'needs attention',
	'awaiting-approval': 'waiting for you to publish',
	'in-progress': 'in progress',
} as const satisfies Record<ReleaseSetState, string>;

const deliveryTone = {
	pending: 'waiting',
	delivered: 'ok',
	failed: 'error',
} as const satisfies Record<DeliveryState, Tone>;

export function deliveryStatus(delivery: NotificationDelivery): Status {
	const label = delivery.state === 'delivered'
		? 'Delivered'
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
		return { tone: 'waiting', label: 'Prepared', detail: 'No release execution yet' };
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

export function executionLabel(operation: string): string {
	return operation === prepareOperation
		? 'Preparation execution'
		: operation === releaseOperation
		? 'Release execution'
		: `${operation} execution`;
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
