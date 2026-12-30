import { beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { begin, runAction, runIdentity } from '@root/test/support/actions.ts';
import { discoveredWidget } from '@root/test/support/client.ts';
import { defined } from '@root/test/support/defined.ts';
import { executionIdOf, operationOf } from '@root/test/support/execution-ids.ts';
import type { ExecutionChanges } from '@root/test/support/executions.ts';
import { inAnyState } from '@root/test/support/executions.ts';
import { ownerId } from '@root/test/support/github.ts';
import type { Api } from '@root/test/support/http.ts';
import { bearer, text } from '@root/test/support/http.ts';
import { packedRelease } from '@root/test/support/packed-release.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { prepareReleaseSet, releaseSet } from '@root/test/support/release-sets.ts';
import { approveRelease, only, prepareRelease, releaseExecutions } from '@root/test/support/releases.ts';
import { editableConfiguration, jsonFile, npmManifest, passChecks, widget } from '@root/test/support/repositories.ts';
import { fakeSigner, signingKey } from '@root/test/support/signing.ts';
import { streamName } from '@root/test/support/streams.ts';
import { beginTagRun, tagObserver } from '@root/test/support/tag-run.ts';
import { eachWorld, origin, World } from '@root/test/support/world.ts';
import { experimental_AstroContainer } from 'astro/container';
import { Effect, Schema } from 'effect';
import { Window } from 'happy-dom';
import { ProjectionBackfill } from '@/automation/projection-backfill.ts';
import { Automation } from '@/automation/service.ts';
import { Store } from '@/automation/store.ts';
import { routes } from '@/contract/routes.ts';
import { recoveryActionLabels } from '@/contract/views.ts';
import { mergeApprover } from '@/domain/execution-approvers.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import { requireReady } from '@/domain/repository.ts';
import { fileSource } from '@/domain/version-tags.ts';
import { decodeSync, mutableRecord, mutableStruct } from '@/kernel/schema/structs.ts';
import { releaseScope } from '@/release/domain/cancellation.ts';
import { createExecution, inState, runFailedNote } from '@/release/domain/execution/execution.ts';
import { cancelledBy } from '@/release/domain/execution/transitions.ts';
import { parseExecutionTrigger } from '@/release/domain/execution/trigger.ts';
import type { Execution, ExecutionCommonFields } from '@/release/domain/execution/types.ts';
import { executionId, releaseEventId } from '@/release/domain/identity-keys.ts';
import type { CompletedRelease } from '@/release/domain/summaries.ts';
import {
	canCancelRelease,
	checksPolicy,
	executionStateLabel,
	releaseAttention,
	releaseSetSummaries,
	releaseSummaries,
} from '@/release/domain/summaries.ts';
import { loaders } from '@/server/loaders.ts';
import { dashboard, executionCard, pipeline } from '@/server/views/executions.ts';
import { overview } from '@/server/views/overview.ts';
import { releaseStatus } from '@/server/views/tone.ts';
import { packageDestinations } from '@/ui/destinations.ts';

const github = 'https://github.com/octo/widget';
const operator = { kind: 'admin' as const, subject: String(ownerId) };
/** Every scenario releases version 1.1.0 of the npm package `widget`. */
const widgetVersion = '1.1.0';
const npmWidget = { manager: 'npm' as const, name: 'widget', id: 'pkg:npm/widget', version: widgetVersion };

let world: World;
eachWorld(created => {
	world = created;
});

// Releasing widget 1.1.0 through the API and the fake GitHub

async function client(): Promise<Api> {
	return bearer(world, await world.cliSession());
}

/** The version PR for 1.1.0 is open. `configure` changes the main stream before that. */
async function versionPullRequest(
	configure?: (stream: ReturnType<typeof editableConfiguration>['streams']['main']) => void,
) {
	const repository = widget(world.github);
	const api = await client();
	world.npm.publish('widget', '1.0.0');
	if (configure) {
		const configuration = editableConfiguration();
		configure(configuration.streams.main);
		world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Configure release');
		passChecks(repository, world.github.head(repository));
	}
	const discovery = await api('/api/repositories/discover', { repository: repository.name });
	const { plan, prepared } = await prepareRelease(api, {
		repositoryId: repository.id,
		stream: 'main',
		version: widgetVersion,
	});
	await world.wait(20_000);
	return { api, repository, pull: defined(repository.pulls[0]), replies: { discovery, plan, prepared } };
}

/** The version PR is merged and its checks pass. The release waits for approval. */
async function mergedVersion() {
	const { api, repository, pull } = await versionPullRequest();
	const { sha } = world.github.merge(repository, pull.number);
	passChecks(repository, sha);
	expect((await world.push(repository)).status).toBe(202);
	await world.wait(1_000);
	const release = await only(api, 'release');
	return { api, repository, sha, release };
}

async function startPublisher(repository: ReturnType<typeof widget>, id: string) {
	await world.wait(16_000);
	const workflow = defined(repository.runs.at(-1));
	workflow.status = 'in_progress';
	const identity = runIdentity(repository, workflow, 'publish.yml');
	const begun = await begin(world, identity, id, 'main', 'release');
	return {
		identity,
		begun,
		report: (publications: unknown[]) =>
			runAction(world, 'report', identity, { EXECUTION_ID: id, PUBLICATIONS: JSON.stringify(publications) }),
		async end(conclusion: 'success' | 'cancelled') {
			workflow.status = 'completed';
			workflow.conclusion = conclusion;
			await world.workflowRun(repository, workflow, conclusion, 'workflow_dispatch');
			await world.wait(2_000);
		},
	};
}

/** The version commit is pushed and approved. The release workflow is running. */
async function publishingWidget(files: Record<string, string> = {}) {
	const session = await world.cliSession();
	const api = bearer(world, session);
	const repository = await discoveredWidget(world, session);
	const { sha } = world.github.push(repository, {
		'package.json': npmManifest('widget', widgetVersion),
		...files,
	}, 'Release widget');
	passChecks(repository, sha);
	await world.push(repository);
	await world.wait(1_000);
	const { releaseExecution } = await approveRelease(api, sha);
	const publisher = await startPublisher(repository, releaseExecution.id);
	return { api, repository, releaseExecution, publisher };
}

/** The release workflow finished and reported `outcome`. With `published`, npm has the package too. */
async function finishedRelease(outcome: 'pending' | 'skipped' | 'cancelled', published = false) {
	const { api, repository, releaseExecution, publisher } = await publishingWidget();
	await publisher.report([{ ...npmWidget, outcome }]);
	if (published) world.npm.publish('widget', widgetVersion);
	await publisher.end(outcome === 'cancelled' ? 'cancelled' : 'success');
	return { api, repository, releaseExecution, finished: await only(api, 'release') };
}

async function repositoryRecord(id: number): Promise<RepositoryRecord> {
	return defined(await Effect.runPromise(new Store(world.db).repositories.get(id)));
}

// Sample runs for tests that only look at how runs are shown

const outcomes = {
	published: ['pending', true],
	waitingForNpm: ['pending', false],
	skipped: ['skipped', false],
} as const;
type SampleName = keyof typeof outcomes;
interface Sample {
	/** The release run after its workflow finished. */
	finished: Execution;
	/** The same run before it was approved. */
	unapproved: Execution;
	record: RepositoryRecord;
}
const samples = new Map<SampleName, Sample>();

/** Real runs, recorded once. A test can change its copy. */
function sample(name: SampleName): Sample {
	return structuredClone(defined(samples.get(name)));
}

beforeAll(async () => {
	for (const name of ['published', 'waitingForNpm', 'skipped'] as const) {
		world = await World.create();
		try {
			const [outcome, published] = outcomes[name];
			const { finished, releaseExecution: unapproved, repository } = await finishedRelease(outcome, published);
			samples.set(name, { finished, unapproved, record: await repositoryRecord(repository.id) });
		} finally {
			await world.dispose();
		}
	}
});

/** Makes runs that look like `base`. `at` orders them in time. */
function runFrom(base: Execution, start = 0) {
	return (id: string, at: number, { state = base.state, ...changes }: ExecutionChanges): Execution => ({
		...inAnyState(base, state),
		id: executionIdOf(id),
		createdAt: start + at,
		updatedAt: start + at,
		...changes,
	});
}

function releaseGroup(workflowId: string, group: string, mustPublish: string[] = [], operationCount = 2) {
	return { workflowId, preparationId: executionIdOf(workflowId), group, mustPublish, operationCount };
}

function automaticRelease(run: Execution): Execution {
	const configuration = structuredClone(run.configuration);
	defined(configuration.streams[run.stream]).release.publishWhen = 'version-commit-pushed';
	return { ...run, configuration };
}

// What Beepboop shows

const ids = (runs: readonly Execution[]) => runs.map(run => String(run.id));
const summary = (...runs: Execution[]) => defined(releaseSummaries(runs)[0]);
const label = (...runs: Execution[]) => releaseStatus(summary(...runs)).label;
const card = (run: Execution) => executionCard(run, Date.now());
const needing = (runs: readonly Execution[], completed: readonly CompletedRelease[] = []) => [
	...releaseAttention(runs, completed).needing,
];

function overviewData(readable: Execution[], records: RepositoryRecord[] = [], completed: CompletedRelease[] = []) {
	return {
		section: 'overview' as const,
		completed,
		repositories: { readable: records, unreadable: [] },
		executions: { readable, unreadable: [] },
	};
}

type Component = Parameters<experimental_AstroContainer['renderToString']>[0];
const componentModule = mutableStruct({
	default: Schema.declare<Component>((value): value is Component => typeof value === 'function'),
});

async function renderPage(
	name: 'Overview' | 'Executions' | 'ReleaseSummary',
	props: Record<string, unknown>,
	path = '/runs',
) {
	const loaded: unknown = await import(join(import.meta.dir, `../../src/components/${name}.astro`));
	const container = await experimental_AstroContainer.create();
	const html = await container.renderToString(decodeSync(componentModule, loaded).default, {
		props,
		request: new Request(origin + path),
	});
	const page = new Window();
	const { document } = page;
	document.body.innerHTML = html;
	const all = (selector: string) => [...document.querySelectorAll(selector)];
	const words = (selector: string) => all(selector).map(element => element.textContent.replace(/\s+/g, ' ').trim());
	const links = (selector: string) => all(selector).map(link => link.getAttribute('href'));
	return { document, all, words, links, [Symbol.asyncDispose]: () => page.happyDOM.close() };
}

function runsPage(readable: Execution[], options = {}) {
	const data = {
		section: 'executions',
		now: Date.now(),
		executions: { readable, unreadable: [] },
		repositories: [],
		...options,
	};
	return renderPage('Executions', { data });
}

const releaseBadge = '.release-pipeline > header .badge';

// Tests

describe('releasing through a version PR', () => {
	const approval = ({ id }: Execution, sourceSha: string) => ({ id, sourceSha });

	test('the version PR changes the version in package.json', async () => {
		const { repository, pull, replies } = await versionPullRequest();
		expect(replies.discovery).toMatchObject({ status: 200, body: { name: repository.name } });
		expect(replies.plan.status).toBe(200);
		expect(replies.prepared).toMatchObject({ status: 200, body: { state: 'ready' } });
		expect(world.github.file(repository, 'package.json', pull.head.sha)).toContain('"version": "1.1.0"');
	});

	test('merging the version PR asks for approval, with no checks in the way', async () => {
		const { api, release, sha } = await mergedVersion();
		expect(release).toMatchObject({ state: 'awaiting-approval', sourceSha: sha });
		const readiness = await api('/api/executions/approval-readiness', { id: release.id });
		expect(readiness.body).toEqual({ pending: [], failed: [], blocked: [] });
	});

	test('approval readiness answers 502 when GitHub cannot report the checks', async () => {
		const { api, release } = await mergedVersion();
		world.network.serve(
			'api.github.com',
			request =>
				new URL(request.url).pathname.endsWith('/status')
					? new Response(null, { status: 500 })
					: world.github.handle(request),
		);
		expect((await api('/api/executions/approval-readiness', { id: release.id })).status).toBe(502);
	});

	test('approval starts the release workflow for that run', async () => {
		const { api, repository, release, sha } = await mergedVersion();
		expect(await api('/api/executions/publish', approval(release, sha))).toMatchObject({ body: { state: 'ready' } });
		const { begun } = await startPublisher(repository, release.id);
		expect(world.github.dispatches[0]?.inputs.beepboop_execution_id).toBe(release.id);
		expect(begun.outputs['execution-id']).toBe(release.id);
		expect(JSON.parse(begun.outputs.context ?? '{}')).toMatchObject({ state: 'running' });
	});

	test('the workflow log repeats the configuration warnings of the repository', async () => {
		const { api, repository, release, sha } = await mergedVersion();
		await api('/api/executions/publish', approval(release, sha));
		const addFinding = world.db.prepare(
			"UPDATE repositories SET document=json_insert(document,'$.findings[#]',json(?)) WHERE id=?",
		);
		for (
			const [code, path, message] of [
				['deprecated-key', '.github/beepboop.json', 'Use streams.main.release.'],
				['deprecated-begin-operation', '.github/workflows/mirror.yml', 'Use operation release.'],
			] as const
		) {
			const finding = { code, message, severity: 'warning', subject: { kind: 'file', path } };
			await addFinding.bind(JSON.stringify(finding), repository.id).run();
		}
		const { begun } = await startPublisher(repository, release.id);
		expect(begun.logs.filter(line => line.startsWith('::warning'))).toEqual([
			'::warning file=.github/beepboop.json::Use streams.main.release.',
			'::warning file=.github/workflows/mirror.yml::Use operation release.',
		]);
	});

	test('a workflow token comes with the bot as Git author and committer', async () => {
		const { releaseExecution: { id }, publisher } = await publishingWidget();
		const { outputs, logs } = await runAction(world, 'token', publisher.identity, {
			EXECUTION_ID: id,
			PERMISSIONS: '{"contents":"read"}',
		});
		const name = outputs['bot-login'], email = outputs['bot-email'];
		expect(name).toMatch(/\[bot\]$/);
		expect(JSON.parse(outputs['git-identity'] ?? '')).toEqual({
			GIT_AUTHOR_NAME: name,
			GIT_AUTHOR_EMAIL: email,
			GIT_COMMITTER_NAME: name,
			GIT_COMMITTER_EMAIL: email,
		});
		expect(outputs.gitId).toBe(outputs['git-identity']);
		expect(logs.join('\n')).not.toContain('::warning::The gitId output');
	});

	test('a finished release sends one release event for the merged commit', async () => {
		const { api, repository, release, sha } = await mergedVersion();
		await api('/api/executions/publish', approval(release, sha));
		const { report, end } = await startPublisher(repository, release.id);
		world.npm.publish('widget', widgetVersion);
		const tag = 'v1.1.0';
		const receipt = await report([
			{ ...npmWidget, outcome: 'succeeded' },
			{
				manager: 'github-release',
				id: `github-release:${repository.name}`,
				name: repository.name,
				version: tag,
				outcome: 'succeeded',
			},
		]);
		expect(receipt.outputs.result).toContain('"outcome":"succeeded"');
		expect((await only(api, 'release')).release).toMatchObject({ tag, commit: sha });
		await end('success');
		const released = await only(api, 'release');
		expect(released.state).toBe('succeeded');
		const journal = await world.coordinator(repository).exportJournal();
		expect(journal.filter(({ key }) => key.startsWith('release-event:'))).toMatchObject([{
			key: `release-event:${releaseEventId({ ...released, version: widgetVersion })}`,
			value: { release: { tag, commit: sha } },
		}]);
	});
});

describe('pushes while 1.1.0 is being published', () => {
	async function publishingWithChangelog() {
		const configuration = editableConfiguration();
		configuration.streams.main.versionFiles = [{
			path: 'CHANGELOG.md',
			format: 'text',
			pattern: '^# (?<version>\\d+\\.\\d+\\.\\d+)',
		}];
		const release = await publishingWidget({
			'.github/beepboop.json': jsonFile(configuration),
			'CHANGELOG.md': '# 1.1.0\n',
		});
		const push = async (files: Record<string, string>, message: string) => {
			const { sha } = world.github.push(release.repository, files, message);
			passChecks(release.repository, sha);
			await world.push(release.repository);
			await world.wait(2_000);
			return sha;
		};
		return { ...release, push };
	}

	test('a push that only edits the notes leaves the release on the approved commit', async () => {
		const { api, publisher, releaseExecution: { id, sourceSha }, push } = await publishingWithChangelog();
		await push({ 'CHANGELOG.md': '# 1.1.0\n\nFix a typo\n' }, 'Fix a typo');
		expect((await only(api, 'release')).id).toBe(id);

		await publisher.report([{ ...npmWidget, outcome: 'pending' }]);
		await publisher.end('success');
		await push({ 'CHANGELOG.md': '# 1.1.0\n\nAdd an example\n' }, 'Add an example');
		expect(await only(api, 'release')).toMatchObject({ sourceSha, state: 'verifying' });

		world.npm.publish('widget', widgetVersion);
		await world.wait(61_000);
		expect(await only(api, 'release')).toMatchObject({ sourceSha, state: 'succeeded' });
	});

	test('the next version can be approved once 1.1.0 is published', async () => {
		const { api, publisher, push } = await publishingWithChangelog();
		world.npm.publish('widget', widgetVersion);
		await publisher.report([{ ...npmWidget, outcome: 'pending' }]);
		await publisher.end('success');
		const sourceSha = await push({
			'package.json': npmManifest('widget', '1.2.0'),
			'CHANGELOG.md': '# 1.2.0\n\nRelease the next version\n',
		}, 'Release the next version');
		const next = defined((await releaseExecutions(api)).find(run => run.sourceSha === sourceSha));
		expect((await api('/api/executions/publish', { id: next.id, sourceSha })).status).toBe(200);
	});
});

describe('waiting for npm to show the package', () => {
	test('the release goes from "needs you" to "active"', () => {
		const { unapproved, finished } = sample('waitingForNpm');
		expect(finished).toMatchObject({ state: 'verifying', publications: [{ outcome: 'pending' }] });
		expect(overview(overviewData([unapproved]))).toMatchObject({ attention: 1, active: 0 });
		expect(overview(overviewData([finished]))).toMatchObject({ attention: 0, active: 1 });
	});

	test('it cannot be approved again', async () => {
		const { api, releaseExecution: { id, sourceSha } } = await finishedRelease('pending');
		expect((await api('/api/executions/publish', { id, sourceSha })).status).toBe(422);
	});

	test('it succeeds when npm has the package, without a second workflow run', async () => {
		const { api } = await finishedRelease('pending');
		world.npm.publish('widget', widgetVersion);
		await world.wait(61_000);
		const release = await only(api, 'release');
		expect(release).toMatchObject({ state: 'succeeded', publications: [{ outcome: 'succeeded' }] });
		expect(world.github.dispatches).toHaveLength(1);
	});

	test('the inventory counts as proof for the version it lists', async () => {
		const { api, repository, releaseExecution } = await finishedRelease('pending', true);
		await api('/api/repositories/discover', { repository: repository.name });
		const record = await repositoryRecord(repository.id);
		const unreported = { ...releaseExecution, publications: [] };
		expect(releaseSummaries([unreported])[0]).toMatchObject({
			verified: 0,
			publications: [{ id: npmWidget.id, outcome: 'waiting' }],
		});
		expect(releaseSummaries([unreported], [record])[0]).toMatchObject({
			verified: 1,
			publications: [{ id: npmWidget.id, outcome: 'succeeded' }],
		});
		expect(releaseSummaries([{ ...unreported, version: '1.2.0' }], [record])[0]?.verified).toBe(0);
	});
});

describe('links of a release', () => {
	const receipt = { required: false, outcome: 'succeeded' as const };

	test.each(['pending', 'failed'] as const)('a %s package links to the package, not to a version', outcome => {
		const { finished } = sample('waitingForNpm');
		const publications = finished.publications.map(publication => ({ ...publication, outcome }));
		expect(card({ ...finished, publications }).publications[0]?.href).toBe('https://www.npmjs.com/package/widget');
	});

	test.each(
		[
			['npm', 'widget', '1.1.0', 'https://www.npmjs.com/package/widget/v/1.1.0'],
			['npm', '@kjanat/beepboop', '0.1.0', 'https://www.npmjs.com/package/@kjanat/beepboop/v/0.1.0'],
			['go', 'statute.kjanat.dev', '0.13.1', 'https://pkg.go.dev/statute.kjanat.dev@v0.13.1'],
			['jsr', '@kjanat/beepboop', '0.1.0', 'https://jsr.io/@kjanat/beepboop@0.1.0'],
		] as const,
	)('a published %s package %s %s links to that version', (manager, name, version, href) => {
		const { finished } = sample('published');
		const publications = finished.publications.map(publication => ({ ...publication, manager, name, version }));
		expect(card({ ...finished, publications }).publications[0]?.href).toBe(href);
	});

	test('a release without a GitHub release links to its version tag', () => {
		const { finished } = sample('published');
		expect(card(finished).release).toEqual({ tag: 'v1.1.0', href: `${github}/releases/tag/v1.1.0` });
	});

	const tags = ['1.1.0', 'v1.1.0', 'widget-v1.1.0', 'tools/v1.1.0'];
	const githubRelease = (version: string) => ({
		...receipt,
		manager: 'github-release' as const,
		id: 'pkg:github/octo/widget',
		version,
		name: 'octo/widget',
		identity: { type: 'github', namespace: 'octo', name: 'widget', version },
	});

	test.each(tags)('a GitHub release links to its exact tag %s', tag => {
		const { finished } = sample('published');
		expect(card({ ...finished, publications: [githubRelease(tag)] }).release).toEqual({
			tag,
			href: `${github}/releases/tag/${tag}`,
		});
	});

	/** Prepared and released. A tag workflow failed after publishing, and crates.io is still running. */
	function releaseWithFailedStep() {
		const { finished } = sample('published');
		const run = runFrom({ ...finished, publications: [] });
		return runsPage([
			run('prepare', 1, { operation: prepareOperation }),
			run('release', 2, { publications: finished.publications }),
			run('registry', 3, {
				operation: operationOf('observe-release'),
				state: 'failed',
				runId: 43,
				runAttempt: 2,
				publications: [
					{ ...receipt, id: 'pkg:pypi/widget', manager: 'pypi', name: 'widget', version: '1.1.0' },
					...tags.map(githubRelease),
				],
			}),
			run('crates', 4, { operation: operationOf('crates'), state: 'running', runId: 44 }),
		]);
	}

	test('each step has its own colour, and the failed and running steps are open', async () => {
		await using page = await releaseWithFailedStep();
		const tones = page.all('.pipeline li').map(step => step.getAttribute('data-tone'));
		expect(tones).toEqual(['ok', 'ok', 'error', 'active']);
		expect(page.all('.stage-detail[open] article').map(run => run.id)).toEqual(['registry', 'crates']);
	});

	test('the failed and running steps link to their GitHub runs', async () => {
		await using page = await releaseWithFailedStep();
		expect(page.links('.pipeline li .arrow').slice(-2)).toEqual([
			`${github}/actions/runs/43`,
			`${github}/actions/runs/44`,
		]);
	});

	test('the release lists every published package with its exact version', async () => {
		await using page = await releaseWithFailedStep();
		expect(page.links('.release-detail > .publications > li a')).toEqual([
			'https://www.npmjs.com/package/widget/v/1.1.0',
			'https://pypi.org/project/widget/1.1.0/',
			`${github}/releases/tag/1.1.0`,
			`${github}/releases/tag/v1.1.0`,
			`${github}/releases/tag/widget-v1.1.0`,
			`${github}/releases/tag/tools/v1.1.0`,
		]);
	});

	test.each(
		[
			['github-release', '1.1.0', '1.1.0'],
			['github-release', 'tools/v1.1.0', 'tools/v1.1.0'],
			['goreleaser', '1.1.0', 'v1.1.0'],
		] as const,
	)('the package list links %s %s to tag %s', (manager, published, tag) => {
		const destinations = packageDestinations({
			manager,
			published,
			name: 'octo/widget',
			manifest: '',
			versionSource: fileSource(''),
			publication: { kind: 'registry' },
			dependencies: [],
		}, 'octo/widget');
		expect(destinations[0]?.href).toBe(`${github}/releases/tag/${tag}`);
	});
});

describe('a published release was cancelled, and so was its retry on another commit', () => {
	function cancelledRetry() {
		const { finished } = sample('published');
		const original = { ...finished, releaseCancelledBy: operator };
		const retry = cancelledBy(
			runFrom(original)('retry', original.updatedAt + 1, {
				sourceSha: 'b'.repeat(40),
				releaseCancelledBy: undefined,
				publications: [],
			}),
			operator,
		);
		return { original, retry };
	}

	test('Overview shows the release as published', () => {
		const { original, retry } = cancelledRetry();
		expect(overview(overviewData([retry, original])).releases).toMatchObject([{
			commit: original.sourceSha,
			attention: false,
			verified: 1,
			cancellable: false,
		}]);
	});

	test('Runs moves the retry to the history and has no buttons', async () => {
		const { original, retry } = cancelledRetry();
		await using page = await runsPage([retry, original]);
		expect(page.all('.execution-history article').map(run => run.id)).toEqual([retry.id]);
		expect(page.all('form[data-action]')).toHaveLength(0);
	});

	test.each<{ situation: string; runs: (made: ReturnType<typeof cancelledRetry>) => Execution[] }>([
		{
			situation: 'the original was never verified',
			runs: ({ original, retry }) => [retry, { ...original, publications: [] }],
		},
		{
			situation: 'only another workflow on a third commit published',
			runs: ({ original, retry }) => [
				retry,
				{ ...original, id: executionIdOf('other'), operation: operationOf('npm'), sourceSha: 'c'.repeat(40) },
				{ ...original, publications: [] },
			],
		},
		{
			situation: 'the retry published too',
			runs: ({ original, retry }) => [{ ...retry, publications: original.publications }, original],
		},
	])('the retry stays part of the release when $situation', ({ runs }) => {
		const made = cancelledRetry();
		const [release] = overview(overviewData(runs(made))).releases;
		expect(ids(release?.executions ?? [])).toContain(made.retry.id);
	});
});

describe('1.1.0 was published, then the same version was pushed again', () => {
	const libTag = { id: 'pkg:go/github.com/acme/widget/lib', prefix: 'lib/v' };
	const toolsTag = { id: 'pkg:go/github.com/acme/widget/tools', prefix: 'tools/v' };

	/** Both pushes have a release run and a run that makes the GitHub release and its tags. */
	function pushedTwice() {
		const { finished: release, unapproved } = sample('published');
		const notes = {
			manager: 'github-release' as const,
			id: `github-release:${release.repository}`,
			name: release.repository,
			version: 'v1.1.0',
			outcome: 'succeeded' as const,
			required: false,
		};
		const tags = { ...notes, id: 'refs:github-release', manager: 'workflow' as const, version: widgetVersion };
		const githubRelease = runFrom(release, release.updatedAt)('release-notes', 1, {
			operation: operationOf('github-release'),
			workflow: {
				...defined(release.workflow),
				publications: [notes.id],
				refs: { phase: 'version', prefix: 'v', signed: true, aliases: [] },
			},
			moduleTags: [libTag],
			publications: [notes, tags],
		});
		const untouched = { sourceSha: 'b'.repeat(40), attempts: 0, runId: undefined, publications: [] };
		const second = runFrom(unapproved, release.updatedAt)('second-release', 2, untouched);
		const secondGithubRelease = runFrom(githubRelease, release.updatedAt)('second-release-notes', 3, {
			...untouched,
			state: 'cancelled',
		});
		return { release, githubRelease, notes, tags, second, secondGithubRelease };
	}
	type Pushes = ReturnType<typeof pushedTwice>;

	const history: { situation: string; runs: (pushes: Pushes) => Execution[] }[] = [
		{
			situation: 'waits for approval',
			runs: ({ release, githubRelease, second, secondGithubRelease }) => [
				release,
				githubRelease,
				second,
				secondGithubRelease,
			],
		},
		{
			situation: 'was cancelled, and the tags came from a separate run',
			runs: ({ release, githubRelease, notes, tags, second, secondGithubRelease }) => [
				release,
				{ ...githubRelease, publications: [notes] },
				{ ...githubRelease, id: executionIdOf('release-tags'), publications: [tags] },
				inAnyState(second, 'cancelled'),
				secondGithubRelease,
			],
		},
	];

	test.each(history)('Overview shows only the first push when the second $situation', ({ runs }) => {
		const pushes = pushedTwice();
		const release = defined(overview(overviewData(runs(pushes))).releases[0]);
		expect(release).toMatchObject({ commit: pushes.release.sourceSha, attention: false, cancellable: false });
		expect(releaseStatus(release).label).toBe('✓ 1.1.0');
	});

	test.each(history)('Runs moves the second push to the history when it $situation', async ({ runs }) => {
		await using page = await runsPage(runs(pushedTwice()));
		expect(page.all('.execution-history article').map(run => run.id)).toEqual([
			'second-release',
			'second-release-notes',
		]);
		expect(page.all('form[data-action]')).toHaveLength(0);
	});

	const distributing = (run: Execution, files: string[]): Execution => {
		const workflow = defined(run.workflow);
		const { prefix, aliases } = defined(workflow.refs);
		const refs = {
			phase: 'version',
			prefix,
			aliases,
			signed: true,
			immutable: true,
			distribution: { files, ancestry: 'ours' },
		} as const;
		return { ...run, workflow: { ...workflow, refs } };
	};

	test.each<{ difference: string; change: (pushes: Pushes) => Partial<Pushes> }>([
		{
			difference: 'also tags another Go module',
			change: p => ({ secondGithubRelease: { ...p.secondGithubRelease, moduleTags: [libTag, toolsTag] } }),
		},
		{
			difference: 'tags a different Go module',
			change: p => ({ secondGithubRelease: { ...p.secondGithubRelease, moduleTags: [toolsTag] } }),
		},
		{
			difference: 'tags a Go module that the first did not save',
			change: p => ({ githubRelease: { ...p.githubRelease, moduleTags: undefined } }),
		},
		{
			difference: 'did not save its Go module tags',
			change: p => ({ secondGithubRelease: { ...p.secondGithubRelease, moduleTags: undefined } }),
		},
		{
			difference: 'also commits built files',
			change: p => ({ secondGithubRelease: distributing(p.secondGithubRelease, ['dist/cli']) }),
		},
		{
			difference: 'commits one more built file',
			change: p => ({
				githubRelease: distributing(p.githubRelease, ['dist/cli']),
				secondGithubRelease: distributing(p.secondGithubRelease, ['dist/cli', 'dist/checksums']),
			}),
		},
		{
			difference: 'no longer commits built files',
			change: p => ({ githubRelease: distributing(p.githubRelease, ['dist/cli']) }),
		},
	])('the second push can still be published when it $difference', async ({ change }) => {
		const pushes = pushedTwice();
		const { release, githubRelease, second, secondGithubRelease } = { ...pushes, ...change(pushes) };
		const runs = [release, githubRelease, second, secondGithubRelease];
		expect(ids(defined(overview(overviewData(runs)).releases[0]).executions)).toContain(secondGithubRelease.id);
		await using page = await runsPage(runs);
		expect(page.all(`#${second.id} form[data-action="publish"]`)).not.toBeEmpty();
	});

	test.each<{ run: string; active: (pushes: Pushes) => Execution }>([
		{ run: 'a pending GitHub release', active: p => inAnyState(p.secondGithubRelease, 'pending') },
		{ run: 'a ready GitHub release', active: p => inAnyState(p.secondGithubRelease, 'ready') },
		{ run: 'a release that starts by itself', active: p => automaticRelease(p.second) },
	])('the second push can be cancelled when it has $run', async ({ active }) => {
		const pushes = pushedTwice();
		const run = active(pushes);
		const runs = [pushes.release, pushes.githubRelease, pushes.second, run];
		expect(ids(defined(overview(overviewData(runs)).releases[0]).executions)).toContain(run.id);
		await using page = await runsPage(runs);
		expect(page.document.getElementById(run.id)?.querySelector('form[data-action="cancel"]')).toBeTruthy();
	});

	test.each<{ situation: string; runs: (pushes: Pushes) => Execution[] }>([
		{
			situation: 'the first push has no GitHub release',
			runs: p => [p.release, p.second, p.secondGithubRelease],
		},
		{
			situation: 'the tags belong to another commit',
			runs: p => [
				p.release,
				{ ...p.githubRelease, publications: [p.notes] },
				{ ...p.githubRelease, id: executionIdOf('release-tags'), publications: [p.tags], sourceSha: 'c'.repeat(40) },
				p.second,
				p.secondGithubRelease,
			],
		},
		{
			situation: 'the second push uses another tag prefix',
			runs: p => {
				const workflow = defined(p.githubRelease.workflow);
				const refs = { ...defined(workflow.refs), prefix: 'release-' };
				return [
					p.release,
					p.githubRelease,
					p.second,
					{ ...p.secondGithubRelease, workflow: { ...workflow, publications: [], refs } },
				];
			},
		},
		{
			situation: 'the first push made no tags',
			runs: p => [p.release, { ...p.githubRelease, publications: [p.notes] }, p.second, p.secondGithubRelease],
		},
		{
			situation: 'the GitHub release is for another version',
			runs: p => [
				p.release,
				{ ...p.githubRelease, publications: [{ ...p.notes, version: 'v1.0.0' }, p.tags] },
				p.second,
				p.secondGithubRelease,
			],
		},
		{
			situation: 'the npm package was not verified',
			runs: p => [{ ...p.release, publications: [] }, p.githubRelease, p.second, p.secondGithubRelease],
		},
		{
			situation: 'the second GitHub release is already running',
			runs: p => [
				p.release,
				p.githubRelease,
				p.second,
				{ ...inAnyState(p.secondGithubRelease, 'running'), attempts: 1 },
			],
		},
	])('the second push stays part of the release when $situation', ({ runs }) => {
		const release = defined(overview(overviewData(runs(pushedTwice()))).releases[0]);
		expect(ids(release.executions)).toContain('second-release-notes');
	});
});

describe('a release was cancelled while it waited for npm', () => {
	const npm = { ...npmWidget, outcome: 'succeeded' as const, required: false };

	/** `cancelled` published nothing. `publisher` is another workflow of the same release, which did publish. */
	function cancelledRelease() {
		const { finished, record } = sample('waitingForNpm');
		const attempt = runFrom({ ...finished, publications: [] });
		const cancelled = { ...cancelledBy(attempt('stopped', 2, {}), operator), releaseCancelledBy: operator };
		const publisher = attempt('npm', 1, {
			operation: operationOf('npm'),
			state: 'succeeded',
			publications: [npm],
		});
		/** The same cancellation, seen on a branch run that has no version of its own. */
		const cancelledBranchRun: Execution = {
			...cancelled,
			version: undefined,
			refNamespace: 'heads',
			trigger: { kind: 'observed', runId: 42 },
			releaseStopScope: releaseScope(publisher),
		};
		return { finished, cancelled, publisher, cancelledBranchRun, record };
	}
	type Cancelled = ReturnType<typeof cancelledRelease>;

	test('nothing was published: it is cancelled, in grey, and needs nothing', () => {
		const release = summary(cancelledRelease().cancelled);
		expect(release).toMatchObject({
			attention: false,
			cancellable: false,
			publications: [{ id: npm.id, outcome: 'skipped' }],
		});
		expect(releaseStatus(release).label).toBe('Cancelled');
		expect(pipeline(release, Date.now())?.stages[0]?.tone).toBe('neutral');
	});

	test.each<{ run: string; pick: (made: Cancelled) => Execution; cancellable: boolean }>([
		{ run: 'waiting for npm', pick: ({ finished }) => finished, cancellable: true },
		{ run: 'already cancelled', pick: ({ cancelled }) => cancelled, cancellable: false },
		{ run: 'already published', pick: ({ publisher }) => publisher, cancellable: false },
	])('a release that is $run: can be cancelled = $cancellable', ({ pick, cancellable }) => {
		expect(canCancelRelease([pick(cancelledRelease())])).toBe(cancellable);
	});

	test('the release is in progress while another workflow still publishes', () => {
		const { cancelled, publisher } = cancelledRelease();
		const release = summary(
			inState({ ...publisher, publications: [] }, 'running'),
			{ ...cancelled, releaseCancelledBy: undefined },
		);
		expect(releaseStatus(release).label).toBe('In progress');
		expect(release.cancellable).toBe(true);
	});

	test.each<{ published: string; change: Partial<ExecutionCommonFields> }>([
		{ published: 'another version', change: { version: '1.0.0' } },
		{ published: 'for another stream', change: { stream: streamName('other') } },
		{
			published: 'only a GitHub release',
			change: { publications: [{ ...npm, id: 'github-release:octo/widget', manager: 'github-release' }] },
		},
		{ published: 'only tags', change: { publications: [{ ...npm, id: 'refs:release' }] } },
	])('no warning when the other workflow published $published', ({ change }) => {
		const { cancelled, publisher } = cancelledRelease();
		expect(needing([cancelled, { ...publisher, ...change }])).toEqual([]);
	});

	test.each(
		[
			{ on: 'the cancelled run', name: 'cancelled' },
			{ on: 'a cancelled branch run', name: 'cancelledBranchRun' },
		] as const,
	)(
		'one warning, on $on, when the other workflow published the package',
		({ name }) => {
			const made = cancelledRelease();
			const published = { ...made.publisher, releaseCancelledBy: operator };
			const { waiting, releases } = overview(overviewData([published, made[name]]));
			expect(ids(waiting)).toEqual([made[name].id]);
			const release = defined(releases.find(row => row.version === widgetVersion));
			expect(release).toMatchObject({ attention: true, cancelledAfterPublication: true });
			expect(releaseStatus(release).detail).toContain('already published');
		},
	);

	test('a warning when the cancelled run published the package itself', () => {
		const { cancelled } = cancelledRelease();
		expect(needing([{ ...cancelled, releaseCancelledBy: undefined, publications: [npm] }])).toEqual([cancelled.id]);
	});

	test.each<{ run: string; pick: (made: Cancelled) => Execution }>([
		{ run: 'the cancelled run', pick: ({ cancelled }) => cancelled },
		{
			run: 'a branch run that names the version',
			pick: ({ cancelledBranchRun }) => ({
				...cancelledBranchRun,
				manifestTargets: [{ id: npm.id, version: npm.version }, { id: 'pkg:npm/other', version: '1.0.0' }],
			}),
		},
		{
			run: 'a branch run that waits for npm',
			pick: ({ cancelledBranchRun }) => ({ ...cancelledBranchRun, publications: [{ ...npm, outcome: 'pending' }] }),
		},
	])('$run warns once npm lists 1.1.0, not while it lists 1.0.0', ({ pick }) => {
		const made = cancelledRelease();
		const run = pick(made);
		const listed = defined(made.record.inventory.packages.find(pkg => pkg.manager === 'npm'));
		listed.publicationStatus = 'published';
		listed.published = '1.0.0';
		expect(releaseSummaries([run], [made.record])[0]?.needing).toEqual([]);
		listed.published = widgetVersion;
		expect(releaseSummaries([run], [made.record])[0]?.needing).toEqual([run.id]);
	});

	test('a release set needs attention once another group of it published', () => {
		const { cancelled, publisher } = cancelledRelease();
		const groupA = { ...cancelled, releaseSet: releaseGroup('tools', 'a') };
		const groupB = { ...publisher, releaseSet: releaseGroup('tools', 'b'), version: '2.0.0' };
		expect(releaseSetSummaries([groupA])[0]).toMatchObject({ state: 'cancelled', cancellable: false });
		expect(releaseSetSummaries([groupA, groupB])[0]?.state).toBe('attention');
		expect(needing([groupA, groupB])).toEqual([groupA.id]);
	});

	test('a set cancelled before it started checks each package at its own planned version', async () => {
		const { repository, preparation } = await prepareReleaseSet(world);
		const saved = defined(await world.coordinator(repository).execution(preparation.id));
		const plan = saved.preparation?.plan;
		if (plan?._tag !== 'ReleaseSet') throw new Error('Expected the frozen release set');
		plan.groups.unshift({ id: 'other', packages: ['pkg:npm/other'], version: '1.0.0' });
		const run = { ...saved, releaseCancelledBy: operator };
		const record = await repositoryRecord(repository.id);
		const listed = defined(record.inventory.packages.find(pkg => pkg.manager === 'npm'));
		const release = () => defined(releaseSummaries([run], [record])[0]);

		expect(listed.published).toBe('1.0.0');
		expect(releaseStatus(release()).label).toBe('Cancelled');
		listed.published = widgetVersion;
		expect(release()).toMatchObject({ attention: true, cancelledAfterPublication: true, needing: [run.id] });
		expect(releaseStatus(release()).detail).toContain('already published');
	});
});

describe('the package turns up on npm after the release was cancelled', () => {
	/** Stores `run` as finished with an unverified npm package. `publish` puts that package on npm. */
	async function unverified(run: Execution, outcome: 'pending' | 'uncertain') {
		const { storage } = world.coordinators.instance(String(run.repositoryId));
		const version = defined(run.version);
		await storage.put(`execution:${run.id}`, {
			...inState(run, 'succeeded'),
			publications: [{ ...npmWidget, version, outcome, required: false }],
		});
		return {
			version,
			storage,
			async publish() {
				world.npm.publish('widget', version);
				await world.wait(61_000);
			},
		};
	}

	/** A `mirror` workflow waits for the release that is cancelled here. */
	async function cancelledBeforeMirror() {
		const { repository, executions } = await beginTagRun(world, {
			publish: tagObserver,
			mirror: { file: 'publish.yml', mode: 'dispatch', ref: 'main', needs: ['release'], publications: [] },
		});
		const control = world.coordinator(repository);
		const release = defined((await executions()).find(row => row.operation === 'release'));
		const npm = await unverified(release, 'pending');
		await control.cancel(release.id, operator, 'release');
		await world.wait(61_000);
		return { control, executions, release, ...npm };
	}

	test('there is no warning before that', async () => {
		const { executions } = await cancelledBeforeMirror();
		expect(releaseSummaries(await executions())[0]?.needing).toEqual([]);
	});

	test('the release warns that it was published after all', async () => {
		const { control, executions, release, publish } = await cancelledBeforeMirror();
		await publish();
		expect(await control.execution(release.id)).toMatchObject({
			state: 'succeeded',
			releaseCancelledBy: operator,
			publications: [{ outcome: 'succeeded' }],
		});
		expect(releaseSummaries(await executions())[0]).toMatchObject({ cancelledAfterPublication: true });
	});

	test('nothing that waited for the release starts', async () => {
		const { control, executions, release, version, storage, publish } = await cancelledBeforeMirror();
		await publish();
		expect((await executions()).find(row => row.operation === 'mirror')?.state).toBe('cancelled');
		expect(await control.releaseStopped(release.repositoryId, release.stream, version)).toBe(true);
		expect(await storage.get(`release-emitted:${releaseEventId({ ...release, version })}`)).toBeUndefined();
		expect(await control.releaseEvents()).toEqual([]);
		expect(world.github.dispatches).toHaveLength(0);
	});

	test('a cancelled release set needs attention and starts nothing', async () => {
		const { repository, workflowId, stored } = await releaseSet(world);
		const control = world.coordinator(repository);
		const build = await stored('build');
		const { publish } = await unverified(build, 'uncertain');
		await control.cancel(build.id, operator, 'release');
		await publish();

		const checked = await stored('build');
		expect(checked.publications[0]?.outcome).toBe('succeeded');
		expect(releaseSetSummaries([checked, await stored('release')])[0]?.state).toBe('attention');
		expect(await control.releaseEvents()).toEqual([]);
		expect([...world.releaseWorkflow.instances.keys()]).not.toContain(workflowId);
		expect(world.github.dispatches).toHaveLength(0);
	});

	test('the release event of another group is sent once, after the set is retried', async () => {
		const { repository, stored } = await releaseSet(world);
		const control = world.coordinator(repository);
		const build = await stored('build'), release = await stored('release');
		const other = {
			...build,
			releaseSet: { ...defined(build.releaseSet), group: 'other', mustPublish: [npmWidget.id] },
		};
		const { version, publish } = await unverified(other, 'pending');
		await control.cancel(release.id, operator, 'release');
		await publish();
		expect((await stored('build')).publications[0]?.outcome).toBe('succeeded');
		expect(await control.releaseEvents()).toEqual([]);

		await control.recover(release.id, 'retry', operator);
		const id = releaseEventId({ ...other, version });
		expect(await control.releaseEvents()).toMatchObject([{ id, release: { group: 'other' } }]);
		await control.acknowledgeReleaseEvent(id);
		await world.wait(61_000);
		expect(await control.releaseEvents()).toEqual([]);
	});
});

describe('Git tags of a release', () => {
	const versionTag = 'v1.1.0', goTag = 'go/v1.1.0', npmTag = 'widget-v1.1.0';
	const modulePath = 'github.com/octo/widget/go';
	const timeout = 30_000;
	const project = () => world.github.repository('octo/widget');
	const release = async () => only(await client(), 'release');
	const key = () => signingKey('Widget CI (Releases) <ci@example.org>');

	/** Removes a field from the stored run, as in runs from before Beepboop saved it. */
	async function forget(id: string, field: 'draftRelease' | 'moduleTags') {
		const { storage } = world.coordinators.instance(String(project().id));
		const address = 'execution:' + id;
		const stored = decodeSync(mutableRecord(Schema.String, Schema.Unknown), await storage.get(address));
		expect(stored[field]).toBeDefined();
		delete stored[field];
		await storage.put(address, stored);
	}

	async function pushAndDiscover(files: Record<string, string | null>) {
		world.github.push(project(), files, 'Retire a package');
		const api = await client();
		expect((await api('/api/repositories/discover', { repository: project().name })).status).toBe(200);
	}

	test.each([
		{ signing: 'without signing', signed: false },
		{ signing: 'signed by the signing service', signed: true },
	])(
		'$signing: the tag points at the approved commit, verified = $signed',
		async ({ signing, signed }) => {
			const signer = signing === 'signed by the signing service' ? fakeSigner(key()) : undefined;
			const { repository, tags } = await packedRelease(world, undefined, signed ? { key: key(), signer } : undefined);
			const run = await release();
			expect(run.state).toBe('succeeded');
			expect(run.publications).toContainEqual(expect.objectContaining({ id: 'refs:release', outcome: 'succeeded' }));
			expect(world.github.file(repository, 'package.json', run.sourceSha)).toContain('"version": "1.1.0"');
			const tag = defined(tags[versionTag]);
			expect(tag).toStartWith(`object ${run.sourceSha}\ntype commit\ntag ${versionTag}\n`);
			expect(tag.includes('-----BEGIN PGP SIGNATURE-----')).toBe(signed);
			expect(repository.tagObjects.get(defined(repository.refs.get('tags/' + versionTag)))?.verified).toBe(signed);
		},
		timeout,
	);

	test('signed tags cannot fall back to a runner signing key', async () => {
		await expect(packedRelease(world, undefined, { key: key() })).rejects.toThrow('require the signing service');
		expect(project().refs.has('tags/' + versionTag)).toBe(false);
	}, timeout);

	test('the signing service signs exactly the tag that is pushed, under its own name', async () => {
		const signing = key();
		const signer = fakeSigner(signing);
		const { repository, plan, tags } = await packedRelease(world, undefined, { key: signing, signer });
		const tag = defined(tags[versionTag]);
		expect(signer.calls).toEqual([{ caller: 'beepboop:octo/widget', data: defined(tag.split('-----BEGIN')[0]) }]);
		expect(tag).toContain(`tagger ${signing.uid}`);
		expect(plan.publicKey).toBe(signing.publicKey);
		expect(plan.changes[0]?.object?.trimEnd()).toBe(tag);
		expect(repository.refs.has('tags/' + npmTag)).toBe(false);
	}, timeout);

	test.each([
		{
			problem: 'has no name and email',
			signer: () => fakeSigner(key(), { userId: 'widget-ci' }),
			error: 'name and email',
			calls: 0,
		},
		{
			problem: 'uses a different key',
			signer: () => fakeSigner(key(), { signWith: signingKey('Other <other@example.org>') }),
			error: 'GitHub did not verify the signature',
			calls: 1,
		},
	])('no tag is pushed when the signing service $problem', async ({ signer: create, error, calls }) => {
		const signer = create();
		world.github.verifiesTag = () => false;
		await expect(packedRelease(world, undefined, { key: key(), signer })).rejects.toThrow(error);
		expect(signer.calls).toHaveLength(calls);
		expect(project().refs.has('tags/' + versionTag)).toBe(false);
	}, timeout);

	describe('a tag per npm package', () => {
		const ref = 'tags/' + npmTag;

		async function releaseWithPackageTags(beforeTags?: () => Promise<void>) {
			const signer = fakeSigner(key());
			const { plan } = await packedRelease(world, beforeTags, { key: key(), signer }, false, undefined, false, true);
			const run = await release();
			expect(run.state).toBe('succeeded');
			expect(plan.changes.map(change => change.name)).toEqual([versionTag]);
			return { signer, run };
		}
		async function expectPackageTag(run: Execution) {
			const repository = project();
			for (let n = 0; n < 40 && !repository.refs.has(ref); n++) {
				await world.wait(250);
				await Bun.sleep(20);
			}
			const tag = repository.tagObjects.get(defined(repository.refs.get(ref)));
			expect(tag).toMatchObject({ name: npmTag, commit: run.sourceSha, verified: true });
		}

		test('it is pushed even when the package became private during the release', async () => {
			const { signer, run } = await releaseWithPackageTags(() =>
				pushAndDiscover({ 'package.json': npmManifest('widget', '1.1.0', { private: true }) })
			);
			await expectPackageTag(run);
			expect(signer.calls).toHaveLength(2);
		}, timeout);

		test('it is refused while GitHub calls it unsigned, and pushed at the next receipt', async () => {
			const log = loggedErrors();
			world.github.verifiesTag = name => name !== npmTag;
			const { run, signer } = await releaseWithPackageTags();
			await world.wait(10_000);
			expect(log.events()).toContainEqual(expect.objectContaining({
				event: 'package-tags.failed',
				tag: npmTag,
				executionId: run.id,
				error: expect.stringContaining('unsigned'),
			}));
			expect(project().refs.has(ref)).toBe(false);

			world.github.verifiesTag = () => true;
			await world.coordinator(project()).enqueue(inState({
				...run,
				id: executionIdOf('widget-receipt'),
				operation: operationOf('npm-backfill'),
				trigger: parseExecutionTrigger('observed:2'),
			}, 'succeeded'));
			await expectPackageTag(run);
			expect(signer.calls).toHaveLength(2);
		}, timeout);
	});

	test.each<{ situation: string; beforeTags: (id: string) => Promise<void> }>([
		{ situation: 'the run was stored before Go modules were saved', beforeTags: id => forget(id, 'moduleTags') },
		{
			situation: 'the Go module was removed during the release',
			beforeTags: async () => {
				await pushAndDiscover({ '.github/beepboop.json': jsonFile(editableConfiguration(), '\t'), 'go/go.mod': null });
				const { inventory } = await repositoryRecord(project().id);
				expect(inventory.packages.map(pkg => pkg.manager)).toEqual(['npm']);
			},
		},
	])('the version tag and the Go tag point at the approved commit when $situation', async ({ beforeTags }) => {
		const { tags } = await packedRelease(world, beforeTags, undefined, false, modulePath);
		const { state, sourceSha } = await release();
		expect(state).toBe('succeeded');
		expect(Object.keys(tags).sort()).toEqual([goTag, versionTag]);
		expect(tags[goTag]).toContain(`object ${sourceSha}\ntype commit\ntag ${goTag}\n`);
		expect(tags[versionTag]).toContain(`object ${sourceSha}\ntype commit\ntag ${versionTag}\n`);
	}, timeout);

	describe('the workflow failed before it pushed the tags', () => {
		async function failedBeforeTags({ published }: { published: boolean }) {
			const api = await client();
			const interrupted = new Error('Workflow stopped before publishing refs');
			const stop = async (id: string) => {
				const repository = project();
				const run = defined(repository.runs.find(item => item.inputs.beepboop_execution_id === id));
				if (published) {
					world.npm.publish('widget', widgetVersion);
					await runAction(world, 'report', runIdentity(repository, run, 'publish.yml'), {
						EXECUTION_ID: id,
						PUBLICATIONS: JSON.stringify([{ ...npmWidget, outcome: 'succeeded' }]),
					});
				}
				run.status = 'completed';
				run.conclusion = 'failure';
				await world.workflowRun(repository, run, 'failure', 'workflow_dispatch');
				throw interrupted;
			};
			await expect(packedRelease(world, stop, undefined, published, modulePath)).rejects.toBe(interrupted);
			await world.wait(16_000);
			const failed = await only(api, 'release');
			expect(failed.state).toBe('failed');
			expect(failed.moduleTags).toEqual([{ prefix: 'go/v', id: 'pkg:golang/' + modulePath }]);
			return { api, repository: project(), failed };
		}

		test('publishing the GitHub release by hand finishes it once both tags exist', async () => {
			const { api, repository, failed } = await failedBeforeTags({ published: true });
			defined(repository.releases.find(item => item.draft)).draft = false;
			const afterTag = async (name: string, object: string) => {
				world.github.recordTag(repository, name, object.repeat(40), failed.sourceSha, true);
				await world.releasePublished(repository, versionTag);
				await world.wait(16_000);
				const { state, publications } = await only(api, 'release');
				return { state, publications: publications.map(entry => entry.id).sort() };
			};
			expect(await afterTag(versionTag, 'a')).toEqual({
				state: 'failed',
				publications: ['pkg:github/octo/widget', 'pkg:npm/widget'],
			});
			expect(await afterTag(goTag, 'b')).toEqual({
				state: 'succeeded',
				publications: ['pkg:github/octo/widget', 'pkg:npm/widget', 'refs:release'],
			});
		}, timeout);

		/** The version tag exists and the workflow file changed since, so a retry must run from the tags. */
		async function retryWithGoTag(at: 'missing' | 'at a newer commit' | 'at the approved commit') {
			const { api, repository, failed: { id, sourceSha } } = await failedBeforeTags({ published: false });
			repository.refs.set('tags/' + versionTag, sourceSha);
			const file = '.github/workflows/publish.yml';
			const edited = world.github.file(repository, file) + '# new workflow\n';
			const newer = world.github.push(repository, { [file]: edited }, 'Edit CI');
			if (at !== 'missing') repository.refs.set('tags/' + goTag, at === 'at a newer commit' ? newer.sha : sourceSha);
			return { api, reply: await api('/api/executions/recover', { id, recovery: 'retry' }) };
		}

		test.each(['missing', 'at a newer commit'] as const)('a retry is refused when the Go tag is %s', async at => {
			const { reply } = await retryWithGoTag(at);
			expect(reply.status).toBe(422);
			expect(text(reply.body, 'error')).toContain('prepare the release again');
		}, timeout);

		test('a retry runs when the Go tag is at the approved commit', async () => {
			const { api, reply } = await retryWithGoTag('at the approved commit');
			expect(reply.status).toBe(200);
			await world.wait(16_000);
			expect((await only(api, 'release')).runAttempt).toBe(2);
		}, timeout);
	});

	describe('an SDK workflow that shares the Go tag of its parent release', () => {
		async function sdkWorkflow() {
			const { repository } = await packedRelease(world, undefined, undefined, false, modulePath, true);
			const parent = await release();
			const coordinator = world.coordinator(repository);
			const ready = await world.run(requireReady(await repositoryRecord(repository.id)));
			const run = world.github.run(repository, defined(parent.runId));
			const identity = runIdentity(repository, run, 'publish.yml');
			const planTags = async (sourceSha: string, input: Record<string, string> = {}) => {
				const task = await world.run(createExecution(ready, {
					stream: streamName('sdk'),
					operation: 'release',
					version: widgetVersion,
					sourceSha,
					trigger: parseExecutionTrigger('sdk:' + sourceSha),
				}));
				await coordinator.enqueue(inState({
					...task,
					runId: run.id,
					runAttempt: run.attempt,
					workflowSha: defined(parent.workflowSha),
				}, 'running'));
				return { id: task.id, plan: runAction(world, 'refs-plan', identity, { ...input, EXECUTION_ID: task.id }) };
			};
			const existing = defined(repository.refs.get('tags/' + goTag));
			return { repository, parent, coordinator, identity, planTags, existing };
		}

		test('it can use the tag for the same commit', async () => {
			const { parent, coordinator, planTags, existing } = await sdkWorkflow();
			const { id, plan } = await planTags(parent.sourceSha);
			expect(JSON.parse(defined((await plan).outputs.result)).changes).toEqual([
				expect.objectContaining({ name: goTag, expected: existing, commit: parent.sourceSha }),
			]);
			expect((await coordinator.execution(id))?.confirmedTagOid).toBe(existing);
		}, timeout);

		test('it cannot move the tag to a later commit', async () => {
			const { repository, coordinator, planTags, existing } = await sdkWorkflow();
			const later = world.github.push(repository, { 'go/widget.go': 'package widget\n' }, 'Add SDK code');
			const { id, plan } = await planTags(later.sha);
			await expect(plan).rejects.toThrow(goTag + ' already targets');
			expect((await coordinator.execution(id))?.refPlan).toBeUndefined();
			expect(repository.refs.get('tags/' + goTag)).toBe(existing);
		}, timeout);

		test('it cannot bring built files', async () => {
			const { parent, planTags } = await sdkWorkflow();
			const { plan } = await planTags(parent.sourceSha, {
				DISTRIBUTION_ARTIFACT_ID: '1',
				DISTRIBUTION_ARTIFACT_DIGEST: 'd'.repeat(64),
			});
			await expect(plan).rejects.toThrow('Unexpected distribution artifact');
		}, timeout);
	});

	test.each<{ draft: string; beforeRelease: (id: string) => Promise<void>; contributor: string[] }>([
		{ draft: 'is untouched', beforeRelease: async () => {}, contributor: [] },
		{
			draft: 'is gone',
			beforeRelease: async id => {
				project().releases.length = 0;
				await forget(id, 'draftRelease');
			},
			contributor: [],
		},
		{
			draft: 'was written before a new contributor joined',
			beforeRelease: async () => {
				const repository = project();
				defined(repository.releases[0]).body = "## What's Changed\n* Outdated by @ci[bot]";
				repository.pulls.push({
					...world.github.pull(repository, 1),
					number: 2,
					title: 'Add examples',
					author: 'octo',
					head: { ref: 'examples', sha: world.github.head(repository) },
				});
			},
			contributor: [
				`* Add examples by @octo in ${github}/pull/2`,
				'',
				'## New Contributors',
				`* @octo made their first contribution in ${github}/pull/2`,
			],
		},
	])('the GitHub release credits people, not bots, when its draft $draft', async ({ beforeRelease, contributor }) => {
		const { repository } = await packedRelease(world, beforeRelease, undefined, true);
		const versionPr = world.github.pull(repository, 1);
		expect(versionPr).toMatchObject({ assignees: ['octo'], reviewers: ['octo'] });
		expect(repository.releases).toMatchObject([{ tag: versionTag, draft: false }]);
		expect(defined(repository.releases[0]).body.split('\n')).toEqual([
			"## What's Changed",
			`* ${versionPr.title} in ${github}/pull/1`,
			...contributor,
			'',
			`**Full Changelog**: ${github}/commits/${versionTag}`,
		]);
		const { state, publications } = await release();
		expect(state).toBe('succeeded');
		expect(publications).toContainEqual(expect.objectContaining({
			manager: 'github-release',
			id: 'pkg:github/octo/widget',
			version: versionTag,
			outcome: 'succeeded',
		}));
	}, timeout);
});

describe('checking a publication', () => {
	describe('the same version is pushed again while npm is unreachable', () => {
		async function pushedAgain() {
			const { repository, api, releaseExecution, finished } = await finishedRelease('pending');
			const { sha } = world.github.push(repository, { 'README.md': 'More docs' }, 'More docs');
			const trigger = { kind: 'release' as const, sourceSha: sha, version: widgetVersion };
			const id = await world.run(executionId(repository.id, releaseExecution.stream, 'release', trigger));
			await world.coordinator(repository).enqueue(
				runFrom(releaseExecution)(id, Date.now(), { trigger, sourceSha: sha }),
			);
			world.network.serve('registry.npmjs.org', () => new Response(null, { status: 503 }));
			await world.wait(61_000);
			const runs = async () => {
				const listed = await releaseExecutions(api);
				return { first: listed.find(run => run.id === finished.id), second: listed.find(run => run.id === id), listed };
			};
			return {
				id,
				finished,
				runs,
				async npmReturns() {
					world.network.serve('registry.npmjs.org', request => world.npm.handle(request));
					world.npm.publish('widget', widgetVersion);
					await world.wait(61_000);
					return runs();
				},
			};
		}

		test('the first outcome is unknown and the second push waits for approval', async () => {
			const { first, second } = await (await pushedAgain()).runs();
			expect(first?.state).toBe('uncertain');
			expect(second?.state).toBe('awaiting-approval');
		});

		test('once npm shows the package, the second push is cancelled without starting', async () => {
			const { first, second } = await (await pushedAgain()).npmReturns();
			expect(first).toMatchObject({ state: 'succeeded', publications: [{ outcome: 'succeeded' }] });
			expect(second).toMatchObject({ state: 'cancelled', attempts: 0 });
			expect(world.github.dispatches).toHaveLength(1);
		});

		test('the pages then show one published release, and the second push in the history', async () => {
			const { id, finished, npmReturns } = await pushedAgain();
			const { listed } = await npmReturns();
			expect(overview(overviewData(listed))).toMatchObject({
				attention: 0,
				releases: [{ commit: finished.sourceSha, verified: 1 }],
			});
			await using page = await runsPage(listed);
			expect(page.words(releaseBadge)).toEqual(['✓ 1.1.0']);
			expect(page.links('.stage-text > a')).toEqual([`#${finished.id}`]);
			expect(page.words('form[data-action="publish"]')).toEqual([]);
			expect(page.document.getElementById(id)).not.toBeNull();
		});
	});

	test('a required package that was skipped needs attention', () => {
		const { finished } = sample('skipped');
		expect(finished).toMatchObject({ state: 'blocked', publications: [{ outcome: 'skipped' }] });
		expect(card(finished).missing).toEqual(['pkg:npm/widget']);
		const set = releaseGroup('publish-packages', 'widget', [npmWidget.id]);
		expect(releaseSetSummaries([{ ...finished, releaseSet: set }])[0]?.state).toBe('attention');
	});

	describe('the release workflow was cancelled on GitHub', () => {
		const settledAs = (state: Execution['state']) => ({ state, publications: [{ outcome: state }] });

		test('the package was already on npm: the release succeeded', async () => {
			const { finished } = await finishedRelease('cancelled', true);
			expect(finished).toMatchObject(settledAs('succeeded'));
		});

		test('the package appears later: the release changes from cancelled to succeeded', async () => {
			const { api, finished } = await finishedRelease('cancelled');
			const checkRegistries = () => world.run(Automation.use(service => service.scheduled));
			expect(finished).toMatchObject(settledAs('cancelled'));
			world.npm.publish('widget', '1.0.0');
			await checkRegistries();
			await world.wait(61_000);
			expect(await only(api, 'release')).toMatchObject(settledAs('cancelled'));
			world.npm.publish('widget', widgetVersion);
			await checkRegistries();
			expect(await only(api, 'release')).toMatchObject(settledAs('succeeded'));
		});

		test('npm answers with an invalid package: the release failed', async () => {
			const { api, repository } = await finishedRelease('cancelled');
			world.network.serve('registry.npmjs.org', () => Response.json({ name: 'widget', version: widgetVersion }));
			await world.coordinator(repository).packagePublished('npm', 'widget', widgetVersion);
			expect(await only(api, 'release')).toMatchObject(settledAs('failed'));
		});

		test('an operator also cancelled it in Beepboop: it stays cancelled', async () => {
			const { api, repository, finished } = await finishedRelease('cancelled');
			const coordinator = world.coordinator(repository);
			expect((await coordinator.cancel(finished.id, operator)).cancelledBy).toEqual(operator);
			world.npm.publish('widget', widgetVersion);
			await coordinator.packagePublished('npm', 'widget', widgetVersion);
			expect(await only(api, 'release')).toMatchObject(settledAs('cancelled'));
		});
	});
});

describe('a release that cannot start', () => {
	test('it says so when the branch of its workflow was deleted', async () => {
		const { api, repository, pull } = await versionPullRequest(stream => {
			stream.release.workflow.ref = 'maintenance';
		});
		const { sha } = world.github.merge(repository, pull.number);
		passChecks(repository, sha);
		repository.refs.set('heads/maintenance', sha);
		await world.push(repository);
		await world.wait(1_000);
		await approveRelease(api, sha);
		repository.refs.delete('heads/maintenance');
		await world.wait(16_000);
		expect(world.github.dispatches).toHaveLength(0);
		expect((await only(api, 'release')).reason).toContain('Workflow ref maintenance no longer exists');
	});

	test('it waits for approval when GitHub does not confirm the merged version PR', async () => {
		const { api, repository, pull } = await versionPullRequest(stream => {
			stream.versionScope = 'per-package';
			stream.release.publishWhen = 'version-pr-merged';
		});
		const { sha } = world.github.merge(repository, pull.number);
		passChecks(repository, sha);
		world.network.serve('api.github.com', request =>
			new URL(request.url).pathname.includes('/compare/')
				? Response.json({ message: 'Integration cannot read ancestry' }, { status: 403 })
				: world.github.handle(request));
		const log = loggedErrors();
		await world.push(repository);
		await world.wait(1_000);
		const release = await only(api, 'release');
		expect(release.state).toBe('awaiting-approval');
		expect(release.approvedBy).toBeUndefined();
		expect(log.events()).toContainEqual(expect.objectContaining({
			event: 'preparation-merge.failed',
			repository: repository.name,
			pull: `${github}/pull/${pull.number}`,
			error: expect.stringContaining('HTTP 403'),
		}));
	});
});

describe('more runs than fit on one page of 200', () => {
	const row = (id: string, repository: number, state: Execution['state'], document: string, at: number) =>
		world.db.prepare('INSERT OR REPLACE INTO executions(id,repository_id,state,document,updated_at) VALUES(?,?,?,?,?)')
			.bind(id, repository, state, document, at);
	const save = (runs: Execution[]) =>
		world.db.batch(runs.map(run => row(run.id, run.repositoryId, run.state, JSON.stringify(run), run.updatedAt)));
	const deleteRuns = () => world.db.prepare('DELETE FROM executions').run();
	const backfill = () => Effect.runPromise(new ProjectionBackfill(world.db).drain());
	const many = (length: number, make: (i: number) => Execution) => Array.from({ length }, (_, i) => make(i));
	const load = (repository?: string, execution?: string) => {
		const query = { ...(repository && { repository }), ...(execution && { execution }) };
		return world.run(loaders.executions({ env: world.env, actor: 'admin', query }));
	};
	const waiting = async () => {
		const data = await world.run(loaders.overview({ env: world.env, actor: 'admin', query: {} }));
		return ids(overview(data).waiting);
	};

	describe('with 207 runs that an older version stored as blocked', () => {
		async function blockedRuns() {
			const { finished, releaseExecution } = await finishedRelease('pending');
			const workflow = { ...defined(finished.workflow), publications: ['pkg:npm/unreported'] };
			const missing = runFrom({ ...finished, workflow });
			await deleteRuns();
			await save([
				runFrom(finished)('waiting-for-npm', 1, { state: 'blocked' }),
				runFrom(releaseExecution)('needs-approval', 2, { state: 'blocked' }),
				...many(205, i => missing(`missing-${i}`, i + 3, { state: 'blocked' })),
			]);
			await backfill();
			return new Store(world.db);
		}

		test.each(
			[
				{ state: 'awaiting-approval', id: 'needs-approval' },
				{ state: 'blocked', id: 'missing-204' },
				{ state: 'verifying', id: 'waiting-for-npm' },
			] as const,
		)('filtering on $state finds $id', async ({ state, id }) => {
			const store = await blockedRuns();
			const found = await Effect.runPromise(store.filteredExecutions({ states: [state], limit: 1 }));
			expect(found).toMatchObject([{ id, state }]);
		});

		test('the runs that wait for something come first', async () => {
			const page = await Effect.runPromise((await blockedRuns()).executions());
			expect(page).toHaveLength(200);
			expect(ids(page.slice(0, 2))).toEqual(['needs-approval', 'waiting-for-npm']);
		});

		test('reading the page again gives the same runs and writes nothing', async () => {
			const store = await blockedRuns();
			const page = await Effect.runPromise(store.executions());
			world.db.reset();
			expect(await Effect.runPromise(store.executions())).toEqual(page);
			expect(world.db.queries.some(query => query.writes)).toBe(false);
		});
	});

	describe('1.0.0 failed, then 1.1.0 published `widget` and `helper` in separate runs', () => {
		async function publishedSeparately() {
			const { repository, finished } = await finishedRelease('pending');
			const configuration = structuredClone(finished.configuration);
			defined(configuration.streams[finished.stream]).mustPublish = ['pkg:npm/widget', 'pkg:npm/helper'];
			const run = runFrom({ ...finished, configuration }, Date.now());
			const publishing = (id: string, name: string) =>
				run(id, 0, {
					state: 'succeeded',
					publications: [{ ...npmWidget, name, id: `pkg:npm/${name}`, required: true, outcome: 'succeeded' }],
				});
			const failure = run('failed-1.0.0', -1, { state: 'failed', version: '1.0.0' });
			const store = new Store(world.db);
			const evidence = (candidate: Execution) => Effect.runPromise(store.completionEvidence([candidate]));
			return {
				run,
				repository,
				failure,
				evidence,
				publishing,
				coordinator: world.coordinator(repository),
				widget: publishing('widget-receipt', 'widget'),
				helper: publishing('helper-receipt', 'helper'),
			};
		}

		test('1.1.0 counts as complete only after both packages', async () => {
			const { coordinator, widget, helper, evidence, failure } = await publishedSeparately();
			await coordinator.enqueue(widget);
			expect(await evidence(failure)).toEqual([]);
			await coordinator.enqueue(helper);
			expect(await evidence(failure)).toHaveLength(1);
		});

		test.each([{ filter: 'all repositories' }, { filter: 'octo/widget' }])(
			'the failure needs nothing when both runs are off the page of $filter',
			async ({ filter }) => {
				const { coordinator, widget, helper, failure, run, repository } = await publishedSeparately();
				await coordinator.enqueue(widget);
				await coordinator.enqueue(helper);
				await deleteRuns();
				await save([
					failure,
					...many(202, i => run(`display-only-${i}`, -i - 10, { state: 'succeeded', publications: [] })),
				]);
				await backfill();
				const { executions: { readable }, completed } = await load(filter === repository.name ? filter : undefined);
				expect(readable).toHaveLength(200);
				expect(ids(readable)).toContain(failure.id);
				expect(ids(readable)).not.toContain(widget.id);
				expect(ids(readable)).not.toContain(helper.id);
				expect(needing(readable, completed)).not.toContain(failure.id);
			},
		);

		test('the proof is unchanged by later work, and only counts for older runs of the same stream', async () => {
			const { coordinator, widget, helper, publishing, failure, evidence, repository } = await publishedSeparately();
			await coordinator.enqueue(widget);
			await coordinator.enqueue(helper);
			const [completion] = await evidence(failure);
			await world.wait(1_000);
			await coordinator.enqueue({ ...publishing('later-work', 'widget'), operation: operationOf('extra') });
			await coordinator.reindex(repository.id);

			expect(await evidence(failure)).toEqual([defined(completion)]);
			expect(await evidence({ ...failure, repositoryId: failure.repositoryId + 1 })).toEqual([]);
			expect(await evidence({ ...failure, stream: streamName('unrelated') })).toEqual([]);
			expect(await evidence({ ...failure, updatedAt: defined(completion).completedAt + 1 })).toEqual([]);
		});
	});

	describe('a retry succeeded, two other approvals are still open', () => {
		async function openApprovals() {
			const { repository, releaseExecution, finished: retry } = await finishedRelease('pending', true);
			const approval = runFrom(releaseExecution, retry.createdAt);
			const helper = { ...npmWidget, name: 'helper', id: 'pkg:npm/helper', required: true };
			const earlierHelper = runFrom(retry, retry.createdAt)('earlier-helper', -4, {
				publications: [{ ...helper, outcome: 'succeeded' }],
			});
			const helperAgain = approval('publish-helper', -3, {
				workflow: { ...defined(releaseExecution.workflow), publications: [helper.id] },
			});
			const replaced = approval('replaced-release', -2, {});
			const docs = approval('publish-docs', -1, { operation: operationOf('docs') });
			await save([earlierHelper, helperAgain, replaced, docs]);
			return { repository, retry, earlierHelper, replaced, open: [docs.id, helperAgain.id].map(String) };
		}
		/** 197 newer runs push the retry and the earlier `helper` run off the page. */
		async function pushRetryOffPage() {
			const runs = await openApprovals();
			const later = runFrom(runs.retry, runs.retry.updatedAt);
			await save(many(197, i => later(`unrelated-${i}`, i + 1, { version: '1.2.0', publications: [] })));
			await backfill();
			return { ...runs, data: await load(runs.repository.name) };
		}

		test('only the approval that the retry replaced is gone', async () => {
			const { open } = await openApprovals();
			expect(await waiting()).toEqual(open);
		});

		test('that stays so when the retry is off the page', async () => {
			const { open, data, replaced, retry, earlierHelper } = await pushRetryOffPage();
			const shown = ids(data.executions.readable);
			expect(shown).toHaveLength(200);
			expect(shown).toEqual(expect.arrayContaining([replaced.id, ...open]));
			expect(shown).not.toContain(earlierHelper.id);
			expect(shown).not.toContain(retry.id);
			expect(await waiting()).toEqual(open);
		});

		test('Runs has a publish button for the two open approvals only', async () => {
			const { open, data } = await pushRetryOffPage();
			await using page = await renderPage('Executions', { data });
			const buttons = page.all('form[data-action="publish"]').map(form => form.closest('article')?.id);
			expect(buttons.sort()).toEqual(open);
		});
	});

	describe('GitHub reports old failures late, after their retries', () => {
		async function lateReports() {
			const { finished, repository } = await finishedRelease('pending');
			const start = Date.now();
			const run = runFrom({ ...finished, publications: [] }, start);
			/** `runId` is the order in which GitHub started the runs. */
			const startedAs = (runId: number) => ({
				trigger: parseExecutionTrigger(`observed:${runId}`),
				runId,
				runCreatedAt: start + runId,
			});
			const publishedWidget = { ...npmWidget, required: true, outcome: 'succeeded' as const };
			const group = (name: string, version: string, at: number) =>
				run(name, at, { state: 'succeeded', version, releaseSet: releaseGroup('tools', name) });

			const shown = [
				run('old-blocker', 35, {
					...startedAs(6),
					state: 'blocked',
					version: '3.0.0',
					github: { kind: 'action-required', status: 'completed', conclusion: 'action_required', completed: true },
				}),
				group('cli', '5.0.0', 34),
				cancelledBy(run('stopped-release', 33, {}), operator),
				run('failed-docs', 32, {
					...startedAs(3),
					state: 'failed',
					version: '2.0.0',
					operation: operationOf('docs'),
				}),
				run('old-cancellation', 31, { ...startedAs(2), state: 'cancelled', version: '3.0.0' }),
				run('old-failure', 30, { ...startedAs(1), state: 'failed', version: '2.0.0' }),
			];
			const offPage = [
				run('retry-failed', 5, { ...startedAs(4), state: 'failed', version: '2.0.0' }),
				run('retry-published', 9, {
					...startedAs(7),
					state: 'succeeded',
					version: '3.0.0',
					publications: [{ ...publishedWidget, version: '3.0.0' }],
				}),
				run('npm-published', 7, {
					state: 'succeeded',
					operation: operationOf('npm'),
					publications: [publishedWidget],
				}),
				group('sdk', '6.0.0', 8),
			];
			await deleteRuns();
			await save([...shown, ...offPage]);
			return { repository, run, shown, offPage };
		}
		async function pushRetriesOffPage() {
			const reports = await lateReports();
			const fillers = 200 - reports.shown.length;
			await save(many(fillers, i => reports.run(`filler-${i}`, 20, { state: 'succeeded', version: '4.0.0' })));
			await backfill();
			return { ...reports, data: await load(reports.repository.name) };
		}

		test('only the newest failure of each release needs attention', async () => {
			await lateReports();
			expect(await waiting()).toEqual(['stopped-release', 'failed-docs', 'retry-failed']);
		});

		test('the old failures stay settled when their retries are off the page', async () => {
			const { data, shown, offPage } = await pushRetriesOffPage();
			const listed = ids(data.executions.readable);
			expect(listed).toHaveLength(200);
			expect(listed).toEqual(expect.arrayContaining(ids(shown)));
			expect(listed.filter(id => ids(offPage).includes(id))).toEqual([]);
			expect(await waiting()).toEqual(['stopped-release', 'failed-docs']);
		});

		test('Runs has buttons for the open failure, not for the settled ones', async () => {
			const { data } = await pushRetriesOffPage();
			await using page = await renderPage('Executions', { data });
			for (const id of ['old-failure', 'old-cancellation', 'old-blocker']) {
				expect(page.words(`#${id} form[data-action]`)).toEqual([]);
			}
			expect(page.words('#failed-docs form[data-action="recover"] button')).toContain(recoveryActionLabels.retry);
		});

		test('Runs warns that the cancelled release was already published', async () => {
			const { data } = await pushRetriesOffPage();
			await using page = await renderPage('Executions', { data });
			expect(page.words('.release-pipeline > .notice')).toEqual([expect.stringContaining('already published')]);
		});

		test('a release set counts the run that is off the page, but does not link to it', async () => {
			const { data } = await pushRetriesOffPage();
			await using page = await renderPage('Executions', { data });
			expect(page.words('.execution-card > p')).toContain('2 of 2 runs complete.');
			expect(page.links('table tbody a')).toEqual(['#cli']);
			expect(page.document.getElementById('sdk')).toBeNull();
		});
	});

	describe('a link to one run', () => {
		const archived = { id: 99, name: 'octo/archived' }, damaged = { id: 100, name: 'octo/damaged' };
		const linked = executionIdOf('b'.repeat(64));

		/** `linked` belongs to octo/archived and is not on the first page. octo/damaged has an unreadable run. */
		async function linkedRun() {
			const { finished, repository } = await finishedRelease('pending');
			const known = await repositoryRecord(repository.id);
			const { repositories } = new Store(world.db);
			await Effect.runPromise(repositories.saveDiscovery({ ...known, ...archived }));
			await Effect.runPromise(repositories.saveDiscovery({ ...known, ...damaged }));
			await deleteRuns();
			const run = runFrom(finished);
			await save([
				run(linked, 1, { state: 'cancelled', repositoryId: archived.id, repository: archived.name }),
				...many(201, i => run(`running-${i}`, i + 10, { state: 'running' })),
			]);
			await row('broken-document', damaged.id, 'failed', '{bad', 1).run();
			await backfill();
			return repository;
		}

		test('the first page lists every repository but not the run', async () => {
			const repository = await linkedRun();
			const { repositories, executions } = await load();
			expect(repositories).toEqual([archived.name, damaged.name, repository.name]);
			expect(ids(executions.readable)).not.toContain(linked);
		});

		test('the link adds the run to the page', async () => {
			await linkedRun();
			const data = await load(undefined, linked);
			expect(data.executions.readable).toHaveLength(201);
			await using page = await renderPage('Executions', { data }, `/executions?execution=${linked}`);
			expect(page.document.getElementById(linked)).not.toBeNull();
		});

		test('a repository filter only allows the runs of that repository', async () => {
			const repository = await linkedRun();
			expect(ids((await load(repository.name, linked)).executions.readable)).not.toContain(linked);
			expect(ids((await load(archived.name, linked)).executions.readable)).toEqual([linked]);
		});

		test('an unreadable run is shown under its repository', async () => {
			await linkedRun();
			const data = await load(damaged.name, 'broken-document');
			expect(data.executions.readable).toEqual([]);
			expect(data.executions.unreadable.map(run => run.id)).toEqual(['broken-document']);
			await using page = await renderPage('Executions', { data }, `/runs?repository=${damaged.name}`);
			expect(page.words('.execution-card .eyebrow')).toEqual(['Repository 100']);
			const filtered = page.document.querySelector('[data-executions-repository]');
			expect(filtered?.getAttribute('data-executions-repository')).toBe(damaged.name);
		});
	});

	describe('reading the state of old runs with large documents', () => {
		/** `onUpdate` sees the values of every update that the backfill sends. */
		async function backfillLargeRuns(onUpdate: (values: readonly unknown[], execute: typeof world.db.execute) => void) {
			const large = (size: number) => JSON.stringify({ description: 'λ'.repeat(size) });
			await world.db.batch(
				[300_000, 300_000, 700_000].map((size, i) => row(`legacy-${i}`, 1, 'failed', large(size), 1)),
			);
			const execute = world.db.execute.bind(world.db);
			spyOn(world.db, 'execute').mockImplementation((query, values) => {
				if (query.startsWith('UPDATE executions')) onUpdate(values, execute);
				return execute(query, values);
			});
			await backfill();
		}
		const first = (query: string) => world.db.prepare(query).first();

		test('every run gets a state, in updates below the 2 MB limit of D1', async () => {
			const sizes: number[] = [];
			await backfillLargeRuns(values => {
				for (const value of values) if (typeof value === 'string') sizes.push(Buffer.byteLength(value));
			});
			expect(sizes).not.toBeEmpty();
			expect(Math.max(...sizes)).toBeLessThan(2_000_000);
			expect(await first('SELECT COUNT(*) AS remaining FROM executions WHERE state_version IS NULL'))
				.toEqual({ remaining: 0 });
		});

		test('a run that changes in the meantime keeps its new state', async () => {
			let changed = false;
			await backfillLargeRuns((_, execute) => {
				if (changed) return;
				changed = true;
				execute('UPDATE executions SET state = ?, document = ? WHERE id = ?', ['cancelled', '{}', 'legacy-0']);
			});
			expect(await first("SELECT state,document FROM executions WHERE id='legacy-0'"))
				.toEqual({ state: 'cancelled', document: '{}' });
		});
	});
});

describe('what needs my attention', () => {
	describe('a release with many earlier attempts', () => {
		/** One earlier attempt of each kind, all of release 1.1.0. */
		function earlierAttempts() {
			const { unapproved } = sample('published');
			const attempt = runFrom({ ...unapproved, publications: [] }, Date.now());
			const open = [
				...(['blocked', 'uncertain', 'failed', 'cancelled'] as const).map((state, i) => attempt(state, i, { state })),
				attempt('manual', 4, {
					reason: 'checks failed: CI',
					gateFindings: [{ kind: 'checks-failed', checks: ['CI'] }],
				}),
				attempt('automatic', 5, { approvedBy: 'start' }),
			];
			const stopped = ([prepareOperation, operationOf('release')] as const).map(operation =>
				cancelledBy(attempt(`stop-${operation}`, 6, { operation }), operator)
			);
			return { attempt, open, stopped };
		}
		/** The same attempts, but each of another version, so that nothing replaces them. */
		const separateReleases = () => runsPage(earlierAttempts().open.map((run, i) => ({ ...run, version: `2.0.${i}` })));

		test.each([
			['blocked', 'Cancel run'],
			['uncertain', 'Sync with GitHub'],
		])('a run that is %s has the button "%s"', async (id, button) => {
			await using page = await separateReleases();
			expect(page.words(`#${id} button`)).toContain(button);
		});

		test('a run that waits for approval can check again and be published, by hand or automatically', async () => {
			await using page = await separateReleases();
			expect(page.all('#manual form[data-action="checks"]')).toHaveLength(1);
			const publish = page.all('form[data-action="publish"]');
			expect(publish.map(form => [form.closest('article')?.id, form.getAttribute('data-automatic')]).sort())
				.toEqual([['automatic', 'true'], ['manual', null]]);
		});

		function publishedAfterAll() {
			const { attempt, open, stopped } = earlierAttempts();
			const plan = attempt('plan', 7, { operation: prepareOperation, state: 'succeeded' });
			const ship = runFrom(sample('published').finished, Date.now())('ship', 8, {});
			const earlier = [...open, ...stopped];
			return { runs: [ship, ...earlier, plan], earlier, ship };
		}

		test('Overview lists none of them once the release is published', () => {
			const { runs, ship } = publishedAfterAll();
			const { active, waiting, releases } = overview(overviewData(runs));
			expect(ids(waiting)).toEqual([]);
			expect(active).toBe(0);
			expect(releases).toMatchObject([{
				commit: ship.sourceSha,
				verified: 1,
				executions: [{ id: 'plan' }, { id: 'ship' }],
			}]);
		});

		test('Runs shows them as earlier runs, without buttons, once the release is published', async () => {
			const { runs, earlier } = publishedAfterAll();
			await using page = await runsPage(runs);
			expect(page.words(releaseBadge)).toEqual(['✓ 1.1.0']);
			expect(page.links('.stage-text > a')).toEqual(['#plan', '#ship']);
			expect(page.words('.release-pipeline > .notice, form[data-action], details[open]')).toEqual([]);
			const older = page.all('.stage-detail')
				.filter(detail => detail.querySelector('summary')?.textContent.includes('earlier run'))
				.map(detail => detail.querySelector('article')?.id);
			expect(older.sort()).toEqual(ids(earlier).sort());
		});
	});

	describe('the outcome of the extra package `helper` is unknown', () => {
		const helper = { ...npmWidget, name: 'helper', id: 'pkg:npm/helper', required: false };

		function unknownHelper() {
			const { finished } = sample('published');
			const attempt = runFrom(finished);
			const unknown = attempt('check-helper', 1, {
				state: 'uncertain',
				publications: [{ ...helper, outcome: 'uncertain' }],
			});
			return { finished, attempt, unknown };
		}

		test('publishing only `widget` leaves the release open, with a sync button', async () => {
			const { attempt, unknown } = unknownHelper();
			await using page = await runsPage([attempt('widget-only', 2, {}), unknown]);
			expect(page.words(releaseBadge)).toEqual(['Needs attention']);
			expect(page.all('.stage-detail[open] article').map(run => run.id)).toEqual(['check-helper']);
			expect(page.words('#check-helper form[data-action="recover"] button')).toEqual(['Sync with GitHub']);
		});

		test('publishing both packages closes it', async () => {
			const { finished, attempt, unknown } = unknownHelper();
			const both = attempt('both', 3, {
				publications: [...finished.publications, { ...helper, outcome: 'succeeded' }],
			});
			await using page = await runsPage([both, unknown]);
			expect(page.words(releaseBadge)).toEqual(['✓ 1.1.0']);
			expect(page.all('.stage-detail[open] article')).toEqual([]);
			expect(page.words('#check-helper form[data-action="recover"] button')).toEqual([]);
		});
	});

	test('a green push that released nothing is on no page', () => {
		const { finished } = sample('published');
		const push = runFrom({
			...finished,
			operation: operationOf('publish'),
			trigger: parseExecutionTrigger('observed:1'),
			refNamespace: 'heads',
			version: undefined,
			publications: [],
		})('push', 1, { state: 'blocked' });
		const { releases, waiting, history } = dashboard([push], [], []);
		expect({ releases, waiting, history }).toEqual({ releases: [], waiting: [], history: [] });
	});

	describe('npm has not shown 1.1.0', () => {
		/** The run finished `minutes` ago and npm did not have the package since. */
		function waitingSince(minutes: number, changes: ExecutionChanges = {}) {
			const { finished, record } = sample('waitingForNpm');
			const awaitingSince = Date.now() - minutes * 60_000;
			return { run: runFrom({ ...finished, awaitingSince }, awaitingSince)('release', 1, changes), record };
		}

		test('for 31 minutes: Overview lists the release and says which package is missing', async () => {
			const { run, record } = waitingSince(31);
			await using page = await renderPage('Overview', { data: overviewData([run], [record]) }, '/');
			expect(page.words('.metric strong').slice(0, 2)).toEqual(['1', '0']);
			expect(page.words('.attention-title')).toEqual([
				'octo/widget / main 1.1.0: Release run widget 1.1.0 is not on npm.',
			]);
			expect(page.words('.attention-item .badge')).toEqual(['not published']);
		});

		test('for 31 minutes: Runs shows the release as "Needs attention"', async () => {
			await using page = await runsPage([waitingSince(31).run]);
			expect(page.words(releaseBadge)).toEqual(['Needs attention']);
		});

		const attention = (run: Execution, records: RepositoryRecord[] = [], completed: CompletedRelease[] = []) =>
			ids(overview(overviewData([run], records, completed)).waiting);

		test('for 29 minutes: nothing needs attention yet', () => {
			expect(attention(waitingSince(29).run)).toEqual([]);
		});

		test('but the inventory found it: nothing needs attention', () => {
			const { run, record } = waitingSince(31);
			for (const pkg of defined(record.inventory).packages) {
				Object.assign(pkg, { published: widgetVersion, publicationStatus: 'published' });
			}
			expect(attention(run, [record])).toEqual([]);
		});

		test('but 1.2.0 was released since: nothing needs attention', () => {
			const { run } = waitingSince(31);
			const { repositoryId, stream } = run;
			expect(attention(run, [], [{ repositoryId, stream, version: '1.2.0', completedAt: Date.now() }])).toEqual([]);
		});

		test('and you cancelled the release: nothing needs attention', () => {
			expect(attention(waitingSince(31, { releaseCancelledBy: operator }).run)).toEqual([]);
		});

		test('because it could not be reached: the reason says so', () => {
			const { run } = waitingSince(31);
			const publications = run.publications.map(publication => ({ ...publication, outcome: 'uncertain' as const }));
			expect(overview(overviewData([{ ...run, publications }])).waiting.map(({ reason }) => reason)).toEqual([
				'Beepboop could not check whether widget 1.1.0 is on npm.',
			]);
		});
	});

	describe('pushes to a branch that did not release a version', () => {
		/** Runs of the release workflow on `master`. `runId` is the order in which GitHub started them. */
		function pushes() {
			const { finished } = sample('published');
			const push = runFrom({
				...finished,
				operation: operationOf('publish'),
				refNamespace: 'heads',
				version: undefined,
				publications: [],
			}, Date.now());
			return {
				finished,
				push: (id: string, runId: number, changes: ExecutionChanges) =>
					push(id, runId, { trigger: parseExecutionTrigger(`observed:${runId}`), ...changes }),
			};
		}

		test('only the newest failure of a workflow needs attention', () => {
			const { push } = pushes();
			const runs = [
				push('first', 1, { state: 'failed' }),
				push('second', 2, { state: 'failed' }),
				push('third', 3, { state: 'failed' }),
			];
			expect(ids(overview(overviewData(runs)).waiting)).toEqual(['third']);
		});

		test('the failures are settled once a newer run published the package', () => {
			const { finished, push } = pushes();
			const runs = [
				push('first', 1, { state: 'failed' }),
				push('published', 2, { state: 'succeeded', publications: finished.publications }),
			];
			expect(ids(overview(overviewData(runs)).waiting)).toEqual([]);
		});

		test.each<[string, ExecutionChanges]>([
			['is busy', { state: 'running' }],
			['was cancelled', { state: 'cancelled' }],
			['had nothing to publish', { state: 'blocked' }],
		])('a failure still needs attention when a newer run %s', (_, newer) => {
			const { push } = pushes();
			const runs = [push('failure', 1, { state: 'failed' }), push('newer', 2, newer)];
			expect(ids(overview(overviewData(runs)).waiting)).toContain('failure');
		});

		test('a failure of another workflow still needs attention', () => {
			const { push } = pushes();
			const runs = [
				push('docs', 1, { state: 'failed', operation: operationOf('docs') }),
				push('publish', 2, { state: 'failed' }),
			];
			expect(ids(overview(overviewData(runs)).waiting).sort()).toEqual(['docs', 'publish']);
		});

		test('a release that needs attention comes before newer pushes', () => {
			const { finished, push } = pushes();
			const release = runFrom({ ...finished, publications: [] }, Date.now())('release', 1, { state: 'failed' });
			const runs = [push('push', 2, { state: 'failed' }), release];
			expect(ids(overview(overviewData(runs)).waiting)).toEqual(['release', 'push']);
		});
	});

	describe('the outcome of a package in a release set is unknown', () => {
		const set = (workflowId: string) => releaseGroup(workflowId, 'widget', [npmWidget.id], 1);

		function unknownInSet() {
			const attempt = runFrom({ ...sample('published').finished, releaseSet: set('first') });
			const unknown = attempt('unknown', 1, {
				state: 'uncertain',
				publications: [{ ...npmWidget, required: true, outcome: 'uncertain' }],
			});
			return { attempt, unknown };
		}

		test('a retry in the same set settles it', () => {
			const { attempt, unknown } = unknownInSet();
			expect(releaseSetSummaries([unknown, attempt('retried', 2, {})])).toMatchObject([
				{ state: 'succeeded', complete: 1, total: 1, executions: [{ id: 'retried' }] },
			]);
		});

		test('a run of another set does not', () => {
			const { attempt, unknown } = unknownInSet();
			const other = attempt('independent', 2, { releaseSet: set('second') });
			expect(releaseSetSummaries([unknown, other])).toMatchObject([
				{ id: 'first', state: 'attention', recoveryId: unknown.id },
				{ id: 'second', state: 'succeeded' },
			]);
		});

		test('a run that published another version does not', () => {
			const { attempt, unknown } = unknownInSet();
			const next = attempt('other-version', 2, {
				publications: [{ ...npmWidget, version: '2.0.0', required: true, outcome: 'succeeded' }],
			});
			expect(needing([unknown, next])).toEqual([unknown.id]);
		});

		test('a run for 2.0.0 is not verified by the package of 1.1.0', () => {
			const { attempt } = unknownInSet();
			const next = attempt('next', 3, {
				state: 'uncertain',
				manifestTargets: [{ id: npmWidget.id, version: '2.0.0' }],
				publications: [{ ...npmWidget, version: '2.0.0', required: true, outcome: 'uncertain' }],
			});
			const release = summary(next, attempt('retried', 2, {}));
			expect(release).toMatchObject({ verified: 0, needing: [next.id] });
			expect(pipeline(release, Date.now())?.publications).toMatchObject([{ version: '2.0.0', outcome: 'uncertain' }]);
		});
	});

	test('a new version plan replaces the failed plan of its own group only', () => {
		const { finished } = sample('waitingForNpm');
		const prepare = runFrom({ ...finished, operation: prepareOperation, version: undefined, publications: [] });
		const plan = (id: string, at: number, group: string, state: 'failed' | 'succeeded') =>
			prepare(id, at, {
				state,
				preparation: {
					_tag: 'Delegated',
					plan: {
						_tag: 'ReleaseSet',
						sourceSha: finished.sourceSha,
						requiresPreparation: true,
						groups: [{ id: group, packages: [`pkg:npm/${group}`], version: '1.1.0' }],
						operations: [],
						lockfiles: [],
						edits: [],
						diagnostics: [],
						publicationOrder: [],
					},
				},
			});
		const runs = [
			plan('web', 0, 'web', 'failed'),
			plan('cli', 1, 'cli', 'failed'),
			plan('cli-2', 2, 'cli', 'succeeded'),
		];
		expect(needing(runs)).toEqual([executionIdOf('web')]);
	});

	describe('a failed run of 1.1.0, when only the record of a later release is left', () => {
		test.each<{ failed: string; change: ExecutionChanges; completed: string; open: boolean }>([
			{ failed: 'release', change: {}, completed: '1.0.9', open: true },
			{ failed: 'release', change: {}, completed: '1.1.0', open: true },
			{ failed: 'release', change: {}, completed: '1.1.0+build', open: true },
			{ failed: 'release', change: {}, completed: '1.2.0', open: false },
			{
				failed: 'release of a set',
				change: { releaseSet: releaseGroup('batch', 'web') },
				completed: '1.2.0',
				open: true,
			},
			{ failed: 'version PR', change: { operation: prepareOperation }, completed: 'unknown', open: true },
			{ failed: 'version PR', change: { operation: prepareOperation }, completed: '1.1.0', open: false },
			{ failed: 'version PR', change: { operation: prepareOperation }, completed: '1.1.0+build', open: false },
			{
				failed: 'version PR without a version',
				change: { operation: prepareOperation, version: 'unknown' },
				completed: '1.1.0',
				open: false,
			},
			{
				failed: 'version PR that failed after the release',
				change: { operation: prepareOperation, updatedAt: 9 },
				completed: '1.1.0',
				open: true,
			},
		])('$failed, completed $completed: needs attention = $open', ({ change, completed: version, open }) => {
			const { finished } = sample('waitingForNpm');
			const run = runFrom({ ...finished, publications: [] })('problem', 1, { state: 'failed', ...change });
			const { repositoryId, stream } = finished;
			expect(needing([run], [{ repositoryId, stream, version, completedAt: 8 }])).toEqual(open ? [run.id] : []);
		});

		test('a failed version PR needs attention when nothing was completed', () => {
			const run = runFrom(sample('waitingForNpm').finished)('problem', 1, {
				operation: prepareOperation,
				state: 'failed',
				publications: [],
			});
			expect(needing([run])).toEqual([run.id]);
		});
	});

	describe('a run that ended a week ago', () => {
		const week = 7 * 86_400_000;
		const atAge = (state: Execution['state'], age: number) => {
			const run = runFrom(sample('waitingForNpm').finished)('old', 0, { state });
			return overview(overviewData([run]), age);
		};

		test.each(
			[
				{ state: 'failed', listed: false },
				{ state: 'cancelled', listed: false },
				{ state: 'blocked', listed: true },
				{ state: 'awaiting-approval', listed: true },
			] as const,
		)('$state: still needs attention = $listed', ({ state, listed }) => {
			const { waiting, attention } = atAge(state, week);
			expect(ids(waiting)).toEqual(listed ? ['old'] : []);
			expect(attention).toBe(listed ? 1 : 0);
		});

		test.each(['failed', 'cancelled'] as const)('%s needs attention until then', state => {
			expect(ids(atAge(state, week - 1).waiting)).toEqual(['old']);
		});

		test('its release is still listed', () => {
			expect(ids(atAge('failed', week).releases.flatMap(release => release.executions))).toEqual(['old']);
		});

		test('a run that an operator cancelled never needs attention', () => {
			const run = cancelledBy(runFrom(sample('waitingForNpm').finished)('closed', 0, {}), operator);
			const { waiting, releases } = overview(overviewData([run]), 1);
			expect(ids(waiting)).toEqual([]);
			expect(ids(releases.flatMap(release => release.executions))).toEqual(['closed']);
		});
	});

	describe('a release that is not approved yet', () => {
		const unapproved = () => inState(sample('waitingForNpm').unapproved, 'awaiting-approval');

		test('it waits for you when you publish by hand', () => {
			const run = unapproved();
			expect(needing([run])).toEqual([run.id]);
			expect(executionStateLabel(run)).toBe('waiting for you to publish');
		});

		test.each<{ reason: string; change: (run: ReturnType<typeof unapproved>) => Execution }>([
			{ reason: 'the release was started before', change: run => ({ ...run, approvedBy: 'start' }) },
			{ reason: 'the stream publishes by itself', change: automaticRelease },
			{
				reason: 'you already asked to publish this commit',
				change: run => ({ ...run, approvalRequest: { actor: operator, sourceSha: run.sourceSha } }),
			},
		])('it waits for the checks when $reason', ({ change }) => {
			const run = change(unapproved());
			expect(needing([run])).toEqual([]);
			expect(executionStateLabel(run)).toBe('waiting for checks');
			expect(overview(overviewData([run]))).toMatchObject({ attention: 0, active: 1 });
		});

		test('an attempt that waits for you leaves the automatic one in progress', () => {
			const attempt = runFrom(unapproved(), Date.now());
			const runs = [attempt('by-hand', 1, {}), attempt('automatic', 2, { approvedBy: 'start' })];
			expect(overview(overviewData(runs))).toMatchObject({ attention: 1, active: 1 });
		});

		test('an automatic release with a failed check needs you', () => {
			const run: Execution = {
				...unapproved(),
				approvedBy: 'start',
				reason: 'checks failed: test',
				gateFindings: [{ kind: 'checks-failed', checks: ['test'] }],
			};
			expect(overview(overviewData([run]))).toMatchObject({ attention: 1, active: 0, waiting: [{ id: run.id }] });
			expect(executionStateLabel(run)).toBe('cannot publish yet');
			expect(releaseStatus(summary(run))).toMatchObject({ tone: 'warn', label: 'checks failed: test' });
		});

		test('while checks run, the page explains that it will start by itself', () => {
			const run: Execution = {
				...unapproved(),
				approvedBy: 'start',
				reason: 'publish running',
				gateFindings: [{ kind: 'checks-running', checks: ['publish'] }],
			};
			expect(releaseStatus(summary(run))).toMatchObject({
				label: 'waiting for checks',
				detail: `${checksPolicy}\n0 of 1 required publications verified`,
			});
			expect(card(run).wait).toEqual({
				fact: 'The release workflow will start automatically once checks pass.',
				detail: `${checksPolicy}.`,
			});
		});

		test('after a merged version PR, the page says that you merged it', () => {
			const run: Execution = { ...unapproved(), approvedBy: mergeApprover };
			expect(card(run).wait?.detail).toStartWith('You merged the version PR.');
		});

		test('a failed check request shows a short commit', () => {
			const run: Execution = { ...unapproved(), approvedBy: 'start', reason: `commit check error: ${'f'.repeat(40)}` };
			expect(label(run)).toBe('commit check error: ffffffffffff');
		});
	});
});

describe('finding a release', () => {
	describe('the order of releases', () => {
		const newestActiveFirst = [
			'Version 1.3.0', // waits for approval
			'Version 1.2.0', // pending
			'Version 1.1.0', // running
			'Version 1.4.0', // cancelled
			'Version 1.0.0', // failed, but updated last
		];
		const releases = () => {
			const create = runFrom({ ...sample('waitingForNpm').finished, publications: [] });
			return (['failed', 'running', 'pending', 'awaiting-approval', 'cancelled'] as const).map((state, i) =>
				create(state, i, { state, updatedAt: 100 - i, version: `1.${i}.0` })
			);
		};

		test('Overview counts one that needs you and one that is active', () => {
			expect(overview(overviewData(releases()))).toMatchObject({
				waiting: [{ id: 'awaiting-approval' }],
				attention: 1,
				active: 1,
			});
		});

		test('Overview starts with what needs you, then the unfinished releases', async () => {
			const data = overviewData(releases(), [sample('waitingForNpm').record]);
			await using page = await renderPage('Overview', { data }, '/');
			expect(page.words('h2').slice(0, 2)).toEqual(['Needs your attention', 'Recent releases']);
			expect(page.words('article h2')).toEqual(newestActiveFirst);
			expect(page.words('.release-path li')).toContain('Review and merge any version PR');
			expect(page.words('.release-path li')).toContain('Publish the release');
		});

		test('Runs starts with the unfinished releases', async () => {
			await using page = await runsPage(releases());
			expect(page.words('.release-pipeline > header h2')).toEqual(newestActiveFirst);
		});
	});

	describe('a retry is running', () => {
		const attempts = () => {
			const run = runFrom(sample('published').finished);
			return {
				retry: run('retry', 2, { state: 'running', publications: [] }),
				failed: run('first', 2, { state: 'failed', publications: [] }),
				published: run('published', 1, {}),
			};
		};

		test.each<{ situation: string; runs: (made: ReturnType<typeof attempts>) => Execution[] }>([
			{ situation: 'started in the same millisecond as the failure', runs: a => [a.failed, a.retry] },
			{ situation: 'started in the same millisecond, listed first', runs: a => [a.retry, a.failed] },
			{ situation: 'follows a run that published the package', runs: a => [a.retry, a.published] },
		])('the release is in progress when the retry $situation', ({ runs }) => {
			const release = summary(...runs(attempts()));
			expect(release.latest.id).toBe(executionIdOf('retry'));
			expect(releaseStatus(release).label).toBe('In progress');
			expect(needing(runs(attempts()))).toEqual([]);
		});
	});

	describe('Runs filtered on one repository', () => {
		const select = (repository: string) =>
			world.run(loaders.executions({ env: world.env, actor: 'admin', query: { repository } }));

		test('it loads the runs of that repository', async () => {
			const { finished, repository } = await finishedRelease('pending', true);
			const { selected, executions } = await select(repository.name);
			expect(selected).toBe(repository.name);
			expect(ids(executions.readable)).toContain(finished.id);
		});

		test('an unknown repository is not selected', async () => {
			await finishedRelease('pending', true);
			expect((await select('octo/missing')).selected).toBeUndefined();
		});

		/** 1.0.0 was cancelled twice, then 1.1.0 was published. */
		function filteredPage() {
			const { finished } = sample('published');
			const old = runFrom({ ...inState(finished, 'cancelled'), version: '1.0.0', publications: [] });
			const readable = [old('obsolete', 1, {}), old('abandoned', 2, {}), runFrom(finished)('current', 3, {})];
			const { repositoryId, stream } = finished;
			const unreadable = [{ id: 'broken', repositoryId, error: 'Cannot read this execution' }];
			const page = () =>
				runsPage(readable, {
					completed: [{ repositoryId, stream, version: '1.1.0', completedAt: 3 }],
					executions: { readable, unreadable },
					repositories: ['octo/widget', 'octo/gadget'],
					selected: 'octo/widget',
				});
			return { readable, page };
		}

		test('the filter stays on that repository, also after a refresh', async () => {
			await using page = await filteredPage().page();
			expect(page.words('.repository-filter option')).toEqual(['All repositories', 'octo/gadget', 'octo/widget']);
			expect(page.words('.repository-filter option[selected]')).toEqual(['octo/widget']);
			const refresh = page.document.querySelector('[data-executions-latest]');
			expect(refresh?.getAttribute('data-executions-repository')).toBe('octo/widget');
		});

		test('an unreadable run shows its error', async () => {
			await using page = await filteredPage().page();
			expect(page.words('#broken pre')).toEqual(['Cannot read this execution']);
		});

		test('the cancelled attempts are in the history, closed and without buttons', async () => {
			await using page = await filteredPage().page();
			expect(page.all('.execution-history article').map(run => run.id)).toEqual(['obsolete', 'abandoned']);
			expect(page.words('.execution-history form, .release-detail[open]')).toEqual([]);
		});

		test('without the record of the finished release, the last cancelled attempt needs attention', () => {
			expect(needing(filteredPage().readable)).toEqual([executionIdOf('abandoned')]);
		});
	});

	describe('CI runs around a release', () => {
		const checks = operationOf('checks');

		/** Runs of a workflow that Beepboop only watches. `runId` is the order in which GitHub started them. */
		function watched() {
			const { finished: release } = sample('waitingForNpm');
			const now = Date.now();
			const workflow = { ...defined(release.workflow), mode: 'observe' as const };
			const run = runFrom({
				...inState(release, 'succeeded'),
				version: undefined,
				release: undefined,
				publications: [],
				operation: operationOf('ci'),
				workflow: { ...workflow, publications: [] },
			}, now);
			const startedAs = (runId: number) => ({ trigger: parseExecutionTrigger(`observed:${runId}`) });
			return { release, now, workflow, run, startedAs };
		}

		function busyRepository() {
			const { release, now, run, startedAs } = watched();
			const builds = Array.from({ length: 12 }, (_, i) => run(`build-${i}`, i, startedAs(200 + i)));
			const runs = [
				...builds,
				release,
				run('old-failure', 20, { state: 'failed', ...startedAs(199) }),
				run('running-build', 15, { state: 'running', ...startedAs(212) }),
				run('failed-checks', 13, { operation: checks, state: 'failed', ...startedAs(181), runCreatedAt: now - 5 }),
				run('older-checks', 14, { operation: checks, ...startedAs(180), runCreatedAt: now - 10 }),
			];
			const { repositoryId, stream } = release;
			const completed = [{ repositoryId, stream, version: '2.0.0', completedAt: now + 100 }];
			return { release, now, builds, runs, completed };
		}

		test('only the newest failure needs attention, also when older results come in later', () => {
			const { runs, completed, now } = busyRepository();
			expect(ids(overview(overviewData(runs, [], completed), now).waiting)).toEqual(['failed-checks']);
		});

		test('Overview lists the release, not the CI runs', () => {
			const { release, runs, completed, now } = busyRepository();
			const { releases } = overview(overviewData(runs, [], completed), now);
			expect(ids(releases.map(({ latest }) => latest))).toEqual([release.id]);
		});

		test('Runs puts the finished CI runs in the closed history', async () => {
			const { builds, runs, completed } = busyRepository();
			await using page = await runsPage(runs, { completed });
			expect(page.all('.execution-history:not([open]) article').map(run => run.id).sort()).toEqual(
				[...ids(builds), 'older-checks', 'old-failure'].sort(),
			);
			expect(page.words('.execution-history').join(' ')).not.toContain('Still to publish');
		});

		test('a tag run counts as a release', () => {
			const { workflow, run, startedAs } = watched();
			const tag = run('tag', 21, {
				...startedAs(210),
				state: 'failed',
				version: '1.2.0',
				refNamespace: 'tags',
				operation: operationOf('observe-release'),
				workflow: { ...workflow, refs: undefined, publications: undefined },
			});
			expect(overview(overviewData([tag])).releases).toMatchObject([{ latest: { id: 'tag' } }]);
		});

		test('a run lists each missing publication once', () => {
			const { workflow, run } = watched();
			const required = ['npm:widget', 'pkg:npm/widget', 'pkg:npm/widget@1.0.0', 'pkg:npm/widget@2.0.0'];
			const publish = run('ship', 22, {
				operation: operationOf('publish'),
				workflow: { ...workflow, publications: required },
			});
			expect(card(publish).missing).toEqual(['npm:widget', 'pkg:npm/widget@1.0.0', 'pkg:npm/widget@2.0.0']);
		});
	});
});

describe('following a release', () => {
	describe('recovery buttons', () => {
		const commit = 'b'.repeat(40);
		function brokenRuns() {
			const { finished } = sample('waitingForNpm');
			const attempt = runFrom(finished);
			const workflow = defined(finished.workflow);
			const failedJob = attempt('failed-job', 1, {
				state: 'failed',
				attempts: 1,
				runId: 321,
				workflowSha: commit,
				workflow: { ...workflow, refs: { phase: 'version', prefix: 'v', aliases: [], signed: false } },
			});
			return {
				failedJob,
				file: workflow.file,
				page: () =>
					runsPage([
						attempt('never-started', 2, {
							state: 'failed',
							attempts: 0,
							version: '1.1.1',
							approvedAt: undefined,
						}),
						failedJob,
						attempt('unknown-result', 3, { state: 'uncertain', version: '1.1.2' }),
					]),
			};
		}

		test.each<{ run: string; actions: (keyof typeof recoveryActionLabels)[] }>([
			{ run: 'failed-job', actions: ['retry', 'redispatch'] },
			{ run: 'never-started', actions: ['retry'] },
			{ run: 'unknown-result', actions: ['reconcile'] },
		])('$run offers $actions', async ({ run, actions }) => {
			await using page = await brokenRuns().page();
			const form = `#${run} form[data-action="recover"][action="${routes.executionsRecover.path}"]`;
			expect(page.all(`${form} [name="recovery"]`).map(input => input.getAttribute('value'))).toEqual(actions);
			expect(page.words(`${form} button`)).toEqual(actions.map(action => recoveryActionLabels[action]));
		});

		test('a failed job links to its run, workflow and commits', async () => {
			const { failedJob, file, page: open } = brokenRuns();
			await using page = await open();
			expect(page.links('#failed-job form[data-action="recover"] a')).toEqual([
				`${github}/actions/runs/321`,
				`${github}/blob/${commit}/.github/workflows/${file}`,
				`${github}/commit/${commit}`,
				`${github}/commit/${failedJob.sourceSha}`,
				`${github}/actions/workflows/${file}`,
			]);
		});
	});

	test('a step with a run per package stays open until the last package is done', async () => {
		const { finished } = sample('waitingForNpm');
		const publish = runFrom({ ...finished, operation: operationOf('publish'), publications: [], runAttempt: 1 });
		const core = { manager: 'npm' as const, id: 'pkg:npm/core' }, cli = { ...core, id: 'pkg:npm/cli' };
		const runs = [
			publish('core-failed', 0, { state: 'failed', package: core }),
			publish('core-retry', 1, { state: 'running', package: core }),
			publish('cli', 2, { state: 'succeeded', package: cli }),
		];
		expect(label(...runs)).toBe('In progress');
		await using page = await runsPage(runs);
		expect(page.words('.pipeline small')).toContain('running, 1 of 2 packages succeeded, attempt 2');
		expect(page.all('.stage-detail[open] article').map(run => run.id)).toEqual(['core-retry']);
	});

	/** The steps of a release as the page shows them: [name, note, colour]. */
	const steps = (...runs: Execution[]) =>
		defined(pipeline(summary(...runs), Date.now())).stages.map(step => [String(step.operation), step.note, step.tone]);

	describe('the release workflow is done and another workflow publishes the package', () => {
		/** `publishers` run one after the other, after the release workflow. None of them has started yet. */
		function releaseWorkflowDone(...publishers: string[]) {
			const { finished } = sample('published');
			const stream = defined(finished.configuration.streams[finished.stream]);
			defined(stream.release.workflow).publications = [];
			stream.workflows = Object.fromEntries(publishers.map((name, i) => [name, {
				file: `${name}.yml`,
				inputs: {},
				required: true,
				mode: 'observe',
				ref: 'refs/tags/v*',
				needs: [publishers[i - 1] ?? 'release'],
				publications: ['pkg:npm/widget'],
			}]));
			const run = runFrom({ ...finished, publications: [] });
			const publisherRun = (state: 'succeeded' | 'cancelled' | 'failed') =>
				run('publish', 2, {
					operation: operationOf('publish'),
					trigger: parseExecutionTrigger('observed:11'),
					state,
					publications: finished.publications.map(publication => ({ ...publication, outcome: state })),
				});
			return { release: run('release', 1, {}), publisherRun };
		}

		test('the release is not green yet: it is publishing and waits for GitHub', () => {
			const { release } = releaseWorkflowDone('publish');
			expect(label(release)).toBe('Publishing');
			expect(steps(release)).toEqual([
				['release', '0 of 1 published', 'active'],
				['publish', 'waiting for GitHub', 'active'],
			]);
		});

		test('a publisher that comes after another one waits to start', () => {
			const { release } = releaseWorkflowDone('publish', 'crates');
			expect(steps(release).slice(1)).toEqual([
				['publish', 'waiting for GitHub', 'active'],
				['crates', 'waiting to start', 'waiting'],
			]);
		});

		test.each([
			{ publishers: ['publish'] },
			{ publishers: ['publish', 'crates'] },
		])('Overview counts one active release while it waits for $publishers', ({ publishers }) => {
			const { release } = releaseWorkflowDone(...publishers);
			expect(overview(overviewData([release])).active).toBe(1);
		});

		test('a publisher still waits for GitHub while npm checks the package of another one', () => {
			const { release, publisherRun } = releaseWorkflowDone('publish', 'crates');
			const { stream, configuration } = release;
			defined(defined(configuration.streams[stream]).workflows.crates).needs = ['release'];
			const verifying = { ...inAnyState(publisherRun('succeeded'), 'verifying'), publications: [] };
			expect(steps(release, verifying).at(-1)).toEqual(['crates', 'waiting for GitHub', 'active']);
			expect(overview(overviewData([release, verifying])).active).toBe(2);
		});

		test('the release can be cancelled once', () => {
			const { release } = releaseWorkflowDone('publish');
			expect(canCancelRelease([release])).toBe(true);
			const cancelled = { ...release, releaseCancelledBy: operator };
			expect(label(cancelled)).toBe('Cancelled');
			expect(canCancelRelease([cancelled])).toBe(false);
		});

		test.each(
			[
				{ outcome: 'succeeded', badge: '✓ 1.1.0', tone: 'ok' },
				{ outcome: 'cancelled', badge: 'Needs attention', tone: 'warn' },
				{ outcome: 'failed', badge: 'Needs attention', tone: 'warn' },
			] as const,
		)('publishing $outcome: the release shows "$badge"', ({ outcome, badge, tone }) => {
			const { release, publisherRun } = releaseWorkflowDone('publish');
			const runs = [release, publisherRun(outcome)];
			expect(label(...runs)).toBe(badge);
			expect(steps(...runs)[0]?.[2]).toBe(tone);
		});

		test('no workflow publishes the package: the release shows "Not published"', () => {
			const { release } = releaseWorkflowDone();
			expect(label(release)).toBe('Not published');
		});
	});

	test.each(
		[
			{ first: 'test', state: 'succeeded', shown: ['test', 'release', 'ship', 'index'] },
			{ first: 'ship', state: 'cancelled', shown: ['ship', 'index'] },
		] as const,
	)('a release that starts at $first shows the steps $shown', ({ first, state, shown }) => {
		const { finished } = sample('waitingForNpm');
		const stream = defined(finished.configuration.streams[finished.stream]);
		const workflow = (file: string, ...needs: string[]) => ({ file, inputs: {}, required: true, needs });
		stream.release.workflow = workflow('release.yml', 'test');
		stream.workflows = {
			test: workflow('test.yml'),
			ship: workflow('ship.yml', 'release'),
			index: workflow('index.yml', 'ship'),
		};
		const run = runFrom({ ...finished, publications: [] })(first, 1, { operation: operationOf(first), state });
		expect(steps(run).map(([name, note]) => [name, note])).toEqual(
			shown.map(name => [name, name === first ? state : 'not run']),
		);
	});

	describe('a job failed after the package was published', () => {
		const published = () => ({ ...sample('published').finished, reason: runFailedNote });

		test('Runs shows a green step that explains the failure', async () => {
			await using page = await runsPage([published()]);
			expect(page.words('.pipeline li[data-tone="ok"] small')).toEqual(['succeeded, workflow run failed']);
			expect(page.document.body.textContent).toContain(runFailedNote);
		});

		test('Overview shows the version as published, with the count in the tooltip', async () => {
			await using page = await renderPage('ReleaseSummary', { releases: releaseSummaries([published()]) });
			expect(page.words('.section-heading .badge[title="1 of 1 required publications verified"]')).toEqual(['✓ 1.1.0']);
			expect(page.document.body.textContent).not.toContain('required publications verified');
		});
	});
});
