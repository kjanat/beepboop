import { verify } from '@kjanat/effect-octokit/webhooks';
import { Effect, Redacted, Result, Schema, SchemaGetter } from 'effect';
import type { Parsed } from '@/domain/parsing/schema-result.ts';
import { decode } from '@/domain/parsing/schema-result.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { githubRunConclusion, githubRunEvent, githubWorkflowRunAction } from '@/github/run-values.ts';
import { shaPattern } from '@/kernel/schema/ids.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { matchesPattern, mutableStruct, safeDecode } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';

export function verifySignature(
	body: Uint8Array,
	signature: string | null,
	secret: string,
): Effect.Effect<boolean, DomainError> {
	if (!secret || !signature || !re2(/^sha256=[0-9a-f]{64}$/).test(signature)) return Effect.succeed(false);
	return verify(Redacted.make(secret), body, signature).pipe(Effect.mapError(toDomainError));
}

const positiveInteger = Schema.Finite.check(Schema.isInt()).check(Schema.isGreaterThan(0));
const repositoryReference = mutableStruct({ id: Schema.Finite });

export const pullRequestEdited = mutableStruct({
	action: Schema.Literal('edited'),
	changes: mutableStruct({ body: mutableStruct({ from: Schema.NullOr(Schema.String) }) }),
	sender: mutableStruct({ id: Schema.Finite }),
	pull_request: mutableStruct({
		number: positiveInteger,
		state: Schema.Literal('open'),
		body: Schema.NullOr(Schema.String),
		user: mutableStruct({ id: Schema.Finite }),
		head: mutableStruct({
			ref: Schema.String,
			sha: Schema.String.check(matchesPattern(shaPattern)),
			repo: repositoryReference,
		}),
		base: mutableStruct({ repo: repositoryReference }),
	}),
});
export type PullRequestEdited = Decoded<typeof pullRequestEdited>;

export const pullRequestMerged = mutableStruct({
	revision: Schema.optional(Schema.String),
	action: Schema.Literal('closed'),
	pull_request: mutableStruct({
		number: positiveInteger,
		merged: Schema.Literal(true),
		body: Schema.optional(Schema.NullOr(Schema.String)),
		merge_commit_sha: Schema.String.check(matchesPattern(shaPattern)),
		user: mutableStruct({ id: Schema.Finite }),
		merged_by: mutableStruct({ id: Schema.Finite, login: Schema.String }),
		head: mutableStruct({
			ref: Schema.String,
			sha: Schema.optional(Schema.String.check(matchesPattern(shaPattern))),
			repo: repositoryReference,
		}),
		base: mutableStruct({ repo: repositoryReference }),
	}),
});
export type PullRequestMerged = Decoded<typeof pullRequestMerged>;

const mergedPullRequestEvent = mutableStruct({ kind: Schema.Literal('pull_request_merged'), merge: pullRequestMerged });
export const deprecatedSetupMergeKind = 'setup_merged';
const queuedSetupMergeEvent = mutableStruct({
	kind: Schema.Literal(deprecatedSetupMergeKind),
	merge: pullRequestMerged,
});
type QueuedSetupMergeEvent = Decoded<typeof queuedSetupMergeEvent>;
const deprecatedMergedPullRequestEvent = mutableStruct({
	...mergedPullRequestEvent.fields,
	deprecatedKind: Schema.Literal(deprecatedSetupMergeKind),
});
type DeprecatedMergedPullRequestEvent = Decoded<typeof deprecatedMergedPullRequestEvent>;
const legacySetupMergeEvent = queuedSetupMergeEvent.pipe(
	Schema.decodeTo(deprecatedMergedPullRequestEvent, {
		decode: SchemaGetter.transform((event): DeprecatedMergedPullRequestEvent => ({
			kind: 'pull_request_merged',
			merge: event.merge,
			deprecatedKind: deprecatedSetupMergeKind,
		})),
		encode: SchemaGetter.transform((event): QueuedSetupMergeEvent => ({
			kind: deprecatedSetupMergeKind,
			merge: event.merge,
		})),
	}),
);

