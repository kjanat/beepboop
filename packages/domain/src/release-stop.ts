import { Schema } from 'effect';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableArray, mutableStruct } from '@/kernel/schema/structs.ts';

// The hold itself survives confirmation and deferred retries. These are the
// outstanding steps for the operator, separate from the publication result.
export const releaseStopProgress = Schema.Union([
	mutableStruct({
		phase: Schema.Literal('unconfirmed'),
		unknownRuns: mutableArray(Schema.Finite),
		githubRuns: mutableArray(Schema.Finite),
		preparationId: Schema.optional(Schema.String),
	}),
	mutableStruct({
		phase: Schema.Literal('waiting-for-overlapping-release'),
		released: mutableArray(Schema.String),
		blockers: mutableArray(mutableStruct({ version: Schema.String, owners: mutableArray(Schema.String) })),
	}),
]);
export type ReleaseStopProgress = Decoded<typeof releaseStopProgress>;

export function stopNotice(progress: ReleaseStopProgress): string {
	if (progress.phase === 'waiting-for-overlapping-release') {
		const versions = progress.blockers.map(blocker => blocker.version).join(', ');
		return `This set is paused. Retry the other releases for ${versions} first, then retry this set. No work started.`;
	}
	const details = [
		progress.unknownRuns.length
			? `Could not identify the publication targets of GitHub runs ${progress.unknownRuns.join(', ')}.`
			: '',
		progress.githubRuns.length ? `Check GitHub runs ${progress.githubRuns.join(', ')}.` : '',
		progress.preparationId ? `Check the release workflow for preparation ${progress.preparationId}.` : '',
	].filter(Boolean).join(' ');
	return `Beepboop stopped this release, but could not confirm all workflow cancellations. ${details} Use Finish cancellation to check again.`;
}
