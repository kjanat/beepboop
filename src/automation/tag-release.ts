import { Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { readReleaseByTag } from '@/github/release-resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import type { Publication } from '@/publication/domain/publication.ts';

export function githubReleaseId(repository: string): string {
	return `github-release:${repository}`;
}

/** The GitHub release of a tag. It counts as published once it is public and has files. */
export function tagRelease(
	github: GitHubRequests,
	repository: string,
	tag: string,
	token: string,
): Effect.Effect<Publication, DomainError> {
	return readReleaseByTag(github, repository, tag, token).pipe(
		Effect.map(release => ({
			id: githubReleaseId(repository),
			manager: 'github-release',
			name: repository,
			version: tag,
			outcome: release && release.draft === false && release.assets.length ? 'succeeded' : 'failed',
			required: true,
			...(typeof release?.html_url === 'string' ? { url: release.html_url } : {}),
		})),
	);
}
