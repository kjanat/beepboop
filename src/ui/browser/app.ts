import { Cause, Effect, Schema } from 'effect';
import type { Route } from '@/contract/routes.ts';
import { routes } from '@/contract/routes.ts';
import type { Tone } from '@/contract/views.ts';
import { releaseSetRequest, tones } from '@/contract/views.ts';
import type { RepositoryWorkflowChoices } from '@/contract/workflow-choices.ts';
import { repositoryWorkflowChoices } from '@/contract/workflow-choices.ts';
import { qualifiedRefName } from '@/domain/git-ref-names.ts';
import type { ApiError } from '@/domain/problems/domain-error.ts';
import { validRepository } from '@/domain/repository-name.ts';
import { streamNameSchema } from '@/domain/stream-name.ts';
import { versionInput } from '@/domain/version-request.ts';
import { awaitWith } from '@/kernel/errors/refusal.ts';
import type { Contract, Decoded, Encoded } from '@/kernel/schema/structs.ts';
import {
	looseStruct,
	mutableArray,
	mutableRecord,
	mutableStruct,
	numberFromInput,
	safeDecode,
} from '@/kernel/schema/structs.ts';
import { githubHref } from '@/publication/domain/links.ts';
import { executionHref, sectionPages } from '@/server/sections.ts';
import { api, elevatedApi } from '@/ui/browser/api.ts';
import { chooseChecks } from '@/ui/browser/checks.ts';
import { credentialPolicy, setupCredentialPolicy, setupRegistryGrant } from '@/ui/browser/credential-policy.ts';
import { ask, githubLink } from '@/ui/browser/dialog.ts';
import {
	element,
	FieldError,
	feedbackFor,
	field,
	find,
	findAll,
	listen,
	node,
	Refused,
	refuse,
	report,
	selectField,
	show,
	showError,
	watchValidity,
} from '@/ui/browser/dom.ts';
import { rememberFolds } from '@/ui/browser/folds.ts';
import { gates, releaseCheckControls } from '@/ui/browser/gates.ts';
import { pollChanges } from '@/ui/browser/polling.ts';
import { checkPreview, submitRelease } from '@/ui/browser/release.ts';
import { enhanceRepositoryPicker } from '@/ui/browser/repository-picker.ts';
import type { FormStrings } from '@/ui/browser/route-request-from-form-strings.ts';
import { decodeRouteRequestFromFormStrings } from '@/ui/browser/route-request-from-form-strings.ts';
import { canApplySetup, setup } from '@/ui/browser/setup.ts';

const credentialDescriptor = looseStruct({
	id: Schema.String,
	type: Schema.String,
	transports: Schema.optional(mutableArray(Schema.String)),
});
const extensions = looseStruct({ appid: Schema.optional(Schema.String), credProps: Schema.optional(Schema.Boolean) });
const requirement = Schema.Literals(['discouraged', 'preferred', 'required']);
const requestOptions: Schema.Codec<PublicKeyCredentialRequestOptionsJSON, unknown> = looseStruct({
	allowCredentials: Schema.optional(mutableArray(credentialDescriptor)),
	challenge: Schema.String,
	extensions: Schema.optional(extensions),
	hints: Schema.optional(mutableArray(Schema.String)),
	rpId: Schema.optional(Schema.String),
	timeout: Schema.optional(Schema.Finite),
	userVerification: Schema.optional(Schema.String),
});
const creationOptions: Schema.Codec<PublicKeyCredentialCreationOptionsJSON, unknown> = looseStruct({
	attestation: Schema.optional(Schema.String),
	authenticatorSelection: Schema.optional(looseStruct({
		authenticatorAttachment: Schema.optional(Schema.Literals(['cross-platform', 'platform'])),
		requireResidentKey: Schema.optional(Schema.Boolean),
		residentKey: Schema.optional(requirement),
		userVerification: Schema.optional(requirement),
	})),
	challenge: Schema.String,
	excludeCredentials: Schema.optional(mutableArray(credentialDescriptor)),
	extensions: Schema.optional(extensions),
	hints: Schema.optional(mutableArray(Schema.String)),
	pubKeyCredParams: mutableArray(looseStruct({ alg: Schema.Finite, type: Schema.Literal('public-key') })),
	rp: looseStruct({ id: Schema.optional(Schema.String), name: Schema.String }),
	timeout: Schema.optional(Schema.Finite),
	user: looseStruct({ displayName: Schema.String, id: Schema.String, name: Schema.String }),
});
const credentialRevisions = mutableRecord(
	Schema.String,
	mutableStruct({ version: Schema.Finite, generation: Schema.optional(Schema.String) }),
);
function chooseReleaseCommit(targets: Decoded<typeof routes.releasesSetTargets.response>) {
	return Effect.callback<string | undefined>(resume => {
		const dialog = node('dialog');
		dialog.className = 'recovery-setup tag-conflict';
		const title = node('h2', `Release from PR #${targets.number}`);
		title.id = crypto.randomUUID();
		dialog.setAttribute('aria-labelledby', title.id);
		const caption = node('span', targets.repository);
		caption.className = 'eyebrow';
		const comparison = node('section');
		comparison.className = 'tag-comparison';
		const actions = node('form');
		actions.method = 'dialog';
		const add = (name: string, sha: string, detail: string) => {
			const row = node('div');
			const short = sha.slice(0, 12);
			row.append(node('span', name), githubLink(short, githubHref(targets.repository, 'commit', sha)));
			comparison.append(row);
			const button = node('button');
			button.value = sha;
			button.append(
				node('strong', `Release ${name === 'PR commit' ? 'PR commit' : 'merge commit'} ${short}`),
				node('span', detail),
			);
			actions.append(button);
		};
		if (targets.merged) {
			add('Merge commit', targets.merged, 'Use the changes as merged into the default branch.');
		}
		if (targets.head && targets.head !== targets.merged) {
			add(
				'PR commit',
				targets.head,
				targets.merged ? 'Use the prepared PR branch.' : 'Run workflows on the PR branch without merging.',
			);
		}
		const cancel = node('button', 'Cancel');
		cancel.autofocus = true;
		actions.append(cancel);
		dialog.append(caption, title, comparison, actions);
		dialog.addEventListener('close', () => {
			const choice = dialog.returnValue;
			dialog.remove();
			resume(Effect.succeed(choice || undefined));
		}, { once: true });
		document.body.append(dialog);
		dialog.showModal();
		return Effect.sync(() => dialog.remove());
	});
}

