import { defineMiddleware } from 'astro:middleware';
import { Effect } from 'effect';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { jsonLogging } from '@/kernel/logging/json-logging.ts';
import { re2 } from '@/kernel/text/re2.ts';
import type { ConfigurationError } from '@/server/bindings.ts';
import { dashboardSession, executionsDashboard } from '@/server/dashboard.ts';
import { failure } from '@/server/failure.ts';
import { dashboardPaths, sectionPages } from '@/server/sections.ts';

export const onRequest = defineMiddleware(async (context, next) => {
	const path = context.url.pathname.replace(re2(/\/$/), '') || '/';
	const dashboard = dashboardPaths.has(path);
	let response: Response | undefined;
	if (dashboard) {
		const page: Effect.Effect<Response | undefined, DomainError | ConfigurationError> =
			path === sectionPages.executions.path && context.request.method === 'GET'
				? executionsDashboard(context, next)
				: dashboardSession(context).pipe(Effect.as(undefined));
		response = await Effect.runPromise(
			page.pipe(
				Effect.catchTag('DomainError', error =>
					error.problem.code === 'unauthenticated'
						? Effect.succeed(context.redirect(
							`/auth/login?return=${encodeURIComponent(`${context.url.pathname}${context.url.search}`)}`,
							302,
						))
						: failure(context.request, error)),
				Effect.provide(jsonLogging),
			),
			{ signal: context.request.signal },
		);
		if (response?.status === 302) return response;
	}
	response ??= await next();
	if (
		response.status === 404 && context.request.method === 'GET'
		&& context.request.headers.get('Accept')?.includes('text/html')
		&& !response.headers.get('Content-Type')?.startsWith('text/html')
	) {
		response = await context.rewrite('/404');
	}
	response.headers.set('Cache-Control', 'no-store');
	response.headers.set('X-Content-Type-Options', 'nosniff');
	response.headers.set('Referrer-Policy', 'same-origin');
	// Vite injects stylesheet modules as <style> elements during development.
	// Built pages load external CSS and retain the stricter production policy.
	const styleSource = import.meta.env.DEV ? "'self' 'unsafe-inline'" : "'self'";
	const connectSource = import.meta.env.DEV
		? `'self' ${context.url.protocol === 'https:' ? 'wss:' : 'ws:'}//${context.url.host}`
		: "'self'";
	response.headers.set(
		'Content-Security-Policy',
		`default-src 'self'; script-src 'self'${
			dashboard ? " 'wasm-unsafe-eval'" : ''
		}; style-src ${styleSource}; img-src 'self' data:; connect-src ${connectSource}; form-action 'self'; base-uri 'none'; frame-ancestors 'none'`,
	);
	return response;
});
