import { expect, test } from 'bun:test';
import { defined } from '@root/test/support/defined.ts';
import { botId, ownerId } from '@root/test/support/github.ts';
import { frozenTagRun } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import type { ExecutionId } from '@/domain/execution-id.ts';
import { createExecution } from '@/release/domain/execution/execution.ts';

let world: World;
eachWorld(created => {
	world = created;
});

test('concurrent tag registrations check each child but queue the parent report behind one release probe', async () => {
	const { run, repository, parent, parentRun, sourceSha, operation, trigger } = await frozenTagRun(world);
	const coordinator = world.coordinator(repository);
	const identity = (runId: number, path: string, event: RunIdentity['event']): RunIdentity => ({
		repositoryId: repository.id,
		repository: repository.name,
		ownerId,
		actorId: botId,
		runId,
		runAttempt: 1,
		sha: sourceSha,
		workflowSha: sourceSha,
		workflowRef: `${repository.name}/${path}@${run.identity.ref}`,
		ref: run.identity.ref,
		event,
		reusableWorkflowSha: null,
		deploymentEnvironment: null,
	});
	const release = identity(parentRun.id, parentRun.path, 'workflow_dispatch');
	await coordinator.register(parent.id, release);
	const template = defined(repository.runs.find(entry => entry.id === trigger.runId));
	const children: { id: ExecutionId; identity: RunIdentity }[] = [];
	for (const runId of [9002, 9003, 9004, 9005]) {
		repository.runs.push({ ...template, id: runId });
		const child = await world.run(createExecution(run.ready, {
			stream: parent.stream,
			operation,
			trigger: { kind: 'observed', runId },
			sourceSha,
			observed: true,
		}));
		await coordinator.enqueue(child);
		children.push({ id: child.id, identity: identity(runId, template.path, 'push') });
	}

	// Charge simulated latency only for release reads. A second reconciliation
	// under the same lock would delay the queued report by another 250 ms.
	const reads: number[] = [];
	world.network.serve('api.github.com', request => {
		const match = /\/actions\/runs\/(\d+)$/.exec(new URL(request.url).pathname);
		if (match) {
			const runId = Number(match[1]);
			reads.push(runId);
			if (runId === parentRun.id) world.advance(250);
		}
		return world.github.handle(request);
	});
	const register = () => children.map(child => coordinator.register(child.id, child.identity));
	const waiting = Promise.allSettled(register());
	// This duplicate request expires in the queue while the first probe owns the lock.
	const retry = defined(children[0]);
	const expired = Promise.allSettled([coordinator.register(retry.id, retry.identity, Date.now() + 100)]);
	const queuedAt = Date.now();
	const reported = await coordinator.report(parent.id, release, [], []);
	expect(Date.now() - queuedAt).toBe(250);
	expect(reported.state).toBe('running');
	expect(await expired).toMatchObject([{
		status: 'rejected',
		reason: { message: 'Workflow registration timed out. Retry the request.' },
	}]);
	for (const result of await waiting) {
		expect(result).toMatchObject({ status: 'rejected', reason: { problem: { reason: 'release-workflow-running' } } });
	}
	expect(reads.sort((a, b) => a - b)).toEqual([parentRun.id, 9002, 9003, 9004, 9005]);
	// A later wave must check again, even if the release becomes successful immediately.
	parentRun.status = 'completed';
	parentRun.conclusion = 'success';
	reads.length = 0;
	for (const bound of await Promise.all(register())) {
		expect(bound).toMatchObject({ state: 'running', dependencies: [parent.id] });
	}
	expect(reads.sort((a, b) => a - b)).toEqual([parentRun.id, 9002, 9003, 9004, 9005]);
});
