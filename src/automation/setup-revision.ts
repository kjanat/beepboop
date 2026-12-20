import { Effect } from 'effect';
import { registryLabel } from '@/domain/catalog.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { packageId } from '@/domain/package-identity.ts';
import { decode } from '@/domain/parsing/schema-result.ts';
import { fromJson, fromPromise } from '@/domain/problems/classify.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { listed } from '@/kernel/text/listing.ts';
import { findAll, re2 } from '@/kernel/text/re2.ts';
import type { SetupDocumentStore } from '@/persistence/d1/setup-documents.ts';
import { proposalText } from '@/setup/blocks.ts';
import type { SetupDocument } from '@/setup/document.ts';
import { encodeSetupDocumentForStorage, setupDocumentSchema } from '@/setup/document.ts';

const digest = (value: unknown) => fromPromise(() => sha256Hex(JSON.stringify(value)));

// The release checkbox starts a release independently of the grants.
function revisionKey(branch: string, head: string | undefined, text: string) {
	const normalized = text.replaceAll('\r\n', '\n').trim().replace(
		re2(/^- \[[xX]\] <!-- beepboop:release-after-merge -->/m),
		'- [ ] <!-- beepboop:release-after-merge -->',
	);
	return digest([branch, head, normalized]);
}
export function setupRevision(body: string, branch: string, head: string) {
	const proposal = proposalText(body);
	if (!proposal?.includes('<!-- beepboop:approval:')) return Effect.undefined;
	const ordinary = re2(/<!-- beepboop:approval:[a-f0-9]+:ordinary -->/).test(proposal);
	return revisionKey(branch, ordinary ? undefined : head, proposal);
}

export function hasSetupApprovals(document: SetupDocument | undefined): boolean {
	return !!document?.approvedBootstrap?.length || !!Object.keys(document?.credentialBindings ?? {}).length;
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
		if (!hasSetupApprovals(document) && !hasSetupApprovals(previous)) return body;
		const snapshot = encodeSetupDocumentForStorage({
			head,
			url,
			choices: document.choices,
			edits: document.edits,
			approvedBootstrap: document.approvedBootstrap,
			credentialBindings: document.credentialBindings,
		});
		const marker = yield* digest(snapshot);
		// A retained workflow can change without altering the ordinary requests in the reviewed commit.
		const ordinary = !document.approvedBootstrap?.length && !previous?.approvedBootstrap?.length;
		const proposal = `${body.trimEnd()}\n\n<!-- beepboop:approval:${marker}${ordinary ? ':ordinary' : ''} -->`;
		const revision = yield* revisionKey(branch, ordinary ? undefined : head, proposal);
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

// Before setup revisions, the bot printed the approved names twice in the PR
// but saved only the selected grant. Recover that exact intersection on a
// merge racing the first maintenance pass. Never infer names from the registry.
export function legacyApprovals(saved: SetupDocument, repository: RepositoryRecord, body: string) {
	const approvals: NonNullable<SetupDocument['approvedBootstrap']> = [];
	const lines = proposalText(body.replaceAll('\r\n', '\n'))?.split('### Registry publishing\n\n')[1]?.split('\n');
	if (!lines || !saved.choices) return approvals;
	for (const stream of saved.choices.streams) {
		for (const request of stream.bootstrap ?? []) {
			const { operation, manager, alias } = request;
			const workflow = operation === 'release'
				? stream.release
				: stream.operations?.find(item => item.name === operation);
			if (!workflow) continue;
			const registry = registryLabel(manager);
			const start = `${registry} has no publication for `;
			const end =
				`. When the owner merges the generated files unchanged, Beepboop grants \`${alias}\` to \`${stream.name}/${operation}\` for first publication only.`;
			const matches = lines.filter(line => line.startsWith(start) && line.endsWith(end));
			if (matches.length !== 1 || !matches[0]) continue;
			const names = matches[0].slice(start.length, -end.length);
			const configure =
				`Configure ${registry} trusted publishing for \`${repository.name}\` and \`${workflow.file}\` after the first publication of ${names}.`;
			if (!lines.includes(configure)) continue;
			const approved = Array.from(findAll(names, re2(/`([^`]+)`/g)), match => match[0]);
			if (!approved.length || listed(approved) !== names) continue;
			const packages = repository.inventory.packages.filter(pkg =>
				pkg.manager === manager && approved.includes(`\`${pkg.name}\``) && stream.packages.includes(packageId(pkg))
			).map(pkg => ({ id: packageId(pkg), name: pkg.name }));
			if (packages.length !== approved.length) continue;
			approvals.push({ ...request, stream: stream.name, file: workflow.file, packages });
		}
	}
	return approvals;
}

export function missingApprovals(
	choices: NonNullable<SetupDocument['choices']>,
	approved: SetupDocument['approvedBootstrap'],
) {
	return choices.streams.flatMap(stream =>
		(stream.bootstrap ?? []).flatMap(request =>
			approved?.some(scope =>
					scope.stream === stream.name && scope.operation === request.operation && scope.manager === request.manager
					&& scope.alias === request.alias
				)
				? []
				: [`${stream.name}/${request.operation} (${request.manager}, ${request.alias})`]
		)
	);
}
