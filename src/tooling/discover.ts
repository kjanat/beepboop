import { Effect } from 'effect';
import { buildSnapshot } from '@/discovery/snapshot/builder.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { validRepository } from '@/domain/repository-name.ts';
import { snapshotSource } from '@/github/contents.ts';
import type { GitHubRead } from '@/github/transport.ts';
import { githubRequests, restBlob, restEndpoint } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { capture, refuse } from '@/tooling/runtime.ts';

export const discoverGitHub = Effect.fn('discoverGitHub')(function*(
	target: string,
	env: Readonly<Record<string, string | undefined>>,
	transport: Fetcher,
) {
	const at = target.indexOf('@');
	const name = at < 0 ? target : target.slice(0, at);
	const revision = at < 0 ? undefined : target.slice(at + 1) || undefined;
	if (!validRepository(name)) return yield* refuse('Expected owner/repository[@ref]');
	const host = env.GH_HOST?.toLowerCase() || 'github.com';
	if (!re2(/^[a-z0-9][a-z0-9.-]*(?::\d+)?$/).test(host)) return yield* refuse('Invalid GH_HOST');
	const cloud = host === 'github.com' || host.endsWith('.ghe.com');
	const configured = cloud
		? env.GH_TOKEN || env.GITHUB_TOKEN
		: env.GH_ENTERPRISE_TOKEN || env.GITHUB_ENTERPRISE_TOKEN;
	const token = configured || (yield* capture(['gh', 'auth', 'token', '--hostname', host])).trim();
	// Git and raw content helpers target github.com. Enterprise reads must all use its REST API.
	const baseUrl = cloud ? `https://api.${host}` : `https://${host}/api/v3`;
	const api = host === 'github.com'
		? githubRequests(transport)
		: { endpoint: restEndpoint(transport, baseUrl), rawBlob: restBlob(transport, baseUrl) };
	const source = yield* snapshotSource(api, { name, revision }, token);
	const snapshot = yield* buildSnapshot({
		...source,
		read: path =>
			source.read(path).pipe(
				Effect.filterOrFail(text => text !== null, () => precondition(`Could not read ${path} at ${source.sha}`)),
			),
	});
	return {
		snapshot,
		verification: {
			repository: name,
			github: ((route, ...args) => api.endpoint(token, route, ...args)) satisfies GitHubRead,
		},
	};
});