function chooseReleaseTags(
	{ tags, repository, commit, distribution }: NonNullable<Extract<ApiError, { code: 'conflict' }>['tagConflict']>,
) {
	return Effect.callback<'redispatch-anyway' | 'redispatch-retag' | undefined>(resume => {
		const dialog = node('dialog');
		dialog.className = 'recovery-setup tag-conflict';
		const single = tags.length === 1 ? tags[0] : undefined;
		const subject = single ? single.name : `${tags.length} conflicting tags`;
		const title = node('h2', single ? `Where should ${subject} point?` : 'Where should these tags point?');
		const details = node('div');
		title.id = crypto.randomUUID();
		details.id = crypto.randomUUID();
		dialog.setAttribute('aria-labelledby', title.id);
		dialog.setAttribute('aria-describedby', details.id);
		const destination = distribution ? `the distribution built from ${commit.slice(0, 12)}` : commit.slice(0, 12);
		const linkCommit = (sha: string) => githubLink(sha.slice(0, 12), githubHref(repository, 'commit', sha));
		const caption = node('span', 'Release recovery');
		caption.className = 'eyebrow';
		const context = node('p', 'Both options run the latest workflow.');
		const comparison = node('section');
		comparison.className = 'tag-comparison';
		for (const tag of tags) {
			const row = node('div');
			row.append(
				githubLink(tag.name, githubHref(repository, 'tree', 'refs', 'tags', tag.name)),
				linkCommit(tag.commit),
			);
			comparison.append(row);
		}
		const target = node('div');
		target.append(node('span', distribution ? 'Build source' : 'Release commit'), linkCommit(commit));
		comparison.append(target);
		details.append(context, comparison);
		const actions = node('form');
		actions.method = 'dialog';
		const cancel = node('button', 'Cancel');
		cancel.autofocus = true;
		const leave = node(
			'button',
			single
				? `Leave ${subject} at ${single.commit.slice(0, 12)}`
				: `Leave all ${tags.length} tags on their current commits`,
		);
		leave.value = 'redispatch-anyway';
		const move = node('button', `Move ${subject} to ${destination}`);
		move.value = 'redispatch-retag';
		move.className = 'danger';
		const note = (button: HTMLButtonElement, text: string) => {
			const hint = node('span', text);
			const label = node('strong', button.textContent ?? '');
			button.replaceChildren(label, hint);
			actions.append(button);
		};
		note(leave, 'Publication may fail if a tag points to another commit.');
		note(
			move,
			'Tags move at publication. A failed build leaves them unchanged.',
		);
		actions.append(cancel);
		dialog.append(caption, title, details, actions);
		dialog.addEventListener('close', () => {
			const choice = dialog.returnValue;
			dialog.remove();
			resume(Effect.succeed(choice === 'redispatch-anyway' || choice === 'redispatch-retag' ? choice : undefined));
		}, { once: true });
		document.body.append(dialog);
		dialog.showModal();
		return Effect.sync(() => dialog.remove());
	});
}

function overwriteConfirmed(form: HTMLFormElement, alias: string, version: number | undefined): boolean {
	if (version === undefined || form.dataset.confirmed === 'true') {
		delete form.dataset.confirmed;
		form.querySelector('[data-overwrite]')?.remove();
		return true;
	}
	form.querySelector('[data-overwrite]')?.remove();
	const panel = document.createElement('div');
	panel.dataset.overwrite = '';
	panel.className = 'confirm';
	panel.setAttribute('role', 'alertdialog');
	panel.append(node('p', `Overwrite credential ${alias} (version ${version})?`));
	const cancel = node('button', 'Cancel');
	cancel.type = 'button';
	const overwrite = node('button', `Replace the value of ${alias}`);
	overwrite.type = 'button';
	overwrite.className = 'danger';
	cancel.addEventListener('click', () => panel.remove());
	overwrite.addEventListener('click', () => {
		form.dataset.confirmed = 'true';
		panel.remove();
		form.requestSubmit();
	});
	panel.append(cancel, overwrite);
	form.append(panel);
	cancel.focus();
	return false;
}
const revealTimers = new Map<HTMLElement, ReturnType<typeof setTimeout>>();

