import { Effect, Schema } from 'effect';
import type { Stream } from '@/domain/configuration/schema.ts';
import type { Package } from '@/domain/inventory.ts';
import { matchesPackage, packageId } from '@/domain/package-identity.ts';
import { fromJson, fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { ModuleTag, RefChange, RefPolicy, RefState } from '@/domain/refs.ts';
import { aliasSeries, compareVersions, isPrerelease } from '@/domain/semver.ts';
import type { SemVer } from '@/domain/version.ts';
import { parseTag, semVer, tagFor } from '@/domain/version.ts';
import { tagPrefix } from '@/domain/version-tags.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';
import type { Execution } from '@/release/domain/execution/types.ts';

/** A Go module publishes a version by its own tag, such as `go/v1.2.3` for the module in `go/`. */
function moduleTags(packages: readonly Package[], references: string[]): ModuleTag[] {
	return packages.flatMap(pkg => {
		const prefix = tagPrefix(pkg.versionSource);
		return pkg.manager === 'go' && prefix !== undefined && references.some(reference => matchesPackage(reference, pkg))
			? [{ id: packageId(pkg), prefix }]
			: [];
	});
}
export function streamModuleTags(
	packages: readonly Package[],
	stream: Pick<Stream, 'packages' | 'companionModules'> | undefined,
): ModuleTag[] {
	return moduleTags(packages, [...stream?.packages ?? [], ...stream?.companionModules ?? []]);
}
export function tagPrefixes(tags: readonly ModuleTag[]): string[] {
	return [...new Set(tags.map(tag => tag.prefix))];
}
export function streamModuleTagPrefixes(
	packages: readonly Package[],
	stream: Pick<Stream, 'packages' | 'companionModules'> | undefined,
): string[] {
	return tagPrefixes(streamModuleTags(packages, stream));
}
function versionTags(policy: RefPolicy, version: SemVer, modulePrefixes: string[]): string[] {
	const tag = tagFor(policy, version);
	return policy.phase === 'version'
		? [tag, ...modulePrefixes.filter(prefix => prefix !== policy.prefix).map(prefix => `${prefix}${version}`)]
		: [tag];
}
function reclaimed(tag: RefState, reclaims: readonly RefState[]): boolean {
	return reclaims.some(entry => entry.name === tag.name && entry.oid === tag.oid && entry.commit === tag.commit);
}
export function tagConflicts(
	policy: RefPolicy,
	version: SemVer,
	commit: string,
	refs: RefState[],
	modulePrefixes: string[] = [],
	reclaims: readonly RefState[] = [],
): RefState[] {
	return versionTags(policy, version, modulePrefixes).flatMap(name => {
		const existing = refs.find(ref => ref.name === name);
		return existing && existing.commit !== commit && !reclaimed(existing, reclaims) ? [existing] : [];
	});
}
export function tagConflict(
	policy: RefPolicy,
	version: SemVer,
	commit: string,
	refs: RefState[],
	modulePrefixes: string[] = [],
	reclaims: readonly RefState[] = [],
): RefState | undefined {
	return tagConflicts(policy, version, commit, refs, modulePrefixes, reclaims)[0];
}
export function versionTagged(
	policy: RefPolicy,
	version: SemVer,
	commit: string,
	refs: RefState[],
	modulePrefixes: string[] = [],
): boolean {
	return policy.phase === 'version'
		&& versionTags(policy, version, modulePrefixes).every(name =>
			refs.some(ref => ref.name === name && ref.commit === commit)
		);
}
export function conflictMessage(tag: RefState): string {
	return `Version tag ${tag.name} already targets ${tag.commit.slice(0, 12)}`;
}
type ReadMetadata = (file: string, commit: string) => Effect.Effect<string | null, DomainError>;
const metadataSeries = Effect.fnUntraced(function*(
	read: ReadMetadata | undefined,
	{ file, key }: { file: string; key: string },
	commit: string,
) {
	if (!read) return yield* precondition(`Metadata lookup required for ${file} at ${commit}`);
	const text = yield* read(file, commit);
	if (text === null) return yield* precondition(`Missing metadata file ${file} at ${commit}`);
	const document = yield* fromJson(text).pipe(
		Effect.mapError(error =>
			precondition(`Invalid metadata file ${file} at ${commit}: ${error.detail ?? error.message}`)
		),
	);
	const value = safeDecode(Schema.Record(Schema.String, Schema.Unknown), document);
	const version = safeDecode(semVer, value.success && Object.hasOwn(value.data, key) ? value.data[key] : undefined);
	if (!version.success || isPrerelease(version.data)) {
		return yield* precondition(`Expected a stable version in ${file} (${key}) at ${commit}`);
	}
	return version.data;
});

export function planRefs(
	policy: RefPolicy,
	version: string,
	commit: string,
	refs: RefState[],
	modulePrefixes: string[] = [],
	reclaims: readonly RefState[] = [],
	read?: ReadMetadata,
): Effect.Effect<RefChange[], DomainError> {
	return Effect.gen(function*() {
		const normalized = yield* fromSync(() => Schema.decodeSync(semVer)(version));
		const conflict = tagConflict(
			policy,
			normalized,
			commit,
			refs,
			modulePrefixes,
			policy.phase === 'version' ? reclaims : [],
		);
		if (conflict) return yield* precondition(conflictMessage(conflict));
		const tag = tagFor(policy, normalized);
		const full = refs.find(ref => ref.name === tag);
		if (policy.phase === 'version') {
			return versionTags(policy, normalized, modulePrefixes).map(name => {
				const existing = refs.find(ref => ref.name === name);
				return {
					name,
					expected: existing?.oid ?? null,
					commit,
					annotated: policy.annotated !== false,
					signed: policy.signed,
					...(existing && existing.commit !== commit ? { replaces: true } : {}),
				};
			});
		}
		if (!full) return yield* precondition('Publish the version tag before aliases');
		if (isPrerelease(normalized)) return [];
		const changes: RefChange[] = [];
		const versions = refs.flatMap(ref => {
			const version = parseTag(policy, ref.name);
			return version && !isPrerelease(version) ? [{ commit: ref.commit, version }] : [];
		});
		for (const entry of policy.aliases) {
			const alias = typeof entry === 'string' ? { series: entry } : entry;
			const series = 'metadata' in alias
				? yield* metadataSeries(read, alias.metadata, commit)
				: aliasSeries(normalized, alias.series);
			const name = (alias.prefix ?? policy.prefix) + series;
			if ([policy.prefix, ...modulePrefixes].some(prefix => parseTag({ prefix }, name))) {
				return yield* precondition(`Alias ${name} conflicts with a version tag`);
			}
			if (changes.some(change => change.name === name)) return yield* precondition(`Duplicate alias ${name}`);
			const old = refs.find(ref => ref.name === name);
			let member = false;
			for (const candidate of versions) {
				const newer = compareVersions(candidate.version, normalized) > 0;
				// Only the existing target and potentially newer releases can block this promotion.
				if (!newer && candidate.commit !== old?.commit) continue;
				const candidateSeries = 'metadata' in alias
					? candidate.commit === commit ? series : yield* metadataSeries(read, alias.metadata, candidate.commit)
					: aliasSeries(candidate.version, alias.series);
				if (candidateSeries !== series) continue;
				if (newer) return yield* precondition('Alias update would downgrade its release series');
				if (candidate.commit === old?.commit) member = true;
			}
			if (old && !member) return yield* precondition('Alias target is outside its release series');
			const kind = alias.kind ?? (policy.signed ? 'signed' : policy.annotated ? 'annotated' : 'lightweight');
			const annotated = kind !== 'lightweight';
			changes.push({
				name,
				expected: old?.oid ?? null,
				commit,
				annotated,
				signed: kind === 'signed',
				...(old && (annotated || old.oid !== commit) ? { replaces: true } : {}),
			});
		}
		return changes;
	});
}
export function refsLanded(
	policy: RefPolicy,
	version: string,
	commit: string,
	refs: RefState[],
	modulePrefixes: string[] = [],
	read?: ReadMetadata,
	verify?: (ref: RefState, signed: boolean) => Effect.Effect<void, DomainError>,
): Effect.Effect<boolean, DomainError> {
	return Effect.gen(function*() {
		const changes = yield* planRefs(policy, version, commit, refs, modulePrefixes, [], read).pipe(
			Effect.catchIf(error => error.problem.code === 'precondition', () => Effect.undefined),
		);
		if (!changes) return false;
		for (const change of changes) {
			const ref = refs.find(ref => ref.name === change.name);
			if (!ref || ref.commit !== change.commit || change.annotated !== (ref.oid !== ref.commit)) return false;
			if (change.signed && !verify) return false;
			if (verify) yield* verify(ref, change.signed);
		}
		return true;
	});
}
export function releaseCommit(execution: Execution, source = execution.sourceSha): string {
	return execution.refPlan?.distribution?.commit ?? execution.refPlan?.changes[0]?.commit ?? source;
}

export function releasePublicationCommit(execution: Execution, completed: Execution | undefined): string {
	if (!completed || completed.sourceSha === execution.sourceSha) return releaseCommit(execution);
	const policy = execution.workflow?.refs;
	const inherited = policy?.phase === 'version' && !policy.distribution
		? completed.sourceSha
		: releaseCommit(completed);
	return releaseCommit(execution, inherited);
}
