import { Buffer } from 'node:buffer';
import type { GitRepository } from '@kjanat/effect-octokit/refs';
import { listRefs, publicFileAtCommit, resolve } from '@kjanat/effect-octokit/refs';
import { Effect, Option, Schema } from 'effect';
import { GraphQL } from 'effect/graphql';
import { digestText, inlineFileLimit, maxLargeFileBytes, maxVersionFileBytes } from '@/domain/compact-edit.ts';
import type { LoadedPreset } from '@/domain/configuration/presets.ts';
import type { Snapshot, VersionBlob } from '@/domain/inventory.ts';
import { decode } from '@/domain/parsing/schema-result.ts';
import type { PublicRepositoryJsonFile } from '@/domain/preset.ts';
import { fromJson } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import { tagRefPrefix } from '@/domain/ref-pattern.ts';
import { validRepository } from '@/domain/repository-name.ts';
import { rawJsonFile } from '@/github/raw.ts';
import {
	blobTreeSchema,
	commitSchema,
	contentSchema,
	matchingRefSchema,
	repositorySchema,
	treeSchema,
} from '@/github/resources.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository, unsupportedFile } from '@/github/transport.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';
import { mutableArray } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';

export interface TreeEntry {
	path: string;
	type: string;
	mode: string;
	sha?: string | undefined;
	size?: number | undefined;
}

export interface SnapshotSource {
	versionBlob?(path: string): VersionBlob | undefined;
	repository: Snapshot['repository'];
	sha: string;
	entries: readonly TreeEntry[];
	read(path: string): Effect.Effect<string | null, DomainError>;
	search?: Snapshot['search'];
	tags(prefixes: readonly string[]): Effect.Effect<string[], DomainError>;
}

type FileReader = Pick<GitHubRequests, 'endpoint' | 'rawBlob' | 'scanBlob'>;

interface ReadBudget {
	paths: Map<string, { pending: number; read: boolean }>;
	remaining: number;
}

export const isUnsupportedFile = (error: DomainError): boolean =>
	error.problem.code === 'precondition'
	&& (error.message === unsupportedFile || error.message.startsWith(`${unsupportedFile}:`));

function readBlob(
	github: FileReader,
	name: string,
	path: string,
	token: string,
	oid: string,
	size: number,
	budget?: ReadBudget,
): Effect.Effect<string, DomainError> {
	if (!github.rawBlob) return Effect.fail(precondition(unsupportedFile));
	const read = github.rawBlob.bind(github);
	return withReadBudget(path, size, budget, Effect.suspend(() => read(token, name, oid, size)));
}

function withReadBudget<A>(
	path: string,
	size: number,
	budget: ReadBudget | undefined,
	read: Effect.Effect<A, DomainError>,
): Effect.Effect<A, DomainError> {
	return Effect.suspend(() => {
		if (size > maxVersionFileBytes) {
			return Effect.fail(precondition(`${unsupportedFile}: ${path} exceeds ${maxVersionFileBytes} bytes`));
		}
		if (!budget || size <= inlineFileLimit) return read;
		// Concurrent readers of one immutable path share a single reservation.
		// Keep it after any success. Refund only when the last reader fails.
		return Effect.acquireUseRelease(
			Effect.gen(function*() {
				let reservation = budget.paths.get(path);
				if (!reservation) {
					if (budget.remaining < size) {
						return yield* precondition(`${unsupportedFile}: large repository files exceed 8 MiB in total`);
					}
					budget.remaining -= size;
					reservation = { pending: 0, read: false };
					budget.paths.set(path, reservation);
				}
				reservation.pending++;
				return reservation;
			}),
			() => read,
			(reservation, exit) => Effect.sync(() => {
				reservation.pending--;
				if (exit._tag === 'Success') reservation.read = true;
				if (!reservation.pending && !reservation.read) {
					budget.paths.delete(path);
					budget.remaining += size;
				}
			}),
		);
	});
}

