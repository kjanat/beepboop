import type { Scalar } from 'yaml';
import { isMap, isScalar, isSeq, parseDocument } from 'yaml';
import { previousReleaseStageName } from '@/domain/configuration/legacy-names.ts';
import type { Configuration } from '@/domain/configuration/schema.ts';
import type { Edit } from '@/domain/inventory.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { workflowDirectory } from '@/domain/workflow-path.ts';
import type { WorkflowAccess } from '@/setup/draft.ts';

const beginActionReferenceAtAnyRef = /^kjanat\/beepboop\/actions\/begin@[^\s@]+$/;
const workflowFilePath = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const releaseOperationSpellingOfPromoteOperationSpelling: ReadonlyMap<string, string> = new Map([
	[previousReleaseStageName, releaseOperation],
	[`"${previousReleaseStageName}"`, `"${releaseOperation}"`],
	[`'${previousReleaseStageName}'`, `'${releaseOperation}'`],
]);

export type BeginOperationMigrationOfWorkflowSource =
	| { readonly kind: 'no-begin-step-with-promote-operation' }
	| { readonly kind: 'begin-operation-renamed-from-promote-to-release'; readonly migratedSource: string };

export interface SetupEditsWithBeginOperationMigratedFromPromoteToRelease {
	readonly edits: Edit[];
	readonly notes: string[];
	readonly migratedWorkflowEdits: Edit[];
}

export function streamsConfiguringAnOperationNamedPromote(configuration: Configuration): ReadonlySet<string> {
	return new Set(
		Object.entries(configuration.streams).flatMap(([stream, settings]) =>
			Object.hasOwn(settings.workflows, previousReleaseStageName) ? [stream] : []
		),
	);
}

function promoteOperationScalarsOfBeginSteps(
	source: string,
	streamsWithOperationNamedPromote: ReadonlySet<string>,
): Scalar[] {
	const document = parseDocument(source);
	if (document.errors.length) return [];
	const jobs = document.get('jobs', true);
	if (!isMap(jobs)) return [];
	return jobs.items.flatMap(job => {
		const steps = isMap(job.value) ? job.value.get('steps', true) : undefined;
		if (!isSeq(steps)) return [];
		return steps.items.flatMap(step => {
			if (!isMap(step)) return [];
			const uses = step.get('uses');
			if (typeof uses !== 'string' || !beginActionReferenceAtAnyRef.test(uses)) return [];
			const inputs = step.get('with', true);
			if (!isMap(inputs)) return [];
			const operation = inputs.get('operation', true);
			if (!isScalar(operation) || operation.value !== previousReleaseStageName) return [];
			const stream = inputs.get('stream') ?? defaultStreamName;
			const beginsConfiguredOperationNamedPromote = typeof stream === 'string' && !stream.includes('${{')
				? streamsWithOperationNamedPromote.has(stream)
				: streamsWithOperationNamedPromote.size > 0;
			return beginsConfiguredOperationNamedPromote ? [] : [operation];
		});
	});
}

export function migrateBeginOperationFromPromoteToReleaseInWorkflowSource(
	source: string,
	streamsWithOperationNamedPromote: ReadonlySet<string>,
): BeginOperationMigrationOfWorkflowSource {
	const replacements = promoteOperationScalarsOfBeginSteps(source, streamsWithOperationNamedPromote).flatMap(
		scalar => {
			const [start, end] = scalar.range ?? [0, 0];
			const replacement = releaseOperationSpellingOfPromoteOperationSpelling.get(source.slice(start, end));
			return replacement === undefined ? [] : [{ start, end, replacement }];
		},
	);
	if (!replacements.length) return { kind: 'no-begin-step-with-promote-operation' };
	const migratedSource = [...replacements].sort((left, right) => right.start - left.start).reduce(
		(text, { start, end, replacement }) => `${text.slice(0, start)}${replacement}${text.slice(end)}`,
		source,
	);
	return { kind: 'begin-operation-renamed-from-promote-to-release', migratedSource };
}

export function editOnlyMigratesBeginOperationFromPromoteToRelease(edit: Edit): boolean {
	const migration = migrateBeginOperationFromPromoteToReleaseInWorkflowSource(edit.before, new Set());
	return migration.kind === 'begin-operation-renamed-from-promote-to-release'
		&& migration.migratedSource === edit.after;
}

function workflowFileName(path: string): string {
	return path.slice(workflowDirectory.length);
}

export function workflowEditsMigratingBeginOperationFromPromoteToRelease(
	edits: readonly Edit[],
	files: Readonly<Record<string, string>>,
	streamsWithOperationNamedPromote: ReadonlySet<string>,
): Edit[] {
	return Object.entries(files)
		.filter(([path]) => workflowFilePath.test(path))
		.sort(([left], [right]) => left.localeCompare(right))
		.flatMap(([path, before]) => {
			const proposed = edits.find(edit => edit.path === path)?.after ?? before;
			const migration = migrateBeginOperationFromPromoteToReleaseInWorkflowSource(
				proposed,
				streamsWithOperationNamedPromote,
			);
			return migration.kind === 'begin-operation-renamed-from-promote-to-release'
				? [{ path, before, after: migration.migratedSource }]
				: [];
		});
}

export function setupEditsWithBeginOperationMigratedFromPromoteToRelease(
	edits: readonly Edit[],
	files: Readonly<Record<string, string>>,
	streamsWithOperationNamedPromote: ReadonlySet<string>,
	access: WorkflowAccess,
): SetupEditsWithBeginOperationMigratedFromPromoteToRelease {
	const migrations = workflowEditsMigratingBeginOperationFromPromoteToRelease(
		edits,
		files,
		streamsWithOperationNamedPromote,
	);
	if (!migrations.length) return { edits: [...edits], notes: [], migratedWorkflowEdits: [] };
	if (access.kind === 'missing') {
		return {
			edits: [...edits],
			notes: [
				`The actions/begin steps of ${
					migrations.map(edit => workflowFileName(edit.path)).join(', ')
				} begin the operation ${previousReleaseStageName}. The setup PR renames it to ${releaseOperation} once the GitHub App installation has Workflows: write permission. Update permissions for ${access.appPage} and approve the installation update.`,
			],
			migratedWorkflowEdits: [],
		};
	}
	const migrationOfPath = new Map(migrations.map(edit => [edit.path, edit]));
	return {
		edits: [
			...edits.map(edit => migrationOfPath.get(edit.path) ?? edit),
			...migrations.filter(migration => !edits.some(edit => edit.path === migration.path)),
		],
		notes: migrations.map(edit =>
			`${
				workflowFileName(edit.path)
			}: the setup PR renames the operation of actions/begin from ${previousReleaseStageName} to ${releaseOperation}.`
		),
		migratedWorkflowEdits: migrations,
	};
}
