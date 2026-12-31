import { runIdentity } from '@root/test/support/actions.ts';
import { defined } from '@root/test/support/defined.ts';
import { bearer } from '@root/test/support/http.ts';
import { dispatchedPublishWorkflow, editableConfiguration, widget } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { Effect } from 'effect';
import { Automation } from '@/automation/service.ts';
import { requireReady } from '@/domain/repository.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import { createExecution, inState } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

const version = '1.2.0', operation = 'npm', file = 'npm.yml';

/** Release 1.2.0 of octo/widget is done and its tag exists. Beepboop started npm.yml on that tag. */
export async function tagRun(world: World, workflows: Record<string, object> = {}) {
	const repository = widget(world.github, { version });
	const configuration = editableConfiguration();
	configuration.streams.main.workflows = {
		[operation]: { file, ref: 'refs/tags/v*', needs: ['release'], publications: ['pkg:npm/widget'] },
		...workflows,
	};
	configuration.streams.main.release.workflow.publications = [];
	const sourceSha = world.github.push(repository, {
		'.github/beepboop.json': JSON.stringify(configuration),
		[`.github/workflows/${file}`]: dispatchedPublishWorkflow('npm', 'main', 'begin', '      - run: npm publish\n')
			.replace('operation: release', `operation: ${operation}`),
		'.github/workflows/docs.yml': dispatchedPublishWorkflow('Docs', 'main', 'docs', ''),
	}, 'Publish to npm from the release tag').sha;
	repository.refs.set(`tags/v${version}`, sourceSha);
	const ready = await world.run(
		Automation.use(automation =>
			automation.catalog.discover(repository.name, repository.id).pipe(Effect.flatMap(requireReady))
		),
	);
	const coordinator = world.coordinator(repository);
	const release = await coordinator.enqueue(
		await world.run(createExecution(ready, {
			stream: defaultStreamName,
			operation: 'release',
			trigger: { kind: 'release', sourceSha, version },
			sourceSha,
			version,
		})),
	);
	const store = (execution: Execution) =>
		world.coordinators.instance(String(repository.id)).storage.put(Keys.execution.prefix + execution.id, execution);
	await store(inState({ ...release, attempts: 1 }, 'succeeded'));
	await coordinator.wake();
	const started = () => repository.runs.find(entry => entry.path === `.github/workflows/${file}`);
	for (let waited = 0; waited < 20 && !started(); waited++) await world.wait(1000);
	const executions = async () =>
		(await coordinator.exportJournal())
			.filter(entry => entry.key.startsWith(Keys.execution.prefix))
			.map(entry => decodeExecutionV1(entry.value));
	const execution = defined((await executions()).find(entry => entry.operation === operation));
	const run = defined(started());
	run.status = 'in_progress';
	const identity = runIdentity(repository, run, file);
	return {
		repository,
		coordinator,
		ready,
		release,
		execution,
		run,
		identity,
		executions,
		store,
		begin: async (attempt = 1) =>
			bearer(world, await world.runToken({ ...identity, attempt }))('/api/workflow/begin', {
				executionId: execution.id,
				stream: 'main',
				operation,
			}),
	};
}
