import { Effect, Result } from 'effect';
import { routes } from '@/contract/routes.ts';
import { packageLabel } from '@/domain/package-label.ts';
import { prepareOperation, releaseOperation } from '@/domain/release-operation.ts';
import { configurableStarts } from '@/domain/release-start.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import {
	actionReleaseKind,
	emptySetupStream,
	setupChoicesReadableCodec,
	setupStream,
	unusedAddedSetupStreamName,
} from '@/domain/setup-choices-and-requests.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import { bootstrapCredentialProblem } from '@/domain/setup-plan.ts';
import type { PublishWhen, VersionLanding, VersionPrMerge, VersionScope } from '@/domain/setup-terms.ts';
import {
	defaultPublishWhen,
	defaultVersionLanding,
	publishWhens,
	versionLandings,
	versionLandsQuestion,
	versionPrMergeQuestion,
	versionPrMerges,
	versionScopeQuestion,
	versionScopeSentences,
	versionScopes,
} from '@/domain/setup-terms.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { defaultStreamName } from '@/domain/stream-name.ts';
import { githubWebUrl } from '@/github/origins.ts';
import { encodeSync, safeDecode } from '@/kernel/schema/structs.ts';
import { httpLinks } from '@/kernel/text/links.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { githubHref } from '@/publication/domain/links.ts';
import {
	chosenMerge,
	chosenPublishWhen,
	chosenVersionLanding,
	packageCandidates,
	versionScopeChoicesFor,
} from '@/setup/editing/rules.ts';
import { api } from '@/ui/browser/api.ts';
import { feedbackFor, find, Refused, refuse, show } from '@/ui/browser/dom.ts';
import { element, hint, issueText, label, select, text } from '@/ui/browser/setup-controls.ts';
import { workflow } from '@/ui/browser/setup-fields.ts';
import { operationEditors } from '@/ui/browser/setup-operations.ts';
import { versionEditors } from '@/ui/browser/setup-version.ts';

const landingLabels: Record<VersionLanding, string> = {
	'via-version-pr': 'Open a version pull request',
	'via-direct-commit': 'Push a signed commit directly',
};
const mergeLabels: Record<VersionPrMerge, string> = {
	manual: 'I merge the pull request',
	squash: 'GitHub auto-merges with squash',
	merge: 'GitHub auto-merges with a merge commit',
	rebase: 'GitHub auto-merges with rebase',
};
const publishingLabels: Record<PublishWhen, string> = {
	'approved-in-beepboop': 'Wait for approval in Beepboop',
	'version-pr-merged': 'Publish after the version pull request merges and checks pass',
	'version-commit-pushed': 'Publish after a signed version commit passes checks',
};

const sessions = new WeakMap<
	HTMLFormElement,
	{
		plan: SetupPlan;
		refreshOffers: (plan: SetupPlan) => void;
		choices: () => Result.Result<SetupChoices, Refused>;
		revision: number;
		reviewed?: string;
		takeOver?: string;
	}
