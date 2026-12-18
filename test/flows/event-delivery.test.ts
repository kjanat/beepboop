import { expect, spyOn, test } from 'bun:test';
import { durableObjectState } from '@root/test/support/do-storage.ts';
import { jsonFile, widget, widgetConfiguration } from '@root/test/support/repositories.ts';
import type { World } from '@root/test/support/world.ts';
import { eachWorld } from '@root/test/support/world.ts';
import { Effect, Layer } from 'effect';
import { Automation } from '@/automation/service.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { defaultStreamName, parseStreamName } from '@/domain/stream-name.ts';
import { ReleaseEvents } from '@/notifications/adapters/d1/events.ts';
import type { EventDelivery } from '@/notifications/event-delivery.ts';
import { deliverEvent, deliverPending } from '@/notifications/event-delivery.ts';
import { sql } from '@/persistence/d1/database.ts';
import type { Publication } from '@/publication/domain/publication.ts';
import { releaseRecordDecodersV1 } from '@/release/adapters/codecs/release-record-decoders-v1.ts';
import type { AutomationEvent, Execution } from '@/release/domain/execution/types.ts';
import { AutomationCoordinator } from '@/server/durable/automation-coordinator.ts';
import { ScheduledSweep } from '@/server/scheduled/sweep.ts';

let world: World;
eachWorld(created => {
	world = created;
});

const release = {
	id: 'release:tool@2.0.0',
	source: 'octo/tool',
	event: 'release',
	version: '2.0.0',
	release: {
		id: 'tool-release',
		repository: { id: 99, name: 'octo/tool' },
		stream: defaultStreamName,
		commit: 'a'.repeat(40),
		version: '2.0.0',
		artifacts: [],
		publications: [],
	},
} satisfies AutomationEvent;

async function follower(
	operation = 'rebuild',
	filter: { publication?: string; sourceStream?: string; sourceGroup?: string } = {},
) {
	const repository = widget(world.github);
	const configuration = JSON.parse(widgetConfiguration());
	configuration.streams.main.workflows = { rebuild: { file: 'publish.yml' } };
	world.github.push(repository, {
		'.github/beepboop.json': jsonFile({
			...configuration,
			subscriptions: [{
				id: 'follow-tool',
				source: 'octo/tool',
				event: 'release',
				stream: 'main',
				operation,
				...filter,
			}],
		}),
	}, 'Follow tool');
	await world.run(Effect.gen(function*() {
		yield* (yield* Automation).catalog.discover(repository.name, repository.id);
	}));
	const repositories = await world.run(Automation.use(service => service.store.repositories.readable()));
	const enqueued: Execution[] = [];
	let refuse = true;
	const delivery: EventDelivery = {
		events: new ReleaseEvents(sql(world.db), releaseRecordDecodersV1),
		repositories: Effect.succeed(repositories),
		repository: id => Effect.succeed(repositories.find(repository => repository.id === id)),
		packagePublished: () => Effect.die('No package event'),
		openIssue: () => Effect.die('No issue subscription'),
		enqueue: (_, execution) =>
			refuse ? precondition('Coordinator unavailable') : Effect.sync(() => void enqueued.push(execution)),
	};
	return { repository, delivery, enqueued, accept: () => void (refuse = false) };
}

async function deliveryRows() {
	return (await world.db.prepare('SELECT state, error, document FROM subscription_deliveries').all()).results;
}

test('a release event queues one execution for a subscribed repository and retries it until it is enqueued', async () => {
	const { repository, delivery, enqueued, accept } = await follower();
	await world.run(deliverEvent(delivery, release));
	expect(enqueued).toEqual([]);
	expect(await deliveryRows()).toMatchObject([{ state: 'pending', error: 'Delivery awaiting retry' }]);

	accept();
	await world.run(deliverPending(delivery));
	expect(enqueued).toHaveLength(1);
	expect(enqueued[0]).toMatchObject({
		repositoryId: repository.id,
		stream: 'main',
		operation: 'rebuild',
		trigger: { kind: 'subscription', subscriptionId: 'follow-tool', eventId: release.id },
		version: '2.0.0',
		upstreamRelease: release.release,
	});
	expect(await deliveryRows()).toMatchObject([{ state: 'delivered', error: null }]);
	expect(await world.run(delivery.events.event(release.id))).toEqual(release);

	await world.run(deliverEvent(delivery, release));
	expect(enqueued).toHaveLength(1);
});