export function readFile(
	github: FileReader,
	name: string,
	path: string,
	ref: string,
	token: string,
	budget?: ReadBudget,
): Effect.Effect<string | null, DomainError> {
	return Effect.gen(function*() {
		const result = yield* github.endpoint(token, 'GET /repos/{owner}/{repo}/contents/{path}', {
			...restRepository(name),
			path,
			ref,
		});
		if (result === null) return null;
		const data = yield* Effect.fromResult(decode(contentSchema, result));
		if (data.encoding === 'none' || data.size > inlineFileLimit) {
			if (!shaPattern.test(ref) || !data.sha) return yield* precondition(unsupportedFile);
			return yield* readBlob(github, name, path, token, data.sha, data.size, budget);
		}
		return yield* Effect.try({
			try: () =>
				new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
					Uint8Array.from(atob(data.content.replace(re2(/\s/g), '')), (c) => c.charCodeAt(0)),
				),
			catch: () => precondition(unsupportedFile),
		});
	});
}

// The recursive tree already identifies large blobs. Avoid a failed raw CDN
// read and an empty Contents response before fetching the immutable object.
function commitReader(
	github: FileReader,
	name: string,
	commitSha: string,
	token: string,
	entries: readonly TreeEntry[],
	remote?: GitRepository,
): Pick<SnapshotSource, 'read' | 'versionBlob'> {
	const budget: ReadBudget = { paths: new Map(), remaining: maxLargeFileBytes };
	const blobs = new Map(entries.filter(entry => entry.type === 'blob').map(entry => [entry.path, entry]));
	const read: SnapshotSource['read'] = path => {
		const entry = blobs.get(path);
		if (entry?.sha && entry.size !== undefined && entry.size > inlineFileLimit) {
			return readBlob(github, name, path, token, entry.sha, entry.size, budget);
		}
		const api = () => readFile(github, name, path, commitSha, token, budget);
		if (!remote) return api();
		return publicFileAtCommit(remote, commitSha, path).pipe(
			Effect.flatMap(Option.match({
				onNone: api,
				onSome: (text: string) => {
					// The CDN decoder can consume a leading UTF-8 BOM. Recover it
					// only when the pinned blob proves the exact original bytes.
					if (!entry?.sha) return api();
					if (entry.size === Buffer.byteLength(text)) {
						return entry.sha === digestText(text) ? Effect.succeed(text) : api();
					}
					const original = `\uFEFF${text}`;
					return entry.sha === digestText(original) ? Effect.succeed(original) : api();
				},
			})),
		);
	};
	return {
		read,
		versionBlob(path) {
			const entry = blobs.get(path);
			if (
				!github.scanBlob || !entry?.sha || entry.size === undefined
				|| (entry.mode !== '100644' && entry.mode !== '100755')
			) return undefined;
			const { sha: oid, size } = entry;
			const scan = github.scanBlob.bind(github);
			return {
				oid,
				size,
				scan: consume => withReadBudget(path, size, budget, scan(token, name, oid, size, consume)),
				read: readBlob(github, name, path, token, oid, size, budget),
			};
		},
	};
}

export interface RevisionFiles {
	readonly entries: ReadonlyMap<string, string>;
	read(path: string): Effect.Effect<string | null, DomainError>;
}

export function revisionFiles(
	github: GitHubRequests,
	name: string,
	commitSha: string,
	token: string,
): Effect.Effect<RevisionFiles, DomainError> {
	return Effect.gen(function*() {
		const tree = yield* readEndpoint(github, blobTreeSchema, token, 'GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
			...restRepository(name),
			tree_sha: commitSha,
			recursive: '1',
		});
		if (tree.truncated) return yield* precondition('Repository tree truncated');
		return {
			entries: new Map(
				tree.tree.map(entry => [entry.path, `${entry.mode} ${entry.sha}`] as const),
			),
			read: commitReader(github, name, commitSha, token, tree.tree).read,
		};
	});
}

