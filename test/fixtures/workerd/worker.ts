import { DurableObject } from 'cloudflare:workers';
import { Effect, Logger } from 'effect';
import { DomainError, precondition } from '@/domain/problems/domain-error.ts';
import { toDomainError } from '@/domain/problems/classify.ts';
import { latestActionRef } from '@/github/repository-gateway.ts';
import { platformFetch } from '@/kernel/http/fetcher.ts';
import { registryReleaseAsset } from '@/publication/registries/release-asset.ts';
import { failure } from '@/server/failure.ts';
import { interruptedRegistration, RegistrationCoordinator } from './registration.ts';
export { RegistrationCoordinator };

export class Probe extends DurableObject {
	async check(kind: string): Promise<void> {
		if (kind === 'precondition') {
			throw new DomainError({
				problem: precondition('The crate needs a license').problem,
				message: 'The crate needs a license',
				detail: 'server-only detail',
				cause: new Error('server-only cause'),
			});
		}
		if (kind === 'upstream') {
			throw new DomainError({
				problem: { code: 'upstream', service: 'registry', retryable: true },
				message: 'Registry lookup failed',
			});
		}
		if (kind === 'malformed') {
			throw Object.assign(new Error('server-only malformed detail'), {
				_tag: 'DomainError',
				problem: { code: 'unexpected' },
			});
		}
		throw new Error('server-only defect');
	}
}

export default {
	async fetch(
		request: Request,
		env: { PROBE: DurableObjectNamespace<Probe>; AUTOMATION: DurableObjectNamespace<RegistrationCoordinator> },
	): Promise<Response> {
		const kind = new URL(request.url).pathname.slice(1);
		if (kind === 'registration') return interruptedRegistration(env.AUTOMATION.getByName('1'));
		if (kind === 'action-ref') {
			return Response.json(await Effect.runPromise(latestActionRef(platformFetch, 'actions/checkout')));
		}
		if (kind === 'archive' || kind === 'redirect') {
			const result = await Effect.runPromise(Effect.result(registryReleaseAsset({
				id: 'pkg:cargo/' + kind,
				manager: 'cargo',
				name: kind,
				version: '1.0.0',
				digest: '040a1170825ade3ff37b189dd280153ecfafb99ee929d1cbebb40fe135afdf26',
				required: true,
				outcome: 'succeeded',
			}, platformFetch)));
			return Response.json(result._tag === 'Success' ? result.success?.name : result.failure.message);
		}
		try {
			await env.PROBE.getByName('test').check(kind);
			return new Response('Unexpected success');
		} catch (error) {
			return Effect.runPromise(failure(request, toDomainError(error)).pipe(Effect.provide(Logger.layer([]))));
		}
	},
};
