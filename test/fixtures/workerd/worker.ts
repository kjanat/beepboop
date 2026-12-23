import { createHash } from 'node:crypto';
import { DurableObject } from 'cloudflare:workers';
import { Effect, Logger } from 'effect';
import { preparationArtifacts } from '@/automation/preparation-artifacts.ts';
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
		env: {
			PROBE: DurableObjectNamespace<Probe>;
			AUTOMATION: DurableObjectNamespace<RegistrationCoordinator>;
			PREPARATION_ARTIFACTS: R2Bucket;
		},
	): Promise<Response> {
		const kind = new URL(request.url).pathname.slice(1);
		if (kind === 'r2' && request.body) {
			const bucket = env.PREPARATION_ARTIFACTS;
			const artifacts = preparationArtifacts(bucket, 42, 'release');
			const bytes = new TextEncoder().encode('π'.repeat(600_000));
			const ref = { digest: createHash('sha256').update(bytes).digest('hex'), size: bytes.length };
			await Effect.runPromise(artifacts.upload(request.body, ref));
			const first = (await bucket.list()).objects[0];
			await Effect.runPromise(artifacts.put(bytes));
			const stored = (await bucket.list()).objects;
			const { oid } = await Effect.runPromise(artifacts.inspect(ref));
			const prefix = 'retirement-fixture/';
			await bucket.put(prefix + 'a', 'old');
			await bucket.put(prefix + 'b', 'retained');
			const page = await bucket.list({ prefix, limit: 1 });
			if (!page.truncated) throw new Error('Expected another R2 page');
			await bucket.delete(prefix + 'a');
			const next = await bucket.list({ prefix, cursor: page.cursor });
			return Response.json({
				oid,
				unchanged: stored.length === 1 && first?.version === stored[0]?.version,
				afterDelete: next.objects.map(object => object.key),
			});
		}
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
