import { Schema } from 'effect';
import type { ManagerName } from '@/domain/catalog.ts';
import { registryLabel } from '@/domain/catalog.ts';
import { CredentialRequest } from '@/domain/credential-policy.ts';
import type { LedgerManager } from '@/domain/publication-ledger-protocol.ts';
import { registryVariables } from '@/domain/publisher-auth.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import { choosesVersionLanding } from '@/domain/setup-choices-and-requests.ts';
import type { BootstrapOffer, SetupPlan } from '@/domain/setup-plan.ts';
import { bootstrapCredentialProblem } from '@/domain/setup-plan.ts';
import type { PublishWhen, VersionLanding } from '@/domain/setup-terms.ts';
import { publishWhenSentences, versionLandsSentences } from '@/domain/setup-terms.ts';
import { tagPrefix } from '@/domain/version-tags.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { dependencyStages } from '@/kernel/collections/dependency-stages.ts';
import { listed } from '@/kernel/text/listing.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { shellQuote } from '@/kernel/text/shell-quote.ts';
import { usesPublishLedger } from '@/setup/editing/commands.ts';
import { nugetUserVariable } from '@/setup/workflows/actions.ts';
import credentialCommands from './credential-commands.json';

type Stream = SetupChoices['streams'][number];

const registries: Partial<Record<ManagerName, string>> = {
	cargo: registryLabel('cargo'),
	npm: registryLabel('npm'),
	jsr: registryLabel('jsr'),
	pypi: registryLabel('pypi'),
	nuget: registryLabel('nuget'),
	go: 'the Go module proxy',
	vscode: 'the Visual Studio Marketplace',
	oci: 'the container registry',
	'github-release': 'GitHub releases',
};

