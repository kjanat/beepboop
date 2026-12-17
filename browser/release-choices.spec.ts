import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { ApprovalReadiness } from '@/domain/approval-readiness.ts';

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

const release = { id: 'release', sourceSha: 'a'.repeat(40) };
const running = { message: 'Waiting for check Deploy Site / publish', runId: 123 };

async function approval(page: Page, mode: 'automatic' | 'manual', readiness: ApprovalReadiness | 'unavailable') {
	const automatic = mode === 'automatic';
	await page.route('**/approval-fixture', route => route.fulfill({
		contentType: 'text/html',
		body: `<!doctype html>
<form data-action="publish" data-repository="example/repo" data-repository-id="1" data-stream="main" ${automatic ? 'data-automatic="true"' : ''}>
<input type="hidden" name="id" value="${release.id}">
<input type="hidden" name="sourceSha" value="${release.sourceSha}">
<input type="hidden" name="force" value="false">
<input type="hidden" name="queue" value="false" disabled>
<ul class="approval-status" aria-live="polite"></ul>
<button disabled ${automatic ? 'hidden' : ''}>Publish 1.1.0</button></form>
<script type="module" src="/app.js"></script>`,
	}));
	await page.route(
		'**/api/executions/approval-readiness',
		route =>
			route.fulfill(
				readiness === 'unavailable' ? { status: 503, json: { error: 'Unavailable' } } : { json: readiness },
			),
	);
	await page.goto('/approval-fixture');
}

async function publish(page: Page, name: string | RegExp) {
	await page.route('**/api/executions/publish', route => route.abort());
	const [request] = await Promise.all([
		page.waitForRequest('**/api/executions/publish'),
		page.getByRole('button', { name, exact: true }).click(),
	]);
	return request.postDataJSON();
}

test('an automatic release links to a running check without offering to force publication', async ({ page }) => {
	await approval(page, 'automatic', { pending: [running], failed: [], blocked: [] });
	const status = page.locator('.approval-status');
	await expect(status).toContainText(running.message);
	await expect(status.getByRole('link')).toHaveAttribute('href', 'https://github.com/example/repo/actions/runs/123');
	await expect(page.getByRole('button')).toHaveCount(0);
	await expect(page.locator('[name=force]')).toHaveValue('false');
});

test('an automatic release still needs no action when checks pass', async ({ page }) => {
	await approval(page, 'automatic', { pending: [], failed: [], blocked: [] });
	await expect(page.locator('.approval-status')).toContainText(/checks passed/i);
	await expect(page.getByRole('button')).toHaveCount(0);
	await expect(page.locator('[name=force]')).toHaveValue('false');
});

test('publishing manually while a check runs queues the release without forcing it', async ({ page }) => {
	await approval(page, 'manual', { pending: [running], failed: [], blocked: [] });
	expect(await publish(page, 'Publish when checks pass')).toEqual({ ...release, force: false, queue: true });
});

test('publishing manually after checks pass publishes immediately', async ({ page }) => {
	await approval(page, 'manual', { pending: [], failed: [], blocked: [] });
	expect(await publish(page, 'Publish 1.1.0')).toEqual({ ...release, force: false });
});

for (const mode of ['automatic', 'manual'] as const) {
	test(`${mode} releases offer an explicit override for a failed check`, async ({ page }) => {
		const failed = { message: 'Check test failed', runId: 456 };
		await approval(page, mode, { pending: [], failed: [failed], blocked: [] });
		await expect(page.locator('.approval-status')).toContainText(failed.message);
		expect(await publish(page, /despite these problems/)).toEqual({ ...release, force: true });
	});
}

test('a hard blocker prevents publishing or forcing the release', async ({ page }) => {
	const blocker = 'widget (package.json) lacks license';
	await approval(page, 'manual', { pending: [], failed: [], blocked: [blocker] });
	await expect(page.locator('.approval-status')).toContainText(blocker);
	await expect(page.getByRole('button')).toHaveCount(0);
	await expect(page.locator('[name=force]')).toHaveValue('false');
});

test('readiness outage offers a recheck without changing approval to force', async ({ page }) => {
	await approval(page, 'manual', 'unavailable');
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

test('a per-check toggle updates the stream policy and never submits publication', async ({ page }) => {
	await approval(page, 'automatic', { pending: [{ ...running, checkName: 'publish' }], failed: [], blocked: [] });
	let skipped = false;
	const calls: unknown[] = [];
	let publishRequests = 0;
	await page.route('**/api/executions/publish', route => {
		publishRequests++;
		return route.abort();
	});
	const response = () => ({
		stream: 'main',
		commit: release.sourceSha,
		gates: [{
			gate: { kind: 'check', name: 'publish' },
			state: 'waiting',
			fact: 'running',
			...(skipped ? { skipped: { at: 1, actor: { kind: 'admin', subject: 'tester' } } } : {}),
		}],
	});
	await page.route('**/api/repositories/gates', route => route.fulfill({ json: response() }));
	for (const operation of ['skip', 'restore']) {
		await page.route(`**/api/repositories/gates/${operation}`, route => {
			calls.push([operation, route.request().postDataJSON()]);
			skipped = operation === 'skip';
			return route.fulfill({ json: response() });
		});
	}
	await page.reload();
	const target = { repositoryId: 1, stream: 'main', gate: { kind: 'check', name: 'publish' } };
	await page.getByRole('button', { name: 'Skip gate for check publish on main' }).click();
	await page.getByRole('button', { name: 'Restore gate for check publish on main' }).click();
	await expect(page.getByRole('button', { name: 'Skip gate for check publish on main' })).toBeVisible();
	expect(calls).toEqual([['skip', target], ['restore', target]]);
	expect(publishRequests).toBe(0);
});
