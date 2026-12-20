import { afterAll, beforeEach, expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { experimental_AstroContainer } from 'astro/container';
import { Schema } from 'effect';
import type { HTMLButtonElement, HTMLFormElement, HTMLInputElement } from 'happy-dom';
import { Window } from 'happy-dom';
import { decodeSync, mutableStruct } from '@/kernel/schema/structs.ts';

type Component = Parameters<experimental_AstroContainer['renderToString']>[0];
const loaded: unknown = await import(join(import.meta.dir, '../../src/components/Secrets.astro'));
const component = mutableStruct({
	default: Schema.declare<Component>((value): value is Component => typeof value === 'function'),
});
const alias = 'team:ci_key';
const generation = 'c0a55c07-3843-43ed-90d9-09cb9878f853';
const revision = { expectedVersion: 2, expectedGeneration: generation };
const scope = { alias, ownerId: 7, repository: 'owner/*', repositoryId: null, delivery: 'runtime' };
const policy = {
	description: 'Publish widgets',
	expiresAt: Date.UTC(2031, 0, 7, 16, 20),
	allowedIpRanges: ['192.0.2.0/24', '2001:db8::/32'],
	ecosystem: 'npm',
	packageAccess: 'stage',
	packages: ['widget', '@example/tools'],
	scopes: ['@team'],
	organizationAccess: 'read',
	organizations: ['example', 'team'],
};
const html = await (await experimental_AstroContainer.create()).renderToString(decodeSync(component, loaded).default, {
	props: {
		data: {
			keys: [{}],
			repositories: [],
			secrets: [
				{ alias, version: 2, generation, createdAt: 1 },
				{ alias: 'registry', version: 3, generation, createdAt: 1, policy },
			],
			grants: [{ ...scope, id: 'owner-grant' }, { ...scope, alias: 'registry', id: 'prior-owner-grant' }],
			registryGrants: [{
				id: 'registry-grant',
				ownerId: 7,
				repositoryId: 42,
				repository: 'owner/tools',
				registry: { ecosystem: 'npm', access: 'write', scope: '@team' },
				workflow: 'publish.yml',
				ref: 'refs/heads/main',
				environment: 'production',
				bootstrapOnly: { stream: 'stable', operation: 'publish' },
				delivery: 'runtime',
			}],
			deliveries: [],
		},
	},
});
const window = new Window({ url: 'https://beepboop.test/secrets' });
const globals = [
	'document',
	'window',
	'history',
	'navigator',
	'Element',
	'HTMLElement',
	'HTMLFormElement',
	'HTMLInputElement',
	'HTMLSelectElement',
	'HTMLTextAreaElement',
	'HTMLButtonElement',
	'HTMLTableElement',
	'HTMLTableSectionElement',
	'HTMLDetailsElement',
	'FormData',
	'Event',
] as const;
const descriptors = new Map<string, PropertyDescriptor | undefined>();
for (const key of globals) {
	descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
	Object.defineProperty(globalThis, key, { configurable: true, value: window[key] });
}
const reloads: string[] = [];
descriptors.set('location', Object.getOwnPropertyDescriptor(globalThis, 'location'));
Object.defineProperty(globalThis, 'location', {
	configurable: true,
	value: {
		origin: window.location.origin,
		pathname: window.location.pathname,
		search: window.location.search,
		reload: () => reloads.push('reload'),
	},
});
const repositories = JSON.stringify([{
	id: 7,
	name: 'owner/widget',
	workflows: [{ stream: 'main', operation: 'release', file: 'release.yml', ref: 'refs/tags/v*', credentials: [] }],
}]);
window.document.body.innerHTML = `\
<form data-action="grant-save">
\t<select name="repositoryId"><option value="7" selected>owner/widget</option></select>
\t<select name="workflow"><option value="0" selected>main / release</option></select>
\t<input name="alias" value="">
\t<input name="expectedVersion" value="4">
\t<select name="delivery"><option value="runtime">Runtime</option><option value="repository" selected>Repository</option></select>
\t<input name="secretName" value="NPM_TOKEN">
\t<input name="environment" value="">
\t<button value="save">Save</button>
</form>${html}`;
const grantForm = window.document.querySelector('form');
if (!(grantForm instanceof window.HTMLFormElement)) throw new Error('Expected the grant form');
grantForm.dataset.repositories = repositories;
const legacy: HTMLFormElement = grantForm;
const requests: { path: string; body: unknown }[] = [];
spyOn(globalThis, 'fetch').mockImplementation(
	Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
		requests.push({ path: String(input), body: JSON.parse(String(init?.body)) });
		if (input === '/api/credentials/replace') return Response.json({ version: 4 });
		if (input === '/api/credentials/rename') return Response.json({ renamed: true });
		const result = input === '/api/grants/revoke' ? { revoked: true } : { granted: true };
		return Response.json(result);
	}, { preconnect: fetch.preconnect }),
);
// Bun evaluates a module once per process, and the query makes app.ts bind to this file's document.
await import(`${new URL('../../src/ui/browser/app.ts', import.meta.url).pathname}?grant-form`);

