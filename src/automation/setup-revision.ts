import { Effect } from 'effect';
import { decode } from '@/domain/parsing/schema-result.ts';
import { fromJson, fromPromise } from '@/domain/problems/classify.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import type { SetupDocumentStore } from '@/persistence/d1/setup-documents.ts';
import { proposalText } from '@/setup/blocks.ts';
import type { SetupDocument } from '@/setup/document.ts';
import { encodeSetupDocumentForStorage, setupDocumentSchema } from '@/setup/document.ts';

const digest = (value: unknown) => fromPromise(() => sha256Hex(JSON.stringify(value)));

// The release checkbox starts a release independently of the grants.
function revisionKey(branch: string, head: string, text: string) {
	const normalized = text.replaceAll('\r\n', '\n').trim().replace(
		/^- \[[xX]\] <!-- beepboop:release-after-merge -->/m,
		'- [ ] <!-- beepboop:release-after-merge -->',
	);
	return digest([branch, head, normalized]);
}
export function setupRevision(body: string, branch: string, head: string) {
	const proposal = proposalText(body);
	return proposal?.includes('<!-- beepboop:approval:') ? revisionKey(branch, head, proposal) : Effect.undefined;
}

// Stage the immutable approval before GitHub can display it, even for a newly created PR.
export function stageSetup(
	store: SetupDocumentStore,
	repositoryId: number,
	branch: string,
	document: SetupDocument,
	previous?: SetupDocument,
) {
	return Effect.fnUntraced(function*(body: string, head: string, url?: string) {
		// Removing a previously offered grant also needs a revision while the prior row is still current.
		if (!document.approvedBootstrap?.length && !previous?.approvedBootstrap?.length) return body;
		const snapshot = encodeSetupDocumentForStorage({
			head,
			url,
			choices: document.choices,
			edits: document.edits,
			approvedBootstrap: document.approvedBootstrap,
		});
		const marker = yield* digest(snapshot);
		const proposal = `${body.trimEnd()}\n\n<!-- beepboop:approval:${marker} -->`;
		const revision = yield* revisionKey(branch, head, proposal);
		yield* store.stage(repositoryId, revision, snapshot);
		return proposal;
	});
}
export type StageSetup = ReturnType<typeof stageSetup>;
export const readSetupRevision = Effect.fnUntraced(
	function*(store: SetupDocumentStore, repositoryId: number, revision: string) {
		const json = yield* store.revision(repositoryId, revision);
		if (!json) return;
		return yield* Effect.fromResult(decode(setupDocumentSchema, yield* fromJson(json)));
	},
);
export const pinLegacySetup = Effect.fnUntraced(
	function*(store: SetupDocumentStore, repositoryId: number, saved: SetupDocument) {
		const snapshot = encodeSetupDocumentForStorage(saved);
		const key = yield* digest(snapshot);
		yield* store.stage(repositoryId, key, snapshot);
		return key;
	},
);
