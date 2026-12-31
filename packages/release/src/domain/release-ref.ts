import type { Stream } from '@/domain/configuration/schema.ts';
import { matchesRef, tagRefPrefix } from '@/domain/ref-pattern.ts';
import { defaultTagPolicy, semVer, tagFor } from '@/domain/version.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

/**
 * The ref that a workflow of a release runs on. A pattern such as `refs/tags/v*` stands for the tag of
 * the release. Undefined when no tag of this version fits the pattern.
 */
export function releaseRef(stream: Stream, ref: string, version: string | undefined): string | undefined {
	if (!ref.endsWith('*')) return ref;
	const parsed = safeDecode(semVer, version);
	if (!parsed.success) return undefined;
	const literal = ref.slice(ref.startsWith(tagRefPrefix) ? tagRefPrefix.length : 0, -1);
	const tags = [
		tagFor(stream.release.workflow?.refs ?? defaultTagPolicy, parsed.data),
		...(stream.versionSource?.prefix === undefined ? [] : [`${stream.versionSource.prefix}${version}`]),
		// `refs/tags/v3*` names a series of the tags that start with `v`.
		`${literal.replace(re2(/\d[\d.]*$/), '')}${version}`,
	];
	return tags.map(tag => `${tagRefPrefix}${tag}`).find(tag => matchesRef(ref, tag));
}

export function runsOnTag(workflow: { readonly ref?: string } | undefined): boolean {
	return workflow?.ref?.startsWith(tagRefPrefix) === true;
}

/** The release tag whose files this workflow publishes. A recovery runs on a branch and names the tag separately. */
export function tagOfRun(execution: Pick<Execution, 'recoveryTag' | 'workflow'>): string | undefined {
	return execution.recoveryTag
		?? (runsOnTag(execution.workflow) ? execution.workflow?.ref.slice(tagRefPrefix.length) : undefined);
}
