import type { CLIError, Out } from '@kjanat/dreamcli';
import { Effect, Schema } from 'effect';
import type { Look } from '@/cli/render/look.ts';
import { changes, line, notice, publication, registryOf, section, table } from '@/cli/render/look.ts';
import { failure } from '@/cli/render/output.ts';
import type { ShownPackage } from '@/cli/render/packages.ts';
import { currentVersion, repositoryPackages, shownVersion } from '@/cli/render/packages.ts';
import type { ResponseOf, routes } from '@/contract/routes.ts';
import { matchesPackage } from '@/domain/package-identity.ts';
import { packageLabel } from '@/domain/package-label.ts';
import { shaSchema } from '@/domain/parsing/schema-result.ts';
import { storedReleaseStarts } from '@/domain/release-start.ts';
import type { RepositoryView } from '@/domain/repository-release-view.ts';
import type { AutoMergeMethod, VersionPrMerge } from '@/domain/setup-terms.ts';
import {
	publishWhenSchema,
	versionLandingSchema,
	versionPrMergeSchema,
	versionPrMergeSentences,
	versionScopeSchema,
} from '@/domain/setup-terms.ts';
import type { StreamName } from '@/domain/stream-name.ts';
import { decodeWith } from '@/kernel/schema/decode.ts';
import type { Contract, Decoded } from '@/kernel/schema/structs.ts';
import { looseStruct, mutableArray, mutableStruct, schemaIssues } from '@/kernel/schema/structs.ts';

export const streamSchema = looseStruct({
	versionScope: versionScopeSchema,
	packages: Schema.optional(mutableArray(Schema.String)),
	companionModules: Schema.optional(mutableArray(Schema.String)),
	packageTags: Schema.optional(mutableArray(Schema.String)),
	startFrom: Schema.optional(storedReleaseStarts),
	versionSource: Schema.optional(mutableStruct({ kind: Schema.Literal('tags') })),
	versionFiles: Schema.optional(mutableArray(Schema.Unknown)),
	prepare: looseStruct({
		strategy: Schema.optional(Schema.String),
		workflow: Schema.optional(mutableStruct({ file: Schema.String })),
		versionLands: Schema.optional(versionLandingSchema),
		versionPrMerge: Schema.optional(versionPrMergeSchema),
	}),
	release: looseStruct({
		publishWhen: publishWhenSchema,
		workflow: Schema.optional(mutableStruct({
			file: Schema.String,
			refs: Schema.optional(looseStruct({ phase: Schema.optional(Schema.String) })),
		})),
	}),
});
export const summarySchema = looseStruct({
	version: Schema.String.check(Schema.isMinLength(1)),
	sourceSha: shaSchema,
	planId: Schema.String.check(Schema.isMinLength(1)),
	packages: Schema.optional(
		mutableArray(
			mutableStruct({ name: Schema.String, manager: Schema.String, ...shownVersion }),
		),
	),
	blockers: Schema.optional(mutableArray(Schema.String)),
});
export function decodeRelease<S extends Contract>(schema: S, value: unknown): Effect.Effect<Decoded<S>, CLIError> {
	return decodeWith(
		schema,
		value,
		error =>
			failure('Server returned an invalid release description', 'INVALID_RESPONSE', schemaIssues(error)[0]?.message),
	);
}

export interface ReleaseOptions {
	repository?: string;
	stream?: StreamName;
	version?: string;
	yes: boolean;
	dryRun: boolean;
	verbose?: boolean;
	force: boolean;
	auto?: boolean | undefined;
	merge?: AutoMergeMethod | undefined;
}

export function versionPrMergeOf(
	options: ReleaseOptions,
	configured: VersionPrMerge | undefined,
): Effect.Effect<VersionPrMerge | undefined, CLIError> {
	if (options.auto === false) {
		return options.merge
			? Effect.fail(failure('--no-auto turns auto-merge off, and --merge turns it on', 'INVALID_FLAGS'))
			: Effect.succeed('manual');
	}
	if (options.merge) return Effect.succeed(options.merge);
	if (options.auto) return Effect.succeed(configured && configured !== 'manual' ? configured : 'squash');
	return Effect.undefined;
}

interface ReleasePreview {
	repository: RepositoryView;
	stream: StreamName;
	config: Decoded<typeof streamSchema>;
	summary: Decoded<typeof summarySchema>;
	plan: ResponseOf<typeof routes.releasesPlan>;
	release: { summary: string };
	started: boolean;
	pending: boolean;
	direct: boolean;
	committing: boolean;
	merging: VersionPrMerge | undefined;
}

/** The Go modules outside the stream that its release tags on the same commit. */
function taggedCompanions(repository: RepositoryView, stream: ReleasePreview['config']): ShownPackage[] {
	if (stream.release.workflow?.refs?.phase !== 'version') return [];
	return repositoryPackages(repository).filter(pkg =>
		pkg.manager === 'go'
		&& stream.companionModules?.some(reference => matchesPackage(reference, pkg))
		&& !stream.packages?.some(reference => matchesPackage(reference, pkg))
	);
}

export function printPreview(out: Out, look: Look, preview: ReleasePreview): void {
	const { repository, stream: selected, config: stream, summary, plan, release } = preview;
	const { started, pending, direct, committing, merging } = preview;
	const { publishWhen } = stream.release;
	const packages = summary.packages?.length ? [...summary.packages, ...taggedCompanions(repository, stream)] : [];
	line(
		out,
		out.color.bold(
			`Release ${look.pkg(repository.name)} / ${selected} → ${look.version(summary.version)}`,
		),
	);
	line(out, `Source: ${repository.defaultBranch} at ${look.commit(repository.name, summary.sourceSha)}`);
	line(out, out.color.dim('Local branch commits and uncommitted files are not included.'));
	if (!started && pending && stream.versionSource?.kind !== 'tags') {
		const version = committing ? `Commit to ${repository.defaultBranch}` : 'Open a version PR';
		line(out, `${version}  →  ${publication[publishWhen]}`);
	}
	if (packages.length || stream.packages?.length) section(out, 'Packages');
	if (packages.length) {
		table(
			out,
			packages.map(pkg => ({
				package: look.pkg(pkg.name),
				registry: registryOf(pkg.manager),
				current: currentVersion(pkg),
				release: look.version(summary.version),
			})),
		);
	} else if (stream.packages?.length) {
		table(
			out,
			stream.packages.map(id => ({
				package: look.pkg(packageLabel(id)),
				current: direct ? 'read from tags' : 'determined by preparation workflow',
				release: look.version(summary.version),
			})),
		);
	} else if (!direct) line(out, 'The configured preparation workflow determines the package versions.');
	changes(out, plan.edits, 'diff');
	for (const note of plan.diagnostics ?? []) notice(out, 'attention', note);
	if (merging) line(out, `Version PR: ${versionPrMergeSentences[merging].replaceAll('`', '')}`);
	if (direct) line(out, release.summary);
	else if (!pending) {
		line(
			out,
			`${repository.defaultBranch} already carries ${look.version(summary.version)}. ${
				started ? 'Starting publishes it.' : 'This creates its release execution.'
			}`,
		);
	}
}
