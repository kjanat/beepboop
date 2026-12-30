import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
	begin,
	commitAll,
	gitOutput,
	materialize,
	runAction,
	runIdentity,
	runRuntime,
} from '@root/test/support/actions.ts';
import type { Repository } from '@root/test/support/github.ts';
import { filesAt } from '@root/test/support/github.ts';
import { bearer, text } from '@root/test/support/http.ts';
import { one } from '@root/test/support/lists.ts';
import { approveRelease, prepareRelease } from '@root/test/support/releases.ts';
import { jsonFile, passChecks, widget, widgetConfiguration } from '@root/test/support/repositories.ts';
import type { SigningKey } from '@root/test/support/signing.ts';
import type { World } from '@root/test/support/world.ts';
import { Effect, Schema, Struct } from 'effect';
import type { ExecutionId } from '@/domain/execution-id.ts';
import type { TagSignerBinding } from '@/domain/refs.ts';
import type { Contract, Decoded, Encoded, ValidationContext } from '@/kernel/schema/structs.ts';
import {
	decodeSync,
	looseStruct,
	mapped,
	mutableArray,
	mutableStruct,
	refined,
	safeDecode,
	schemaIssues,
	strictStruct,
	withValidation,
} from '@/kernel/schema/structs.ts';

export const prepareWorkflow = `\
name: Prepare
on:
  workflow_dispatch:
    inputs:
      beepboop_execution_id:
        required: true
        type: string
jobs:
  prepare:
    runs-on: ubuntu-latest
    steps:
      - run: npm test
`;

const contextFields = mutableStruct({ id: Schema.String, sourceSha: Schema.String });
const refPlan = mutableStruct({
	changes: mutableArray(mutableStruct({
		name: Schema.String,
		expected: Schema.NullOr(Schema.String),
		commit: Schema.String,
		annotated: Schema.Boolean,
		signed: Schema.Boolean,
		object: Schema.optional(Schema.String),
		replaces: Schema.optional(Schema.Boolean),
	})),
	publicKey: Schema.optional(Schema.String),
});
export type PackedRefPlan = Decoded<typeof refPlan>;

export interface PackedSigning {
	key: SigningKey;
	signer?: TagSignerBinding;
}

export interface PackedRelease {
	repository: Repository;
	releaseExecutionId: ExecutionId;
	plan: PackedRefPlan;
	tags: Record<string, string>;
}

