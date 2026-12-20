import type { Ask, CLIError, Out } from '@kjanat/dreamcli';
import { Clock, Duration, Effect, Result } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import type { Look, State } from '@/cli/render/look.ts';
import { line, look, registryOf, section, short, table } from '@/cli/render/look.ts';
import { prompted, unprompted } from '@/cli/render/output.ts';
import { buildState, publicationLookState } from '@/cli/render/states.ts';
import { routes } from '@/contract/routes.ts';
import type { BinaryProgress, ExecutionProgress, ExecutionView } from '@/contract/views.ts';
import { retiredStates, undispatchedStates } from '@/contract/views.ts';
import { startApprover } from '@/domain/execution-approvers.ts';
import {
	identityPackageName,
	matchesPublication,
	parseIdentityUpgradingLegacyTypes,
} from '@/domain/package-identity.ts';
import type { CheckChoice, GateStop } from '@/domain/release-gates.ts';
import { rerunnable, stoppedByGates, waitingCheckNames } from '@/domain/release-gates.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import type { StreamName } from '@/domain/stream-name.ts';

export function releaseLookOf(out: Out): Look {
	return look(out.color, out.isHyperlinkSupported);
}

export const followInterval = 5_000;
export const followLimit = Duration.minutes(60);

export interface Followed {
	repository: string;
	repositoryId: number;
	defaultBranch?: string;
	stream: StreamName;
	version: string;
	execution: Pick<ExecutionView, 'id' | 'sourceSha' | 'workflowFile'>;
	bumped: boolean;
	releaseExecution?: string;
}

function githubUrl(repository: string, ...segments: string[]): string {
	return new URL(
		segments.flatMap(segment => segment.split('/')).map(encodeURIComponent).join('/'),
		`https://github.com/${repository}/`,
	).href;
}

export function commitLink(look: Look, repository: string, sha: string): string {
	return look.link(githubUrl(repository, 'commit', sha), short(sha));
}

export function executionLink(look: Look, origin: string, id: string): string {
	const url = new URL('/executions', origin);
	url.searchParams.set('execution', id);
	url.hash = encodeURIComponent(id);
	return look.link(url.href, short(id));
}

function workflowLink(
	look: Look,
	execution: Pick<ExecutionView, 'workflowFile' | 'sourceSha'>,
	repository: string,
): string {
	const file = execution.workflowFile;
	if (!file) return 'the release workflow';
	return look.link(githubUrl(repository, 'blob', execution.sourceSha, '.github', 'workflows', file), file);
}

function runLink(look: Look, execution: ExecutionView): string | undefined {
	if (execution.runId !== undefined) {
		const url = execution.runUrl ?? githubUrl(execution.repository, 'actions', 'runs', String(execution.runId));
		return look.link(url, String(execution.runId));
	}
	return execution.runUrl && look.link(execution.runUrl);
}

function publicationRows(look: Look, execution: ExecutionView) {
	return execution.publications.map(publication => {
		const state = publicationLookState(publication.outcome);
		return {
			package: look.pkg(publication.name),
			registry: registryOf(publication.manager),
			version: publication.url ? look.link(publication.url, publication.version) : look.version(publication.version),
			state: `${look.mark(state)} ${look.state(state, publication.outcome)}`,
		};
	});
}

function jobProgress(
	look: Look,
	execution: ExecutionView,
	progress: ExecutionProgress | undefined,
): string | undefined {
	const jobs = progress?.runId === execution.runId ? progress?.jobs ?? [] : [];
	const active = jobs.filter(job => job.state === 'running');
	const current = active.length ? active : jobs.filter(job => job.state === 'waiting');
	if (!current.length) return undefined;
	const labels = current.map(job => {
		const url = job.id === undefined || !execution.runUrl ? undefined : `${execution.runUrl}/job/${job.id}`;
		const name = url ? look.link(url, job.name) : job.name;
		const step = job.step && (url ? look.link(`${url}#step:${job.step.number}:1`, job.step.name) : job.step.name);
		return step ? `${name} · ${step}` : name;
	});
	return `${active.length ? 'Running' : 'Waiting for'} ${labels.join(', ')}`;
}

