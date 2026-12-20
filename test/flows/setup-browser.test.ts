import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { appSlug } from '@root/test/support/github.ts';
import { bearer } from '@root/test/support/http.ts';
import { npmManifest, passChecks, plugin, widget, widgetConfiguration } from '@root/test/support/repositories.ts';
import { applyChoices, applySetup } from '@root/test/support/setup.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { Effect, Schema, Struct } from 'effect';
import type { Element, HTMLElement, HTMLFormElement, HTMLInputElement, HTMLSelectElement } from 'happy-dom';
import { Window } from 'happy-dom';
import { routes } from '@/contract/routes.ts';
import type { GrantDelivery } from '@/domain/credential-grants.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { initialSetupBranch, updateBranch } from '@/domain/setup-branches.ts';
import { parseSetupPlan } from '@/domain/setup-plan.ts';
import { existingTriggersQuestion, versionPrMerges } from '@/domain/setup-terms.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import type { Contract, Decoded, Encoded, ValidationContext } from '@/kernel/schema/structs.ts';
import {
	decodeSync,
	looseStruct,
	mapped,
	mutableArray,
	mutableStruct,
	preserveUnknown,
	refined,
	safeDecode,
	schemaIssues,
	strictStruct,
	withValidation,
} from '@/kernel/schema/structs.ts';
import { choicesFields, streamFields, workflowFields } from '@/setup/editing/fields.ts';

// Browser modules are checked separately to keep DOM and Worker Element types apart.
const browserModule = new URL('../../src/ui/browser/setup.ts', import.meta.url).href;
const browser: { setup(form: HTMLFormElement, action: string): Effect.Effect<void, unknown> } = await import(
	browserModule
);
const dom: {
	find<T extends Element>(parent: Element | Window['document'], selector: string, type: { new(): T }): T | undefined;
} = await import(new URL('../../src/ui/browser/dom.ts', import.meta.url).href);
async function act(form: HTMLFormElement, action: string) {
	await Effect.runPromise(browser.setup(form, action));
}
let world: World;
let window: Window;
const globals = [
	'document',
	'Event',
	'HTMLFormElement',
	'HTMLInputElement',
	'HTMLSelectElement',
	'HTMLTextAreaElement',
	'HTMLButtonElement',
] as const;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
eachWorld(created => {
	world = created;
});
beforeEach(async () => {
	window = new Window({ url: `${origin}/repositories` });
	for (const key of globals) {
		descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
	}
	const cookie = await world.adminCookie();
	spyOn(globalThis, 'fetch').mockImplementation(Object.assign((input: string | URL | Request, init?: RequestInit) => {
		if (typeof input === 'string' && input.startsWith('/')) {
			return world.handle(
				new Request(new URL(input, origin), {
					...init,
					headers: { ...init?.headers, Cookie: cookie, Origin: origin },
				}),
			);
		}
		return world.network.fetch(input, init);
	}, { preconnect: fetch.preconnect }));
});
afterEach(async () => {
	await window.happyDOM.close();
	for (const [key, descriptor] of descriptors) {
		if (descriptor) Object.defineProperty(globalThis, key, descriptor);
		else Reflect.deleteProperty(globalThis, key);
	}
	descriptors.clear();
});
function control<T extends Element>(parent: HTMLElement | Window['document'], title: string, type: { new(): T }): T {
	const label = [...parent.querySelectorAll('label')].find(label =>
		[...label.childNodes].some(node => node.nodeType === 3 && node.textContent === title)
	);
	const control = label && dom.find(label, 'input,select,textarea', type);
	if (!control) throw new Error(`Missing control: ${title}`);
	return control;
}
function button(parent: HTMLElement, title: string) {
	const match = [...parent.querySelectorAll('button')].find(button => button.textContent === title);
	if (!match) throw new Error(`Missing button: ${title}`);
	return match;
}
function proposedFile(form: HTMLFormElement, path: string) {
	const edit = [...form.querySelectorAll('.setup-result details')].find(details =>
		details.querySelector('summary')?.textContent === path
	);
	return edit?.querySelector('pre:last-child')?.textContent;
}
function changed(control: HTMLInputElement | HTMLSelectElement) {
	control.dispatchEvent(new window.Event('change', { bubbles: true }));
}
function change(control: HTMLInputElement | HTMLSelectElement, value: string) {
	control.value = value;
	changed(control);
}
function toggle(input: HTMLInputElement, checked: boolean) {
	input.checked = checked;
	changed(input);
}
async function open(repository: string) {
	const form = window.document.createElement('form');
	form.dataset.repository = repository;
	window.document.body.append(form);
	await act(form, '');
	return form;
}
function role(form: HTMLFormElement, name: string): HTMLElement {
	const section = dom.find(form, `[data-workflow-role="${name}"]`, window.HTMLElement);
	if (!section) throw new Error(`Missing ${name} section`);
	return section;
}

test('the dashboard offers action releases for nested metadata without requiring a package', async () => {
	const repository = world.github.create('octo/composite', {
		'actions/tool/action.yaml': `\
name: Tool
runs:
  using: composite
  steps: []
`,
	});
	const form = await open(repository.name);
	const action = control(form, 'GitHub Action release refs', window.HTMLSelectElement);
	expect(action.value).toBe('');
	expect(form.textContent).toContain('Enable immutable Releases');
	change(action, 'source');
	const commands = control(
		role(form, 'release'),
		'Shell commands that publish the selected packages',
		window.HTMLTextAreaElement,
	);
	expect(commands.required).toBe(false);
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	expect(form.querySelector('.setup-result')?.textContent).toContain('action-aliases.yml');
});

test('distribution commands stay editable and are read from an existing reporting job', async () => {
	const repository = widget(world.github);
	world.github.push(repository, {
		'action.yml': 'runs: {using: node24, main: dist/main.mjs}',
		'package.json': JSON.stringify({
			...JSON.parse(npmManifest('widget', '1.0.0')),
			packageManager: 'bun@1.4.4',
			scripts: { build: 'tsdown' },
		}),
	}, 'Add action metadata');
	const form = await open(repository.name);
	change(control(form, 'GitHub Action release refs', window.HTMLSelectElement), 'distribution');
	const commands = control(
		role(form, 'release'),
		'Shell commands that publish the selected packages',
		window.HTMLTextAreaElement,
	);
	expect(commands.disabled).toBe(false);
	expect(commands.required).toBe(true);
	commands.value = 'bun run build --custom';
	commands.dispatchEvent(new window.Event('input', { bubbles: true }));
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	await act(form, 'apply');
	expect(world.github.file(repository, '.github/workflows/publish.yml', updateBranch)).toContain(
		'bun run build --custom',
	);
});

