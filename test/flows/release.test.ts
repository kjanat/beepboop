import { describe, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { begin, runAction, runIdentity } from '@root/test/support/actions.ts';
import { discoveredWidget } from '@root/test/support/client.ts';
import { defined } from '@root/test/support/defined.ts';
import { executionIdOf, operationOf } from '@root/test/support/execution-ids.ts';
import type { ExecutionChanges } from '@root/test/support/executions.ts';
import { inAnyState } from '@root/test/support/executions.ts';
import { ownerId } from '@root/test/support/github.ts';
import { bearer, text } from '@root/test/support/http.ts';
import { packedRelease } from '@root/test/support/packed-release.ts';
import { loggedErrors } from '@root/test/support/process.ts';
import { prepareReleaseSet, releaseSet } from '@root/test/support/release-sets.ts';
import { approveRelease, only, prepareRelease, releaseExecutions } from '@root/test/support/releases.ts';
import { editableConfiguration, jsonFile, npmManifest, passChecks, widget } from '@root/test/support/repositories.ts';
import { fakeSigner, signingKey } from '@root/test/support/signing.ts';
import { streamName } from '@root/test/support/streams.ts';
import { beginTagRun, tagObserver } from '@root/test/support/tag-run.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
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
import type { Execution } from '@/release/domain/execution/types.ts';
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

type Component = Parameters<experimental_AstroContainer['renderToString']>[0];
const componentModule = mutableStruct({
	default: Schema.declare<Component>((value): value is Component => typeof value === 'function'),
});

let world: World;
eachWorld(created => {
	world = created;
});

function load(repository?: string, execution?: string) {
	const query = { ...(repository && { repository }), ...(execution && { execution }) };
	return world.run(loaders.executions({ env: world.env, actor: 'admin', query }));
}

function runFrom(base: Execution, start = 0) {
	return (id: string, at: number, { state = base.state, ...changes }: ExecutionChanges): Execution => ({
		...inAnyState(base, state),
		id: executionIdOf(id),
		createdAt: start + at,
		updatedAt: start + at,
		...changes,
	});
}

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
	return { document, all, words, [Symbol.asyncDispose]: () => page.happyDOM.close() };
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

const widgetVersion = '1.1.0';
const npmWidget = { manager: 'npm' as const, name: 'widget', id: 'pkg:npm/widget', version: widgetVersion };
const operator = { kind: 'admin' as const, subject: String(ownerId) };

function releaseGroup(workflowId: string, group: string, mustPublish: string[] = [], operationCount = 2) {
	return { workflowId, preparationId: executionIdOf(workflowId), group, mustPublish, operationCount };
}

async function startPublisher(repo: ReturnType<typeof widget>, id: string) {
	await world.wait(16_000);
	const workflow = defined(repo.runs.at(-1));
	workflow.status = 'in_progress';
	const identity = runIdentity(repo, workflow, 'publish.yml');
	const begun = await begin(world, identity, id, 'main', 'release');
	return {
		identity,
		begun,
		report: (publications: unknown[]) => runAction(world, 'report', identity, {
			EXECUTION_ID: id,
			PUBLICATIONS: JSON.stringify(publications),
		}),
		async end(conclusion: 'success' | 'cancelled') {
			workflow.status = 'completed';
			workflow.conclusion = conclusion;
			await world.workflowRun(repo, workflow, conclusion, 'workflow_dispatch');
			await world.wait(2_000);
		},
	};
}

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
	await world.wait(1000);
	const { releaseExecution } = await approveRelease(api, sha);
	const publisher = await startPublisher(repository, releaseExecution.id);
	return { api, repository, releaseExecution, publisher };
}

async function finishedRelease(outcome: 'pending' | 'skipped' | 'cancelled', published = false) {
	const { api, repository, releaseExecution, publisher } = await publishingWidget();
	await publisher.report([{ ...npmWidget, outcome }]);
	if (published) world.npm.publish('widget', widgetVersion);
	await publisher.end(outcome === 'cancelled' ? 'cancelled' : 'success');
	return { api, repository, releaseExecution, finished: await only(api, 'release') };
}

