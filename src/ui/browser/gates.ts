import { Effect } from 'effect';
import { routes } from '@/contract/routes.ts';
import type { GateView, StreamGates } from '@/contract/views.ts';
import { currentCheck, gateTone } from '@/contract/views.ts';
import { formatActor } from '@/domain/audit.ts';
import type { ReleaseGate } from '@/domain/release-gates.ts';
import { gateLabel } from '@/domain/release-gates.ts';
import { githubHref } from '@/publication/domain/links.ts';
import { api } from '@/ui/browser/api.ts';
import { element, findAll, listen, node, Refused, report } from '@/ui/browser/dom.ts';
import { decodeRouteRequestFromFormStrings } from '@/ui/browser/route-request-from-form-strings.ts';

function badge(view: GateView): HTMLSpanElement {
	const shown = node('span', view.skipped ? 'off' : view.fact);
	shown.className = 'badge';
	shown.dataset.tone = view.skipped ? 'neutral' : gateTone[view.state];
	const facts = [
		...(view.skipped
			? [`Switched off by ${formatActor(view.skipped.actor)} on ${new Date(view.skipped.at).toISOString()}`]
			: []),
		...(view.skipped ? [`Gate: ${view.fact}`] : []),
		...(view.detail ? [view.detail] : []),
	];
	if (facts.length) shown.title = facts.join('. ');
	return shown;
}

export function gates(details: HTMLDetailsElement): Effect.Effect<void, unknown> {
	return Effect.gen(function*() {
		const form = yield* element(details, 'form', HTMLFormElement);
		const body = yield* element(form, 'tbody', HTMLTableSectionElement);
		const table = yield* element(form, 'table', HTMLTableElement);
		const commit = yield* element(form, '.gate-commit', HTMLElement);
		const { repositoryId, stream } = yield* decodeRouteRequestFromFormStrings(
			routes.repositoriesGates,
			{ repositoryId: details.dataset.repositoryId, stream: details.dataset.stream },
		).pipe(Effect.mapError(() => new Refused({ message: 'The dashboard sent a malformed release gate target.' })));
		const render = (view: StreamGates) => {
			const repository = details.dataset.repository;
			const link = node('a', view.commit.slice(0, 12));
			if (repository) {
				link.href = githubHref(repository, 'commit', view.commit);
				link.target = '_blank';
				link.rel = 'noopener noreferrer';
				link.setAttribute('aria-label', `Open commit ${link.textContent} in ${repository} on GitHub in a new tab`);
			}
			commit.replaceChildren('Commit ', link, view.version ? ` · ${view.version}` : '');
			body.replaceChildren(...view.gates.map(entry => {
				const row = node('tr');
				const toggle = node('button', entry.skipped ? 'Restore gate' : 'Skip gate');
				toggle.type = 'button';
				toggle.setAttribute(
					'aria-label',
					`${toggle.textContent} for ${gateLabel(entry.gate)} on ${details.dataset.repository} / ${stream}`,
				);
				listen(toggle, 'click', () =>
					Effect.sync(() => {
						toggle.disabled = true;
					}).pipe(
						Effect.andThen(
							entry.skipped === undefined
								? api(routes.repositoriesGateSkip, { repositoryId, stream, gate: entry.gate })
								: api(routes.repositoriesGateRestore, { repositoryId, stream, gate: entry.gate }),
						),
						Effect.map(render),
						Effect.ensuring(Effect.sync(() => {
							toggle.disabled = false;
						})),
					), form);
				const state = node('td');
				state.append(badge(entry));
				const action = node('td');
				action.append(toggle);
				row.append(node('td', gateLabel(entry.gate)), state, action);
				return row;
			}));
			table.hidden = false;
		};
		let loaded = false;
		const load = Effect.suspend(() => {
			if (!details.open || loaded) return Effect.void;
			loaded = true;
			return api(routes.repositoriesGates, { repositoryId, stream }).pipe(
				Effect.map(render),
				Effect.tapError(() =>
					Effect.sync(() => {
						loaded = false;
					})
				),
			);
		});
		listen(details, 'toggle', () => load, form);
		yield* report(load, form);
	});
}

/** Release cards can edit the stream setting only for an identifiable current check. */
export function releaseCheckControls(form: HTMLFormElement) {
	return Effect.gen(function*() {
		const rows = findAll(form, '[data-release-check][data-check-source]', HTMLElement);
		if (!rows.length) return;
		const target = yield* decodeRouteRequestFromFormStrings(routes.repositoriesGates, {
			repositoryId: form.dataset.repositoryId,
			stream: form.dataset.stream,
		});
		const view = yield* api(routes.repositoriesGates, target);
		for (const row of rows) {
			const { releaseCheck: name, checkSource: source } = row.dataset;
			if (!name || !source) continue;
			const gate: ReleaseGate = { kind: 'check', name };
			const entry = currentCheck(view, gate, source);
			if (!entry) continue;
			const skipped = entry.skipped !== undefined;
			const toggle = node('button', skipped ? 'Restore gate' : 'Skip gate');
			toggle.type = 'button';
			toggle.setAttribute('aria-label', `${toggle.textContent} for check ${name} on ${target.stream}`);
			toggle.title = skipped
				? 'Require checks with this name again for this stream'
				: 'Skip checks with this name on releases of this stream until restored';
			listen(toggle, 'click', () =>
				Effect.sync(() => {
					toggle.disabled = true;
				}).pipe(
					Effect.andThen(api(skipped ? routes.repositoriesGateRestore : routes.repositoriesGateSkip, {
						...target,
						gate,
						expectedCheck: { commit: view.commit, source },
					})),
					Effect.tap(() => Effect.sync(() => location.reload())),
					Effect.tapError(() => Effect.sync(() => {
						toggle.disabled = false;
					})),
				), form);
			row.append(' ', toggle);
		}
	});
}