test('the dashboard asks for the security key only for a grant the server accepts', async () => {
	const api: {
		elevatedApi(
			route: typeof routes.credentialsGrant,
			input: (proof: string | undefined) => Encoded<typeof routes.credentialsGrant.request>,
			prove: Effect.Effect<string>,
		): Effect.Effect<unknown, unknown>;
	} = await import(new URL('../../src/ui/browser/api.ts', import.meta.url).href);
	let prompts = 0;
	const prove = Effect.sync(() => {
		prompts++;
		return 'proof';
	});
	const delivery: GrantDelivery = 'runtime';
	const grant = (repositoryId: number) => (proof: string | undefined) => ({
		proof,
		expectedVersion: 1,
		selection: {
			alias: 'npm-token',
			repositoryId,
			stream: 'main',
			operation: releaseOperation,
			workflow: 'publish.yml',
			ref: 'refs/heads/master',
			delivery,
		},
	});
	const unconfigured = widget(world.github, { configured: false });
	const session = bearer(world, await world.cliSession());
	await session('/api/repositories/discover', { repository: unconfigured.name });
	const refused = await Effect.runPromise(
		Effect.flip(api.elevatedApi(routes.credentialsGrant, grant(unconfigured.id), prove)),
	);
	expect(refused).toMatchObject({ status: 422, message: 'Repository not configured' });
	expect(prompts).toBe(0);

	world.github.push(unconfigured, { '.github/beepboop.json': widgetConfiguration() }, 'Configure releases');
	await session('/api/repositories/discover', { repository: unconfigured.name });
	await world.sealCredential('npm-token');
	await world.elevate();
	expect(await Effect.runPromise(api.elevatedApi(routes.credentialsGrant, grant(unconfigured.id), prove))).toEqual({
		granted: true,
	});
	expect(prompts).toBe(1);
});

test('new publishing workflows get editable filenames, jobs and triggers automatically', async () => {
	widget(world.github, { configured: false });
	const form = await open('octo/widget');
	const publishing = role(form, 'release');
	change(control(publishing, 'Release workflow', window.HTMLSelectElement), 'new');
	const filename = control(publishing, 'Workflow file (you can rename it)', window.HTMLInputElement);
	expect(filename.value).toBe('release-widget.yml');
	expect(control(publishing, 'Which job publishes these packages?', window.HTMLSelectElement).disabled).toBe(true);
	expect(control(publishing, existingTriggersQuestion, window.HTMLSelectElement).disabled).toBe(
		true,
	);
	expect(control(publishing, 'Shell commands that publish the selected packages', window.HTMLTextAreaElement).value)
		.toBe('beepboop publish');
	expect(publishing.textContent).toContain(
		'A lone beepboop publish line publishes Cargo, npm and PyPI packages through Beepboop.',
	);
	expect(publishing.textContent).toContain('Do not paste workflow YAML');
	filename.value = 'release-my-way.yml';
	filename.dispatchEvent(new window.Event('input', { bubbles: true }));
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	expect(form.querySelector('.setup-result')?.textContent).toContain('.github/workflows/release-my-way.yml');
	const commands = control(publishing, 'Shell commands that publish the selected packages', window.HTMLTextAreaElement);
	commands.value = 'npm publish --access public';
	commands.dispatchEvent(new window.Event('input', { bubbles: true }));
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(true);
	await expect(act(form, 'apply')).rejects.toThrow('Preview these choices again');
});

test('a setup takeover identifies the edited branch tip and expires when the proposal changes', async () => {
	const repository = widget(world.github, { configured: false });
	const form = await open(repository.name);
	change(control(role(form, 'release'), 'Release workflow', window.HTMLSelectElement), 'new');
	await act(form, 'preview');
	await act(form, 'apply');
	const edit = world.github.push(repository, { 'NOTES.md': 'manual edits' }, 'Edit by hand', initialSetupBranch);
	edit.authorId = null;
	await act(form, 'preview');
	const replace = button(form, 'Force-push setup branch');
	expect(replace.hidden).toBe(false);
	const warning = window.document.getElementById(replace.getAttribute('aria-describedby') ?? '');
	expect(warning?.textContent).toContain(edit.sha.slice(0, 12));
	expect(warning?.querySelector('a')?.href).toBe(`https://github.com/${repository.name}/commit/${edit.sha}`);
	expect(warning?.querySelector('a')?.target).toBe('_blank');
	expect(form.querySelector('.setup-result p a')?.getAttribute('target')).toBe('_blank');
	expect(warning?.textContent).toContain(repository.name);
	expect(warning?.textContent).toContain('Save any edits');
	form.dispatchEvent(new window.Event('input'));
	expect(replace.hidden).toBe(true);
	await expect(act(form, 'takeover')).rejects.toThrow('Preview these choices again');
});

test('credential rows are reviewed, reopened and removed from the release workflow', async () => {
	const repository = widget(world.github, { configured: false });
	const form = await open(repository.name);
	const release = role(form, 'release');
	change(control(release, 'Release workflow', window.HTMLSelectElement), 'new');
	await act(form, 'preview');
	expect(button(form, 'Open or update setup PR').disabled).toBe(false);

	button(release, 'Map a credential').click();
	expect(button(form, 'Open or update setup PR').disabled).toBe(true);
	change(control(release, 'Environment variable', window.HTMLInputElement), 'NODE_AUTH_TOKEN');
	change(control(release, 'Stored credential name', window.HTMLInputElement), 'registry-token');
	await act(form, 'preview');
	const path = '.github/workflows/release-widget.yml';
	expect(proposedFile(form, path)).toContain('{"NODE_AUTH_TOKEN":"registry-token"}');
	await act(form, 'apply');
	world.github.merge(repository, 1);
	const workflow = world.github.file(repository, path);
	if (!workflow) throw new Error('Missing publishing workflow');
	world.github.push(repository, {
		[path]: workflow.replace(
			/^( +)credential-env:/m,
			`$1credentials: '{"NODE_AUTH_TOKEN":"old-token"}'\n$1credential-env:`,
		),
	}, 'Keep a deprecated input alongside the current mapping');

	const reopened = await open(repository.name);
	const configured = role(reopened, 'release');
	expect(control(configured, 'Environment variable', window.HTMLInputElement).value).toBe('NODE_AUTH_TOKEN');
	expect(control(configured, 'Stored credential name', window.HTMLInputElement).value).toBe('registry-token');
	await act(reopened, 'preview');
	expect(reopened.querySelector('.setup-result')?.textContent).toContain('No file changes needed.');
	expect(button(configured, 'Remove mapping').getAttribute('aria-label')).toContain('Workflow credentials, row 1');
	button(configured, 'Remove mapping').click();
	await act(reopened, 'preview');
	const updated = proposedFile(reopened, path);
	expect(updated).toBeDefined();
	expect(updated).not.toMatch(/registry-token|old-token/);
});

test('stored credential changes reach preparation and publishing shell commands in their shared workflow', async () => {
	const repository = widget(world.github, { configured: false });
	const api = bearer(world, await world.cliSession());
	const credentials = { REGISTRY_TOKEN: 'old-token' };
	const workflow = {
		file: 'ship.yml',
		existingTriggers: 'keep-and-report' as const,
		publicationSteps: {},
		credentials,
	};
	await applyChoices(api, repository.name, {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:npm/widget'],
			mustPublish: ['pkg:npm/widget'],
			versionScope: 'one-for-stream',
			prepare: { ...workflow, job: 'prepare', commands: './scripts/check.sh' },
			release: { ...workflow, job: 'publish', commands: './scripts/publish.sh' },
		}],
	});
	world.github.merge(repository, 1);
	const form = await open(repository.name);
	const preparation = role(form, 'prepare');
	change(control(preparation, 'Stored credential name', window.HTMLInputElement), 'new-token');
	button(role(form, 'release'), 'Remove mapping').click();
	await act(form, 'preview');
	expect(button(form, 'Open or update setup PR').disabled).toBe(false);
	const path = '.github/workflows/ship.yml';
	const updated = proposedFile(form, path);
	expect(updated).toContain("fromJSON(steps.beepboop_credentials.outputs.values)['new-token']");
	expect(updated).not.toContain('old-token');
	expect(updated?.match(/actions\/credentials@/g)).toHaveLength(1);
	expect(form.querySelector('.setup-result')?.textContent).not.toContain('grants it the stored old-token');

	const authored = world.github.file(repository, path)?.replace('./scripts/check.sh', './scripts/check.sh --custom');
	if (!authored) throw new Error('Missing preparation workflow');
	world.github.push(repository, { [path]: authored }, 'Customize preparation');
	await act(form, 'preview');
	expect(button(form, 'Open or update setup PR').disabled).toBe(true);
	expect(form.querySelector('.setup-result')?.textContent).toContain('credential steps differ from the saved setup');
});

