import { Schema } from 'effect';
import type { ConfigurableStart } from '@/domain/release-start.ts';
import { startWorkflowFile } from '@/domain/release-start.ts';

import type { workflowTriggers } from '@/domain/workflow-setup.ts';

export const versionLandingRoutes = ['commit', 'pr'] as const;
export type VersionLandingRoute = typeof versionLandingRoutes[number];
export const defaultVersionLandingRoute: VersionLandingRoute = 'pr';
export const versionLandingRouteSchema = Schema.Literals(versionLandingRoutes).annotate({
	identifier: 'versionBump',
	description:
		'Earlier name of versionLands: commit pushes a signed bot commit to the default branch, pr opens a version PR.',
});
export const approvalPolicies = ['required', 'merge', 'push'] as const;
export type ApprovalPolicy = typeof approvalPolicies[number];
export const defaultApprovalPolicy: ApprovalPolicy = 'required';
export function approvalPolicyOf(value: unknown): ApprovalPolicy | undefined {
	return approvalPolicies.find(policy => policy === value);
}
export const streamVersioning = ['workspace', 'independent', 'none'] as const;
export type Versioning = (typeof streamVersioning)[number];
export type TriggerHandover = (typeof workflowTriggers)[number];

export const publishWhens = ['approved-in-beepboop', 'version-pr-merged', 'version-commit-pushed'] as const;
export type PublishWhen = typeof publishWhens[number];
export const defaultPublishWhen: PublishWhen = 'approved-in-beepboop';
export const publishWhenNames = {
	required: 'approved-in-beepboop',
	merge: 'version-pr-merged',
	push: 'version-commit-pushed',
} as const satisfies Record<ApprovalPolicy, PublishWhen>;
export const approvalOfPublishWhen = {
	'approved-in-beepboop': 'required',
	'version-pr-merged': 'merge',
	'version-commit-pushed': 'push',
} as const satisfies Record<PublishWhen, ApprovalPolicy>;
export const publishWhenSentences: Record<ApprovalPolicy, string> = {
	required:
		'You publish it: the Publish button in Beepboop or `beepboop executions publish`. Approving or merging the version PR on GitHub does not publish.',
	merge: 'Merging the version PR publishes it once the checks pass. Nobody publishes it in Beepboop.',
	push: 'A signed commit that raises the version publishes it once the checks pass, with no review.',
};
export const publishWhenQuestion = 'When a version on the default branch publishes';

export const versionLandings = ['via-version-pr', 'via-direct-commit'] as const;
export type VersionLanding = typeof versionLandings[number];
export const defaultVersionLanding: VersionLanding = 'via-version-pr';
export const versionLandsNames = {
	pr: 'via-version-pr',
	commit: 'via-direct-commit',
} as const satisfies Record<VersionLandingRoute, VersionLanding>;
export const landingRouteOfVersionLands = {
	'via-version-pr': 'pr',
	'via-direct-commit': 'commit',
} as const satisfies Record<VersionLanding, VersionLandingRoute>;
export const versionLandsSentences: Record<VersionLandingRoute, string> = {
	pr: 'Beepboop opens a version PR, and merging it puts the new version on the default branch.',
	commit: 'Beepboop pushes a signed commit with the new version straight to the default branch.',
};
export const versionLandsQuestion = 'How a new version reaches the default branch';

export const autoMergeMethods = ['squash', 'merge', 'rebase'] as const;
export type AutoMergeMethod = typeof autoMergeMethods[number];
export const versionPrMerges = ['manual', ...autoMergeMethods] as const;
export type VersionPrMerge = typeof versionPrMerges[number];
const versionPrMergeWarning =
	'With `publishWhen: version-pr-merged`, the release then publishes with nobody touching it.';
export const versionPrMergeSentences: Record<VersionPrMerge, string> = {
	manual: 'You merge the version PR yourself.',
	squash:
		`Beepboop turns on GitHub auto-merge, and GitHub squashes the version PR into one commit once its checks pass. ${versionPrMergeWarning}`,
	merge:
		`Beepboop turns on GitHub auto-merge, and GitHub merges the version PR with a merge commit once its checks pass. ${versionPrMergeWarning}`,
	rebase:
		`Beepboop turns on GitHub auto-merge, and GitHub rebases the version PR onto the default branch once its checks pass. ${versionPrMergeWarning}`,
};
export const versionPrMergeQuestion = 'Who merges the version PR';

