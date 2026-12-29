import type { Ask, CLIError, Out } from '@kjanat/dreamcli';
import { arg, flag, wasExplicit } from '@kjanat/dreamcli';
import { Effect } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import { base, connected, repositoryFlag } from '@/cli/command.ts';
import type { ReleaseOptions } from '@/cli/commands/release/review.ts';
import {
	decodeRelease,
	printPreview,
	streamSchema,
	summarySchema,
	versionPrMergeOf,
} from '@/cli/commands/release/review.ts';
import { checkoutRepository } from '@/cli/git-checkout.ts';
import { followRelease } from '@/cli/render/follow.ts';
import { line, releaseLookOf, step } from '@/cli/render/look.ts';
import { emit, failure, prompted, unprompted } from '@/cli/render/output.ts';
import { streamNameFlag } from '@/cli/stream-flag.ts';
import type { InputOf } from '@/contract/routes.ts';
import { routes } from '@/contract/routes.ts';
import { packageLabel } from '@/domain/package-label.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { startsReleases } from '@/domain/repository-release-view.ts';
import { semverPattern } from '@/domain/semver.ts';
import { autoMergeMethods, defaultVersionLanding } from '@/domain/setup-terms.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { streamEntries } from '@/domain/stream-name.ts';
import { semanticVersionIncrements } from '@/domain/version-request.ts';

export type ReleaseVersionInput = InputOf<typeof routes.releasesPlan>['version'];

export function releaseVersion(value: string): Effect.Effect<ReleaseVersionInput, CLIError> {
	const bump = semanticVersionIncrements.find(increment => increment === value);
	return bump ? Effect.succeed({ bump }) : semverPattern.test(value)
		? Effect.succeed(value)
		: Effect.fail(failure('Choose patch, minor, major or an explicit semantic version', 'INVALID_VERSION'));
}