test('publication order and additional workflows can be set up using the inspected packages', async () => {
	const repository = world.github.create('octo/pair', {
		'core/package.json': npmManifest('pair-core', '1.0.0'),
		'cli/package.json': npmManifest('pair-cli', '1.0.0'),
	});
	const form = await open(repository.name);
	button(form, 'Add publication rule').click();
	change(control(form, 'Publication', window.HTMLSelectElement), 'pkg:npm/pair-cli');
	toggle(control(form, 'pair-core on npm', window.HTMLInputElement), true);
	button(form, 'Add workflow').click();
	change(control(form, 'Operation name', window.HTMLInputElement), 'notify');
	change(control(form, 'Workflow filename', window.HTMLInputElement), 'notify.yml');
	button(form, 'Add prerequisite operation').click();
	change(control(form, 'Prerequisite operation', window.HTMLInputElement), 'release');
	control(form, 'Shell commands to run', window.HTMLTextAreaElement).value = './scripts/announce.sh';
	await act(form, 'preview');
	expect(button(form, 'Open or update setup PR').disabled).toBe(false);
	expect(JSON.parse(proposedFile(form, '.github/beepboop.json') ?? '{}')).toMatchObject({
		streams: {
			main: {
				publicationNeeds: { 'pkg:npm/pair-cli': ['pkg:npm/pair-core'] },
				workflows: { notify: { file: 'notify.yml', needs: ['release'], publications: [] } },
			},
		},
	});
	expect(proposedFile(form, '.github/workflows/notify.yml')).toContain('./scripts/announce.sh');

	button(form, 'Add publication rule').click();
	const order = dom.find(form, '[data-field="publicationNeeds"] .setup-list-row:last-child', window.HTMLElement);
	if (!order) throw new Error('Missing publication rule');
	change(control(order, 'Publication', window.HTMLSelectElement), 'pkg:npm/pair-core');
	toggle(control(order, 'pair-cli on npm', window.HTMLInputElement), true);
	await expect(act(form, 'preview')).rejects.toThrow('Remove a prerequisite to break the cycle');
});

test('managed preparation hides and disables all job and command inputs', async () => {
	widget(world.github, { configured: false });
	const form = await open('octo/widget');
	const preparing = role(form, 'prepare');
	const mode = control(preparing, 'How should release changes be prepared?', window.HTMLSelectElement);
	change(mode, 'new');
	change(mode, 'managed');
	for (const input of preparing.querySelectorAll('input,textarea,select')) {
		if (input === mode) continue;
		expect(input.hasAttribute('disabled')).toBe(true);
		expect(input.closest('[hidden]')).not.toBeNull();
	}
	expect(preparing.textContent).toContain('Only the release workflow is needed.');
	const override = control(form, 'Actions revision override (optional)', window.HTMLInputElement);
	expect(override.closest('details')?.hasAttribute('open')).toBe(false);
	expect(form.textContent).not.toContain('Keep unchanged;');
});

test('existing workflows ask for a job only when the choice is ambiguous', async () => {
	const repository = widget(world.github, { configured: false });
	world.github.push(repository, {
		'.github/workflows/other.yml': `\
name: Other
on: push
jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - run: npm test
  ship:
    runs-on: ubuntu-latest
    steps:
      - id: publish
        name: Publish to npm
        run: npm publish
`,
	}, 'Add a workflow with two jobs');
	const form = await open(repository.name);
	const publishing = role(form, 'release');
	change(control(publishing, 'Release workflow', window.HTMLSelectElement), 'other.yml');
	const job = control(publishing, 'Which job publishes these packages?', window.HTMLSelectElement);
	expect(job.disabled).toBe(false);
	expect(publishing.textContent).toContain('A job is a named group of steps');
	change(job, 'ship');
	expect(control(publishing, 'Publishing step for widget', window.HTMLSelectElement).value).toBe('publish');
	expect(control(publishing, 'Shell commands that publish the selected packages', window.HTMLTextAreaElement).disabled)
		.toBe(true);
	expect(control(publishing, existingTriggersQuestion, window.HTMLSelectElement).disabled).toBe(
		false,
	);
	change(control(publishing, 'Release workflow', window.HTMLSelectElement), 'publish.yml');
	expect(job.disabled).toBe(true);
	expect(publishing.textContent).toContain('Using the publish job');
});

test('mapping one existing publishing step to multiple packages requires explicit choices', async () => {
	const repository = world.github.create('octo/packages', {
		'packages/a/package.json': '{"name":"package-a","version":"1.0.0"}',
		'packages/b/package.json': '{"name":"package-b","version":"1.0.0"}',
		'.github/workflows/publish.yml': `\
name: Publish
on: workflow_dispatch
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - id: publish_a
        name: Publish A
        run: ./scripts/publish-a.sh
`,
	});
	const form = await open(repository.name);
	const publishing = role(form, 'release');
	change(control(publishing, 'Release workflow', window.HTMLSelectElement), 'publish.yml');
	const mapping = (name: string) => control(publishing, `Publishing step for ${name}`, window.HTMLSelectElement);
	const commands = control(publishing, 'Shell commands that publish the selected packages', window.HTMLTextAreaElement);
	expect(mapping('package-a').value).toBe('');
	expect(mapping('package-b').value).toBe('');
	expect(commands.required).toBe(true);
	expect(commands.disabled).toBe(false);

	button(form, 'Add workflow').click();
	const operation = dom.find(form, '[data-extra-operation]', window.HTMLElement);
	if (!operation) throw new Error('Missing additional workflow');
	toggle(control(operation, 'package-b on npm', window.HTMLInputElement), true);
	expect(publishing.textContent).not.toContain('Publishing step for package-b');
	expect(mapping('package-a').value).toBe('publish_a');
	const timing = control(operation, 'Run this workflow', window.HTMLSelectElement);
	change(timing, 'backfill');
	expect(mapping('package-b').value).toBe('');
	change(timing, 'after');
	button(operation, 'Remove workflow').click();
	expect(mapping('package-b').value).toBe('');

	// A single-package suggestion must not become an explicit mapping after adding packages again.
	const packageB = control(form, 'package-b (packages/b/package.json)', window.HTMLInputElement);
	toggle(packageB, false);
	expect(mapping('package-a').value).toBe('publish_a');
	toggle(packageB, true);
	expect(mapping('package-a').value).toBe('');
	expect(mapping('package-b').value).toBe('');

	change(mapping('package-a'), 'publish_a');
	expect(commands.required).toBe(true);
	change(mapping('package-b'), 'publish_a');
	expect(commands.disabled).toBe(true);
	const group = control(form, 'Release stream name', window.HTMLInputElement);
	group.dispatchEvent(new window.Event('input', { bubbles: true }));
	expect(mapping('package-a').value).toBe('publish_a');
	expect(mapping('package-b').value).toBe('publish_a');
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	await act(form, 'apply');
	world.github.merge(repository, 1);
	const reopened = await open(repository.name);
	await act(reopened, 'preview');
	expect(reopened.querySelector('.setup-result')?.textContent).toContain('No file changes needed.');
});

