import { Cause, Effect, Exit } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import { CoordinatorClient } from '@/automation/coordinator-client.ts';
import { registrationTiming } from '@/automation/registration.ts';
import { applicationLayerFromUnparsedBindings } from '@/automation/service.ts';
import { configurationSchema } from '@/domain/configuration/schema.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { decodeExecutionV1 } from '@/release/adapters/codecs/execution-v1.ts';
import { Keys } from '@/release/adapters/do/keys.ts';
import type { CoordinatorBindings } from '@/server/durable/automation-coordinator.ts';
import { AutomationCoordinator } from '@/server/durable/automation-coordinator.ts';

const sha = 'a'.repeat(40);
const workflow = { file: 'build.yml', ref: 'refs/heads/main' };
const identity: RunIdentity = {
	repository: 'octo/widget',
	repositoryId: 1,
	ownerId: 2,
	actorId: 2,
	runId: 42,
	runAttempt: 1,
	sha,
	workflowSha: sha,
	reusableWorkflowSha: null,
	workflowRef: `octo/widget/.github/workflows/build.yml@${workflow.ref}`,
	ref: workflow.ref,
	event: 'workflow_dispatch',
	deploymentEnvironment: null,
};

export class RegistrationCoordinator extends AutomationCoordinator {
	readonly #reading = Promise.withResolvers<void>();
	#interrupted = false;
	#finished?: Promise<boolean>;

	constructor(ctx: DurableObjectState, env: CoordinatorBindings) {
		const github: Fetcher = async (input, init) => {
			const path = new URL(String(input)).pathname;
			switch (path) {
				case '/repos/octo/widget/installation':
					return Response.json({ id: 3, account: { id: 2, login: 'octo' }, suspended_at: null });
				case '/app/installations/3/access_tokens':
					return Response.json({ token: 'test' });
				case '/repos/octo/widget':
					return Response.json({
						id: 1,
						full_name: 'octo/widget',
						owner: { id: 2 },
						default_branch: 'main',
						private: true,
					});
				case '/repos/octo/widget/actions/runs/42': {
					// A late successful GitHub response must not bind an interrupted registration.
					const signal = init?.signal;
					if (!signal) throw new Error('GitHub run lookup received no cancellation signal');
					signal.throwIfAborted();
					this.#reading.resolve();
					await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }));
					this.#interrupted = true;
					return Response.json({
						id: 42,
						repository: { id: 1 },
						display_title: 'Build',
						path: '.github/workflows/build.yml',
						event: 'workflow_dispatch',
						status: 'in_progress',
						conclusion: null,
						head_sha: sha,
						head_branch: 'main',
						run_attempt: 1,
					});
				}
				default:
					throw new Error(`Unexpected GitHub request ${path}`);
			}
		};
		super(ctx, env, applicationLayerFromUnparsedBindings(env, undefined, github));
	}

	async seed() {
		const execution = decodeExecutionV1({
			id: 'build',
			repositoryId: 1,
			repository: identity.repository,
			stream: 'main',
			operation: 'build',
			trigger: { kind: 'schedule', tick: 1 },
			configuration: decodeSync(configurationSchema, { streams: { main: { workflows: { build: workflow } } } }),
			configurationSha: sha,
			sourceSha: sha,
			presetShas: {},
			workflow,
			dependencies: [],
			attempts: 1,
			publications: [],
			artifacts: [],
			state: 'dispatching',
			dispatchedAt: 1,
			createdAt: 1,
			updatedAt: 1,
		});
		await this.ctx.storage.put(Keys.execution.prefix + execution.id, execution);
		return execution.id;
	}
	reading() {
		return this.#reading.promise;
	}
	override register(...args: Parameters<AutomationCoordinator['register']>) {
		const registration = super.register(...args);
		this.#finished = registration.then(() => false, () => this.#interrupted);
		return registration;
	}
	async interrupted() {
		return this.#finished;
	}
}

export async function interruptedRegistration(coordinator: DurableObjectStub<RegistrationCoordinator>) {
	const id = await coordinator.seed();
	const before = await coordinator.exportJournal();
	const controller = new AbortController();
	const deadline = Date.now() + registrationTiming.workMs;
	const registration = Effect.runPromiseExit(
		CoordinatorClient.use(client => client.register(identity.repositoryId, id, identity, deadline)).pipe(
			Effect.provide(CoordinatorClient.layer(() => coordinator)),
		),
		{ signal: controller.signal },
	);
	await Promise.race([coordinator.reading(), registration]);
	controller.abort();
	const exit = await registration;
	// The client can finish interrupting before the coordinator has unwound its work.
	const interrupted = await coordinator.interrupted();
	const execution = await coordinator.execution(id);
	return Response.json({
		interrupted: Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause) && interrupted,
		state: execution?.state,
		runId: execution?.runId ?? null,
		unchanged: JSON.stringify(await coordinator.exportJournal()) === JSON.stringify(before),
	});
}
