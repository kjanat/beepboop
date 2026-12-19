import { call, cliTransport, discoveredWidget } from '@root/test/support/client.ts';
import { filesAt } from '@root/test/support/github.ts';
import { adminSubject, World } from '@root/test/support/world.ts';
import { experimental_AstroContainer } from 'astro/container';
import { Effect, Semaphore } from 'effect';
import { routes } from '@/contract/routes.ts';
import Section from '@/pages/[section].astro';

// A World owns the server's global fetch and Worker bindings until disposal.
const renderLock = Semaphore.makeUnsafe(1);

export function renderReleases(request: Request): Promise<Response> {
	return Effect.runPromise(Semaphore.withPermit(renderLock, Effect.promise(() => preview(request))));
}

async function preview(request: Request) {
	const world = await World.create();
	try {
		const token = await world.cliSession();
		const widget = await discoveredWidget(world, token);
		const gadget = world.github.create('octo/gadget', filesAt(widget, world.github.head(widget)));
		await call(routes.repositoriesDiscover, { repository: gadget.name }, cliTransport(world, token));
		const container = await experimental_AstroContainer.create();
		return await container.renderToResponse(Section, {
			request,
			params: { section: 'releases' },
			locals: { actor: adminSubject },
		});
	} finally {
		await world.dispose();
	}
}
