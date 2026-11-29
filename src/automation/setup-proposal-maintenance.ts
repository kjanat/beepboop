import { isDeepStrictEqual } from 'node:util';
import { Effect, Result, Schema } from 'effect';
import {
	autoMergeSetup,
	generatedFiles,
	openSetupPull,
	proposalScope,
	revokeAutoMerge,
	setupHead,
	setupProposalPullRequest,
	setupStatus,
} from '@/automation/setup-proposal-pull-requests.ts';
import type { Store } from '@/automation/store.ts';
import { discover } from '@/discovery/domain/discover.ts';
import { object } from '@/discovery/domain/managers/manifest-editing.ts';
import { repositorySnapshot } from '@/discovery/snapshot/repository-snapshot.ts';
import { beepboopActor } from '@/domain/audit.ts';
import { canonicalConfiguration, outdatedConfiguration } from '@/domain/configuration/canonical.ts';
import { configurationPath } from '@/domain/configuration/path.ts';
import type { ResolvedConfiguration } from '@/domain/configuration/presets.ts';
import { resolveConfiguration } from '@/domain/configuration/presets.ts';
import { observeMode } from '@/domain/configuration/schema.ts';
import type { Edit, Inventory, Snapshot } from '@/domain/inventory.ts';
import { packageId, selectorKey } from '@/domain/package-identity.ts';
import { packageMarkdown } from '@/domain/package-label.ts';
import { exclusionLabel, publishable } from '@/domain/package-publication.ts';
import { formatJson, json } from '@/domain/parsing/json.ts';
import { decode } from '@/domain/parsing/schema-result.ts';
import { fromJson, fromPromise, fromSync, toDomainError } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { logRecovered } from '@/domain/problems/failure-log.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import { setupChoicesInputCodec, setupChoicesReadableCodec } from '@/domain/setup-choices-and-requests.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { retryTransient } from '@/kernel/http/retry.ts';
import { decodeSync, encodeSync, mutableArray, mutableStruct, safeDecode } from '@/kernel/schema/structs.ts';
import { parse, replaceDocument, sql } from '@/persistence/d1/database.ts';
import { documentRow } from '@/persistence/d1/document-row.ts';
import { marked, releasePlanHeading, statusText } from '@/setup/blocks.ts';
import { releaseAfterMerge, releaseAfterMergeBox, setupBody } from '@/setup/body.ts';
import { changeDetails, setupBranch, setupTitle } from '@/setup/changes.ts';
import type { SetupDocument } from '@/setup/document.ts';
import { setupDocumentSchema } from '@/setup/document.ts';
import type { WorkflowAccess } from '@/setup/draft.ts';
import { previewSetup } from '@/setup/draft.ts';
import { setupOptions } from '@/setup/options.ts';
import type { PublishingAccess } from '@/setup/publishing.ts';
import { withRegistryStatus } from '@/setup/suggest.ts';

const editsSchema = mutableArray(mutableStruct({ path: Schema.String, before: Schema.String, after: Schema.String }));
export function sameEdits(left: Edit[], right: Edit[]): boolean {
	const sorted = (edits: Edit[]) => [...edits].sort((a, b) => a.path.localeCompare(b.path));
	return isDeepStrictEqual(sorted(left), sorted(right));
}
function repositoryConfiguration(
	gateway: RepositoryGateway,
	raw: unknown,
): Effect.Effect<ResolvedConfiguration, DomainError> {
	return resolveConfiguration(raw, file => gateway.publicJsonFile(file)).pipe(
		Effect.mapError(error => error instanceof Schema.SchemaError ? toDomainError(error) : error),
	);
}
export function workflowAccess(
	gateway: RepositoryGateway,
	name: string,
	id: number,
): Effect.Effect<WorkflowAccess, DomainError> {
	return Effect.gen(function*() {
		if (yield* gateway.canEditWorkflows(name, id)) return { kind: 'granted' };
		return { kind: 'missing', appPage: yield* gateway.appPage };
	});
}
function currentInventory(store: Store, snapshot: Snapshot): Effect.Effect<Inventory, DomainError> {
	return store.repositories.get(snapshot.repository.id).pipe(
		Effect.map(stored => withRegistryStatus(discover(snapshot), stored?.inventory)),
	);
}
export function previouslyGeneratedSetupEdits(saved: SetupDocument | undefined): Edit[] {
	if (Array.isArray(saved?.edits)) return decodeSync(editsSchema, saved.edits);
	return saved?.content === undefined ? [] : [{ path: configurationPath, before: '', after: saved.content }];
}

