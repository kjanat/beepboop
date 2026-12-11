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