const releaseTarget = mutableStruct({ repositoryId: numberFromInput.check(Schema.isInt()), stream: streamNameSchema });
function decoded<S extends Contract>(schema: S, value: unknown, message: string): Effect.Effect<Decoded<S>, Refused> {
	const parsed = safeDecode(schema, value);
	return parsed.success ? Effect.succeed(parsed.data) : refuse(message);
}
function dataset<S extends Contract>(schema: S, source: string | undefined, fallback: string) {
	const malformed = 'The dashboard sent malformed form data.';
	return Effect.try({
		try: (): unknown => JSON.parse(source ?? fallback),
		catch: () => new Refused({ message: malformed }),
	}).pipe(Effect.flatMap(value => decoded(schema, value, malformed)));
}
function repositoryChoices(form: HTMLFormElement): Effect.Effect<RepositoryWorkflowChoices[], Refused> {
	return dataset(mutableArray(repositoryWorkflowChoices), form.dataset.repositories, '[]');
}
function fields(form: HTMLFormElement): Record<string, string> {
	const submitted: Record<string, string> = Object.fromEntries(
		[...new FormData(form)].filter((entry): entry is [string, string] =>
			typeof entry[1] === 'string' && entry[1] !== ''
		),
	);
	for (const checkbox of findAll(form, 'input[type="checkbox"][name][value="true"]', HTMLInputElement)) {
		if (!checkbox.checked && submitted[checkbox.name] === undefined) submitted[checkbox.name] = 'false';
	}
	return submitted;
}
const browser = awaitWith(message => new Refused({ message }));
function routeRequestFromFormOrRefusal<Q extends Contract, S extends Contract>(
	route: Route<Q, S>,
	strings: FormStrings,
	message: string,
): Effect.Effect<Encoded<Q>, Refused> {
	return decodeRouteRequestFromFormStrings(route, strings).pipe(Effect.mapError(() => new Refused({ message })));
}
function elevated(form: HTMLFormElement) {
	return Effect.gen(function*() {
		show('Touch your enrolled authenticator to approve this action.', form);
		const challenge = yield* api(routes.authenticatorsOptions, { kind: 'authenticate' });
		const options = yield* decoded(requestOptions, challenge.options, 'The server sent invalid security-key options.');
		const credential = yield* browser(() =>
			navigator.credentials.get({ publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options) })
		);
		if (!(credential instanceof PublicKeyCredential)) return yield* refuse('Authenticator verification cancelled.');
		const { proof } = yield* api(routes.authenticatorsVerify, { id: challenge.id, response: credential.toJSON() });
		if (!proof) return yield* refuse('The server returned no security-key proof.');
		return proof;
	});
}
function clearRevealed() {
	for (const [output, timer] of revealTimers) {
		clearTimeout(timer);
		output.textContent = '';
	}
	revealTimers.clear();
}
window.addEventListener('pagehide', clearRevealed);
document.addEventListener('visibilitychange', () => {
	if (document.hidden) clearRevealed();
});
function toneOf(value: string | undefined): Tone {
	return tones.find(tone => tone === value) ?? 'neutral';
}
function showTone(badge: HTMLElement, tone: Tone): void {
	badge.dataset.tone = tone;
}
function inspecting(form: HTMLFormElement, name: string): () => void {
	const card = form.closest('article');
	if (!card) return () => {};
	if (form.querySelector('input[type="hidden"][name="repository"]')) {
		const badge = find(card, 'summary .badge', HTMLElement);
		const previous = { label: badge?.textContent ?? '', tone: toneOf(badge?.dataset.tone) };
		card.classList.add('busy');
		if (badge) {
			badge.textContent = 'Inspecting…';
			showTone(badge, 'active');
		}
		return () => {
			card.classList.remove('busy');
			if (badge) {
				badge.textContent = previous.label;
				showTone(badge, previous.tone);
			}
		};
	}
	const placeholder = node('article', '');
	placeholder.className = 'busy';
	const heading = node('div', '');
	heading.className = 'section-heading';
	const badge = node('span', 'Inspecting…');
	badge.className = 'badge';
	showTone(badge, 'active');
	heading.append(node('h2', name), badge);
	placeholder.append(heading);
	card.after(placeholder);
	return () => placeholder.remove();
}
function selectedWorkflow(form: HTMLFormElement) {
	return Effect.gen(function*() {
		const repositoryId = yield* field(form, 'repositoryId'), workflowField = yield* field(form, 'workflow');
		const repository = (yield* repositoryChoices(form)).find(r => String(r.id) === repositoryId.value);
		const workflow = repository?.workflows.find((_, index) => String(index) === workflowField.value);
		if (!workflow) {
			return yield* new FieldError({
				message: 'Choose a repository and workflow.',
				fields: [repositoryId, workflowField],
			});
		}
		return workflow;
	});
}
function each<E>(selector: string, setup: (form: HTMLFormElement) => Effect.Effect<void, E>): void {
	for (const form of findAll(document, selector, HTMLFormElement)) Effect.runSync(report(setup(form)));
}
const wingetPlans = new WeakMap<HTMLFormElement, { digest: string }>();
each('form[data-action="winget-submit"]', form =>
	Effect.gen(function*() {
		const submit = yield* element(form, 'button[value="submit"]', HTMLButtonElement);
		const repositoryId = yield* field(form, 'repositoryId');
		const release = yield* selectField(form, 'releaseId');
		let revision = 0;
		listen(form, 'change', event =>
			Effect.gen(function*() {
				wingetPlans.delete(form);
				submit.disabled = true;
				form.querySelector('.plan-result')?.replaceChildren();
				if (event.target !== repositoryId) return;
				const current = ++revision;
				release.disabled = true;
				release.replaceChildren(new Option('Loading releases…', ''));
				if (!repositoryId.value) {
					release.replaceChildren(new Option('Choose a repository first', ''));
					return;
				}
				yield* routeRequestFromFormOrRefusal(
					routes.wingetReleases,
					{ repositoryId: repositoryId.value },
					'Choose a repository.',
				).pipe(
					Effect.flatMap(request => api(routes.wingetReleases, request)),
					Effect.matchCause({
						onSuccess: rows => {
							if (revision !== current) return;
							release.replaceChildren(new Option(rows.length ? 'Choose a release' : 'No eligible stable releases', ''));
							for (const row of rows) release.add(new Option(`${row.name} (${row.tag})`, String(row.id)));
							release.disabled = !rows.length;
						},
						onFailure: cause => {
							if (revision !== current) return;
							release.replaceChildren(new Option('Unable to load releases', ''));
							showError(Cause.squash(cause), form);
						},
					}),
				);
			}), form);
	}));
each('form[data-action="secret-save"]', setupCredentialPolicy);
each('form[data-action="grant-registry"]', setupRegistryGrant);
each('form[data-action="grant-copy"]', form =>
	Effect.gen(function*() {
		const delivery = yield* selectField(form, 'delivery');
		const environment = yield* field(form, 'environment');
		const update = () => {
			environment.required = delivery.value === 'environment';
			environment.disabled = !environment.required;
			const label = environment.closest('label');
			if (label) label.hidden = environment.disabled;
		};
		delivery.addEventListener('change', update);
		update();
	}));
