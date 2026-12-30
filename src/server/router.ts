import targetsSchema from '@root/schemas/targets.v1.json';
import schema from '@root/schemas/v1.json' with { type: 'json' };
import { Clock, Effect } from 'effect';
import { authRoute } from '@/auth/http/dashboard.ts';
import { AuthPages } from '@/auth/pages.ts';
import { beforeRegistrationDeadline, RegistrationTiming } from '@/automation/registration.ts';
import type { Automation, AutomationService } from '@/automation/service.ts';
import { withAutomation } from '@/automation/service.ts';
import type { Method, RouteId } from '@/contract/routes.ts';
import { routeIds, routes } from '@/contract/routes.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { domainError, notFound } from '@/domain/problems/domain-error.ts';
import { authPages } from '@/server/auth-pages.ts';
import { endpoints } from '@/server/handlers/index.ts';
import type { Endpoint } from '@/server/handlers/kit.ts';
import { preparationArtifact } from '@/server/handlers/release/preparation-artifact.ts';
import { githubWebhook } from '@/server/handlers/webhook.ts';
import { requestBody } from '@/server/request-body.ts';

type RawMethod = Method | 'PUT';

interface RawRoute {
	methods: readonly RawMethod[];
	serve(request: Request, service: AutomationService): Effect.Effect<Response, DomainError>;
}

export const rawRoutes: ReadonlyMap<string, RawRoute> = new Map<string, RawRoute>([
	['/health', {
		methods: ['GET'],
		serve: () => Effect.sync(() => Response.json({ service: 'beepboop', mode: 'automation' })),
	}],
	['/schema/targets.v1.json', { methods: ['GET'], serve: () => Effect.sync(() => Response.json(targetsSchema)) }],
	['/schema/v1.json', { methods: ['GET'], serve: () => Effect.sync(() => Response.json(schema)) }],
	['/api/workflow/preparation-artifact', { methods: ['GET', 'PUT'], serve: preparationArtifact }],
	['/webhooks/github', { methods: ['POST'], serve: githubWebhook }],
]);

const table = new Map<string, Map<Method, RouteId>>();
for (const id of routeIds) {
	const { path, deprecatedPath, method } = routes[id];
	for (const served of deprecatedPath ? [path, deprecatedPath] : [path]) {
		const methods = table.get(served) ?? new Map<Method, RouteId>();
		methods.set(method, id);
		table.set(served, methods);
	}
}

export function resolve(method: string, path: string): RouteId | undefined {
	return [...(table.get(path) ?? [])].find(([candidate]) => candidate === method)?.[1];
}

function methodNotAllowed(allowed: readonly RawMethod[]) {
	return domainError({ code: 'method-not-allowed', allowed: [...allowed] });
}

function input(request: Request, method: Method): Effect.Effect<unknown, DomainError> {
	if (method === 'GET') return Effect.sync(() => Object.fromEntries(new URL(request.url).searchParams));
	return requestBody(request).pipe(
		Effect.flatMap(bytes => fromSync((): unknown => JSON.parse(new TextDecoder().decode(bytes)))),
	);
}

export function dispatch(
	request: Request,
): Effect.Effect<Response, DomainError, Automation> {
	return withAutomation(service => Effect.gen(function*() {
		const env = service.env;
		const path = new URL(request.url).pathname;
		const raw = rawRoutes.get(path);
		if (raw) {
			if (!raw.methods.some(method => method === request.method)) return yield* methodNotAllowed(raw.methods);
			return yield* raw.serve(request, service);
		}
		if (path.startsWith('/auth/')) {
			const response = yield* authRoute(request, env, service.authentication).pipe(
				Effect.provideService(AuthPages, authPages),
			);
			if (response) return response;
			return yield* notFound('route', 'Not found');
		}
		const methods = table.get(path);
		if (!methods) return yield* notFound('route', 'Not found');
		const id = resolve(request.method, path);
		if (!id) return yield* methodNotAllowed([...methods.keys()]);
		const route = routes[id];
		const replacement = path === route.deprecatedPath ? route.path : route.replacedBy;
		if (replacement) {
			yield* Effect.logWarning('route.deprecated').pipe(Effect.annotateLogs({ path, replacement }));
		}
		const endpoint: Pick<Endpoint<never>, 'run'> = endpoints[id];
		const startedAt = yield* Clock.currentTimeMillis;
		const run = endpoint.run({ request, env, service, startedAt }, input(request, route.method));
		// Include identity verification, enrollment and parsing in the client's response budget.
		const body = yield* (id === 'workflowBegin'
			? beforeRegistrationDeadline(run, startedAt + (yield* RegistrationTiming).responseMs)
			: run);
		return Response.json(
			body,
			replacement ? { headers: { Deprecation: 'true', Link: `<${replacement}>; rel="successor-version"` } } : undefined,
		);
	}));
}
