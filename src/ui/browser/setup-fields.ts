import { Result } from 'effect';
import type { BinaryBuild, BinaryRelease, BinaryTarget } from '@/domain/binary-platforms.ts';
import { binaryTargets, leftOut } from '@/domain/binary-platforms.ts';
import type { ReservedOperation } from '@/domain/release-operation.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import {
	defaultExistingTriggers,
	existingTriggersChoices,
	existingTriggersQuestion,
	existingTriggersSentences,
} from '@/domain/setup-terms.ts';
import { parseStreamName } from '@/domain/stream-name.ts';
import { generatedWorkflow } from '@/domain/workflow-setup.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Selection } from '@/setup/editing/commands.ts';
import {
	commandsOptional,
	preparationReasons,
	suggestedCommands,
	suggestedWorkflowFile,
} from '@/setup/editing/commands.ts';
import type { OfferedBinary } from '@/setup/editing/rules.ts';
import {
	binaryLabel,
	binaryTargetDefaults,
	binaryTicked,
	defaultExistingTriggersFor,
	distributionCommands,
	existingTriggersChoicesFor,
	generatedJob,
	inferredJob,
	keptDistributionCommands,
	offeredBinaries,
	publicationStepDefault,
} from '@/setup/editing/rules.ts';
import {
	existingWorkflowFile,
	generatedWorkflowFile,
	preparationJobInReleaseWorkflow,
	versionPrWithoutPreparationJob,
	workflowSourceChoiceValue,
	workflowSourceOfChoiceValue,
} from '@/setup/editing/workflow-source.ts';
import type { SetupWorkflow } from '@/setup/types.ts';
import { Refused } from '@/ui/browser/dom.ts';

import {
	credentialEditor,
	element,
	hint,
	issueText,
	label,
	option,
	select,
	text,
} from '@/ui/browser/setup-controls.ts';