afterAll(async () => {
	await window.happyDOM.close();
	for (const [key, descriptor] of descriptors) {
		if (descriptor) Object.defineProperty(globalThis, key, descriptor);
		else Reflect.deleteProperty(globalThis, key);
	}
});
beforeEach(() => {
	requests.length = 0;
	reloads.length = 0;
	for (const form of window.document.forms) form.reset();
});

function input(name: string, form: HTMLFormElement = legacy): HTMLInputElement {
	const found = form.elements.namedItem(name);
	if (!(found instanceof window.HTMLInputElement)) throw new Error(`Expected input ${name}`);
	return found;
}
function select(form: HTMLFormElement, name: string, value: string) {
	const field = form.elements.namedItem(name);
	if (!(field instanceof window.HTMLSelectElement)) throw new Error(`Expected select ${name}`);
	field.value = value;
	field.dispatchEvent(new window.Event('change'));
}
async function waitFor(settled: () => boolean) {
	for (let attempt = 0; attempt < 200 && !settled(); attempt++) await Bun.sleep(1);
}
async function submitted(settled: () => boolean, form: HTMLFormElement = legacy) {
	const button = form.querySelector('button');
	if (!(button instanceof window.HTMLButtonElement)) throw new Error('Expected the save button');
	const save: HTMLButtonElement = button;
	form.requestSubmit(save);
	await waitFor(settled);
}

test('the grant form refuses a selection without a credential alias before calling the server', async () => {
	input('alias').value = '';
	await submitted(() => legacy.querySelector('.form-feedback')?.textContent !== undefined);
	expect(legacy.querySelector('.form-feedback')?.textContent).toBe(
		'Choose a credential, workflow and access method.',
	);
	expect(requests).toEqual([]);
});

test('the grant form sends the decoded selection of the chosen workflow', async () => {
	input('alias').value = 'npm-token';
	await submitted(() => reloads.length > 0);
	expect(requests).toEqual([{
		path: '/api/credentials/grant',
		body: {
			expectedVersion: 4,
			selection: {
				stream: 'main',
				operation: 'release',
				workflow: 'release.yml',
				ref: 'refs/tags/v*',
				alias: 'npm-token',
				delivery: 'repository',
				secretName: 'NPM_TOKEN',
				repositoryId: 7,
			},
		},
	}]);
	expect(reloads).toEqual(['reload']);
});

function actionForm(action: string, parent = '.secret-card') {
	const form = window.document.querySelector(`${parent} form[data-action="${action}"]`);
	if (!(form instanceof window.HTMLFormElement)) throw new Error(`Missing ${action} form`);
	return form;
}

test('a runtime grant works for every repository under an owner without release setup', async () => {
	expect(window.document.querySelector('.secret-card form[data-action="grant-save"]')).toBeNull();
	const form = actionForm('grant-workflow');
	input('repository', form).value = 'owner/*';
	await submitted(() => reloads.length > 0, form);
	expect(requests).toEqual([{
		path: '/api/credentials/grant/workflow',
		body: { ...revision, target: { alias, repository: 'owner/*' } },
	}]);
	expect(reloads).toEqual(['reload']);
});

test('a runtime grant carries the chosen workflow, tag filter and environment', async () => {
	const form = actionForm('grant-workflow');
	const target = { repository: 'owner/tools', workflow: 'ci.yml', ref: 'refs/tags/v*', environment: 'production' };
	for (const [name, value] of Object.entries(target)) input(name, form).value = value;
	await submitted(() => reloads.length > 0, form);
	expect(requests).toEqual([{
		path: '/api/credentials/grant/workflow',
		body: { ...revision, target: { alias, ...target } },
	}]);
});

