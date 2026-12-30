import type { ArgumentsOf, Route } from '@kjanat/effect-octokit';
import type { GitHubOperation } from '@kjanat/effect-octokit/graphql';
import { listRefs } from '@kjanat/effect-octokit/refs';
import { Effect, Exit } from 'effect';
import type { GraphQL } from 'effect/graphql';
import type { LoadedPreset } from '@/domain/configuration/presets.ts';
import type { ArtifactRef } from '@/domain/edit-splice.ts';
import type { GitHubActionsSettings } from '@/domain/github-actions-settings.ts';
import type { Edit } from '@/domain/inventory.ts';
import type { PublicRepositoryJsonFile } from '@/domain/preset.ts';
import { DomainError, precondition, upstream } from '@/domain/problems/domain-error.ts';
import type { RefState } from '@/domain/refs.ts';
import type { InstallationState } from '@/domain/repository.ts';
import { compareVersions } from '@/domain/semver.ts';
import { githubActionsSettings } from '@/github/actions-settings.ts';
import type { GitHubApp, GitHubAppKey, Permissions } from '@/github/app.ts';
import { makeGitHubApp, missingInstallationPermissions } from '@/github/app.ts';
import { downloadWorkflowArtifact } from '@/github/artifacts.ts';
import type { BotIdentity } from '@/github/bot-identity.ts';
import type { RevisionFiles, SnapshotSource } from '@/github/contents.ts';
import { readFile, readPublicJsonFile, revisionFiles, snapshotSource } from '@/github/contents.ts';
import { readGitRef } from '@/github/git-ref-resources.ts';
import { ensureIssue, mergeCommit } from '@/github/issues.ts';
import { packFailure } from '@/github/pack-failure.ts';
import type { RefUpdate } from '@/github/push-refs.ts';
import { pushRefs } from '@/github/push-refs.ts';
import { copyReleaseAsset } from '@/github/releases.ts';
import { contains, defaultRevision, repositoryId } from '@/github/repositories.ts';
import type { GitHubWorkflowRun, GitObject } from '@/github/resources.ts';
import { repositorySchema } from '@/github/resources.ts';
import type { TagRequest } from '@/github/tags.ts';
import { peelTag, prepareTag, tagRefs, verifyTag } from '@/github/tags.ts';
import { prepareThinPack } from '@/github/thin-pack.ts';
import type { GitHubAuth, GitHubRead } from '@/github/transport.ts';
import {
	GitHubRejection,
	GitHubTransport,
	githubRequests,
	gitRepository,
	readEndpoint,
	restBlob,
	restRepository,
	scanBlob,
} from '@/github/transport.ts';
import { readWorkflowRunById } from '@/github/workflow-run-resources.ts';
import { workflowRun } from '@/github/workflow-runs.ts';
import type { Fetcher } from '@/kernel/http/fetcher.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { re2 } from '@/kernel/text/re2.ts';

export class RepositoryGateway {
	constructor(
		credentials: GitHubAppKey,
		readonly ownerId: number,
		private transport: Fetcher = platformFetch,
		readonly defer?: (work: Promise<void>) => void,
		private api: GitHubTransport['Service'] = githubRequests(transport),
		private app: GitHubApp['Service'] = Effect.runSync(makeGitHubApp(credentials, ownerId)),
	) {}
	gitRemote(repository: string, token: string) {
		return gitRepository(this.transport, repository, token);
	}
	preparePack(
		name: string,
		token: string,
		base: string,
		edits: Edit[],
		message: string,
		author: string,
		read?: (ref: ArtifactRef) => Effect.Effect<Uint8Array, DomainError>,
	): Effect.Effect<
		{ head: string; push: (ref: string, oldOid: string) => Effect.Effect<void, DomainError> },
		DomainError
	> {
		const fetchImpl = this.transport;
		return Effect.tryPromise({
			try: signal =>
				prepareThinPack({
					url: `https://github.com/${name}.git`,
					token,
					base,
					edits,
					message,
					author,
					signal,
					fetchImpl,
					readArtifact: read ? ref => Effect.runPromise(read(ref), { signal }) : undefined,
				}),
			catch: error => error instanceof DomainError ? error : packFailure(error, token),
		}).pipe(Effect.map(pack => ({
			head: pack.head,
			push: (ref: string, oldOid: string) => Effect.tryPromise({
				try: signal => pack.push(ref, oldOid, signal),
				catch: error => error instanceof DomainError ? error : packFailure(error, token),
			}),
		})));
	}
	readonly supportsBootstrap = (revision: string) => publishedBootstrapSupport(this.transport, revision);
	readonly resolveAction = (repository: string) => latestActionRef(this.transport, repository);

