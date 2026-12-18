import { expect, test } from '@playwright/test';

test('the retry opens a keyboard-accessible menu and writes only after choosing delivery', async ({ page }) => {
	const changes: unknown[] = [];
	const head = 'a'.repeat(40);
	await page.route('**/recovery-fixture', route => route.fulfill({
		contentType: 'text/html',
		body: `\
<!doctype html><title>Recovery fixture</title>
<button data-recovery-setup="setup" aria-haspopup="dialog">Enable manual runs</button>
<dialog id="setup" aria-label="Enable manual runs">
<form data-action="recovery-setup"><input type="hidden" name="id" value="failed">
<input type="hidden" name="head"><p data-recovery-target></p><div data-recovery-options hidden>
<button value="direct">Commit to default branch</button><button value="pull-request">Open PR and request auto-merge</button></div>
<p data-recovery-result hidden><a></a></p><button type="button" data-recovery-close>Close</button></form>
</dialog><script type="module" src="/app.js"></script>`,
	}));
	await page.route('**/api/executions/recovery-setup/preview', route => route.fulfill({
		json: { branch: 'master', file: '.github/workflows/release.yml', head, ready: false },
	}));
	await page.route('**/api/executions/recovery-setup/apply', route => {
		changes.push(route.request().postDataJSON());
		return route.fulfill({
			json: { url: 'https://github.com/example/repo/pull/1', delivery: 'pull-request', autoMerge: true },
		});
	});
	await page.setViewportSize({ width: 390, height: 840 });
	await page.goto('/recovery-fixture');
	const retry = page.getByRole('button', { name: 'Enable manual runs' });
	const dialog = page.getByRole('dialog', { name: 'Enable manual runs' });
	await retry.focus();
	await retry.press('Enter');
	await expect(dialog.getByRole('button', { name: 'Commit to default branch' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	expect(changes).toEqual([]);
	await retry.click();
	await dialog.getByRole('button', { name: 'Open PR and request auto-merge' }).click();
	await expect(dialog.getByRole('link', { name: 'View PR · auto-merge enabled' })).toBeVisible();
	expect(changes).toEqual([{ id: 'failed', head, delivery: 'pull-request' }]);
});

test('the release tag conflict requires a choice and only moving tags sends the reviewed snapshot', async ({ page }) => {
	const requests: unknown[] = [];
	const message = 'v2.0.1 points to 123456789abc. The release commit is 5392671d1e5a.';
	const problem = {
		tagConflict: {
			tags: [{ name: 'v2.0.1', commit: `123456789abc${'b'.repeat(28)}` }],
			repository: 'example/repo',
			distribution: false,
			commit: `5392671d1e5a${'a'.repeat(28)}`,
		},
		code: 'conflict',
		kind: 'release-tag',
		actual: 'reviewed-tag-snapshot',
		expected: '5392671d1e5a',
	};
	await page.route('**/conflict-fixture*', route => route.fulfill({
		contentType: 'text/html',
		body: `\
<!doctype html><title>Release conflict</title>
<div style="height:120vh"></div>
<details><summary>Release</summary><details><summary>Stage</summary>
<article class="execution-card" id="failed">
<form data-action="recover"><input type="hidden" name="id" value="failed">
<input type="hidden" name="recovery" value="redispatch"><button>Run latest workflow</button></form>
</article></details></details><div style="height:120vh"></div>
<script type="module" src="/app.js"></script>`,
	}));
	await page.route('**/api/executions/recover', route => {
		const request = route.request().postDataJSON();
		requests.push(request);
		if (request.recovery === 'redispatch') return route.fulfill({ status: 409, json: { error: message, problem } });
		return route.fulfill({
			json: {
				id: 'failed',
				repositoryId: 1,
				repository: 'example/repo',
				stream: 'main',
				operation: 'release',
				state: 'ready',
				sourceSha: '5'.repeat(40),
				updatedAt: 1,
				publications: [],
				requiredPublications: 0,
			},
		});
	});
	await page.setViewportSize({ width: 390, height: 840 });
	await page.goto('/conflict-fixture?execution=failed#failed');
	await expect(page.locator('#failed')).toBeFocused();
	await expect(page.locator('#failed')).toBeInViewport();
	await page.goto('/conflict-fixture?repository=example%2Frepo');
	await page.getByText('Release', { exact: true }).click();
	await page.getByText('Stage', { exact: true }).click();
	const release = page.getByRole('button', { name: 'Run latest workflow' });
	const dialog = page.getByRole('dialog', { name: 'Where should v2.0.1 point?' });
	const initial = { id: 'failed', recovery: 'redispatch' };
	await release.press('Enter');
	await expect(dialog.locator('.tag-comparison > div').first().getByRole('link')).toHaveText([
		'v2.0.1',
		'123456789abc',
	]);
	for (
		const [label, path] of [
			['v2.0.1', 'tree/refs/tags/v2.0.1'],
			['123456789abc', `commit/123456789abc${'b'.repeat(28)}`],
			['5392671d1e5a', `commit/5392671d1e5a${'a'.repeat(28)}`],
		] as const
	) {
		const link = dialog.getByRole('link', { name: label });
		await expect(link).toHaveAttribute('href', `https://github.com/example/repo/${path}`);
		await expect(link).toHaveAttribute('target', '_blank');
	}
	await expect(dialog).toContainText('Both options run the latest workflow');
	await expect(dialog).toContainText('A failed build leaves them unchanged.');
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(release).toBeFocused();
	await release.click();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(release).toBeFocused();
	expect(requests).toEqual([initial, initial]);
	for (
		const [label, expected] of [
			['Leave v2.0.1 at 123456789abc', { id: 'failed', recovery: 'redispatch-anyway' }],
			['Move v2.0.1 to 5392671d1e5a', { id: 'failed', recovery: 'redispatch-retag', tagSnapshot: problem.actual }],
		] as const
	) {
		await release.click();
		const reload = page.waitForEvent('load');
		await dialog.getByRole('button', { name: label }).click();
		await reload;
		await expect(page).toHaveURL(/conflict-fixture\?repository=example%2Frepo&execution=failed#failed$/);
		await expect(page.locator('#failed')).toBeFocused();
		await expect(page.locator('#failed')).toBeInViewport();
		expect(requests.slice(-2)).toEqual([initial, expected]);
	}
});