export const startFromSentences: Record<ConfigurableStart, string> = {
	action: `The Start release workflow in GitHub Actions (${startWorkflowFile}) starts the release.`,
};
export const startFromEffect = 'Starting a release also publishes it, and nothing asks again.';
export const alwaysStarted = '`beepboop release` and the dashboard always start releases.';
export const startFromQuestion = 'Whether a GitHub Actions workflow may start releases';

export const versionScopes = ['one-for-stream', 'per-package', 'none'] as const;
export type VersionScope = typeof versionScopes[number];
export const defaultVersionScope: VersionScope = 'one-for-stream';
export const versionScopeNames = {
	workspace: 'one-for-stream',
	independent: 'per-package',
	none: 'none',
} as const satisfies Record<Versioning, VersionScope>;
export const versioningOfVersionScope = {
	'one-for-stream': 'workspace',
	'per-package': 'independent',
	none: 'none',
} as const satisfies Record<VersionScope, Versioning>;
export const versionScopeSentences: Record<Versioning, string> = {
	workspace: 'Every package in the release stream gets the same version.',
	independent: 'Each package gets its own version.',
	none: 'The release stream carries no version.',
};
export const versionScopeQuestion = 'Which packages share a version';

export const existingTriggersChoices = [
	'keep-and-report',
	'replace-with-dispatch',
	'keep-and-block-conflicts',
] as const;
export type ExistingTriggersChoice = typeof existingTriggersChoices[number];
export const existingTriggersNames = {
	review: 'keep-and-report',
	dispatchOnly: 'replace-with-dispatch',
	preserve: 'keep-and-block-conflicts',
} as const satisfies Record<TriggerHandover, ExistingTriggersChoice>;
export const triggersOfExistingTriggers = {
	'keep-and-report': 'review',
	'replace-with-dispatch': 'dispatchOnly',
	'keep-and-block-conflicts': 'preserve',
} as const satisfies Record<ExistingTriggersChoice, TriggerHandover>;
export const existingTriggersSentences: Record<TriggerHandover, string> = {
	review: 'The workflow keeps its existing triggers. Beepboop reports a trigger that conflicts with its dispatch.',
	dispatchOnly: "Beepboop replaces the workflow's existing triggers with its own dispatch.",
	preserve:
		'The workflow keeps its existing triggers. Beepboop blocks the setup when a trigger cannot work with its dispatch.',
};
export const existingTriggersQuestion = 'What happens to the existing triggers of a workflow Beepboop runs';

export const mustPublishSentence = 'Packages that must publish for the release to count as successful.';
export const publicationNeedsSentence =
	'Publications that must finish before each listed publication, keyed by package reference';
export const packageTagsSentence =
	'Packages that get their own tag, such as svg-data-v1.2.3 beside v1.2.3, on the release commit once the package is published at that version. An npm scope joins the name with a hyphen, as in kjanat-svg-toolkit-v1.2.3.';
export const companionModulesSentence =
	'Go modules whose version tag is pushed on the release commit together with the stream tag, such as go/v1.2.3 beside cli-v1.2.3. Each module keeps its own stream.';

export const publishWhenSchema = Schema.Literals(publishWhens);
export const versionLandingSchema = Schema.Literals(versionLandings);
export const versionScopeSchema = Schema.Literals(versionScopes);
export const versionPrMergeSchema = Schema.Literals(versionPrMerges);
export const existingTriggersSchema = Schema.Literals(existingTriggersChoices);

function described<K extends string>(
	question: string,
	names: Readonly<Record<K, string>>,
	sentences: Readonly<Record<K, string>>,
): string {
	const keys = Object.keys(names).filter((key): key is K => Object.hasOwn(sentences, key));
	return [`${question}.`, ...keys.map(key => `${names[key]}: ${sentences[key]}`)].join(' ');
}
export const publishWhenDescription = described(publishWhenQuestion, publishWhenNames, publishWhenSentences);
export const versionLandsDescription = described(versionLandsQuestion, versionLandsNames, versionLandsSentences);
export const versionScopeDescription = described(versionScopeQuestion, versionScopeNames, versionScopeSentences);
export const versionPrMergeDescription = described(
	versionPrMergeQuestion,
	{ manual: 'manual', squash: 'squash', merge: 'merge', rebase: 'rebase' },
	versionPrMergeSentences,
);
export const existingTriggersDescription = described(
	existingTriggersQuestion,
	existingTriggersNames,
	existingTriggersSentences,
);

export const preparationResultFields = {
	url: Schema.String,
	head: Schema.String,
	kind: Schema.Literals(['pull-request', 'commit']),
};
