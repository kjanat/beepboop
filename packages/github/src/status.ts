import { Effect, Schema } from 'effect';
import { checkGitHub } from 'github-up/browser';
import { DomainError } from '@/domain/problems/domain-error.ts';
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

function statusFailure(message: string, cause?: unknown) {
	return new DomainError({ problem: { code: 'upstream', service: 'github', retryable: true }, message, cause });
}

function transportFailure(message: string, cause: unknown) {
	const reasons = [];
	let current = cause;
	while (current instanceof Error && reasons.length < 5) {
		const code = 'code' in current && typeof current.code === 'string' ? current.code : undefined;
		const reason = current.message || current.name;
		reasons.push(code && !reason.includes(code) ? `${reason} (${code})` : reason);
		current = current.cause;
	}
	if (typeof current === 'string') reasons.push(current);
	const detail = [...new Set(reasons)].join(': ')
		.replace(re2(/(https?:\/\/)(?:[^\s/@]+@)?([^\s?#]+)(?:[?#][^\s]+)?/gi), '$1$2')
		.replace(
			re2(/(?:bearer|basic)\s+\S+|(?:authorization|cookie|secret|token|password)\s*[:=]\s*[^\r\n]+/gi),
			'[REDACTED]',
		);
	const diagnostic = reasons.join(': ') === detail ? cause : new Error(detail);
	return statusFailure(detail ? `${message}: ${detail}` : message, diagnostic);
}

export function fetchGitHubStatusPageOutage(
	transport: Fetcher,
	policy: GitHubStatusPagePolicy,
): Effect.Effect<GitHubStatusPageOutage | undefined, DomainError> {
	return Effect.gen(function*() {
		const result = yield* Effect.tryPromise({
			try: signal => checkGitHub(githubStatusPageOrigin, { fetch: transport, signal }),
			catch: cause => transportFailure('Could not check GitHub Status', cause),
		});
		if (result.kind === 'ok') return outageFromGitHubStatusPage(result.summary, policy);
		const failure = result.failure;
		switch (failure.stage) {
			case 'request':
				return yield* transportFailure('Could not connect to GitHub Status', failure.cause);
			case 'http':
				return yield* statusFailure(`GitHub Status returned HTTP ${failure.status} for its incident summary.`);
			case 'body':
				return yield* transportFailure(
					`Could not read the GitHub Status summary (HTTP ${failure.status})`,
					failure.cause,
				);
			case 'json':
				return yield* statusFailure('GitHub Status returned malformed JSON.', failure.cause);
			case 'summary':
				return yield* statusFailure(`GitHub Status: ${result.reason}.`);
		}
	});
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
			url: typeof incident.shortlink === 'string' ? incident.shortlink : githubStatusPageOrigin,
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