test('a wildcard grant lists its scope and revokes by grant ID', async () => {
	const revoke = actionForm('grant-revoke');
	const row = revoke.closest('.grant-row');
	for (const label of ['owner/*', 'Any workflow', 'Any branch or tag', 'Any environment']) {
		expect(row?.textContent).toContain(label);
	}
	await submitted(() => reloads.length > 0, revoke);
	expect(requests).toEqual([{ path: '/api/grants/revoke', body: { grantId: 'owner-grant' } }]);
	expect(reloads).toEqual(['reload']);
});

test('a GitHub secret grant requires one repository and sends the selected environment', async () => {
	const form = actionForm('grant-copy');
	input('repository', form).value = 'owner/*';
	input('secretName', form).value = 'CI_TOKEN';
	await submitted(() => !!form.querySelector('.form-feedback')?.textContent, form);
	expect(form.querySelector('.form-feedback')?.textContent).toContain('one repository');
	expect(requests).toEqual([]);
	input('repository', form).value = 'owner/tools';
	select(form, 'delivery', 'environment');
	expect(input('environment', form).required).toBe(true);
	input('environment', form).value = 'production';
	await submitted(() => reloads.length > 0, form);
	select(form, 'delivery', 'repository');
	expect(input('environment', form).disabled).toBe(true);
	await submitted(() => reloads.length === 2, form);
	const path = '/api/credentials/grant/workflow';
	const target = { alias, repository: 'owner/tools', secretName: 'CI_TOKEN' };
	expect(requests).toEqual([
		{ path, body: { ...revision, target: { ...target, delivery: 'environment', environment: 'production' } } },
		{ path, body: { ...revision, target: { ...target, delivery: 'repository' } } },
	]);
});

test('adding a registry credential records a UTC expiration, package and independent organization permissions', async () => {
	const form = actionForm('secret-save', 'article:first-of-type');
	input('alias', form).value = 'publishing';
	input('value', form).value = 'sample';
	input('editPolicy', form).click();
	select(form, 'ecosystem', 'npm');
	input('description', form).value = policy.description;
	input('expiresAt', form).value = '2031-01-07T16:20';
	input('allowedIpRanges', form).value = 'invalid';
	await submitted(() => !!form.querySelector('.form-feedback')?.textContent, form);
	expect(form.querySelector('.form-feedback')?.textContent).toContain('CIDR');
	expect(requests).toEqual([]);
	input('allowedIpRanges', form).value = policy.allowedIpRanges.join(', ');
	select(form, 'packageAccess', 'stage');
	input('packages', form).value = 'widget, @example/tools';
	input('scopes', form).value = '@team';
	select(form, 'organizationAccess', 'read');
	input('organizations', form).value = 'example, team';
	await submitted(() => reloads.length > 0, form);
	expect(requests).toEqual([{
		path: '/api/credentials/replace',
		body: { alias: 'publishing', value: 'sample', policy, expectedVersion: null },
	}]);
});

const registryCard = '.secret-card:last-of-type';
test('registry credentials show their policy and direct users to permission grants', () => {
	const card = window.document.querySelector(registryCard);
	const metadata = card?.querySelector('.metadata-grid')?.textContent;
	for (const entry of [
		'Publish widgets',
		'2031-01-07 16:20 UTC',
		'192.0.2.0/24',
		'@example/tools',
		'@team',
		'example, team',
	]) {
		expect(metadata).toContain(entry);
	}
	expect(card?.querySelector('form[data-action="grant-copy"]')).toBeNull();
	expect(card?.querySelector('form[data-action="grant-workflow"]')).toBeNull();
	expect(card?.querySelector('a[href="#registry-grants"]')).toBeTruthy();
	expect(card?.querySelector('.grant-row')?.textContent).toContain('does not match the current registry policy');
});

test('renaming a reused credential submits its reviewed version and generation', async () => {
	const form = actionForm('secret-rename', registryCard);
	input('newAlias', form).value = 'publishing';
	await submitted(() => reloads.length > 0, form);
	expect(requests).toEqual([{
		path: '/api/credentials/rename',
		body: { alias: 'registry', newAlias: 'publishing', expectedVersion: 3, expectedGeneration: generation },
	}]);
	expect(reloads).toEqual(['reload']);
});

