import type { Ask, CLIError, Out } from '@kjanat/dreamcli';
import { Clock, Duration, Effect } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import { githubUrl, line, releaseLookOf } from '@/cli/render/look.ts';
import { prompted, unprompted } from '@/cli/render/output.ts';
import {
	binaryStatus,
	jobProgress,
	liveStatus,
	releaseReport,
	runLink,
	workflowLink,
} from '@/cli/render/release-progress.ts';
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
	execution: Pick<ExecutionView, 'id' | 'sourceSha' | 'workflowFile'>;
	bumped: boolean;
	releaseExecution?: string;
}

function publicationFor(rows: ExecutionView[], preparation: ExecutionView | undefined, followed: Followed) {
	const releases = rows.filter(row => row.operation === releaseOperation);
	const linked = releases.find(row => row.started?.preparationId === followed.execution.id);
	if (linked) return linked;
	// Older direct commits have no preparation ID. A PR merge can replace the original SHA.
	const result = preparation?.preparationResult;
	if (result?.kind !== 'via-direct-commit') return undefined;
	const sameCommit = releases.filter(row => !row.started?.preparationId && row.sourceSha === result.head);
	return sameCommit.find(row => row.approvedBy === startApprover || row.started)
		?? sameCommit.find(row => row.state !== 'cancelled');
}

function snapshot(client: Client, followed: Followed, releaseId: string | undefined) {
	const { repository, repositoryId, stream, version } = followed;
	return client.call(routes.executionsList, { repository, stream, version }).pipe(Effect.map(listed => {
		const rows = listed.filter(row => row.repositoryId === repositoryId && row.stream === stream);
		const preparation = rows.find(row => row.id === followed.execution.id);
		const release = releaseId === undefined
			? publicationFor(rows, preparation, followed)
			: rows.find(row => row.id === releaseId && row.operation === releaseOperation);
		return { preparation, release };
	}));
}

const reference = ({ id, repositoryId }: ExecutionView) => ({ id, repositoryId });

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

const recoverChecks = Effect.fnUntraced(function*(
	client: Client,
	out: Out,
	execution: ExecutionView,
	answers: CheckAnswers,
	reran: boolean,
) {
	if (execution.state !== 'failed' || !stoppedByGates(execution) || out.jsonMode) return;
	const choice = yield* checkChoice(answers, reran, execution);
	if (choice === 'stop') return;
	const hint = `Choose with beepboop executions checks ${execution.id} --choice rerun, skip or always`;
	if (choice === 'unanswered') {
		out.error(hint);
		return;
	}
	const result = yield* Effect.result(client.call(routes.executionsChecks, { ...reference(execution), choice }));
	if (result._tag === 'Failure') {
		out.error(result.failure.message);
		out.error(hint);
		return;
	}
	line(out, chosenNote[choice]);
	return choice;
});

function optionalProgress(out: Out) {
	let warning: string | undefined;
	return <A>(label: string, read: Effect.Effect<A, CLIError>) => read.pipe(Effect.catch(error => {
		if (warning !== error.message) out.warn(`Could not read ${label}: ${error.message}`);
		warning = error.message;
		return Effect.undefined;
	}));
}