function sentence(value: string): string {
	return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function releasePackages(stream: Stream): string[] {
	const observed = new Set(stream.observe?.flatMap(entry => entry.publications) ?? []);
	const delegated = new Set(
		stream.operations?.filter(entry => !entry.backfill).flatMap(entry => entry.publications) ?? [],
	);
	return stream.packages.filter(id => !observed.has(id) && !delegated.has(id));
}

export function generatedPublishers(
	stream: Stream,
	plan: Pick<SetupPlan, 'inventory' | 'packageIds' | 'edits' | 'releasePublications'>,
) {
	const workflows = [
		...(stream.release
			? [{ ...stream.release, name: 'release' as const, publications: plan.releasePublications?.[stream.name] ?? [] }]
			: []),
		...(stream.operations ?? []).filter(entry => !entry.backfill),
	];
	return workflows.filter(workflow =>
		usesPublishLedger(
			workflow.commands,
			workflow.name === 'release' && stream.actionRelease?.kind === 'distribution'
				? stream.actionRelease.files
				: undefined,
		)
		&& plan.edits.some(edit => edit.path === workflowPath(workflow.file) && !edit.before)
	).map(workflow => ({
		workflow,
		packages: workflow.publications.filter(id => !workflow.publicationSteps[id])
			.flatMap(id => {
				const pkg = plan.inventory.packages[plan.packageIds.indexOf(id)];
				return pkg ? [{ ...pkg, id }] : [];
			}),
	}));
}

export function registryTokens(credentials: Record<string, string> | undefined, manager: LedgerManager) {
	return registryVariables[manager].map(name => credentials?.[name]).filter(alias => alias !== undefined);
}

const validRequest = Schema.is(CredentialRequest);
const shellWord = re2(/^[\w@./:-]+$/);

type CredentialCommands = typeof credentialCommands.commands;

function credentialCommand<Name extends keyof CredentialCommands>(
	name: Name,
	options: Partial<Record<keyof CredentialCommands[Name]['flags'], string>>,
	args: Readonly<Record<string, string>>,
): string {
	const command = credentialCommands.commands[name];
	const flags: Readonly<Record<string, string>> = command.flags;
	const optionWords = Object.entries(options).flatMap(([key, value]) => {
		const spelling = flags[key];
		if (spelling === undefined || typeof value !== 'string') throw new Error(`Invalid ${command.name} flag ${key}`);
		return [spelling, value];
	});
	const positionals = command.args.flatMap(name => args[name] === undefined ? [] : [args[name]]);
	return [credentialCommands.name, credentialCommands.namespace, command.name, ...optionWords, '--', ...positionals]
		.map(word => shellWord.test(word) ? word : shellQuote(word)).join(' ');
}

function firstPublication(
	offer: BootstrapOffer,
	requests: Stream['bootstrap'],
	storeCommand: string,
): { instruction: string; targets?: string[] } {
	const { alias, stream, operation, manager, packages } = offer;
	if (requests?.some(entry => entry.operation === operation && entry.manager === manager && entry.alias === alias)) {
		const instruction = offer.stored
			? `When the owner merges the generated files unchanged, Beepboop grants \`${alias}\` to \`${stream}/${operation}\` for first publication only.`
			: bootstrapCredentialProblem(offer);
		return { instruction };
	}
	const approval =
		`Before merging, select first publication with \`${alias}\` in setup for \`${stream}/${operation}\`.`;
	if (offer.legacy) return { instruction: approval };
	// A grant without a package covers future names too. Only suggest concrete registry targets.
	if (!packages.every(name => validRequest({ ecosystem: manager, access: 'write', package: name }))) {
		return { instruction: `Check the package names before granting ${registryLabel(manager)} access.` };
	}
	const steps: string[] = [];
	if (!offer.stored || packages.length > 1) {
		const store = offer.stored ? `${approval} Alternatively, store` : 'Store';
		steps.push(
			`${store} a separate write token for each package with \`${storeCommand}\`.`,
		);
	}
	steps.push('Run the grant commands below before publishing and revoke those grants afterwards.');
	return { instruction: steps.join(' '), targets: packages };
}

export function registryPublishingSteps(plan: SetupPlan, pullRequest?: { defaultBranch: string }): string[] {
	const steps: string[] = [];
	for (const stream of plan.choices.streams) {
		for (const { workflow, packages } of generatedPublishers(stream, plan)) {
			const managers = (['npm', 'cargo'] as const).filter(manager => packages.some(pkg => pkg?.manager === manager));
			const nugetLogin = packages.some(pkg => pkg.manager === 'nuget')
				&& !registryTokens(workflow.credentials, 'nuget').length;
			if (nugetLogin) {
				steps.push(
					`Add a trusted publishing policy on nuget.org for \`${plan.repository}\` and \`${workflow.file}\`, and set the GitHub Actions variable \`${nugetUserVariable}\` to your nuget.org user name, before publishing.`,
				);
			}
			if (!managers.length && !nugetLogin) continue;
			const grants = new Set<string>();
			for (const manager of managers) {
				const tokens = registryTokens(workflow.credentials, manager);
				const registry = registryLabel(manager);
				const grant = { stream: stream.name, operation: workflow.name };
				const repository = plan.repository;
				if (tokens.length) {
					for (const alias of tokens) grants.add(credentialCommand('grant', grant, { repository, alias }));
					continue;
				}
				const offer = plan.bootstrapOffers?.find(entry =>
					entry.stream === stream.name && entry.manager === manager && entry.operation === workflow.name
				);
				if (offer) {
					const names = listed(offer.packages.map(name => `\`${name}\``));
					const { instruction, targets } = firstPublication(
						offer,
						stream.bootstrap,
						credentialCommand('set', { registry, 'package-access': 'write', packages: 'NAME' }, { alias: 'ALIAS' }),
					);
					steps.push(`${registry} has no publication for ${names}. ${instruction}`);
					for (const name of targets ?? []) {
						grants.add(
							credentialCommand(
								'grant',
								{ ...grant, 'first-publication': registry, package: name, workflow: workflow.file },
								{ repository },
							),
						);
					}
				}
				const configure =
					`Configure ${registry} trusted publishing for \`${plan.repository}\` and \`${workflow.file}\``;
				if (!offer) steps.push(`${configure} before publishing.`);
				else {
					const existing = packages.flatMap(pkg =>
						pkg?.manager === manager && !offer.packages.includes(pkg.name) ? [`\`${pkg.name}\``] : []
					);
					if (existing.length) steps.push(`${configure} before publishing ${listed(existing)}.`);
					steps.push(
						`${configure} after the first publication of ${listed(offer.packages.map(name => `\`${name}\``))}.`,
					);
				}
			}
			if (grants.size) steps.push(...(pullRequest ? [`\`\`\`sh\n${[...grants].join('\n')}\n\`\`\``] : grants));
			const when = stream.publishWhen ?? plan.repositoryPolicies?.[stream.name]?.publishWhen;
			if (
				workflow.name === 'release' && when === 'version-commit-pushed' && !stream.versionSource
				&& stream.versionScope !== 'none'
			) {
				const pkg = packages[0];
				const file = stream.packages.length === 1 && !stream.versionFiles?.length && pkg?.versionSource?.kind !== 'tags'
					? pkg?.versionSource?.file ?? pkg?.manifest
					: undefined;
				const branch = pullRequest ? `\`${pullRequest.defaultBranch}\`` : 'the default branch';
				steps.push(
					`Push a signed commit to ${branch} that raises the version${
						file ? ` in \`${file}\`` : ''
					}. Beepboop publishes after checks pass.`,
				);
			}
		}
	}
	return steps;
}

export const movingRefRisk =
	'These refs do not pin a commit. Maintainers can change the code future runs execute without a workflow edit.';

export function defaultPolicyNotes(stream: Stream, publishWhen: PublishWhen, landing: VersionLanding) {
	return [
		...(stream.release && !stream.publishWhen
			? [
				`${stream.name}: tick \`publishWhen\`. Until you do, it is \`${publishWhen}\`: ${
					publishWhenSentences[publishWhen]
				}`,
			]
			: []),
		...(choosesVersionLanding(stream) && !stream.versionLands
			? [
				`${stream.name}: tick \`versionLands\`. Until you do, it is \`${landing}\`: ${versionLandsSentences[landing]}`,
			]
			: []),
	];
}

