import type { DispatchedExecution } from '@/domain/dispatched-execution.ts';
import { expectedRunTitle } from '@/release/domain/execution/execution.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

export function dispatchedExecution(execution: Execution): DispatchedExecution {
	const { workflow } = execution;
	return {
		repositoryId: execution.repositoryId,
		state: execution.state,
		...(execution.runId === undefined ? {} : { runId: execution.runId }),
		...(workflow?.file === undefined ? {} : { workflow: { file: workflow.file, ref: workflow.ref } }),
		runTitle: expectedRunTitle(execution),
	};
}