const searchedFiles = 5000;
const searchedBytes = 32 * inlineFileLimit;
const batchFiles = 100;

function repositoryTexts(oids: readonly string[]) {
	return GraphQL.query('RepositoryTexts', {
		document: `query RepositoryTexts($owner: String!, $name: String!) {
			repository(owner: $owner, name: $name) {
				${oids.map((oid, index) => `b${index}: object(oid: "${oid}") { ... on Blob { text } }`).join(' ')}
			}
		}`,
		variables: { owner: Schema.String, name: Schema.String },
		result: Schema.Struct({
			repository: Schema.Record(
				Schema.String,
				Schema.NullOr(Schema.Struct({ text: Schema.optional(Schema.NullOr(Schema.String)) })),
			),
		}),
	});
}

/** Search many files of one commit, a batch of blobs per request, and keep only the files that match. */
function textSearch(
	graphql: GitHubRequests['graphql'],
	name: string,
	token: string,
	entries: readonly TreeEntry[],
	read: SnapshotSource['read'],
): NonNullable<Snapshot['search']> {
	const [owner = '', repository = ''] = name.split('/');
	return Effect.fn('repository.search')(function*(accepts, matches) {
		const files = entries.flatMap(({ path, type, mode, sha, size = 0 }) =>
			type === 'blob' && mode !== '120000' && sha && size <= inlineFileLimit && accepts(path)
				? [{ path, sha, size }]
				: []
		);
		if (files.length > searchedFiles || files.reduce((total, file) => total + file.size, 0) > searchedBytes) {
			return yield* precondition(
				`${name} has more files than Beepboop can search: ${files.length} files, at most ${searchedFiles} files and ${
					searchedBytes / inlineFileLimit
				} MiB`,
			);
		}
		const batches: (typeof files)[] = [];
		let room = 0;
		for (const file of files) {
			const batch = batches.at(-1);
			if (!batch || batch.length === batchFiles || file.size > room) {
				batches.push([file]);
				room = inlineFileLimit - file.size;
			} else {
				batch.push(file);
				room -= file.size;
			}
		}
		const found = yield* Effect.forEach(batches, batch =>
			Effect.gen(function*() {
				const { repository: blobs } = yield* graphql(token, repositoryTexts(batch.map(file => file.sha)), {
					owner,
					name: repository,
				});
				return yield* Effect.forEach(batch, ({ path, sha }, index) => {
					const text = blobs[`b${index}`]?.text;
					// GitHub returns no text for a binary file.
					if (typeof text !== 'string' || !matches(text)) return Effect.succeed([]);
					return digestText(text) === sha
						? Effect.succeed([[path, text] as const])
						: read(path).pipe(Effect.map(exact => exact === null ? [] : [[path, exact] as const]));
				});
			}), { concurrency: ioConcurrency });
		return Object.fromEntries(found.flat(2));
	});
}

function matchingTags(
	github: Pick<GitHubRequests, 'endpoint'>,
	name: string,
	prefixes: readonly string[],
	token: string,
): Effect.Effect<string[], DomainError> {
	return Effect.gen(function*() {
		const refs = yield* Effect.forEach(prefixes, prefix =>
			readEndpoint(
				github,
				Schema.NullOr(mutableArray(matchingRefSchema)),
				token,
				'GET /repos/{owner}/{repo}/git/matching-refs/{ref}',
				// Octokit rejects empty path segments. Restore the exact prefix below.
				{ ...restRepository(name), ref: `tags/${prefix}`.replace(re2(/\/$/), '') },
			).pipe(Effect.map(rows =>
				(rows ?? [])
					.filter(row => row.ref.startsWith(tagRefPrefix + prefix))
					.map(row => row.ref.slice(tagRefPrefix.length))
			)), {
			concurrency: ioConcurrency,
		});
		return refs.flat();
	});
}