test('a registry grant lists the exact bootstrap scope and revokes separately from alias grants', async () => {
	const revoke = actionForm('grant-revoke', '#registry-grants');
	const row = revoke.closest('.grant-row');
	for (const text of [
		'owner/tools',
		'npm write',
		'@team',
		'publish.yml',
		'refs/heads/main',
		'production',
		'Bootstrap only on stable / publish',
	]) {
		expect(row?.textContent).toContain(text);
	}
	await submitted(() => reloads.length > 0, revoke);
	expect(requests).toEqual([{ path: '/api/grants/revoke', body: { grantId: 'registry-grant' } }]);
});

test('npm scope grants require an exact repository and carry optional workflow filters without an alias', async () => {
	const form = actionForm('grant-registry', '#registry-grants');
	select(form, 'resource', 'scope');
	select(form, 'access', 'stage');
	input('resourceName', form).value = '@team';
	input('repository', form).value = 'owner/*';
	await submitted(() => !!form.querySelector('.form-feedback')?.textContent, form);
	expect(form.querySelector('.form-feedback')?.textContent).toContain('one repository');
	expect(requests).toEqual([]);
	const target = { repository: 'owner/tools', workflow: 'ci.yml', ref: 'refs/tags/v*', environment: 'production' };
	for (const [name, value] of Object.entries(target)) input(name, form).value = value;
	await submitted(() => reloads.length > 0, form);
	expect(requests).toEqual([{
		path: '/api/credentials/grant/registry',
		body: { target: { ...target, registry: { ecosystem: 'npm', access: 'stage', scope: '@team' } } },
	}]);
});

test('all-package registry access requires bootstrap write permission for a stream and operation', async () => {
	const form = actionForm('grant-registry', '#registry-grants');
	const repository = 'owner/tools';
	input('repository', form).value = repository;
	select(form, 'ecosystem', 'cargo');
	input('resourceName', form).value = '*';
	select(form, 'access', 'write');
	await submitted(() => !!form.querySelector('.form-feedback')?.textContent?.includes('bootstrap'), form);
	expect(form.querySelector('.form-feedback')?.textContent).toContain('bootstrap');
	expect(requests).toEqual([]);
	input('bootstrapOnly', form).click();
	input('stream', form).value = 'main';
	input('operation', form).value = 'release';
	await submitted(() => reloads.length > 0, form);
	const registry = { ecosystem: 'cargo', access: 'write', package: '*' };
	const bootstrapOnly = { stream: 'main', operation: 'release' };
	expect(requests).toEqual([{
		path: '/api/credentials/grant/registry',
		body: { target: { repository, registry, bootstrapOnly } },
	}]);
});

test('rotation keeps the policy by default and replaces it only when requested', async () => {
	const form = actionForm('secret-save', registryCard);
	async function replace(value: string) {
		input('value', form).value = value;
		await submitted(() => !!form.querySelector('[data-overwrite]'), form);
		const confirm = form.querySelector('[data-overwrite] button.danger');
		if (!(confirm instanceof window.HTMLButtonElement)) {
			throw new Error(`Missing overwrite confirmation. ${form.querySelector('.form-feedback')?.textContent}`);
		}
		const count = reloads.length;
		confirm.click();
		await waitFor(() => reloads.length > count);
	}
	await replace('replacement');
	input('editPolicy', form).click();
	select(form, 'ecosystem', 'cargo');
	select(form, 'packageAccess', 'write');
	input('packages', form).value = '*';
	await replace('new-policy');
	const path = '/api/credentials/replace';
	const { description, expiresAt, allowedIpRanges } = policy;
	const updated = {
		description,
		expiresAt,
		allowedIpRanges,
		ecosystem: 'cargo',
		packageAccess: 'write',
		packages: ['*'],
	};
	expect(requests).toEqual([
		{ path, body: { alias: 'registry', value: 'replacement', expectedVersion: 3, expectedGeneration: generation } },
		{
			path,
			body: {
				alias: 'registry',
				value: 'new-policy',
				expectedVersion: 3,
				expectedGeneration: generation,
				policy: updated,
			},
		},
	]);
});