	private viaGateway<A>(work: Effect.Effect<A, DomainError, GitHubTransport>): Effect.Effect<A, DomainError> {
		return Effect.provideService(work, GitHubTransport, this);
	}

	private authenticated<A>(token: GitHubAuth, work: Effect.Effect<A, DomainError>) {
		return work.pipe(
			Effect.tapError(error =>
				typeof token === 'string' && error instanceof GitHubRejection && error.status === 401
					? this.app.rejected(token)
					: Effect.void
			),
		);
	}
	scanBlob(
		token: string,
		name: string,
		oid: string,
		size: number,
		consume: (chunk: Uint8Array) => Effect.Effect<void, DomainError>,
	): Effect.Effect<void, DomainError> {
		const scan = this.api.scanBlob ?? scanBlob(this.transport);
		return this.authenticated(token, scan(token, name, oid, size, consume));
	}
	rawBlob(token: string, name: string, oid: string, size: number): Effect.Effect<string, DomainError> {
		const read = this.api.rawBlob ?? restBlob(this.transport);
		return this.authenticated(token, read(token, name, oid, size));
	}
	endpoint<R extends Route>(token: GitHubAuth, route: R, ...args: ArgumentsOf<R>) {
		return this.authenticated(token, this.api.endpoint(token, route, ...args));
	}
	graphql<Op extends GitHubOperation>(
		token: string,
		operation: Op,
		variables: GraphQL.Variables<Op>,
	) {
		return this.authenticated(token, this.api.graphql(token, operation, variables));
	}
	ensureIssue(name: string, id: number, issue: { title: string; body: string }): Effect.Effect<void, DomainError> {
		return this.token(name, id, { issues: 'write' }).pipe(
			Effect.flatMap(token => ensureIssue(this, name, token, issue)),
		);
	}
	peelTag(repository: string, object: GitObject, token: string): Effect.Effect<GitObject, DomainError> {
		return peelTag(this, repository, object, token);
	}
	downloadWorkflowArtifact(
		repository: string,
		id: number,
		token: string,
		maximumBytes: number,
	): Effect.Effect<Uint8Array, DomainError> {
		return downloadWorkflowArtifact(this.transport, repository, id, token, maximumBytes);
	}
	copyReleaseAsset(
		repository: string,
		asset: { id: number; name: string; contentType: string },
		releaseId: number,
		token: string,
	): Effect.Effect<void, DomainError> {
		return copyReleaseAsset(this.transport, repository, asset, releaseId, token);
	}
	token(
		name: string,
		id: number | undefined,
		permissions: Permissions = { contents: 'read', actions: 'read' },
	): Effect.Effect<string, DomainError> {
		return this.viaGateway(this.app.installationToken(name, id, permissions, 'reuse-cached-token'));
	}
	freshInstallationToken(name: string, id: number, permissions: Permissions): Effect.Effect<string, DomainError> {
		return this.viaGateway(this.app.installationToken(name, id, permissions, 'issue-fresh-token'));
	}
	readonly appPage: Effect.Effect<string, DomainError> = Effect.suspend(() => this.viaGateway(this.app.appPage));
	readonly botIdentity: Effect.Effect<BotIdentity, DomainError> = Effect.suspend(() =>
		this.viaGateway(this.app.botIdentity)
	);
	defaultRevision(name: string, id: number): Effect.Effect<{ ref: string; sha: string }, DomainError> {
		return this.token(name, id, { contents: 'read' }).pipe(
			Effect.flatMap(token => defaultRevision(this, name, token, this.gitRemote(name, token))),
		);
	}
	revisionFiles(name: string, id: number, sha: string): Effect.Effect<RevisionFiles, DomainError> {
		return this.token(name, id, { contents: 'read' }).pipe(
			Effect.flatMap(token => revisionFiles(this, name, sha, token)),
		);
	}
	workflowRun(name: string, id: number, runId: number): Effect.Effect<{ title: string; path: string }, DomainError> {
		return this.token(name, id, { actions: 'read' }).pipe(
			Effect.flatMap(token => workflowRun(this, { name, id }, runId, token)),
		);
	}
	readWorkflowRun(name: string, id: number, runId: number): Effect.Effect<GitHubWorkflowRun, DomainError> {
		return this.token(name, id, { actions: 'read' }).pipe(
			Effect.flatMap(token => readWorkflowRunById(this, name, runId, token)),
		);
	}
	defaultBranchFile(
		name: string,
		path: string,
	): Effect.Effect<{ repositoryId: number; source: string } | undefined, DomainError> {
		return Effect.gen({ self: this }, function*() {
			if ((yield* this.installation(name)) !== 'active') return undefined;
			const token = yield* this.token(name, undefined, { contents: 'read' });
			const repository = yield* readEndpoint(
				this,
				repositorySchema,
				token,
				'GET /repos/{owner}/{repo}',
				restRepository(name),
			);
			const branch = yield* readGitRef(this, name, 'heads', repository.default_branch, token);
			if (branch?.object.type !== 'commit') return undefined;
			const files = yield* revisionFiles(this, name, branch.object.sha, token);
			if (!re2(/^100(?:644|755) /).test(files.entries.get(path) ?? '')) return undefined;
			const source = yield* files.read(path);
			return source === null ? undefined : { repositoryId: repository.id, source };
		});
	}
	prepareTag(name: string, id: number, tag: TagRequest): Effect.Effect<void, DomainError> {
		return this.token(name, id, { contents: 'write', workflows: 'write' }).pipe(
			Effect.flatMap(token => prepareTag(this, name, token, tag)),
		);
	}
	verifyTag(
		name: string,
		id: number,
		oid: string,
		tag: string,
		commit: string,
		signed: boolean,
	): Effect.Effect<void, DomainError> {
		return this.token(name, id, { contents: 'read' }).pipe(
			Effect.flatMap(token => verifyTag(this, name, token, oid, tag, commit, signed)),
		);
	}
	pushRefs(name: string, id: number, updates: readonly RefUpdate[]): Effect.Effect<void, DomainError> {
		if (!updates.length) return Effect.void;
		const { transport: fetchImpl } = this;
		return this.token(name, id, { contents: 'write', workflows: 'write' }).pipe(
			Effect.tap(token =>
				readEndpoint(this, repositorySchema, token, 'GET /repos/{owner}/{repo}', restRepository(name)).pipe(
					Effect.filterOrFail(
						repository => repository.id === id,
						() => precondition(`Repository identity changed for ${name}`),
					),
				)
			),
			Effect.flatMap(token =>
				Effect.tryPromise({
					try: signal => pushRefs({ url: `https://github.com/${name}.git`, token, updates, signal, fetchImpl }),
					catch: error => packFailure(error, token, 'Git push'),
				})
			),
		);
	}
	tagRefs(name: string, id: number): Effect.Effect<RefState[], DomainError> {
		return this.token(name, id, { contents: 'read' }).pipe(Effect.flatMap(token => tagRefs(this, name, token)));
	}
	verification(
		name: string,
		id: number,
		permissions?: Permissions,
	): { repository: string; github: GitHubRead } {
		const installation = Effect.runSync(
			Effect.cachedWithTTL(this.token(name, id, permissions), exit => Exit.isSuccess(exit) ? Infinity : 0),
		);
		return {
			repository: name,
			github: (route, ...args) => installation.pipe(Effect.flatMap(issued => this.endpoint(issued, route, ...args))),
		};
	}
	actionsSettingsReaderFactory(name: string, id: number): () => GitHubActionsSettings {
		const { github } = this.verification(name, id, {
			contents: 'read',
			actions: 'read',
			secrets: 'read',
			actions_variables: 'read',
			environments: 'read',
		});
		return () => githubActionsSettings(github, name);
	}
	installation(name: string): Effect.Effect<InstallationState, DomainError> {
		return this.viaGateway(this.app.installation(name));
	}
	identify(name: string): Effect.Effect<number, DomainError> {
		return this.token(name, undefined).pipe(Effect.flatMap(token => repositoryId(this, name, token)));
	}
	file(name: string, path: string, ref: string, token: string): Effect.Effect<string | null, DomainError> {
		return readFile(this, name, path, ref, token);
	}
	snapshotSource(name: string, id: number, revision?: string): Effect.Effect<SnapshotSource, DomainError> {
		return this.token(name, id).pipe(
			Effect.flatMap(token => snapshotSource(this, { name, id, revision }, token)),
		);
	}
	publicJsonFile(file: PublicRepositoryJsonFile): Effect.Effect<LoadedPreset | undefined, DomainError> {
		return readPublicJsonFile(this, this.transport, file);
	}
	/** Check an already-granted installation permission without changing repository contents. */
	canEditWorkflows(name: string, id: number): Effect.Effect<boolean, DomainError> {
		return this.token(name, id, { contents: 'read', workflows: 'write' }).pipe(
			Effect.as(true),
			Effect.catchIf(
				error =>
					re2(/^GitHub HTTP (403|422) /).test(error.message)
					|| (error.problem.code === 'precondition' && error.message.startsWith(missingInstallationPermissions)),
				() => Effect.succeed(false),
			),
		);
	}
	ownerLogin(): Effect.Effect<string, DomainError> {
		return this.viaGateway(this.app.ownerLogin);
	}
	contains(
		repository: string,
		repositoryId: number,
		commit: string,
		target: string,
	): Effect.Effect<boolean, DomainError> {
		return this.token(repository, repositoryId, { contents: 'read' }).pipe(
			Effect.flatMap(token => contains(this, repository, commit, target, token)),
		);
	}
	mergeCommit(
		repository: string,
		number: number,
		token: string,
	): Effect.Effect<string | undefined, DomainError> {
		return mergeCommit(this, repository, number, token);
	}
}