function packageProgress(look: Look, execution: ExecutionView, progress: ExecutionProgress | undefined): string[] {
	const ledger = progress?.packages ?? [];
	if (ledger.length) {
		const display = (row: ExecutionProgress['packages'][number]) => {
			const label = `${row.name} ${row.version} (${registryOf(row.manager)})`;
			return row.url ? look.link(row.url, label) : label;
		};
		const published = ledger.filter(row => row.state === 'published' || row.state === 'reused');
		return [
			`Published ${published.length}/${ledger.length}${
				published.length ? ` · ${published.map(display).join(', ')}` : ''
			}`,
			...([
				['claimed', 'Publishing'],
				['uploaded', 'Waiting for registry confirmation'],
				['rate-limited', 'Waiting for registry rate limit'],
				['planned', 'Queued'],
				['failed-retryable', 'Needs retry'],
				['failed-permanent', 'Failed'],
			] as const).flatMap(([state, label]) => {
				const rows = ledger.filter(row => row.state === state);
				return rows.length ? [`${label} ${rows.map(display).join(', ')}`] : [];
			}),
		];
	}
	const reports = execution.publications.filter(publication =>
		publication.manager !== 'workflow' && publication.manager !== 'github-release'
	);
	const published = reports.filter(row => row.outcome === 'succeeded');
	const expected = (execution.requiredPackageIds ?? []).flatMap(id => {
		const parsed = parseIdentityUpgradingLegacyTypes(id);
		return Result.isSuccess(parsed) ? [{ id, name: identityPackageName(parsed.success) }] : [];
	});
	if (!reports.length && !expected.length) return [];
	const pending = expected.filter(pkg => !published.some(row => matchesPublication(pkg.id, row)));
	const total = published.length + pending.length;
	const display = published.map(row => {
		const label = `${row.name} ${row.version} (${registryOf(row.manager)})`;
		return row.url ? look.link(row.url, label) : label;
	});
	return [
		`Published ${published.length}${expected.length ? `/${total}` : ''}${
			display.length ? ` · ${display.join(', ')}` : ''
		}`,
		...(pending.length ? [`Awaiting publication reports for ${pending.map(pkg => pkg.name).join(', ')}`] : []),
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

function binaryStatus(binaries: BinaryProgress): string[] {
	const complete = binaries.legs.filter(leg => buildState(leg) !== 'waiting');
	const failed = binaries.legs.filter(leg => buildState(leg) === 'failed');
	const running = binaries.legs.filter(leg => leg.state === 'running');
	const uploaded = binaries.assets.filter(asset => asset.uploaded);
	return [
		...(binaries.legs.length
			? [
				`Builds ${complete.length}/${binaries.legs.length}${failed.length ? ` · ${failed.length} failed` : ''}${
					running.length ? ` · ${running.map(leg => leg.job).join(', ')}` : ''
				}`,
			]
			: []),
		...(binaries.assets.length
			? [
				`Assets uploaded ${uploaded.length}/${binaries.assets.length}${
					uploaded.length ? ` · ${uploaded.map(asset => asset.name).join(', ')}` : ''
				}`,
			]
			: []),
	];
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
		const look = releaseLookOf(out);
		const source = commitLink(look, followed.repository, followed.execution.sourceSha);
		const prepare = followed.execution.workflowFile
			? `Dispatching ${workflowLink(look, followed.execution, followed.repository)} for ${source}`
			: `Preparing the version commit from ${source}`;
		let spinner = out.spinner(
			followed.bumped ? prepare : `Waiting for publication of ${source}`,
			{ concurrent: true },
		);
		let announced = !followed.bumped;
		let preparationExecutionId = followed.execution.id;
		let releaseExecutionId = followed.releaseExecution ?? (followed.bumped ? undefined : followed.execution.id);
		const shownRuns = new Set<number>();
		let shownRelease: string | undefined;
		let shownTag: string | undefined;
		let progressWarning: string | undefined;
		const progressFor = (execution: ExecutionView) =>
			client.call(routes.executionsProgress, {
				id: execution.id,
				repositoryId: execution.repositoryId,
			}).pipe(Effect.catch(error => {
				if (progressWarning !== error.message) out.warn(`Could not read live release progress: ${error.message}`);
				progressWarning = error.message;
				return Effect.undefined;
			}));
		const announceRun = (execution: ExecutionView, phase: string) => {
			const link = runLink(look, execution);
			if (execution.runId !== undefined && link && !shownRuns.has(execution.runId)) {
				shownRuns.add(execution.runId);
				line(
					out,
					`${phase} execution ${executionLink(look, client.origin, execution.id)} · GitHub workflow run ${link}`,
				);
			}
		};
		let reran = false;
		const start = yield* Clock.monotonicTimeNanos;
		while (Duration.isLessThan(Duration.nanos((yield* Clock.monotonicTimeNanos) - start), followLimit)) {
			yield* client.pause(followInterval);
			const rows = yield* snapshot(client, followed);
			const execution = rows.find(row => row.id === preparationExecutionId);
			const prepared = execution?.preparationResult;
			const candidates = prepared?.kind === 'via-direct-commit'
				? rows.filter(row => row.operation === releaseOperation && row.sourceSha === prepared.head)
				: [];
			const releaseExecution = releaseExecutionId === undefined
				? rows.find(row => row.operation === releaseOperation && row.started?.preparationId === preparationExecutionId)
					?? candidates.find(row =>
						row.started?.preparationId === undefined
						&& (row.approvedBy === startApprover || row.started !== undefined)
					)
					?? candidates.find(row => row.started?.preparationId === undefined && row.state !== 'cancelled')
				: rows.find(row => row.id === releaseExecutionId);
			if (!announced && execution) {
				if (retiredStates.includes(execution.state)) {
					spinner.fail();
					out.error(`Version preparation stopped: ${execution.reason ?? execution.state}`);
					out.setExitCode(1);
					return;
				}
				announceRun(execution, 'Preparation');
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
						const commit = commitLink(look, followed.repository, prepared.head);
						line(
							out,
							`${look.mark('published')} Pushed version commit ${commit} to ${
								followed.defaultBranch ?? 'the default branch'
							}`,
						);
						spinner.update(`Waiting for Beepboop to queue publication for ${commit}`);
					}
				} else if (execution.runId !== undefined) {
					const progress = yield* progressFor(execution);
					spinner.update(
						jobProgress(look, execution, progress) ?? `Waiting for preparation run ${runLink(look, execution)}`,
					);
				}
			}
			if (releaseExecution?.operation !== releaseOperation) {
				if (announced && prepared?.kind === 'via-version-pr' && prepared.autoMerge) {
					const merge = prepared.autoMerge;
					if (merge.state === 'refused') {
						spinner.fail();
						out.error(merge.note);
						out.setExitCode(1);
						return;
					}
					const pr = look.link(prepared.url, 'version PR');
					spinner.update(
						merge.state === 'pending'
							? `Enabling GitHub auto-merge for the ${pr}`
							: `Waiting for GitHub to merge the ${pr}`,
					);
				}
				continue;
			}
			const correction = releaseExecution.changelogPreparationId;
			if (correction) {
				preparationExecutionId = correction;
				releaseExecutionId = undefined;
				announced = false;
				const link = executionLink(look, client.origin, correction);
				line(out, `Reconciling the changelog · preparation ${link}`);
				spinner.update(`Waiting for changelog preparation ${link}`);
				continue;
			}
			if (releaseExecutionId === undefined && releaseExecution.runId === undefined) {
				line(out, `Release execution ${executionLink(look, client.origin, releaseExecution.id)}`);
			}
			releaseExecutionId = releaseExecution.id;
			const sha = commitLink(look, releaseExecution.repository, releaseExecution.sourceSha);
			if (releaseExecution.state === 'awaiting-approval') {
				const checks = waitingCheckNames(releaseExecution);
				if (checks.length) {
					const readiness = yield* client.call(routes.executionsApprovalReadiness, {
						id: releaseExecution.id,
						repositoryId: releaseExecution.repositoryId,
					}).pipe(Effect.catch(error => {
						if (progressWarning !== error.message) out.warn(`Could not read pending check links: ${error.message}`);
						progressWarning = error.message;
						return Effect.undefined;
					}));
					const labels = readiness?.pending.length
						? readiness.pending.map(check =>
							check.runId === undefined
								? check.message
								: look.link(
									githubUrl(releaseExecution.repository, 'actions', 'runs', String(check.runId)),
									check.checkName ?? check.message,
								)
						)
						: checks;
					spinner.update(`Waiting for checks on ${sha} · ${labels.join(', ')}`);
				} else {
					spinner.update(
						releaseExecution.reason ? `${releaseExecution.reason} · ${sha}` : `Waiting for approval of ${sha}`,
					);
				}
				continue;
			}
			if (releaseExecution.runId === undefined && undispatchedStates.includes(releaseExecution.state)) {
				spinner.update(
					releaseExecution.reason
						? `${releaseExecution.reason} · ${
							workflowLink(look, releaseExecution, releaseExecution.repository)
						} · ${sha}`
						: `Dispatching ${workflowLink(look, releaseExecution, releaseExecution.repository)} for ${sha}`,
				);
				continue;
			}
			announceRun(releaseExecution, 'Release');
			if (releaseExecution.confirmedTag && shownTag !== releaseExecution.confirmedTag) {
				shownTag = releaseExecution.confirmedTag;
				line(out, `Git tag ${look.link(githubUrl(followed.repository, 'tree', shownTag), shownTag)} · ${sha}`);
			}
			if (releaseExecution.releaseUrl && shownRelease !== releaseExecution.releaseUrl) {
				shownRelease = releaseExecution.releaseUrl;
				line(
					out,
					`GitHub release ${
						look.link(
							shownRelease,
							releaseExecution.publications.find(row => row.manager === 'github-release' && row.outcome === 'succeeded')
								?.version ?? followed.version,
						)
					}`,
				);
			}
			const finished = releaseExecution.state === 'succeeded';
			const retired = retiredStates.includes(releaseExecution.state);
			const emptyBinaries: BinaryProgress = { legs: [], assets: [] };
			const [binaries, progress] = yield* Effect.all([
				releaseExecution.hasBinaryPlan
					? client.call(routes.executionsBinaries, {
						id: releaseExecution.id,
						repositoryId: releaseExecution.repositoryId,
					})
					: Effect.succeed(emptyBinaries),
				finished || retired ? Effect.undefined : progressFor(releaseExecution),
			], { concurrency: 2 });
			const report = () => {
				if (releaseExecution.publications.length) {
					section(out, 'Publications');
					table(out, publicationRows(look, releaseExecution));
				}
				if (binaries.legs.length) {
					section(out, 'Binaries');
					table(out, binaryRows(look, binaries));
				}
			};
			if (retired) {
				const reason = releaseExecution.reason ?? `The release stopped: ${releaseExecution.state}`;
				spinner.fail([reason, ...binaryStatus(binaries)].join(' · '));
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
						releaseExecutionId = releaseExecution.id;
						spinner = out.spinner(`Waiting for checks on ${sha}`, { concurrent: true });
						continue;
					}
				}
				out.setExitCode(1);
				return;
			}
			if (finished) {
				spinner.stop();
				line(
					out,
					`${look.mark('published')} Released ${look.version(followed.version)} of ${
						look.pkg(followed.repository)
					} from ${sha} · ${executionLink(look, client.origin, releaseExecution.id)}`,
				);
				report();
				return;
			}
			const state = jobProgress(look, releaseExecution, progress)
				?? (releaseExecution.reason ? `${releaseExecution.reason} · ${sha}` : undefined)
				?? (releaseExecution.state === 'verifying' ? `Beepboop is verifying publication from ${sha}` : undefined)
				?? (releaseExecution.runId === undefined
					? `Waiting for ${workflowLink(look, releaseExecution, releaseExecution.repository)} on ${sha}`
					: `Waiting for updates from workflow run ${runLink(look, releaseExecution)}`);
			const run = runLink(look, releaseExecution);
			spinner.update([
				...(run && !state.includes(run) ? [`Run ${run}`] : []),
				state,
				...packageProgress(look, releaseExecution, progress),
				...binaryStatus(binaries),
			].join(' · '));
		}
		spinner.fail();
		out.error(
			`Stopped following ${look.version(followed.version)} after ${
				Duration.toMinutes(followLimit)
			} minutes. The release goes on in Beepboop. Follow it with beepboop executions list --repository ${followed.repository}.`,
		);
		out.setExitCode(1);
	});
}