interface BinaryEditor {
	read(): Result.Result<BinaryRelease | undefined, Refused>;
	refresh(): void;
}
function binaryEditor(
	parent: HTMLElement,
	plan: SetupPlan,
	selection: () => Selection,
	initial?: SetupWorkflow,
): BinaryEditor {
	const box = element('fieldset');
	box.dataset.field = 'binaries';
	box.append(element('legend', 'Release binaries'));
	hint(box, 'Beepboop builds each ticked binary for each ticked target and attaches the files to the GitHub release.');
	const list = element('div'), targetList = element('div');
	box.append(list, element('p', 'Targets'), targetList);
	parent.append(box);
	const ticked = new Map<string, boolean>();
	let offered: OfferedBinary[] = [];
	let targetsEdited = !!initial?.binaries;
	const targets = new Map<BinaryTarget, HTMLInputElement>(binaryTargets.map(target => {
		const input = element('input');
		input.type = 'checkbox';
		input.checked = initial?.binaries?.targets.includes(target) ?? false;
		input.addEventListener('change', () => {
			targetsEdited = true;
		});
		label(targetList, target, input);
		return [target, input];
	}));
	const checked = (build: BinaryBuild) => ticked.get(build.name) ?? binaryTicked(build, initial);
	return {
		refresh() {
			offered = offeredBinaries(plan, selection().packages.map(pkg => pkg.id), initial);
			list.replaceChildren();
			for (const { build, candidate } of offered) {
				const input = element('input');
				input.type = 'checkbox';
				input.checked = checked(build);
				input.addEventListener('change', () => {
					ticked.set(build.name, input.checked);
				});
				label(list, binaryLabel(build), input);
				const note = candidate && leftOut(candidate);
				if (note) hint(list, note);
			}
			if (!targetsEdited) {
				const defaults = binaryTargetDefaults(offered.filter(entry => checked(entry.build)), initial);
				for (const [target, input] of targets) input.checked = defaults.includes(target);
			}
			box.hidden = !offered.length;
		},
		read() {
			const builds = offered.filter(entry => checked(entry.build)).map(entry => entry.build);
			if (!builds.length) return Result.succeed(undefined);
			const chosen = [...targets].filter(([, input]) => input.checked).map(([target]) => target);
			return chosen.length
				? Result.succeed({ builds, targets: chosen })
				: Result.fail(new Refused({ message: 'Tick at least one binary target.' }));
		},
	};
}
export interface WorkflowEditor {
	read(): Result.Result<SetupWorkflow | undefined, Refused>;
	file(): string;
	isNew(): boolean;
	refresh(): void;
	onChange?: () => void;
}
export function workflow(
	parent: HTMLElement,
	role: ReservedOperation,
	plan: SetupPlan,
	selection: () => Selection,
	initial?: SetupWorkflow,
	publication?: WorkflowEditor,
): WorkflowEditor {
	const preparing = role === prepareOperation;
	const box = element('fieldset');
	box.dataset.workflowRole = role;
	box.dataset.field = role;
	const heading = element('legend', preparing ? 'Prepare the new version' : 'Publish packages');
	box.append(heading);
	hint(
		box,
		preparing
			? 'Choose how to update version files and run preparation checks.'
			: 'Choose the GitHub Actions workflow Beepboop dispatches for a release.',
	);
	const known = initial && plan.workflows.find(w => w.file === initial.file);
	const pairedInitially = preparing && initial && initial.file === publication?.file();
	const preparationChoices: [string, string][] = [
		[
			workflowSourceChoiceValue(versionPrWithoutPreparationJob),
			'Beepboop updates the version files directly (no preparation job)',
		],
		[workflowSourceChoiceValue(preparationJobInReleaseWorkflow), 'Add a preparation job to the release workflow'],
	];
	const initialSource = pairedInitially
		? preparationJobInReleaseWorkflow
		: known
		? existingWorkflowFile(initial.file)
		: initial || !preparing
		? generatedWorkflowFile
		: versionPrWithoutPreparationJob;
	const file = select(box, preparing ? 'How should release changes be prepared?' : 'Release workflow', [
		...(preparing ? preparationChoices : []),
		[
			workflowSourceChoiceValue(generatedWorkflowFile),
			preparing ? 'Create a separate preparation workflow' : 'Create a release workflow',
		],
		...plan.workflows.map((w): [string, string] => [workflowSourceChoiceValue(existingWorkflowFile(w.file)), w.file]),
	], workflowSourceChoiceValue(initialSource));
	const source = () => workflowSourceOfChoiceValue(file.value);
	const existingFile = () => {
		const chosen = source();
		return chosen.kind === 'existing-workflow-file' ? chosen.file : undefined;
	};
	const existingEvidence = () => {
		const chosen = existingFile();
		return chosen === undefined ? undefined : plan.workflows.find(w => w.file === chosen);
	};
	file.dataset.field = 'file';
	let modeEdited = !!initial, filenameEdited = !!initial && !known;
	const explanation = hint(box, '');
	const controls = element('div');
	box.append(controls);
	const filename = text(controls, 'Workflow file (you can rename it)', initial?.file ?? '');
	filename.pattern = '[A-Za-z0-9_\\-]+\\.ya?ml';
	const job = select(
		controls,
		preparing ? 'Which job prepares the release?' : 'Which job publishes these packages?',
		[],
		'',
	);
	job.dataset.field = 'job';
	const jobSlot = element('div');
	if (job.parentElement) jobSlot.append(job.parentElement);
	controls.append(jobSlot);
	const jobHelp = hint(controls, '');
	const jobOverride = element('details');
	jobOverride.append(element('summary', 'Choose a different job (optional)'));
	controls.append(jobOverride);
	const existingTriggers = select(
		controls,
		existingTriggersQuestion,
		existingTriggersChoicesFor(initial?.existingTriggers ?? defaultExistingTriggers).map((
			value,
		): [string, string] => [value, existingTriggersSentences[value]]),
		defaultExistingTriggers,
	);
	let existingTriggersEdited = false;
	existingTriggers.dataset.field = 'existingTriggers';
	const triggerHelp = hint(
		controls,
		'Replacing triggers stops this workflow from running automatically on pushes or tags. Preview shows the exact changes.',
	);
	const mappings = element('div');
	mappings.dataset.field = 'publicationSteps';
	controls.append(mappings);
	const commandBox = element('div');
	const commands = element('textarea');
	commands.rows = 4;
	commands.dataset.field = 'commands';
	commands.spellcheck = false;
	commands.placeholder = preparing
		? 'For example: ./scripts/check-release.sh'
		: 'For example: ./scripts/publish.sh';
	commands.value = initial?.commands ?? '';
	label(
		commandBox,
		preparing
			? 'Shell commands to update lockfiles and check the release'
			: 'Shell commands that publish the selected packages',
		commands,
	);
	hint(
		commandBox,
		`Write shell commands, one per line. GitHub Actions runs them in Bash after checking out the release commit.${
			preparing ? '' : ' A lone beepboop publish line publishes Cargo, npm and PyPI packages through Beepboop.'
		} Do not paste workflow YAML here.`,
	);
	const commandNotice = hint(commandBox, '');
	controls.append(commandBox);
	const extras = element('div');
	controls.append(extras);
	const tagPrefix = preparing ? undefined : text(extras, 'Version tag prefix (optional)', initial?.tagPrefix ?? '');
	if (tagPrefix) tagPrefix.dataset.field = 'tagPrefix';
	const credentials = credentialEditor(extras, initial?.credentials);
	const binaries = preparing ? undefined : binaryEditor(extras, plan, selection, initial);
	let commandsEdited = !!initial?.commands;
	const mappingValues = new Map<string, string>();
	let mappingControls = new Map<string, HTMLSelectElement>();
	parent.append(box);
	const editor: WorkflowEditor = {
		file: () => {
			const chosen = source();
			switch (chosen.kind) {
				case 'version-pr-without-preparation-job':
					return '';
				case 'preparation-job-in-release-workflow':
					return publication?.file() ?? '';
				case 'generated-workflow-file':
					return filename.value;
				case 'existing-workflow-file':
					return chosen.file;
			}
		},
		isNew: () => source().kind === 'generated-workflow-file',
		refresh: () => {},
		read: () => {
			if (preparing && source().kind === 'version-pr-without-preparation-job') return Result.succeed(undefined);
			if (source().kind === 'existing-workflow-file' && !job.value) {
				return Result.fail(new Refused({ message: 'Choose which job to use in this workflow.' }));
			}
			if (commands.required && !commands.value.trim()) {
				return Result.fail(
					new Refused({
						message: preparing
							? 'Enter the shell commands that prepare and check the release.'
							: 'Enter the shell commands that publish these packages.',
					}),
				);
			}
			return Result.gen(function*() {
				const chosen = selectedJob();
				const kept = initial?.file === editor.file() ? initial : undefined;
				const savedJob = kept?.job === chosen ? kept : undefined;
				const publicationSteps = !mappingControls.size && savedJob
					? Object.fromEntries(
						selection().packages.flatMap(pkg => {
							const step = savedJob.publicationSteps[pkg.id];
							return step ? [[pkg.id, step]] : [];
						}),
					)
					: Object.fromEntries(
						[...mappingControls].filter(([, control]) => control.value).map(([id, control]) => [id, control.value]),
					);
				const secrets = credentials.box.disabled ? undefined : yield* credentials.read();
				const built = binaries ? yield* binaries.read() : undefined;
				const parsed = safeDecode(generatedWorkflow, {
					file: editor.file(),
					job: chosen,
					existingTriggers: existingTriggers.disabled
						? kept?.existingTriggers ?? defaultExistingTriggers
						: existingTriggersChoices.find(value => value === existingTriggers.value) ?? defaultExistingTriggers,
					commands: commands.disabled ? savedJob?.commands ?? '' : commands.value,
					publicationSteps,
					...(secrets === undefined ? {} : { credentials: secrets }),
					...(tagPrefix?.value ? { tagPrefix: tagPrefix.value } : {}),
					...(built ? { binaries: built } : {}),
				});
				return parsed.success
					? parsed.data
					: yield* Result.fail(new Refused({ message: `${role}: ${issueText(parsed.error)}` }));
			});
		},
	};
	function selectedJob(): string {
		const chosen = source().kind;
		if (chosen !== 'generated-workflow-file' && chosen !== 'preparation-job-in-release-workflow') return job.value;
		const evidence = plan.workflows.find(w => w.file === editor.file());
		return inferredJob(role, parseStreamName(selection().name), editor.file(), evidence, initial) ?? generatedJob(role);
	}
	const visible = (control: HTMLElement & { disabled: boolean }, show: boolean) => {
		if (control.parentElement) control.parentElement.hidden = !show;
		control.disabled = !show;
	};
	function refreshCommands() {
		const evidence = plan.workflows.find(w => w.file === editor.file());
		const integrated = preparing
			? evidence?.preparationJobs.includes(selectedJob())
			: evidence?.reportingJobs.includes(selectedJob());
		const needsCommands = !preparing && selection().actionRelease === 'distribution' || !integrated
				&& (preparing || !mappingControls.size || [...mappingControls.values()].some(control => !control.value));
		commandBox.hidden = !needsCommands;
		commands.disabled = !needsCommands;
		const configured = initial?.file === editor.file() && initial.job === selectedJob() ? initial : undefined;
		credentials.box.hidden = !preparing && commands.disabled && !selection().packages.length
			&& !configured?.commands && !configured?.credentials;
		credentials.box.disabled = credentials.box.hidden;
		const optional = commandsOptional(role, selection(), plan);
		commands.required = needsCommands && !optional
			&& (preparing || selection().actionRelease !== 'source' && selection().packages.length > 0);
		if (!commandsEdited) {
			commands.value = !preparing && selection().actionRelease === 'distribution'
				? keptDistributionCommands(initial)
					?? distributionCommands(
						initial,
						plan.actionReleaseOffer?.commands ?? '',
						suggestedCommands(role, selection(), plan),
					)
				: suggestedCommands(role, selection(), plan);
		}
		commandNotice.textContent = commandsEdited
			? ''
			: commands.value
			? 'Suggested commands for these packages. Review and edit them to match your project.'
			: optional
			? 'Go modules publish through Git tags. Leave this blank unless you need extra steps.'
			: 'Use the same commands you would run locally to prepare or publish this project.';
	}
	function refreshMappings() {
		mappingControls = new Map();
		mappings.replaceChildren();
		const chosenFile = existingFile();
		const evidence = existingEvidence();
		const steps = evidence?.steps.filter(step => step.job === job.value) ?? [];
		if (
			!preparing && chosenFile !== undefined && evidence && job.value && !evidence.reportingJobs.includes(job.value)
			&& steps.length
		) {
			hint(
				mappings,
				'Select the existing publishing step for each package, or add shell commands below. A step is an entry in the selected GitHub Actions job.',
			);
			for (const pkg of selection().packages) {
				const control = select(
					mappings,
					`Publishing step for ${pkg.name}`,
					[
						['', 'Add shell commands below'],
						...steps.map((step): [string, string] => [step.id, step.label]),
					],
					mappingValues.get(pkg.id)
						?? publicationStepDefault(pkg.id, chosenFile, job.value, steps, selection().packages.length, initial),
				);
				mappingControls.set(pkg.id, control);
				control.addEventListener('change', () => {
					mappingValues.set(pkg.id, control.value);
					refreshCommands();
				});
			}
		}
		refreshCommands();
	}
	function refresh() {
		if (!preparing) heading.textContent = selection().packages.length ? 'Publish packages' : 'Run the release workflow';
		const reasons = preparationReasons(plan, selection());
		const preferredPreparation = () =>
			!reasons.length
				? versionPrWithoutPreparationJob
				: publication?.isNew()
				? preparationJobInReleaseWorkflow
				: generatedWorkflowFile;
		if (preparing && !modeEdited) file.value = workflowSourceChoiceValue(preferredPreparation());
		const same = [...file.options].find(option =>
			option.value === workflowSourceChoiceValue(preparationJobInReleaseWorkflow)
		);
		if (same) same.disabled = !publication?.isNew() && !(pairedInitially && publication?.file() === initial?.file);
		if (same?.disabled && source().kind === 'preparation-job-in-release-workflow') {
			file.value = workflowSourceChoiceValue(reasons.length ? generatedWorkflowFile : versionPrWithoutPreparationJob);
		}
		const chosen = source().kind;
		const managed = preparing && chosen === 'version-pr-without-preparation-job';
		const shared = chosen === 'preparation-job-in-release-workflow', creating = chosen === 'generated-workflow-file';
		controls.hidden = managed;
		for (const control of controls.querySelectorAll('input,select,textarea')) {
			if (
				control instanceof HTMLInputElement || control instanceof HTMLSelectElement
				|| control instanceof HTMLTextAreaElement
			) control.disabled = managed;
		}
		explanation.textContent = managed
			? reasons.length
				? `${reasons.join(' ')} Choose a preparation job above to handle this.`
				: 'Beepboop edits the version files itself. Only the release workflow is needed.'
			: shared
			? 'This workflow has separate jobs to prepare the new version and publish it.'
			: preparing
			? 'Use a job that updates lockfiles and checks the proposed versions.'
			: creating
			? 'A release job and the Beepboop integration will be generated automatically.'
			: !selection().packages.length && tagPrefix?.value
			? 'This job pushes the version tag.'
			: 'Keep the commands from the existing workflow.';
		explanation.dataset.tone = managed && reasons.length ? 'error' : 'info';
		visible(filename, creating && !managed);
		filename.required = creating && !managed;
		if (!filenameEdited && creating) filename.value = suggestedWorkflowFile(role, selection(), plan);
		const chosenFile = existingFile();
		const evidence = existingEvidence();
		const previousJob = job.value;
		job.replaceChildren(option('', 'Choose a job'), ...(evidence?.jobs ?? []).map(value => option(value, value)));
		const inferred = chosenFile === undefined
			? undefined
			: inferredJob(role, parseStreamName(selection().name), chosenFile, evidence, initial);
		job.value = evidence?.jobs.includes(previousJob) ? previousJob : inferred ?? '';
		const multiple = (evidence?.jobs.length ?? 0) > 1;
		const override = !managed && !creating && !shared && !!inferred && multiple;
		jobOverride.hidden = !override;
		if (job.parentElement) (override ? jobOverride : jobSlot).append(job.parentElement);
		visible(job, !managed && !creating && !shared && multiple);
		job.required = !job.disabled;
		jobHelp.hidden = managed || creating || shared;
		jobHelp.textContent = job.value
			? `Using the ${job.value} job from ${chosenFile}.`
			: 'A job is a named group of steps in this workflow. Choose the job that performs this part of the release.';
		const automatic = evidence?.events.some(event => event !== 'workflow_dispatch') ?? false;
		if (!existingTriggersEdited) {
			existingTriggers.value = chosenFile === undefined
				? defaultExistingTriggers
				: defaultExistingTriggersFor(chosenFile, initial);
		}
		visible(existingTriggers, !managed && !creating && !shared && automatic);
		triggerHelp.hidden = existingTriggers.disabled;
		binaries?.refresh();
		if (!managed) refreshMappings();
		else {
			commands.required = false;
			filename.required = false;
			job.required = false;
			commandBox.hidden = true;
			mappings.replaceChildren();
			mappingControls.clear();
		}
	}
	editor.refresh = refresh;
	file.addEventListener('change', () => {
		modeEdited = true;
		refresh();
		editor.onChange?.();
	});
	filename.addEventListener('input', () => {
		filenameEdited = true;
		editor.onChange?.();
	});
	commands.addEventListener('input', () => {
		commandsEdited = true;
	});
	existingTriggers.addEventListener('change', () => {
		existingTriggersEdited = true;
	});
	job.addEventListener('change', () => {
		jobHelp.textContent = job.value
			? `Using the ${job.value} job from ${existingFile()}.`
			: 'Choose the job that performs this part of the release.';
		refreshMappings();
	});
	refresh();
	return editor;
}
