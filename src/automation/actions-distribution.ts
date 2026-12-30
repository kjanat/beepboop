import { Buffer } from 'node:buffer';
import { Effect } from 'effect';
import type { RunIdentity } from '@/auth/actions-oidc.ts';
import type { Bump, Contract } from '@/automation/actions-manifest.ts';
import { actionManifest, bump, sourcePrefix } from '@/automation/actions-manifest.ts';
import { actionsRuntimeEntrypoints } from '@/domain/beepboop-repository-layout.ts';
import { blobOid, digestText, inlineEditLimit } from '@/domain/compact-edit.ts';
import { distributionPathProblem } from '@/domain/distribution-validation.ts';
import type { GitFileMode } from '@/domain/git-file-modes.ts';
import { isGitFileMode } from '@/domain/git-file-modes.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { RefPlan } from '@/domain/refs.ts';
import { compareVersions } from '@/domain/semver.ts';
import type { RevisionFiles } from '@/github/contents.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import type { RefUpdate } from '@/github/push-refs.ts';
import type { RepositoryGateway } from '@/github/repository-gateway.ts';
import { createdSchema, gitCommitSchema } from '@/github/resources.ts';
import type { Signer } from '@/github/signing.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { re2 } from '@/kernel/text/re2.ts';
import { distributionCommitSigner } from '@/release/distribution/validation.ts';
import { planRefs } from '@/release/domain/refs.ts';

interface ActionFile {
	readonly path: string;
	readonly content: string;
	readonly mode: GitFileMode;
}
type Gateway = Pick<RepositoryGateway, 'token' | 'endpoint' | 'tagRefs' | 'revisionFiles' | 'contains'>;

function nextVersion(latest: string | undefined, level: Bump) {
	if (!latest) return '1.0.0';
	const [major = 0n, minor = 0n, patch = 0n] = latest.slice(1).split('.').map(BigInt);
	if (level === 'major') return `${major + 1n}.0.0`;
	if (level === 'minor') return `${major}.${minor + 1n}.0`;
	return `${major}.${minor}.${patch + 1n}`;
}

const runtimePrefix = 'actions/runtime/';

const publishedManifest = re2(/^actions\/[^/]+\/action\.ya?ml$/);
const manifestAt = Effect.fnUntraced(function*(revision: RevisionFiles, path: string) {
	const text = yield* revision.read(path);
	if (text === null || !revision.entries.get(path)?.endsWith(` ${digestText(text)}`)) {
		return yield* precondition(`Actions manifest does not match the pinned blob at ${path}`);
	}
	return yield* actionManifest(path, text);
});