each('form[data-action="grant-save"]', form =>
	Effect.gen(function*() {
		const repositories = yield* repositoryChoices(form);
		const repository = yield* field(form, 'repositoryId'), workflow = yield* selectField(form, 'workflow');
		const delivery = yield* selectField(form, 'delivery'), alias = yield* field(form, 'alias');
		const secretName = yield* field(form, 'secretName'), environment = yield* field(form, 'environment');
		const updateScope = () => {
			const scope = find(form, '.workflow-scope', HTMLElement);
			const selected = workflow.value === ''
				? undefined
				: repositories.find(r => String(r.id) === repository.value)?.workflows.find((_, index) =>
					String(index) === workflow.value
				);
			if (scope) {
				scope.replaceChildren();
				if (selected) {
					const details = node('dl', '');
					details.className = 'metadata-grid';
					const rows: [string, string][] = [
						['Stream', selected.stream],
						['Operation', selected.operation],
						['Workflow', selected.file],
						['Allowed ref', qualifiedRefName(selected.ref)],
					];
					for (const [label, value] of rows) {
						const entry = node('div', '');
						entry.append(node('dt', label), node('dd', value));
						details.append(entry);
					}
					scope.append(details);
				} else scope.textContent = 'Choose a repository and workflow.';
			}
			const runtime = find(delivery, 'option[value="runtime"]', HTMLOptionElement);
			if (runtime) runtime.disabled = !!selected && !selected.credentials.includes(alias.value);
			if (runtime?.disabled && runtime.selected) {
				delivery.value = '';
				delivery.dispatchEvent(new Event('change'));
			}
			const help = find(form, '.delivery-help', HTMLElement);
			if (help) {
				help.textContent = selected && !selected.credentials.includes(alias.value)
					? 'To fetch this credential during a run, add it to the stream in .github/beepboop.json.'
					: 'For GitHub secrets, save access first, then copy the value to GitHub.';
			}
		};
		repository.addEventListener('change', () => {
			const selected = repositories.find(r => String(r.id) === repository.value);
			workflow.replaceChildren(new Option('Choose a workflow', ''));
			selected?.workflows.forEach((w, index) => {
				workflow.add(new Option(`${w.stream} / ${w.operation} (${w.file})`, String(index)));
			});
			workflow.disabled = !selected;
			updateScope();
		});
		workflow.addEventListener('change', updateScope);
		delivery.addEventListener('change', () => {
			const label = find(form, '[data-secret-name]', HTMLElement);
			const github = !!delivery.value && delivery.value !== 'runtime';
			if (label) label.hidden = !github;
			secretName.disabled = !github;
			secretName.required = github;
			environment.required = delivery.value === 'environment';
			updateScope();
		});
	}));
each(
	'form[data-action="release-prepare"],form[data-action="release-set"]',
	form =>
		Effect.sync(() =>
			listen(form, 'change', () =>
				Effect.gen(function*() {
					const mode = form.elements.namedItem('versionMode');
					if (!(mode instanceof HTMLSelectElement)) return;
					for (const hidden of findAll(form, '[data-explicit]', HTMLElement)) {
						hidden.hidden = mode.value !== 'explicit';
					}
					for (const hidden of findAll(form, '[data-prerelease]', HTMLElement)) {
						hidden.hidden = mode.value !== 'prerelease';
					}
					(yield* field(form, 'version')).required = mode.value === 'explicit';
				}), form)
		),
);
each('form[data-action="publish"]', form =>
	Effect.gen(function*() {
		const status = find(form, '.approval-status', HTMLElement);
		const approve = find(form, 'button', HTMLButtonElement);
		const id = (yield* field(form, 'id')).value;
		const force = yield* field(form, 'force');
		const queue = yield* field(form, 'queue');
		const automatic = form.dataset.automatic === 'true';
		const repository = form.dataset.repository;
		yield* Effect.forkDetach(
			api(routes.executionsApprovalReadiness, { id }).pipe(
				Effect.matchCause({
					onSuccess: ({ pending, failed, blocked, stale }) => {
						if (stale) return form.remove();
						if (blocked.length) {
							status?.replaceChildren(...blocked.map(text => node('li', text)));
							if (approve) approve.hidden = true;
							return;
						}
						const items = [...failed, ...pending].map(({ message, runId, checkName, checkSource }) => {
							const item = node('li');
							if (checkName) item.dataset.releaseCheck = checkName;
							if (checkSource) item.dataset.checkSource = checkSource;
							item.append(
								runId && repository
									? githubLink(message, githubHref(repository, 'actions', 'runs', String(runId)))
									: message,
							);
							return item;
						});
						if (!items.length) items.push(node('li', 'Signature verified and checks passed.'));
						status?.replaceChildren(...items);
						if (!approve) return;
						if (failed.length) {
							force.value = 'true';
							approve.textContent = `${automatic ? 'Publish now' : approve.textContent?.trim()} despite these problems`;
							approve.hidden = false;
						} else if (pending.length && !automatic) {
							queue.disabled = false;
							queue.value = 'true';
							approve.textContent = 'Publish when checks pass';
						}
					},
					onFailure: cause => {
						const error = Cause.squash(cause);
						status?.replaceChildren(
							node('li', error instanceof Error ? error.message : 'Could not check this commit.'),
						);
						if (approve) approve.hidden = true;
						const retry = node('button', 'Recheck signature and release checks');
						retry.type = 'button';
						retry.addEventListener('click', () => location.reload());
						form.append(retry);
					},
				}),
				Effect.ensuring(Effect.sync(() => {
					if (approve) approve.disabled = Boolean(approve.hidden);
				})),
				Effect.andThen(() => form.isConnected ? report(releaseCheckControls(form), form) : Effect.void),
			),
		);
	}));
for (const details of findAll(document, 'details[data-release-check-history]', HTMLDetailsElement)) {
	const form = find(details, 'form', HTMLFormElement);
	if (!form) continue;
	let loaded = false;
	const load = Effect.suspend(() => {
		if (!details.open || loaded) return Effect.void;
		loaded = true;
		return releaseCheckControls(form).pipe(Effect.tapError(() => Effect.sync(() => {
			loaded = false;
		})));
	});
	listen(details, 'toggle', () => load, form);
	Effect.runFork(report(load, form));
}
const streamSelection = find(document, '.selection select[name="stream"]', HTMLSelectElement);
function streamChanged() {
	return streamSelection
		&& streamSelection.value !== streamSelection.querySelector('option[selected]')?.textContent?.trim();
}
function reflectStream() {
	if (!streamSelection) return;
	const changed = !!streamChanged();
	for (const form of findAll(document, 'form[data-source-sha], form[data-action="start-set"]', HTMLFormElement)) {
		form.inert = changed;
	}
	if (streamSelection.form) feedbackFor(streamSelection.form).hidden = true;
	if (changed) {
		show(
			`Select Apply stream to load packages and workflows for ${streamSelection.value}.`,
			streamSelection.form ?? undefined,
		);
	}
}
streamSelection?.addEventListener('change', reflectStream);
// WebAssembly initialization can finish after the initial pageshow.
function onPageShow(show: (persisted: boolean) => void) {
	if (document.readyState === 'complete') show(false);
	window.addEventListener('pageshow', event => show(event.persisted));
}
onPageShow(reflectStream);
const repositorySelection = find(document, '.selection select[name="repository"]', HTMLSelectElement);
repositorySelection?.addEventListener('change', () => {
	location.assign(`${sectionPages.releases.path}?repository=${encodeURIComponent(repositorySelection.value)}`);
});
for (const picker of findAll(document, '[data-repository-picker]', HTMLElement)) enhanceRepositoryPicker(picker);