test('a release event without its upstream identity and a changed event body are refused', async () => {
	const { delivery } = await follower();
	const anonymous = await world.run(Effect.flip(deliverEvent(delivery, { ...release, release: undefined })));
	expect(anonymous.message).toBe('Release event requires its upstream identity');
	await world.run(deliverEvent(delivery, release));
	const changed = await world.run(Effect.flip(deliverEvent(delivery, { ...release, occurredAt: 1 })));
	expect(changed.message).toBe('Event identity changed');
});

test('a delivery for a missing repository stays pending', async () => {
	const { delivery, enqueued, accept } = await follower();
	accept();
	await world.run(deliverEvent({ ...delivery, repository: () => Effect.undefined }, release));
	expect(enqueued).toEqual([]);
	expect(await deliveryRows()).toMatchObject([{ state: 'pending', error: 'Delivery awaiting retry' }]);
});

test('an invalid repository configuration receives no delivery', async () => {
	const { delivery } = await follower('missing');
	await world.run(deliverEvent(delivery, release));
	expect(await deliveryRows()).toEqual([]);
	expect(await world.run(delivery.events.event(release.id))).toEqual(release);
});

test('a subscription to the release operation of its stream delivers a release execution', async () => {
	const { delivery, enqueued, accept } = await follower(releaseOperation);
	accept();
	await world.run(deliverEvent(delivery, release));
	expect(enqueued.map(execution => [execution.stream, execution.operation])).toEqual([
		[defaultStreamName, releaseOperation],
	]);
});

function refPublication(id: string, outcome: 'succeeded' | 'failed' = 'succeeded'): Publication {
	return { id, outcome, manager: 'workflow', name: release.source, version: release.version, required: true };
}

test('a legacy ref filter accepts a canonical publication only from the selected release', async () => {
	const preview = parseStreamName('preview');
	if (preview === undefined) throw new Error('Invalid test stream');
	const { delivery, enqueued, accept } = await follower('rebuild', {
		publication: 'refs:promote',
		sourceStream: preview,
		sourceGroup: 'core',
	});
	accept();
	const canonical = {
		...release,
		release: {
			...release.release,
			stream: preview,
			group: 'core',
			publications: [refPublication('refs:release')],
		},
	};
	const otherRepository = { id: 101, name: 'octo/other' };
	const ignored = [
		{
			...canonical,
			id: 'other-repository',
			source: otherRepository.name,
			release: { ...canonical.release, repository: otherRepository },
		},
		{ ...canonical, id: 'other-stream', release: { ...canonical.release, stream: defaultStreamName } },
		{ ...canonical, id: 'other-group', release: { ...canonical.release, group: 'extras' } },
		{
			...canonical,
			id: 'failed-exact-publication',
			release: {
				...canonical.release,
				publications: [...canonical.release.publications, refPublication('refs:promote', 'failed')],
			},
		},
	];
	for (const event of ignored) await world.run(deliverEvent(delivery, event));
	expect(enqueued).toEqual([]);
	await world.run(deliverEvent(delivery, canonical));
	expect(enqueued.map(execution => execution.upstreamRelease)).toEqual([canonical.release]);
});

test('a legacy ref filter requires the exact publication when the source stream configures a custom promote operation', async () => {
	const preview = parseStreamName('preview');
	if (preview === undefined) throw new Error('Invalid test stream');
	const { delivery, enqueued, accept } = await follower('rebuild', { publication: 'refs:promote' });
	accept();
	const repositories = await world.run(delivery.repositories);
	const [template] = repositories;
	const configuration = template?.configuration;
	const stream = configuration?.streams[defaultStreamName];
	const binding = stream?.workflows.rebuild;
	if (!template || !configuration || !stream || !binding) throw new Error('Missing test workflow configuration');
	const producer = {
		...template,
		...release.release.repository,
		configuration: {
			...configuration,
			streams: { [defaultStreamName]: { ...stream, workflows: { promote: binding } }, [preview]: stream },
			subscriptions: [],
		},
	};
	const withSource = { ...delivery, repositories: Effect.succeed([...repositories, producer]) };
	const canonical = { ...release, release: { ...release.release, publications: [refPublication('refs:release')] } };
	await world.run(deliverEvent(withSource, canonical));
	expect(enqueued).toEqual([]);
	const exact = {
		...release,
		id: 'exact-promote',
		release: { ...release.release, publications: [refPublication('refs:promote')] },
	};
	await world.run(deliverEvent(withSource, exact));
	const otherStream = {
		...canonical,
		id: 'canonical-preview',
		release: { ...canonical.release, stream: preview },
	};
	await world.run(deliverEvent(withSource, otherStream));
	expect(enqueued.map(execution => execution.upstreamRelease)).toEqual([exact.release, otherStream.release]);
});

