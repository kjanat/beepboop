import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { experimental_AstroContainer } from 'astro/container';
import { Schema } from 'effect';
import { decodeSync, mutableStruct } from '@/kernel/schema/structs.ts';

type Component = Parameters<experimental_AstroContainer['renderToString']>[0];
const componentSchema = mutableStruct({
	default: Schema.declare<Component>((value): value is Component => typeof value === 'function'),
});

async function render(name: string, data: unknown) {
	const loaded: unknown = await import(join(import.meta.dir, `../../src/components/${name}.astro`));
	const container = await experimental_AstroContainer.create();
	return container.renderToString(decodeSync(componentSchema, loaded).default, {
		props: { data },
		request: new Request('https://example.test/'),
	});
}

test('pausing preserves subscriptions and links directly to destination settings', async () => {
	const shared = {
		destinations: [{
			id: 'paused',
			name: 'Slack',
			credential: 'url',
			kind: 'slack',
			enabled: false,
			subscribeNew: false,
		}],
		subscriptions: [{ destinationId: 'paused', name: 'widget', registry: 'npm' }],
	};
	const packages = await render('Packages', {
		...shared,
		packages: [{
			name: 'widget',
			registry: 'npm',
			release: { kind: 'unseen' },
			lastCheck: { kind: 'never' },
			publishers: [],
			dependents: [],
			manual: true,
		}],
	});
	expect(packages).toContain('aria-pressed="true"');
	expect(packages).toContain('href="/notifications#destination-paused"');
	const notifications = await render('Notifications', { ...shared, keys: [], secrets: [], notifications: [] });
	expect(notifications).toContain('id="destination-paused"');
	expect(notifications).not.toContain('Recent notifications');
	expect(notifications).toContain('href="/packages"');
});

test('bulk revocation exposes the number of affected logins for confirmation', async () => {
	const security = await render('Security', {
		keys: [],
		cliSessions: [{ id: 'one', createdAt: 1 }, { id: 'two', createdAt: 2 }],
	});
	expect(security).toContain('data-count="2"');
	expect(security).toContain('beepboop auth login');
});

test('an administrator can add and replace credentials before enrolling an authenticator', async () => {
	const secrets = await render('Secrets', {
		keys: [],
		secrets: [{ alias: 'build-token', version: 1, createdAt: 1 }],
		grants: [],
		registryGrants: [],
		deliveries: [],
		repositories: [],
	});
	expect(secrets).toContain('href="/security"');
	expect(secrets).toMatch(/<button(?![^>]*disabled)[^>]*>\s*Add credential/);
	expect(secrets).toMatch(/<button(?![^>]*disabled)[^>]*>\s*Save new value/);
	expect(secrets).toMatch(/<button[^>]*disabled[^>]*>\s*Save registry grant/);
});
