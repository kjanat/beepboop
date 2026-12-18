import { expect, test } from 'bun:test';
import type { Grant } from '@/domain/credential-grants.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { secretsPage } from '@/server/views/secrets.ts';

test('the secrets view shows the first copy state of each grant for the active secret version', () => {
	const grant: Grant = {
		id: 'grant-1',
		alias: 'npm-token',
		repositoryId: 42,
		repository: 'octo/widget',
		operation: 'release',
		workflow: 'release.yml',
		ref: 'refs/heads/master',
		delivery: 'repository',
		secretName: 'NPM_TOKEN',
	};
	const page = secretsPage({
		section: 'secrets',
		keys: [],
		secrets: [{ alias: 'npm-token', version: 2, createdAt: 1 }],
		grants: [grant, { ...grant, id: 'grant-2' }],
		deliveries: [
			{ grantId: 'grant-1', version: 1, state: 'failed', updatedAt: 1 },
			{ grantId: 'grant-1', version: 2, state: 'succeeded', updatedAt: 3 },
			{ grantId: 'grant-1', version: 2, state: 'failed', updatedAt: 2 },
		],
		repositories: [],
	});
	expect(page.secrets.map(secret => secret.grants.map(entry => [entry.id, entry.copy]))).toEqual([[
		['grant-1', 'succeeded'],
		['grant-2', undefined],
	]]);
	expect(page.versions).toBe('{"npm-token":2}');
});

test('the secrets view identifies the packages covered by temporary publishing access', () => {
	const page = secretsPage({
		section: 'secrets',
		keys: [],
		secrets: [{ alias: 'starter', version: 1, createdAt: 1 }],
		grants: [{
			id: 'grant-1',
			alias: 'starter',
			repositoryId: 42,
			repository: 'octo/widget',
			operation: 'release',
			workflow: 'release.yml',
			ref: 'refs/heads/master',
			delivery: 'runtime',
			bootstrap: { manager: 'cargo', stream: defaultStreamName, packages: ['pkg:cargo/foo', 'pkg:cargo/bar'] },
		}],
		deliveries: [],
		repositories: [],
	});
	const secret = page.secrets[0];
	expect(secret?.synchronized).toBe(false);
	expect(secret?.grants[0]?.runtimeHint).toContain(
		'cargo bootstrap only on main. First publication of pkg:cargo/foo, pkg:cargo/bar',
	);
});