>();
function editor(form: HTMLFormElement, plan: SetupPlan) {
	form.replaceChildren();
	form.append(
		element('h3', 'Set up releases'),
		element(
			'p',
			'Preview the changes before opening or updating the setup PR. Merging the PR applies the release settings.',
		),
	);
	const streams = element('div');
	form.append(streams);
	const readers: (() => Result.Result<SetupChoices['streams'][number] | undefined, Refused>)[] = [];
	const advanced = element('details');
	advanced.append(element('summary', 'Advanced settings'));
	const revision = text(advanced, 'Actions revision override (optional)', plan.choices.actionsRevision ?? '');
	revision.dataset.field = 'actionsRevision';
	hint(
		advanced,
		'Normally leave this empty. Generated workflows use the current compatible v1 Actions release. Override it only when deliberately testing another revision.',
	);
	const streamNames: StreamName[] = [];
	const add = (value: SetupChoices['streams'][number]) => {
		streamNames.push(value.name);
		const box = element('fieldset');
		box.append(
			element(
				'legend',
				value.name === defaultStreamName && plan.choices.streams.length === 1
					? 'Packages to release'
					: `Release stream: ${value.name}`,
			),
		);
		const enabled = element('input');
		enabled.type = 'checkbox';
		enabled.checked = true;
		if (plan.choices.streams.length > 1 || readers.length > 0) label(box, 'Include this release stream', enabled);
		const body = element('fieldset');
		body.className = 'setup-group-body';
		box.append(body);
		const selected = packageCandidates(plan).map(pkg => {
			const input = element('input');
			input.type = 'checkbox';
			input.checked = value.packages.includes(pkg.id);
			label(body, `${pkg.name} (${pkg.manifest})`, input);
			return { input, pkg };
		});
		body.dataset.field = 'packages mustPublish';
		const distributionChoice: [string, string] = [
			'distribution',
			'Publish generated files on version refs only',
		];
		const action = plan.actionReleaseOffer
			? select(body, 'GitHub Action release refs', [
				['', 'Use current release settings'],
				['source', 'Immutable patch GitHub Releases and mutable major/minor refs'],
				...(plan.actionReleaseOffer.files.length ? [distributionChoice] : []),
			], value.actionRelease?.kind ?? '')
			: undefined;
		if (action) action.dataset.field = 'actionRelease';
		const distributionFiles = action
			? text(
				body,
				'Distribution files (comma-separated; review entry points and add every runtime asset, chunk and license)',
				value.actionRelease?.kind === 'distribution'
					? value.actionRelease.files.join(', ')
					: plan.actionReleaseOffer?.files.join(', ') ?? '',
			)
			: undefined;
		if (action) {
			hint(
				body,
				`Detected ${
					plan.actionReleaseOffer?.manifests.join(', ')
				}. Enable immutable Releases in repository settings before publishing. Review build commands and tool setup for generated files; publication requires permission to update the default branch with an ours merge.`,
			);
		}
		const observing = element('input');
		observing.dataset.field = 'observe';
		observing.type = 'checkbox';
		observing.checked = !!value.observe?.length;
		observing.disabled = !value.observe?.length;
		const observers = value.observe ?? [];
		label(body, 'Use existing workflow triggers', observing).hidden = !observers.length;
		const observedWorkflows = element('ul');
		observedWorkflows.className = 'observed-workflows';
		body.append(observedWorkflows);
		const showObservers = () => {
			observedWorkflows.hidden = !observing.checked;
			observedWorkflows.replaceChildren(...observers.map(entry => {
				const item = element('li');
				const publications = entry.publications.filter(id =>
					!selected.some(({ pkg, input }) => pkg.id === id && !input.checked)
				);
				item.append(element('strong', entry.file), document.createTextNode(entry.ref ? ` on ${entry.ref}` : ''));
				item.append(element(
					'small',
					publications.length
						? `Tracks publication of ${publications.map(packageLabel).join(', ')}`
						: 'Tracks workflow runs',
				));
				return item;
			}));
		};
		observing.addEventListener('change', showObservers);
		for (const { input } of selected) input.addEventListener('change', showObservers);
		showObservers();
		const groupAdvanced = element('details');
		groupAdvanced.append(element('summary', 'Versioning and stream settings'));
		const name = text(groupAdvanced, 'Release stream name', value.name);
		name.dataset.field = 'name';
		name.required = true;
		name.pattern = '[a-z][a-z0-9\\-]{0,63}';
		hint(groupAdvanced, 'A release stream is a set of packages released together. Most repositories only need one.');
		const scope = (entry: VersionScope): [string, string] => [entry, versionScopeSentences[entry]];
		const versionScope = select(
			groupAdvanced,
			versionScopeQuestion,
			versionScopeChoicesFor(value.versionScope).map(scope),
			value.versionScope,
		);
		versionScope.dataset.field = 'versionScope';
		hint(groupAdvanced, 'Choose the actual version when preparing a release. Setup does not change package versions.');
		const releasing = element('fieldset');
		releasing.append(element('legend', 'How a release starts and publishes'));
		const repositoryPolicy = plan.repositoryPolicies?.[value.name];
		const inheritedStarts = repositoryPolicy?.startFrom ?? [];
		const startOptions = element('div');
		releasing.append(startOptions);
		const starts = configurableStarts.map(channel => {
			const input = element('input');
			input.type = 'checkbox';
			input.value = channel;
			input.dataset.field = 'startFrom';
			input.checked = (value.startFrom ?? inheritedStarts).includes(channel);
			label(startOptions, 'Allow releases to start from GitHub Actions', input);
			return { channel, input };
		});
		hint(
			startOptions,
			'Starting a release from the dashboard, CLI or enabled workflow authorizes publication once the version lands and checks pass.',
		);
		const refreshStarts = () => {
			startOptions.hidden = versionScope.value === 'per-package';
			for (const { input } of starts) input.disabled = startOptions.hidden;
		};
		versionScope.addEventListener('change', refreshStarts);
		refreshStarts();
		const repositoryLanding = repositoryPolicy?.versionLands ?? defaultVersionLanding;
		const repositoryWhen = repositoryPolicy?.publishWhen ?? defaultPublishWhen;
		const repositoryMerge = repositoryPolicy?.versionPrMerge ?? 'manual';
		const versionLands = select(releasing, versionLandsQuestion, [
			...(value.versionLands
				? []
				: [['', `Use repository setting (${landingLabels[repositoryLanding]})`]] as [string, string][]),
			...versionLandings.map((entry): [string, string] => [entry, landingLabels[entry]]),
		], value.versionLands ?? '');
		versionLands.dataset.field = 'versionLands';
		const usesDirectCommit = () =>
			(chosenVersionLanding(versionLands.value) ?? repositoryLanding) === 'via-direct-commit';
		const inheritsMerge = !value.versionPrMerge && repositoryMerge !== 'manual';
		const merging = select(
			releasing,
			versionPrMergeQuestion,
			[
				...(inheritsMerge
					? [['', `Use repository setting (${mergeLabels[repositoryMerge]})`]] as [string, string][]
					: []),
				...versionPrMerges.map((entry): [string, string] => [entry, mergeLabels[entry]]),
			],
			value.versionPrMerge ?? (inheritsMerge ? '' : 'manual'),
		);
		merging.dataset.field = 'versionPrMerge';
		const publishWhen = select(releasing, 'When a version changes without a release start', [
			['', 'Choose when to publish'],
			...publishWhens.map((entry): [string, string] => [entry, publishingLabels[entry]]),
		], value.publishWhen ?? '');
		publishWhen.dataset.field = 'publishWhen';
		const afterMerge = [...publishWhen.options].find(option => option.value === 'version-pr-merged');
		const existingDirect = (value.versionLands ?? repositoryLanding) === 'via-direct-commit';
		const existingDirectMerge = existingDirect && value.publishWhen === 'version-pr-merged';
		let restoreMergePublication = false;
		const refreshLanding = () => {
			const direct = usesDirectCommit();
			merging.disabled = direct;
			if (merging.parentElement) merging.parentElement.hidden = direct;
			if (afterMerge) {
				const unavailable = direct && !existingDirectMerge;
				afterMerge.disabled = unavailable;
				afterMerge.hidden = unavailable;
				afterMerge.textContent = direct && existingDirectMerge
					? 'Require approval for direct version commits'
					: publishingLabels['version-pr-merged'];
				if (unavailable && publishWhen.value === afterMerge.value) {
					publishWhen.value = '';
					restoreMergePublication = true;
				} else if (!direct && restoreMergePublication && !publishWhen.value) {
					publishWhen.value = afterMerge.value;
				}
				if (!direct) restoreMergePublication = false;
			}
			const inheritedMerge = !value.publishWhen && repositoryWhen === 'version-pr-merged';
			publishWhen.required = !!value.publishWhen || restoreMergePublication
				|| (direct && inheritedMerge && !existingDirect);
			const unspecified = publishWhen.options[0];
			if (unspecified) {
				const rule = direct && inheritedMerge
					? 'Direct version commits wait for approval'
					: publishingLabels[repositoryWhen];
				unspecified.textContent = publishWhen.required ? 'Choose when to publish' : `Use repository setting (${rule})`;
			}
		};
		versionLands.addEventListener('change', refreshLanding);
		refreshLanding();
		body.append(releasing);
		const versionFields = versionEditors(groupAdvanced, plan, value);
		const extraWorkflows = operationEditors(groupAdvanced, plan, value);
		const advancedFields = Object.entries({ ...versionFields, ...extraWorkflows.fields });
		const selection = () => ({
			name: name.value,
			actionRelease: safeDecode(actionReleaseKind, action?.value).data,
			packages: selected.filter(entry => entry.input.checked).map(entry => entry.pkg),
		});
		const published = () => {
			const chosen = selection();
			const observed = observing.checked ? value.observe ?? [] : [];
			const delegated = extraWorkflows.delegatedPublications();
			return {
				...chosen,
				packages: chosen.packages.filter(pkg =>
					!delegated.has(pkg.id) && !observed.some(entry => entry.publications.includes(pkg.id))
				),
			};
		};
		const publishing = workflow(body, 'release', plan, published, value.release);
		extraWorkflows.onChange(publishing.refresh);
		const preparing = workflow(body, 'prepare', plan, selection, value.prepare, publishing);
		action?.addEventListener('change', () => {
			publishing.refresh();
			preparing.refresh();
		});
		publishing.onChange = () => preparing.refresh();
		for (const { input } of selected) {
			input.addEventListener('change', () => {
				publishing.refresh();
				preparing.refresh();
			});
		}
		name.addEventListener('input', () => {
			publishing.refresh();
			preparing.refresh();
		});
		const kept = (role: string | undefined) =>
			!observing.checked || role === prepareOperation && !!value.prepare
			|| role === releaseOperation && !!value.release;
		const pickers = () => [...body.querySelectorAll<HTMLFieldSetElement>('fieldset[data-workflow-role]')];
		const showPickers = () => {
			releasing.hidden = !kept(releaseOperation);
			releasing.disabled = releasing.hidden;
			for (const picker of pickers()) {
				picker.hidden = !kept(picker.dataset.workflowRole);
				picker.disabled = !kept(picker.dataset.workflowRole);
			}
		};
		observing.addEventListener('change', () => {
			showPickers();
			publishing.refresh();
			preparing.refresh();
		});
		showPickers();
		body.append(groupAdvanced);
		enabled.addEventListener('change', () => {
			body.disabled = !enabled.checked;
		});
		streams.append(box);
		readers.push(() =>
			Result.gen(function*() {
				if (!enabled.checked) return undefined;
				const ticked = selection().packages.map(pkg => pkg.id);
				const packages = [
					...value.packages.filter(id => ticked.includes(id)),
					...ticked.filter(id => !value.packages.includes(id)),
				];
				const scoped = versionScopes.find(entry => entry === versionScope.value) ?? 'one-for-stream';
				const publishWhenChosen = releasing.disabled ? undefined : chosenPublishWhen(publishWhen.value);
				const landing = releasing.disabled ? undefined : chosenVersionLanding(versionLands.value);
				if (
					!releasing.disabled && (!publishWhenChosen && publishWhen.required
						|| usesDirectCommit() && !existingDirectMerge && publishWhenChosen === 'version-pr-merged')
				) {
					return yield* Result.fail(
						new Refused({ message: 'Choose when to publish versions changed outside a release start.' }),
					);
				}
				const merge = releasing.disabled || usesDirectCommit()
					? undefined
					: chosenMerge(merging.value, value.versionPrMerge ?? (inheritsMerge ? repositoryMerge : undefined));
				const started = starts.filter(({ input }) => !releasing.disabled && !input.disabled && input.checked).map(
					entry => entry.channel,
				);
				const bootstrap = grants.filter(grant => grant.stream === name.value && grant.input.checked).map(grant =>
					grant.request
				);
				const extra: Record<string, unknown> = {
					...(bootstrap.length ? { bootstrap } : {}),
					...(action?.value === 'source'
						? { actionRelease: { kind: 'source' } }
						: action?.value === 'distribution'
						? {
							actionRelease: {
								kind: 'distribution',
								files: distributionFiles?.value.split(',').map(file => file.trim()).filter(Boolean),
							},
						}
						: {}),
					...(publishWhenChosen ? { publishWhen: publishWhenChosen } : {}),
					...(landing ? { versionLands: landing } : {}),
					...(merge ? { versionPrMerge: merge } : {}),
					...(value.startFrom
							|| configurableStarts.some(channel => started.includes(channel) !== inheritedStarts.includes(channel))
						? { startFrom: started }
						: {}),
				};
				for (const [field, editor] of advancedFields) {
					const entered = yield* editor.read();
					if (entered !== undefined) extra[field] = entered;
				}
				const checked = (stream: Record<string, unknown>) => {
					const parsed = safeDecode(setupStream, { ...extra, ...stream });
					return parsed.success
						? Result.succeed(parsed.data)
						: Result.fail(new Refused({ message: `${name.value}: ${issueText(parsed.error)}` }));
				};
				const watched = (observed: NonNullable<typeof value.observe>) =>
					observed.map(entry => ({
						...entry,
						publications: entry.publications.filter(id =>
							packages.includes(id) || !selected.some(offered => offered.pkg.id === id)
						),
					}));
				const observed = observing.checked && value.observe?.length ? value.observe : undefined;
				if (observed && !value.release) {
					const unchecked = observed.every(entry => entry.publications.length === 0);
					const delegated = extraWorkflows.delegatedPublications();
					const unobserved = packages.filter(id =>
						!delegated.has(id) && !observed.some(entry => entry.publications.includes(id))
						&& !(unchecked && value.packages.includes(id))
					);
					if (unobserved.length) {
						return yield* Result.fail(
							new Refused({
								message: `${unobserved.join(', ')} ${
									unobserved.length === 1 ? 'is' : 'are'
								} not published by the observed workflows. Deselect ${
									unobserved.length === 1 ? 'it' : 'them'
								} or clear the observation option.`,
							}),
						);
					}
				}
				if (!observed && !packages.length && !action?.value) {
					return yield* Result.fail(new Refused({ message: 'Select at least one package to release.' }));
				}
				const prepare = kept('prepare') ? yield* preparing.read() : undefined;
				const releaseWorkflow = kept('release') ? yield* publishing.read() : undefined;
				return yield* checked({
					name: name.value,
					packages,
					mustPublish: observed
						? [
							...value.mustPublish.filter(id => packages.includes(id)),
							...packages.filter(id => !value.packages.includes(id) && !value.mustPublish.includes(id)),
						]
						: packages,
					versionScope: scoped,
					...(prepare ? { prepare } : {}),
					...(releaseWorkflow ? { release: releaseWorkflow } : {}),
					...(observed ? { observe: watched(observed) } : {}),
				});
			})
		);
	};
	plan.choices.streams.forEach(add);
	const addButton = element('button', 'Add another release stream');
	addButton.type = 'button';
	addButton.addEventListener('click', () => {
		add(emptySetupStream(unusedAddedSetupStreamName(streamNames)));
		invalidate();
	});
	advanced.append(addButton);
	form.append(advanced);
	const preview = element('button', 'Preview release setup');
	preview.value = 'preview';
	preview.setAttribute('aria-label', `Preview release setup for ${plan.repository}`);
	const apply = element('button', 'Open or update setup PR');
	apply.setAttribute('aria-label', `Open or update setup PR for ${plan.repository}`);
	apply.value = 'apply';
	apply.disabled = true;
	const takeOver = element('button', 'Force-push setup branch');
	takeOver.className = 'danger';
	takeOver.setAttribute('aria-describedby', `setup-warning-${crypto.randomUUID()}`);
	takeOver.setAttribute('aria-label', `Force-push setup branch for ${plan.repository}`);
	takeOver.value = 'takeover';
	takeOver.hidden = true;
	const result = element('div');
	result.className = 'setup-result';
	result.setAttribute('aria-live', 'polite');
	const access = element('div');
	access.dataset.field = 'bootstrap';
	form.append(access, preview, apply, result, takeOver);
	const renderOffers = (proposal: SetupPlan) => {
		access.replaceChildren();
		if (proposal.bootstrapOffers?.length) {
			hint(
				access,
				'First publication needs a registry token. After publishing, configure trusted publishing for the next release. Beepboop retires temporary access once it verifies trusted publishing for every covered package.',
			);
		}
		return (proposal.bootstrapOffers ?? []).map(offer => {
			const { stream, operation, manager, alias, packages, stored } = offer;
			const input = element('input');
			input.type = 'checkbox';
			input.disabled = !stored;
			const selected = proposal.choices.streams.find(entry => entry.name === stream);
			input.checked = stored
				&& !!selected?.bootstrap?.some(entry =>
					entry.operation === operation && entry.manager === manager && entry.alias === alias
				);
			label(
				access,
				`Allow ${stream}/${operation} to use ${alias} for first publication of ${packages.join(', ')}`,
				input,
			);
			if (!stored) hint(access, bootstrapCredentialProblem(offer));
			return { stream, input, request: { operation, manager, alias } };
		});
	};
	let grants = renderOffers(plan);
	feedbackFor(form);
	const choices = (): Result.Result<SetupChoices, Refused> =>
		Result.all(readers.map(read => read())).pipe(Result.map(streams => ({
			streams: streams.filter((stream): stream is NonNullable<typeof stream> => stream !== undefined),
			...(revision.value ? { actionsRevision: revision.value } : {}),
		})));
	sessions.set(form, {
		revision: 0,
		plan,
		choices,
		refreshOffers: proposal => {
			grants = renderOffers(proposal);
		},
	});
	function invalidate() {
		const session = sessions.get(form);
		if (session) {
			session.revision++;
			delete session.reviewed;
			delete session.takeOver;
		}
		apply.disabled = true;
		takeOver.hidden = true;
		if (result.childNodes.length) {
			result.replaceChildren(element('p', 'Your choices changed. Preview again to review the updated workflow.'));
		}
	}
	form.addEventListener('input', invalidate);
	form.addEventListener('change', invalidate);
}
function commitLink(repository: string, sha: string) {
	const link = element('a', sha.slice(0, 12));
	link.href = githubHref(repository, 'commit', sha);
	link.target = '_blank';
	link.rel = 'noopener noreferrer';
	link.setAttribute('aria-label', `Open commit ${link.textContent} in ${repository} on GitHub in a new tab`);
	return link;
}
function review(form: HTMLFormElement, plan: SetupPlan) {
	const result = form.querySelector('.setup-result');
	if (!result) return;
	const inspected = element('p', 'Inspected commit ');
	inspected.append(commitLink(plan.repository, plan.sourceSha));
	result.replaceChildren(element('h3', 'Review setup changes'), inspected);
	if (plan.blockers.length) result.append(element('h4', 'Resolve before opening the setup PR'));
	for (const message of [...plan.blockers, ...plan.notes]) {
		const paragraph = element('p');
		if (plan.blockers.includes(message)) paragraph.dataset.tone = 'error';
		let start = 0;
		for (const match of httpLinks(message)) {
			const url = githubWebUrl(match.url);
			if (!url || !re2(/^\/apps\/[a-z0-9-]+\/?$/).test(url.pathname)) continue;
			paragraph.append(message.slice(start, match.index));
			const link = element('a', 'GitHub App');
			link.href = url.href;
			paragraph.append(link);
			start = match.lastIndex;
		}
		paragraph.append(message.slice(start));
		result.append(paragraph);
	}
	for (const stream of plan.choices.streams) {
		for (const grant of stream.bootstrap ?? []) {
			result.append(
				element(
					'p',
					`Owner merge grants temporary ${grant.manager} access via ${grant.alias} to ${stream.name}/${grant.operation}.`,
				),
			);
		}
	}
	if (plan.prior) {
		const link = element(
			'a',
			plan.prior.superseded ? 'Previous setup proposal — superseded by current configuration' : 'Existing setup PR',
		);
		link.href = plan.prior.url;
		result.append(link);
	}
	for (const edit of plan.edits) {
		const details = element('details');
		details.append(
			element('summary', edit.path),
			element('h4', 'Current'),
			element('pre', edit.before),
			element('h4', 'Proposed'),
			element('pre', edit.after),
		);
		result.append(details);
	}
	if (!plan.edits.length) result.append(element('p', 'No file changes needed.'));
	const apply = find(form, 'button[value="apply"]', HTMLButtonElement);
	if (apply) apply.disabled = !!plan.blockers.length || !plan.edits.length;
	const takeOver = find(form, 'button[value="takeover"]', HTMLButtonElement);
	if (takeOver) {
		takeOver.hidden = !takeOverAllowed(plan);
		if (!takeOver.hidden) {
			const warning = element('p');
			warning.id = takeOver.getAttribute('aria-describedby') ?? '';
			warning.dataset.tone = 'error';
			warning.append(`Force-pushing replaces the setup branch in ${plan.repository}`);
			if (plan.setupHead) warning.append(' at ', commitLink(plan.repository, plan.setupHead));
			warning.append(' with this proposal. Save any edits elsewhere before replacing those commits.');
			result.append(warning);
		}
	}
}
function takeOverAllowed(plan: SetupPlan): boolean {
	return plan.branchConflict && plan.blockers.length === 1 && plan.edits.length > 0;
}
export function setup(form: HTMLFormElement, action: string) {
	return Effect.gen(function*() {
		const repository = form.dataset.repository;
		if (!repository) return yield* refuse('Repository missing');
		const session = sessions.get(form);
		if (!session) {
			const plan = yield* api(routes.setupPreview, { repository });
			editor(form, plan);
			const apply = find(form, 'button[value="apply"]', HTMLButtonElement);
			if (apply) apply.disabled = true;
			return;
		}
		const choices = encodeSync(setupChoicesReadableCodec, yield* Effect.fromResult(session.choices()));
		const identity = JSON.stringify(choices);
		if (action !== 'apply' && action !== 'takeover') {
			delete session.reviewed;
			delete session.takeOver;
			const revision = ++session.revision;
			const plan = yield* api(routes.setupPreview, { repository, choices });
			if (session.revision !== revision || sessions.get(form) !== session) return;
			session.plan = plan;
			session.refreshOffers(plan);
			if (!plan.blockers.length) session.reviewed = identity;
			if (takeOverAllowed(plan)) session.takeOver = identity;
			review(form, plan);
			return;
		}
		const takingOver = action === 'takeover';
		if ((takingOver ? session.takeOver : session.reviewed) !== identity) {
			return yield* refuse('Preview these choices again before applying.');
		}
		const { planId, sourceSha, setupHead } = session.plan;
		const result = yield* api(routes.setupApply, {
			repository,
			choices,
			planId,
			sourceSha,
			setupHead,
			...(takingOver ? { takeOver: true } : {}),
		});
		delete session.reviewed;
		delete session.takeOver;
		const takeOver = find(form, 'button[value="takeover"]', HTMLButtonElement);
		if (takeOver) takeOver.hidden = true;
		const output = form.querySelector('.setup-result');
		if (output) {
			const link = element('a', 'Review setup pull request');
			link.href = result.url;
			output.replaceChildren(link);
		}
		show('Setup PR ready for review. Merge it yourself, then refresh inspection.', form);
	});
}

export function canApplySetup(form: HTMLFormElement): boolean {
	return !!sessions.get(form)?.reviewed;
}
