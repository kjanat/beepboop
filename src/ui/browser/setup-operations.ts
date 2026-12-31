import { Result } from 'effect';
import { packageLabel } from '@/domain/package-label.ts';
import { configuredOperation, reservedOperations } from '@/domain/release-operation.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import { defaultExistingTriggers, existingTriggersChoices, existingTriggersSentences } from '@/domain/setup-terms.ts';
import { dependencyOrder } from '@/kernel/collections/dependency-order.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import { packageCandidates } from '@/setup/editing/rules.ts';
import type { SetupOperation } from '@/setup/types.ts';
import { Refused } from './dom.ts';
import { credentialEditor, element, hint, label, rowList, select, text } from './setup-controls.ts';

type Stream = SetupChoices['streams'][number];

const invalid = (message: string) => Result.fail(new Refused({ message }));

function choices<T extends string>(
	values: readonly T[],
	describe: (value: T) => string = value => value,
): [string, string][] {
	return [...new Set(values)].map(value => [value, describe(value)]);
}

function checklist(
	parent: HTMLElement,
	title: string,
	offered: readonly string[],
	initial: readonly string[],
	describe = (s: string) => s,
) {
	const box = element('fieldset');
	box.append(element('legend', title));
	parent.append(box);
	const entries = choices([...initial, ...offered], describe).map(([value, description]) => {
		const input = element('input');
		input.type = 'checkbox';
		input.checked = initial.includes(value);
		label(box, description, input);
		return { input, value };
	});
	return () => entries.filter(entry => entry.input.checked).map(entry => entry.value);
}

// A workflow may be new, or inspected evidence may have changed since the configuration was written.
let suggestionId = 0;
function suggestedText(parent: HTMLElement, title: string, initial: string, offered: () => readonly string[]) {
	const input = text(parent, title, initial);
	const list = element('datalist');
	list.id = `setup-suggestions-${++suggestionId}`;
	input.setAttribute('list', list.id);
	parent.append(list);
	const refresh = () =>
		list.replaceChildren(
			...choices(offered()).map(([value]) => {
				const option = element('option');
				option.value = value;
				return option;
			}),
		);
	refresh();
	input.addEventListener('focus', refresh);
	return input;
}

function record<T>(rows: [string, T][] | undefined, title: string) {
	if (!rows) return Result.succeed(undefined);
	const mapped = Object.fromEntries(rows);
	return Object.keys(mapped).length === rows.length ? Result.succeed(mapped) : invalid(`Choose each ${title} once.`);
}

function publicationOrder(parent: HTMLElement, stream: Stream, publications: string[]) {
	const list = rowList(parent, {
		field: 'publicationNeeds',
		title: 'Publication order',
		add: 'Add publication rule',
		remove: 'Remove publication rule',
		values: stream.publicationNeeds && Object.entries(stream.publicationNeeds),
	}, (row, initial) => {
		const publication = select(row, 'Publication', [
			['', 'Choose a publication'],
			...choices(publications, packageLabel),
		], initial?.[0] ?? '');
		const needs = checklist(row, 'Wait for these publications', publications, initial?.[1] ?? [], packageLabel);
		return () => {
			const selected = needs();
			if (!publication.value) return invalid('Choose a publication for this rule.');
			if (selected.includes(publication.value)) return invalid('A publication cannot wait for itself.');
			if (!initial && !selected.length) return invalid('Choose at least one publication to wait for.');
			return Result.succeed<[string, string[]]>([publication.value, selected]);
		};
	});
	return {
		read: () => Result.gen(function*() {
			const entries = yield* record(yield* list.read(), 'publication');
			if (!entries) return undefined;
			yield* dependencyOrder(
				Object.keys(entries),
				id => Result.succeed(Object.hasOwn(entries, id) ? entries[id] : undefined),
				id =>
					invalid(
						`The publication rules make ${packageLabel(id)} wait on itself. Remove a prerequisite to break the cycle.`,
					),
			);
			return entries;
		}),
	};
}

