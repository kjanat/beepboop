import { expect, test } from '@playwright/test';

test('a stream change disables the previous release and a revised plan requires review', async ({ page }) => {
	const source = 'a'.repeat(40);
	const next = 'b'.repeat(40);
	let submitted = false;
	await page.route('**/choice-fixture', route => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html>
<form class="selection"><select name="stream"><option selected>main</option><option>nightly</option></select><button>Apply stream</button></form>
<form data-action="release-prepare" data-source-sha="${source}" data-repository="example/repo">
<input type="hidden" name="repositoryId" value="1"><input type="hidden" name="stream" value="main">
<select name="versionMode"><option value="patch" data-version="1.0.1">Patch</option></select>
<button>Start release for main</button></form><script type="module" src="/app.js"></script>`,
	}));
	await page.route(
		'**/api/releases/plan',
		route =>
			route.fulfill({
				json: {
					sourceSha: next,
					planId: 'plan',
					version: '2.2.3',
					edits: [],
					requiresPreparation: false,
					starts: true,
				},
			}),
	);
	await page.route('**/api/releases/prepare', route => {
		submitted = true;
		return route.abort();
	});
	await page.goto('/choice-fixture');
	const stream = page.getByRole('combobox').first();
	await stream.selectOption('nightly');
	await expect(page.locator('[data-action="release-prepare"]')).toHaveJSProperty('inert', true);
	await stream.selectOption('main');
	await page.getByRole('button', { name: 'Start release for main' }).click();
	const dialog = page.getByRole('dialog', { name: 'The release plan changed' });
	await expect(dialog).toContainText('Version changed from 1.0.1 to 2.2.3');
	await expect(dialog.getByRole('link').last()).toHaveAttribute(
		'href',
		`https://github.com/example/repo/commit/${next}`,
	);
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByText(/Release cancelled/)).toBeVisible();
	expect(submitted).toBe(false);
});

test('readiness outage offers a recheck without changing approval to force', async ({ page }) => {
	await page.route('**/approval-fixture', route =>
		route.fulfill({
			contentType: 'text/html',
			body:
				`<!doctype html><form data-action="publish"><input type="hidden" name="id" value="failed"><input type="hidden" name="force" value="false"><ul class="approval-status"></ul><button disabled>Publish</button></form><script type="module" src="/app.js"></script>`,
		}));
	await page.route(
		'**/api/executions/approval-readiness',
		route => route.fulfill({ status: 503, json: { error: 'Unavailable' } }),
	);
	await page.goto('/approval-fixture');
	await expect(page.getByRole('button', { name: 'Recheck signature and release checks' })).toBeVisible();
	await expect(page.getByRole('button', { name: /publish/i })).toHaveCount(0);
	await expect(page.locator('[name=force]')).toHaveValue('false');
});

test('choose a PR commit without typing a SHA, then land on its run with the heading visible', async ({ page }) => {
	const head = 'a'.repeat(40);
	const merged = 'b'.repeat(40);
	const starts: unknown[] = [];
	await page.setViewportSize({ width: 320, height: 680 });
	await page.route('**/release-options', route => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html>
<form data-action="start-set"><input type="hidden" name="preparationId" value="prep">
<button>Choose release commit</button></form><script type="module" src="/app.js"></script>`,
	}));
	await page.route(
		'**/api/releases/set-targets',
		route => route.fulfill({ json: { repository: 'example/repo', number: 5, head, merged } }),
	);
	await page.route('**/api/releases/start-set', route => {
		starts.push(route.request().postDataJSON());
		return route.fulfill({
			json: [{
				id: 'build',
				repositoryId: 1,
				repository: 'example/repo',
				stream: 'main',
				operation: 'build',
				state: 'ready',
				sourceSha: head,
				updatedAt: 1,
				publications: [],
				requiredPublications: 0,
			}],
		});
	});
	await page.route('**/executions?*', route => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html>
<div style="height:120vh"></div><details class="stage-detail"><summary>Build run</summary>
<article class="execution-card" id="build">Ready</article></details><div style="height:120vh"></div>
<script type="module" src="/app.js"></script>`,
	}));
	await page.goto('/release-options');
	const choose = page.getByRole('button', { name: 'Choose release commit' });
	await choose.click();
	const dialog = page.getByRole('dialog');
	await expect(dialog.getByRole('link')).toHaveCount(2);
	await expect(dialog.getByRole('button', { name: /Release merge commit/ })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(choose).toBeFocused();
	expect(starts).toEqual([]);
	await choose.press('Enter');
	await dialog.getByRole('button', { name: /Release PR commit/ }).click();
	await expect(page).toHaveURL(/executions\?execution=build#build$/);
	await expect(page.locator('#build')).toBeFocused();
	await expect(page.locator('summary')).toBeInViewport();
	expect(starts).toEqual([{ preparationId: 'prep', sourceSha: head }]);
});

test('cancel release confirms the scope while cancel run still targets one execution', async ({ page }) => {
	const requests: unknown[] = [];
	await page.route('**/cancel-fixture', route => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html>
<form data-action="cancel" data-target="example/repo / main version 1.0.0">
<input type="hidden" name="id" value="publish"><input type="hidden" name="scope" value="release">
<button>Cancel release</button></form>
<form data-action="cancel"><input type="hidden" name="id" value="build"><button>Cancel run</button></form>
<script type="module" src="/app.js"></script>`,
	}));
	await page.route('**/api/executions/cancel', route => {
		const request = route.request().postDataJSON();
		requests.push(request);
		return route.fulfill({
			json: {
				id: request.id,
				repositoryId: 1,
				repository: 'example/repo',
				stream: 'main',
				operation: 'release',
				state: 'cancelled',
				sourceSha: 'a'.repeat(40),
				updatedAt: 1,
				publications: [],
				requiredPublications: 0,
			},
		});
	});
	await page.goto('/cancel-fixture');
	const cancel = page.getByRole('button', { name: 'Cancel release' });
	await cancel.click();
	const dialog = page.getByRole('dialog', { name: 'Cancel release for example/repo / main version 1.0.0?' });
	await expect(dialog).toContainText('Already published packages will stay public.');
	await dialog.getByRole('button', { name: 'Keep release' }).click();
	await expect(cancel).toBeFocused();
	expect(requests).toEqual([]);
	await cancel.press('Enter');
	const refreshed = page.waitForEvent('load');
	await dialog.getByRole('button', { name: 'Cancel release' }).click();
	await refreshed;
	expect(requests).toEqual([{ id: 'publish', scope: 'release' }]);
	await page.getByRole('button', { name: 'Cancel run' }).click();
	await expect.poll(() => requests).toEqual([{ id: 'publish', scope: 'release' }, { id: 'build' }]);
});
