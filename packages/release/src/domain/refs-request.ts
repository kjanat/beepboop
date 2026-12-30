import { Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { RefState } from '@/domain/refs.ts';
import type { DistributionArtifact, DistributionFile } from '@/release/domain/distribution-files.ts';

export type RefsRequest =
	| { readonly _tag: 'ConfirmRefs'; readonly versionTag: RefState | undefined }
	| { readonly _tag: 'PlanRefs'; readonly files: readonly DistributionFile[] }
	| { readonly _tag: 'PlanFromArtifact'; readonly artifact: DistributionArtifact };

export function refsRequest(
	files: readonly DistributionFile[],
	artifact: DistributionArtifact | undefined,
): Effect.Effect<RefsRequest, DomainError> {
	if (artifact) {
		return files.length
			? Effect.fail(precondition('Unexpected distribution artifact'))
			: Effect.succeed({ _tag: 'PlanFromArtifact', artifact });
	}
	return Effect.succeed({ _tag: 'PlanRefs', files });
}