function operationRow(
	parent: HTMLElement,
	row: HTMLElement,
	plan: SetupPlan,
	stream: Stream,
	publications: string[],
	initial: SetupOperation | undefined,
	delegated: WeakMap<HTMLElement, () => string[]>,
) {
	row.dataset.extraOperation = '';
	const name = text(row, 'Operation name', initial?.name);
	name.dataset.operationName = '';
	name.placeholder = 'publish-docs';
	const file = suggestedText(
		row,
		'Workflow filename',
		initial?.file ?? '',
		() => plan.workflows.map(workflow => workflow.file),
	);
	file.placeholder = 'publish-docs.yml';
	const evidence = () => plan.workflows.find(workflow => workflow.file === file.value);
	const job = suggestedText(row, 'Workflow job (optional)', initial?.job ?? '', () => evidence()?.jobs ?? []);
	const timing = select(row, 'Run this workflow', [
		['after', 'After other release operations succeed'],
		['backfill', 'On demand for an already published release'],
	], initial?.backfill ? 'backfill' : 'after');
	const prerequisites = element('fieldset');
	row.append(prerequisites);
	const names = () =>
		[
			...(stream.prepare ? ['prepare'] : []),
			'release',
			...plan.workflows.flatMap(workflow =>
				workflow.roles.filter(role => role.stream === stream.name).map(role => role.operation)
			),
			...Array.from(parent.querySelectorAll<HTMLInputElement>('[data-operation-name]'), input => input.value.trim()),
		].filter(value => value && value !== name.value);
	const dependencies = rowList(prerequisites, {
		field: 'needs',
		title: 'Wait for operations',
		add: 'Add prerequisite operation',
		remove: 'Remove prerequisite',
		values: initial?.needs,
	}, (part, previous) => {
		const dependency = suggestedText(part, 'Prerequisite operation', previous ?? '', names);
		const jobs = element('div');
		part.append(jobs);
		let readJobs: () => string[] = () => [];
		const refresh = () => {
			jobs.replaceChildren();
			const awaited = stream.operations?.find(entry => entry.name === dependency.value);
			const selected = dependency.value === previous ? initial?.needsJobs?.[previous] ?? [] : [];
			const offered = plan.workflows.find(workflow => workflow.file === awaited?.file)?.jobs ?? [];
			readJobs = offered.length || selected.length
				? checklist(jobs, 'Wait for specific jobs (optional)', offered, selected)
				: () => [];
		};
		refresh();
		dependency.addEventListener('change', refresh);
		return () =>
			dependency.value.trim()
				? Result.succeed({ name: dependency.value.trim(), jobs: readJobs() })
				: invalid('Choose a prerequisite operation.');
	});
	const showTiming = () => {
		prerequisites.hidden = prerequisites.disabled = timing.value === 'backfill';
	};
	timing.addEventListener('change', showTiming);
	showTiming();
	const published = checklist(
		row,
		'Publications reported by this workflow',
		publications,
		initial?.publications ?? [],
		packageLabel,
	);
	delegated.set(row, () => timing.value === 'backfill' ? [] : published());
	const commands = element('textarea');
	commands.rows = 3;
	commands.value = initial?.commands ?? '';
	label(row, 'Shell commands to run', commands);
	const more = element('details');
	more.append(element('summary', 'Workflow settings'));
	row.append(more);
	const triggers = select(
		more,
		'Existing workflow triggers',
		choices(existingTriggersChoices, value => existingTriggersSentences[value]),
		initial?.existingTriggers ?? defaultExistingTriggers,
	);
	const ref = text(more, 'Tag or branch that the workflow runs on (optional)', initial?.ref);
	ref.placeholder = 'refs/tags/v*';
	const tagPrefix = text(more, 'Version tag prefix (optional)', initial?.tagPrefix);
	const credentials = credentialEditor(more, initial?.credentials);
	const steps = rowList(more, {
		field: 'publicationSteps',
		title: 'Publishing steps',
		add: 'Map a publishing step',
		remove: 'Remove step mapping',
		values: initial && Object.entries(initial.publicationSteps),
	}, (part, entry) => {
		const publication = select(part, 'Publication to report', [
			['', 'Choose a publication'],
			...choices(publications, packageLabel),
		], entry?.[0] ?? '');
		const step = suggestedText(
			part,
			'Publishing step ID',
			entry?.[1] ?? '',
			() => evidence()?.steps.filter(step => !job.value || step.job === job.value).map(step => step.id) ?? [],
		);
		return () =>
			publication.value && step.value.trim()
				? Result.succeed<[string, string]>([publication.value, step.value.trim()])
				: invalid('Choose a publication and enter its publishing step ID.');
	});
	const removeBinaries = element('input');
	if (initial?.binaries) {
		removeBinaries.type = 'checkbox';
		label(more, 'Remove binary builds from this workflow', removeBinaries);
		hint(more, 'Configure binary builds in the main release workflow before previewing.');
	}
	return () => Result.gen(function*() {
		const parsed = safeDecode(configuredOperation, name.value.trim());
		if (!parsed.success || reservedOperations.some(reserved => reserved === parsed.data)) {
			return yield* invalid(
				'Give the operation a unique lowercase name, such as publish-docs. Prepare and release are reserved.',
			);
		}
		if (!file.value.trim()) return yield* invalid(`Choose a workflow filename for ${parsed.data}.`);
		if (!evidence() && !commands.value.trim() && !tagPrefix.value.trim()) {
			return yield* invalid(`Enter the shell commands to run in ${file.value.trim()}.`);
		}
		const backfill = timing.value === 'backfill';
		const needed = backfill ? [] : (yield* dependencies.read()) ?? [];
		if (!backfill && !needed.length) {
			return yield* invalid(`Choose an operation that must finish before ${parsed.data} runs.`);
		}
		const needs = needed.map(entry => entry.name);
		if (needs.includes(parsed.data)) return yield* invalid(`${parsed.data} cannot wait for itself.`);
		if (new Set(needs).size !== needs.length) return yield* invalid('Choose each prerequisite operation once.');
		const needsJobs = Object.fromEntries(
			needed.filter(entry => entry.jobs.length).map(entry => [entry.name, entry.jobs]),
		);
		const secrets = yield* credentials.read();
		const mapped = yield* record(yield* steps.read(), 'publishing step mapping');
		return {
			name: parsed.data,
			file: file.value.trim(),
			...(job.value.trim() ? { job: job.value.trim() } : {}),
			...(ref.value.trim() ? { ref: ref.value.trim() } : {}),
			...(backfill ? { backfill: true as const } : {}),
			needs,
			publications: published(),
			...(Object.keys(needsJobs).length ? { needsJobs } : {}),
			commands: commands.value,
			publicationSteps: mapped ?? {},
			existingTriggers: existingTriggersChoices.find(value => value === triggers.value) ?? defaultExistingTriggers,
			...(tagPrefix.value ? { tagPrefix: tagPrefix.value } : {}),
			...(secrets ? { credentials: secrets } : {}),
			...(initial?.binaries && !removeBinaries.checked ? { binaries: initial.binaries } : {}),
		};
	});
}