test('Cargo setup creates one workflow with preparation and publishing jobs', async () => {
	const repository = world.github.create('octo/crates', {
		'Cargo.toml': `\
[package]
name = "my-crate"
version = "1.0.0"
edition = "2024"
`,
		'Cargo.lock': '# Lockfile\n',
		'src/lib.rs': '',
	});
	const form = await open(repository.name);
	const publishing = role(form, 'release'), preparing = role(form, 'prepare');
	expect(control(publishing, 'Workflow file (you can rename it)', window.HTMLInputElement).value).toBe(
		'release-my-crate.yml',
	);
	const mode = control(preparing, 'How should release changes be prepared?', window.HTMLSelectElement);
	expect(mode.value).toBe('managed');
	change(mode, 'same');
	expect(control(preparing, 'Workflow file (you can rename it)', window.HTMLInputElement).disabled).toBe(true);
	expect(
		control(preparing, 'Shell commands to update lockfiles and check the release', window.HTMLTextAreaElement).value,
	).toContain('cargo check --workspace');
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	await act(form, 'apply');
	expect(repository.pulls).toHaveLength(1);
	const head = world.github.resolve(repository, initialSetupBranch);
	const tree = repository.trees.get(head.tree);
	expect([...tree?.keys() ?? []].filter(path => path.startsWith('.github/workflows/'))).toEqual([
		'.github/workflows/release-my-crate.yml',
	]);
	const workflow = world.github.file(repository, '.github/workflows/release-my-crate.yml', initialSetupBranch)
		?? '';
	expect(workflow).toContain("inputs.beepboop_operation == 'prepare'");
	expect(workflow).toContain("inputs.beepboop_operation == 'release'");
	expect(workflow).toContain('uses: kjanat/beepboop/actions/publish@v1');
	const binding = mutableStruct({ file: Schema.String, inputs: mutableStruct({ beepboop_operation: Schema.String }) });
	const configuration = decodeSync(
		mutableStruct({
			streams: mutableStruct({
				main: mutableStruct({
					prepare: mutableStruct({ workflow: binding }),
					release: mutableStruct({ workflow: binding }),
				}),
			}),
		}),
		JSON.parse(world.github.file(repository, '.github/beepboop.json', initialSetupBranch) ?? '{}'),
	);
	expect(configuration.streams.main.prepare.workflow.inputs.beepboop_operation).toBe('prepare');
	expect(configuration.streams.main.release.workflow.inputs.beepboop_operation).toBe('release');
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	world.github.merge(repository, 1);
	const configured = await open(repository.name);
	expect(
		control(role(configured, 'prepare'), 'How should release changes be prepared?', window.HTMLSelectElement).value,
	).toBe('same');
	await act(configured, 'preview');
	expect(configured.querySelector('.setup-result')?.textContent).toContain('No file changes needed.');
	world.github.push(repository, {
		'.github/workflows/release-my-crate.yml': workflow.replace("== 'release'", "== 'prepare'"),
	}, 'Change the publication job condition');
	await act(configured, 'preview');
	expect(configured.querySelector('.setup-result')?.textContent).toContain(
		'shared workflows need separate preparation and publication jobs guarded by beepboop_operation',
	);
	expect(configured.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(true);
});

test('extension manifests require explicit publishing commands instead of npm suggestions', async () => {
	world.github.create('octo/extension', {
		'package.json': JSON.stringify({
			name: 'extension',
			publisher: 'octo',
			version: '1.0.0',
			engines: { vscode: '^1.80.0' },
		}),
	});
	const form = await open('octo/extension');
	const publishing = role(form, 'release');
	const commands = control(publishing, 'Shell commands that publish the selected packages', window.HTMLTextAreaElement);
	expect(commands.value).toBe('');
	expect(commands.required).toBe(true);
	expect(commands.placeholder).not.toContain('npm publish');
	await expect(act(form, 'preview')).rejects.toThrow('Enter the shell commands that publish these packages.');
});

test('generated npm targets require publishing commands and allow optional prepare checks', async () => {
	const repository = world.github.create('octo/generated', {
		'Cargo.toml': `\
[workspace]
members = []
[workspace.package]
version = "1.0.0"
`,
		'npm/targets.json': JSON.stringify({
			scope: '@octo',
			facade: '@octo/widget',
			targets: [{ pkg: 'widget-linux-x64' }, { pkg: 'widget-darwin-arm64' }],
		}),
		'packages/ordinary/package.json': '{"name":"ordinary","version":"1.0.0"}',
	});
	const form = await open(repository.name);
	const publishing = role(form, 'release'), preparing = role(form, 'prepare');
	const commands = control(publishing, 'Shell commands that publish the selected packages', window.HTMLTextAreaElement);
	const ordinary = control(form, 'ordinary (packages/ordinary/package.json)', window.HTMLInputElement);
	const targets = ['@octo/widget-linux-x64', '@octo/widget-darwin-arm64', '@octo/widget'].map(name =>
		control(form, `${name} (npm/targets.json)`, window.HTMLInputElement)
	);
	expect(commands.value).toBe('');
	expect(commands.required).toBe(true);
	await expect(act(form, 'preview')).rejects.toThrow('Enter the shell commands that publish these packages.');
	toggle(ordinary, false);
	expect(commands.value).toBe('');
	expect(commands.required).toBe(true);
	for (const target of targets) toggle(target, false);
	toggle(ordinary, true);
	expect(commands.value).toBe('beepboop publish');
	for (const target of targets) toggle(target, true);
	expect(commands.value).toBe('');

	change(control(preparing, 'How should release changes be prepared?', window.HTMLSelectElement), 'new');
	const checks = control(
		preparing,
		'Shell commands to update lockfiles and check the release',
		window.HTMLTextAreaElement,
	);
	expect(checks.value).toBe('');
	expect(checks.required).toBe(false);
	commands.value = `\
./scripts/generate-npm.sh
./scripts/publish-npm.sh`;
	commands.dispatchEvent(new window.Event('input', { bubbles: true }));
	await act(form, 'preview');
	const prepareFile = '.github/workflows/prepare-generated.yml';
	expect(proposedFile(form, prepareFile)).toContain('mode: combined');
	checks.value = './scripts/prepare-npm.sh';
	checks.dispatchEvent(new window.Event('input', { bubbles: true }));
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	await act(form, 'apply');
	expect(world.github.file(repository, '.github/workflows/release-generated.yml', initialSetupBranch))
		.toContain('./scripts/generate-npm.sh\n');
	expect(world.github.file(repository, '.github/workflows/release-generated.yml', initialSetupBranch))
		.toContain('./scripts/publish-npm.sh');
	const workflow = world.github.file(repository, prepareFile, initialSetupBranch);
	expect(workflow).toContain('Apply release changes');
	expect(workflow).toContain('./scripts/prepare-npm.sh');
	expect(workflow).toContain('Submit release changes');
});

test('a nested Go module can publish its tag without a shell command', async () => {
	const repository = world.github.create('octo/tagged', {
		'sdk/go.mod': `\
module github.com/octo/tagged/sdk

go 1.26
`,
	});
	const form = await open(repository.name);
	const publishing = role(form, 'release');
	change(control(publishing, 'Release workflow', window.HTMLSelectElement), 'new');
	const commands = control(publishing, 'Shell commands that publish the selected packages', window.HTMLTextAreaElement);
	expect(commands.required).toBe(false);
	expect(commands.value).toBe('');
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	expect(form.querySelector('.setup-result')?.textContent).toContain('sdk/v');
});

test('existing shared Go workflows do not require replacement preparation commands', async () => {
	const repository = world.github.create('octo/tagged', { 'go.mod': `\
module github.com/octo/tagged

go 1.26
` });
	const api = bearer(world, await world.cliSession());
	const choices = {
		streams: [{
			name: 'main',
			packages: ['pkg:golang/github.com/octo/tagged'],
			required: [],
			versioning: 'workspace',
			prepare: { file: 'release.yml', job: 'check', commands: 'go test ./...' },
			release: { file: 'release.yml', job: 'ship', commands: 'goreleaser release' },
		}],
	};
	const preview = await api('/api/repositories/setup/preview', { repository: repository.name, choices });
	const plan = await Effect.runPromise(parseSetupPlan(preview.body));
	expect(plan.blockers).toEqual([]);
	expect(
		(await applySetup(api, repository.name, plan, plan.choices)).status,
	).toBe(200);
	world.github.merge(repository, 1);
	const form = await open(repository.name);
	const preparing = role(form, 'prepare');
	const commands = control(
		preparing,
		'Shell commands to update lockfiles and check the release',
		window.HTMLTextAreaElement,
	);
	expect(control(preparing, 'How should release changes be prepared?', window.HTMLSelectElement).value).toBe('same');
	expect(commands.value).toBe('go test ./...');
	expect(commands.required).toBe(false);
	expect(commands.disabled).toBe(true);
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain('No file changes needed.');
});

test('an accidentally added release stream can be disabled without losing existing choices', async () => {
	widget(world.github, { configured: false });
	const form = await open('octo/widget');
	const add = [...form.querySelectorAll('button')].find(button => button.textContent === 'Add another release stream');
	if (!add) throw new Error('Missing add group button');
	add.click();
	expect([...form.querySelectorAll('legend')].map(legend => legend.textContent)).toContain('Release stream: release-2');
	const enabled = control(form, 'Include this release stream', window.HTMLInputElement);
	toggle(enabled, false);
	// happy-dom does not propagate fieldset disabling to descendant validity checks.
	expect(enabled.closest('fieldset')?.querySelector('.setup-group-body')?.hasAttribute('disabled')).toBe(true);
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
});

for (const locked of [false, true]) {
	test(`switching publishing workflows resets unavailable shared preparation (locked=${locked})`, async () => {
		const repository = widget(world.github, { configured: false });
		if (locked) world.github.push(repository, { 'package-lock.json': '{"lockfileVersion":3}\n' }, 'Add a lockfile');
		const form = await open('octo/widget');
		const publishing = role(form, 'release'), preparing = role(form, 'prepare');
		const publication = control(publishing, 'Release workflow', window.HTMLSelectElement);
		const preparation = control(preparing, 'How should release changes be prepared?', window.HTMLSelectElement);
		change(publication, 'new');
		change(preparation, 'same');
		change(publication, 'publish.yml');
		expect([...preparation.options].find(option => option.value === 'same')?.disabled).toBe(true);
		expect(preparation.value).toBe('managed');
		expect(preparing.textContent).toContain('Only the release workflow is needed.');
		await act(form, 'preview');
		expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	});
}

test('an observed stream rejects a package its workflows do not publish', async () => {
	const repository = world.github.create('octo/pair', {
		'packages/a/package.json': JSON.stringify({ name: 'a', version: '1.0.0' }),
		'packages/b/package.json': JSON.stringify({ name: 'b', version: '1.0.0' }),
		'.github/workflows/release.yml':
			`\
name: Release
on:
  push: { tags: ['v*'] }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: npm --prefix packages/a publish
`,
		'.github/beepboop.json': JSON.stringify({
			streams: {
				main: {
					packages: ['pkg:npm/a'],
					workflows: {
						'observe-release': {
							file: 'release.yml',
							mode: 'observe',
							ref: 'refs/tags/v*',
							publications: ['pkg:npm/a'],
						},
					},
				},
			},
		}),
	});
	passChecks(repository, world.github.head(repository));
	const form = await open('octo/pair');
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain('"mode": "observe"');
	control(form, 'a (packages/a/package.json)', window.HTMLInputElement).checked = false;
	control(form, 'b (packages/b/package.json)', window.HTMLInputElement).checked = true;
	await expect(act(form, 'preview')).rejects.toThrow('not published by the observed workflows');

	button(form, 'Add workflow').click();
	const operation = dom.find(form, '[data-extra-operation]', window.HTMLElement);
	if (!operation) throw new Error('Missing additional workflow');
	change(control(operation, 'Operation name', window.HTMLInputElement), 'publish-b');
	change(control(operation, 'Workflow filename', window.HTMLInputElement), 'publish-b.yml');
	button(operation, 'Add prerequisite operation').click();
	change(control(operation, 'Prerequisite operation', window.HTMLInputElement), 'observe-release');
	toggle(control(operation, 'release', window.HTMLInputElement), true);
	toggle(control(operation, 'b on npm', window.HTMLInputElement), true);
	control(operation, 'Shell commands to run', window.HTMLTextAreaElement).value = 'npm --prefix packages/b publish';
	await act(form, 'preview');
	expect(button(form, 'Open or update setup PR').disabled).toBe(false);
	const config = JSON.parse(proposedFile(form, '.github/beepboop.json') ?? '{}');
	expect(config.streams.main.workflows['publish-b']).toMatchObject({
		publications: ['pkg:npm/b'],
		needs: ['observe-release'],
		needsJobs: { 'observe-release': ['release'] },
	});
	await act(form, 'apply');
	world.github.merge(repository, 1);
	const reopened = await open(repository.name);
	const stored = dom.find(reopened, '[data-extra-operation]', window.HTMLElement);
	if (!stored) throw new Error('Missing configured workflow');
	expect(control(stored, 'Prerequisite operation', window.HTMLInputElement).value).toBe('observe-release');
	expect(control(stored, 'release', window.HTMLInputElement).checked).toBe(true);
	expect(control(stored, 'b on npm', window.HTMLInputElement).checked).toBe(true);
});

test('an observed workflow keeps its needs, its publications without a box and the optional packages', async () => {
	const repository = world.github.create('octo/tool', {
		'Cargo.toml': `\
[workspace]
members = ["tool", "extra"]
`,
		'tool/Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"
edition = "2024"
`,
		'tool/src/main.rs': 'fn main() {}\n',
		'extra/Cargo.toml': `\
[package]
name = "extra"
version = "1.0.0"
edition = "2024"
`,
		'extra/src/lib.rs': '\n',
		'.github/workflows/github-release.yml':
			`\
name: GitHub release
on: { push: { tags: ['v*'] } }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: gh release create "$GITHUB_REF_NAME"
`,
	});
	const api = bearer(world, await world.cliSession());
	await applyChoices(api, repository.name, {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:cargo/tool', 'pkg:cargo/extra'],
			mustPublish: ['pkg:cargo/tool'],
			versionScope: 'one-for-stream',
			release: {
				file: 'release.yml',
				job: 'publish',
				existingTriggers: 'keep-and-report',
				commands: `\
cargo publish --package 'tool' --locked
cargo publish --package 'extra' --locked`,
				publicationSteps: {},
			},
			observe: [{
				name: 'observe-release',
				file: 'github-release.yml',
				ref: 'refs/tags/v*',
				publications: ['pkg:github/octo/tool'],
				needs: ['release'],
			}],
		}],
	});
	world.github.merge(repository, 1);
	passChecks(repository, world.github.head(repository));
	const stored = mutableStruct({
		streams: mutableStruct({ main: mutableStruct({ mustPublish: mutableArray(Schema.String) }).pipe(preserveUnknown) }),
	});
	expect(
		decodeSync(stored, JSON.parse(world.github.file(repository, '.github/beepboop.json') ?? '{}')).streams.main
			.mustPublish,
	)
		.toEqual(['pkg:cargo/tool']);
	const form = await open('octo/tool');
	expect(role(form, 'release').hidden).toBe(false);
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain('No file changes needed.');
});

test('a package ticked for an observed stream with its own publishing workflow is required', async () => {
	const repository = world.github.create('octo/tool', {
		'Cargo.toml': `\
[workspace]
members = ["tool", "extra"]
`,
		'tool/Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"
edition = "2024"
`,
		'tool/src/main.rs': 'fn main() {}\n',
		'extra/Cargo.toml': `\
[package]
name = "extra"
version = "1.0.0"
edition = "2024"
`,
		'extra/src/lib.rs': '\n',
		'.github/workflows/github-release.yml':
			`\
name: GitHub release
on: { push: { tags: ['v*'] } }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: gh release create "$GITHUB_REF_NAME"
`,
	});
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
				commands: "cargo publish --package 'tool' --locked",
				publicationSteps: {},
			},
			observe: [{
				name: 'observe-release',
				file: 'github-release.yml',
				ref: 'refs/tags/v*',
				publications: ['pkg:github/octo/tool'],
			}],
		}],
	});
	world.github.merge(repository, 1);
	passChecks(repository, world.github.head(repository));
	const form = await open('octo/tool');
	control(form, 'extra (extra/Cargo.toml)', window.HTMLInputElement).checked = true;
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain(
		'"mustPublish": ["pkg:cargo/tool", "pkg:cargo/extra"]',
	);
});