function releaseRepository(
	client: Client,
	options: ReleaseOptions,
	ask: Ask,
	out: Out,
	cwd = process.cwd(),
): Effect.Effect<void, CLIError> {
	return Effect.gen(function*() {
		const look = releaseLookOf(out);
		const reference = options.repository ?? (yield* checkoutRepository(cwd));
		const repository = yield* step(
			out,
			`Reading ${look.pkg(reference)} from Beepboop`,
			client.call(routes.repositoriesResolve, { repository: reference }),
			found => `${look.pkg(found.name)} releases from ${found.defaultBranch}`,
		);
		const configured = streamEntries(repository.configuration?.streams ?? {});
		if (!configured.length) {
			return yield* Effect.fail(
				failure(
					`${repository.name} has no configured release streams`,
					'NO_STREAMS',
					`Run beepboop repositories adopt ${repository.name}`,
				),
			);
		}
		const streams = yield* Effect.forEach(
			configured,
			([name, raw]) => decodeRelease(streamSchema, raw).pipe(Effect.map(stream => ({ name, stream }))),
		);
		const starts = (name: StreamName) => startsReleases(repository.releases[name]);
		const eligible = streams.filter(({ name, stream }) => starts(name) && stream.versionScope !== 'per-package');
		let selected = options.stream;
		if (!selected && eligible.length === 1) selected = eligible[0]?.name;
		if (!selected) {
			if (!eligible.length) {
				return yield* Effect.fail(
					failure(
						'No publishing stream supports a shared version release',
						'NO_ELIGIBLE_STREAMS',
						streams.some(({ stream }) => stream.versionScope === 'per-package')
							? 'Use beepboop releases plan-set and prepare-set for independent packages'
							: streams.map(({ name }) => repository.releases[name]?.summary ?? '').join(' ').trim()
								|| `Run beepboop repositories adopt ${repository.name}`,
					),
				);
			}
			const required = failure(
				`Choose a release stream: ${eligible.map(({ name }) => name).join(', ')}`,
				'STREAM_REQUIRED',
				'Pass --stream NAME',
			);
			if (out.jsonMode) return yield* Effect.fail(required);
			const [first, ...rest] = eligible.map(({ name, stream }) => ({
				value: name,
				label: `${name}: ${stream.packages?.map(packageLabel).join(', ') || 'packages selected by repository policy'}`,
			}));
			if (!first) return yield* Effect.fail(failure('No release streams available', 'NO_STREAMS'));
			selected = yield* unprompted(
				prompted(() =>
					ask({ kind: 'select', message: `Which release stream in ${repository.name}?`, choices: [first, ...rest] })
				),
				() => Effect.fail(required),
			);
		}
		const found = streams.find(({ name }) => name === selected);
		if (!found) {
			return yield* Effect.fail(
				failure(
					`Unknown release stream ${selected}`,
					'INVALID_STREAM',
					`Available: ${streams.map(({ name }) => name).join(', ')}`,
				),
			);
		}
		const { stream } = found;
		if (stream.versionScope === 'per-package') {
			return yield* Effect.fail(failure(
				`Stream ${selected} versions packages independently`,
				'INDEPENDENT_STREAM',
				'Use beepboop releases plan-set and prepare-set with an explicit package release plan',
			));
		}
		const release = repository.releases[selected];
		if (!release || !starts(selected)) {
			return yield* Effect.fail(
				failure(release?.summary ?? `Stream ${selected} cannot release`, 'STREAM_CANNOT_RELEASE'),
			);
		}
		let version = options.version;
		if (!version) {
			const required = failure(
				'Choose a release version or bump',
				'VERSION_REQUIRED',
				'Pass patch, minor, major or a semantic version',
			);
			if (out.jsonMode) return yield* Effect.fail(required);
			version = yield* unprompted(
				prompted(() =>
					ask({
						kind: 'select',
						message: 'Release version or bump',
						choices: [
							{ value: 'patch', label: 'Patch: fixes and small changes' },
							{ value: 'minor', label: 'Minor: new features' },
							{ value: 'major', label: 'Major: breaking changes' },
							{ value: 'explicit', label: 'Set an explicit version' },
						],
					})
				),
				() => Effect.fail(required),
			);
			if (version === 'explicit') {
				version = yield* prompted(() =>
					ask({
						kind: 'input',
						message: 'Release version (for example 0.1.0)',
						validate: value => semverPattern.test(value) || 'Enter a semantic version',
					})
				);
			}
		}
		const request = {
			repositoryId: repository.id,
			stream: selected,
			version: yield* releaseVersion(version),
			...(options.force ? { force: true } : {}),
		};
		const plan = yield* step(
			out,
			`Planning ${look.version(version)} of ${look.pkg(repository.name)} / ${selected} on the server`,
			client.call(routes.releasesPlan, request),
			planned =>
				`Planned ${look.version(planned.version ?? version)} at ${look.commit(repository.name, planned.sourceSha)}`,
		);
		const summary = yield* decodeRelease(summarySchema, plan);
		if (summary.blockers?.length) return yield* Effect.fail(failure(summary.blockers.join('\n'), 'BLOCKED_PLAN'));
		const started = plan.starts;
		const preparing = release.kind === 'prepares' ? release : undefined;
		const lands = preparing?.lands ?? stream.prepare.versionLands ?? defaultVersionLanding;
		const committing = lands === 'via-direct-commit';
		const pending = plan.edits.length > 0 || plan.requiresPreparation === true;
		const direct = release.kind === 'releases' && !pending;
		const publishes = !pending;
		const merging = yield* versionPrMergeOf(options, stream.prepare.versionPrMerge);
		const opensPr = pending && lands === 'via-version-pr' && preparing?.through !== 'workflow';
		if (merging && !opensPr) {
			return yield* Effect.fail(failure(
				`${summary.version} of ${selected} opens no version PR to merge`,
				'NO_VERSION_PR',
				'Drop --auto, --no-auto and --merge',
			));
		}
		const preview = {
			repository: repository.name,
			stream: selected,
			defaultBranch: repository.defaultBranch,
			plan,
			...(merging ? { versionPrMerge: merging } : {}),
		};
		if (out.jsonMode && (options.dryRun || (!options.yes && !options.force))) return yield* emit(out, preview);
		const { publishWhen } = stream.release;
		if (!out.jsonMode) {
			printPreview(out, look, {
				repository,
				stream: selected,
				config: stream,
				summary,
				plan,
				release,
				started,
				pending,
				direct,
				committing,
				merging,
			});
		}
		if (options.dryRun) return out.log(look.note('Dry run: Beepboop started nothing.'));
		if (
			!options.yes && !options.force
			&& !(yield* unprompted(
				prompted(() =>
					ask({
						kind: 'confirm',
						message: started
							? 'Start and publish this release without further confirmation?'
							: publishes
							? stream.release.publishWhen === 'version-commit-pushed'
								? `Publish ${summary.version} once its commit is verified and its checks pass?`
								: `Create the release execution of ${summary.version}?`
							: committing
							? `Prepare this release and commit its version bump to ${repository.defaultBranch}?`
							: 'Prepare this release and open its version PR?',
						default: false,
					})
				),
				() => Effect.succeed(true),
			))
		) return out.log(started ? 'Release start cancelled.' : 'Release preparation cancelled.');
		const execution = yield* step(
			out,
			started
				? `Submitting the reviewed plan for ${look.commit(repository.name, summary.sourceSha)}`
				: publishes
				? 'Queuing publication'
				: 'Queuing version preparation',
			client.call(routes.releasesPrepare, {
				...request,
				sourceSha: summary.sourceSha,
				planId: summary.planId,
				...(merging ? { versionPrMerge: merging } : {}),
				start: started,
			}),
			created =>
				started
					? 'Beepboop accepted the release plan'
					: `${created.operation === releaseOperation ? 'Release' : 'Preparation'} ${
						look.execution(client.origin, created.id)
					} is ${created.state}`,
		);
		if (out.jsonMode) return yield* emit(out, { ...preview, preparation: execution });
		if (!started) {
			out.log(
				`${publishes ? 'Release' : 'Preparation'} ${look.execution(client.origin, execution.id)}: ${execution.state}`,
			);
		}
		if (publishes && !started) {
			if (publishWhen === 'version-commit-pushed') {
				return line(out, 'Beepboop publishes once the commit is verified and its checks pass.');
			}
			return out.log(`beepboop executions publish ${execution.id} --source-sha ${summary.sourceSha}`);
		}
		if (started) {
			line(out, `${pending ? 'Preparation' : 'Release'} execution ${look.execution(client.origin, execution.id)}`);
			if (options.force) {
				line(out, 'Beepboop publishes without waiting on checks, the commit signature or package metadata.');
			}
			return yield* followRelease(
				client,
				out,
				{
					repository: repository.name,
					repositoryId: repository.id,
					defaultBranch: repository.defaultBranch,
					stream: selected,
					version: summary.version,
					execution,
					bumped: pending,
				},
				{ ask, yes: options.yes },
			);
		}
		if (stream.prepare.workflow) line(out, `Preparation runs in ${stream.prepare.workflow.file}.`);
		out.log('Follow it with beepboop executions list.');
		line(
			out,
			committing
				? `Beepboop commits the version bump to ${repository.defaultBranch}.`
				: 'Review and merge the version PR.',
		);
		if (stream.versionSource?.kind === 'tags') {
			line(
				out,
				'Preparation only: tag-based streams do not start publication after merge. Starting publication from this preparation is not supported yet.',
			);
			return;
		}
		line(
			out,
			'After merge, Beepboop creates a release execution when package manifests and configured version files match an unreleased version.',
		);
		if (stream.versionFiles?.length) out.log('Version files alone do not start publication.');
		if (publishWhen === 'approved-in-beepboop') {
			out.log('beepboop executions publish EXECUTION_ID --source-sha MERGED_COMMIT_SHA');
		}
	});
}

