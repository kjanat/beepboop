import { expect, test } from '@playwright/test';

test('the retry opens a keyboard-accessible menu and writes only after choosing delivery', async ({ page }) => {
	const changes: unknown[] = [];
	const head = 'a'.repeat(40);
	await page.route('**/recovery-fixture', route => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html><title>Recovery fixture</title>
<button data-recovery-setup="setup" aria-haspopup="dialog">Release with the current workflow</button>
<dialog id="setup" aria-label="Enable retry">
<form data-action="recovery-setup"><input type="hidden" name="id" value="failed">
<input type="hidden" name="head"><p data-recovery-target></p><div data-recovery-options hidden>
<button value="direct">Commit directly</button><button value="pull-request">Open PR with auto-merge</button></div>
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
	const retry = page.getByRole('button', { name: 'Release with the current workflow' });
	const dialog = page.getByRole('dialog', { name: 'Enable retry' });
	await retry.focus();
	await retry.press('Enter');
	await expect(dialog.getByRole('button', { name: 'Commit directly' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(dialog).toBeHidden();
	expect(changes).toEqual([]);
	await retry.click();
	await dialog.getByRole('button', { name: 'Open PR with auto-merge' }).click();
	await expect(dialog.getByRole('link', { name: 'View PR · auto-merge enabled' })).toBeVisible();
	expect(changes).toEqual([{ id: 'failed', head, delivery: 'pull-request' }]);
});

test('the release tag conflict requires a choice and only moving tags sends the reviewed snapshot', async ({ page }) => {
	const requests: unknown[] = [];
	const message = 'v2.0.1 points to 123456789abc. The release commit is 5392671d1e5a.';
	const problem = { code: 'conflict', kind: 'release-tag', actual: 'reviewed-tag-snapshot', expected: '5392671d1e5a' };
	await page.route('**/conflict-fixture*', route => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html><title>Release conflict</title>
<div style="height:120vh"></div>
<details><summary>Release</summary><details><summary>Stage</summary>
<article class="execution-card" id="failed">
<form data-action="recover"><input type="hidden" name="id" value="failed">
<input type="hidden" name="recovery" value="redispatch"><button>Release with the current workflow</button></form>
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
	await page.goto('/conflict-fixture?repository=example%2Frepo');
	await page.getByText('Release', { exact: true }).click();
	await page.getByText('Stage', { exact: true }).click();
	const release = page.getByRole('button', { name: 'Release with the current workflow' });
	const dialog = page.getByRole('dialog', { name: 'Version tag conflict' });
	const initial = { id: 'failed', recovery: 'redispatch' };
	await release.press('Enter');
	await expect(dialog).toContainText(message);
	await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(release).toBeFocused();
	await release.click();
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(release).toBeFocused();
	expect(requests).toEqual([initial, initial]);
	for (
		const [label, expected] of [
			['Run and keep tags', { id: 'failed', recovery: 'redispatch-anyway' }],
			['Run and move listed tags', { id: 'failed', recovery: 'redispatch-retag', tagSnapshot: problem.actual }],
		] as const
	) {
		await release.click();
		const reload = page.waitForEvent('load');
		await dialog.getByRole('button', { name: label }).click();
		await reload;
		await expect(page).toHaveURL(/conflict-fixture\?repository=example%2Frepo#failed$/);
		await expect(page.locator('#failed')).toBeFocused();
		await expect(page.locator('#failed')).toBeInViewport();
		expect(requests.slice(-2)).toEqual([initial, expected]);
	}
});
