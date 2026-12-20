import type { APIContext } from 'astro';
import { Cause, Clock, Data, Effect, Exit } from 'effect';
import { administrator } from '@/auth/admin.ts';
import { Automation, applicationLayer } from '@/automation/service.ts';
import { fromPromise } from '@/domain/problems/classify.ts';
import { decodeError } from '@/domain/problems/decoding.ts';
import { DomainError } from '@/domain/problems/domain-error.ts';
import type { GitHubStatusPageOutage } from '@/github/status.ts';
import { responseBytes } from '@/kernel/http/body.ts';
import { bindings } from '@/server/bindings.ts';
import { errorPage } from '@/server/failure.ts';
import { githubOutage } from '@/server/github-status.ts';
import type { Measure, Panel, ViewOf } from '@/server/loaders.ts';
import { loaders } from '@/server/loaders.ts';

type DashboardContext = Pick<APIContext, 'request' | 'url' | 'locals'>;
export type ExecutionsPage = readonly [ViewOf<'executions'>, Panel<GitHubStatusPageOutage | undefined>];

const pageLimit = '8 seconds';
const statusLimit = '1 second';
const failures = new Map([
	['authentication', 'Beepboop could not read your administrator session.'],
	['repositories', 'The repository list did not load.'],
	['executions', 'The database did not return the requested workflow runs.'],
	['completion-evidence', 'Run results did not load. Beepboop needs them to tell which runs can be retried.'],
	['attempt-evidence', 'Run history did not load. Beepboop cannot tell which attempts are still active.'],
	['render', 'Beepboop loaded the runs but could not finish building the page.'],
]);

export const dashboardSession = Effect.fnUntraced(function*({ request, locals }: DashboardContext) {
	const env = yield* bindings;
	const actor = yield* Automation.use(service => administrator(request, env, service.authentication)).pipe(
		Effect.provide(applicationLayer(env)),
	);
	locals.actor = actor;
	return { actor, env };
});

class RenderError extends Data.TaggedError('RenderError')<{ readonly message: string }> {}

// Astro can resolve next() before rendering has finished. Keep the document
// replaceable until the last byte so a stalled stream can still return a retry page.
const renderDocument = Effect.fnUntraced(function*(next: () => Promise<Response>) {
	const response = yield* fromPromise(() => next());
	const bytes = yield* responseBytes(response);
	if (!response.ok || !bytes.length) {
		return yield* new RenderError({
			message: `Rendering workflow runs returned HTTP ${response.status} with ${bytes.length} bytes`,
		});
	}
	return new Response(bytes, response);
});

export const executionsDashboard = Effect.fnUntraced(
	function*(context: DashboardContext, next: () => Promise<Response>) {
		const clock = yield* Clock.Clock;
		const started = clock.currentTimeMillisUnsafe();
		const trace = crypto.randomUUID();
		let problem: Cause.Cause<unknown> | undefined;
		const steps: Record<string, { ms: number; outcome: string; error?: string; cause?: string }> = {};
		const measure: Measure = (step, work) => Effect.suspend(() => {
			const start = clock.currentTimeMillisUnsafe();
			return work.pipe(
				Effect.withSpan(`dashboard.${step}`),
				Effect.onExit(exit => Effect.sync(() => {
					const ms = clock.currentTimeMillisUnsafe() - start;
					if (Exit.isSuccess(exit)) steps[step] = { ms, outcome: 'ok' };
					else if (Cause.hasInterruptsOnly(exit.cause)) steps[step] = { ms, outcome: 'interrupted' };
					else {
						const error = Cause.squash(exit.cause);
						steps[step] = {
							ms,
							outcome: Cause.isTimeoutError(error) ? 'timeout' : 'failed',
							error: decodeError(error),
							cause: Cause.pretty(exit.cause),
						};
					}
				})),
			);
		});

		const page = Effect.gen(function*() {
			const session = yield* measure('authentication', dashboardSession(context));
			const query = Object.fromEntries(context.url.searchParams);
			// Incomplete evidence can expose the wrong retry or cancellation controls.
			// Only the status banner is optional.
			const status = measure('github-status', githubOutage.pipe(Effect.timeout(statusLimit))).pipe(
				Effect.match({
					onSuccess: value => ({ kind: 'loaded' as const, value }),
					onFailure: error => ({
						kind: 'failed' as const,
						message: Cause.isTimeoutError(error)
							? `GitHub Status did not return its incident summary within ${statusLimit}.`
							: error.message,
					}),
				}),
			);
			context.locals.executionsPage = yield* Effect.all([
				loaders.executions({ ...session, query, measure }),
				status,
			], { concurrency: 'unbounded' }).pipe(Effect.provide(applicationLayer(session.env)));
			return yield* measure('render', renderDocument(next));
		});

		// One deadline covers authentication, all reads and SSR, including the body.
		const response = yield* page.pipe(
			Effect.timeout(pageLimit),
			Effect.catchCause(cause => {
				if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
				const error = Cause.squash(cause);
				if (
					error instanceof DomainError
					&& (error.problem.code === 'unauthenticated' || error.problem.code === 'forbidden')
				) {
					return Effect.fail(error);
				}
				const timeout = Cause.isTimeoutError(error);
				problem = cause;
				if (timeout) {
					for (const step of Object.values(steps)) {
						if (step.outcome === 'interrupted') step.outcome = 'timeout';
					}
				}
				const stage = Object.keys(steps).find(name => steps[name]?.outcome === (timeout ? 'timeout' : 'failed'));
				const reason = timeout
					? failures.get(stage ?? '') ?? 'The workflow runs page did not finish loading.'
					: context.locals.actor
					? decodeError(error)
					: error instanceof DomainError && error.problem.code === 'upstream'
							&& error.problem.service === 'openauth'
					? 'The sign-in service did not return its session signing keys.'
					: 'Beepboop could not verify the administrator session.';
				const message = timeout ? `${reason} The request timed out after ${pageLimit}.` : reason;
				return Effect.succeed(new Response(
					errorPage({
						title: 'Workflow runs unavailable',
						heading: 'Workflow runs unavailable',
						message: `${message} Try again in a moment. Request ID ${trace}.`,
						link: { href: context.url.pathname + context.url.search, text: 'Retry' },
					}),
					{
						status: timeout ? 504 : 503,
						headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Retry-After': '5' },
					},
				));
			}),
		);
		response.headers.set('X-Beepboop-Request-Id', trace);
		response.headers.set(
			'Server-Timing',
			Object.entries(steps).map(([name, { ms }]) => `${name};dur=${ms}`).join(', '),
		);
		const event = problem ? Effect.logError('dashboard.executions', problem) : Effect.logInfo('dashboard.executions');
		yield* event.pipe(Effect.annotateLogs({
			trace,
			ray: context.request.headers.get('cf-ray'),
			status: response.status,
			ms: clock.currentTimeMillisUnsafe() - started,
			steps,
		}));
		return response;
	},
);
