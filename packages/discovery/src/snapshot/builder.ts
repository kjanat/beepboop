import { Effect, Result } from 'effect';
import { goMainSources } from '@/discovery/domain/analysis/binary-candidates.ts';
import { linePattern } from '@/discovery/domain/editing/text-edits.ts';
import { object, tomlTable } from '@/discovery/domain/managers/manifest-editing.ts';
import { pkgbuildFile } from '@/discovery/domain/managers/pkgbuild.ts';
import { nestedUvMembers, workspaceMembers } from '@/discovery/domain/managers/workspaces.ts';
import { bindInputs, matrixCombinations, substitute } from '@/discovery/domain/release-graph/bindings.ts';
import {
	actionBindings,
	liveJobs,
	localAction,
	workflowCalls,
	workflowDocuments,
	workflowEvents,
} from '@/discovery/domain/release-graph/calls.ts';
import { directoryFlagPattern, selectorFlagPattern } from '@/discovery/domain/release-graph/cli-flags.ts';
import { literalPrefix } from '@/discovery/domain/release-graph/workflows.ts';
import { isLockfile, managerNames, managerSpec } from '@/domain/catalog.ts';
import { inlineEditLimit } from '@/domain/compact-edit.ts';
import { configurationPath } from '@/domain/configuration/path.ts';
import type { Edit, Snapshot, VersionBlob } from '@/domain/inventory.ts';
import { githubActionsYaml } from '@/domain/parsing/yaml.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { VersionFile } from '@/domain/version-files.ts';
import { tagQueries } from '@/domain/version-tags.ts';
import type { SnapshotSource } from '@/github/contents.ts';
import { isUnsupportedFile } from '@/github/contents.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import { parentDirectory, repositoryRelativePath } from '@/kernel/path/relative-path.ts';
import { escapeRegExp, within } from '@/kernel/text/patterns.ts';
import type { RE2 } from '@/kernel/text/re2.ts';
import { findAll, re2 } from '@/kernel/text/re2.ts';

