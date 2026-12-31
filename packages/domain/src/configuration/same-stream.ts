import { Record } from 'effect';
import type { Stream } from '@/domain/configuration/schema.ts';
import { sameRefPolicy } from '@/domain/ref-policy.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';

/** Whether two copies of a stream have the same settings, also when an older Beepboop stored one of them. */
export function sameStream(left: Stream | undefined, right: Stream | undefined): boolean {
	if (!left || !right) return left === right;
	const [one, other] = [refsApart(left), refsApart(right)];
	return structurallyEqual(one.settings, other.settings)
		&& Object.keys(one.refs).every(operation => sameRefPolicy(one.refs[operation], other.refs[operation]));
}

function refsApart({ prepare, release, workflows, ...settings }: Stream) {
	const operations: { [operation: string]: Stream['workflows'][string] | undefined } = {
		...workflows,
		prepare: prepare.workflow,
		release: release.workflow,
	};
	return {
		settings: {
			...settings,
			prepare: { ...prepare, workflow: undefined },
			release: { ...release, workflow: undefined },
			operations: Record.map(operations, workflow => workflow && { ...workflow, refs: undefined }),
		},
		refs: Record.map(operations, workflow => workflow?.refs),
	};
}