test('the scheduled sweep delivers an outbox release event before it acknowledges it', async () => {
	const { repository } = await follower();
	const coordinator = world.coordinators.instance(String(repository.id));
	await coordinator.storage.put(`release-event:${release.id}`, release);
	await Effect.runPromise(
		ScheduledSweep.use(sweep => sweep.run).pipe(
			Effect.provide(ScheduledSweep.layer.pipe(Layer.provide(world.application))),
		),
	);
	expect(await coordinator.object.releaseEvents()).toEqual([]);
	expect(await world.run(new ReleaseEvents(sql(world.db), releaseRecordDecodersV1).event(release.id))).toEqual(release);
	expect(await deliveryRows()).toMatchObject([{ state: 'delivered', error: null }]);
});

test('notification hand-offs read only the outbox and matching holds after a large cancellation history', async () => {
	const storage = world.storage();
	for (let batch = 0; batch < 10; batch++) {
		await storage.put(Object.fromEntries(Array.from({ length: 128 }, (_, i) => {
			const owner = String(batch * 128 + i);
			return [`release-stopped:${owner}`, batch < 8 ? [] : [{ owner, events: [`other-${owner}`] }]];
		})));
	}
	const ready = { ...release, id: 'ready' };
	await storage.put({
		'release-stopped:first': [{ owner: 'first', events: [release.id] }],
		'release-stopped:second': [{ owner: 'second', events: [release.id] }],
		[`release-event:${release.id}`]: release,
		'release-event:ready': ready,
	});
	const startups: Promise<unknown>[] = [];
	const coordinator = new AutomationCoordinator(
		durableObjectState('99', storage, startups),
		world.env,
		world.application,
	);
	try {
		await Promise.all(startups);
		storage.operations.length = 0;
		expect(await coordinator.releaseEvents()).toEqual([ready]);
		expect(await coordinator.beginReleaseEventDelivery(release.id)).toBeUndefined();
		expect(await coordinator.beginReleaseEventDelivery(ready.id)).toEqual(ready);
		expect(storage.operations.reduce((total, operation) => total + operation.keys, 0)).toBeLessThan(32);
		expect((await storage.list({ prefix: 'release-stopped:' })).size).toBe(258);
		expect(await storage.get(`release-event-held:${release.id}`)).toEqual(['first', 'second']);
	} finally {
		await AutomationCoordinator.dispose(coordinator);
	}
});

test('a full outbox page of held notifications does not hide a later event', async () => {
	const { object, storage, startupFinished } = world.coordinators.instance('99');
	await startupFinished();
	const held = Array.from({ length: 100 }, (_, i) => `held-${i}`);
	await storage.put(Object.fromEntries(held.map(id => [`release-event:${id}`, { ...release, id }])));
	await storage.put(Object.fromEntries(held.map(id => [`release-event-held:${id}`, ['owner']])));
	await storage.put(`release-event:${release.id}`, release);
	expect(await object.releaseEvents()).toEqual([release]);
});

test('a release stopped after listing cannot reach subscriptions until recovery', async () => {
	const { repository } = await follower();
	const { object, storage } = world.coordinators.instance(String(repository.id));
	const key = `release-event-held:${release.id}`;
	await storage.put(`release-event:${release.id}`, release);
	const list = object.releaseEvents.bind(object);
	spyOn(object, 'releaseEvents').mockImplementationOnce(async () => {
		const batch = await list();
		await storage.put(key, ['cancelled']);
		return batch;
	});
	const sweep = () =>
		Effect.runPromise(
			ScheduledSweep.use(service => service.run).pipe(
				Effect.provide(ScheduledSweep.layer.pipe(Layer.provide(world.application))),
			),
		);
	await sweep();
	expect(await deliveryRows()).toEqual([]);
	expect(await storage.get(`release-event:${release.id}`)).toEqual(release);
	await storage.delete(key);
	await sweep();
	expect(await deliveryRows()).toMatchObject([{ state: 'delivered', error: null }]);
	expect(await list()).toEqual([]);
});

test('a pending issue delivery reads back with its issue', async () => {
	const events = new ReleaseEvents(sql(world.db), releaseRecordDecodersV1);
	const issue = {
		id: 'issue-delivery',
		eventId: release.id,
		repositoryId: 7,
		issue: { title: 'Tool 2.0.0', body: 'Released' },
	};
	await world.run(events.queue(release, [issue]));
	expect(await world.run(events.pending())).toEqual([issue]);
});
