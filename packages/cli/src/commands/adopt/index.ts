import type { Ask, CLIError, Out } from '@kjanat/dreamcli';
import { flag, wasExplicit } from '@kjanat/dreamcli';
import { Effect } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import type { repositoryArg } from '@/cli/command.ts';
import { base, checkoutArg, connected } from '@/cli/command.ts';
import { chooseSetup } from '@/cli/commands/adopt/choices.ts';
import { setupFlagRecord } from '@/cli/commands/adopt/flag-builders.ts';
import type { SetupFlagValues } from '@/cli/commands/adopt/flags.ts';
import { applySetupFlags, readSetupFlags } from '@/cli/commands/adopt/flags.ts';
import { describeSetup } from '@/cli/commands/adopt/preview.ts';
import { checkoutRepository } from '@/cli/git-checkout.ts';
import { readJson } from '@/cli/json-file.ts';
import { lookOf, step } from '@/cli/render/look.ts';
import { emit, failure, prompted, unprompted } from '@/cli/render/output.ts';
import { routes } from '@/contract/routes.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import {
	deprecatedSetupChoiceWarnings,
	setupChoicesInputCodec,
	setupChoicesReadableCodec,
} from '@/domain/setup-choices-and-requests.ts';
import type { SetupPlan, SetupPlanInput } from '@/domain/setup-plan.ts';
import { parseSetupPlanInput, setupPlan } from '@/domain/setup-plan.ts';
import { repositoryReference } from '@/github/repository-reference.ts';
import { structurallyEqual } from '@/kernel/collections/structural-equality.ts';
import { encodeSync, safeDecode, schemaIssues } from '@/kernel/schema/structs.ts';
import { listed } from '@/kernel/text/listing.ts';

