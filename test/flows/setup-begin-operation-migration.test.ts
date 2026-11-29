import { expect, test } from 'bun:test';
import {
	handWrittenReleaseWorkflowBeginningPromote,
	handWrittenReleaseWorkflowBeginningRelease,
} from '@root/test/support/begin-operation-workflows.ts';
import type { Repository } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { applyChoices, deleteSetupDocument } from '@root/test/support/setup.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Schema } from 'effect';
import { Automation } from '@/automation/service.ts';
import { setupAutoMerge } from '@/automation/setup-proposal-pull-requests.ts';
import { updateBranch } from '@/domain/setup-branches.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { decodeSync, looseStruct } from '@/kernel/schema/structs.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const configurationPath = '.github/beepboop.json';
const releaseWorkflowPath = '.github/workflows/release.yml';
const mirrorWorkflowPath = '.github/workflows/mirror.yml';
const mirrorWorkflowBeginningPromote =
	'name: Mirror\non: workflow_dispatch\njobs:\n  mirror:\n    runs-on: ubuntu-latest\n    steps:\n      - uses: kjanat/beepboop/actions/begin@v1 # v1.15.1\n        with: { stream: main, operation: promote }\n      - run: echo mirror\n';
const mirrorWorkflowBeginningRelease = mirrorWorkflowBeginningPromote.replace(
	'operation: promote',
	'operation: release',
);

async function managed(): Promise<{ repository: Repository; canonical: string }> {
	const repository = world.github.create('octo/tool', {
		'Cargo.toml': '[package]\nname = "tool"\nversion = "1.0.0"\nedition = "2024"\n',
		'src/main.rs': 'fn main() {}\n',
	});
	repository.allowAutoMerge = true;
	const api = bearer(world, await world.cliSession());
	await applyChoices(api, repository.name, {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:cargo/tool'],
			mustPublish: ['pkg:cargo/tool'],
			versionScope: 'one-for-stream',
			release: {
				file: 'release.yml',
				job: 'publish',
				existingTriggers: 'keep-and-report',
				commands: 'beepboop publish',
				publicationSteps: {},
			},
		}],
		actionsRevision: 'v1',
	});
	world.github.merge(repository, 1);
	expect((await api('/api/repositories/discover', { repository: repository.name })).status).toBe(200);
	return { repository, canonical: world.github.file(repository, configurationPath) ?? '' };
}
const mainStream = looseStruct({ main: looseStruct({ release: Schema.optional(Schema.Unknown) }) });
function configuration(repository: Repository): Record<string, unknown> {
	return decodeSync(looseStruct({}), JSON.parse(world.github.file(repository, configurationPath) ?? '{}'));
}
function withPromoteStreamKey(current: Record<string, unknown>): unknown {
	const streams = decodeSync(mainStream, current.streams);
	const { release, ...main } = streams.main;
	return { ...current, streams: { ...streams, main: { ...main, promote: release } } };
}
function push(repository: Repository, files: Record<string, string>): void {
	world.github.push(repository, files, 'Hand-written release setup');
}
const json = (value: unknown) => `${JSON.stringify(value, null, '\t')}\n`;
async function handConfiguredLikeSvg(
	files: Record<string, string> = {},
): Promise<{ repository: Repository; canonical: string }> {
	const configured = await managed();
	await deleteSetupDocument(world, configured.repository.id);
	push(configured.repository, {
		[configurationPath]: json(withPromoteStreamKey(configuration(configured.repository))),
		[releaseWorkflowPath]: handWrittenReleaseWorkflowBeginningPromote,
		...files,
	});
	return configured;
}
const tick = () => world.run(Automation.use(service => service.scheduled));
const setupPulls = (repository: Repository) => repository.pulls.filter(pull => pull.head.ref === updateBranch);
const branchFile = (repository: Repository, path: string) => world.github.file(repository, path, updateBranch);

function withoutWorkflowAccess(): void {
	world.network.serve('api.github.com', async request => {
		const response = await world.github.handle(request);
		if (!new URL(request.url).pathname.endsWith('/installation') || !response.ok) return response;
		const permissions = ['actions', 'checks', 'contents', 'issues', 'metadata', 'pull_requests', 'statuses'];
		return Response.json({
			...decodeSync(looseStruct({}), await response.json()),
			permissions: Object.fromEntries(permissions.map(permission => [permission, 'write'])),
		});
	});
}

test('a hand-configured repository with the promote key and a begin step beginning promote gets one format PR that auto-merges', async () => {
	const { repository, canonical } = await handConfiguredLikeSvg();
	await tick();
	const pulls = setupPulls(repository);
	expect(pulls.map(pull => [pull.state, pull.autoMerge, pull.comments])).toEqual([
		['open', 'SQUASH', [setupAutoMerge.enabled('squash')]],
	]);
	expect(branchFile(repository, configurationPath)).toBe(canonical);
	expect(branchFile(repository, releaseWorkflowPath)).toBe(handWrittenReleaseWorkflowBeginningRelease);
	const [pull] = pulls;
	if (!pull) throw new Error('Missing format PR');
	expect(pull.body).toContain(
		'release.yml: the setup PR renames the operation of actions/begin from promote to release.',
	);
	const head = pull.head.sha;
	await tick();
	expect(setupPulls(repository).map(pull => [pull.state, pull.head.sha])).toEqual([['open', head]]);
});