export const releaseCommand = base('release', 'Plan a release, then prepare its version or start publication')
	.details(
		'Review packages and version changes before confirming. The stream can open a version PR, commit directly or publish an existing version. Some streams only prepare the version. Use --dry-run to preview without making changes.',
	)
	.example('beepboop release patch --dry-run')
	.example('beepboop release minor --merge squash')
	.example('beepboop release 1.2.0')
	.arg('version', arg.string().optional().describe('patch, minor, major or an explicit semantic version'))
	.flag(
		'release-version',
		flag.string().alias('r').describe('Release version or bump (patch, minor, major)').group('Release'),
	)
	.flag('repository', repositoryFlag.describe('Repository (defaults to the current Git remote)').group('Release'))
	.flag('stream', streamNameFlag.describe('Select a stream if several exist').group('Release'))
	.flag(
		'dry-run',
		flag.boolean().alias('n').default(false).describe('Show the release plan without making changes').group('Release'),
	)
	.flag(
		'yes',
		flag.boolean().alias('y').default(false).describe('Skip confirmation after the preview').group('Release'),
	)
	.flag(
		'force',
		flag.boolean().alias('f').default(false).describe(
			'Skip confirmation and publish without waiting for commit checks, signature or package metadata. Restarts a stopped release.',
		).group('Release'),
	)
	.flag(
		'auto',
		flag.boolean().alias('a').negatable().describe('Enable or disable GitHub auto-merge').group('Version PR'),
	)
	.flag('merge', flag.enum(autoMergeMethods).alias('m').describe('Auto-merge with this method').group('Version PR'))
	.action(
		connected((client, { flags, args, ask, out, sources }) =>
			args.version && flags['release-version'] && args.version !== flags['release-version']
				? Effect.fail(failure('Choose one release version or bump', 'INVALID_FLAGS'))
				: releaseRepository(
					client,
					{
						...flags,
						dryRun: flags['dry-run'],
						version: flags['release-version'] ?? args.version,
						auto: wasExplicit(sources.flags.auto) ? flags.auto : undefined,
					},
					ask,
					out,
				)
		),
	);
