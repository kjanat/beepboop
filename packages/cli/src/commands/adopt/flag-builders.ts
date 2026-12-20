import type { FlagBuilder, FlagConfig } from '@kjanat/dreamcli';
import { flag } from '@kjanat/dreamcli';
import { binaryCandidates, packageCandidates } from '@/cli/commands/adopt/complete.ts';
import type { SetupFlagPath } from '@/cli/commands/adopt/flags.ts';
import { setupFlagPaths } from '@/cli/commands/adopt/flags.ts';
import { binaryTargets } from '@/domain/binary-platforms.ts';
import { configurableStarts } from '@/domain/release-start.ts';
import {
	existingTriggersChoices,
	legacyApprovalPolicies,
	legacyVersionings,
	legacyVersionLandings,
	legacyWorkflowTriggers,
	publicationNeedsSentence,
	publishWhenQuestion,
	publishWhens,
	startFromQuestion,
	versionLandings,
	versionLandsQuestion,
	versionPrMergeQuestion,
	versionPrMerges,
	versionScopeQuestion,
	versionScopes,
} from '@/domain/setup-terms.ts';

export const describedSetupFlags = {
	stream: flag.string().alias('s').describe('Release stream to configure').group('Package'),
	package: flag.array(flag.string()).alias('p').complete(packageCandidates).describe(
		'Package name or versionless package URL, such as pkg:npm/widget',
	).group('Package'),
	'must-publish': flag.array(flag.string()).alias('m').complete(packageCandidates).describe(
		'Package that must publish, by name or versionless package URL (defaults to --package)',
	).group('Package'),
	'version-scope': flag.enum(versionScopes).alias('u').describe(versionScopeQuestion).group('Release policy')
		.advanced(),
	'start-from': flag.array(flag.enum(configurableStarts)).alias('x').describe(startFromQuestion).group('Release policy')
		.advanced(),
	'version-lands': flag.enum(versionLandings).alias('l').describe(versionLandsQuestion).group('Release policy')
		.advanced(),
	'publish-when': flag.enum(publishWhens).alias('w').describe(publishWhenQuestion).group('Release policy').advanced(),
	'version-pr-merge': flag.enum(versionPrMerges).alias('M').describe(versionPrMergeQuestion).group('Release policy')
		.advanced(),
	required: flag.array(flag.string()).deprecated('Use --must-publish').group('Legacy').advanced(),
	versioning: flag.enum(legacyVersionings).deprecated('Use --version-scope').group('Legacy').advanced(),
	start: flag.array(flag.enum(configurableStarts)).deprecated('Use --start-from').group('Legacy').advanced(),
	bump: flag.enum(legacyVersionLandings).deprecated('Use --version-lands').group('Legacy').advanced(),
	approval: flag.enum(legacyApprovalPolicies).deprecated('Use --publish-when').group('Legacy').advanced(),
	'version-source': flag.string().alias('U').describe('Version source as JSON').group('Configuration').advanced(),
	'version-files': flag.string().alias('F').describe('Version files as JSON').group('Configuration').advanced(),
	'companion-module': flag.array(flag.string()).alias('C').describe('Go module to tag alongside the release').group(
		'Package',
	)
		.advanced(),
	'first-publication': flag.string().alias('b').alias('bootstrap', { hidden: true }).describe(
		'First-publication grants as a JSON array of {operation, manager, alias}',
	).group(
		'Configuration',
	).advanced(),
	'action-release': flag.string().alias('A').describe('Action release settings as JSON').group('Configuration')
		.advanced(),
	observe: flag.string().alias('O').describe('Observed workflows as JSON').group('Configuration').advanced(),
	'publication-needs': flag.string().alias('n').describe(`${publicationNeedsSentence}, as JSON`).group('Configuration')
		.advanced(),
	needs: flag.string().deprecated('Use --publication-needs').group('Legacy').advanced(),
	operations: flag.string().alias('E').describe('Extra operations as JSON').group('Configuration').advanced(),
	'prepare-file': flag.string().alias('f').describe('Preparation workflow file').group('Preparation').advanced(),
	'prepare-job': flag.string().alias('k').describe('Job in the preparation workflow').group('Preparation').advanced(),
	'prepare-existing-triggers': flag.enum(existingTriggersChoices).alias('t').describe(
		'How to handle existing workflow triggers',
	).group('Preparation').advanced(),
	'prepare-triggers': flag.enum(legacyWorkflowTriggers).deprecated('Use --prepare-existing-triggers').group('Legacy')
		.advanced(),
	'prepare-commands': flag.string().alias('e').describe('Bash commands of the preparation job').group('Preparation')
		.advanced(),
	'prepare-publication-steps': flag.string().alias('i').describe('Publication steps as JSON').group('Preparation')
		.advanced(),
	'prepare-credentials': flag.string().alias('d').describe(
		'JSON object mapping environment variables to credential aliases',
	)
		.group('Preparation').advanced(),
	'release-file': flag.string().alias('r').describe('Release workflow file').group('Publication').advanced(),
	'release-job': flag.string().alias('J').describe('Job in the release workflow').group('Publication').advanced(),
	'release-existing-triggers': flag.enum(existingTriggersChoices).alias('T').describe(
		'How to handle existing workflow triggers',
	).group('Publication').advanced(),
	'release-triggers': flag.enum(legacyWorkflowTriggers).deprecated('Use --release-existing-triggers').group('Legacy')
		.advanced(),
	'release-commands': flag.string().alias('X').describe('Bash commands of the release job').group('Publication')
		.advanced(),
	'release-publication-steps': flag.string().alias('L').describe('Publication steps as JSON').group('Publication')
		.advanced(),
	'release-credentials': flag.string().alias('D').describe(
		'JSON object mapping environment variables to credential aliases',
	)
		.group('Publication').advanced(),
	'release-tag-prefix': flag.string().alias('g').describe('Version tag prefix of the release workflow').group(
		'Publication',
	)
		.advanced(),
	'promote-file': flag.string().deprecated('Use --release-file').group('Legacy').advanced(),
	'promote-job': flag.string().deprecated('Use --release-job').group('Legacy').advanced(),
	'promote-existing-triggers': flag.enum(existingTriggersChoices).deprecated('Use --release-existing-triggers').group(
		'Legacy',
	).advanced(),
	'promote-triggers': flag.enum(legacyWorkflowTriggers).deprecated('Use --release-existing-triggers').group('Legacy')
		.advanced(),
	'promote-commands': flag.string().deprecated('Use --release-commands').group('Legacy').advanced(),
	'promote-publication-steps': flag.string().deprecated('Use --release-publication-steps').group('Legacy').advanced(),
	'promote-credentials': flag.string().deprecated('Use --release-credentials').group('Legacy').advanced(),
	'promote-tag-prefix': flag.string().deprecated('Use --release-tag-prefix').group('Legacy').advanced(),
	binary: flag.array(flag.string()).alias('B').complete(binaryCandidates).describe(
		'Binary to build for the GitHub release',
	).group('Binary').advanced(),
	target: flag.array(flag.enum(binaryTargets)).alias('z').describe('Target platform').group('Binary').advanced(),
	'actions-revision': flag.string().alias('G').default('v1').describe('Actions version tag or full commit').group(
		'Configuration',
	)
		.advanced(),
};

export const setupFlagsWithoutEffect = {
	'prepare-tag-prefix': flag.string().deprecated(
		'Only the release workflow takes a version tag prefix. Use --release-tag-prefix',
	).group('Legacy').advanced(),
	'prepare-binaries': flag.string().deprecated('Only the release workflow builds binaries. Use --binary and --target')
		.group('Legacy').advanced(),
};

export function setupFlagRecord(
	paths: readonly SetupFlagPath[] = setupFlagPaths,
	described: Readonly<Record<string, FlagBuilder<FlagConfig>>> = { ...describedSetupFlags, ...setupFlagsWithoutEffect },
): Record<string, FlagBuilder<FlagConfig>> {
	const derived = paths.flatMap(({ path, kind, names }) =>
		names.filter(name => !Object.hasOwn(described, name)).map((name): [string, FlagBuilder<FlagConfig>] => [
			name,
			(kind === 'list' || kind === 'packages' || kind === 'binaries'
				? flag.array(flag.string()).describe(`${path}; repeat it`)
				: flag.string().describe(kind === 'json' ? `${path} as JSON` : path)).group('Configuration').advanced(),
		])
	);
	return { ...Object.fromEntries(derived), ...described };
}