export function actionReleaseNotes(stream: Stream) {
	const lines: string[] = [];
	if (stream.actionRelease) {
		lines.push(
			'The repository owner must enable immutable Releases before publication. Distribution publication also requires permission to update the default branch; a rejected or bypassed rule stops publication.',
		);
		lines.push(
			'Publishes an immutable signed patch tag and GitHub Release, then advances mutable major and minor refs in a dependent workflow.',
		);
		if (stream.actionRelease.kind === 'distribution') {
			lines.push(
				`Publishes the selected generated files (${
					listed(stream.actionRelease.files)
				}) on version refs. An ours merge preserves descendant history while retaining the source tree on the default branch. Review the build commands and include all runtime assets.`,
			);
		}
	}
	return lines;
}

export function streamSummary(
	stream: Stream,
	plan: Pick<SetupPlan, 'inventory' | 'packageIds' | 'workflows' | 'publishingChecks' | 'repositoryPolicies'>,
): string[] {
	const packages = new Map(plan.inventory.packages.map((pkg, index) => [plan.packageIds[index] ?? '', pkg]));
	const existing = new Set(plan.workflows.map(workflow => workflow.file));
	const named = (file: string) => existing.has(file) ? file : `${file} (new)`;
	const publishes = (ids: readonly string[]) => {
		const groups = new Map<string, string[]>();
		const release = ids.some(id => re2(/^(?:pkg:github\/|github-release:)/).test(id));
		for (const id of ids.filter(id => !re2(/^(?:pkg:github\/|github-release:)/).test(id))) {
			const pkg = packages.get(id);
			const registry = pkg?.manager ? registries[pkg.manager] ?? pkg.manager : 'its registry';
			groups.set(registry, [...groups.get(registry) ?? [], pkg?.name ?? id]);
		}
		return listed([
			...[...groups].map(([registry, names]) => `${listed(names)} to ${registry}`),
			...(release ? ['the GitHub release'] : []),
		]);
	};
	const lines = actionReleaseNotes(stream);
	const releaseWorkflow = stream.release;
	if (releaseWorkflow) {
		const own = releasePackages(stream);
		const registered = own.filter(id => packages.get(id)?.manager !== 'go');
		const tags = releaseWorkflow.tagPrefix
			? [
				`${releaseWorkflow.tagPrefix}<version>`,
				...[...new Set([...own, ...(stream.companionModules ?? [])])].flatMap(id => {
					const pkg = packages.get(id);
					const source = pkg?.manager === 'go' ? pkg.versionSource : undefined;
					const prefix = source === undefined ? '' : tagPrefix(source) ?? '';
					return prefix && prefix !== releaseWorkflow.tagPrefix ? [`${prefix}<version>`] : [];
				}),
			]
			: [];
		const steps = [
			...(registered.length ? [`publishes ${publishes(registered)}`] : []),
			...(tags.length ? [`pushes the ${tags.length === 1 ? 'tag' : 'tags'} ${listed(tags)}`] : []),
		];
		lines.push(
			`When a release publishes, ${named(releaseWorkflow.file)} ${
				steps.length ? steps.join(', then ') : 'runs the publishing commands'
			}.`,
		);
	}
	const files = [...new Set(stream.observe?.map(entry => entry.file) ?? [])];
	for (const file of files) {
		const entries = stream.observe?.filter(entry => entry.file === file) ?? [];
		const workflow = plan.workflows.find(workflow => workflow.file === file);
		const tags = workflow?.events.includes('push') ? workflow.tagPatterns ?? [] : [];
		const filters = [...new Set(entries.flatMap(entry => entry.ref ? [entry.ref] : []))];
		const ids = [...new Set(entries.flatMap(entry => entry.publications))];
		const start = tags.length
			? `Tags matching ${listed(tags)} start ${file}`
			: `${sentence(file)} runs on its own triggers`;
		lines.push(
			`${ids.length ? `${start}. It publishes ${publishes(ids)}` : start}, and Beepboop records each run. ${
				tags.length ? 'Its triggers stay as they are.' : ''
			}`.trimEnd(),
		);
		if (
			filters.length
			&& (filters.length !== tags.length || filters.some((ref, index) => ref !== `refs/tags/${tags[index]}`))
		) {
			lines.push(
				`Beepboop's observation filter for ${file} is ${
					listed(filters)
				}; it selects runs to record and does not change the workflow's triggers.`,
			);
		}
	}
	for (const check of plan.publishingChecks ?? []) {
		if (files.includes(check.file)) lines.push(`${check.subject}: ${check.message}`);
	}
	for (const operation of stream.operations ?? []) {
		if (operation.backfill) {
			lines.push(`${named(operation.file)} can backfill ${publishes(operation.publications)} for a published release.`);
			continue;
		}
		const after = operation.needs.map(name => {
			const file = stream.observe?.find(entry => entry.name === name)?.file ?? name;
			const jobs = operation.needsJobs?.[name];
			return jobs ? `the ${listed(jobs)} ${jobs.length === 1 ? 'job' : 'jobs'} of ${file}` : file;
		});
		const plural = after.length > 1 || operation.needs.some(name => (operation.needsJobs?.[name]?.length ?? 0) > 1);
		lines.push(
			`After ${listed(after)} ${plural ? 'succeed' : 'succeeds'}, ${named(operation.file)} publishes ${
				publishes(operation.publications)
			}.`,
		);
	}
	const direct = (stream.versionLands ?? plan.repositoryPolicies?.[stream.name]?.versionLands) === 'via-direct-commit';
	const prepare = stream.prepare;
	const commands = prepare?.commands.split('\n').map(line => line.trim()).filter(Boolean) ?? [];
	if (prepare) {
		lines.push(
			`${named(prepare.file)} ${
				commands.length ? `runs ${listed(commands.map(command => `\`${command}\``))}` : 'runs its existing jobs'
			} ${direct ? 'before the direct version commit' : 'in the version PR'}.`,
		);
	} else if (stream.release && stream.packages.length) {
		lines.push(
			direct
				? 'Beepboop pushes the version commit itself.'
				: 'Beepboop opens the version PR itself.',
		);
	}
	const versionFiles = stream.versionFiles?.map(file => file.path) ?? [];
	if (versionFiles.length) {
		lines.push(
			`The version ${direct ? 'commit' : 'PR'} also updates ${listed(versionFiles)}.`,
		);
	}
	const publicationNeeds = stream.publicationNeeds ?? {};
	if (Object.keys(publicationNeeds).length) {
		const ids = [...stream.packages, ...(stream.observe ?? []).flatMap(entry => entry.publications)];
		const stages = dependencyStages(ids, publicationNeeds);
		lines.push(
			`Publication order:\n${
				stages.map((stage, index) => `  ${index + 1}. ${stage.length > 1 ? 'In parallel: ' : ''}${publishes(stage)}`)
					.join('\n')
			}`,
		);
	}
	return lines;
}
