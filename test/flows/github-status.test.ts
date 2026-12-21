import { expect, test } from 'bun:test';
import type { GitHubStatusPageSummary } from '@/github/status.ts';
import { outageFromGitHubStatusPage, outageLine } from '@/github/status.ts';
import { beepboopGitHubStatusPolicy } from '@/server/github-status.ts';

const component = (name: string, status = 'operational') => ({ name, status, group: false });
const incident = (name: string, status: string, ...services: string[]) => ({
	name,
	status,
	shortlink: 'https://stspg.io/1',
	...(services.length ? { components: services.map(name => component(name)) } : {}),
});
const check = (summary: GitHubStatusPageSummary) => outageFromGitHubStatusPage(summary, beepboopGitHubStatusPolicy);

test('unrelated outages and resolved incidents raise no warning', () => {
	const components = [component('Actions'), component('Copilot'), component('Codespaces', 'major_outage')];
	const incidents = [
		incident('Models', 'monitoring', 'Copilot', 'Copilot AI Model Providers'),
		incident('Old', 'resolved', 'Actions'),
	];
	expect(check({ components, incidents })).toBeUndefined();
});

test('a warning names only the services Beepboop relies on', () => {
	const components = [component('Actions', 'partial_outage'), component('Copilot', 'major_outage')];
	const incidents = [
		incident('Delayed webhooks', 'investigating', 'Webhooks', 'Copilot'),
		incident('Copilot models', 'investigating', 'Copilot'),
	];
	const outage = check({ components, incidents });
	expect(outage?.components).toEqual([{ name: 'Actions', status: 'partial outage' }]);
	expect(outage?.incidents.map(item => item.name)).toEqual(['Delayed webhooks']);
	expect(outage && outageLine(outage)).toBe(
		'GitHub reports problems with Actions and Webhooks: Delayed webhooks (investigating); affected: Actions partial outage. https://github-up.kjanat.dev (https://www.githubstatus.com)',
	);
});

test('an incident without named services still warns', () => {
	const outage = check({ components: [], incidents: [incident('Investigating reports', 'investigating')] });
	expect(outage?.description).toBe('GitHub reports an incident without naming the services it affects');
});
