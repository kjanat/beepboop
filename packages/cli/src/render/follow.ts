import type { Ask, CLIError, Out, ProgressHandle } from '@kjanat/dreamcli';
import { Clock, Duration, Effect } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import type { Look, State } from '@/cli/render/look.ts';
import { line, lookOf, registryOf, section, table } from '@/cli/render/look.ts';
import { prompted, unprompted } from '@/cli/render/output.ts';
import { buildState, publicationLookState } from '@/cli/render/states.ts';
import { routes } from '@/contract/routes.ts';
import type { BinaryProgress, ExecutionView } from '@/contract/views.ts';
import { retiredStates, undispatchedStates } from '@/contract/views.ts';
import { startApprover } from '@/domain/execution-approvers.ts';
import type { CheckChoice, GateStop } from '@/domain/release-gates.ts';
import { rerunnable, stoppedByGates, waitingCheckNames } from '@/domain/release-gates.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import type { StreamName } from '@/domain/stream-name.ts';

export const followInterval = 5_000;
export const followLimit = Duration.minutes(60);

export interface Followed {
	repository: string;
	repositoryId: number;
	defaultBranch?: string;
	stream: StreamName;
	version: string;
	execution: { id: string };
	bumped: boolean;
	releaseExecution?: string;
}

function links(out: Out, look: Look, execution: ExecutionView): void {
	if (execution.runUrl) line(out, `GitHub workflow run: ${look.link(execution.runUrl)}`);
	if (execution.releaseUrl) line(out, `GitHub release: ${look.link(execution.releaseUrl)}`);
}

function publicationRows(look: Look, execution: ExecutionView) {
	return execution.publications.map(publication => {
		const state = publicationLookState(publication.outcome);
		return {
			package: look.pkg(publication.name),
			registry: registryOf(publication.manager),
			version: look.version(publication.version),
			state: `${look.mark(state)} ${look.state(state, publication.outcome)}`,
		};
	});
}

interface Phase {
	label: string;
	total: number;
	done: number;
	complete: boolean;
	failed: boolean;
	summary: string;
}

function phases(releaseExecution: ExecutionView, binaries: BinaryProgress, finished: boolean): Phase[] {
	const legs = binaries.legs;
	const ended = legs.filter(leg => leg.status === 'completed' || buildState(leg) !== 'waiting').length;
	const broken = legs.filter(leg => buildState(leg) === 'failed').length;
	const total = releaseExecution.requiredPublications || releaseExecution.publications.length;
	const published = releaseExecution.publications.filter(publication => publication.outcome === 'succeeded').length;
	const uploaded = binaries.assets.filter(asset => asset.uploaded).length;
	return [
		...(legs.length
			? [{
				label: 'Building binaries',
				total: legs.length,
				done: ended,
				complete: ended === legs.length,
				failed: broken > 0,
				summary: broken ? `${broken} of ${legs.length} builds failed` : `Built ${legs.length} binaries`,
			}]
			: []),
		{
			label: 'Publishing',
			total,
			done: published,
			complete: finished || (total > 0 && published >= total),
			failed: false,
			summary: `Published ${published} of ${total}`,
		},
		...(binaries.assets.length
			? [{
				label: 'Uploading assets',
				total: binaries.assets.length,
				done: uploaded,
				complete: finished || uploaded === binaries.assets.length,
				failed: false,
				summary: `Uploaded ${uploaded} of ${binaries.assets.length} assets`,
			}]
			: []),
	];
}

function binaryRows(look: Look, binaries: BinaryProgress) {
	return binaries.legs.map(leg => {
		const kind = leg.kind ?? leg.state;
		const built = buildState(leg);
		const asset = binaries.assets.find(entry => entry.build === leg.build && entry.target === leg.target);
		const upload: State = asset?.uploaded ? 'published' : 'waiting';
		return {
			binary: look.pkg(leg.build),
			target: leg.target,
			build: `${look.mark(built)} ${look.state(built, kind)}`,
			asset: asset?.name ?? '',
			upload: `${look.mark(upload)} ${look.state(upload, asset?.uploaded ? 'uploaded' : 'waiting')}`,
		};
	});
}

function snapshot(client: Client, followed: Followed): Effect.Effect<ExecutionView[], CLIError> {
	return client.call(routes.executionsList, {
		repository: followed.repository,
		stream: followed.stream,
		version: followed.version,
	}).pipe(
		Effect.map(rows =>
			rows.filter(row => row.repositoryId === followed.repositoryId && row.stream === followed.stream)
		),
	);
}

export interface CheckAnswers {
	ask?: Ask;
	yes: boolean;
}