const superseded = 'A newer setup edit replaced this rebuild';
const settled = 'The proposal is up to date.';
const rebuilding = 'Beepboop is rebuilding the proposal from your edit.';
export function rebuildingStatus(body: string): string {
	const current = statusText(body);
	if (current === undefined) return rebuilding;
	const status = [settled, rebuilding].reduce(
		(text, line) => text.endsWith(line) ? text.slice(0, -line.length).trimEnd() : text,
		current,
	);
	return status ? `${status}\n\n${rebuilding}` : rebuilding;
}
export function savedSetup(saved: SetupDocument | undefined): { saved?: SetupChoices } {
	const parsed = safeDecode(setupChoicesInputCodec, saved?.choices);
	return parsed.success ? { saved: parsed.data.choices } : {};
}
const observationsKept = { observationsKept: true } as const;
export function proposedSetupDocumentFields(plan: SetupPlan, snapshot: Snapshot, previousEdits: readonly Edit[]) {
	const generated = new Map(
		previousEdits.flatMap(edit => {
			const after = snapshot.files[edit.path];
			return after === undefined ? [] : [[edit.path, { ...edit, after }] as const];
		}),
	);
	for (const edit of plan.edits) generated.set(edit.path, edit);
	return {
		sourceSha: snapshot.sha,
		content: plan.edits.find(edit => edit.path === configurationPath)?.after ?? snapshot.files[configurationPath],
		choices: encodeSync(setupChoicesReadableCodec, plan.choices),
		options: setupOptions(plan),
		inferred: plan.adoption !== undefined,
		edits: [...generated.values()],
		...observationsKept,
	};
}
function storedObservation(choices: unknown, raw: unknown, inventory: Inventory): unknown {
	const parsed = safeDecode(setupChoicesInputCodec, choices);
	if (!parsed.success) return choices;
	const streams = object(object(raw).streams);
	const boxed = new Set(inventory.packages.filter(publishable).map(packageId));
	return encodeSync(setupChoicesReadableCodec, {
		...parsed.data.choices,
		streams: parsed.data.choices.streams.map(stream => {
			const workflows = object(object(streams[stream.name]).workflows);
			return stream.observe
				? {
					...stream,
					observe: stream.observe.map(entry => {
						const binding = object(workflows[entry.name]);
						if (binding.mode !== observeMode) return entry;
						const needs = Array.isArray(binding.needs) ? binding.needs.map(String) : [];
						const stored = Array.isArray(binding.publications)
							? binding.publications.map(id => selectorKey(String(id), inventory.packages))
							: [];
						return {
							...entry,
							publications: [
								...stored.filter(id => entry.publications.includes(id) || !boxed.has(id)),
								...entry.publications.filter(id => !stored.includes(id)),
							],
							...(!entry.needs?.length && needs.length ? { needs } : {}),
						};
					}),
				}
				: stream;
		}),
	});
}
export function followsProposal(saved: SetupDocument | undefined, body: string): boolean {
	return saved?.inferred === true || (saved?.inferred === undefined && body.includes(`\n${releasePlanHeading}\n`));
}

