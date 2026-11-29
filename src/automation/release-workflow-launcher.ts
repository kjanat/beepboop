import { Context, Effect, Layer } from 'effect';
import { fromPromise } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { ExecutionId } from '@/release/domain/execution/execution-id.ts';

export interface ReleaseWorkflowParams {
	repositoryId: number;
	preparationId: string;
}

export type ReleaseWorkflowStatus = 'active' | 'complete' | 'interrupted';

const releaseWorkflowStatuses = {
	queued: 'active',
	running: 'active',
	paused: 'active',
	waiting: 'active',
	waitingForPause: 'active',
	rollingBack: 'active',
	unknown: 'active',
	complete: 'complete',
	errored: 'interrupted',
	terminated: 'interrupted',
} as const satisfies Record<InstanceStatus['status'], ReleaseWorkflowStatus>;

export function releaseWorkflowStatus(status: InstanceStatus['status']): ReleaseWorkflowStatus {
	return releaseWorkflowStatuses[status];
}

export interface ReleaseWorkflowInstance {
	readonly status: Effect.Effect<ReleaseWorkflowStatus, DomainError>;
	readonly notify: (execution: ExecutionId) => Effect.Effect<void, DomainError>;
	readonly restart: Effect.Effect<void, DomainError>;
}

export class ReleaseWorkflowLauncher extends Context.Service<ReleaseWorkflowLauncher, {
	readonly create: (id: string, params: ReleaseWorkflowParams) => Effect.Effect<void, DomainError>;
	readonly get: (id: string) => Effect.Effect<ReleaseWorkflowInstance, DomainError>;
}>()('beepboop/automation/ReleaseWorkflowLauncher') {
	static layer(binding: () => Workflow<ReleaseWorkflowParams>): Layer.Layer<ReleaseWorkflowLauncher> {
		return Layer.succeed(ReleaseWorkflowLauncher, {
			create: (id, params) => fromPromise(() => binding().create({ id, params })).pipe(Effect.asVoid),
			get: id =>
				fromPromise(() => binding().get(id)).pipe(Effect.map((instance): ReleaseWorkflowInstance => ({
					status: fromPromise(() => instance.status()).pipe(Effect.map(status => releaseWorkflowStatus(status.status))),
					notify: execution => fromPromise(() => instance.sendEvent({ type: execution, payload: {} })),
					restart: fromPromise(() => instance.restart()),
				}))),
		});
	}
}
