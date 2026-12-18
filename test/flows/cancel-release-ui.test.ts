import { expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { call } from '@root/test/support/client.ts';
import { defined } from '@root/test/support/defined.ts';
import { executionIdOf } from '@root/test/support/execution-ids.ts';
import { releaseSet } from '@root/test/support/release-sets.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld, origin } from '@root/test/support/world.ts';
import { experimental_AstroContainer } from 'astro/container';
import { Schema } from 'effect';
import { Window } from 'happy-dom';
import { routes } from '@/contract/routes.ts';
import { decodeSync, mutableStruct } from '@/kernel/schema/structs.ts';
import { cancelledBy } from '@/release/domain/execution/transitions.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

let world: World;
eachWorld(created => {
	world = created;
});

test('one Cancel release button covers the entire monorepo while runs keep their own controls', async () => {
	world.runReleaseWorkflows();
	const { repository, preparation, stored, workflowId, transport, idle } = await releaseSet(world);
	const prepared = defined(await world.coordinator(repository).execution(preparation.id));
	const build = await stored('build');
	const publish = await stored('release');
	const loaded: unknown = await import(join(import.meta.dir, '../../src/components/Executions.astro'));
	const container = await experimental_AstroContainer.create();
	type Component = Parameters<typeof container.renderToString>[0];
	const component = mutableStruct({
		default: Schema.declare<Component>((value): value is Component => typeof value === 'function'),
	});
	const page = new Window();
	const render = async (readable: Execution[]) => {
		page.document.body.innerHTML = await container.renderToString(decodeSync(component, loaded).default, {
			props: { data: { section: 'executions', executions: { readable, unreadable: [] }, repositories: [] } },
			request: new Request(`${origin}/executions`),
		});
	};
	await render([prepared]);
	expect(page.document.querySelector('[name="scope"][value="release"]')?.closest('article')?.id).toBe(prepared.id);
	await render([prepared, build, publish]);
	const forms = [...page.document.querySelectorAll('form[data-action="cancel"]')];
	const sets = forms.filter(form => form.querySelector('[name="scope"][value="release"]'));
	expect(sets).toHaveLength(1);
	expect(sets[0]?.getAttribute('data-target')).toContain('all package groups');
	expect(sets[0]?.querySelector('[name="id"]')?.getAttribute('value')).toBe(build.id);
	expect(forms.filter(form => !form.querySelector('[name="scope"]'))).toHaveLength(2);
	const actor = { kind: 'admin' as const, subject: '42' };
	await render([
		{ ...prepared, releaseCancelledBy: actor },
		...[build, publish].map(run => ({ ...cancelledBy(run, actor), releaseCancelledBy: actor })),
	]);
	expect(page.document.querySelector('form[data-action="cancel"]')).toBeNull();
	expect(page.document.querySelector('[name="recovery"][value="reconcile"]')).toBeNull();
	expect(page.document.querySelectorAll('[name="recovery"][value="retry"]')).toHaveLength(3);
	expect(page.document.body.textContent).toContain('Retry allows new runs for this release');
	await world.wait(1000);
	await idle();
	const handle = await world.releaseWorkflow.get(workflowId);
	spyOn(handle, 'terminate').mockRejectedValueOnce(new Error('Workflow unavailable'));
	spyOn(world.releaseWorkflow, 'get').mockResolvedValueOnce(handle);
	await expect(call(routes.executionsCancel, { id: build.id, scope: 'release' }, transport)).rejects.toThrow(
		'could not confirm',
	);
	const reload = async () =>
		render([
			defined(await world.coordinator(repository).execution(preparation.id)),
			await stored('build'),
			await stored('release'),
		]);
	await reload();
	const finish = defined(page.document.querySelector('form[data-action="cancel"]'));
	expect(finish.textContent).toContain('Finish cancellation');
	expect(finish.querySelector('[name="scope"]')?.getAttribute('value')).toBe('finish');
	expect(page.document.querySelector('[name="recovery"][value="retry"]')).toBeNull();
	expect(page.document.body.textContent).toContain('Needs attention');
	expect(page.document.body.textContent).toContain(preparation.id);
	const id = defined(finish.querySelector('[name="id"]')?.getAttribute('value'));
	expect([preparation.id, build.id, publish.id]).toContain(executionIdOf(id));
	const confirmed = await call(routes.executionsCancel, { id: executionIdOf(id), scope: 'finish' }, transport);
	expect(confirmed.stopProgress).toBeUndefined();
	await reload();
	expect(page.document.body.textContent).not.toContain('Finish cancellation');
	expect(page.document.querySelectorAll('[name="recovery"][value="retry"]')).toHaveLength(3);
	expect(world.releaseWorkflow.instances.get(workflowId)?.status).toBe('terminated');
	await page.happyDOM.close();
});
