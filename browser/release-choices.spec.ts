import type { Page } from '@playwright/test';
import { expect, test } from '@playwright/test';
import type { ApprovalCheck, ApprovalReadiness } from '@/domain/approval-readiness.ts';

test('a stream change disables the previous release and a revised plan requires review', async ({ page }) => {
	const source = 'a'.repeat(40);
	const next = 'b'.repeat(40);
	let submitted = false;
	await page.route('**/choice-fixture', route => route.fulfill({
		contentType: 'text/html',
		body: `\
<!doctype html>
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
		body: `\
<!doctype html>
<form data-action="publish" data-repository="example/repo" data-repository-id="1" data-stream="main" ${
	automatic ? 'data-automatic="true"' : ''
}>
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

test('a dispatch during page load removes obsolete approval controls', async ({ page }) => {
	await approval(page, 'automatic', {
		stale: true,
		pending: [],
		failed: [],
		blocked: ['This release is not waiting for you to publish it'],
	});
	await expect(page.locator('form[data-action="publish"]')).toHaveCount(0);
});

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
		body: `\
<!doctype html>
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
		body: `\
<!doctype html>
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
		body: `\
<!doctype html>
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

async function releaseChecks(page: Page, card: 'live' | 'historical', checks: ApprovalCheck[]) {
	if (card === 'live') return approval(page, 'automatic', { pending: checks, failed: [], blocked: [] });
	const rows = checks.map(({ checkName, checkSource, runId }) => {
		const source = checkSource ? `data-check-source="${checkSource}"` : '';
		return `\
<li data-release-check="${checkName}" ${source}>
<a href="https://github.com/example/repo/actions/runs/${runId}">Deploy Site / ${checkName}</a></li>`;
	});
	await page.route('**/history-fixture', route => route.fulfill({
		contentType: 'text/html',
		body: `\
<!doctype html>
<details data-release-check-history open><summary>Checks this release waited for</summary>
<form data-repository-id="1" data-stream="main"><ul class="approval-status">${rows.join('')}</ul></form>
</details><script type="module" src="/app.js"></script>`,
	}));
	await page.goto('/history-fixture');
}

const commit = 'b'.repeat(40);
const checkSource = 'workflow:42';
const skipped = { at: 1, actor: { kind: 'admin', subject: 'tester' } };
const checkGate = (name: string, checkSource?: string) => ({
	gate: { kind: 'check', name },
	state: 'waiting',
	fact: 'running',
	checkSource,
});

for (const card of ['live', 'historical'] as const) {
	test(`${card} check links stay visible but only matching sources get controls`, async ({ page }) => {
		const gates = [
			{ ...checkGate('publish', 'workflow:99'), skipped },
			{ ...checkGate('ambiguous'), skipped },
			{ ...checkGate('absent'), state: 'absent', fact: 'absent', skipped },
			checkGate('legacy', checkSource),
			checkGate('test', checkSource),
		];
		await page.route('**/api/repositories/gates', route => route.fulfill({ json: { stream: 'main', commit, gates } }));
		const checks = ['publish', 'ambiguous', 'absent', 'legacy', 'removed', 'test'].map((checkName, index) => ({
			checkName,
			message: `Waiting for check Deploy Site / ${checkName}`,
			runId: 123 + index,
			...(checkName === 'legacy' ? {} : { checkSource }),
		}));
		await releaseChecks(page, card, checks);
		await expect(page.getByRole('button', { name: 'Skip gate for check test on main' })).toBeVisible();
		await expect(page.getByRole('link')).toHaveCount(checks.length);
		await expect(page.getByRole('link', { name: /Deploy Site \/ publish/ })).toHaveAttribute(
			'href',
			'https://github.com/example/repo/actions/runs/123',
		);
		await expect(page.getByRole('button')).toHaveCount(1);
	});

	test(`${card} check toggles send the current gate commit and source without publishing`, async ({ page }) => {
		let skip = false;
		const calls: unknown[] = [];
		let publishRequests = 0;
		await page.route('**/api/executions/publish', route => {
			publishRequests++;
			return route.abort();
		});
		const response = () => ({
			stream: 'main',
			commit,
			gates: [{ ...checkGate('publish', checkSource), ...(skip ? { skipped } : {}) }],
		});
		await page.route('**/api/repositories/gates', route => route.fulfill({ json: response() }));
		for (const operation of ['skip', 'restore']) {
			await page.route(`**/api/repositories/gates/${operation}`, route => {
				calls.push([operation, route.request().postDataJSON()]);
				skip = operation === 'skip';
				return route.fulfill({ json: response() });
			});
		}
		await releaseChecks(page, card, [{ ...running, checkName: 'publish', checkSource }]);
		const target = {
			repositoryId: 1,
			stream: 'main',
			gate: { kind: 'check', name: 'publish' },
			expectedCheck: { commit, source: checkSource },
		};
		await page.getByRole('button', { name: 'Skip gate for check publish on main' }).click();
		await page.getByRole('button', { name: 'Restore gate for check publish on main' }).click();
		await expect(page.getByRole('button', { name: 'Skip gate for check publish on main' })).toBeVisible();
		expect(calls).toEqual([['skip', target], ['restore', target]]);
		expect(publishRequests).toBe(0);
	});
}

test('Finish cancellation after a reload confirms the stop without sending Retry', async ({ page }) => {
	const requests: unknown[] = [];
	await page.route('**/unfinished-stop', route => route.fulfill({
		contentType: 'text/html',
		body: `\
<!doctype html>${
	requests.length ? '<p>Cancelled</p>' : `\

<p>Could not identify the publication targets of GitHub runs 9321.</p>
<form data-action="cancel"><input type="hidden" name="id" value="publish">
<input type="hidden" name="scope" value="finish"><button>Finish cancellation</button></form>`
}
<script type="module" src="/app.js"></script>`,
	}));
	await page.route('**/api/executions/*', route => {
		requests.push([new URL(route.request().url()).pathname, route.request().postDataJSON()]);
		return route.fulfill({
			json: {
				id: 'publish',
				repositoryId: 1,
				repository: 'example/repo',
				stream: 'main',
				operation: 'release',
				state: 'cancelled',
				sourceSha: 'a'.repeat(40),
				updatedAt: 2,
				publications: [],
				requiredPublications: 0,
			},
		});
	});
	await page.goto('/unfinished-stop');
	await page.reload();
	await expect(page.getByText(/GitHub runs 9321/)).toBeVisible();
	await page.getByRole('button', { name: 'Finish cancellation' }).click();
	await expect(page.getByText('Cancelled', { exact: true })).toBeVisible();
	expect(requests).toEqual([['/api/executions/cancel', { id: 'publish', scope: 'finish' }]]);
});
