import { selectorKey } from '@/domain/package-identity.ts';
import { aliasSeries, isPrerelease } from '@/domain/semver.ts';
import { defaultTagPolicy, semVer, tagFor } from '@/domain/version.ts';
import { decodeSync, safeDecode } from '@/kernel/schema/structs.ts';
import type { Execution } from '@/release/domain/execution/types.ts';
import { tagOfRun } from '@/release/domain/release-ref.ts';

export interface ReleaseTarget {
	readonly tag: string;
	readonly prerelease: boolean;
}

export function githubRelease(
	execution: Pick<Execution, 'recoveryTag' | 'version' | 'workflow'>,
): ReleaseTarget | undefined {
	if (!execution.version) return undefined;
	const version = decodeSync(semVer, execution.version);
	const tag = tagOfRun(execution) ?? tagFor(execution.workflow?.refs ?? defaultTagPolicy, version);
	return { tag, prerelease: isPrerelease(version) };
}

export function publishesGithubRelease(execution: Execution): boolean {
	const key = selectorKey(`github-release:${execution.repository}`);
	return execution.workflow?.publications?.some(id => selectorKey(id) === key) ?? false;
}

export function executionTags(
	version: string | undefined,
	policy: NonNullable<Execution['workflow']>['refs'],
	recordedTag?: string,
) {
	const parsed = safeDecode(semVer, version);
	if (!parsed.success) return { releaseTag: recordedTag };
	const tag = tagFor(policy ?? defaultTagPolicy, parsed.data);
	const releaseTag = recordedTag ?? tag;
	if (policy?.phase === 'version') return { releaseTag, refTag: tag };
	const alias = policy?.aliases[0];
	if (alias && policy?.aliases.length === 1 && !isPrerelease(parsed.data)) {
		const entry = typeof alias === 'string' ? { series: alias } : alias;
		if ('series' in entry) {
			return { releaseTag, refTag: (entry.prefix ?? policy.prefix) + aliasSeries(parsed.data, entry.series) };
		}
	}
	return { releaseTag };
}
