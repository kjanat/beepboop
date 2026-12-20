import { Effect, Schema } from 'effect';
import { decode } from '@/domain/parsing/schema-result.ts';
import { DomainError } from '@/domain/problems/domain-error.ts';
import { makeGitHubClient } from '@/github/execute.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { looseStruct, mutableArray, safeDecode } from '@/kernel/schema/structs.ts';
import { listed } from '@/kernel/text/listing.ts';
import { re2 } from '@/kernel/text/re2.ts';

export interface GitHubStatusPageOutage {
	description: string;
	incidents: { name: string; status: string; url: string }[];
	components: { name: string; status: string }[];
	page: string;
	source: string;
}

export const githubStatusPageOrigin = 'https://www.githubstatus.com';

export interface GitHubStatusPagePolicy {
	readonly reliedOnComponents: ReadonlySet<string>;
	readonly outagePage: string;
}

const githubStatusPageSummary = looseStruct({
	components: mutableArray(looseStruct({ name: Schema.String, status: Schema.String, group: Schema.Boolean })),
	incidents: mutableArray(looseStruct({ name: Schema.String, status: Schema.String, shortlink: Schema.String })),
});

// Keep response bodies and transport details out of the dashboard.
export class GitHubStatusError extends DomainError {
	constructor(message: string, cause?: unknown) {
		super({ problem: { code: 'upstream', service: 'github', retryable: true }, message, cause });
	}
}

export function fetchGitHubStatusPageOutage(
	transport: Fetcher,
	policy: GitHubStatusPagePolicy,
): Effect.Effect<GitHubStatusPageOutage | undefined, DomainError> {
	return Effect.gen(function*() {
		const client = yield* makeGitHubClient(transport, {
			baseUrl: githubStatusPageOrigin,
			headers: { accept: 'application/json' },
		}).pipe(Effect.mapError(error => new GitHubStatusError('The GitHub status check could not start.', error)));
		const response = yield* client.raw('GET /api/v2/summary.json').pipe(
			Effect.mapError(error => {
				const { status } = error;
				if (status === undefined) return new GitHubStatusError('Beepboop could not reach GitHub Status.', error);
				if (status >= 200 && status < 300) return new GitHubStatusError('GitHub Status returned invalid JSON.', error);
				return new GitHubStatusError(`GitHub Status returned HTTP ${status}.`, error);
			}),
		);
		return yield* Effect.fromResult(decode(githubStatusPageSummary, response.data)).pipe(
			Effect.mapError(error => new GitHubStatusError('GitHub Status returned an invalid summary.', error)),
		);
	}).pipe(
		Effect.scoped,
		Effect.timeoutOrElse({
			duration: '3 seconds',
			orElse: () => Effect.fail(new GitHubStatusError('The GitHub status check timed out.')),
		}),
		Effect.map(result => outageFromGitHubStatusPage(result, policy)),
	);
}

const scoped = looseStruct({ components: Schema.optional(mutableArray(looseStruct({ name: Schema.String }))) });

export interface GitHubStatusPageSummary {
	components: readonly { name: string; status: string; group: boolean }[];
	incidents: readonly { name: string; status: string; shortlink: string }[];
}

export function outageFromGitHubStatusPage(
	summary: GitHubStatusPageSummary,
	policy: GitHubStatusPagePolicy,
): GitHubStatusPageOutage | undefined {
	const reliedOn = policy.reliedOnComponents;
	const components = summary.components
		.filter(component => !component.group && component.status !== 'operational' && reliedOn.has(component.name))
		.map(component => ({ name: component.name, status: component.status.replaceAll('_', ' ') }));
	const affecting = summary.incidents.flatMap(incident => {
		if (incident.status === 'resolved' || incident.status === 'postmortem') return [];
		const named = safeDecode(scoped, incident).data?.components?.map(component => component.name) ?? [];
		const relied = named.filter(name => reliedOn.has(name));
		return named.length && !relied.length ? [] : [{ incident, relied }];
	});
	if (!components.length && !affecting.length) return undefined;
	const names = [
		...new Set([...components.map(component => component.name), ...affecting.flatMap(entry => entry.relied)]),
	];
	return {
		description: names.length
			? `GitHub reports problems with ${listed(names)}`
			: 'GitHub reports an incident without naming the services it affects',
		incidents: affecting.map(({ incident }) => ({
			name: incident.name,
			status: incident.status,
			url: incident.shortlink,
		})),
		components,
		page: policy.outagePage,
		source: githubStatusPageOrigin,
	};
}

export function outageLine(outage: GitHubStatusPageOutage): string {
	const parts = [
		...outage.incidents.map(incident => `${incident.name} (${incident.status})`),
		...(outage.components.length
			? [`affected: ${outage.components.map(component => `${component.name} ${component.status}`).join(', ')}`]
			: []),
	];
	return `${outage.description}: ${parts.join('; ')}. ${outage.page} (${outage.source})`.replace(
		re2(/[^\x20-\x7e]/g),
		' ',
	);
}