function readableChoices(choices: SetupChoices) {
	return encodeSync(setupChoicesReadableCodec, choices);
}
function readablePlan(plan: SetupPlan) {
	return encodeSync(setupPlan, plan);
}
function parsePlan(value: unknown): Effect.Effect<SetupPlanInput, CLIError> {
	return parseSetupPlanInput(value).pipe(Effect.mapError(error => failure(error.message, 'INVALID_PLAN')));
}
function setupRepository(
	client: Client,
	repository: string,
	flags: Readonly<Record<string, unknown>> & {
		choices?: string;
		'setup-plan'?: string;
		apply: boolean;
		output?: string;
	},
	ask: Ask,
	out: Out,
): Effect.Effect<void, CLIError> {
	return Effect.gen(function*() {
		const look = lookOf(out);
		const given = yield* readSetupFlags(flags);
		if (flags['setup-plan']) {
			if (!flags.apply || flags.choices || given) {
				return yield* Effect.fail(
					failure('Use --setup-plan with --apply, without --choices or setup flags', 'INVALID_FLAGS'),
				);
			}
			const { plan: reviewed, deprecatedKeys } = yield* parsePlan(yield* readJson(flags['setup-plan']));
			for (const warning of deprecatedSetupChoiceWarnings(`--setup-plan ${flags['setup-plan']}`, deprecatedKeys)) {
				out.warn(warning);
			}
			const requested = yield* repositoryReference(repository).pipe(
				Effect.mapError(error => failure(error.message, 'INVALID_REPOSITORY')),
			);
			if (
				requested.owner
					? reviewed.repository !== `${requested.owner}/${requested.name}`
					: !reviewed.repository.endsWith(`/${requested.name}`)
			) {
				return yield* Effect.fail(failure('The reviewed plan belongs to another repository', 'PLAN_MISMATCH'));
			}
			yield* emit(
				out,
				yield* step(
					out,
					`Opening the setup PR for ${look.pkg(reviewed.repository)}`,
					client.call(routes.setupApply, {
						repository,
						choices: readableChoices(reviewed.choices),
						planId: reviewed.planId,
						sourceSha: reviewed.sourceSha,
						setupHead: reviewed.setupHead,
					}),
					result => `Setup PR ${look.link(result.url)}`,
				),
			);
			return;
		}
		if (flags.apply) {
			return yield* Effect.fail(
				failure('--apply needs --setup-plan pointing to a reviewed setup plan', 'PLAN_REQUIRED'),
			);
		}
		const initial = yield* step(
			out,
			`Inspecting ${look.pkg(repository)}`,
			client.call(routes.repositoriesResolve, { repository }).pipe(
				Effect.catchIf(
					error => error.code === 'NOT_FOUND',
					() => client.call(routes.repositoriesDiscover, { repository }),
				),
				Effect.flatMap(() => client.call(routes.setupPreview, { repository })),
			),
			() => 'Setup plan ready',
		);
		const reviewing = !!flags.choices || !!flags.output || out.jsonMode;
		const describe = (plan: SetupPlan) => describeSetup(out, plan, flags.verbose === true);
		const opened = (plan: SetupPlan) =>
			step(
				out,
				'Opening the setup PR',
				client.call(routes.setupApply, {
					repository,
					choices: readableChoices(plan.choices),
					planId: plan.planId,
					sourceSha: plan.sourceSha,
					setupHead: plan.setupHead,
				}),
				() => 'Setup PR ready',
			);
		const open = Effect.fnUntraced(function*(plan: SetupPlan) {
			const choices = structuredClone(plan.choices);
			for (const offer of plan.bootstrapOffers ?? []) {
				const { stream, manager, operation, alias, stored } = offer;
				const target = choices.streams.find(entry => entry.name === stream);
				if (
					!stored || !target
					|| target.bootstrap?.some(entry => entry.operation === operation && entry.manager === manager)
				) continue;
				const accepted = yield* unprompted(
					prompted(() => ask({
						kind: 'confirm',
						message: `Grant ${alias} to ${stream}/${operation} on owner merge for the first publication of ${
							listed(offer.packages)
						} on ${manager === 'cargo' ? 'crates.io' : 'npm'}?`,
						default: false,
					})),
					() => Effect.succeed(false),
				);
				if (accepted) target.bootstrap = [...target.bootstrap ?? [], { manager, operation, alias }];
			}
			if (!structurallyEqual(choices, plan.choices)) {
				const updated = yield* client.call(routes.setupPreview, { repository, choices: readableChoices(choices) });
				if (
					updated.blockers.length || updated.sourceSha !== plan.sourceSha || updated.setupHead !== plan.setupHead
					|| !structurallyEqual(updated.edits, plan.edits)
					|| !structurallyEqual(updated.bootstrapOffers, plan.bootstrapOffers)
				) {
					return yield* Effect.fail(failure('The setup plan changed. Preview it again.', 'PLAN_MISMATCH'));
				}
				plan = updated;
			}
			const result = yield* opened(plan);
			out.log(`Setup PR: ${look.link(result.url)}`);
		});
		if (given && !flags.choices) {
			const flagged = yield* applySetupFlags(initial.choices, given, initial);
			const plan = yield* step(
				out,
				'Building the setup plan from your flags',
				client.call(routes.setupPreview, { repository, choices: readableChoices(flagged) }),
				() => 'Setup plan is ready',
			);
			const output = flags.output;
			if (output) {
				yield* Effect.tryPromise({
					try: () => Bun.write(output, `${JSON.stringify(readablePlan(plan), null, 2)}\n`),
					catch: () => failure('Could not write setup plan', 'OUTPUT_FAILED'),
				});
			}
			if (out.jsonMode) return yield* emit(out, readablePlan(plan));
			describe(plan);
			if (plan.blockers.length) return out.setExitCode(1);
			if (output) return out.log(`Open the setup PR with: beepboop adopt ${repository} --setup-plan ${output} --apply`);
			if (!plan.edits.length) return out.log('Release setup already matches.');
			return yield* open(plan);
		}
		if (!reviewing) {
			describe(initial);
			if (!initial.blockers.length && !initial.edits.length) return out.log('Release setup already matches.');
			if (!initial.blockers.length) {
				const decide = (details: boolean) =>
					unprompted(
						prompted(() => ask({
							kind: 'select',
							message: 'Setup plan',
							choices: [
								{ value: 'open', label: initial.setupHead ? 'Refresh setup PR' : 'Open setup PR' },
								{ value: 'customize', label: 'Customize setup' },
								...(details ? [{ value: 'details', label: 'Review full changes' }] : []),
								{ value: 'cancel', label: 'Cancel' },
							],
						})),
						() => Effect.succeed('open'),
					);
				let decision = yield* decide(flags.verbose !== true);
				if (decision === 'details') {
					describeSetup(out, initial, true);
					decision = yield* decide(false);
				}
				if (decision === 'open') return yield* open(initial);
				if (decision !== 'customize') return;
			}
		}
		const choices: SetupChoices | undefined = flags.choices
			? given ? yield* chosenWithFlags(flags.choices, given, initial, out) : yield* readChoices(flags.choices, out)
			: out.jsonMode || flags.output
			? initial.choices
			: yield* unprompted(chooseSetup(initial, ask, out), () => Effect.undefined);
		if (choices === undefined) return out.setExitCode(1);
		const plan = yield* step(
			out,
			'Building the setup plan from your choices',
			client.call(routes.setupPreview, { repository, choices: readableChoices(choices) }),
			() => 'Setup plan is ready',
		);
		const output = flags.output;
		if (output) {
			yield* Effect.tryPromise({
				try: () => Bun.write(output, `${JSON.stringify(readablePlan(plan), null, 2)}\n`),
				catch: () => failure('Could not write setup plan', 'OUTPUT_FAILED'),
			});
		}
		if (out.jsonMode) return yield* emit(out, readablePlan(plan));
		if (output) {
			describe(plan);
			if (plan.blockers.length) return out.setExitCode(1);
			return out.log(`Open the setup PR with: beepboop adopt ${repository} --setup-plan ${output} --apply`);
		}
		describeSetup(out, plan, true);
		if (plan.blockers.length) return out.setExitCode(1);
		if (!plan.edits.length) return out.log('Release setup already matches.');
		if (
			!flags.choices
			&& (yield* prompted(() =>
				ask({ kind: 'confirm', message: 'Open or refresh the setup PR with these exact changes?', default: false })
			))
		) {
			yield* open(plan);
		}
	});
}