export function operationEditors(parent: HTMLElement, plan: SetupPlan, stream: Stream) {
	const publications = [...new Set([
		...packageCandidates(plan).map(pkg => pkg.id),
		...stream.packages,
		...stream.mustPublish,
		...(stream.operations ?? []).flatMap(entry => [...entry.publications, ...Object.keys(entry.publicationSteps)]),
		...Object.entries(stream.publicationNeeds ?? {}).flatMap(([id, needs]) => [id, ...needs]),
	])];
	const publicationNeeds = publicationOrder(parent, stream, publications);
	const delegated = new WeakMap<HTMLElement, () => string[]>();
	const rows = rowList(parent, {
		field: 'operations',
		title: 'Additional workflows',
		add: 'Add workflow',
		remove: 'Remove workflow',
		values: stream.operations,
	}, (row, initial) => operationRow(parent, row, plan, stream, publications, initial, delegated));
	hint(rows.box, 'Removing a workflow here takes it out of the release plan after the setup PR merges.');
	const operations = {
		read: () => rows.read().pipe(Result.flatMap(entries => {
			const names = entries?.map(entry => entry.name) ?? [];
			return new Set(names).size === names.length
				? Result.succeed(entries)
				: invalid('Give each operation a unique name.');
		})),
	};
	return {
		fields: { publicationNeeds, operations },
		delegatedPublications: () =>
			new Set(
				Array.from(rows.box.querySelectorAll<HTMLElement>('[data-extra-operation]')).flatMap(row =>
					delegated.get(row)?.() ?? []
				),
			),
		onChange(update: () => void) {
			rows.box.addEventListener('change', update);
			rows.box.addEventListener('input', event => {
				if (event.target === rows.box) update();
			});
		},
	};
}
