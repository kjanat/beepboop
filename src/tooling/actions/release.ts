import { Effect } from 'effect';
import { beepboopServiceOrigin, call } from '@/actions/session.ts';
import { main, refuse, ToolFailure } from '@/tooling/runtime.ts';

if (import.meta.main) {
	await main(Effect.gen(function*() {
		const id = Number(process.env.ARTIFACT_ID);
		const digest = process.env.ARTIFACT_DIGEST?.replace(/^sha256:/, '');
		if (!Number.isSafeInteger(id) || !digest) return yield* refuse('Missing Actions distribution artifact');
		const result = yield* call(new URL(beepboopServiceOrigin), '/api/workflow/promote-refs', {
			kind: 'actions',
			artifact: { id, digest: `sha256:${digest}` },
		}).pipe(Effect.mapError(error => new ToolFailure({ message: error.message, cause: error })));
		console.log(JSON.stringify(result));
	}));
}