export function followRelease(
	client: Client,
	out: Out,
	followed: Followed,
	answers: CheckAnswers = { yes: false },
): Effect.Effect<void, CLIError> {
	return Effect.gen(function*() {
		const { repository, execution, version } = followed;
		const look = releaseLookOf(out);
		const source = look.commit(repository, execution.sourceSha);
		const prepare = execution.workflowFile
			? `Dispatching ${workflowLink(look, execution, repository)} for ${source}`
			: `Preparing the version commit from ${source}`;
		let spinner = out.spinner(followed.bumped ? prepare : `Waiting for publication of ${source}`, { concurrent: true });
		const stop = (reason: string) => {
			spinner.fail();
			out.error(reason);
			out.setExitCode(1);
		};
		const read = optionalProgress(out);
		const progressFor = (row: ExecutionView) =>
			read('live release progress', client.call(routes.executionsProgress, reference(row)));
		const announced = new Set<string>();
		const announce = (text: string) => {
			if (!announced.has(text)) line(out, text);
			announced.add(text);
		};
		const announceRun = (row: ExecutionView, phase: string) => {
			const link = runLink(look, row);
			if (link) announce(`${phase} execution ${look.execution(client.origin, row.id)} | GitHub workflow run ${link}`);
		};
		let preparing = followed.bumped;
		let releaseId = followed.releaseExecution ?? (preparing ? undefined : execution.id);
		let reran = false;
		const start = yield* Clock.monotonicTimeNanos;
		while (Duration.isLessThan(Duration.nanos((yield* Clock.monotonicTimeNanos) - start), followLimit)) {
			yield* client.pause(followInterval);
			const { preparation, release } = yield* snapshot(client, followed, releaseId);
			const result = preparation?.preparationResult;
			if (preparing && preparation) {
				if (retiredStates.includes(preparation.state)) {
					return stop(`Version preparation stopped: ${preparation.reason ?? preparation.state}`);
				}
				announceRun(preparation, 'Preparation');
				if (preparation.state === 'succeeded' && result) {
					preparing = false;
					if (result.kind === 'via-version-pr') {
						const pr = `Version PR ${look.link(result.url)}`;
						if (!result.autoMerge) {
							spinner.succeed(pr);
							return line(out, 'Merging the version PR publishes the release, and nothing asks again.');
						}
						line(out, pr);
					} else {
						const commit = look.commit(repository, result.head);
						const branch = followed.defaultBranch ?? 'the default branch';
						line(out, `${look.mark('published')} Pushed version commit ${commit} to ${branch}`);
						spinner.update(`Waiting for Beepboop to queue publication for ${commit}`);
					}
				} else if (preparation.runId !== undefined) {
					const progress = yield* progressFor(preparation);
					const waiting = `Waiting for preparation run ${runLink(look, preparation)}`;
					spinner.update(jobProgress(look, preparation, progress) ?? waiting);
				}
			}
			if (!release) {
				if (preparing || !result?.autoMerge) continue;
				const merge = result.autoMerge;
				if (merge.state === 'refused') return stop(merge.note);
				const pr = look.link(result.url, 'version PR');
				spinner.update(
					merge.state === 'pending'
						? `Enabling GitHub auto-merge for the ${pr}`
						: `Waiting for GitHub to merge the ${pr}`,
				);
				continue;
			}

			const id = look.execution(client.origin, release.id);
			if (releaseId === undefined && release.runId === undefined) announce(`Release execution ${id}`);
			releaseId = release.id;
			const sha = look.commit(release.repository, release.sourceSha);
			const { reason, state, confirmedTag, releaseUrl } = release;
			if (state === 'awaiting-approval') {
				const checks = waitingCheckNames(release);
				if (!checks.length) {
					spinner.update(reason ? `${reason} | ${sha}` : `Waiting for approval of ${sha}`);
					continue;
				}
				const readiness = yield* read(
					'pending check links',
					client.call(routes.executionsApprovalReadiness, reference(release)),
				);
				const labels = readiness?.pending.map(check => {
					if (check.runId === undefined) return check.message;
					const url = githubUrl(release.repository, 'actions', 'runs', String(check.runId));
					return look.link(url, check.checkName ?? check.message);
				});
				spinner.update(`Waiting for checks on ${sha} | ${(labels?.length ? labels : checks).join(', ')}`);
				continue;
			}
			if (release.runId === undefined && undispatchedStates.includes(state)) {
				const workflow = workflowLink(look, release, release.repository);
				spinner.update(reason ? `${reason} | ${workflow} | ${sha}` : `Dispatching ${workflow} for ${sha}`);
				continue;
			}
			announceRun(release, 'Release');
			if (confirmedTag) {
				const tag = look.link(githubUrl(repository, 'tree', confirmedTag), confirmedTag);
				announce(`Git tag ${tag} | ${sha}`);
			}
			if (releaseUrl) {
				const published = release.publications.find(row =>
					row.manager === 'github-release' && row.outcome === 'succeeded'
				);
				announce(`GitHub release ${look.link(releaseUrl, published?.version ?? version)}`);
			}
			const finished = state === 'succeeded';
			const retired = retiredStates.includes(state);
			const [binaries, progress] = yield* Effect.all([
				release.hasBinaryPlan
					? client.call(routes.executionsBinaries, reference(release))
					: Effect.succeed<BinaryProgress>({ legs: [], assets: [] }),
				finished || retired ? Effect.undefined : progressFor(release),
			], { concurrency: 2 });
			if (!finished && !retired) {
				spinner.update(liveStatus(look, release, sha, progress, binaries));
				continue;
			}
			if (finished) {
				spinner.stop();
				const released = `${look.mark('published')} Released ${look.version(version)} of ${look.pkg(repository)}`;
				line(out, `${released} from ${sha} | ${id}`);
				return releaseReport(out, look, release, binaries);
			}
			const failure = reason ?? `The release stopped: ${state}`;
			spinner.fail([failure, ...binaryStatus(binaries)].join(' | '));
			out.error(failure);
			releaseReport(out, look, release, binaries);
			const choice: CheckChoice | undefined = yield* recoverChecks(client, out, release, answers, reran);
			if (!choice) return out.setExitCode(1);
			reran ||= choice === 'rerun';
			spinner = out.spinner(`Waiting for checks on ${sha}`, { concurrent: true });
		}
		const minutes = Duration.toMinutes(followLimit);
		stop(
			`Stopped following ${
				look.version(version)
			} after ${minutes} minutes. The release goes on in Beepboop. Follow it with beepboop executions list --repository ${repository}.`,
		);
	});
}