export function snapshotSource(
	github:
		& Pick<GitHubRequests, 'endpoint' | 'gitRemote' | 'rawBlob' | 'scanBlob'>
		& Partial<Pick<GitHubRequests, 'graphql'>>,
	repository: { name: string; id?: number; revision?: string | undefined },
	token: string,
): Effect.Effect<SnapshotSource, DomainError> {
	const { name, id, revision } = repository;
	return Effect.gen(function*() {
		const { id: repositoryId, default_branch: defaultBranch, private: hidden } = yield* readEndpoint(
			github,
			repositorySchema,
			token,
			'GET /repos/{owner}/{repo}',
			restRepository(name),
		);
		const remote = github.gitRemote?.(name, hidden ? token : '');
		// Only branch heads are guaranteed commits. Tags and arbitrary object IDs can name trees or blobs.
		const resolved = remote && !(revision && shaPattern.test(revision))
			? yield* resolve(remote, revision ?? `refs/heads/${defaultBranch}`).pipe(
				Effect.orElseSucceed(() => undefined),
			)
			: undefined;
		const branch = resolved?.kind === 'ref' && !resolved.others.length && resolved.name.startsWith('refs/heads/');
		const commitSha = branch ? resolved.ref.oid : (yield* readEndpoint(
			github,
			commitSchema,
			token,
			'GET /repos/{owner}/{repo}/commits/{ref}',
			{ ...restRepository(name), ref: revision ?? defaultBranch },
		)).sha;
		const tree = yield* readEndpoint(github, treeSchema, token, 'GET /repos/{owner}/{repo}/git/trees/{tree_sha}', {
			...restRepository(name),
			tree_sha: commitSha,
			recursive: '1',
		});
		if (tree.truncated) {
			return yield* precondition('Repository tree truncated; discovery requires complete input');
		}
		const reader = commitReader(github, name, commitSha, token, tree.tree, hidden ? undefined : remote);
		const source: SnapshotSource = {
			repository: { id: id ?? repositoryId, name, defaultBranch },
			sha: commitSha,
			entries: tree.tree,
			...reader,
			...(github.graphql
				? { search: textSearch(github.graphql.bind(github), name, token, tree.tree, reader.read) }
				: {}),
			tags: prefixes => {
				const fallback = () => matchingTags(github, name, prefixes, token);
				if (!remote || !prefixes.length) return fallback();
				const names = prefixes.map(prefix => tagRefPrefix + prefix);
				return listRefs(remote, names).pipe(
					Effect.map(({ refs }) =>
						Array.from(refs.keys()).filter(ref => names.some(prefix => ref.startsWith(prefix))).map(ref =>
							ref.slice(tagRefPrefix.length)
						)
					),
					Effect.catch(fallback),
				);
			},
		};
		return source;
	});
}

export function readPublicJsonFile(
	github: GitHubRequests,
	transport: Fetcher,
	file: PublicRepositoryJsonFile,
): Effect.Effect<LoadedPreset | undefined, DomainError> {
	return Effect.gen(function*() {
		const { repository: name, path, ref } = file;
		if (!validRepository(name)) return yield* precondition('Invalid repository');
		const published = yield* rawJsonFile(transport, name, path, ref);
		if (Option.isSome(published)) return published.value;
		// Read public presets without installation credentials.
		const metadata = yield* readEndpoint(
			github,
			repositorySchema,
			'',
			'GET /repos/{owner}/{repo}',
			restRepository(name),
		);
		const { sha: commitSha } = yield* readEndpoint(
			github,
			commitSchema,
			'',
			'GET /repos/{owner}/{repo}/commits/{ref}',
			{ ...restRepository(name), ref: ref ?? metadata.default_branch },
		);
		const content = yield* readFile(github, name, path, commitSha, '');
		if (content === null) return undefined;
		return { value: yield* fromJson(content), sha: commitSha };
	});
}
