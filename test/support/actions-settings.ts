import { githubActionsSettings } from '@/github/actions-settings.ts';
import { githubRequests } from '@/github/transport.ts';

export function testActionsSettings(respond: (path: string) => unknown, repository: string) {
	const github = githubRequests(async input => {
		const url = new URL(String(input));
		const body = respond(url.pathname + url.search);
		return body === null ? new Response(null, { status: 404 }) : Response.json(body);
	});
	return githubActionsSettings((route, ...args) => github.endpoint('test', route, ...args), repository);
}
