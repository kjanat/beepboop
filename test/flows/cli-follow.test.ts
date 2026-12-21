import { expect, spyOn, test } from 'bun:test';
import { createCaptureOutput } from '@kjanat/dreamcli/testkit';
import { Duration, Effect } from 'effect';
import { TestClock } from 'effect/testing';
import { Client } from '@/cli/client/api.ts';
import { followRelease } from '@/cli/render/follow.ts';
import { routes } from '@/contract/routes.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';

const target = { repositoryId: 1, repository: 'octo/widget', stream: defaultStreamName, version: '1.0.1' };
const running = {
	...target,
	id: 'release-1',
	operation: 'release',
	state: 'running',
	sourceSha: 'a'.repeat(40),
	approvedBy: 'start',
	updatedAt: 1,
	publications: [],
	requiredPackageIds: ['pkg:npm/widget'],
	requiredPublications: 1,
};

async function follow(rows: readonly unknown[], minutes: number, bumped = false) {
	const [out, captured] = createCaptureOutput();
	const exit = spyOn(out, 'setExitCode');
	const client = await Effect.runPromise(Client.at('https://beepboop.test'));
	const pauses = spyOn(client, 'pause').mockImplementation(() => TestClock.adjust(Duration.minutes(minutes)));
	spyOn(client, 'call').mockImplementation(route =>
		Effect.succeed(route.path === routes.executionsProgress.path ? { jobs: [], packages: [] } : rows)
	);
	await Effect.runPromise(
		followRelease(client, out, {
			...target,
			execution: { id: executionIdentifier.make(bumped ? 'prepare-1' : running.id), sourceSha: running.sourceSha },
			bumped,
		}).pipe(Effect.provide(TestClock.layer())),
	);
	expect(exit).toHaveBeenCalledWith(1);
	return { pauses, captured };
}

test.each([
	{ state: 'not started', rows: [], minutes: 15, polls: 4 },
	{ state: 'publishing', rows: [running], minutes: 30, polls: 2 },
])('follow stops after 60 minutes while $state', async ({ rows, minutes, polls }) => {
	const { pauses, captured } = await follow(rows, minutes);
	expect(pauses).toHaveBeenCalledWith(5_000);
	expect(pauses).toHaveBeenCalledTimes(polls);
	expect(captured.stderr.join('')).toContain(
		'Stopped following 1.0.1 after 60 minutes. The release goes on in Beepboop. Follow it with beepboop executions list --repository octo/widget.',
	);
	expect(captured.activity.at(-1)).toMatchObject({ type: 'spinner:fail' });
	if (rows.length) {
		const updates = captured.activity.flatMap(event => event.type === 'spinner:update' ? [event.text] : []);
		expect(updates.join('\n')).toContain('Published 0/1');
	}
});

test('follow reports a publication failure that happened before its first poll', async () => {
	const prepared = {
		...running,
		id: 'prepare-1',
		operation: 'prepare',
		state: 'succeeded',
		preparationResult: {
			kind: 'via-direct-commit',
			head: running.sourceSha,
			url: `https://github.com/octo/widget/commit/${running.sourceSha}`,
		},
	};
	const failed = { ...running, state: 'failed', reason: 'GitHub refused to dispatch publish.yml' };
	const wrongSource = { ...running, id: 'unrelated', sourceSha: 'b'.repeat(40) };
	const { pauses, captured } = await follow([wrongSource, failed, prepared], 1, true);
	expect(pauses).toHaveBeenCalledTimes(1);
	expect(captured.stderr.join('')).toContain(failed.reason);
	expect(captured.stdout.join('')).toContain('execution=release-1');
});