export async function packedRelease(
	world: World,
	beforeRefs?: (releaseExecutionId: ExecutionId) => Promise<void>,
	signing?: PackedSigning,
	githubRelease = false,
	companionModule?: string,
	moduleStream = false,
	packageTags = false,
): Promise<PackedRelease> {
	const repository = widget(world.github);
	world.npm.publish('widget', '1.0.0');
	const configuration = decodeSync(
		looseStruct({
			managers: Schema.optional(mutableArray(Schema.String)),
			streams: looseStruct({
				main: looseStruct({
					prepare: looseStruct({}),
					release: looseStruct({ workflow: looseStruct({ publications: mutableArray(Schema.String) }) }),
				}),
			}),
		}),
		JSON.parse(widgetConfiguration()),
	);
	configuration.streams.main.prepare = { workflow: { file: 'prepare.yml' } };
	if (githubRelease) configuration.streams.main.release.workflow.publications.push('github-release:octo/widget');
	configuration.streams.main.release.workflow.refs = {
		phase: 'version',
		prefix: 'v',
		aliases: [],
		signed: signing !== undefined,
	};
	if (signing?.signer) world.env.SIGNER = signing.signer;
	if (packageTags) configuration.streams.main.packageTags = ['pkg:npm/widget'];
	if (companionModule !== undefined) {
		configuration.streams.main.companionModules = [`pkg:golang/${companionModule}`];
		configuration.managers = [...configuration.managers ?? [], 'go'];
		if (moduleStream) {
			configuration.streams.sdk = {
				...configuration.streams.main,
				packages: [`pkg:golang/${companionModule}`],
				mustPublish: [`pkg:golang/${companionModule}`],
				companionModules: [],
				versionSource: { kind: 'tags', prefix: 'go/v' },
				release: {
					...configuration.streams.main.release,
					workflow: {
						...configuration.streams.main.release.workflow,
						publications: [],
						refs: { phase: 'version', prefix: 'go/v', aliases: [], signed: false },
					},
				},
			};
		}
	}
	const pushed = world.github.push(repository, {
		'.github/beepboop.json': jsonFile(configuration, '\t'),
		'.github/workflows/prepare.yml': prepareWorkflow,
		...(companionModule === undefined ? {} : {
			'go/go.mod': `\
module ${companionModule}

go 1.26
`,
		}),
	}, 'Prepare in the workflow');
	const checkout = materialize(filesAt(repository, pushed.sha));
	const scratch = mkdtempSync(join(tmpdir(), 'beepboop-refs-'));
	try {
		world.github.relabel(repository, pushed.sha, checkout.sha);
		passChecks(repository, checkout.sha);
		const api = bearer(world, await world.cliSession());
		const discovered = await api('/api/repositories/discover', { repository: 'octo/widget' });
		if (discovered.status !== 200) throw new Error(`Discover failed ${discovered.status}`);
		const { prepared } = await prepareRelease(api, { repositoryId: repository.id, stream: 'main', version: '1.1.0' });
		if (prepared.status !== 200) throw new Error(`Prepare failed ${prepared.status}`);
		await world.wait(20_000);
		const prepareRun = one(
			repository.runs.filter(run => run.path === '.github/workflows/prepare.yml'),
			'prepare run',
		);
		prepareRun.status = 'in_progress';
		const prepareIdentity = runIdentity(repository, prepareRun, 'prepare.yml');
		const begun = await begin(world, prepareIdentity, text(prepared.body, 'id'), 'main', 'prepare');
		const contextFile = join(scratch, 'context.json');
		writeFileSync(contextFile, begun.context ?? '{}');
		const releaseContext = JSON.stringify({ ...JSON.parse(begun.outputs.context ?? '{}'), contextFile });
		const source = decodeSync(contextFields, JSON.parse(releaseContext));
		if (source.sourceSha !== gitOutput(checkout.dir, ['rev-parse', 'HEAD'])) {
			throw new Error('Checkout drifted from the planned source');
		}
		const environment = join(scratch, 'env');
		const runner = join(scratch, 'runner');
		writeFileSync(environment, '');
		mkdirSync(runner);
		await runRuntime('prepare', {
			EXECUTION_CONTEXT: releaseContext,
			PREPARATION_MODE: 'apply',
			GITHUB_WORKSPACE: checkout.dir,
		});
		await runRuntime('prepare', {
			EXECUTION_CONTEXT: releaseContext,
			PREPARATION_MODE: 'submit',
			GITHUB_WORKSPACE: checkout.dir,
			GITHUB_ENV: environment,
			RUNNER_TEMP: runner,
		});
		const submitted = /^PREPARED_FILE=(.+)$/m.exec(readFileSync(environment, 'utf8'));
		const file = submitted?.[1];
		if (!file) throw new Error('Prepare submit wrote no PREPARED_FILE');
		await runAction(world, 'prepared', prepareIdentity, { PREPARED_FILE: file });
		prepareRun.status = 'completed';
		prepareRun.conclusion = 'success';
		await world.workflowRun(repository, prepareRun, 'success', 'workflow_dispatch');
		await world.wait(1_000);
		const pull = one(repository.pulls, 'version PR');
		const released = commitAll(checkout.dir, 'Release 1.1.0');
		const merged = world.github.merge(repository, pull.number);
		world.github.relabel(repository, merged.sha, released);
		passChecks(repository, released);
		if ((await world.push(repository)).status !== 202) throw new Error('Push was refused');
		await world.wait(1_000);
		const { releaseExecution, approved } = await approveRelease(api, released);
		const releaseExecutionId = releaseExecution.id;
		if (releaseExecution.sourceSha !== released) throw new Error('Release source is not the packed checkout');
		if (text(approved.body, 'state') !== 'ready') throw new Error('Release stayed blocked');
		await world.wait(16_000);
		const releaseWorkflowRun = one(
			repository.runs.filter(run => run.path === '.github/workflows/publish.yml'),
			'release run',
		);
		releaseWorkflowRun.status = 'in_progress';
		const releaseRunIdentity = runIdentity(repository, releaseWorkflowRun, 'publish.yml');
		await begin(world, releaseRunIdentity, releaseExecutionId, 'main', 'release');
		if (beforeRefs) await beforeRefs(releaseExecutionId);
		const planned = await runAction(world, 'refs-plan', releaseRunIdentity, { EXECUTION_ID: releaseExecutionId });
		const planBody = decodeSync(refPlan, JSON.parse(planned.outputs.result ?? ''));
		const tags: Record<string, string> = {};
		for (const change of planBody.changes) {
			const oid = repository.refs.get(`tags/${change.name}`);
			if (!oid) throw new Error(`Missing tag ${change.name}`);
			if (!change.annotated) {
				if (oid !== change.commit) throw new Error(`Tag ${change.name} points at ${oid}`);
				continue;
			}
			const raw = repository.tagObjects.get(oid)?.raw;
			if (!raw) throw new Error(`Missing GitHub tag object for ${change.name}`);
			const file = join(scratch, 'api-tag');
			writeFileSync(file, raw);
			if (gitOutput(checkout.dir, ['hash-object', '-t', 'tag', '-w', file]) !== oid) {
				throw new Error(`Tag ${change.name} differs from its GitHub object`);
			}
			if (gitOutput(checkout.dir, ['rev-parse', `${oid}^{commit}`]) !== change.commit) {
				throw new Error(`Tag ${change.name} resolved to a different commit`);
			}
			if (change.signed && !signing?.key.verifies(checkout.dir, oid)) {
				throw new Error(`Published tag ${change.name} has an invalid signature`);
			}
			tags[change.name] = raw.trimEnd();
		}
		if (githubRelease) {
			await runAction(world, 'publish-release', releaseRunIdentity, { EXECUTION_ID: releaseExecutionId });
		}
		world.npm.publish('widget', '1.1.0');
		await runAction(world, 'report', releaseRunIdentity, {
			EXECUTION_ID: releaseExecutionId,
			PUBLICATIONS: JSON.stringify([
				{ id: 'pkg:npm/widget', manager: 'npm', name: 'widget', version: '1.1.0', outcome: 'succeeded' },
			]),
		});
		releaseWorkflowRun.status = 'completed';
		releaseWorkflowRun.conclusion = 'success';
		await world.workflowRun(repository, releaseWorkflowRun, 'success', 'workflow_dispatch');
		await world.wait(2_000);
		return { repository, releaseExecutionId, plan: planBody, tags };
	} finally {
		rmSync(checkout.dir, { recursive: true, force: true });
		rmSync(scratch, { recursive: true, force: true });
	}
}