export const latestActionRef = Effect.fn('latestActionRef')(function*(transport: Fetcher, repository: string) {
	const { refs } = yield* listRefs(gitRepository(transport, repository), ['refs/tags/v', 'refs/heads/v']).pipe(
		Effect.mapError(() => upstream('github', `Could not read Git refs for ${repository}.`)),
	);
	let latest = -1;
	for (const ref of refs.keys()) {
		const match = re2(/^refs\/(?:tags|heads)\/v(0|[1-9][0-9]*)$/).exec(ref);
		if (!match) continue;
		const major = Number(match[1]);
		if (Number.isSafeInteger(major)) latest = Math.max(latest, major);
	}
	if (latest < 0) return yield* upstream('github', `No major version tag or branch found for ${repository}.`);
	return `${repository}@v${latest}`;
});

/** Check the distributed action commit, including annotated patch tags and moving aliases. */
export const publishedBootstrapSupport = Effect.fn('publishedBootstrapSupport')(
	function*(transport: Fetcher, revision: string) {
		const { refs } = yield* listRefs(gitRepository(transport, 'kjanat/beepboop'), ['refs/tags/v']).pipe(
			Effect.mapError(() => upstream('github', 'Could not check the published Beepboop Actions revision.')),
		);
		const selected = refs.get(`refs/tags/${revision}`);
		const commit = selected?.peeled ?? selected?.oid ?? revision;
		for (const [name, ref] of refs) {
			if ((ref.peeled ?? ref.oid) !== commit) continue;
			const tag = name.slice('refs/tags/'.length);
			if (re2(/^v[0-9]+\.[0-9]+\.[0-9]+$/).test(tag) && compareVersions(tag, 'v1.17.8') >= 0) return true;
		}
		return false;
	},
);