export const githubPushEvent = 'push';
export const githubReleaseEvent = 'release';
export const githubWorkflowRunEvent = 'workflow_run';
export const githubPullRequestEvent = 'pull_request';
export const repositoryWebhookEvents = [
	githubPushEvent,
	githubReleaseEvent,
	githubWorkflowRunEvent,
	githubPullRequestEvent,
] as const;
export type RepositoryWebhookEvent = (typeof repositoryWebhookEvents)[number];
export const installationWebhookEvents = ['installation', 'installation_repositories'] as const;
export type InstallationWebhookEvent = (typeof installationWebhookEvents)[number];
export type HandledWebhookEvent = RepositoryWebhookEvent | InstallationWebhookEvent;
export function handledWebhookEvent(event: string | null): HandledWebhookEvent | undefined {
	return [...repositoryWebhookEvents, ...installationWebhookEvents].find(handled => handled === event);
}
export function isInstallationWebhookEvent(event: HandledWebhookEvent): event is InstallationWebhookEvent {
	return installationWebhookEvents.some(installation => installation === event);
}

const pushPayload = mutableStruct({ ref: Schema.String });
const releasePayload = mutableStruct({ action: Schema.String, release: mutableStruct({ tag_name: Schema.String }) });
const workflowRunPayload = mutableStruct({
	action: githubWorkflowRunAction,
	workflow_run: mutableStruct({
		id: positiveInteger,
		conclusion: Schema.optional(Schema.NullOr(githubRunConclusion)),
		event: githubRunEvent,
		path: Schema.String,
		run_attempt: Schema.optional(positiveInteger),
		head_repository: Schema.optional(Schema.NullOr(mutableStruct({ id: Schema.Finite.check(Schema.isInt()) }))),
	}),
});
const closedPullRequestPayload = mutableStruct({ action: Schema.Literal('closed') });
const editedPullRequestPayload = mutableStruct({ action: Schema.Literal('edited') });

export const inboxEvent = Schema.Union([
	mutableStruct({ kind: Schema.Literal('push'), ref: Schema.String }),
	mutableStruct({ kind: Schema.Literal('release'), action: Schema.String, tag: Schema.optional(Schema.String) }),
	mutableStruct({
		kind: Schema.Literal('workflow_run'),
		action: githubWorkflowRunAction,
		run: mutableStruct({
			id: positiveInteger,
			conclusion: Schema.NullOr(githubRunConclusion),
			event: githubRunEvent,
			path: Schema.String,
			attempt: Schema.optional(positiveInteger),
			headRepositoryId: Schema.NullOr(Schema.Finite.check(Schema.isInt())),
		}),
	}),
	mutableStruct({ kind: Schema.Literal('pull_request'), edit: pullRequestEdited }),
	mergedPullRequestEvent,
	legacySetupMergeEvent,
]);
export type InboxEvent = Decoded<typeof inboxEvent>;

export function repositoryInboxEvent(event: RepositoryWebhookEvent, payload: unknown): Parsed<InboxEvent | undefined> {
	switch (event) {
		case githubPushEvent:
			return Result.map(decode(pushPayload, payload), push => ({ kind: event, ref: push.ref }));
		case githubReleaseEvent:
			return Result.map(decode(releasePayload, payload), release => ({
				kind: event,
				action: release.action,
				tag: release.release.tag_name,
			}));
		case githubWorkflowRunEvent:
			return Result.map(decode(workflowRunPayload, payload), ({ action, workflow_run: run }) => ({
				kind: event,
				action,
				run: {
					id: run.id,
					conclusion: run.conclusion ?? null,
					event: run.event,
					path: run.path,
					...(run.run_attempt === undefined ? {} : { attempt: run.run_attempt }),
					headRepositoryId: run.head_repository?.id ?? null,
				},
			}));
		case githubPullRequestEvent: {
			if (safeDecode(closedPullRequestPayload, payload).success) {
				const merge = safeDecode(pullRequestMerged, payload);
				return Result.succeed(merge.success ? { kind: 'pull_request_merged', merge: merge.data } : undefined);
			}
			if (!safeDecode(editedPullRequestPayload, payload).success) return Result.succeed(undefined);
			const edit = safeDecode(pullRequestEdited, payload);
			return Result.succeed(edit.success ? { kind: event, edit: edit.data } : undefined);
		}
	}
}
