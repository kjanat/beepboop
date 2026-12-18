import { defined } from '@root/test/support/defined.ts';
import { executionIdOf } from '@root/test/support/execution-ids.ts';
import { bearer } from '@root/test/support/http.ts';
import { editableConfiguration, runWorkflow, widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { Automation } from '@/automation/service.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { createExecution, inState } from '@/release/domain/execution/execution.ts';
import { executionTriggerKey } from '@/release/domain/execution/trigger.ts';

export const tagObserver = {
	file: 'release.yml',
	mode: 'observe',
	ref: 'refs/tags/v*',
	publications: ['pkg:npm/widget'],
};

export async function beginTagRun(
	world: World,
	bindings: Record<string, typeof tagObserver & { needs?: string[] }>,
	file = 'release.yml',
) {
	const repository = widget(world.github, { version: '1.2.0' });
	const config = editableConfiguration();
	config.streams.main.workflows = bindings;
	config.streams.main.release.workflow.ref = 'refs/tags/v1.2.0';
	config.streams.main.release.workflow.publications = [];
	const sha = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(config),
		'.github/workflows/release.yml': `\
name: Release
${runWorkflow("{ push: { tags: ['v*'] } }", 'npm publish')}`,
	}, 'Configure tag observation').sha;
	repository.refs.set('tags/v1.2.0', sha);
	const ready = await world.run(
		Automation.use(automation =>
			automation.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const runId = 9001;
	repository.runs.push({
		id: runId,
		path: `.github/workflows/${file}`,
		event: 'push',
		headSha: sha,
		headBranch: 'v1.2.0',
		status: 'in_progress',
		conclusion: null,
		attempt: 1,
		title: 'Release',
		inputs: {},
	});
	const identity = { repository, runId, file, sha, event: 'push', ref: 'refs/tags/v1.2.0' };
	return {
		repository,
		identity,
		ready,
		begin: async (operation?: string, version?: string, attempt = 1) => {
			const api = bearer(world, await world.runToken({ ...identity, attempt }));
			return api('/api/workflow/begin', { stream: 'main', operation, version });
		},
		executions: async () =>
			(await world.coordinator(repository).exportJournal())
				.filter(entry => entry.key.startsWith(Keys.execution.prefix))
				.map(entry => decodeExecutionV1(entry.value)),
	};
}

export async function frozenTagRun(world: World) {
	const operation = 'observe-release-2';
	const run = await beginTagRun(world, { [operation]: { ...tagObserver, needs: ['release'] } });
	const { repository, ready } = run;
	const trigger = { kind: 'observed', runId: 9001 } as const;
	const historicalId = executionIdOf(
		await sha256Hex(JSON.stringify([
			repository.id,
			defaultStreamName,
			'release',
			executionTriggerKey(trigger),
		])),
	);
	const stream = defaultStreamName, sourceSha = ready.sha, version = '1.2.0';
	const historical = await world.run(createExecution(ready, { stream, operation, trigger, sourceSha, observed: true }));
	const parent = await world.run(createExecution(ready, {
		stream,
		operation: 'release',
		trigger: { kind: 'release', sourceSha, version },
		sourceSha,
		version,
	}));
	const coordinator = world.coordinators.instance(String(repository.id));
	await coordinator.startupFinished();
	const storage = coordinator.storage;
	await storage.put(Keys.execution.prefix + historicalId, { ...historical, id: historicalId, dependencies: [] });
	const parentRun = {
		...defined(repository.runs.find(entry => entry.id === trigger.runId)),
		id: 9000,
		path: '.github/workflows/publish.yml',
		event: 'workflow_dispatch',
	};
	repository.runs.push(parentRun);
	await storage.put(
		Keys.execution.prefix + parent.id,
		inState({
			...parent,
			attempts: 1,
			runId: parentRun.id,
			runAttempt: 1,
		}, 'running'),
	);

	return { run, repository, trigger, historicalId, operation, sourceSha, version, parent, parentRun };
}