const checkOptions = [
	{ value: 'rerun', label: 'Rerun the failed checks and wait' },
	{ value: 'skip', label: 'Skip these checks for this release only' },
	{ value: 'always', label: 'Skip these checks for this and all future releases on this stream' },
	{ value: 'stop', label: 'Stop' },
] as const satisfies readonly { value: CheckChoice | 'stop'; label: string }[];

const [rerunOption, ...laterOptions] = checkOptions;

const chosenNote: Record<CheckChoice, string> = {
	rerun: 'Beepboop reruns the failed checks and publishes once they pass.',
	skip: 'This release ignores the checks that stopped it.',
	always: 'Every later release of this stream ignores these checks too.',
};

function checkChoice(
	answers: CheckAnswers,
	reran: boolean,
	stop: GateStop,
): Effect.Effect<CheckChoice | 'stop' | 'unanswered', CLIError> {
	const ask = answers.ask;
	if (answers.yes) return Effect.succeed(reran || !rerunnable(stop) ? 'unanswered' : 'rerun');
	if (!ask) return Effect.succeed('unanswered');
	return unprompted(
		prompted(() =>
			ask({
				kind: 'select',
				message: 'The checks stopped the release. What next?',
				choices: rerunnable(stop) ? [rerunOption, ...laterOptions] : [...laterOptions],
			})
		),
		() => Effect.succeed('unanswered'),
	).pipe(
		Effect.map(answer => checkOptions.find(option => option.value === answer)?.value ?? 'unanswered'),
	);
}

