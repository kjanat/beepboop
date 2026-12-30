import { Effect } from 'effect';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

/** An approved correction PR can be open. Its base must still be on the default
 * branch and its recorded head must be the release source descended from that base. */
export const releaseAncestryProblem = Effect.fnUntraced(function*(
	gateway: Pick<RepositoryGateway, 'defaultRevision' | 'contains'>,
	release: Execution,
	target = release.sourceSha,
) {
	const { repository, repositoryId, sourceSha, changelogCorrection: correction } = release;
	const head = yield* gateway.defaultRevision(repository, repositoryId);
	const base = correction?.pullRequestBranch ? correction.base : target;
	if (base !== head.sha && !(yield* gateway.contains(repository, repositoryId, base, head.sha))) {
		return 'source' as const;
	}
	if (
		correction?.pullRequestBranch && (correction.head !== sourceSha
			|| !(yield* gateway.contains(repository, repositoryId, base, sourceSha)))
	) return 'correction' as const;
});