describe('publishing a version commit', () => {
	test('prose edits during publication keep the approved commit until the next version', async () => {
		const config = editableConfiguration();
		config.streams.main.versionFiles = [{
			path: 'CHANGELOG.md',
			format: 'text',
			pattern: '^# (?<version>\\d+\\.\\d+\\.\\d+)',
		}];
		const { repository, api, publisher, releaseExecution } = await publishingWidget({
			'.github/beepboop.json': jsonFile(config),
			'CHANGELOG.md': '# 1.1.0\n',
		});
		const push = async (notes: string, version?: string) => {
			const { sha } = world.github.push(repository, {
				...(version ? { 'package.json': npmManifest('widget', version) } : {}),
				'CHANGELOG.md': `# ${version ?? widgetVersion}\n\n${notes}\n`,
			}, notes);
			passChecks(repository, sha);
			await world.push(repository);
			await world.wait(2_000);
			return sha;
		};
		await push('Fix a typo');
		expect((await only(api, 'release')).id).toBe(releaseExecution.id);
		await publisher.report([{ ...npmWidget, outcome: 'pending' }]);
		await publisher.end('success');
		await push('Add an example');
		expect(await only(api, 'release')).toMatchObject({ sourceSha: releaseExecution.sourceSha, state: 'verifying' });
		world.npm.publish('widget', widgetVersion);
		await world.wait(61_000);
		expect(await only(api, 'release')).toMatchObject({ sourceSha: releaseExecution.sourceSha, state: 'succeeded' });
		const sourceSha = await push('Release the next version', '1.2.0');
		const next = defined((await releaseExecutions(api)).find(run => run.sourceSha === sourceSha));
		expect((await api('/api/executions/publish', { id: next.id, sourceSha })).status).toBe(200);
	});

	test('the approved merge reaches the registry and records one release event for the same commit', async () => {
		const repo = widget(world.github);
		const api = bearer(world, await world.cliSession());
		world.npm.publish('widget', '1.0.0');
		const discovery = await api('/api/repositories/discover', { repository: repo.name });
		expect(discovery).toMatchObject({ status: 200, body: { name: repo.name } });
		const { plan, prepared } = await prepareRelease(api, {
			repositoryId: repo.id,
			stream: 'main',
			version: widgetVersion,
		});
		expect(plan.status).toBe(200);
		expect(prepared).toMatchObject({ status: 200, body: { state: 'ready' } });
		await world.wait(20_000);
		const pull = defined(repo.pulls[0]);
		expect(world.github.file(repo, 'package.json', pull.head.sha)).toContain('"version": "1.1.0"');
		const { sha } = world.github.merge(repo, pull.number);
		passChecks(repo, sha);
		expect((await world.push(repo)).status).toBe(202);
		await world.wait(1000);
		const candidate = await only(api, 'release');
		expect(candidate).toMatchObject({ state: 'awaiting-approval', sourceSha: sha });
		const { id } = candidate;
		const check = () => api('/api/executions/approval-readiness', { id });
		expect((await check()).body).toEqual({ pending: [], failed: [], blocked: [] });
		world.network.serve(
			'api.github.com',
			request =>
				new URL(request.url).pathname.endsWith('/status')
					? new Response(null, { status: 500 })
					: world.github.handle(request),
		);
		expect((await check()).status).toBe(502);
		world.network.serve('api.github.com', request => world.github.handle(request));
		expect(await api('/api/executions/publish', { id, sourceSha: sha })).toMatchObject({ body: { state: 'ready' } });

		const warnings = [
			['deprecated-key', '.github/beepboop.json', 'Use streams.main.release.'],
			['deprecated-begin-operation', '.github/workflows/mirror.yml', 'Use operation release.'],
		] as const;
		const warning = world.db.prepare(
			"UPDATE repositories SET document=json_insert(document,'$.findings[#]',json(?)) WHERE id=?",
		);
		for (const [code, path, message] of warnings) {
			await warning.bind(
				JSON.stringify({ code, message, severity: 'warning', subject: { kind: 'file', path } }),
				repo.id,
			).run();
		}
		const { begun, report, end, identity } = await startPublisher(repo, id);
		expect(world.github.dispatches[0]?.inputs.beepboop_execution_id).toBe(id);
		expect(begun.outputs['execution-id']).toBe(id);
		expect(JSON.parse(begun.outputs.context ?? '{}')).toMatchObject({ state: 'running' });
		expect(begun.logs.filter(line => line.startsWith('::warning'))).toEqual(
			warnings.map(([, path, message]) => `::warning file=${path}::${message}`),
		);

		const token = await runAction(world, 'token', identity, { EXECUTION_ID: id, PERMISSIONS: '{"contents":"read"}' });
		const login = token.outputs['bot-login'], email = token.outputs['bot-email'];
		expect(login).toMatch(/\[bot\]$/);
		expect(JSON.parse(token.outputs['git-identity'] ?? '')).toEqual({
			GIT_AUTHOR_NAME: login,
			GIT_AUTHOR_EMAIL: email,
			GIT_COMMITTER_NAME: login,
			GIT_COMMITTER_EMAIL: email,
		});
		expect(token.outputs.gitId).toBe(token.outputs['git-identity']);
		expect(token.logs.join('\n')).not.toContain('::warning::The gitId output');
		world.npm.publish('widget', widgetVersion);
		const tag = `v${widgetVersion}`;
		const receipt = await report([
			{ ...npmWidget, outcome: 'succeeded' },
			{
				manager: 'github-release',
				id: `github-release:${repo.name}`,
				name: repo.name,
				version: tag,
				outcome: 'succeeded',
			},
		]);
		expect(receipt.outputs.result).toContain('"outcome":"succeeded"');
		expect((await only(api, 'release')).release).toMatchObject({ tag, commit: sha });
		await end('success');
		const released = await only(api, 'release');
		expect(released.state).toBe('succeeded');
		const journal = await world.coordinator(repo).exportJournal();
		expect(journal.filter(({ key }) => key.startsWith('release-event:'))).toMatchObject([{
			key: `release-event:${releaseEventId({ ...released, version: widgetVersion })}`,
			value: { release: { tag, commit: sha } },
		}]);
	});

	test('waiting for npm uses one approval and one dispatch, then links the verified version', async () => {
		const { api, repository, releaseExecution, finished } = await finishedRelease('pending');
		expect(finished).toMatchObject({ state: 'verifying', publications: [{ outcome: 'pending' }] });
		expect(overview(overviewData([releaseExecution]))).toMatchObject({ attention: 1, active: 0 });
		expect(overview(overviewData([finished]))).toMatchObject({ attention: 0, active: 1 });
		const { id, sourceSha } = releaseExecution;
		expect((await api('/api/executions/publish', { id, sourceSha })).status).toBe(422);
		const card = (run: Execution) => executionCard(run, Date.now());
		const receipt = defined(finished.publications[0]);
		for (const outcome of ['pending', 'failed'] as const) {
			const shown = card({ ...finished, publications: [{ ...receipt, outcome }] });
			expect(shown.publications[0]?.href).toBe('https://www.npmjs.com/package/widget');
		}
		world.npm.publish('widget', widgetVersion);
		await world.wait(61_000);
		const success = await only(api, 'release');
		expect(success).toMatchObject({ state: 'succeeded', publications: [{ outcome: 'succeeded' }] });
		expect(world.github.dispatches).toHaveLength(1);
		expect(card(success)).toMatchObject({
			release: { tag: 'v1.1.0', href: 'https://github.com/octo/widget/releases/tag/v1.1.0' },
			publications: [{ href: 'https://www.npmjs.com/package/widget/v/1.1.0' }],
		});
		for (
			const [manager, name, version, url] of [
				['go', 'statute.kjanat.dev', '0.13.1', 'https://pkg.go.dev/statute.kjanat.dev@v0.13.1'],
				['npm', '@kjanat/beepboop', '0.1.0', 'https://www.npmjs.com/package/@kjanat/beepboop/v/0.1.0'],
				['jsr', '@kjanat/beepboop', '0.1.0', 'https://jsr.io/@kjanat/beepboop@0.1.0'],
			] as const
		) {
			const published = { ...defined(success.publications[0]), manager, name, version };
			expect(card({ ...success, publications: [published] }).publications[0]?.href).toBe(url);
		}
		await api('/api/repositories/discover', { repository: repository.name });
		const record = defined(await Effect.runPromise(new Store(world.db).repositories.get(repository.id)));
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

describe('release cancellation and recovery', () => {
	test('a cancelled retry on another commit cannot claim the publication or reopen a finished release', async () => {
		const { finished } = await finishedRelease('pending', true);
		const original = { ...finished, releaseCancelledBy: operator };
		const later = cancelledBy(
			runFrom(original)('retry', original.updatedAt + 1, {
				sourceSha: 'b'.repeat(40),
				releaseCancelledBy: undefined,
				publications: [],
			}),
			operator,
		);
		const published = overview(overviewData([later, original]));
		expect(published.releases).toMatchObject([{
			commit: original.sourceSha,
			attention: false,
			verified: 1,
			cancellable: false,
		}]);
		await using page = await runsPage([later, original]);
		expect(page.all('.execution-history article').map(run => run.id)).toEqual([later.id]);
		expect(page.all('form[data-action]')).toHaveLength(0);

		const unverified = { ...original, publications: [] };
		const unrelated = {
			...original,
			id: executionIdOf('other'),
			operation: operationOf('npm'),
			sourceSha: 'c'.repeat(40),
		};
		for (const rows of [
			[later, unverified],
			[later, unrelated, unverified],
			[{ ...later, publications: original.publications }, original],
		]) {
			const [release] = overview(overviewData(rows)).releases;
			expect(release?.executions.map(run => run.id)).toContain(later.id);
		}
	});

	test('only dormant duplicates whose operations are covered become history', async () => {
		const { finished, releaseExecution } = await finishedRelease('pending', true);
		const published = runFrom(finished, finished.updatedAt);
		const tag = `v${widgetVersion}`;
		const notes = {
			manager: 'github-release' as const,
			id: `github-release:${finished.repository}`,
			name: finished.repository,
			version: tag,
			outcome: 'succeeded' as const,
			required: false,
		};
		const ref = { ...notes, id: 'refs:github-release', manager: 'workflow' as const, version: widgetVersion };
		const child = published('release-notes', 1, {
			operation: operationOf('github-release'),
			workflow: {
				...defined(finished.workflow),
				publications: [notes.id],
				refs: { phase: 'version', prefix: 'v', signed: true, aliases: [] },
			},
			moduleTags: [{ id: 'pkg:go/github.com/acme/widget/lib', prefix: 'lib/v' }],
			publications: [notes, ref],
		});
		const sha = 'b'.repeat(40);
		const duplicate = runFrom(releaseExecution, finished.updatedAt)('duplicate-release', 2, {
			sourceSha: sha,
			attempts: 0,
			runId: undefined,
			publications: [],
		});
		const duplicateChild = runFrom(child, finished.updatedAt)('duplicate-release-notes', 3, {
			sourceSha: sha,
			state: 'cancelled',
			attempts: 0,
			runId: undefined,
			publications: [],
		});
		const split = { ...child, id: executionIdOf('release-ref'), publications: [ref] };
		const notesOnly: Execution = { ...child, publications: [notes] };
		for (
			const [attempt, evidence] of [
				[duplicate, [child]],
				[inAnyState(duplicate, 'cancelled'), [notesOnly, split]],
			] as const
		) {
			const rows = [finished, ...evidence, attempt, duplicateChild];
			const release = defined(overview(overviewData(rows)).releases[0]);
			const { commit, attention, cancellable } = release;
			expect({ commit, attention, cancellable }).toEqual({
				commit: finished.sourceSha,
				attention: false,
				cancellable: false,
			});
			expect(releaseStatus(release).label).toBe(`✓ ${widgetVersion}`);
			await using page = await runsPage(rows);
			expect(page.all('.execution-history article').map(run => run.id)).toEqual([attempt.id, duplicateChild.id]);
			expect(page.all('form[data-action]')).toHaveLength(0);
		}

		const existingTags = defined(child.moduleTags);
		const differentModule = { id: 'pkg:go/github.com/acme/widget/tools', prefix: 'tools/v' };
		const changedTargets: [Execution, Execution][] = [
			[child, { ...duplicateChild, moduleTags: [...existingTags, differentModule] }],
			[child, { ...duplicateChild, moduleTags: [differentModule] }],
			[{ ...child, moduleTags: undefined }, duplicateChild],
			[child, { ...duplicateChild, moduleTags: undefined }],
		];
		const policy = defined(defined(child.workflow).refs);
		const distro = (run: Execution, files: string[]): Execution => ({
			...run,
			workflow: {
				...defined(run.workflow),
				refs: { ...policy, immutable: true, distribution: { files, ancestry: 'ours' } },
			},
		});
		const distribution = distro(child, ['dist/cli']);
		changedTargets.push(
			[child, distro(duplicateChild, ['dist/cli'])],
			[distribution, distro(duplicateChild, ['dist/cli', 'dist/checksums'])],
			[distribution, duplicateChild],
		);
		for (const [earlier, later] of changedTargets) {
			const rows = [finished, earlier, duplicate, later];
			const release = defined(overview(overviewData(rows)).releases[0]);
			expect(release.executions.some(run => run.id === later.id)).toBe(true);
			await using page = await runsPage(rows);
			expect(page.document.getElementById(duplicate.id)?.querySelector('form[data-action="publish"]'))
				.toBeTruthy();
		}

		const automatic = structuredClone(duplicate.configuration);
		defined(automatic.streams[duplicate.stream]).release.publishWhen = 'version-commit-pushed';
		for (const active of [
			inAnyState(duplicateChild, 'pending'),
			inAnyState(duplicateChild, 'ready'),
			{ ...duplicate, configuration: automatic },
		]) {
			const rows = [finished, child, duplicate, active];
			const release = defined(overview(overviewData(rows)).releases[0]);
			expect(release.executions.some(run => run.id === active.id)).toBe(true);
			await using page = await runsPage(rows);
			expect(page.document.getElementById(active.id)?.querySelector('form[data-action="cancel"]')).toBeTruthy();
		}

		const workflow = defined(child.workflow);
		const differentRef = {
			...duplicateChild,
			workflow: { ...workflow, publications: [], refs: { ...defined(workflow.refs), prefix: 'release-' } },
		};
		for (const rows of [
			[finished, duplicate, duplicateChild],
			[
				finished,
				{ ...child, publications: [notes] },
				{ ...split, sourceSha: 'c'.repeat(40) },
				duplicate,
				duplicateChild,
			],
			[finished, child, duplicate, differentRef],
			[finished, { ...child, publications: [notes] }, duplicate, duplicateChild],
			[finished, { ...child, publications: [{ ...notes, version: 'v1.0.0' }, ref] }, duplicate, duplicateChild],
			[{ ...finished, publications: [] }, child, duplicate, duplicateChild],
			[finished, child, duplicate, { ...inAnyState(duplicateChild, 'running'), attempts: 1 }],
		]) {
			const release = defined(overview(overviewData(rows)).releases[0]);
			expect(release.executions.some(run => run.id === duplicateChild.id)).toBe(true);
		}
	});

	test('one warning links to the stopped member even when its sibling published the package', async () => {
		const { finished, repository } = await finishedRelease('pending');
		const attempt = runFrom({ ...finished, publications: [] });
		const stop = { ...cancelledBy(attempt('stopped', 2, {}), operator), releaseCancelledBy: operator };
		const npm = { ...npmWidget, outcome: 'succeeded' as const, required: false };
		const child = attempt('npm', 1, { operation: operationOf('npm'), state: 'succeeded', publications: [npm] });
		const quiet = defined(releaseSummaries([stop])[0]);
		expect(quiet).toMatchObject({
			attention: false,
			cancellable: false,
			publications: [{ id: npm.id, outcome: 'skipped' }],
		});
		expect(releaseStatus(quiet).label).toBe('Cancelled');
		expect(pipeline(quiet, Date.now())?.stages[0]?.tone).toBe('neutral');
		expect([finished, stop, child].filter(run => canCancelRelease([run])).map(run => run.id)).toEqual([finished.id]);

		const active = defined(
			releaseSummaries([inState({ ...child, publications: [] }, 'running'), {
				...stop,
				releaseCancelledBy: undefined,
			}])[0],
		);
		expect(releaseStatus(active).label).toBe('In progress');
		expect(active).toMatchObject({ cancellable: true });
		const notes = { ...npm, id: 'github-release:octo/widget', manager: 'github-release' as const };
		for (const independent of [
			{ ...child, version: '1.0.0' },
			{ ...child, stream: streamName('other') },
			{ ...child, publications: [notes] },
			{ ...child, publications: [{ ...npm, id: 'refs:release' }] },
		]) {
			expect(needing([stop, independent])).toEqual([]);
		}
		const marked = { ...child, releaseCancelledBy: operator };
		const branch: Execution = {
			...stop,
			version: undefined,
			refNamespace: 'heads',
			trigger: { kind: 'observed', runId: 42 },
			releaseStopScope: releaseScope(child),
		};
		for (const cancelled of [stop, branch]) {
			const { waiting, releases } = overview(overviewData([marked, cancelled]));
			expect(waiting.map(run => run.id)).toEqual([cancelled.id]);
			const summary = defined(releases.find(row => row.version === child.version));
			expect(summary).toMatchObject({ attention: true, cancelledAfterPublication: true });
			expect(releaseStatus(summary).detail).toContain('already published');
		}
		expect(needing([{ ...stop, releaseCancelledBy: undefined, publications: [npm] }])).toEqual([stop.id]);
		const record = defined(await Effect.runPromise(new Store(world.db).repositories.get(repository.id)));
		const pkg = defined(record.inventory.packages.find(pkg => pkg.manager === 'npm'));
		pkg.publicationStatus = 'published';
		const targets = [{ id: npm.id, version: npm.version }, { id: 'pkg:npm/other', version: '1.0.0' }];
		for (const run of [
			stop,
			{ ...branch, manifestTargets: targets },
			{ ...branch, publications: [{ ...npm, outcome: 'pending' as const }] },
		]) {
			for (const version of ['1.0.0', npm.version]) {
				pkg.published = version;
				expect(releaseSummaries([run], [record])[0]?.needing).toEqual(version === npm.version ? [run.id] : []);
			}
		}

		const groupA = { ...stop, releaseSet: releaseGroup('tools', 'a') };
		const groupB = { ...child, releaseSet: releaseGroup('tools', 'b'), version: '2.0.0' };
		expect(releaseSetSummaries([groupA])[0]).toMatchObject({ state: 'cancelled', cancellable: false });
		expect(releaseSetSummaries([groupA, groupB])[0]?.state).toBe('attention');
		expect(needing([groupA, groupB])).toEqual([groupA.id]);
	});

	test('before dispatch each frozen package uses its own planned version', async () => {
		const { repository, preparation } = await prepareReleaseSet(world);
		const saved = defined(await world.coordinator(repository).execution(preparation.id));
		const plan = saved.preparation?.plan;
		if (plan?._tag !== 'ReleaseSet') throw new Error('Expected the frozen release set');
		plan.groups.unshift({ id: 'other', packages: ['pkg:npm/other'], version: '1.0.0' });
		const record = defined(await Effect.runPromise(new Store(world.db).repositories.get(repository.id)));
		const pkg = defined(record.inventory.packages.find(pkg => pkg.manager === 'npm'));
		const held = { ...saved, releaseCancelledBy: operator };
		const status = () => defined(releaseSummaries([held], [record])[0]);
		expect(pkg.published).toBe('1.0.0');
		expect(releaseStatus(status()).label).toBe('Cancelled');
		pkg.published = widgetVersion;
		expect(status()).toMatchObject({ attention: true, cancelledAfterPublication: true, needing: [held.id] });
		expect(releaseStatus(status()).detail).toContain('already published');
	});

	async function delayed(stage: Execution, outcome: 'pending' | 'uncertain') {
		const { storage } = world.coordinators.instance(String(stage.repositoryId));
		const version = defined(stage.version);
		await storage.put(`execution:${stage.id}`, {
			...inState(stage, 'succeeded'),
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

	test('late evidence updates the warning without restarting a cancelled dependency', async () => {
		const { repository, executions } = await beginTagRun(world, {
			publish: tagObserver,
			mirror: { file: 'publish.yml', mode: 'dispatch', ref: 'main', needs: ['release'], publications: [] },
		});
		const control = world.coordinator(repository);
		const parent = defined((await executions()).find(row => row.operation === 'release'));
		const { version, storage, publish } = await delayed(parent, 'pending');
		await control.cancel(parent.id, operator, 'release');
		await world.wait(61_000);
		expect(releaseSummaries(await executions())[0]?.needing).toEqual([]);
		await publish();
		expect(await control.execution(parent.id)).toMatchObject({
			state: 'succeeded',
			releaseCancelledBy: operator,
			publications: [{ outcome: 'succeeded' }],
		});
		const rows = await executions();
		expect(rows.find(row => row.operation === 'mirror')?.state).toBe('cancelled');
		expect(releaseSummaries(rows)[0]).toMatchObject({ cancelledAfterPublication: true });
		expect(await control.releaseStopped(parent.repositoryId, parent.stream, version), 'The release remains stopped')
			.toBe(true);
		expect(await storage.get(`release-emitted:${releaseEventId({ ...parent, version })}`)).toBeUndefined();
		expect(await control.releaseEvents()).toEqual([]);
		expect(world.github.dispatches).toHaveLength(0);
	});

	test.each(['pending', 'uncertain'] as const)(
		'a %s receipt can settle while the release set is stopped',
		async outcome => {
			const { repository, workflowId, stored } = await releaseSet(world);
			const control = world.coordinator(repository);
			const build = await stored('build'), sibling = await stored('release');
			const other = {
				...build,
				releaseSet: { ...defined(build.releaseSet), group: 'other', mustPublish: [npmWidget.id] },
			};
			const retrySibling = outcome === 'pending';
			const { version, publish } = await delayed(retrySibling ? other : build, outcome);
			await control.cancel(retrySibling ? sibling.id : build.id, operator, 'release');
			await publish();
			const checked = await stored('build');
			expect(checked.publications[0]?.outcome).toBe('succeeded');
			expect(await control.releaseEvents()).toEqual([]);
			if (!retrySibling) {
				expect(releaseSetSummaries([checked, await stored('release')])[0]?.state).toBe('attention');
				expect([...world.releaseWorkflow.instances.keys()]).not.toContain(workflowId);
				expect(world.github.dispatches).toHaveLength(0);
				return;
			}
			const id = releaseEventId({ ...other, version });
			await control.recover(sibling.id, 'retry', operator);
			expect(await control.releaseEvents()).toMatchObject([{ id, release: { group: 'other' } }]);
			await control.acknowledgeReleaseEvent(id);
			await world.wait(61_000);
			expect(await control.releaseEvents()).toEqual([]);
		},
	);
});

describe('Publishing versioned artifacts', () => {
	const version = 'v1.1.0', sdk = 'go/v1.1.0', npm = 'widget-v1.1.0';
	const modulePath = 'github.com/octo/widget/go';
	const project = () => world.github.repository('octo/widget');
	const client = async () => bearer(world, await world.cliSession());
	const release = async () => only(await client(), 'release');
	const key = () => signingKey('Widget CI (Releases) <ci@example.org>');

	async function forget(id: string, field: 'draftRelease' | 'moduleTags') {
		const { storage } = world.coordinators.instance(String(project().id));
		const address = 'execution:' + id;
		const snapshot = decodeSync(mutableRecord(Schema.String, Schema.Unknown), await storage.get(address));
		expect(snapshot[field]).toBeDefined();
		delete snapshot[field];
		await storage.put(address, snapshot);
	}

	async function rediscover(files: Record<string, string | null>) {
		const repo = project();
		world.github.push(repo, files, 'Retire a package');
		const api = await client();
		expect((await api('/api/repositories/discover', { repository: repo.name })).status).toBe(200);
	}

	for (const source of ['unsigned', 'runner', 'binding'] as const) {
		test(`Git tag content and verification match the ${source} signing policy`, async () => {
			const signing = source === 'unsigned' ? undefined : key();
			const signer = source === 'binding' && signing ? fakeSigner(signing) : undefined;
			const { repository, tags, plan } = await packedRelease(world, undefined, signing && { key: signing, signer });
			const current = await release();
			const raw = defined(tags[version]);
			expect(current.state).toBe('succeeded');
			expect(current.publications).toContainEqual(
				expect.objectContaining({ id: 'refs:release', outcome: 'succeeded' }),
			);
			expect(world.github.file(repository, 'package.json', current.sourceSha)).toContain('"version": "1.1.0"');
			expect(raw.split('\n').slice(0, 3)).toEqual(['object ' + current.sourceSha, 'type commit', 'tag ' + version]);
			expect(raw.includes('-----BEGIN PGP SIGNATURE-----')).toBe(Boolean(signing));
			expect(repository.tagObjects.get(defined(repository.refs.get('tags/' + version)))?.verified).toBe(
				Boolean(signing),
			);
			expect(plan.publicKey).toBe(signer ? signing?.publicKey : undefined);
			if (signing) expect(raw).toContain('tagger ' + (signer ? signing.uid : 'Beepboop <bot@example.com>'));
			if (signer) {
				expect(signer.calls).toEqual([{ caller: 'beepboop:octo/widget', data: defined(raw.split('-----BEGIN')[0]) }]);
				expect(plan.changes[0]?.object?.trimEnd()).toBe(raw);
				expect(repository.refs.has('tags/' + npm)).toBe(false);
			} else {
				expect(plan.changes[0]?.object).toBeUndefined();
			}
		}, 30_000);
	}

	for (
		const [problem, message] of [
			['incomplete author', 'name and email'],
			['different key', 'Git verify-tag failed'],
		] as const
	) {
		test(`Signing stops on ${problem}`, async () => {
			const signer = fakeSigner(
				key(),
				problem === 'incomplete author'
					? { userId: 'widget-ci' }
					: { signWith: signingKey('Other <other@example.org>') },
			);
			await expect(packedRelease(world, undefined, { key: key(), signer })).rejects.toThrow(message);
			expect(signer.calls).toHaveLength(problem === 'incomplete author' ? 0 : 1);
			expect(project().refs.has('tags/' + version)).toBe(false);
		}, 30_000);
	}

	for (
		const [scenario, retry] of [
			['the package becomes private during publication', false],
			['signature verification recovers after publication', true],
		] as const
	) {
		test(`Package tags identify the approved source when ${scenario}`, async () => {
			const log = retry ? loggedErrors() : undefined;
			world.github.verifiesTags = !retry;
			const retire = () => rediscover({ 'package.json': npmManifest('widget', '1.1.0', { private: true }) });
			const signer = fakeSigner(key());
			const { repository: repo, plan } = await packedRelease(
				world,
				retry ? undefined : retire,
				{ key: key(), signer },
				false,
				undefined,
				false,
				true,
			);
			const ref = 'tags/' + npm;
			const current = await release();
			expect(current.state).toBe('succeeded');
			expect(plan.changes.map(change => change.name)).toEqual([version]);
			if (log) {
				await world.wait(10_000);
				expect(log.events()).toContainEqual(expect.objectContaining({
					event: 'package-tags.failed',
					tag: npm,
					executionId: current.id,
					error: expect.stringContaining('unsigned'),
				}));
				expect(repo.refs.has(ref)).toBe(false);
				world.github.verifiesTags = true;
				await world.coordinator(repo).enqueue(inState({
					...current,
					id: executionIdOf('widget-receipt'),
					operation: operationOf('npm-backfill'),
					trigger: parseExecutionTrigger('observed:2'),
				}, 'succeeded'));
			}
			for (let n = 0; n < 40 && !repo.refs.has(ref); n++) {
				await world.wait(250);
				await Bun.sleep(20);
			}
			expect(repo.tagObjects.get(defined(repo.refs.get(ref)))).toMatchObject({
				name: npm,
				commit: current.sourceSha,
				verified: true,
			});
			if (!retry) expect(signer.calls).toHaveLength(2);
		}, 30_000);
	}

	for (
		const [scenario, before] of [
			['a release predating saved module metadata', (id: string) => forget(id, 'moduleTags')],
			['a module removed from the current inventory', async () => {
				await rediscover({ '.github/beepboop.json': jsonFile(editableConfiguration(), '\t'), 'go/go.mod': null });
				const record = defined(await Effect.runPromise(new Store(world.db).repositories.get(project().id)));
				expect(record.inventory.packages.map(pkg => pkg.manager)).toEqual(['npm']);
			}],
		] as const
	) {
		test(`Both Git tags resolve to the approved source for ${scenario}`, async () => {
			const { tags } = await packedRelease(world, before, undefined, false, modulePath);
			const current = await release();
			expect(current.state).toBe('succeeded');
			expect(Object.keys(tags).sort()).toEqual([sdk, version]);
			for (const name of [sdk, version]) {
				expect(tags[name]).toContain(`object ${current.sourceSha}\ntype commit\ntag ${name}\n`);
			}
		}, 30_000);
	}

	for (const recovery of ['published release', 'workflow retry'] as const) {
		test(`A ${recovery} needs matching root and Go tags after a workflow failure`, async () => {
			const published = recovery === 'published release';
			const api = await client();
			const interrupted = new Error('Workflow stopped before publishing refs');
			await expect(packedRelease(
				world,
				async id => {
					const repo = project();
					const run = defined(repo.runs.find(item => item.inputs.beepboop_execution_id === id));
					if (published) {
						world.npm.publish('widget', '1.1.0');
						await runAction(world, 'report', runIdentity(repo, run, 'publish.yml'), {
							EXECUTION_ID: id,
							PUBLICATIONS: JSON.stringify([
								{ id: 'pkg:npm/widget', manager: 'npm', name: 'widget', version: '1.1.0', outcome: 'succeeded' },
							]),
						});
					}
					run.status = 'completed';
					run.conclusion = 'failure';
					await world.workflowRun(repo, run, 'failure', 'workflow_dispatch');
					throw interrupted;
				},
				undefined,
				published,
				modulePath,
			)).rejects.toBe(interrupted);
			await world.wait(16_000);
			const repo = project();
			const failed = await only(api, 'release');
			expect(failed.state).toBe('failed');
			expect(failed.moduleTags).toEqual([{ prefix: 'go/v', id: 'pkg:golang/' + modulePath }]);
			const { id, sourceSha } = failed;
			if (published) {
				defined(repo.releases.find(item => item.draft)).draft = false;
				for (const [name, state, char] of [[version, 'failed', 'a'], [sdk, 'succeeded', 'b']] as const) {
					world.github.recordTag(repo, name, char.repeat(40), sourceSha, true);
					await world.releasePublished(repo, version);
					await world.wait(16_000);
					const current = await only(api, 'release');
					expect(current.state).toBe(state);
					const receipts = current.publications.map(entry => entry.id).sort();
					expect(receipts).toEqual([
						'pkg:github/octo/widget',
						'pkg:npm/widget',
						...(name === sdk ? ['refs:release'] : []),
					]);
				}
				return;
			}
			repo.refs.set('tags/' + version, sourceSha);
			const file = '.github/workflows/publish.yml';
			const tip = world.github.push(repo, { [file]: world.github.file(repo, file) + '# new workflow\n' }, 'Edit CI');
			for (const [target, status] of [[undefined, 422], [tip.sha, 422], [sourceSha, 200]] as const) {
				if (target) repo.refs.set('tags/' + sdk, target);
				const reply = await api('/api/executions/recover', { id, recovery: 'retry' });
				expect(reply.status).toBe(status);
				if (status === 422) expect(text(reply.body, 'error')).toContain('prepare the release again');
			}
			await world.wait(16_000);
			expect((await only(api, 'release')).runAttempt).toBe(2);
		}, 30_000);
	}

	test('An SDK workflow can reuse the parent tag only for the same commit', async () => {
		const { repository: repo } = await packedRelease(world, undefined, undefined, false, modulePath, true);
		const parent = await release();
		const original = defined(repo.refs.get('tags/' + sdk));
		const coordinator = world.coordinator(repo);
		const record = defined(await Effect.runPromise(new Store(world.db).repositories.get(repo.id)));
		const ready = await world.run(requireReady(record));
		const run = world.github.run(repo, defined(parent.runId));
		const identity = runIdentity(repo, run, 'publish.yml');
		const start = async (sourceSha: string) => {
			const task = await world.run(createExecution(ready, {
				stream: streamName('sdk'),
				operation: 'release',
				version: '1.1.0',
				sourceSha,
				trigger: parseExecutionTrigger('sdk:' + sourceSha),
			}));
			await coordinator.enqueue(inState({
				...task,
				runId: run.id,
				runAttempt: run.attempt,
				workflowSha: defined(parent.workflowSha),
			}, 'running'));
			return { EXECUTION_ID: task.id };
		};
		const first = await start(parent.sourceSha);
		await expect(runAction(world, 'refs-plan', identity, {
			...first,
			DISTRIBUTION_ARTIFACT_ID: '1',
			DISTRIBUTION_ARTIFACT_DIGEST: 'd'.repeat(64),
		})).rejects.toThrow('Unexpected distribution artifact');
		const result = await runAction(world, 'refs-plan', identity, first);
		expect(JSON.parse(defined(result.outputs.result)).changes).toEqual([
			expect.objectContaining({ name: sdk, expected: original, commit: parent.sourceSha }),
		]);
		await runAction(world, 'refs-complete', identity, first);
		const later = world.github.push(repo, { 'go/widget.go': 'package widget\n' }, 'Add SDK code');
		const second = await start(later.sha);
		await expect(runAction(world, 'refs-plan', identity, second)).rejects.toThrow(sdk + ' already targets');
		expect((await coordinator.execution(second.EXECUTION_ID))?.refPlan).toBeUndefined();
		expect(repo.refs.get('tags/' + sdk)).toBe(original);
	}, 30_000);

	for (const draft of ['missing', 'untouched', 'stale with new human contributions'] as const) {
		test(`GitHub credits only people when the draft is ${draft}`, async () => {
			const contributor = draft === 'stale with new human contributions';
			const { repository } = await packedRelease(
				world,
				async id => {
					const repo = project();
					if (draft === 'missing') {
						repo.releases.length = 0;
						await forget(id, 'draftRelease');
					}
					if (contributor) {
						defined(repo.releases[0]).body = "## What's Changed\n* Outdated by @ci[bot]";
						repo.pulls.push({
							...world.github.pull(repo, 1),
							number: 2,
							title: 'Add examples',
							author: 'octo',
							head: { ref: 'examples', sha: world.github.head(repo) },
						});
					}
				},
				undefined,
				true,
			);
			const prep = world.github.pull(repository, 1);
			expect(prep).toMatchObject({ assignees: ['octo'], reviewers: ['octo'] });
			expect(repository.releases).toHaveLength(1);
			const page = defined(repository.releases[0]);
			expect(page).toMatchObject({ tag: version, draft: false });
			const url = 'https://github.com/octo/widget';
			expect(page.body.split('\n')).toEqual([
				"## What's Changed",
				`* ${prep.title} in ${url}/pull/1`,
				...(contributor
					? [
						`* Add examples by @octo in ${url}/pull/2`,
						'',
						'## New Contributors',
						`* @octo made their first contribution in ${url}/pull/2`,
					]
					: []),
				'',
				`**Full Changelog**: ${url}/commits/${version}`,
			]);
			const current = await release();
			expect(current.state).toBe('succeeded');
			expect(current.publications).toContainEqual(expect.objectContaining({
				manager: 'github-release',
				id: 'pkg:github/octo/widget',
				version,
				outcome: 'succeeded',
			}));
		}, 30_000);
	}
});

describe('Publication verification', () => {
	test('registry recovery retires a duplicate push without dispatching it or losing its history', async () => {
		const { repository, api, releaseExecution, finished } = await finishedRelease('pending');
		const { sha } = world.github.push(repository, { 'README.md': 'More docs' }, 'More docs');
		const trigger = { kind: 'release' as const, sourceSha: sha, version: widgetVersion };
		const id = await world.run(executionId(repository.id, releaseExecution.stream, 'release', trigger));
		const candidate = runFrom(releaseExecution)(id, Date.now(), { trigger, sourceSha: sha });
		await world.coordinator(repository).enqueue(candidate);
		world.network.serve('registry.npmjs.org', () => new Response(null, { status: 503 }));
		await world.wait(61_000);
		const waiting = await releaseExecutions(api);
		expect(waiting.find(run => run.id === finished.id)?.state).toBe('uncertain');
		expect(waiting.find(run => run.id === id)?.state).toBe('awaiting-approval');

		world.network.serve('registry.npmjs.org', request => world.npm.handle(request));
		world.npm.publish('widget', widgetVersion);
		await world.wait(61_000);
		const runs = await releaseExecutions(api);
		expect(runs.find(run => run.id === finished.id)).toMatchObject({
			state: 'succeeded',
			publications: [{ outcome: 'succeeded' }],
		});
		expect(runs.find(run => run.id === id)).toMatchObject({ state: 'cancelled', attempts: 0 });
		expect(world.github.dispatches).toHaveLength(1);
		expect(overview(overviewData(runs))).toMatchObject({
			attention: 0,
			releases: [{ commit: finished.sourceSha, verified: 1 }],
		});
		await using page = await runsPage(runs);
		expect(page.words('.release-pipeline > header .badge')).toEqual(['✓ 1.1.0']);
		expect(page.all('.stage-text > a').map(a => a.getAttribute('href'))).toEqual([`#${finished.id}`]);
		expect(page.words('form[data-action="publish"]')).toEqual([]);
		expect(page.document.getElementById(id)).not.toBeNull();
	});

	test('a skipped required package leaves action for the operator', async () => {
		const { finished } = await finishedRelease('skipped');
		expect(finished).toMatchObject({ state: 'blocked', publications: [{ outcome: 'skipped' }] });
		expect(executionCard(finished, Date.now()).missing).toEqual(['pkg:npm/widget']);
		const releaseSet = releaseGroup('publish-packages', 'widget', [npmWidget.id]);
		expect(releaseSetSummaries([{ ...finished, releaseSet }])[0]?.state).toBe('attention');
	});

	test.each(
		[
			['already published', 'succeeded'],
			['published after cancellation', 'succeeded'],
			['invalid registry receipt', 'failed'],
			['operator stopped the run', 'cancelled'],
		] as const,
	)('a cancelled workflow with %s settles as %s', async (scenario, state) => {
		const { api, repository, finished } = await finishedRelease('cancelled', scenario === 'already published');
		const coordinator = world.coordinator(repository);
		if (scenario !== 'already published') {
			expect(finished).toMatchObject({ state: 'cancelled', publications: [{ outcome: 'cancelled' }] });
		}
		switch (scenario) {
			case 'published after cancellation': {
				const scheduled = () => world.run(Automation.use(service => service.scheduled));
				world.npm.publish('widget', '1.0.0');
				await scheduled();
				await world.wait(61_000);
				expect((await only(api, 'release')).state).toBe('cancelled');
				world.npm.publish('widget', '1.1.0');
				await scheduled();
				break;
			}
			case 'invalid registry receipt':
				world.network.serve('registry.npmjs.org', () => Response.json({ name: 'widget', version: '1.1.0' }));
				await coordinator.packagePublished('npm', 'widget', '1.1.0');
				break;
			case 'operator stopped the run': {
				const stopped = await coordinator.cancel(finished.id, operator);
				expect(stopped.cancelledBy).toEqual(operator);
				world.npm.publish('widget', '1.1.0');
				await coordinator.packagePublished('npm', 'widget', '1.1.0');
				break;
			}
		}
		expect(await only(api, 'release')).toMatchObject({ state, publications: [{ outcome: state }] });
	});
});

describe('Release gate diagnostics', () => {
	test.each(['branch removed before dispatch', 'merge evidence unavailable'] as const)('%s', async scenario => {
		const repository = widget(world.github);
		const api = bearer(world, await world.cliSession());
		const configuration = editableConfiguration();
		const stream = configuration.streams.main;
		if (scenario === 'branch removed before dispatch') {
			stream.release.workflow.ref = 'maintenance';
		} else {
			stream.versionScope = 'per-package';
			stream.release.publishWhen = 'version-pr-merged';
		}
		world.npm.publish('widget', '1.0.0');
		world.github.push(repository, { '.github/beepboop.json': JSON.stringify(configuration) }, 'Configure release');
		passChecks(repository, world.github.head(repository));
		await api('/api/repositories/discover', { repository: repository.name });
		await prepareRelease(api, { repositoryId: repository.id, stream: 'main', version: '1.1.0' });
		await world.wait(20_000);

		const pull = defined(repository.pulls[0]);
		const merged = world.github.merge(repository, pull.number);
		passChecks(repository, merged.sha);
		if (scenario === 'branch removed before dispatch') {
			repository.refs.set('heads/maintenance', merged.sha);
			await world.push(repository);
			await world.wait(1_000);
			await approveRelease(api, merged.sha);
			repository.refs.delete('heads/maintenance');
			await world.wait(16_000);
			expect(world.github.dispatches).toHaveLength(0);
			expect((await only(api, 'release')).reason).toContain('Workflow ref maintenance no longer exists');
		} else {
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
				pull: `https://github.com/${repository.name}/pull/${pull.number}`,
				error: expect.stringContaining('HTTP 403'),
			}));
		}
	});
});

describe('Stored runs and history', () => {
	const appendRun = (id: string, repository: number, state: Execution['state'], document: unknown, at: number) =>
		world.db.prepare('INSERT OR REPLACE INTO executions(id,repository_id,state,document,updated_at) VALUES(?,?,?,?,?)')
			.bind(id, repository, state, JSON.stringify(document), at);
	const persist = (run: Execution) => appendRun(run.id, run.repositoryId, run.state, run, run.updatedAt);
	const waiting = async () => {
		const data = await world.run(loaders.overview({ env: world.env, actor: 'admin', query: {} }));
		return overview(data).waiting.map(run => run.id);
	};

	test('legacy runs are filterable and registry verification precedes a full page of blocked runs', async () => {
		const { finished, releaseExecution } = await finishedRelease('pending');
		const workflow = { ...defined(finished.workflow), publications: ['pkg:npm/unreported'] };
		const old = 'waiting-for-registry';
		const blocked = runFrom({ ...finished, workflow });
		await world.db.prepare('DELETE FROM executions').run();
		await world.db.batch([
			persist(runFrom(finished)(old, 1, { state: 'blocked' })),
			persist(runFrom(releaseExecution)('needs-approval', 2, { state: 'blocked' })),
			...Array.from({ length: 205 }, (_, i) => persist(blocked(`missing-${i}`, i + 3, { state: 'blocked' }))),
		]);
		await Effect.runPromise(new ProjectionBackfill(world.db).drain());
		const store = new Store(world.db);
		for (
			const [state, id] of [
				['awaiting-approval', 'needs-approval'],
				['blocked', 'missing-204'],
				['verifying', old],
			] as const
		) {
			const matching = await Effect.runPromise(store.filteredExecutions({ states: [state], limit: 1 }));
			expect(matching).toMatchObject([{ id, state }]);
		}
		const page = await Effect.runPromise(store.executions());
		expect(page).toHaveLength(200);
		expect(page.slice(0, 2).map(run => String(run.id))).toEqual(['needs-approval', old]);
		world.db.reset();
		expect(await Effect.runPromise(store.executions())).toEqual(page);
		expect(world.db.queries.some(query => query.writes)).toBe(false);
	});

	test('completion history accounts for publications beyond the visible runs page', async () => {
		const { repository, finished } = await finishedRelease('pending');
		const store = new Store(world.db);
		const coordinator = world.coordinator(repository);
		const configuration = structuredClone(finished.configuration);
		defined(configuration.streams[finished.stream]).mustPublish = ['pkg:npm/widget', 'pkg:npm/helper'];
		const live = runFrom({ ...finished, configuration }, Date.now());
		const receipt = (id: string, name: string) => live(id, 0, {
			state: 'succeeded',
			publications: [{
				id: `pkg:npm/${name}`,
				manager: 'npm',
				name,
				version: '1.1.0',
				required: true,
				outcome: 'succeeded',
			}],
		});
		const npm = receipt('widget-receipt', 'widget');
		const helper = receipt('helper-receipt', 'helper');
		const failure = live('older-release-failed', -1, { state: 'failed', version: '1.0.0' });

		await coordinator.enqueue(npm);
		expect(await Effect.runPromise(store.completionEvidence([failure]))).toEqual([]);
		await coordinator.enqueue(helper);
		const completion = defined((await Effect.runPromise(store.completionEvidence([failure])))[0]);
		await world.db.prepare('DELETE FROM executions').run();
		await world.db.batch([
			persist(failure),
			...Array.from({ length: 202 }, (_, i) => {
				const run = live(`display-only-${i}`, -i - 10, { state: 'succeeded', publications: [] });
				return persist(run);
			}),
		]);
		await Effect.runPromise(new ProjectionBackfill(world.db).drain());
		for (const repositoryFilter of [undefined, repository.name]) {
			const { executions: { readable }, completed } = await load(repositoryFilter);
			const visible = readable.map(run => run.id);
			expect(visible).toHaveLength(200);
			expect(visible).toContain(failure.id);
			expect(visible, 'Completion evidence must come from outside the execution page').not.toContain(npm.id);
			expect(visible, 'Both publication runs must be outside the page').not.toContain(helper.id);
			expect(needing(readable, completed), 'Completed work outside the page resolves this failure').not.toContain(
				failure.id,
			);
		}

		await world.wait(1_000);
		await coordinator.enqueue({ ...receipt('post-release-work', 'widget'), operation: operationOf('extra') });
		await coordinator.reindex(repository.id);
		for (
			const [candidate, expected] of [
				[failure, [completion]],
				[{ ...failure, repositoryId: failure.repositoryId + 1 }, []],
				[{ ...failure, stream: streamName('unrelated') }, []],
				[{ ...failure, updatedAt: completion.completedAt + 1 }, []],
			] as const
		) {
			expect(await Effect.runPromise(store.completionEvidence([candidate]))).toEqual([...expected]);
		}
	});

	test('paging out a successful retry does not reopen approval for the operation it replaced', async () => {
		const { repository, releaseExecution, finished } = await finishedRelease('pending', true);
		const approval = runFrom(releaseExecution, finished.createdAt);
		const helper = { ...npmWidget, name: 'helper', id: 'pkg:npm/helper', required: true };
		const previous = runFrom(finished, finished.createdAt)('previous-helper', -4, {
			publications: [{ ...helper, outcome: 'succeeded' }],
		});
		const missing = approval('publish-helper', -3, {
			workflow: { ...defined(releaseExecution.workflow), publications: [helper.id] },
		});
		const replaced = approval('old-release', -2, {});
		const independent = approval('publish-docs', -1, { operation: operationOf('docs') });
		const outstanding = [independent.id, missing.id];
		await world.db.batch([previous, missing, replaced, independent].map(persist));
		expect(await waiting(), 'The helper receipt predates its approval request').toEqual(outstanding);

		const later = runFrom(finished, finished.updatedAt);
		await world.db.batch(
			Array.from(
				{ length: 197 },
				(_, i) => persist(later(`unrelated-${i}`, i + 1, { version: '1.2.0', publications: [] })),
			),
		);
		await Effect.runPromise(new ProjectionBackfill(world.db).drain());
		const data = await load(repository.name);
		const visible = data.executions.readable.map(run => run.id);
		expect(visible).toHaveLength(200);
		expect(visible).toEqual(expect.arrayContaining([replaced.id, ...outstanding]));
		expect(visible, 'The earlier receipt must also be outside the first page').not.toContain(previous.id);
		expect(visible, 'The replacement must be outside the first page').not.toContain(finished.id);
		expect(await waiting(), 'Only approvals covered by a later receipt can be retired').toEqual(outstanding);
		await using page = await renderPage('Executions', { data });
		expect(page.all('form[data-action="publish"]').map(form => form.closest('article')?.id).sort()).toEqual(
			outstanding,
		);
	});

	test('late failure and cancellation notifications stay retired when their retries fall off the page', async () => {
		const { finished, repository } = await finishedRelease('pending');
		const start = Date.now();
		const run = runFrom({ ...finished, publications: [] }, start);
		const observed = (runId: number) => ({
			trigger: parseExecutionTrigger(`observed:${runId}`),
			runId,
			runCreatedAt: start + runId,
		});
		const failed = run('old-failure', 30, { ...observed(1), state: 'failed', version: '2.0.0' });
		const cancelled = run('old-cancellation', 31, { ...observed(2), state: 'cancelled', version: '3.0.0' });
		const blocked = run('old-blocker', 35, {
			...observed(6),
			state: 'blocked',
			github: { kind: 'action-required', status: 'completed', conclusion: 'action_required', completed: true },
			version: '3.0.0',
		});
		const independent = run('failed-docs', 32, {
			...observed(3),
			state: 'failed',
			version: '2.0.0',
			operation: operationOf('docs'),
		});
		const retry = run('retry-failed', 5, { ...observed(4), state: 'failed', version: '2.0.0' });
		const verified = run('retry-verified', 9, {
			...observed(7),
			state: 'succeeded',
			version: '3.0.0',
			publications: [{ ...npmWidget, required: true, version: '3.0.0', outcome: 'succeeded' }],
		});
		const sibling = run('npm-published', 7, {
			state: 'succeeded',
			operation: operationOf('npm'),
			publications: [{ ...npmWidget, required: true, outcome: 'succeeded' }],
		});
		const stopped = cancelledBy(run('stopped-release', 33, {}), operator);
		const group = (name: string, version: string, delivered: number) => run(name, delivered, {
			state: 'succeeded',
			version,
			releaseSet: releaseGroup('tools', name),
		});
		const visible = [blocked, group('cli', '5.0.0', 34), stopped, independent, cancelled, failed];
		const hidden = [retry, verified, sibling, group('sdk', '6.0.0', 8)];
		await world.db.prepare('DELETE FROM executions').run();
		await world.db.batch([...visible, ...hidden].map(persist));
		expect(await waiting(), 'Only the latest failed retry needs recovery').toEqual([
			stopped.id,
			independent.id,
			retry.id,
		]);

		await world.db.batch(
			Array.from(
				{ length: 200 - visible.length },
				(_, i) => persist(run(`filler-${i}`, 20, { state: 'succeeded', version: '4.0.0' })),
			),
		);
		await Effect.runPromise(new ProjectionBackfill(world.db).drain());
		const data = await load(repository.name);
		const ids = data.executions.readable.map(run => run.id);
		expect(ids).toHaveLength(200);
		expect(ids).toEqual(expect.arrayContaining(visible.map(run => run.id)));
		for (const run of hidden) expect(ids, `${run.id} must be off-page`).not.toContain(run.id);
		expect(await waiting(), 'The older attempts must stay retired and the publication warning must remain')
			.toEqual([stopped.id, independent.id]);
		await using page = await renderPage('Executions', { data });
		expect(
			page.words('#old-failure form[data-action], #old-cancellation form[data-action], #old-blocker form[data-action]'),
		).toEqual([]);
		expect(page.words('#failed-docs form[data-action="recover"] button')).toContain(recoveryActionLabels.retry);
		expect(page.words('.release-pipeline > .notice')).toEqual([expect.stringContaining('already published')]);
		expect(page.words('.execution-card > p')).toContain('2 of 2 runs complete.');
		expect(page.all('table tbody a').map(link => link.getAttribute('href'))).toEqual(['#cli']);
		expect(page.document.getElementById('sdk')).toBeNull();
	});

	test('an execution link can open a run outside the first page without escaping its repository filter', async () => {
		const { finished, repository } = await finishedRelease('pending');
		const store = new Store(world.db);
		const known = defined(await Effect.runPromise(store.repositories.get(repository.id)));
		const archived = { id: 99, name: 'octo/archived' };
		const damaged = { id: 100, name: 'octo/damaged' };
		await Effect.runPromise(store.repositories.saveDiscovery({ ...known, ...archived }));
		await Effect.runPromise(store.repositories.saveDiscovery({ ...known, ...damaged }));
		await world.db.prepare('DELETE FROM executions').run();
		const outside = runFrom(finished)('b'.repeat(64), 1, {
			state: 'cancelled',
			repositoryId: archived.id,
			repository: archived.name,
		});
		await world.db.batch([
			persist(outside),
			...Array.from({ length: 201 }, (_, i) => {
				const run = runFrom(finished)(`running-${i}`, i + 10, { state: 'running' });
				return persist(run);
			}),
		]);
		await world.db.prepare('INSERT INTO executions(id,repository_id,state,document,updated_at) VALUES(?,?,?,?,?)')
			.bind('broken-document', damaged.id, 'failed', '{bad', 1).run();
		await Effect.runPromise(new ProjectionBackfill(world.db).drain());

		const firstPage = await load();
		expect(firstPage.repositories).toEqual([archived.name, damaged.name, repository.name]);
		expect(firstPage.executions.readable.map(run => run.id), 'The linked run must start outside the page').not
			.toContain(outside.id);
		const deepLink = await load(undefined, outside.id);
		expect(deepLink.executions.readable).toHaveLength(201);
		await using linkedPage = await renderPage('Executions', { data: deepLink }, `/executions?execution=${outside.id}`);
		expect(linkedPage.document.getElementById(outside.id)).not.toBeNull();
		expect((await load(repository.name, outside.id)).executions.readable.map(run => run.id)).not.toContain(outside.id);
		expect((await load(archived.name, outside.id)).executions.readable.map(run => run.id)).toEqual([outside.id]);
		const broken = await load(damaged.name, 'broken-document');
		expect(broken.executions.readable).toEqual([]);
		expect(broken.executions.unreadable.map(row => row.id)).toEqual(['broken-document']);
		await using brokenPage = await renderPage('Executions', { data: broken }, `/runs?repository=${damaged.name}`);
		expect(brokenPage.words('.execution-card .eyebrow')).toEqual(['Repository 100']);
		expect(
			brokenPage.document.querySelector('[data-executions-repository]')?.getAttribute('data-executions-repository'),
		)
			.toBe(damaged.name);
	});

	test('backfilling large documents does not overwrite a newer write', async () => {
		const { finished } = await finishedRelease('pending');
		await world.db.prepare('DELETE FROM executions').run();
		await world.db.batch(
			[300_000, 300_000, 700_000].map((size, i) =>
				appendRun(`legacy-${i}`, finished.repositoryId, 'failed', { description: 'λ'.repeat(size) }, 1)
			),
		);
		const execute = world.db.execute.bind(world.db);
		let replaced = false;
		spyOn(world.db, 'execute').mockImplementation((query, values) => {
			if (query.startsWith('UPDATE executions')) {
				for (const value of values) {
					if (typeof value === 'string') expect(new TextEncoder().encode(value).byteLength).toBeLessThan(2_000_000);
				}
				if (!replaced) {
					replaced = true;
					execute('UPDATE executions SET state = ?, document = ? WHERE id = ?', ['cancelled', '{}', 'legacy-0']);
				}
			}
			return execute(query, values);
		});
		await Effect.runPromise(new ProjectionBackfill(world.db).drain());
		expect(await world.db.prepare('SELECT state,document FROM executions WHERE id=?').bind('legacy-0').first())
			.toEqual({ state: 'cancelled', document: '{}' });
		expect(await world.db.prepare('SELECT COUNT(*) AS remaining FROM executions WHERE state_version IS NULL').first())
			.toEqual({ remaining: 0 });
	});
});

describe('What needs my attention?', () => {
	const badge = '.release-pipeline > header .badge';
	const ids = (runs: readonly Execution[]) => runs.map(run => String(run.id));
	const summary = (...runs: Execution[]) => defined(releaseSummaries(runs)[0]);

	test('publishing a retry retires the controls for every previous attempt, including both kinds of stop', async () => {
		const { releaseExecution, finished } = await finishedRelease('pending', true);
		const attempt = runFrom({ ...releaseExecution, publications: [] }, Date.now());
		const problems = (['blocked', 'uncertain', 'failed', 'cancelled'] as const).map((state, i) =>
			attempt(state, i, { state })
		);
		const manual = attempt('review', 4, {
			reason: 'checks failed: CI',
			gateFindings: [{ kind: 'checks-failed', checks: ['CI'] }],
		});
		const automatic = attempt('autostart', 5, { approvedBy: 'start' });
		const stops = ([prepareOperation, operationOf('release')] as const).map(operation =>
			cancelledBy(attempt(`stop-${operation}`, 6, { operation }), operator)
		);
		const previous = [...problems, manual, automatic, ...stops];
		await using live = await runsPage(
			[...problems, manual, automatic].map((run, i) => ({ ...run, version: `2.0.${i}` })),
		);
		expect(live.words('#blocked button')).toContain('Cancel run');
		expect(live.words('#uncertain button')).toContain('Sync with GitHub');
		expect(live.all('#review form[data-action]').map(form => form.getAttribute('data-action'))).toContain('checks');
		expect(
			live.all('form[data-action="publish"]').map(
				form => [form.closest('article')?.id, form.getAttribute('data-automatic')],
			).sort(),
		)
			.toEqual([['autostart', 'true'], ['review', null]]);

		const prepared = attempt('plan', 7, { operation: prepareOperation, state: 'succeeded' });
		const released = runFrom(finished, Date.now())('ship', 8, {});
		const all = [released, ...previous, prepared];
		const home = overview(overviewData(all));
		expect(ids(home.waiting), 'Replaced attempts must leave the inbox').toEqual([]);
		expect(home.releases).toMatchObject([{
			commit: finished.sourceSha,
			verified: 1,
			executions: [{ id: 'plan' }, { id: 'ship' }],
		}]);
		await using archive = await runsPage(all);
		expect(archive.words(badge)).toEqual(['✓ 1.1.0']);
		expect(archive.all('.stage-text > a').map(a => a.getAttribute('href'))).toEqual(['#plan', '#ship']);
		expect(archive.words('.release-pipeline > .notice, form[data-action], details[open]')).toEqual([]);
		expect(
			archive.all('.stage-detail').filter(d => d.querySelector('summary')?.textContent.includes('earlier run'))
				.map(d => d.querySelector('article')?.id).sort(),
		).toEqual(ids(previous).sort());
	});

	test('a missing receipt still needs sync after the main package ships', async () => {
		const { finished } = await finishedRelease('pending', true);
		const attempt = runFrom(finished);
		const extra = { ...npmWidget, name: 'helper', id: 'pkg:npm/helper', required: false };
		const pending = attempt('check-helper', 1, {
			state: 'uncertain',
			publications: [{ ...extra, outcome: 'uncertain' }],
		});
		const shipped = attempt('shipped', 2, {});
		const checked = attempt('checked', 3, {
			publications: [...finished.publications, { ...extra, outcome: 'succeeded' }],
		});
		for (
			const [latest, label, open] of [[shipped, 'Needs attention', ['check-helper']], [checked, '✓ 1.1.0', []]] as const
		) {
			await using page = await runsPage([latest, pending]);
			expect(page.words(badge), latest.id).toEqual([label]);
			expect(page.all('.stage-detail[open] article').map(card => card.id), latest.id).toEqual([...open]);
			expect(page.words('#check-helper form[data-action="recover"] button')).toEqual(
				open.map(() => 'Sync with GitHub'),
			);
		}
	});

	describe('a push finished green, but Beepboop got no publication from it', () => {
		async function greenPush(changes: ExecutionChanges = {}) {
			const { finished, repository } = await finishedRelease('pending', true);
			const run = runFrom({
				...finished,
				operation: operationOf('publish'),
				trigger: parseExecutionTrigger('observed:1'),
				refNamespace: 'heads',
				version: undefined,
				publications: [],
				reason: 'The workflow run reported no outcome for pkg:npm/widget.',
				github: { kind: 'succeeded', status: 'completed', conclusion: 'success', completed: true },
			})('push', 1, { state: 'blocked', ...changes });
			return { run, record: defined(await Effect.runPromise(new Store(world.db).repositories.get(repository.id))) };
		}

		test('the package is missing: Overview counts the run and says why', async () => {
			const { run, record } = await greenPush();
			await using home = await renderPage('Overview', { data: overviewData([run], [record]) }, '/');
			expect(home.words('.metric strong')[0]).toBe('1');
			expect(home.words('.attention-title')).toEqual([
				'octo/widget / main: publish run The workflow run reported no outcome for pkg:npm/widget.',
			]);
		});

		test('there was nothing to release: Overview leaves the run out', async () => {
			const { run, record } = await greenPush({ publishersSkipped: true });
			await using home = await renderPage('Overview', { data: overviewData([run], [record]) }, '/');
			expect(home.words('.metric strong')[0]).toBe('0');
			expect(home.words('.attention-title')).toEqual([]);
			const { releases, waiting, history } = dashboard([run], [record], []);
			expect({ releases, waiting, history }).toEqual({ releases: [], waiting: [], history: [] });
		});
	});

	test('retry evidence belongs to a specific release set and package version', async () => {
		const { finished } = await finishedRelease('pending', true);
		const pkg = defined(finished.publications[0]);
		const set = (workflowId: string) => releaseGroup(workflowId, 'widget', [pkg.id], 1);
		const attempt = runFrom({ ...finished, releaseSet: set('first') });
		const lost = attempt('missing', 1, { state: 'uncertain', publications: [{ ...pkg, outcome: 'uncertain' }] });
		const repaired = attempt('retried', 2, {});
		expect(releaseSetSummaries([lost, repaired])).toMatchObject([{
			state: 'succeeded',
			complete: 1,
			total: 1,
			executions: [{ id: 'retried' }],
		}]);
		expect(releaseSetSummaries([lost, attempt('independent', 2, { releaseSet: set('second') })])).toMatchObject([
			{ id: 'first', state: 'attention', recoveryId: lost.id },
			{ id: 'second', state: 'succeeded' },
		]);
		const next = { ...pkg, version: '2.0.0' };
		expect(needing([lost, attempt('other-version', 2, { publications: [next] })])).toEqual([lost.id]);
		const changed = attempt('changed', 3, {
			state: 'uncertain',
			manifestTargets: [{ id: pkg.id, version: next.version }],
			publications: [{ ...next, outcome: 'uncertain' }],
		});
		const current = summary(changed, repaired);
		expect(current).toMatchObject({ verified: 0, needing: [changed.id] });
		expect(pipeline(current, Date.now())?.publications).toMatchObject([{
			version: next.version,
			outcome: 'uncertain',
		}]);
	});

	test('a delegated version plan can only replace the same group', async () => {
		const { finished } = await finishedRelease('pending');
		const prepare = runFrom({ ...finished, operation: prepareOperation, version: undefined, publications: [] });
		const plans = ['web', 'cli', 'cli'].map((id, i) =>
			prepare(`plan-${i}`, i, {
				state: i === 2 ? 'succeeded' : 'failed',
				preparation: {
					_tag: 'Delegated',
					plan: {
						_tag: 'ReleaseSet',
						sourceSha: finished.sourceSha,
						requiresPreparation: true,
						groups: [{ id, packages: [`pkg:npm/${id}`], version: '1.1.0' }],
						operations: [],
						lockfiles: [],
						edits: [],
						diagnostics: [],
						publicationOrder: [],
					},
				},
			})
		);
		expect(needing(plans)).toEqual([executionIdOf('plan-0')]);
	});

	test('off-page completions clear older releases and same-version preparation only', async () => {
		const { finished } = await finishedRelease('pending');
		const problem = runFrom({ ...finished, publications: [] })('problem', 1, { state: 'failed' });
		const prepared: Execution = { ...problem, operation: prepareOperation };
		const proof = { repositoryId: finished.repositoryId, stream: finished.stream, completedAt: 8 };
		const remaining = (run: Execution, version: string) => needing([run], [{ ...proof, version }]);
		for (const version of ['1.1.0', '1.1.0+build']) {
			expect(remaining(prepared, version)).toEqual([]);
			expect(remaining(problem, version)).toEqual([problem.id]);
		}
		expect(remaining(problem, '1.2.0')).toEqual([]);
		expect(remaining(problem, '1.0.9')).toEqual([problem.id]);
		expect(remaining({ ...prepared, version: 'unknown' }, '1.1.0')).toEqual([]);
		expect(remaining(prepared, 'unknown')).toEqual([prepared.id]);
		expect(remaining({ ...prepared, updatedAt: 9 }, '1.1.0')).toEqual([prepared.id]);
		const grouped = { ...problem, releaseSet: releaseGroup('batch', 'web') };
		expect(remaining(grouped, '1.2.0')).toEqual([problem.id]);
		expect(needing([prepared])).toEqual([prepared.id]);
	});

	test('only failures and unexpected cancellations expire from the inbox after seven days', async () => {
		const { finished } = await finishedRelease('pending');
		const week = 7 * 86400000;
		const attempt = runFrom(finished);
		const rows = (['blocked', 'awaiting-approval', 'cancelled', 'failed', 'failed', 'cancelled'] as const)
			.map((state, i) => attempt(`v${i}`, i, { version: `1.0.${i}`, state }));
		rows.push(cancelledBy(attempt('closed', 6, { version: '1.0.6' }), operator));
		const home = overview(overviewData(rows), week + 3);
		expect(ids(home.waiting).sort()).toEqual(['v0', 'v1', 'v4', 'v5']);
		expect(home.attention).toBe(4);
		expect(ids(home.releases.flatMap(r => r.executions)).sort()).toEqual(ids(rows).sort());
	});

	test('approval instructions reflect who will publish when checks finish', async () => {
		const { releaseExecution } = await publishingWidget();
		const manual = inState(releaseExecution, 'awaiting-approval');
		const configuration = structuredClone(manual.configuration);
		defined(configuration.streams[manual.stream]).release.publishWhen = 'version-commit-pushed';
		const approved = { ...manual, approvedBy: 'start' as const };
		expect(needing([manual])).toEqual([manual.id]);
		expect(executionStateLabel(manual)).toBe('waiting for you to publish');
		for (const automatic of [
			approved,
			{ ...manual, configuration },
			{ ...manual, approvalRequest: { actor: operator, sourceSha: manual.sourceSha } },
		]) {
			expect(needing([automatic])).toEqual([]);
			expect(executionStateLabel(automatic)).toBe('waiting for checks');
		}
		const checking: Execution = {
			...approved,
			reason: 'publish running',
			gateFindings: [{ kind: 'checks-running', checks: ['publish'] }],
		};
		expect(releaseStatus(summary(checking))).toMatchObject({
			label: 'waiting for checks',
			detail: `${checksPolicy}\n0 of 1 required publications verified`,
		});
		expect(executionCard(checking, Date.now()).wait).toEqual({
			fact: 'The release workflow will start automatically once checks pass.',
			detail: `${checksPolicy}.`,
		});
		expect(executionCard({ ...manual, approvedBy: mergeApprover }, Date.now()).wait?.detail).toStartWith(
			'You merged the version PR.',
		);
		expect(releaseStatus(summary({ ...approved, reason: `commit check error: ${'f'.repeat(40)}` })).label).toBe(
			'commit check error: ffffffffffff',
		);
	});
});

describe('Finding a run', () => {
	test('Overview and Runs put unfinished releases first, even after late failure updates', async () => {
		const { finished, repository } = await finishedRelease('pending');
		const record = defined(await Effect.runPromise(new Store(world.db).repositories.get(repository.id)));
		const create = runFrom({ ...finished, publications: [] });
		const rows = (['failed', 'running', 'pending', 'awaiting-approval', 'cancelled'] as const).map((state, i) =>
			create(state, i, { state, updatedAt: 100 - i, version: `1.${i}.0` })
		);
		const data = overviewData(rows, [record]);
		expect(overview(data)).toMatchObject({ waiting: [{ id: 'awaiting-approval' }], attention: 1, active: 1 });
		await using home = await renderPage('Overview', { data }, '/');
		await using runs = await runsPage(rows);
		const titles = ['Version 1.3.0', 'Version 1.2.0', 'Version 1.1.0', 'Version 1.4.0', 'Version 1.0.0'];
		expect(home.words('article h2')).toEqual(titles);
		expect(runs.words('.release-pipeline > header h2')).toEqual(titles);
		expect(home.words('h2').slice(0, 2)).toEqual(['Needs your attention', 'Recent releases']);
		expect(home.words('.release-path li')).toContain('Review and merge any version PR');
		expect(home.words('.release-path li')).toContain('Publish the release');
	});

	test('a retry starts immediately, even when timestamps tie or there is a receipt from the previous run', async () => {
		const { finished } = await finishedRelease('pending', true);
		const run = runFrom(finished);
		const active = run('retry', 2, { state: 'running', publications: [] });
		const error = run('first', 2, { state: 'failed', publications: [] });
		for (const pair of [[error, active], [active, error], [active, run('published', 1, {})]]) {
			const current = defined(releaseSummaries(pair)[0]);
			expect(current.latest.id).toBe(active.id);
			expect(releaseStatus(current).label).toBe('In progress');
			expect(needing(pair)).toEqual([]);
		}
	});

	test('repository selection carries through refresh and settled attempts move into read-only history', async () => {
		const { finished, repository } = await finishedRelease('pending', true);
		const named = await load(repository.name);
		expect(named.selected).toBe(repository.name);
		expect(named.executions.readable.map(run => run.id)).toContain(finished.id);
		expect((await load('octo/missing')).selected).toBeUndefined();
		const old = runFrom({ ...inState(finished, 'cancelled'), version: '1.0.0', publications: [] });
		const readable = [old('obsolete', 1, {}), old('abandoned', 2, {}), runFrom(finished)('current', 3, {})];
		const completed = [{ repositoryId: repository.id, stream: finished.stream, version: '1.1.0', completedAt: 3 }];
		expect(needing(readable), 'A successful run by itself is not a completion record').toEqual([
			executionIdOf('abandoned'),
		]);
		const unreadable = [{ id: 'broken', repositoryId: repository.id, error: 'Cannot read this execution' }];
		await using page = await runsPage(readable, {
			completed,
			executions: { readable, unreadable },
			repositories: [repository.name, 'octo/gadget'],
			selected: repository.name,
		});
		expect(page.words('.repository-filter option')).toEqual(['All repositories', 'octo/gadget', 'octo/widget']);
		expect(page.words('.repository-filter option[selected]')).toEqual([repository.name]);
		expect(page.document.querySelector('[data-executions-latest]')?.getAttribute('data-executions-repository')).toBe(
			repository.name,
		);
		expect(page.words('#broken pre')).toEqual(unreadable.map(row => row.error));
		expect(page.all('.execution-history article').map(card => card.id)).toEqual(['obsolete', 'abandoned']);
		expect(page.words('.execution-history form, .release-detail[open]')).toEqual([]);
	});

	test('late CI events cannot bury the release or hide a newer failure', async () => {
		const { finished } = await finishedRelease('pending');
		const now = Date.now();
		const workflow = defined(finished.workflow);
		const ci = runFrom({
			...inState(finished, 'succeeded'),
			version: undefined,
			release: undefined,
			publications: [],
			operation: operationOf('ci'),
			workflow: { ...workflow, mode: 'observe', publications: [] },
		}, now);
		const history = Array.from(
			{ length: 12 },
			(_, i) => ci(`build-${i}`, i, { trigger: parseExecutionTrigger(`observed:${200 + i}`) }),
		);
		const checks = operationOf('checks');
		const rows = [
			...history,
			finished,
			ci('previous', 20, { state: 'failed', trigger: parseExecutionTrigger('observed:199') }),
			ci('busy', 15, { state: 'running', trigger: parseExecutionTrigger('observed:212') }),
			ci('broken', 13, {
				operation: checks,
				state: 'failed',
				trigger: parseExecutionTrigger('observed:181'),
				runCreatedAt: now - 5,
			}),
			ci('late', 14, { operation: checks, trigger: parseExecutionTrigger('observed:180'), runCreatedAt: now - 10 }),
		];
		const completed = [{
			repositoryId: finished.repositoryId,
			stream: finished.stream,
			version: '2.0.0',
			completedAt: now + 100,
		}];
		const home = overview(overviewData(rows, [], completed), now);
		expect(home.waiting.map(run => run.id)).toEqual([executionIdOf('broken')]);
		expect(home.releases.map(release => release.latest.id)).toEqual([finished.id]);
		await using page = await runsPage(rows, { completed });
		expect(page.all('.execution-history:not([open]) article').map(a => a.id).sort()).toEqual(
			[...history.map(h => String(h.id)), 'late', 'previous'].sort(),
		);
		expect(page.words('.execution-history').join(' ')).not.toContain('Still to publish');
		const tag = ci('tag', 21, {
			state: 'failed',
			version: '1.2.0',
			refNamespace: 'tags',
			operation: operationOf('observe-release'),
			trigger: parseExecutionTrigger('observed:210'),
			workflow: { ...workflow, refs: undefined, publications: undefined },
		});
		expect(overview(overviewData([tag])).releases).toMatchObject([{ latest: { id: tag.id } }]);
		const required = 'pkg:npm/widget';
		const publish = ci('ship', 22, {
			operation: operationOf('publish'),
			workflow: { ...workflow, publications: ['npm:widget', required, `${required}@1.0.0`, `${required}@2.0.0`] },
		});
		expect(executionCard(publish, now).missing).toEqual(['npm:widget', 'pkg:npm/widget@1.0.0', 'pkg:npm/widget@2.0.0']);
	});
});

describe('Following a release', () => {
	const github = 'https://github.com/octo/widget';
	const label = (...runs: Execution[]) => releaseStatus(defined(releaseSummaries(runs)[0])).label;

	test('recovery distinguishes dispatch failure, a failed job and an unknown result', async () => {
		const { finished } = await finishedRelease('pending');
		const file = defined(finished.workflow);
		const attempt = runFrom(finished);
		const sha = 'b'.repeat(40);
		const failed = attempt('job', 1, {
			state: 'failed',
			attempts: 1,
			runId: 321,
			workflowSha: sha,
			workflow: { ...file, refs: { phase: 'version', prefix: 'v', aliases: [], signed: false } },
		});
		const never = attempt('dispatch', 2, { state: 'failed', attempts: 0, version: '1.1.1', approvedAt: undefined });
		const unknown = attempt('sync', 3, { state: 'uncertain', version: '1.1.2' });
		await using page = await runsPage([never, failed, unknown]);
		for (
			const [id, actions] of [
				['job', ['retry', 'redispatch']],
				['dispatch', ['retry']],
				['sync', ['reconcile']],
			] as const
		) {
			const forms = `#${id} form[data-action="recover"][action="${routes.executionsRecover.path}"]`;
			expect(page.all(`${forms} [name="recovery"]`).map(input => input.getAttribute('value')), id).toEqual([
				...actions,
			]);
			expect(page.words(`${forms} button`)).toEqual(actions.map(action => recoveryActionLabels[action]));
		}
		expect(page.all('#job form[data-action="recover"] a').map(a => a.getAttribute('href'))).toEqual([
			`${github}/actions/runs/321`,
			`${github}/blob/${sha}/.github/workflows/${file.file}`,
			`${github}/commit/${sha}`,
			`${github}/commit/${failed.sourceSha}`,
			`${github}/actions/workflows/${file.file}`,
		]);
	});

	test('a package retry stays open until the last package finishes', async () => {
		const { finished } = await finishedRelease('pending');
		const publish = runFrom({ ...finished, operation: operationOf('publish'), publications: [], runAttempt: 1 });
		const rows = (['failed', 'running', 'succeeded'] as const).map((state, i) =>
			publish(state, i, { state, package: { manager: 'npm', id: i === 2 ? 'pkg:npm/cli' : 'pkg:npm/core' } })
		);
		await using page = await runsPage(rows);
		expect(page.words('.pipeline small')).toContain('running, 1 of 2 packages succeeded, attempt 2');
		expect(page.all('.stage-detail[open] article').map(a => a.id)).toEqual(['running']);
		expect(label(...rows)).toBe('In progress');
	});

	describe('the release workflow is done and another workflow publishes the package', () => {
		/** `publishers` run one after the other, after the release workflow. None of them has started yet. */
		async function releaseWorkflowDone(...publishers: string[]) {
			const { finished } = await finishedRelease('pending', true);
			const configuration = structuredClone(finished.configuration);
			const stream = defined(configuration.streams[finished.stream]);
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
			const run = runFrom({ ...finished, configuration, publications: [] });
			const publisherRun = (state: 'succeeded' | 'cancelled' | 'failed') =>
				run('publish', 2, {
					operation: operationOf('publish'),
					trigger: parseExecutionTrigger('observed:11'),
					state,
					publications: finished.publications.map(publication => ({ ...publication, outcome: state })),
				});
			return { release: run('release', 1, {}), publisherRun };
		}
		/** The steps of the release as the page shows them: [name, note, colour]. */
		const steps = (...runs: Execution[]) =>
			pipeline(defined(releaseSummaries(runs)[0]), Date.now())?.stages
				.map(stage => [String(stage.operation), stage.note, stage.tone]);

		test('the release is not green yet: it is publishing and waits for GitHub', async () => {
			const { release } = await releaseWorkflowDone('publish');
			expect(label(release)).toBe('Publishing');
			expect(steps(release)).toEqual([
				['release', '0 of 1 published', 'active'],
				['publish', 'waiting for GitHub', 'active'],
			]);
		});

		test('a publisher that comes after another one waits to start', async () => {
			const { release } = await releaseWorkflowDone('publish', 'crates');
			expect(steps(release)?.slice(1)).toEqual([
				['publish', 'waiting for GitHub', 'active'],
				['crates', 'waiting to start', 'waiting'],
			]);
		});

		test.each([1, 2])('Overview counts one active release while it waits for %d publishers', async count => {
			const { release } = await releaseWorkflowDone(...['publish', 'crates'].slice(0, count));
			expect(overview(overviewData([release])).active).toBe(1);
		});

		test('the release can be cancelled once', async () => {
			const { release } = await releaseWorkflowDone('publish');
			expect(canCancelRelease([release])).toBe(true);
			const cancelled = { ...release, releaseCancelledBy: operator };
			expect(label(cancelled)).toBe('Cancelled');
			expect(canCancelRelease([cancelled])).toBe(false);
		});

		test('the release turns green when the package is published', async () => {
			const { release, publisherRun } = await releaseWorkflowDone('publish');
			const runs = [release, publisherRun('succeeded')];
			expect(label(...runs)).toBe('✓ 1.1.0');
			expect(steps(...runs)?.[0]?.[2]).toBe('ok');
		});

		test.each(['cancelled', 'failed'] as const)('the release needs attention when publishing is %s', async state => {
			const { release, publisherRun } = await releaseWorkflowDone('publish');
			const runs = [release, publisherRun(state)];
			expect(label(...runs)).toBe('Needs attention');
			expect(steps(...runs)?.[0]?.[2]).toBe('warn');
		});

		test('the release is "Not published" when no workflow publishes the package', async () => {
			const { release } = await releaseWorkflowDone();
			expect(label(release)).toBe('Not published');
		});
	});

	test('the timeline starts at the first workflow used and keeps its downstream dependencies visible', async () => {
		const { finished } = await finishedRelease('pending');
		const configuration = structuredClone(finished.configuration);
		const stream = defined(configuration.streams[finished.stream]);
		const job = (file: string, ...needs: string[]) => ({ file, inputs: {}, required: true, needs });
		stream.release.workflow = job('release.yml', 'test');
		stream.workflows = { test: job('test.yml'), ship: job('ship.yml', 'release'), index: job('index.yml', 'ship') };
		const first = runFrom({ ...finished, configuration, publications: [] });
		for (
			const [operation, state, expected] of [
				['test', 'succeeded', ['test', 'release', 'ship', 'index']],
				['ship', 'cancelled', ['ship', 'index']],
			] as const
		) {
			const initial = first(operation, 1, { operation: operationOf(operation), state });
			const stages = pipeline(defined(releaseSummaries([initial])[0]), Date.now())?.stages;
			expect(stages?.map(stage => String(stage.operation))).toEqual([...expected]);
			expect(stages?.map(stage => stage.note)).toEqual([state, ...expected.slice(1).map(() => 'not run')]);
		}
	});

	test('a job failure after publication leaves a verified badge and an explanation', async () => {
		const { finished } = await finishedRelease('pending', true);
		const shipped = { ...finished, reason: runFailedNote };
		const releases = releaseSummaries([shipped]);
		await using page = await runsPage([shipped]);
		expect(page.words('.pipeline li[data-tone="ok"] small')).toEqual(['succeeded, workflow run failed']);
		expect(page.document.body.textContent).toContain(runFailedNote);
		await using home = await renderPage('ReleaseSummary', { releases });
		expect(home.words('.section-heading .badge[title="1 of 1 required publications verified"]')).toEqual(['✓ 1.1.0']);
		expect(home.document.body.textContent).not.toContain('required publications verified');
	});

	test('publication links point at each exact tag and registry version', async () => {
		const { finished } = await finishedRelease('pending', true);
		const tags = ['1.1.0', 'v1.1.0', 'widget-v1.1.0', 'tools/v1.1.0'];
		const receipt = { required: false, outcome: 'succeeded' as const };
		const notes = tags.map(version => ({
			...receipt,
			manager: 'github-release' as const,
			id: 'pkg:github/octo/widget',
			version,
			name: 'octo/widget',
			identity: { type: 'github', namespace: 'octo', name: 'widget', version },
		}));
		for (const publication of notes) {
			const tag = publication.version;
			const card = executionCard({ ...finished, publications: [publication] }, Date.now());
			expect(card.release).toEqual({ tag, href: `${github}/releases/tag/${tag}` });
		}
		const run = runFrom({ ...finished, publications: [] });
		const observed = run('registry', 3, {
			operation: operationOf('observe-release'),
			state: 'failed',
			runId: 43,
			runAttempt: 2,
			publications: [
				{ ...receipt, id: 'pkg:pypi/widget', manager: 'pypi', name: 'widget', version: '1.1.0' },
				...notes,
			],
		});
		await using page = await runsPage([
			run('prepare', 1, { operation: prepareOperation }),
			run('release', 2, { publications: finished.publications }),
			observed,
			run('crates', 4, { operation: operationOf('crates'), state: 'running', runId: 44 }),
		]);
		expect(page.all('.pipeline li').map(stage => stage.getAttribute('data-tone'))).toEqual([
			'ok',
			'ok',
			'error',
			'active',
		]);
		expect(page.all('.pipeline li .arrow').slice(-2).map(a => a.getAttribute('href'))).toEqual([
			`${github}/actions/runs/43`,
			`${github}/actions/runs/44`,
		]);
		expect(page.all('.stage-detail[open] article').map(card => card.id)).toEqual(['registry', 'crates']);
		expect(page.all('.release-detail > .publications > li a').map(a => a.getAttribute('href'))).toEqual([
			'https://www.npmjs.com/package/widget/v/1.1.0',
			'https://pypi.org/project/widget/1.1.0/',
			...tags.map(tag => `${github}/releases/tag/${tag}`),
		]);
	});

	test('the package list adds a v prefix only for GoReleaser', () => {
		for (
			const [manager, published, tag] of [
				['github-release', '1.1.0', '1.1.0'],
				['github-release', 'tools/v1.1.0', 'tools/v1.1.0'],
				['goreleaser', '1.1.0', 'v1.1.0'],
			] as const
		) {
			const destinations = packageDestinations({
				manager,
				published,
				name: 'octo/widget',
				manifest: '',
				versionSource: fileSource(''),
				publication: { kind: 'registry' },
				dependencies: [],
			}, 'octo/widget');
			expect(destinations[0]?.href, manager).toBe(`${github}/releases/tag/${tag}`);
		}
	});
});
