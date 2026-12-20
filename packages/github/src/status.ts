import { Effect, Schema } from 'effect';
import { DomainError } from '@/domain/problems/domain-error.ts';
import { githubUserAgent } from '@/github/origins.ts';
import { responseJson, scopedResponse } from '@/kernel/http/body.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { looseStruct, mutableArray, safeDecode, schemaIssues } from '@/kernel/schema/structs.ts';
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

const SUMMARY_TIMEOUT_SECONDS = 3; // please figure it the fuck out from here.
const summaryUrl = `${githubStatusPageOrigin}/api/v2/summary.json`;

// The message is safe for the dashboard. Diagnostic details stay in the server logs.
function statusFailure(message: string, cause?: unknown) {
	return new DomainError({ problem: { code: 'upstream', service: 'github', retryable: true }, message, cause });
}

function invalidSummary(summary: unknown, error: Schema.SchemaError) {
	const path = schemaIssues(error)[0]?.path ?? [];
	let value: unknown = summary;
	for (const key of path) {
		value = typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
	}
	const field = path.length ? path.map(String).join('.') : 'the summary';
	const received = value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value;
	return statusFailure(
		value === undefined
			? `GitHub Status omitted ${field} from its summary.`
			: `GitHub Status returned an unexpected ${received} for ${field}.`,
		error,
	);
}

export function fetchGitHubStatusPageOutage(
	transport: Fetcher,
	policy: GitHubStatusPagePolicy,
): Effect.Effect<GitHubStatusPageOutage | undefined, DomainError> {
	return Effect.gen(function*() {
		// Octokit's raw request drops the original connection and response read errors.
		const response = yield* scopedResponse(Effect.tryPromise({
			try: signal => transport(summaryUrl, {
				signal,
				headers: { accept: 'application/json', 'user-agent': githubUserAgent },
			}),
			catch: cause => statusFailure('The connection to www.githubstatus.com failed before a response arrived.', cause),
		}));
		if (!response.ok) {
			return yield* statusFailure(`GitHub Status returned HTTP ${response.status} for its incident summary.`);
		}
		const value = yield* responseJson(response).pipe(
			Effect.mapError(({ cause }) =>
				statusFailure(
					cause instanceof SyntaxError
						? `GitHub Status returned HTTP ${response.status}, but its summary could not be parsed as JSON.`
						: `The connection closed while reading the GitHub Status summary (HTTP ${response.status}).`,
					cause,
				)
			),
		);
		const summary = safeDecode(githubStatusPageSummary, value);
		if (!summary.success) return yield* invalidSummary(value, summary.error);
		return outageFromGitHubStatusPage(summary.data, policy);
	}).pipe(
		Effect.scoped,
		Effect.timeoutOrElse({
			duration: summaryTimeout,
			orElse: () =>
				Effect.fail(statusFailure(`GitHub Status did not return its incident summary within ${summaryTimeout}.`)),
		}),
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