export function followRelease(
	client: Client,
	out: Out,
	followed: Followed,
	answers: CheckAnswers = { yes: false },
): Effect.Effect<void, CLIError> {
	return Effect.gen(function*() {
		const look = lookOf(out);
		let spinner = out.spinner(
			followed.bumped
				? `Preparing version ${look.version(followed.version)}`
				: `Starting the release of ${look.version(followed.version)}`,
			{ concurrent: true },
		);
		const bars = new Map<string, { handle: ProgressHandle; done: number }>();
		const open = () => [...bars.values()].filter(bar => bar.done >= 0);
		const advance = (current: readonly Phase[]) => {
			for (const phase of current) {
				const bar = bars.get(phase.label)
					?? { handle: out.progress({ total: phase.total, label: phase.label, concurrent: true }), done: 0 };
				if (bar.done < 0) continue;
				if (!bars.has(phase.label)) {
					bars.set(phase.label, bar);
					bar.handle.update(phase.done);
				} else if (bar.done !== phase.done) bar.handle.update(phase.done);
				bar.done = phase.done;
				if (!phase.complete) continue;
				bar.done = -1;
				if (phase.failed) bar.handle.fail(phase.summary);
				else bar.handle.done(phase.summary);
			}
		};
		let started = false;
		let announced = !followed.bumped;
		let preparationExecutionId = followed.execution.id;
		let releaseExecutionId = followed.releaseExecution ?? (followed.bumped ? undefined : followed.execution.id);
		let reran = false;
		const start = yield* Clock.monotonicTimeNanos;
		while (Duration.isLessThan(Duration.nanos((yield* Clock.monotonicTimeNanos) - start), followLimit)) {
			yield* client.pause(followInterval);
			const rows = yield* snapshot(client, followed);
			const execution = rows.find(row => row.id === preparationExecutionId);
			const prepared = execution?.preparationResult;
			const releaseExecution = rows.find(row => {
				if (releaseExecutionId !== undefined) return row.id === releaseExecutionId;
				if (
					row.operation !== releaseOperation || row.version !== followed.version || row.approvedBy !== startApprover
				) {
					return false;
				}
				if (row.started?.preparationId) return row.started.preparationId === preparationExecutionId;
				return prepared?.kind === 'via-direct-commit' && row.sourceSha === prepared.head;
			});
			if (!announced && execution) {
				if (retiredStates.includes(execution.state)) {
					spinner.fail();
					out.error(`Version preparation stopped: ${execution.reason ?? execution.state}`);
					out.setExitCode(1);
					return;
				}
				if (execution.state === 'succeeded' && prepared) {
					announced = true;
					if (prepared.kind === 'via-version-pr') {
						const pr = `Version PR ${look.link(prepared.url)}`;
						if (!prepared.autoMerge) {
							spinner.succeed(pr);
							line(out, 'Merging the version PR publishes the release, and nothing asks again.');
							return;
						}
						line(out, pr);
					} else {
						spinner.update(
							`Version commit ${look.sha(prepared.head)} is on ${
								followed.defaultBranch ?? 'the default branch'
							}. Waiting for Beepboop to see it`,
						);
					}
				}
			}
			if (releaseExecution?.operation !== releaseOperation) {
				if (announced && prepared?.autoMerge) {
					const merge = prepared.autoMerge;
					if (merge.state === 'refused') {
						spinner.fail();
						out.error(merge.note);
						out.setExitCode(1);
						return;
					}
					spinner.update(
						merge.state === 'pending'
							? 'Enabling GitHub auto-merge for the version PR'
							: 'Waiting for GitHub to merge the version PR and Beepboop to start publication',
					);
				}
				continue;
			}
			const correction = releaseExecution.changelogPreparationId;
			if (correction) {
				preparationExecutionId = correction;
				releaseExecutionId = undefined;
				announced = false;
				started = false;
				bars.clear();
				const link = look.link(
					new URL(
						`/executions?execution=${encodeURIComponent(correction)}#${encodeURIComponent(correction)}`,
						client.origin,
					).href,
					look.id(correction),
				);
				line(out, `Reconciling the changelog · preparation ${link}`);
				spinner.update(`Waiting for changelog preparation ${link}`);
				continue;
			}
			releaseExecutionId = releaseExecution.id;
			const sha = look.sha(releaseExecution.sourceSha);
			if (releaseExecution.state === 'awaiting-approval') {
				const checks = waitingCheckNames(releaseExecution);
				if (checks.length) spinner.update(`Waiting for checks on ${sha}: ${checks.join(', ')}`);
				else {
					spinner.update(
						releaseExecution.reason ? `${sha}: ${releaseExecution.reason}` : `Waiting for checks on ${sha}`,
					);
				}
				continue;
			}
			if (undispatchedStates.includes(releaseExecution.state)) {
				spinner.update(`Dispatching ${releaseExecution.workflowFile ?? 'the release workflow'} for ${sha}`);
				continue;
			}
			const binaries = yield* client.call(routes.executionsBinaries, {
				id: releaseExecution.id,
				repositoryId: releaseExecution.repositoryId,
			});
			const finished = releaseExecution.state === 'succeeded';
			const report = () => {
				if (releaseExecution.publications.length) {
					section(out, 'Publications');
					table(out, publicationRows(look, releaseExecution));
				}
				if (binaries.legs.length) {
					section(out, 'Binaries');
					table(out, binaryRows(look, binaries));
				}
				links(out, look, releaseExecution);
			};
			if (retiredStates.includes(releaseExecution.state)) {
				const reason = releaseExecution.reason ?? `The release stopped: ${releaseExecution.state}`;
				if (started) {
					advance(phases(releaseExecution, binaries, false).filter(phase => bars.has(phase.label)));
					for (const bar of open()) bar.handle.fail();
				} else spinner.fail();
				out.error(reason);
				report();
				if (releaseExecution.state === 'failed' && stoppedByGates(releaseExecution) && !out.jsonMode) {
					const choice: CheckChoice | 'stop' | 'unanswered' = yield* checkChoice(
						answers,
						reran,
						releaseExecution,
					);
					const hint = `Choose with beepboop executions checks ${releaseExecution.id} --choice rerun, skip or always`;
					if (choice === 'unanswered') {
						out.error(hint);
					} else if (choice !== 'stop') {
						const refused = yield* client.call(routes.executionsChecks, {
							id: releaseExecution.id,
							repositoryId: releaseExecution.repositoryId,
							choice,
						}).pipe(Effect.as(undefined), Effect.catch(error => Effect.succeed(error.message)));
						if (refused !== undefined) {
							out.error(refused);
							out.error(hint);
							out.setExitCode(1);
							return;
						}
						line(out, chosenNote[choice]);
						reran ||= choice === 'rerun';
						bars.clear();
						started = false;
						spinner = out.spinner(`Waiting for checks on ${sha}`, { concurrent: true });
						continue;
					}
				}
				out.setExitCode(1);
				return;
			}
			if (!started) {
				started = true;
				spinner.succeed(
					releaseExecution.runUrl
						? `GitHub workflow run ${look.link(releaseExecution.runUrl)}`
						: `Release of ${sha} started`,
				);
			}
			advance(phases(releaseExecution, binaries, finished));
			if (finished) {
				line(
					out,
					`${look.mark('published')} Released ${look.version(followed.version)} of ${look.pkg(followed.repository)}`,
				);
				report();
				return;
			}
		}
		if (started) {
			for (const bar of open()) bar.handle.fail();
		} else spinner.fail();
		out.error(
			`Stopped following ${look.version(followed.version)} after ${
				Duration.toMinutes(followLimit)
			} minutes. The release goes on in Beepboop. Follow it with beepboop executions list --repository ${followed.repository}.`,
		);
		out.setExitCode(1);
	});
}