const menu = find(document, '.menu-toggle', HTMLButtonElement);
if (menu) {
	menu.addEventListener(
		'click',
		() => menu.setAttribute('aria-expanded', String(menu.getAttribute('aria-expanded') !== 'true')),
	);
	document.addEventListener('keydown', event => {
		if (event.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
			menu.setAttribute('aria-expanded', 'false');
			menu.focus();
		}
	});
}
rememberFolds(document, () => sessionStorage);

// A linked or restarted run can be inside a collapsed release or workflow history.
onPageShow(persisted => {
	const recovered = history.state?.recoveredExecution;
	const linked = new URLSearchParams(location.search).get('execution');
	const id = recovered
		?? (!persisted && linked && location.hash === `#${encodeURIComponent(linked)}` ? linked : undefined);
	if (typeof id !== 'string') return;
	if (recovered) history.replaceState({ ...history.state, recoveredExecution: undefined }, '');
	const card = document.getElementById(id);
	if (!card?.matches('.execution-card')) return;
	for (let parent = card.parentElement; parent; parent = parent.parentElement) {
		if (parent instanceof HTMLDetailsElement) parent.open = true;
	}
	card.tabIndex = -1;
	card.focus({ preventScroll: true });
	(card.closest('.stage-detail') ?? card).scrollIntoView({ block: 'start' });
});
for (const details of findAll(document, 'details[data-gates]', HTMLDetailsElement)) {
	Effect.runFork(report(gates(details)));
}
const executionsLatest = find(document, '[data-executions-latest]', HTMLElement);
const executionsPolling = mutableStruct({ rendered: numberFromInput });
if (executionsLatest) {
	const polling = safeDecode(executionsPolling, { rendered: executionsLatest.dataset.executionsLatest });
	const filter = routeRequestFromFormOrRefusal(
		routes.executionsList,
		{ repository: executionsLatest.dataset.executionsRepository },
		'Choose a repository to filter runs.',
	);
	if (polling.success) {
		pollChanges({
			rendered: polling.data.rendered,
			load: signal =>
				Effect.runPromise(
					filter.pipe(
						Effect.flatMap(request => api(routes.executionsList, request)),
						Effect.map(executions => Math.max(0, ...executions.map(execution => execution.updatedAt))),
					),
					{ signal },
				),
			changed: () => location.reload(),
		});
	}
}

const reload = Effect.sync(() => location.reload());
function navigate(url: string) {
	return Effect.sync(() => location.assign(url));
}

