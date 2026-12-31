import type { ReleaseGraph, StreamProposal } from '@/discovery/domain/release-graph/graph.ts';
import { gateJobs, workflowJobs } from '@/discovery/domain/workflow-analysis/job-gate.ts';
import { isLockfile } from '@/domain/catalog.ts';
import type { Inventory, Package, Snapshot } from '@/domain/inventory.ts';
import { packageId } from '@/domain/package-identity.ts';
import { publishable } from '@/domain/package-publication.ts';
import { tagRefPrefix } from '@/domain/ref-pattern.ts';
import { configuredOperation, releaseOperation } from '@/domain/release-operation.ts';
import type { SetupChoices } from '@/domain/setup-choices-and-requests.ts';
import { streamNameSchema } from '@/domain/stream-name.ts';
import { tagPrefix as sourceTagPrefix } from '@/domain/version-tags.ts';
import { workflowPath } from '@/domain/workflow-path.ts';
import { parentDirectory } from '@/kernel/path/relative-path.ts';
import { decodeSync } from '@/kernel/schema/structs.ts';
import { slug, unusedName } from '@/kernel/text/naming.ts';
import type { RE2 } from '@/kernel/text/re2.ts';
import { findAll, re2 } from '@/kernel/text/re2.ts';
import { shellQuote } from '@/kernel/text/shell-quote.ts';
import type { AdoptedStream, ExistingWorkflow } from '@/setup/adoption.ts';
import { ledgerCommand } from '@/setup/editing/commands.ts';
import type { SetupWorkflow } from '@/setup/types.ts';
import { generatedJobNames } from '@/setup/workflows/generated-job-names.ts';

const cratesOperation = decodeSync(configuredOperation, 'crates');

type Stream = SetupChoices['streams'][number];

const lockCommands: [RegExp | RE2, string][] = [
	[re2(/(?:^|\/)Cargo\.lock$/), 'cargo update --workspace'],
	[re2(/(?:^|\/)package-lock\.json$/), 'npm install --package-lock-only'],
	[re2(/(?:^|\/)bun\.lock$/), 'bun install'],
	[re2(/(?:^|\/)pnpm-lock\.yaml$/), 'pnpm install --lockfile-only'],
	[re2(/(?:^|\/)yarn\.lock$/), 'yarn install --mode update-lockfile'],
	[re2(/(?:^|\/)uv\.lock$/), 'uv lock'],
];