export const adoptCommand = (
	name: string,
	description: string,
	target: typeof repositoryArg | typeof checkoutArg,
) =>
	base(name, description)
		.details(
			'See --help=all or choose --help=policy, --help=prepare, --help=release, --help=binaries or --help=config.',
		)
		.arg('repository', target)
		.flag('choices', flag.path({ mustExist: true }).alias('c').describe('Read setup choices from JSON').group('Plan'))
		.flag(
			'output',
			flag.path().alias('o').describe('Save the setup plan as JSON without opening a setup PR').group('Plan'),
		)
		.flag(
			'setup-plan',
			flag.path({ mustExist: true }).alias('P').alias('plan', { hidden: true }).describe(
				'Read a saved setup plan for --apply',
			)
				.group('Plan'),
		)
		.flag(
			'apply',
			flag.boolean().alias('a').default(false).describe('Open or refresh the setup PR from the saved setup plan').group(
				'Plan',
			),
		)
		.flags(setupFlagRecord())
		.helpTopic('policy', 'Release policy')
		.helpTopic('prepare', 'Preparation')
		.helpTopic('release', 'Publication')
		.helpTopic('binaries', 'Binary')
		.helpTopic('config', 'Configuration')
		.example('beepboop adopt octo/widget --output plan.json')
		.example('beepboop adopt octo/widget --setup-plan plan.json --apply')
		.action(connected((client, { flags, args, ask, out, sources }) =>
			Effect.gen(function*() {
				const name = args.repository ?? (yield* checkoutRepository(process.cwd()));
				const given = wasExplicit(sources.flags['actions-revision'])
					? flags
					: { ...flags, 'actions-revision': undefined };
				yield* setupRepository(client, name, given, ask, out);
			})
		));
export const adopt = adoptCommand(
	'adopt',
	'Plan repository release setup and open or refresh the setup PR',
	checkoutArg,
);

function readChoices(file: string, out: Out): Effect.Effect<SetupChoices, CLIError> {
	return Effect.gen(function*() {
		const raw = yield* readJson(file);
		const parsed = safeDecode(setupChoicesInputCodec, raw);
		if (parsed.success) {
			const { choices, deprecatedKeys } = parsed.data;
			for (const warning of deprecatedSetupChoiceWarnings(`--choices ${file}`, deprecatedKeys)) out.warn(warning);
			return choices;
		}
		const [issue] = schemaIssues(parsed.error);
		return yield* Effect.fail(
			failure(
				`--choices ${file}: ${issue ? `${issue.path.join('.')}: ${issue.message}` : parsed.error.message}`,
				'INVALID_CHOICES',
			),
		);
	});
}

function chosenWithFlags(file: string, given: SetupFlagValues, plan: SetupPlan, out: Out) {
	return readChoices(file, out).pipe(Effect.flatMap(choices => applySetupFlags(choices, given, plan)));
}