function submitted(form: HTMLFormElement, action: string | undefined, clicked: string, data: Record<string, string>) {
	return Effect.gen(function*() {
		if (
			(action === 'release-prepare' || action === 'release-set' || action === 'start-set') && streamSelection
			&& streamChanged()
		) {
			return yield* refuse(`Select Apply stream to load ${streamSelection.value} before starting a release.`);
		}
		if (action === 'setup') {
			yield* setup(form, clicked);
		} else if (action === 'winget-refresh') {
			yield* api(routes.wingetRefresh, {});
			yield* reload;
		} else if (action === 'winget-retry') {
			yield* api(
				routes.wingetSubmit,
				yield* routeRequestFromFormOrRefusal(routes.wingetSubmit, data, 'The WinGet retry form is incomplete.'),
			);
			yield* reload;
		} else if (action === 'winget-submit') {
			const selection = yield* routeRequestFromFormOrRefusal(
				routes.wingetPreview,
				data,
				'Choose a repository and a release.',
			);
			if (clicked === 'preview') {
				const plan = yield* api(routes.wingetPreview, selection);
				if (
					(yield* field(form, 'repositoryId')).value !== data.repositoryId
					|| (yield* field(form, 'releaseId')).value !== data.releaseId
				) return yield* refuse('Selection changed; preview again.');
				wingetPlans.set(form, plan);
				const result = form.querySelector('.plan-result');
				if (!result) return yield* refuse('Missing WinGet preview');
				const repository = (yield* selectField(form, 'repositoryId')).selectedOptions[0]?.text.trim();
				const source = node('p', 'Source commit ');
				source.append(
					repository ? githubLink(plan.sourceSha, githubHref(repository, 'commit', plan.sourceSha)) : plan.sourceSha,
				);
				result.replaceChildren(
					node('h3', 'Review the WinGet submission'),
					source,
				);
				for (const [path, content] of Object.entries(plan.files)) {
					const detail = node('details', '');
					detail.append(node('summary', path), node('pre', content));
					result.append(detail);
				}
				const submit = find(form, 'button[value="submit"]', HTMLButtonElement);
				if (!submit) return yield* refuse('Missing WinGet submit button');
				submit.disabled = submit.dataset.submitReady !== 'true';
				show('Review the manifests, then submit. Microsoft controls acceptance and merging.', form);
			} else {
				const plan = wingetPlans.get(form);
				if (!plan) return yield* refuse('Preview the release before submitting.');
				yield* api(routes.wingetSubmit, { ...selection, digest: plan.digest });
				yield* reload;
			}
		} else if (action === 'release-prepare' || action === 'release-set') {
			const common = yield* decoded(releaseTarget, data, 'Choose a repository and a release stream.');
			const chosen = findAll(form, 'fieldset[data-group]', HTMLFieldSetElement).filter(group => {
				const selected = group.querySelector('input[type=checkbox]');
				return selected instanceof HTMLInputElement && selected.checked;
			});
			const entries = yield* Effect.forEach(chosen, group =>
				Effect.gen(function*() {
					const versionField = yield* field(form, `version-${group.dataset.group}`);
					return {
						group: {
							id: group.dataset.group,
							packages: yield* dataset(mutableArray(Schema.String), group.dataset.packages, '[]'),
							version: versionField.value,
						},
						versionField,
					};
				}));
			const groups = entries.map(entry => entry.group);
			const operations = findAll(form, 'select[data-operation]', HTMLSelectElement).filter(select => select.value)
				.map(select => ({ id: select.dataset.operation, group: select.value }));
			if (action === 'release-set' && !groups.length) {
				return yield* new FieldError({
					message: 'Select at least one package group.',
					fields: findAll(form, 'fieldset[data-group] input[type=checkbox]', HTMLInputElement),
				});
			}
			const unversioned = entries.filter(entry => !entry.group.version);
			if (action === 'release-set' && unversioned.length) {
				return yield* new FieldError({
					message: 'Enter a version for each selected group.',
					fields: unversioned.map(entry => entry.versionField),
				});
			}
			let execution: { id: string };
			if (action === 'release-set') {
				const plan = yield* decoded(releaseSetRequest, { groups, operations }, 'The release set is not complete.');
				const request = { ...common, plan };
				const reviewed = yield* api(routes.releasesPlanSet, request);
				yield* checkPreview(reviewed, form.dataset);
				execution = yield* api(routes.releasesPrepareSet, {
					...request,
					sourceSha: reviewed.sourceSha,
					planId: reviewed.planId,
				});
			} else {
				const version = yield* decoded(
					versionInput,
					data.versionMode === 'explicit'
						? data.version
						: data.versionMode === 'prerelease'
						? { bump: 'prerelease', base: data.base, identifier: data.identifier }
						: { bump: data.versionMode },
					'Choose a version or a bump.',
				);
				const estimate = data.versionMode === 'explicit'
					? data.version
					: find(form, 'select[name="versionMode"]', HTMLSelectElement)?.selectedOptions[0]?.dataset.version;
				execution = yield* submitRelease({ ...common, version }, form.dataset, estimate);
			}
			yield* navigate(executionHref(execution.id));
		} else if (action === 'discover') {
			const request = yield* routeRequestFromFormOrRefusal(
				routes.repositoriesDiscover,
				data,
				'Enter a repository as owner/name.',
			);
			show(`Inspecting ${request.repository}…`, form);
			const undo = inspecting(form, request.repository);
			const repository = yield* api(routes.repositoriesDiscover, request).pipe(
				Effect.onError(() => Effect.sync(undo)),
			);
			yield* navigate(`${sectionPages.repositories.path}?repository=${encodeURIComponent(repository.name)}`);
		} else if (action === 'checks') {
			const { id } = yield* routeRequestFromFormOrRefusal(
				routes.executionsCancel,
				data,
				'Run not found. Refresh the page.',
			);
			yield* chooseChecks(id, clicked);
			yield* reload;
		} else if (action === 'cancel') {
			const request = yield* routeRequestFromFormOrRefusal(
				routes.executionsCancel,
				data,
				'Run not found. Refresh the page.',
			);
			if (
				request.scope === 'release'
				&& !(yield* ask(
					`Cancel release for ${form.dataset.target}?`,
					'Beepboop will stop new runs for this release and ask GitHub to cancel active runs. Already published packages will stay public.',
					'Cancel release',
					true,
					'Keep release',
				))
			) {
				requestAnimationFrame(() => form.querySelector('button')?.focus());
				return;
			}
			yield* api(routes.executionsCancel, request);
			yield* reload;
		} else if (action === 'recovery-setup') {
			const delivery = clicked === 'direct' || clicked === 'pull-request' ? clicked : undefined;
			if (!delivery) return yield* refuse('Choose how to enable manual runs.');
			const request = yield* routeRequestFromFormOrRefusal(
				routes.executionsRecoverySetupApply,
				{ ...data, delivery },
				'Open workflow setup again.',
			);
			const result = yield* api(routes.executionsRecoverySetupApply, request);
			const options = find(form, '[data-recovery-options]', HTMLElement);
			if (options) options.hidden = true;
			const outcome = find(form, '[data-recovery-result]', HTMLElement);
			const link = outcome && find(outcome, 'a', HTMLAnchorElement);
			if (link) {
				link.href = result.url;
				link.textContent = result.delivery === 'direct'
					? 'View commit'
					: result.autoMerge
					? 'View PR · auto-merge enabled'
					: 'View PR · manual merge required';
			}
			if (outcome) outcome.hidden = false;
			form.dataset.recoverySaved = 'true';
			show(result.delivery === 'direct' ? 'Workflow updated. No release started.' : 'Pull request opened.', form);
		} else if (action === 'publish' || action === 'recover') {
			if (action === 'publish') {
				yield* api(
					routes.executionsPublish,
					yield* routeRequestFromFormOrRefusal(
						routes.executionsPublish,
						data,
						'Run or commit missing. Refresh the page.',
					),
				);
			} else {
				const request = yield* routeRequestFromFormOrRefusal(
					routes.executionsRecover,
					data,
					'Choose a recovery action.',
				);
				const result = yield* Effect.result(api(routes.executionsRecover, request));
				if (result._tag === 'Failure') {
					const failure = result.failure;
					if (
						request.recovery !== 'redispatch' || failure._tag !== 'ApiFailure' || failure.status !== 409
						|| failure.problem?.code !== 'conflict' || failure.problem.kind !== 'release-tag'
						|| !failure.problem.actual || !failure.problem.tagConflict?.tags.length
					) return yield* failure;
					const recovery = yield* chooseReleaseTags(failure.problem.tagConflict);
					if (!recovery) {
						requestAnimationFrame(() => form.querySelector('button')?.focus());
						return;
					}
					yield* api(routes.executionsRecover, {
						...request,
						recovery,
						...(recovery === 'redispatch-retag' && { tagSnapshot: failure.problem.actual }),
					});
				}
				const card = form.closest('.execution-card');
				if (card?.id) {
					const url = new URL(location.href);
					url.searchParams.set('execution', card.id);
					url.hash = card.id;
					history.replaceState({ ...history.state, recoveredExecution: card.id }, '', url);
				}
			}
			yield* reload;
		} else if (action === 'start-set') {
			const request = yield* routeRequestFromFormOrRefusal(
				routes.releasesSetTargets,
				data,
				'Choose a version PR to release.',
			);
			const targets = yield* api(routes.releasesSetTargets, request);
			const sourceSha = yield* chooseReleaseCommit(targets);
			if (!sourceSha) {
				requestAnimationFrame(() => form.querySelector('button')?.focus());
				return;
			}
			const [first] = yield* api(routes.releasesStartSet, { ...request, sourceSha });
			yield* navigate(first ? executionHref(first.id) : sectionPages.executions.path);
		} else if (action === 'secret-save') {
			const revisions = yield* dataset(credentialRevisions, form.dataset.revisions, '{}');
			const policy = yield* credentialPolicy(data);
			const request = yield* routeRequestFromFormOrRefusal(
				routes.credentialsReplace,
				{ alias: data.alias, value: data.value },
				'Enter a credential name and a value.',
			);
			const revision = Object.hasOwn(revisions, request.alias) ? revisions[request.alias] : undefined;
			if (!overwriteConfirmed(form, request.alias, revision?.version)) return;
			const valueField = yield* field(form, 'value');
			yield* elevatedApi(routes.credentialsReplace, proof => ({
				alias: request.alias,
				value: request.value,
				policy,
				proof,
				expectedVersion: revision?.version ?? null,
				expectedGeneration: revision?.generation,
			}), elevated(form));
			valueField.value = '';
			yield* reload;
		} else if (action === 'secret-rename') {
			const request = yield* routeRequestFromFormOrRefusal(
				routes.credentialsRename,
				data,
				'Enter a valid new credential name.',
			);
			yield* elevatedApi(routes.credentialsRename, proof => ({ ...request, proof }), elevated(form));
			yield* reload;
		} else if (action === 'secret-reveal') {
			clearRevealed();
			const { alias } = yield* routeRequestFromFormOrRefusal(
				routes.credentialsReveal,
				data,
				'The dashboard sent no credential name.',
			);
			const result = yield* elevatedApi(
				routes.credentialsReveal,
				proof => ({ alias, proof }),
				elevated(form),
			);
			const output = find(form, '.revealed', HTMLElement);
			if (output) {
				output.textContent = result.value;
				revealTimers.set(
					output,
					setTimeout(() => {
						output.textContent = '';
						revealTimers.delete(output);
					}, 30_000),
				);
			}
			show('Value shown for 30 seconds. It also clears when you leave this page.', form);
		} else if (action === 'secret-sync') {
			const { alias } = yield* routeRequestFromFormOrRefusal(
				routes.credentialsDeliverSecrets,
				data,
				'The dashboard sent no credential name.',
			);
			const results = yield* elevatedApi(
				routes.credentialsDeliverSecrets,
				proof => ({ alias, proof }),
				elevated(form),
			);
			const failed = results.filter(r => r.state !== 'succeeded').length;
			show(
				failed
					? `${failed} destination(s) failed. Refresh to see which grants need another copy.`
					: `Latest value copied to ${results.length} GitHub destination(s). Refresh to update their status.`,
				form,
			);
		} else if (action === 'grant-registry') {
			const { repository, ecosystem, access, resource, resourceName, workflow, ref, environment, stream, operation } =
				data;
			if (!validRepository(repository ?? '')) {
				return yield* refuse('Registry grants require one repository. Enter owner/repo.');
			}
			if (!resource || !resourceName) return yield* refuse('Choose a resource and enter its name.');
			if (resourceName === '*' && !(resource === 'package' && data.bootstrapOnly)) {
				return yield* refuse('Only bootstrap grants accept * for all packages.');
			}
			const { target } = yield* routeRequestFromFormOrRefusal(routes.credentialsGrantRegistry, {
				target: {
					repository,
					registry: { ecosystem, access, [resource]: resourceName },
					workflow,
					ref,
					environment,
					bootstrapOnly: data.bootstrapOnly ? { stream, operation } : undefined,
				},
			}, 'Check the registry permission, workflow filename, full branch or tag ref and publishing operation.');
			yield* elevatedApi(routes.credentialsGrantRegistry, proof => ({ target, proof }), elevated(form));
			yield* reload;
		} else if (action === 'grant-workflow' || action === 'grant-copy') {
			const { expectedVersion, expectedGeneration, ...target } = data;
			const request = yield* routeRequestFromFormOrRefusal(
				routes.credentialsGrantWorkflow,
				{ target, expectedVersion, expectedGeneration },
				action === 'grant-copy'
					? 'Use owner/repo for one repository and enter a valid GitHub secret name.'
					: 'Enter a repository. Optional filters use a filename such as ci.yml and a full ref such as refs/heads/main.',
			);
			yield* elevatedApi(routes.credentialsGrantWorkflow, proof => ({ ...request, proof }), elevated(form));
			yield* reload;
		} else if (action === 'grant-save') {
			const selected = yield* selectedWorkflow(form);
			const request = yield* routeRequestFromFormOrRefusal(routes.credentialsGrant, {
				expectedVersion: data.expectedVersion,
				expectedGeneration: data.expectedGeneration,
				selection: {
					alias: data.alias,
					repositoryId: data.repositoryId,
					stream: selected.stream,
					operation: selected.operation,
					workflow: selected.file,
					ref: qualifiedRefName(selected.ref),
					delivery: data.delivery,
					environment: data.environment,
					secretName: data.secretName,
				},
			}, 'Choose a credential, workflow and access method.');
			const { selection } = request;
			if (selection.delivery === 'runtime' && !selected.credentials.includes(selection.alias)) {
				return yield* new FieldError({
					message: 'Add this credential to the stream before fetching it during a run.',
					fields: [yield* field(form, 'delivery')],
				});
			}
			yield* elevatedApi(routes.credentialsGrant, proof => ({ ...request, proof }), elevated(form));
			yield* reload;
		} else if (action === 'grant-revoke') {
			if (
				form.dataset.delivery !== 'runtime'
				&& !(yield* ask(
					'Revoke this credential grant?',
					'The copy in GitHub will still work. Delete the GitHub secret separately to remove it.',
					'Revoke grant',
				))
			) return;
			const { grantId } = yield* routeRequestFromFormOrRefusal(
				routes.grantsRevoke,
				data,
				'The dashboard sent no grant ID.',
			);
			yield* elevatedApi(routes.grantsRevoke, proof => ({ grantId, proof }), elevated(form));
			yield* reload;
		} else if (action === 'package-add' || action === 'package-remove') {
			const route = action === 'package-add' ? routes.watchedPackagesAdd : routes.watchedPackagesRemove;
			yield* api(route, yield* routeRequestFromFormOrRefusal(route, data, 'Choose npm or JSR and a package name.'));
			yield* reload;
		} else if (action === 'package-subscription') {
			yield* api(
				routes.notificationsSubscription,
				yield* routeRequestFromFormOrRefusal(
					routes.notificationsSubscription,
					data,
					'Choose a destination and a package.',
				),
			);
			yield* reload;
		} else if (action === 'notification-save') {
			yield* api(
				routes.notificationsSave,
				yield* routeRequestFromFormOrRefusal(routes.notificationsSave, {
					destination: {
						id: data.id,
						name: data.name,
						kind: data.kind,
						credential: data.credential,
						subscribeNew: data.subscribeNew,
						enabled: data.enabled,
					},
				}, 'Enter a name, a destination type and a credential.'),
			);
			yield* reload;
		} else if (action === 'notification-remove') {
			if (
				!(yield* ask(
					`Remove ${form.dataset.destination}?`,
					'This also removes all package subscriptions for this destination.',
					'Remove destination',
				))
			) return;
			yield* api(
				routes.notificationsRemove,
				yield* routeRequestFromFormOrRefusal(
					routes.notificationsRemove,
					data,
					'The dashboard sent no destination ID.',
				),
			);
			yield* reload;
		} else if (action === 'key-enroll') {
			const proof = form.dataset.first === 'true' ? undefined : yield* elevated(form);
			const challenge = yield* api(routes.authenticatorsOptions, { kind: 'register', label: data.label, proof });
			show('Touch the authenticator you want to enroll.', form);
			const options = yield* decoded(creationOptions, challenge.options, 'The server sent invalid enrollment options.');
			const credential = yield* browser(() =>
				navigator.credentials.create({ publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options) })
			);
			if (!(credential instanceof PublicKeyCredential)) return yield* refuse('Authenticator enrollment cancelled.');
			yield* api(routes.authenticatorsVerify, { id: challenge.id, response: credential.toJSON() });
			yield* reload;
		} else if (action === 'cli-revoke' || action === 'cli-revoke-all') {
			if (action === 'cli-revoke') {
				yield* api(
					routes.cliSessionsRevoke,
					yield* routeRequestFromFormOrRefusal(routes.cliSessionsRevoke, data, 'The dashboard sent no session ID.'),
				);
			} else {
				if (
					!(yield* ask(
						`Sign out all CLI sessions (${form.dataset.count})?`,
						'Each device will need to sign in again.',
						'Sign out all CLI sessions',
					))
				) {
					return;
				}
				yield* api(routes.cliSessionsRevokeAll, {});
			}
			yield* reload;
		} else if (action === 'key-remove') {
			const { id } = yield* routeRequestFromFormOrRefusal(
				routes.authenticatorsRemove,
				data,
				'The dashboard sent no authenticator ID.',
			);
			yield* elevatedApi(routes.authenticatorsRemove, proof => ({ id, proof }), elevated(form));
			yield* reload;
		}
	});
}

