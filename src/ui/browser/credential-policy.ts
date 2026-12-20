import { Effect } from 'effect';
import { CredentialPolicy } from '@/domain/credential-policy.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import { element, refuse, selectField } from '@/ui/browser/dom.ts';

function toggle(group: HTMLElement, enabled: boolean) {
	group.hidden = !enabled;
	group.toggleAttribute('disabled', !enabled);
}

export const setupRegistryGrant = Effect.fnUntraced(function*(form: HTMLFormElement) {
	const registry = yield* selectField(form, 'ecosystem');
	const resource = yield* selectField(form, 'resource');
	const name = yield* element(form, '[name="resourceName"]', HTMLInputElement);
	const access = yield* selectField(form, 'access');
	const stage = yield* element(access, 'option[value="stage"]', HTMLElement);
	const bootstrap = yield* element(form, '[name="bootstrapOnly"]', HTMLInputElement);
	const fields = yield* element(form, '[data-bootstrap]', HTMLElement);
	const update = () => {
		const npm = registry.value === 'npm';
		for (const option of resource.options) toggle(option, npm || option.value === 'package');
		if (!npm) resource.value = 'package';
		const organization = resource.value === 'organization';
		name.placeholder = organization ? 'team' : resource.value === 'scope' ? '@team' : 'widget';
		toggle(stage, npm && !organization);
		if (stage.hidden && access.value === 'stage') access.value = 'read';
		bootstrap.disabled = access.value !== 'write' || organization;
		if (bootstrap.disabled) bootstrap.checked = false;
		toggle(fields, bootstrap.checked);
		for (const input of fields.querySelectorAll('input')) input.disabled = !bootstrap.checked;
	};
	for (const input of [registry, resource, access, bootstrap]) input.addEventListener('change', update);
	update();
});

export const setupCredentialPolicy = Effect.fnUntraced(function*(form: HTMLFormElement) {
	const edit = yield* element(form, '[name="editPolicy"]', HTMLInputElement);
	const registry = yield* selectField(form, 'ecosystem');
	const access = yield* selectField(form, 'packageAccess');
	const stage = access.querySelector('option[value="stage"]');
	const policyFields = yield* element(form, '[data-policy]', HTMLElement);
	const packageFields = yield* element(form, '[data-registry-policy]', HTMLElement);
	const npmFields = yield* element(form, '[data-npm-policy]', HTMLElement);
	const update = () => {
		const npm = registry.value === 'npm';
		toggle(policyFields, edit.checked);
		toggle(packageFields, !!registry.value);
		toggle(npmFields, npm);
		if (stage instanceof HTMLElement) toggle(stage, npm);
		if (!npm && access.value === 'stage') access.value = '';
	};
	edit.addEventListener('change', update);
	registry.addEventListener('change', update);
	update();
});

function entries(value: string | undefined) {
	return value?.split(',').map(item => item.trim()).filter(Boolean);
}

export function credentialPolicy(data: Record<string, string>) {
	if (!data.editPolicy) return Effect.undefined;
	const parsed = safeDecode(CredentialPolicy, {
		description: data.description,
		expiresAt: data.expiresAt ? Date.parse(`${data.expiresAt}Z`) : undefined,
		allowedIpRanges: entries(data.allowedIpRanges),
		ecosystem: data.ecosystem,
		...(data.ecosystem && { packageAccess: data.packageAccess, packages: entries(data.packages) }),
		...(data.ecosystem === 'npm' && {
			scopes: entries(data.scopes),
			organizationAccess: data.organizationAccess,
			organizations: entries(data.organizations),
		}),
	});
	if (parsed.success) return Effect.succeed(parsed.data);
	const issue = parsed.error.issues[0];
	switch (issue?.path[0]) {
		case 'allowedIpRanges':
			return refuse('Enter IP ranges in CIDR notation, for example 192.0.2.0/24.');
		case 'packages':
			return refuse('Enter exact package names for the selected registry or * for all packages.');
		case 'scopes':
			return refuse('Start each npm scope with @, for example @team.');
		case 'organizations':
			return refuse('Enter organization names without @, for example team.');
		default:
			return refuse(issue?.message ?? 'Check the credential policy.');
	}
}
