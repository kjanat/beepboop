import { expect, test } from '@playwright/test';

test('filtering by name is immediate and only applying submits the selected repository', async ({ page }) => {
	await page.goto('/repository-picker');
	const filter = page.locator('form').first();
	const picker = filter.getByRole('combobox', { name: 'Repository' });
	await filter.evaluate(form => form.addEventListener('change', () => {
		form.setAttribute('data-changes', String(Number(form.getAttribute('data-changes')) + 1));
	}));
	await picker.fill('CHECK');
	await expect(filter.getByRole('option')).toHaveText('octo/shellcheck');
	await picker.press('Enter');
	await expect(picker).toHaveValue('octo/shellcheck');
	await expect(page).toHaveURL(/\/repository-picker$/);
	await picker.fill('missing');
	await expect(filter.getByRole('status')).toHaveText('No matching repositories');
	await picker.press('Escape');
	await expect(picker).toHaveValue('octo/shellcheck');
	await picker.fill('beep');
	await picker.press('Tab');
	await expect(filter).toHaveAttribute('data-changes', '1');
	await filter.getByRole('button', { name: 'Apply' }).click();
	await expect(page).toHaveURL(/repository=octo%2Fshellcheck$/);
});

test('Prepare loads repository IDs only after a choice is committed', async ({ page }) => {
	await page.route('**/releases?*', route => route.fulfill({ body: 'Selected repository' }));
	await page.goto('/repository-picker');
	const picker = page.locator('.selection').getByRole('combobox', { name: 'Repository' });
	await expect(picker).toHaveValue('octo/beepboop');
	await picker.fill('actionlint');
	await expect(page).toHaveURL(/\/repository-picker$/);
	await page.getByRole('option', { name: 'octo/actionlint' }).click();
	await expect(page).toHaveURL(/\/releases\?repository=1$/);
});

test('a required picker keeps its validation error until the repository is committed', async ({ page }) => {
	await page.goto('/repository-picker');
	const form = page.locator('#required-picker');
	const picker = form.getByRole('combobox', { name: 'Repository' });
	await expect(picker).toHaveAttribute('role', 'combobox');
	await picker.evaluate(input => input.setAttribute('aria-describedby', 'repository-help'));
	const select = form.locator('select');
	await select.evaluate(element => element.addEventListener('change', () => {
		element.setAttribute('data-committed', 'true');
	}));
	await form.getByRole('button', { name: 'Continue' }).click();
	await expect(picker).toHaveAttribute('aria-invalid', 'true');
	await expect(picker).toHaveAttribute('aria-describedby', /^repository-help /);
	await picker.fill('action');
	await expect(select).toHaveValue('');
	await expect(picker).toHaveAttribute('aria-invalid', 'true');
	await expect(picker).toHaveAttribute('aria-describedby', /^repository-help /);
	await picker.press('ArrowDown');
	await picker.press('Enter');
	await expect(picker).toHaveValue('octo/actionlint');
	await expect(picker).not.toHaveAttribute('aria-invalid');
	await expect(picker).toHaveAttribute('aria-describedby', 'repository-help');
	await expect(select).toHaveValue('1');
	await expect(select).toHaveAttribute('data-committed', 'true');
});

test.describe('native release form', () => {
	test.use({ javaScriptEnabled: false });
	test('applying a repository without JavaScript loads its release preview', async ({ page }) => {
		await page.goto('/releases');
		await expect(page.getByRole('heading', { name: 'Next version for octo/gadget / main' })).toBeVisible();
		const picker = page.getByRole('combobox', { name: 'Repository' });
		const [id] = await picker.selectOption({ label: 'octo/widget' });
		await page.getByRole('button', { name: 'Apply stream' }).click();
		await expect(page).toHaveURL(`/releases?repository=${id}&stream=main`);
		await expect(page.getByRole('heading', { name: 'Next version for octo/widget / main' })).toBeVisible();
	});
});
