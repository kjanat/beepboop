import { Clock, Effect } from 'effect';
import { Automation } from '@/automation/service.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { GitHubStatusPageOutage, GitHubStatusPagePolicy } from '@/github/status.ts';
import { fetchGitHubStatusPageOutage } from '@/github/status.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';

export const beepboopGitHubStatusPolicy: GitHubStatusPagePolicy = {
	reliedOnComponents: new Set([
		'Git Operations',
		'API Requests',
		'Webhooks',
		'Pull Requests',
		'Actions',
		'Packages',
		'Pages',
	]),
	outagePage: 'https://github-up.kjanat.dev',
};

export const githubStatusWait = '1 second';

interface Snapshot {
	readonly at: number;
	readonly outage: GitHubStatusPageOutage | undefined;
}

// Worker requests own their I/O. A canceled request may never release a shared
// permit, so share only completed checks and let concurrent cold reads proceed.
const snapshots = new WeakMap<Fetcher, Snapshot>();

export function knownOutage(transport: Fetcher): GitHubStatusPageOutage | undefined {
	return snapshots.get(transport)?.outage;
}

export const refreshOutage: Effect.Effect<void, DomainError, Automation> = Effect.gen(function*() {
	const { dependencies: { transport } } = yield* Automation;
	const clock = yield* Clock.Clock;
	const latest = snapshots.get(transport);
	if (latest && clock.currentTimeMillisUnsafe() - latest.at < 60_000) return;
	const outage = yield* fetchGitHubStatusPageOutage(transport, beepboopGitHubStatusPolicy);
	if (snapshots.get(transport) === latest) snapshots.set(transport, { at: clock.currentTimeMillisUnsafe(), outage });
});

export const githubOutage: Effect.Effect<GitHubStatusPageOutage | undefined, DomainError, Automation> = Effect.flatMap(
	Automation,
	({ dependencies: { transport } }) => refreshOutage.pipe(Effect.map(() => knownOutage(transport))),
);
