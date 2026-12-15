import { Effect } from 'effect';
import { routes } from '@/contract/routes.ts';
import type { PlanReview } from '@/contract/views.ts';
import type { Encoded } from '@/kernel/schema/structs.ts';
import { githubHref } from '@/publication/domain/links.ts';
import { api } from '@/ui/browser/api.ts';
import { ask, githubLink } from '@/ui/browser/dialog.ts';
import { node, refuse } from '@/ui/browser/dom.ts';

interface Preview {
	readonly sourceSha?: string;
	readonly repository?: string;
}
export function checkPreview(plan: PlanReview, preview: Preview, version?: string) {
	return Effect.gen(function*() {
		const { sourceSha, repository } = preview;
		const changed = sourceSha && sourceSha !== plan.sourceSha;
		if (!changed && (!version || version === plan.version)) return;
		const detail = node('div');
		if (changed && repository) {
			const link = (sha: string) => githubLink(sha.slice(0, 12), githubHref(repository, 'commit', sha));
			const commits = node('p', 'Source commit changed from ');
			commits.append(link(sourceSha), ' to ', link(plan.sourceSha), '.');
			detail.append(commits);
		}
		if (version && version !== plan.version) {
			detail.append(node('p', `Version changed from ${version} to ${plan.version ?? 'unspecified'}.`));
		}
		if (
			!(yield* ask(
				'The release plan changed',
				detail,
				plan.starts ? 'Start updated release' : 'Prepare updated release',
				false,
			))
		) {
			return yield* refuse('Release cancelled. Refresh the page to review the updated plan.');
		}
	});
}

export function submitRelease(
	request: Encoded<typeof routes.releasesPlan.request>,
	preview: Preview = {},
	version?: string,
) {
	return Effect.gen(function*() {
		const reviewed = yield* api(routes.releasesPlan, request);
		yield* checkPreview(reviewed, preview, version);
		return yield* api(routes.releasesPrepare, {
			...request,
			sourceSha: reviewed.sourceSha,
			planId: reviewed.planId,
			start: reviewed.starts,
		});
	});
}