/** Only the runtime is supplied by the build. Resolve the manifests and their API changes at the approved commits. */
export const prepareActions = Effect.fn('prepareActions')(function*(
	gateway: Gateway,
	identity: Pick<RunIdentity, 'repository' | 'repositoryId' | 'sha' | 'runId'>,
	files: readonly ActionFile[],
	previous: string | null,
	signer: Signer,
): Effect.fn.Return<{ plan: RefPlan; branch: RefUpdate } | undefined, DomainError> {
	const { repository, repositoryId, sha } = identity;
	const problem = distributionPathProblem(files.map(file => file.path));
	if (problem) return yield* precondition(problem);
	const runtime = new Set(actionsRuntimeEntrypoints.map(name => `${runtimePrefix}${name}.ts`));
	for (const { path, mode, content } of files) {
		const entrypoint = runtime.has(path);
		const map = path.endsWith('.map') && runtime.has(path.slice(0, -4));
		if (!entrypoint && !map && !re2(/^actions\/runtime\/shared\/[^/]+\.js(?:\.map)?$/).test(path)) {
			return yield* precondition(`Unexpected Actions file ${path}`);
		}
		const bytes = Buffer.from(content, 'base64');
		const executable = entrypoint && bytes.subarray(0, 2).toString() === '#!';
		if (!bytes.length || mode !== (executable ? '100755' : '100644') || bytes.toString('base64') !== content) {
			return yield* precondition(`Invalid Actions file mode or base64 content for ${path}`);
		}
	}
	for (const path of runtime) {
		if (!files.some(file => file.path === path)) return yield* precondition(`Missing Actions runtime ${path}`);
	}
	const repo = restRepository(repository);
	const token = yield* gateway.token(repository, repositoryId, { contents: 'write', workflows: 'write' });
	const head = yield* readGitRef(gateway, repository, 'heads', 'actions', token);
	if ((head?.object.sha ?? null) !== previous || (head && head.object.type !== 'commit')) {
		return yield* precondition('refs/heads/actions changed during the build');
	}
	const tags = yield* gateway.tagRefs(repository, repositoryId);
	const latest = tags.filter(tag => re2(/^v\d+\.\d+\.\d+$/).test(tag.name))
		.sort((a, b) => compareVersions(a.name, b.name)).at(-1);
	if ((latest?.commit ?? null) !== previous) {
		return yield* precondition('The latest Actions version does not match refs/heads/actions');
	}
	const readCommit = (commit_sha: string) =>
		readEndpoint(gateway, gitCommitSchema, token, 'GET /repos/{owner}/{repo}/git/commits/{commit_sha}', {
			...repo,
			commit_sha,
		});
	if (previous) {
		const priorSource = (yield* readCommit(previous)).parents[0]?.sha;
		// A newer source is already published.
		if (
			priorSource && priorSource !== sha && (yield* gateway.contains(repository, repositoryId, sha, priorSource))
		) return;
		if (!priorSource || !(yield* gateway.contains(repository, repositoryId, priorSource, sha))) {
			return yield* precondition(`Actions source ${priorSource ?? 'unknown'} is not an ancestor of ${sha}`);
		}
	}
	const source = yield* gateway.revisionFiles(repository, repositoryId, sha);
	const expected = new Map<string, string>();
	const next = new Map<string, Contract>();
	const paths: string[] = [];
	for (const [path, entry] of source.entries) {
		if (path !== 'actions' && !path.startsWith('actions/')) expected.set(path, entry);
		if (path.startsWith(sourcePrefix) && !entry.startsWith('040000 ')) paths.push(path);
	}
	const manifests = yield* Effect.forEach(
		paths,
		Effect.fnUntraced(function*(sourcePath) {
			const path = `actions/${sourcePath.slice(sourcePrefix.length)}`;
			const [mode = '', sha = ''] = (source.entries.get(sourcePath) ?? '').split(' ');
			if (!isGitFileMode(mode) || path.startsWith(runtimePrefix)) {
				return yield* precondition(`Invalid Actions source ${sourcePath}`);
			}
			const entry = { path: path.slice('actions/'.length), type: 'blob' as const, mode };
			if (!re2(/\/action\.ya?ml$/).test(path)) {
				expected.set(path, `${mode} ${sha}`);
				return { ...entry, sha };
			}
			const { content, contract } = yield* manifestAt(source, sourcePath);
			if (publishedManifest.test(path)) next.set(path, contract);
			expected.set(path, `${mode} ${digestText(content)}`);
			return { ...entry, content };
		}),
		{ concurrency: 4 },
	);
	if (!next.size) return yield* precondition('Missing Actions source manifests');
	for (const { path, mode, content } of files) expected.set(path, `${mode} ${blobOid(Buffer.from(content, 'base64'))}`);
	let level: Bump = 'major';
	if (previous) {
		const prior = yield* gateway.revisionFiles(repository, repositoryId, previous);
		const published = [...prior.entries].filter(([path, entry]) =>
			path.startsWith('actions/') && !entry.startsWith('040000 ')
		);
		if (
			published.length === paths.length + files.length
			&& published.every(([path, entry]) => expected.get(path) === entry)
		) return;
		const before = new Map<string, Contract>();
		yield* Effect.forEach(
			published.filter(([path]) => publishedManifest.test(path)),
			Effect.fnUntraced(function*([path, entry]) {
				const unchanged = expected.get(path) === entry && next.get(path);
				before.set(path, unchanged || (yield* manifestAt(prior, path)).contract);
			}),
			{ concurrency: 4, discard: true },
		);
		level = bump(before, next);
	}

	// Build from an empty subtree so removed runtime chunks cannot survive the replacement.
	const entries = yield* Effect.forEach(
		files,
		Effect.fnUntraced(function*(file) {
			const entry = { path: file.path.slice('actions/'.length), mode: file.mode, type: 'blob' as const };
			if (file.content.length <= inlineEditLimit) {
				const content = Buffer.from(file.content, 'base64').toString('utf8');
				if (Buffer.from(content).toString('base64') === file.content) return { ...entry, content };
			}
			const blob = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/blobs', {
				...repo,
				encoding: 'base64',
				content: file.content,
			});
			return { ...entry, sha: blob.sha };
		}),
		{ concurrency: 4 },
	);
	const actions = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/trees', {
		...repo,
		tree: [...manifests, ...entries],
	});
	const root = yield* readEndpoint(gateway, createdSchema, token, 'POST /repos/{owner}/{repo}/git/trees', {
		...repo,
		base_tree: (yield* readCommit(sha)).tree.sha,
		tree: [{ path: 'actions', mode: '040000', type: 'tree', sha: actions.sha }],
	});
	const actual = (yield* gateway.revisionFiles(repository, repositoryId, root.sha)).entries;
	for (const [path, entry] of actual) {
		if ((path === 'actions' || path.startsWith('actions/')) && entry.startsWith('040000 ')) continue;
		if (expected.get(path) !== entry) return yield* precondition(`Unexpected distribution entry ${path}`);
		expected.delete(path);
	}
	if (expected.size) return yield* precondition(`Missing distribution entry ${expected.keys().next().value}`);
	const sign = yield* distributionCommitSigner(gateway, repository, token, signer);
	const oid = yield* sign(root.sha, previous ? [sha, previous] : [sha], `Publish Actions from ${sha}`);
	const version = nextVersion(latest?.name, level);
	const versions = yield* planRefs({ phase: 'version', prefix: 'v', signed: true, aliases: [] }, version, oid, tags);
	// The version and its aliases land in the same push, so evaluate series membership with the pending version.
	const aliases = yield* planRefs(
		{ phase: 'aliases', prefix: 'v', signed: false, aliases: ['major', 'minor'] },
		version,
		oid,
		[...tags, { name: `v${version}`, oid, commit: oid }],
	);
	return {
		plan: { repository, executionId: `publish-actions:${identity.runId}`, version, changes: [...versions, ...aliases] },
		branch: { ref: 'refs/heads/actions', expected: previous, oid },
	};
});