document.addEventListener('click', event => {
	if (!(event.target instanceof Element)) return;
	if (event.target.closest('[data-recovery-close]')) {
		const dialog = event.target.closest('dialog');
		if (dialog instanceof HTMLDialogElement) dialog.close();
		return;
	}
	const trigger = event.target.closest('[data-recovery-setup]');
	if (!(trigger instanceof HTMLButtonElement)) return;
	const dialog = document.getElementById(trigger.dataset.recoverySetup ?? '');
	if (!(dialog instanceof HTMLDialogElement) || dialog.open) return;
	const form = find(dialog, 'form', HTMLFormElement);
	if (!form) return;
	dialog.addEventListener('close', () => {
		if (form.dataset.recoverySaved === 'true') location.reload();
	}, { once: true });
	dialog.showModal();
	const options = find(form, '[data-recovery-options]', HTMLElement);
	const target = find(form, '[data-recovery-target]', HTMLElement);
	if (options) options.hidden = true;
	if (target) target.textContent = 'Checking the workflow…';
	Effect.runFork(report(
		Effect.gen(function*() {
			const preview = yield* api(routes.executionsRecoverySetupPreview, { id: fields(form).id ?? '' });
			if (!dialog.open) return;
			if (preview.ready) {
				if (target) {
					target.textContent = 'This workflow already supports manual runs. Refresh the page to restart the release.';
				}
				return;
			}
			(yield* field(form, 'head')).value = preview.head;
			if (target) {
				target.textContent =
					`Enable manual runs in ${preview.file} on ${preview.branch}. If branch rules block a direct commit, Beepboop opens a pull request instead.`;
			}
			if (options) options.hidden = false;
		}),
		form,
	));
});

each('form[data-action]', form =>
	Effect.sync(() => {
		watchValidity(form);
		form.addEventListener('submit', event => {
			event.preventDefault();
			const action = form.dataset.action;
			const data = fields(form);
			const submitter = event.submitter;
			const button = submitter instanceof HTMLButtonElement ? submitter : form.querySelector('button');
			if (!button || form.dataset.busy === 'true') return;
			const clicked = button.value;
			form.dataset.busy = 'true';
			button.disabled = true;
			Effect.runFork(
				report(submitted(form, action, clicked, data), form).pipe(
					Effect.ensuring(Effect.sync(() => {
						form.dataset.busy = 'false';
						button.disabled = action === 'setup' && clicked === 'apply' && !canApplySetup(form);
					})),
				),
			);
		});
	}));
