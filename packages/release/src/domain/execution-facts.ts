import { releaseOperation } from '@/domain/release-operation.ts';
import { defaultTagPolicy, semVer, tagFor } from '@/domain/version.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

type TaggedExecution = Pick<Execution, 'release' | 'publications' | 'version' | 'workflow' | 'operation'>;

export function releaseTag(execution: TaggedExecution): string | undefined {
	const parsed = safeDecode(semVer, execution.version);
	return execution.release?.tag
		?? execution.publications.find(publication =>
			publication.manager === 'github-release' && publication.outcome === 'succeeded'
		)?.version
		?? (parsed.success && (execution.workflow?.refs || execution.operation === releaseOperation)
			? tagFor(execution.workflow?.refs ?? defaultTagPolicy, parsed.data)
			: undefined);
}

export function requiredPublications(
	execution: Pick<Execution, 'releaseSet' | 'configuration' | 'stream'>,
): readonly string[] {
	return execution.releaseSet?.required ?? execution.configuration.streams[execution.stream]?.required ?? [];
}