const excluded = re2(/(?:^|\/)(?:node_modules|vendor|target|testdata|fixtures|\.git)\//);
const releaseEvidence: readonly (RegExp | RE2)[] = [
	re2(/(?:^|\/)action\.ya?ml$/),
	re2(/^\.github\/actions\/.+\.(?:ya?ml|[cm]?[jt]s|sh|py)$/),
	/^\.github\/(?!workflows\/)[^/]+\/.+\.(?:py|sh|bash|ps1|[cm]?[jt]s|rb)$/,
	re2(/^\.github\/workflows\/[^/]+\.[cm]?[jt]s$/),
	re2(/(?:^|\/)\.?nfpm[^/]*\.ya?ml$/),
	re2(/^(?:[^/]+\/)?(?:Makefile|GNUmakefile|[Jj]ustfile|\.justfile)$/),
	re2(/(?:^|\/)pyproject\.toml$/),
	re2(/(?:^|\/)extension\.toml$/),
	re2(/(?:^|\/)\.vscodeignore$/),
	re2(/(?:^|\/)(?:Dockerfile|Containerfile)(?:\.[^/]+)?$/),
	re2(/(?:^|\/)targets\.json$/),
	re2(/(?:^|\/)\.cargo\/config(?:\.toml)?$/),
	re2(/^README\.md$/),
	re2(/(?:^|\/)\.?mise(?:\.[\w-]+)?\.toml$/),
	re2(/^\.tool-versions$/),
	re2(/^(?:\.mise\/tasks|mise-tasks|\.config\/mise\/tasks)\/[^/]+$/),
];
const discoveryFileLimit = 400;
const contents: readonly (RegExp | RE2)[] = [
	re2(`^${escapeRegExp(configurationPath)}$`),
	re2(/(?:^|\/)pnpm-workspace\.ya?ml$/),
	re2(/^actions\/(?:begin|prepare|report)\/action\.ya?ml$/),
	pkgbuildFile,
	...managerNames.flatMap(name => managerSpec(name).manifests),
	...releaseEvidence,
];
const markers: readonly (RegExp | RE2)[] = managerNames.flatMap(name => managerSpec(name).markers);

function marker(path: string): boolean {
	return isLockfile(path) || markers.some(pattern => pattern.test(path));
}
function content(path: string): boolean {
	return contents.some(pattern => pattern.test(path));
}

function workflowTagPrefixes(files: ReadonlyMap<string, string>): string[] {
	return [...files].flatMap(([path, source]) => {
		if (!re2(/^\.github\/workflows\/[^/]+\.ya?ml$/).test(path)) return [];
		const parsed = githubActionsYaml(source);
		if (Result.isFailure(parsed)) return [];
		const tags = object(object(parsed.success.on).push).tags;
		const patterns: unknown[] = Array.isArray(tags) ? tags : [tags];
		return patterns.flatMap(pattern =>
			typeof pattern === 'string' && !pattern.startsWith('!') ? [literalPrefix(pattern)] : []
		);
	});
}

const script = re2(/\.(?:sh|bash|ps1|py|[cm]?[jt]s|rb)$/);
const actionManifest = re2(/(?:^|\/)action\.ya?ml$/);
const taskFile = re2(/\/(?:Makefile|GNUmakefile|[Jj]ustfile|\.justfile|deno\.jsonc?|\.?mise(?:\.local)?\.toml)$/);
const recipe = re2(
	/(?:^|\/)(?:Makefile|GNUmakefile|[Jj]ustfile|\.justfile|package\.json|deno\.jsonc?|\.?mise(?:\.local)?\.toml|\.config\/mise\.toml|(?:\.mise\/tasks|mise-tasks|\.config\/mise\/tasks)\/[^/]+)$/,
);
function workflowDirectories(
	read: ReadonlyMap<string, string>,
	repository: string,
	documents: ReturnType<typeof workflowDocuments>,
): string[] {
	const { calls } = workflowCalls(documents, repository);
	const composite = (action: string, supplied: Record<string, unknown>, trail: readonly string[]): string[] => {
		if (trail.includes(action)) return [];
		const { definition, bindings } = actionBindings(
			read.get(`${action}/action.yml`) ?? read.get(`${action}/action.yaml`),
			supplied,
		);
		const steps = definition.steps;
		return (Array.isArray(steps) ? steps : []).flatMap(entry => {
			const step = object(entry);
			const nested = typeof step.uses === 'string' ? localAction(step.uses) : undefined;
			return [
				...(typeof step['working-directory'] === 'string' ? [bindInputs(step['working-directory'], bindings)] : []),
				...(nested
					? composite(
						nested,
						Object.fromEntries(
							Object.entries(object(step.with)).map((
								[key, value],
							) => [key, typeof value === 'string' ? bindInputs(value, bindings) : value]),
						),
						[...trail, action],
					)
					: []),
			];
		});
	};
	return documents.flatMap(({ file, document }) =>
		liveJobs(document).flatMap(([, job]) => {
			const combinations = matrixCombinations(object(object(job.strategy).matrix)).concat([{}]);
			const incoming = calls.filter(call => call.callee.file === file).map(call => call.bindings);
			const bindings = incoming.length ? incoming : [{}];
			const steps = (Array.isArray(job.steps) ? job.steps : []).map(object);
			const declared = [
				object(object(document.defaults).run)['working-directory'],
				object(object(job.defaults).run)['working-directory'],
				...steps.map(step => step['working-directory']),
			].filter((value): value is string => typeof value === 'string');
			const applied = steps.flatMap(step => {
				const action = typeof step.uses === 'string' ? localAction(step.uses) : undefined;
				return action ? [{ action, supplied: object(step.with) }] : [];
			});
			return combinations.flatMap(combination =>
				bindings.flatMap(binding => {
					const bind = (value: string) => bindInputs(substitute(value, combination), binding);
					return [
						...declared.map(bind),
						...applied.flatMap(({ action, supplied }) =>
							composite(
								action,
								Object.fromEntries(
									Object.entries(supplied).map((
										[key, value],
									) => [key, typeof value === 'string' ? bind(value) : value]),
								),
								[],
							)
						),
					].map(value => value.replace(re2(/^\.\//), '').replace(re2(/\/$/), ''));
				})
			).filter(value => value && !value.includes('${{'));
		})
	);
}

function referencedScripts(
	repository: string,
	blobs: readonly string[],
	read: ReadonlyMap<string, string>,
	requested: ReadonlySet<string>,
): string[] {
	const documents = workflowDocuments(read);
	const configured = workflowDirectories(read, repository, documents);
	const qualified = re2(`^${escapeRegExp(repository)}/([^@]+?)/?@.+$`, 'i');
	const actions = new Set<string>();
	const scripts: string[] = [];
	const collect = (job: Record<string, unknown>) => {
		for (const entry of Array.isArray(job.steps) ? job.steps : []) {
			const step = object(entry);
			if (typeof step.uses === 'string') {
				const action = localAction(step.uses) ?? qualified.exec(step.uses)?.[1];
				if (action) actions.add(action);
			}
			if (typeof step.run === 'string') scripts.push(step.run);
			for (const value of Object.values(object(step.with))) {
				if (typeof value === 'string') scripts.push(value);
			}
		}
	};
	for (const { document } of documents) {
		for (const [, job] of liveJobs(document)) collect(job);
	}
	for (const [path, source] of read) {
		if (actionManifest.test(path)) collect(actionBindings(source, {}).definition);
		else if (recipe.test(path) || script.test(path)) scripts.push(source);
	}
	const text = scripts.join('\n');
	const taskDirectories = [...read].flatMap(([path, source]) => {
		if (!re2(/(?:^|\/)\.?mise(?:\.[\w-]+)?\.toml$/).test(path)) return [];
		const tasks = object(tomlTable(source)?.tasks);
		return Object.values(tasks).flatMap(task => {
			const dir = object(task).dir;
			return typeof dir === 'string'
				? [
					within(
						path.replace(re2(/\/?(?:\.config\/)?[^/]*$/), ''),
						dir.replace(re2(/^\{\{\s*config_root\s*\}\}\/?/), ''),
					),
				]
				: [];
		});
	});
	const changes = /(?:^|[;&|(]|&&)\s*cd\s+["']?(?:\.\/)?([\w.-][\w./-]*?)\/?["']?(?=\s|$|[;&|)])/gm;
	const chained: string[] = [];
	for (const body of scripts) {
		let current = '';
		for (const change of body.matchAll(changes)) {
			current = within(current, change[1] ?? '');
			if (current) chained.push(current);
		}
	}
	const crossed = configured.flatMap(directory =>
		[...text.matchAll(changes)].map(change => within(directory, change[1] ?? ''))
	);
	const directories = [
		...new Set(
			[
				...text.matchAll(changes),
				...text.matchAll(
					new RegExp(
						`(?:^|\\s)(?:${directoryFlagPattern}|${selectorFlagPattern})[= ]["']?(?:\\./)?([\\w.-][\\w./-]*?)/?["']?(?=\\s|$|[;&|)"'])`,
						'gm',
					),
				),
			].flatMap(match => match[1] ?? []).concat(configured, taskDirectories, chained, crossed),
		),
	];
	const parents = new Set(
		[...text.matchAll(/(?<![\w./-])((?:\.\.\/)+[\w./-]*\w)/g)].flatMap(match =>
			['', ...directories].map(directory => within(directory, match[1] ?? ''))
		),
	);
	const modules = [...findAll(text, re2(/\bpython3?\s+-m\s+([A-Za-z_][\w.]*)/g))].flatMap(match => {
		const relative = (match[1] ?? '').replaceAll('.', '/');
		return ['', 'src', ...directories].flatMap(directory => {
			const base = directory ? `${directory}/${relative}` : relative;
			return [`${base}.py`, `${base}/__main__.py`];
		});
	});
	return blobs.filter(path =>
		!requested.has(path) && !excluded.test(path)
		&& ([...actions].some(action =>
			path.startsWith(`${action}/`)
			&& (script.test(path) || re2(/^(?:action\.ya?ml|Dockerfile)$/).test(path.slice(action.length + 1)))
		)
			|| taskFile.test(path) && directories.includes(parentDirectory(path))
			|| modules.includes(path)
			|| script.test(path) && parents.has(path)
			|| script.test(path)
				&& (text.includes(path)
					|| directories.some(directory =>
						path.startsWith(`${directory}/`) && text.includes(path.slice(directory.length + 1))
					)))
	);
}

// The immutable tree already proves the result for each compact edit.
// Discovery may still need a manifest's contents for package selection.
export function buildPreparedSnapshot(source: SnapshotSource, edits: readonly Edit[]) {
	const versionBlobs = new Map<string, VersionBlob>();
	const paths: string[] = [];
	for (const { path, splice } of edits) {
		const blob = splice && repositoryRelativePath(path) && source.versionBlob?.(path);
		if (blob) versionBlobs.set(path, blob);
		else paths.push(path);
	}
	return buildSnapshot(source, paths).pipe(Effect.map(snapshot => ({ ...snapshot, versionBlobs })));
}

export function buildSnapshot(
	source: SnapshotSource,
	requestedFiles: readonly string[] | readonly VersionFile[] = [],
	readLocks = false,
): Effect.Effect<Snapshot, DomainError> {
	return Effect.gen(function*() {
		const extraPaths = requestedFiles.map(file => typeof file === 'string' ? file : file.path);
		if (extraPaths.some(path => !repositoryRelativePath(path))) return yield* precondition('Unsafe version file path');
		const blobs = source.entries.filter(entry => entry.type === 'blob' && entry.mode !== '120000').map(entry =>
			entry.path
		);
		if (extraPaths.some(path => !blobs.includes(path))) {
			return yield* precondition('Version file missing or not a regular file');
		}
		const included = blobs.filter(path => !excluded.test(path) && (marker(path) || content(path)));
		const markerOnly = (path: string) => marker(path) && !extraPaths.includes(path);
		const blank = new Set(included.filter(markerOnly));
		const fetched = [...new Set([...extraPaths, ...included.filter(path => !blank.has(path))])];
		if (fetched.length > discoveryFileLimit) return yield* precondition('Discovery file limit exceeded');
		const read = new Map<string, string>();
		const readAll = (paths: readonly string[], optional?: 'unsupported' | 'any') =>
			Effect.forEach(
				paths,
				path =>
					source.read(path).pipe(
						Effect.catchIf(
							error => optional === 'any' || (optional === 'unsupported' && isUnsupportedFile(error)),
							() => Effect.succeed(null),
						),
						Effect.tap(text =>
							Effect.sync(() => {
								if (text === null) return;
								read.set(path, text);
								blank.delete(path);
							})
						),
					),
				{ concurrency: ioConcurrency, discard: true },
			);
		// Discovery, manifest adapters and lockfile planning need actual contents.
		// Defer only sources requested exclusively by line-local version rules.
		const versionBlobs = new Map<string, VersionBlob>();
		if (source.versionBlob) {
			const eligible = new Set(extraPaths);
			for (const file of requestedFiles) {
				if (typeof file === 'string') eligible.delete(file);
				else if (!linePattern(file)) eligible.delete(file.path);
			}
			for (const path of eligible) {
				if (content(path) || marker(path) || script.test(path) || recipe.test(path)) continue;
				const blob = source.versionBlob(path);
				if (blob && blob.size >= inlineEditLimit) versionBlobs.set(path, blob);
			}
		}
		yield* readAll(fetched.filter(path => !versionBlobs.has(path)));
		const requested = new Set(fetched);
		for (;;) {
			const member = workspaceMembers(path => read.get(path), [...read.keys()]);
			const claimed = blobs.filter(path =>
				!requested.has(path) && !blank.has(path) && excluded.test(path) && (marker(path) || content(path))
				&& member(parentDirectory(path))
			);
			if (!claimed.length) break;
			const batch = claimed.filter(path => !markerOnly(path));
			if (requested.size + batch.length > discoveryFileLimit) {
				return yield* precondition('Discovery file limit exceeded');
			}
			for (const path of claimed) {
				included.push(path);
				if (markerOnly(path)) blank.add(path);
			}
			for (const path of batch) requested.add(path);
			yield* readAll(batch);
		}
		for (
			let referenced = referencedScripts(source.repository.name, blobs, read, requested);
			referenced.length;
			referenced = referencedScripts(source.repository.name, blobs, read, requested)
		) {
			const batch = referenced.slice(0, Math.max(0, discoveryFileLimit - requested.size));
			if (!batch.length) break;
			for (const path of batch) requested.add(path);
			yield* readAll(batch);
		}
		let readLockfiles: Snapshot['readLockfiles'];
		let reserved = 0;
		if (readLocks) {
			const optional = [...blank].filter(isLockfile);
			const remaining = discoveryFileLimit - requested.size;
			// Only the release planner knows which locks consume changed manifests.
			// Reserve their discovery budget without fetching unrelated sibling locks.
			reserved = Math.min(optional.length, remaining);
			if (reserved > 0) {
				const candidates = new Set(optional);
				readLockfiles = Effect.fnUntraced(function*(paths: readonly string[]) {
					const batch = [...new Set(paths)].filter(path => candidates.has(path) && !requested.has(path))
						.slice(0, discoveryFileLimit - requested.size);
					for (const path of batch) requested.add(path);
					yield* readAll(batch, 'unsupported');
					return Object.fromEntries([...read].filter(([path]) => candidates.has(path)));
				});
			}
		}
		const unreservedReads = () => Math.max(0, discoveryFileLimit - requested.size - reserved);
		// Nested uv claims provide dependency evidence, not new lockfile write targets.
		while (unreservedReads() > 0) {
			const member = nestedUvMembers(path => read.get(path), [...read.keys()]);
			const batch = blobs.filter(path =>
				!requested.has(path) && excluded.test(path) && path.endsWith('/pyproject.toml')
				&& member(parentDirectory(path))
			).slice(0, unreservedReads());
			if (!batch.length) break;
			for (const path of batch) requested.add(path);
			yield* readAll(batch, 'any');
		}
		const files: Record<string, string> = {};
		for (const path of blobs) {
			const text = blank.has(path) ? '' : read.get(path);
			if (text !== undefined) files[path] = text;
		}
		const sources = goMainSources(blobs.filter(path => !excluded.test(path))).slice(
			0,
			unreservedReads(),
		);
		const goSources = Object.fromEntries(
			(yield* Effect.forEach(
				sources,
				path =>
					source.read(path).pipe(
						Effect.orElseSucceed(() => null),
						Effect.map((text): [string, string][] => text === null ? [] : [[path, text]]),
					),
				{ concurrency: ioConcurrency },
			)).flat(),
		);
		const prefixes = [
			...new Set([...tagQueries([...new Set([...extraPaths, ...included])]), ...workflowTagPrefixes(read)]),
		].filter((prefix, _, all) => !all.some(other => other !== prefix && prefix.startsWith(other))).sort();
		const releaseEvents = workflowDocuments(read).some(({ document }) => workflowEvents(document).includes('release'));
		const queries = releaseEvents ? [...prefixes, ''] : prefixes;
		const tags = queries.length ? [...new Set(yield* source.tags(queries))].sort() : undefined;
		const links = source.entries.filter(entry => entry.type === 'blob' && entry.mode === '120000').map(entry =>
			entry.path
		);
		const unreadLockfiles = [...blank].filter(isLockfile);
		return {
			repository: source.repository,
			...(versionBlobs.size ? { versionBlobs } : {}),
			...(unreadLockfiles.length ? { unreadLockfiles } : {}),
			...(readLockfiles ? { readLockfiles } : {}),
			...(source.search ? { search: source.search } : {}),
			sha: source.sha,
			files,
			...(sources.length ? { goSources } : {}),
			paths: blobs,
			...(links.length ? { links } : {}),
			...(tags ? { tags } : {}),
		};
	});
}