/** Reconcile an already-open proposal after discovery, without starting a release or changing human edits. */
export function maintainSetup(
	store: Store,
	gateway: RepositoryGateway,
	snapshot: Snapshot,
	publishing: PublishingAccess,
	requested?: { number: number; choices: SetupChoices },
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const { name, id } = snapshot.repository;
		const db = sql(store.db);
		const row = yield* parse(
			Schema.NullOr(documentRow),
			yield* db.first('SELECT document FROM onboarding WHERE repository_id=?', id),
		);
		if (!row) return yield* formatSetup(store, gateway, snapshot, {}, undefined);
		const saved = yield* Effect.fromResult(decode(setupDocumentSchema, yield* fromJson(row.document)));
		const pull = yield* openSetupPull(gateway, name, id);
		if (!pull && !requested) return yield* migrateSetup(store, gateway, snapshot, saved, row.document, publishing);
		if (!pull || (requested && pull.number !== requested.number)) return;
		if (!requested && saved.formatOnly === true && !savedSetup(saved).saved) {
			return yield* formatSetup(store, gateway, snapshot, saved, row.document, pull);
		}
		const generated = yield* generatedFiles(gateway, name, id, pull.head);
		if (!generated && saved.head !== pull.head) return;
		const previous = generated ?? (yield* fromSync(() => previouslyGeneratedSetupEdits(saved)));
		const inventory = yield* currentInventory(store, snapshot);
		const summary = `Inspected [${snapshot.sha}](https://github.com/${name}/commit/${snapshot.sha}).\n\n`
			+ 'Discovered packages:\n'
			+ inventory.packages.map(pkg =>
				`- ${publishable(pkg) ? packageMarkdown(packageId(pkg)) : `\`${pkg.name}\``} (${
					[pkg.manifest, exclusionLabel(pkg.publication)].filter(Boolean).join(', ')
				})`
			).join(
				'\n',
			);
		const current = Effect.gen(function*() {
			const now = yield* parse(
				Schema.NullOr(documentRow),
				yield* db.first('SELECT document FROM onboarding WHERE repository_id=?', id),
			);
			if (now?.document !== row.document) return yield* precondition(superseded);
		});
		const save = (next: SetupDocument) =>
			// Do not overwrite a newer explicit setup operation or another reconciliation's journal.
			replaceDocument(db, 'onboarding', 'repository_id', id, row.document, next);
		yield* Effect.gen(function*() {
			const raw = yield* fromSync((): unknown => JSON.parse(snapshot.files[configurationPath] ?? '{}'));
			const resolved = yield* repositoryConfiguration(gateway, raw);
			const original = previous.find(edit => edit.path === configurationPath)?.before ?? '';
			const choices = requested?.choices
				?? ((snapshot.files[configurationPath] ?? '') === original && !followsProposal(saved, pull.body)
					? saved.choices
					: undefined);
			const repaired = saved.observationsKept === true ? choices : storedObservation(choices, raw, inventory);
			const plan = yield* previewSetup(snapshot, inventory, repaired, {
				publishing,
				...savedSetup(saved),
				head: pull.head,
				workflowAccess: yield* workflowAccess(gateway, name, id),
				presetShas: resolved.presetShas,
				prior: { url: pull.url, content: typeof saved.content === 'string' ? saved.content : undefined },
			}, resolved.configuration);
			const fingerprint = yield* fromPromise(() =>
				sha256Hex(JSON.stringify({ plan, head: pull.head, marked: marked(pull.body) }))
			);
			if (!requested && saved.maintenanceFingerprint === fingerprint && saved.options !== undefined) return;
			const applied = {
				choices: encodeSync(setupChoicesReadableCodec, plan.choices),
				options: setupOptions(plan),
				inferred: plan.adoption !== undefined,
				...observationsKept,
			};
			const proposal = {
				title: setupTitle(pull.branch, plan.edits),
				body: setupBody(plan, {
					branch: pull.branch,
					defaultBranch: snapshot.repository.defaultBranch,
					release: releaseAfterMerge(pull.body),
				}),
			};
			if (plan.blockers.length || !plan.edits.length) {
				yield* current;
				yield* setupStatus(
					gateway,
					name,
					id,
					pull.number,
					`${summary}\n\n${
						plan.blockers.length
							? `Automatic update needs attention:\n${plan.blockers.map(message => `- ${message}`).join('\n')}`
							: 'The default branch already matches the proposed setup.'
					}`,
					proposal,
				);
				yield* save({ ...saved, ...applied, maintenanceFingerprint: fingerprint, checkedSha: snapshot.sha });
				return;
			}
			// Even an unchanged source may need a newer generator's output. An identical proposal needs no commit.
			if (saved.sourceSha === snapshot.sha && sameEdits(previous, plan.edits)) {
				yield* current;
				yield* setupStatus(gateway, name, id, pull.number, `${summary}\n\n${settled}`, proposal);
				yield* save({ ...saved, ...applied, maintenanceFingerprint: fingerprint, checkedSha: snapshot.sha });
				return;
			}
			const canonical = canonicalConfiguration(raw, inventory.packages);
			if ((yield* proposalScope(plan.edits, canonical)) !== 'format') {
				yield* revokeAutoMerge(gateway, name, id, pull.number);
			}
			const format = outdatedConfiguration(raw, inventory.packages)
				? yield* fromPromise(() => sha256Hex(JSON.stringify(canonical)))
				: undefined;
			const result = yield* setupProposalPullRequest(gateway, {
				snapshot,
				branch: pull.branch,
				title: proposal.title,
				body: proposal.body,
				edits: plan.edits,
				expectedHead: pull.head,
				checkpoint: () => current,
				previouslyGeneratedSetupEdits: previous,
				existingPull: pull.number,
				coAuthored: true,
			});
			yield* save({
				...saved,
				...result,
				...proposedSetupDocumentFields(plan, snapshot, previous),
				checkedSha: snapshot.sha,
				...(format === undefined ? {} : { formatMigration: format }),
				maintenanceFingerprint: undefined,
			});
			yield* store.audit(
				beepboopActor,
				requested ? 'repository.setup.edited' : 'repository.setup.refreshed',
				`${name} ${snapshot.sha} ${result.url}`,
			);
		}).pipe(
			Effect.catchIf(error => decodeError(error) === superseded, () => Effect.void),
			Effect.tapError(error =>
				setupStatus(
					gateway,
					name,
					id,
					pull.number,
					`${summary}\n\nAutomatic update stopped: ${
						decodeError(error)
					}\n\nReview the reported conflict or permissions. Beepboop will recheck this proposal on the next repository refresh.`,
				)
			),
		);
	});
}
/** A binding without setup input predates repository-held setup; the stored choices fill it once. */
function setupMissing(raw: unknown, saved: SetupChoices): boolean {
	const streams = object(object(raw).streams);
	const lacking = (binding: unknown, file: string | undefined) =>
		file !== undefined && object(binding).file === file && object(binding).setup === undefined;
	return (saved.actionsRevision !== undefined && object(raw).actionsRevision === undefined)
		|| saved.streams.some(stream => {
			const current = object(streams[stream.name]);
			return lacking(object(current.prepare).workflow, stream.prepare?.file)
				|| lacking(object(current.release).workflow, stream.release?.file)
				|| (stream.operations ?? []).some(entry => lacking(object(current.workflows)[entry.name], entry.file));
		});
}
function migrateSetup(
	store: Store,
	gateway: RepositoryGateway,
	snapshot: Snapshot,
	saved: SetupDocument,
	document: string,
	publishing: PublishingAccess,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const { name, id } = snapshot.repository;
		const source = snapshot.files[configurationPath];
		const choices = savedSetup(saved).saved;
		if (source === undefined) return;
		if (!choices) return yield* formatSetup(store, gateway, snapshot, saved, document);
		const raw = yield* fromSync((): unknown => JSON.parse(source));
		const inventory = yield* currentInventory(store, snapshot);
		const missing = saved.migration !== 'proposed' && setupMissing(raw, choices);
		const canonical = canonicalConfiguration(raw, inventory.packages);
		const format = outdatedConfiguration(raw, inventory.packages)
			? yield* fromPromise(() => sha256Hex(JSON.stringify(canonical)))
			: undefined;
		if (!missing && (format === undefined || saved.formatMigration === format)) return;
		const resolved = yield* repositoryConfiguration(gateway, raw);
		const branch = setupBranch(snapshot);
		const head = yield* setupHead(gateway, name, id, branch);
		const plan = yield* previewSetup(snapshot, inventory, undefined, {
			publishing,
			saved: choices,
			head,
			workflowAccess: yield* workflowAccess(gateway, name, id),
			presetShas: resolved.presetShas,
		}, resolved.configuration);
		if (plan.blockers.length || !plan.edits.length) return;
		const result = yield* setupProposalPullRequest(gateway, {
			snapshot,
			branch,
			title: setupTitle(branch, plan.edits),
			body: setupBody(plan, { branch, defaultBranch: snapshot.repository.defaultBranch }),
			edits: plan.edits,
			expectedHead: head ?? undefined,
			previouslyGeneratedSetupEdits: [],
			coAuthored: true,
		});
		yield* replaceDocument(sql(store.db), 'onboarding', 'repository_id', id, document, {
			...saved,
			...result,
			sourceSha: snapshot.sha,
			content: plan.edits.find(edit => edit.path === configurationPath)?.after ?? source,
			choices: encodeSync(setupChoicesReadableCodec, plan.choices),
			options: setupOptions(plan),
			inferred: plan.adoption !== undefined,
			edits: plan.edits,
			...(missing ? { migration: 'proposed' } : {}),
			...(format === undefined ? {} : { formatMigration: format }),
			maintenanceFingerprint: undefined,
			...observationsKept,
		});
		yield* store.audit(beepboopActor, 'repository.setup.migrated', `${name} ${snapshot.sha} ${result.url}`);
		yield* autoMergeSetup(gateway, name, id, result.url, plan.edits, canonical).pipe(
			retryTransient<DomainError>({ attempts: 3, delay: 1000, while: error => error.problem.code === 'upstream' }),
			logRecovered('setup.auto-merge-failed', { repository: name, url: result.url }),
		);
	});
}
const formatSetup = Effect.fn('formatSetup')(function*(
	store: Store,
	gateway: RepositoryGateway,
	snapshot: Snapshot,
	saved: SetupDocument,
	document: string | undefined,
	pull?: { number: number; head: string; branch: string; body: string },
): Effect.fn.Return<void, DomainError> {
	const { name, id } = snapshot.repository;
	const source = snapshot.files[configurationPath];
	if (source === undefined) return;
	const parsed = Result.try((): unknown => JSON.parse(source));
	if (Result.isFailure(parsed)) return;
	const raw = parsed.success;
	const inventory = yield* currentInventory(store, snapshot);
	if (!outdatedConfiguration(raw, inventory.packages)) return;
	const canonical = canonicalConfiguration(raw, inventory.packages);
	const format = yield* fromPromise(() => sha256Hex(JSON.stringify(canonical)));
	if (saved.formatMigration === format) return;
	if (!pull && document === undefined && (yield* openSetupPull(gateway, name, id))) return;
	const after = formatJson(yield* Effect.fromResult(json(canonical)));
	const edits = [{ path: configurationPath, before: source, after }];
	const branch = pull?.branch ?? setupBranch(snapshot);
	const head = pull ? pull.head : yield* setupHead(gateway, name, id, branch);
	const result = yield* setupProposalPullRequest(gateway, {
		snapshot,
		branch,
		title: setupTitle(branch, edits),
		body: `Beepboop rewrites \`.github/beepboop.json\` in the current configuration format.\n\n${
			releaseAfterMergeBox(pull ? releaseAfterMerge(pull.body) : false)
		}\n\n${changeDetails(edits)}\n`,
		edits,
		expectedHead: head ?? undefined,
		previouslyGeneratedSetupEdits: pull ? previouslyGeneratedSetupEdits(saved) : [],
		existingPull: pull?.number,
		coAuthored: true,
	});
	const next = {
		...saved,
		...result,
		sourceSha: snapshot.sha,
		content: after,
		edits,
		formatMigration: format,
		formatOnly: true,
	};
	const db = sql(store.db);
	yield* document === undefined
		? db.run(
			'INSERT INTO onboarding(repository_id,document) VALUES(?,?) ON CONFLICT(repository_id) DO NOTHING',
			id,
			JSON.stringify(next),
		)
		: replaceDocument(db, 'onboarding', 'repository_id', id, document, next);
	if (pull) {
		yield* store.audit(beepboopActor, 'repository.setup.refreshed', `${name} ${snapshot.sha} ${result.url}`);
		return;
	}
	yield* store.audit(beepboopActor, 'repository.setup.migrated', `${name} ${snapshot.sha} ${result.url}`);
	yield* autoMergeSetup(gateway, name, id, result.url, edits, canonical).pipe(
		retryTransient<DomainError>({ attempts: 3, delay: 1000, while: error => error.problem.code === 'upstream' }),
		logRecovered('setup.auto-merge-failed', { repository: name, url: result.url }),
	);
});
export function currentOptions(
	store: Store,
	gateway: RepositoryGateway,
	repository: { name: string; id: number },
	choices: SetupChoices,
	publishing: PublishingAccess,
): Effect.Effect<ReturnType<typeof setupOptions>, DomainError> {
	return Effect.gen(function*() {
		const snapshot = yield* repositorySnapshot(gateway, repository.name, repository.id);
		const raw = yield* fromSync((): unknown => JSON.parse(snapshot.files[configurationPath] ?? '{}'));
		const resolved = yield* repositoryConfiguration(gateway, raw);
		const plan = yield* previewSetup(
			snapshot,
			yield* currentInventory(store, snapshot),
			choices,
			{ head: null, publishing },
			resolved.configuration,
		);
		return setupOptions(plan);
	});
}