test('a repository whose configuration is current gets a format PR for a begin step beginning promote alone', async () => {
	const { repository, canonical } = await managed();
	await deleteSetupDocument(world, repository.id);
	push(repository, { [releaseWorkflowPath]: handWrittenReleaseWorkflowBeginningPromote });
	await tick();
	expect(setupPulls(repository).map(pull => [pull.state, pull.autoMerge])).toEqual([['open', 'SQUASH']]);
	expect(branchFile(repository, configurationPath)).toBe(canonical);
	expect(branchFile(repository, releaseWorkflowPath)).toBe(handWrittenReleaseWorkflowBeginningRelease);
});

test('a repository that already begins release gets no setup PR', async () => {
	const { repository } = await managed();
	await deleteSetupDocument(world, repository.id);
	push(repository, { [releaseWorkflowPath]: handWrittenReleaseWorkflowBeginningRelease });
	await tick();
	expect(setupPulls(repository)).toEqual([]);
});

test('a begin step of a configured workflow named promote keeps its operation', async () => {
	const { repository } = await managed();
	await deleteSetupDocument(world, repository.id);
	const current = configuration(repository);
	const streams = decodeSync(looseStruct({ main: looseStruct({}) }), current.streams);
	push(repository, {
		[configurationPath]: json({
			...current,
			streams: { ...streams, main: { ...streams.main, workflows: { promote: { file: 'mirror.yml' } } } },
		}),
		[mirrorWorkflowPath]: mirrorWorkflowBeginningPromote,
	});
	await tick();
	expect(setupPulls(repository)).toEqual([]);
	const failed = await world.db.prepare("SELECT action FROM audit WHERE action='repository.setup.failed'").all();
	expect(failed.results).toEqual([]);
	const api = bearer(world, await world.cliSession());
	const discovered = await api('/api/repositories/discover', { repository: repository.name });
	expect(decodeSync(workflowNames, discovered.body).configuration.streams.main.workflows).toHaveProperty('promote');
});
const workflowNames = looseStruct({
	configuration: looseStruct({ streams: looseStruct({ main: looseStruct({ workflows: looseStruct({}) }) }) }),
});

test('without workflow access the format PR edits only the configuration and names the workflow and the permission', async () => {
	const { repository, canonical } = await handConfiguredLikeSvg();
	withoutWorkflowAccess();
	await tick();
	const pulls = setupPulls(repository);
	expect(pulls.map(pull => [pull.state, pull.autoMerge])).toEqual([['open', 'SQUASH']]);
	expect(branchFile(repository, configurationPath)).toBe(canonical);
	expect(branchFile(repository, releaseWorkflowPath)).toBe(handWrittenReleaseWorkflowBeginningPromote);
	expect(pulls[0]?.body).toContain(
		'The actions/begin steps of release.yml begin the operation promote. The setup PR renames it to release once the GitHub App installation has Workflows: write permission.',
	);
});

test('a closed format PR with a workflow edit stays closed until a workflow changes', async () => {
	const { repository } = await handConfiguredLikeSvg();
	await tick();
	const [pull] = setupPulls(repository);
	if (!pull) throw new Error('Missing format PR');
	pull.state = 'closed';
	repository.refs.delete(`heads/${updateBranch}`);
	await tick();
	expect(setupPulls(repository).map(entry => entry.state)).toEqual(['closed']);
	push(repository, { [mirrorWorkflowPath]: mirrorWorkflowBeginningPromote });
	await tick();
	expect(setupPulls(repository).map(entry => entry.state)).toEqual(['closed', 'open']);
	expect(branchFile(repository, mirrorWorkflowPath)).toBe(mirrorWorkflowBeginningRelease);
	expect(branchFile(repository, releaseWorkflowPath)).toBe(handWrittenReleaseWorkflowBeginningRelease);
});

test('a repository with saved choices gets the begin operation migration in its format PR', async () => {
	const { repository, canonical } = await managed();
	push(repository, {
		[configurationPath]: json(withPromoteStreamKey(configuration(repository))),
		[mirrorWorkflowPath]: mirrorWorkflowBeginningPromote,
	});
	await tick();
	expect(setupPulls(repository).map(pull => [pull.state, pull.autoMerge, pull.comments])).toEqual([
		['open', 'SQUASH', [setupAutoMerge.enabled('squash')]],
	]);
	expect(branchFile(repository, configurationPath)).toBe(canonical);
	expect(branchFile(repository, mirrorWorkflowPath)).toBe(mirrorWorkflowBeginningRelease);
});

test('an open setup PR with saved choices takes a later begin step beginning promote and keeps auto-merge', async () => {
	const { repository } = await managed();
	push(repository, { [configurationPath]: json(withPromoteStreamKey(configuration(repository))) });
	await tick();
	expect(setupPulls(repository).map(pull => pull.autoMerge)).toEqual(['SQUASH']);
	push(repository, { [mirrorWorkflowPath]: mirrorWorkflowBeginningPromote });
	await tick();
	expect(setupPulls(repository).map(pull => [pull.state, pull.autoMerge, pull.comments])).toEqual([
		['open', 'SQUASH', [setupAutoMerge.enabled('squash')]],
	]);
	expect(branchFile(repository, mirrorWorkflowPath)).toBe(mirrorWorkflowBeginningRelease);
});