function within(path: string, command: string): string {
	const parent = parentDirectory(path);
	return parent ? `(cd ${shellQuote(parent)} && ${command})` : command;
}
function unusedFile(base: string, taken: string[]): string {
	const file = unusedName(`${base}.yml`, index => `${base}-${index}.yml`, name => taken.includes(name));
	taken.push(file);
	return file;
}
/** Release stages for adopted streams. Beepboop starts the workflows that published the packages until now. */
export function withReleaseStages(
	streams: AdoptedStream[],
	snapshot: Snapshot,
	inventory: Inventory,
	graph: ReleaseGraph,
): Stream[] {
	const prefixes = new Map(streams.flatMap(stream => {
		const prefix = releaseTagPrefix(graph.streams.find(entry => entry.id === stream.name));
		return prefix ? [[stream, prefix] as const] : [];
	}));
	const context = {
		streams,
		snapshot,
		inventory,
		graph,
		taken: inventory.workflows.map(workflow => workflow.file),
		names: new Set(streams.map(entry => entry.name)),
	};
	const staged = streams.map(stream => {
		const prefix = prefixes.get(stream);
		return prefix === undefined
			? { completed: withExistingRelease(stream, context), independent: [] }
			: withGeneratedRelease(stream, prefix, prefixes.size === 1, context);
	});
	return [...staged.map(entry => entry.completed), ...staged.flatMap(entry => entry.independent)];
}
interface AdoptionContext {
	streams: AdoptedStream[];
	snapshot: Snapshot;
	inventory: Inventory;
	graph: ReleaseGraph;
	/** Workflow files and stream names already in use. */
	taken: string[];
	names: Set<string>;
}
function releaseTagPrefix(proposal: StreamProposal | undefined): string | undefined {
	if (proposal?.trigger.kind === 'tags') return proposal.trigger.prefix;
	if (proposal?.trigger.kind !== 'release') return undefined;
	return proposal.versionGroup.source.kind === 'tags' ? proposal.versionGroup.source.prefix : 'v';
}
function startedByBeepboop(
	{ file }: ExistingWorkflow,
	inventory: Inventory,
): SetupWorkflow {
	const workflow = inventory.workflows.find(entry => entry.file === file);
	return {
		file,
		existingTriggers: workflow?.events.some(event => event !== 'workflow_dispatch')
			? 'replace-with-dispatch'
			: 'keep-and-report',
		commands: '',
		publicationSteps: {},
	};
}
function withExistingRelease(
	{ existing, ...stream }: AdoptedStream,
	{ inventory }: AdoptionContext,
): Stream {
	const files = [...new Map(existing.map(entry => [entry.file, entry])).values()];
	const [first, ...rest] = files;
	if (!first) return stream;
	return {
		...stream,
		release: startedByBeepboop(first, inventory),
		...(rest.length
			? {
				operations: rest.map(entry => ({
					...startedByBeepboop(entry, inventory),
					name: entry.name,
					needs: [releaseOperation],
					publications: entry.publications,
				})),
			}
			: {}),
	};
}
function withGeneratedRelease(
	{ existing, ...stream }: AdoptedStream,
	tagPrefix: string,
	absorbs: boolean,
	{ streams, snapshot, inventory, graph, taken, names }: AdoptionContext,
): { completed: Stream; independent: Stream[] } {
	const targeted = new Set(graph.streams.flatMap(proposal => proposal.targets.flatMap(target => target.packages)));
	const byId = new Map(inventory.packages.map(pkg => [packageId(pkg), pkg]));
	const versions = new Set(
		stream.packages.flatMap(id => {
			const pkg = byId.get(id);
			return pkg?.version && sourceTagPrefix(pkg.versionSource) === undefined ? [pkg.version] : [];
		}),
	);
	const [version] = versions;
	if (versions.size > 1) return { completed: stream, independent: [] };
	const open = (pkg: Package) =>
		absorbs && publishable(pkg) && !targeted.has(packageId(pkg))
		&& !streams.some(entry => entry.packages.includes(packageId(pkg)));
	const order = inventory.publicationOrder;
	const rank = (pkg: Package) => {
		const index = order.indexOf(packageId(pkg));
		return index < 0 ? order.length : index;
	};
	const crates = inventory.packages.filter(pkg =>
		pkg.manager === 'cargo' && open(pkg) && version !== undefined && pkg.version === version
	).sort((left, right) => rank(left) - rank(right));
	const modules = inventory.packages.flatMap(pkg => {
		const prefix = sourceTagPrefix(pkg.versionSource);
		return pkg.manager === 'go' && open(pkg) && prefix !== undefined ? [{ pkg, prefix }] : [];
	});
	const released = ({ prefix }: { prefix: string }) => (snapshot.tags ?? []).some(tag => tag.startsWith(prefix));
	const added = [...crates, ...modules.filter(module => !released(module)).map(({ pkg }) => pkg)].map(packageId);
	const lockfiles = snapshot.paths.filter(isLockfile);
	const tests = Object.entries(snapshot.files).filter(([path]) => re2(/^\.github\/workflows\/[^/]+\.ya?ml$/).test(path))
		.flatMap(([, source]) =>
			[...findAll(source, re2(/^\s*(?:-\s+)?run:\s*(cargo test\b[^\n#]*)$/gm))].map(match => match[1]?.trim())
		)
		.filter((command): command is string => !!command && !re2(/\$\{\{/).test(command));
	const cargo = crates.length > 0 || stream.packages.some(id => byId.get(id)?.manager === 'cargo');
	const preparation = version === undefined ? [] : [
		...lockfiles.flatMap(path => {
			const command = lockCommands.find(([pattern]) => pattern.test(path))?.[1];
			return command ? [within(path, command)] : [];
		}),
		...(cargo
			? [
				tests[0] ?? (snapshot.paths.some(path => re2(/(?:^|\/)Cargo\.lock$/).test(path))
					? 'cargo test --workspace --locked'
					: 'cargo test --workspace'),
			]
			: []),
	];
	const moduleIds = modules.filter(module => !released(module)).map(({ pkg }) => packageId(pkg));
	const crateIds = new Map(crates.map(pkg => [pkg.name, packageId(pkg)]));
	const proposal = graph.streams.find(entry => entry.id === stream.name);
	const orders = new Map(
		(proposal?.targets ?? []).flatMap(target => target.packages.map(id => [id, target.order] as const)),
	);
	const publishers = existing.filter(({ ref }) => ref === `${tagRefPrefix}${tagPrefix}*` || ref === `${tagRefPrefix}*`);
	const published = [...new Set(publishers.flatMap(entry => entry.publications))];
	const targetJobs = (proposal?.targets ?? []).flatMap(target => target.jobs);
	const gates = Object.fromEntries(publishers.flatMap(({ name, file }) => {
		const jobs = workflowJobs(snapshot.files[workflowPath(file)] ?? '');
		const gate = jobs
			? gateJobs(
				jobs,
				targetJobs.flatMap(job => job.startsWith(`${file}#`) ? [job.slice(file.length + 1)] : []),
			)
			: [];
		return gate.length ? [[name, gate]] : [];
	}));
	const gated = publishers.length > 0 && publishers.every(entry => gates[entry.name]);
	const publicationNeeds: Record<string, string[]> = {};
	const depend = (id: string, dependencies: readonly string[]) => {
		const unique = [...new Set(dependencies)].filter(dependency => dependency !== id);
		if (unique.length) publicationNeeds[id] = unique;
	};
	for (const id of published) {
		const order = orders.get(id) ?? 0;
		depend(id, [...moduleIds, ...published.filter(other => (orders.get(other) ?? 0) < order)]);
	}
	for (const pkg of crates) {
		depend(packageId(pkg), [
			...(publishers.length ? gated ? moduleIds : published : []),
			...pkg.dependencies.flatMap(name => crateIds.get(name) ?? []),
		]);
	}
	if (!publishers.length) { for (const id of moduleIds) depend(id, crates.map(packageId)); }
	const publish = {
		existingTriggers: 'keep-and-report' as const,
		commands: ledgerCommand,
		publicationSteps: {},
	};
	/** A generated workflow that only pushes the release tag. */
	const tagging = (): SetupWorkflow => ({
		file: unusedFile(`release-${stream.name}`, taken),
		job: generatedJobNames.release,
		existingTriggers: 'keep-and-report',
		commands: '',
		publicationSteps: {},
		tagPrefix,
	});
	const { versionSource, ...rest } = stream;
	const completed: Stream = {
		...rest,
		...(version === undefined && versionSource ? { versionSource } : {}),
		...(Object.keys(publicationNeeds).length ? { publicationNeeds } : {}),
		packages: [...stream.packages, ...added],
		mustPublish: [...stream.mustPublish, ...added.filter(id => !byId.get(id)?.optional)],
		...(preparation.length
			? {
				prepare: {
					file: unusedFile('prepare-release', taken),
					job: generatedJobNames.prepare,
					existingTriggers: 'keep-and-report',
					commands: preparation.join('\n'),
					publicationSteps: {},
				},
			}
			: {}),
		...(publishers.length
			? {
				release: tagging(),
				operations: [
					...publishers.map(entry => ({
						...startedByBeepboop(entry, inventory),
						name: entry.name,
						ref: `${tagRefPrefix}${tagPrefix}*`,
						needs: [releaseOperation],
						publications: entry.publications,
					})),
					...(crates.length
						? [{
							name: cratesOperation,
							file: unusedFile('publish-crates', taken),
							...publish,
							needs: publishers.map(entry => entry.name),
							...(Object.keys(gates).length ? { needsJobs: gates } : {}),
							publications: crates.map(packageId),
						}]
						: []),
				],
			}
			: {
				release: crates.length || stream.packages.length
					? { file: unusedFile('release-crates', taken), ...publish, tagPrefix }
					: tagging(),
			}),
	};
	const independent = modules.filter(released).map(({ pkg, prefix }): Stream => {
		const base = slug(prefix.replace(re2(/\/?v$/), '')) || 'go';
		const first = re2(/^[a-z]/).test(base) ? base.slice(0, 64) : `go-${base}`.slice(0, 64);
		const name = decodeSync(
			streamNameSchema,
			unusedName(first, index => `${first.slice(0, 63 - String(index).length)}-${index}`, taken => names.has(taken)),
		);
		names.add(name);
		return {
			name,
			packages: [packageId(pkg)],
			versionScope: 'one-for-stream',
			mustPublish: [packageId(pkg)],
			versionSource: { kind: 'tags', prefix },
			prepare: {
				file: unusedFile(`prepare-${name}`, taken),
				existingTriggers: 'keep-and-report',
				commands: within(pkg.manifest, 'go mod tidy -diff'),
				publicationSteps: {},
			},
			release: {
				file: unusedFile(`release-${name}`, taken),
				existingTriggers: 'keep-and-report',
				commands: '',
				publicationSteps: {},
				tagPrefix: prefix,
			},
		};
	});
	return { completed, independent };
}