test('an observed stream with only a preparation workflow gets no publishing workflow', async () => {
	const repository = world.github.create('octo/tool', {
		'Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"
edition = "2024"
`,
		'Cargo.lock': '# Lockfile\n',
		'src/main.rs': 'fn main() {}\n',
		'.github/workflows/github-release.yml':
			`\
name: Release
on: { push: { tags: ['v*'] } }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: cargo publish
`,
	});
	const api = bearer(world, await world.cliSession());
	await applyChoices(api, repository.name, {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:cargo/tool'],
			mustPublish: ['pkg:cargo/tool'],
			versionScope: 'one-for-stream',
			prepare: {
				file: 'prepare.yml',
				job: 'prepare',
				existingTriggers: 'keep-and-report',
				commands: 'cargo update --workspace',
				publicationSteps: {},
			},
			observe: [{
				name: 'observe-release',
				file: 'github-release.yml',
				ref: 'refs/tags/v*',
				publications: ['pkg:cargo/tool'],
			}],
		}],
	});
	world.github.merge(repository, 1);
	passChecks(repository, world.github.head(repository));
	const form = await open('octo/tool');
	expect(role(form, 'prepare').hidden).toBe(false);
	expect(role(form, 'release').hidden).toBe(true);
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain('No file changes needed.');
});

test('an observed branch publisher without publication checks keeps its proposed packages', async () => {
	const repository = world.github.create('octo/branchy', {
		'package.json': JSON.stringify({ name: 'branchy', version: '1.0.0' }),
		'.github/workflows/release.yml':
			`\
name: Release
on:
  push: { branches: [release] }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: npm publish
`,
	});
	passChecks(repository, world.github.head(repository));
	const form = await open('octo/branchy');
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain('"mode": "observe"');
});

test('a tag publisher gets a Beepboop release workflow that only pushes the tag', async () => {
	const repository = world.github.create('octo/tagged', {
		'package.json': JSON.stringify({ name: 'tagged', version: '1.0.0' }),
		'.github/workflows/release.yml':
			`\
name: Release
on:
  push: { tags: ['v*'] }
jobs:
  release:
    runs-on: ubuntu-latest
    steps:
      - run: npm publish
`,
	});
	passChecks(repository, world.github.head(repository));
	const form = await open('octo/tagged');
	expect(role(form, 'release').hidden).toBe(false);
	await act(form, 'preview');
	const result = form.querySelector('.setup-result')?.textContent ?? '';
	expect(result).toContain('release-main.yml');
	expect(result).toContain('"needs": ["release"]');
	expect(result).toContain('kjanat/beepboop/actions/publish-refs@v1');
	expect(result).not.toContain('kjanat/beepboop/actions/publish@v1');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	const commands = control(
		role(form, 'release'),
		'Shell commands that publish the selected packages',
		window.HTMLTextAreaElement,
	);
	expect(commands.value).toBe('');
	toggle(
		control(
			form,
			'Use existing workflow triggers',
			window.HTMLInputElement,
		),
		false,
	);
	expect(commands.value).toBe('beepboop publish');
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain('kjanat/beepboop/actions/publish@v1');
});

test('an inferred stream keeps its workflow until observation is cleared', async () => {
	plugin(world.github);
	const form = await open('octo/plugin');
	const keep = control(
		form,
		'Use existing workflow triggers',
		window.HTMLInputElement,
	);
	expect(keep.checked).toBe(true);
	expect(role(form, 'release').hidden).toBe(false);
	expect(role(form, 'prepare').hidden).toBe(true);
	expect(role(form, 'release').hasAttribute('disabled')).toBe(false);
	await act(form, 'preview');
	expect(form.querySelector('button[value="apply"]')?.hasAttribute('disabled')).toBe(false);
	expect(form.querySelector('.setup-result')?.textContent).toContain('"mode": "observe"');
	toggle(keep, false);
	expect(role(form, 'release').hidden).toBe(false);
	expect(role(form, 'release').hasAttribute('disabled')).toBe(false);
	await expect(act(form, 'preview')).rejects.toThrow('Select at least one package to release.');
});

function toolRepository() {
	world.network.serve('crates.io', () => new Response(null, { status: 404 }));
	return world.github.create('octo/tool', {
		'Cargo.toml': `\
[package]
name = "tool"
version = "1.0.0"
edition = "2024"

[dependencies]
nix = "0.30"
`,
		'src/main.rs': 'fn main() {}\n',
	});
}

test('the dashboard requests temporary access only after opt-in and previews the grant', async () => {
	const api = bearer(world, await world.cliSession());
	await world.elevate();
	expect(
		(await api('/api/credentials/replace', {
			alias: 'crates-io',
			value: 'test-value',
			proof: 'proof',
			expectedVersion: null,
		})).status,
	).toBe(200);
	const form = await open(toolRepository().name);
	await act(form, 'preview');
	const input = dom.find(form, '[data-field="bootstrap"] input', window.HTMLInputElement);
	if (!input) throw new Error('Missing bootstrap choice');
	expect(input.checked).toBe(false);
	expect(input.disabled).toBe(false);
	toggle(input, true);
	const pending = act(form, 'preview');
	toggle(input, false);
	await pending;
	expect(dom.find(form, '[data-field="bootstrap"] input', window.HTMLInputElement)?.checked).toBe(false);
	await expect(act(form, 'apply')).rejects.toThrow('Preview these choices again');
	toggle(input, true);
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain(
		'Owner merge grants temporary cargo access via crates-io',
	);
});

test('setup explains why an expired token cannot be selected for first publication', async () => {
	const api = bearer(world, await world.cliSession());
	await world.elevate();
	expect((await api('/api/credentials/replace', {
		alias: 'crates-io',
		value: 'test-value',
		proof: 'proof',
		policy: { ecosystem: 'cargo', packageAccess: 'write', packages: ['tool'], expiresAt: 1 },
	})).status).toBe(200);
	const form = await open(toolRepository().name);
	await act(form, 'preview');
	const input = dom.find(form, '[data-field="bootstrap"] input', window.HTMLInputElement);
	expect(input?.disabled).toBe(true);
	expect(form.querySelector('[data-field="bootstrap"]')?.textContent).toContain('Replace expired credential crates-io');
});

test('the dashboard renders a control for every stream and publication workflow field', async () => {
	const form = await open(toolRepository().name);
	for (const field of [
		...choicesFields.filter(field => field !== 'streams'),
		...streamFields.filter(field => field !== 'actionRelease'),
	]) {
		expect([field, form.querySelector(`[data-field~="${field}"]`) !== null]).toEqual([field, true]);
	}
	expect(form.querySelector('[data-field="actionRelease"]')).toBeNull();
	expect(form.querySelectorAll('textarea[data-field]:not([data-field="commands"])')).toHaveLength(0);
	const publishing = role(form, 'release');
	for (const field of workflowFields) {
		expect([field, publishing.querySelector(`[data-field~="${field}"]`) !== null]).toEqual([field, true]);
	}
});

test('the dashboard proposes the crate binary for Unix targets and writes edited fields into the setup', async () => {
	const form = await open(toolRepository().name);
	const publishing = role(form, 'release');
	expect(control(publishing, 'tool (Cargo, Cargo.toml)', window.HTMLInputElement).checked).toBe(true);
	expect(control(publishing, 'linux-amd64', window.HTMLInputElement).checked).toBe(true);
	expect(control(publishing, 'windows-amd64', window.HTMLInputElement).checked).toBe(false);
	expect(publishing.textContent).toContain('tool leaves out Windows: tool depends on nix, which build only for Unix.');
	const prefix = control(publishing, 'Version tag prefix (optional)', window.HTMLInputElement);
	prefix.value = 'tool-v';
	button(form, 'Add version file').click();
	change(control(form, 'File path', window.HTMLInputElement), 'metadata.json');
	change(control(form, 'File format', window.HTMLSelectElement), 'json');
	await act(form, 'preview');
	const result = form.querySelector('.setup-result')?.textContent ?? '';
	expect(result).toContain('"tagPrefix": "tool-v"');
	expect(JSON.parse(proposedFile(form, '.github/beepboop.json') ?? '{}')).toMatchObject({
		streams: { main: { versionFiles: [{ path: 'metadata.json', format: 'json', key: ['version'] }] } },
	});
	expect(result.replace(/\s+/g, '')).toContain('"targets":["linux-amd64","linux-arm64","darwin-amd64","darwin-arm64"]');
	expect(result).toContain('build-tool:');
});

test('the dashboard preserves TOML key names and numeric indexes', async () => {
	const form = await open(toolRepository().name);
	button(form, 'Add version file').click();
	change(control(form, 'File path', window.HTMLInputElement), 'metadata.toml');
	change(control(form, 'File format', window.HTMLSelectElement), 'toml');
	control(form, 'Property name', window.HTMLTextAreaElement).value = 'release.versions';
	button(form, 'Add key').click();
	const row = dom.find(form, '[data-field="key"] .setup-list-row:last-child', window.HTMLDivElement);
	if (!row) throw new Error('Missing key row');
	change(control(row, 'Key type', window.HTMLSelectElement), 'index');
	change(control(row, 'Array index', window.HTMLInputElement), '1');
	await act(form, 'preview');
	expect(JSON.parse(proposedFile(form, '.github/beepboop.json') ?? '{}')).toMatchObject({
		streams: { main: { versionFiles: [{ path: 'metadata.toml', format: 'toml', key: ['release.versions', 1] }] } },
	});
});

test('the dashboard asks for startFrom, versionLands and publishWhen without picking any, and writes the chosen ones', async () => {
	const form = await open(toolRepository().name);
	const versionLands = dom.find(form, '[data-field="versionLands"]', window.HTMLSelectElement);
	const publishWhen = dom.find(form, '[data-field="publishWhen"]', window.HTMLSelectElement);
	const starts = [...form.querySelectorAll('input[data-field="startFrom"]')].filter(input =>
		input instanceof window.HTMLInputElement
	);
	if (!versionLands || !publishWhen) throw new Error('Missing release mode controls');
	expect([versionLands.value, publishWhen.value]).toEqual(['', '']);
	expect(starts.map(input => [input.getAttribute('value'), input.checked])).toEqual([
		['action', false],
	]);
	expect(form.textContent).toContain('authorizes publication once the version lands and checks pass');
	await act(form, 'preview');
	const asked = form.querySelector('.setup-result')?.textContent ?? '';
	expect(asked).not.toContain('"publishWhen"');
	expect(asked).not.toContain('"versionLands"');
	for (const input of starts) input.checked = true;
	versionLands.value = 'via-direct-commit';
	publishWhen.value = 'version-commit-pushed';
	await act(form, 'preview');
	const result = (form.querySelector('.setup-result')?.textContent ?? '').replace(/\s+/g, '');
	expect(result).toContain('"publishWhen":"version-commit-pushed"');
	expect(result).toContain('"versionLands":"via-direct-commit"');
	expect(result).toContain('"startFrom":[{"via":"action","workflow":"start-release.yml"}]');
	expect(result).toContain('kjanat/beepboop/actions/start@');
});

test('the dashboard selects versionPrMerge manual and writes the method chosen in its select', async () => {
	const form = await open(toolRepository().name);
	const merging = dom.find(form, '[data-field="versionPrMerge"]', window.HTMLSelectElement);
	if (!merging) throw new Error('Missing versionPrMerge select');
	expect([...merging.options].map(option => option.value)).toEqual([...versionPrMerges]);
	expect(merging.value).toBe('manual');
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent ?? '').not.toContain('versionPrMerge');
	merging.value = 'rebase';
	await act(form, 'preview');
	expect((form.querySelector('.setup-result')?.textContent ?? '').replace(/\s+/g, '')).toContain(
		'"prepare":{"versionPrMerge":"rebase"}',
	);
});

test('preset policies control the form without creating repository overrides', async () => {
	const repository = toolRepository();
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
				commands: 'cargo publish',
				publicationSteps: {},
			},
		}],
	});
	world.github.merge(repository, 1);
	world.github.create('octo/presets', {
		'release.json': JSON.stringify({
			streams: {
				main: {
					startFrom: [{ via: 'action', workflow: 'start-release.yml' }],
					prepare: { versionLands: 'via-direct-commit', versionPrMerge: 'squash' },
					release: { publishWhen: 'version-pr-merged' },
				},
			},
		}),
	});
	const path = '.github/beepboop.json';
	const config = world.github.file(repository, path) ?? '';
	world.github.push(repository, {
		[path]: config.replace('"beepboop:default"', '"beepboop:default", "github>octo/presets:release"'),
	}, 'Inherit release policies');
	const form = await open(repository.name);
	const landing = control(form, 'How a new version reaches the default branch', window.HTMLSelectElement);
	const merging = control(form, 'Who merges the version PR', window.HTMLSelectElement);
	const publishing = control(form, 'When a version changes without a release start', window.HTMLSelectElement);
	const starts = control(form, 'Allow releases to start from GitHub Actions', window.HTMLInputElement);
	expect(starts.checked).toBe(true);
	expect(landing.value).toBe('');
	expect(merging.disabled).toBe(true);
	expect([...publishing.options].find(option => option.value === 'version-pr-merged')?.disabled).toBe(true);
	expect(landing.selectedOptions[0]?.textContent).toContain('signed commit');
	expect(publishing.selectedOptions[0]?.textContent).toContain('Direct version commits wait for approval');
	await act(form, 'preview');
	expect(form.querySelector('.setup-result')?.textContent).toContain('No file changes needed.');
	const summary = form.querySelector('.setup-result')?.textContent;
	expect(summary).toContain(
		'A direct version commit made outside a release start waits for you to publish it in Beepboop.',
	);
	expect(summary).not.toContain('Until you do');
	expect(summary).not.toContain('Merging the version PR publishes it');
	change(landing, 'via-version-pr');
	expect(merging.disabled).toBe(false);
	expect(publishing.selectedOptions[0]?.textContent).toContain('version pull request merges');
	expect(merging.selectedOptions[0]?.textContent).toContain('squash');
	change(merging, 'manual');
	toggle(starts, false);
	await act(form, 'preview');
	const proposed = JSON.parse(proposedFile(form, path) ?? '{}').streams.main;
	expect(proposed.prepare).toMatchObject({ versionLands: 'via-version-pr', versionPrMerge: 'manual' });
	expect(proposed.release.publishWhen).toBeUndefined();
	expect(proposed.startFrom).toEqual([]);
});

test('switching from a configured version PR to direct commits only offers applicable publication policies', async () => {
	const repository = toolRepository();
	const api = bearer(world, await world.cliSession());
	await applyChoices(api, repository.name, {
		streams: [{
			name: defaultStreamName,
			packages: ['pkg:cargo/tool'],
			mustPublish: ['pkg:cargo/tool'],
			versionScope: 'one-for-stream',
			versionLands: 'via-version-pr',
			versionPrMerge: 'squash',
			publishWhen: 'version-pr-merged',
			release: {
				file: 'release.yml',
				job: 'publish',
				existingTriggers: 'keep-and-report',
				commands: 'cargo publish',
				publicationSteps: {},
			},
		}],
	});
	world.github.merge(repository, 1);
	const form = await open(repository.name);
	const landing = control(form, 'How a new version reaches the default branch', window.HTMLSelectElement);
	const merging = control(form, 'Who merges the version PR', window.HTMLSelectElement);
	const publishing = control(form, 'When a version changes without a release start', window.HTMLSelectElement);
	expect([landing.value, merging.value, publishing.value]).toEqual(['via-version-pr', 'squash', 'version-pr-merged']);
	change(landing, 'via-direct-commit');
	expect(merging.parentElement?.hasAttribute('hidden')).toBe(true);
	expect(merging.disabled).toBe(true);
	expect([...publishing.options].filter(option => !option.hidden).map(option => option.value)).toEqual([
		'',
		'approved-in-beepboop',
		'version-commit-pushed',
	]);
	await expect(act(form, 'preview')).rejects.toThrow('Choose when to publish');
	change(publishing, 'approved-in-beepboop');
	await act(form, 'preview');
	await act(form, 'apply');
	const written = JSON.parse(world.github.file(repository, '.github/beepboop.json', updateBranch) ?? '{}');
	expect(written.streams.main.prepare.versionLands).toBe('via-direct-commit');
	expect(written.streams.main.prepare.versionPrMerge).toBeUndefined();
	expect(written.streams.main.release.publishWhen).toBe('approved-in-beepboop');
	change(landing, 'via-version-pr');
	expect(merging.disabled).toBe(false);
	expect(merging.value).toBe('squash');
	expect([...publishing.options].find(option => option.value === 'version-pr-merged')?.disabled).toBe(false);
});

test('dashboard review displays Cargo publishing prerequisites for customized choices', async () => {
	const repository = world.github.create('octo/cargo-tool', {
		'Cargo.toml': `\
[package]
name = "cargo-tool"
version = "0.1.0"
license = "MIT"
`,
		'src/lib.rs': '',
		'.github/workflows/publish.yml': `\
on: { push: { tags: ['v*'] } }
jobs:
  publish:
    runs-on: ubuntu-latest
    steps:
      - run: cargo publish
        env:
          CARGO_REGISTRY_TOKEN: \${{ secrets.CARGO_TOKEN }}
`,
	});
	let missingPermissions = false;
	world.network.serve('api.github.com', async request => {
		const path = new URL(request.url).pathname;
		if (path.includes('/actions/secrets/') || path.endsWith('/actions/organization-secrets')) {
			return new Response(null, { status: 404 });
		}
		const response = await world.github.handle(request);
		if (missingPermissions && path.endsWith('/installation') && response.ok) {
			return Response.json({
				...await response.json() as object,
				permissions: { contents: 'write', actions: 'write', workflows: 'write', pull_requests: 'write' },
			});
		}
		return response;
	});
	world.network.serve('crates.io', () => new Response(null, { status: 404 }));
	const form = await open(repository.name);
	change(control(form, 'Release stream name', window.HTMLInputElement), 'custom');
	await act(form, 'preview');
	expect(form.textContent).toContain('crates.io returned 404 for cargo-tool');
	expect(form.textContent).toContain('Publish its first version with a crates.io API token');
	expect(form.textContent).toContain('GitHub Actions secret CARGO_TOKEN is missing');
	missingPermissions = true;
	await act(form, 'preview');
	const appLink = form.querySelector(`.setup-result a[href="https://github.com/apps/${appSlug}"]`);
	expect(appLink?.textContent).toBe('GitHub App');
	expect(form.textContent).toContain('GitHub App installation lacks required permissions');
});
