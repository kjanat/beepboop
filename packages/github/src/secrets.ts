import { Effect } from 'effect';
import { seal } from 'tweetnacl-sealedbox-js';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { fromSync } from '@/domain/problems/classify.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import type { GitHubRequests } from '@/github/transport.ts';
import { readEndpoint, restRepository } from '@/github/transport.ts';
import { base64, bytes } from '@/kernel/crypto/base64.ts';
import { mutableStruct } from '@/kernel/schema/structs.ts';

const secretPublicKey = mutableStruct({ key: textSchema, key_id: textSchema });

export type SecretTarget =
	| { readonly scope: 'environment'; readonly repository: string; readonly environment: string }
	| { readonly scope: 'repository'; readonly repository: string };

export function putSecret(
	github: GitHubRequests,
	target: SecretTarget,
	name: string,
	value: string,
	token: string,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const repository = restRepository(target.repository);
		const publicKey = yield* (target.scope === 'environment'
			? readEndpoint(
				github,
				secretPublicKey,
				token,
				'GET /repos/{owner}/{repo}/environments/{environment_name}/secrets/public-key',
				{
					...repository,
					environment_name: target.environment,
				},
			)
			: readEndpoint(
				github,
				secretPublicKey,
				token,
				'GET /repos/{owner}/{repo}/actions/secrets/public-key',
				repository,
			));
		const encrypted = yield* fromSync(() => seal(new TextEncoder().encode(value), bytes(publicKey.key)));
		const fields = { ...repository, secret_name: name, encrypted_value: base64(encrypted), key_id: publicKey.key_id };
		if (target.scope === 'environment') {
			yield* github.endpoint(token, 'PUT /repos/{owner}/{repo}/environments/{environment_name}/secrets/{secret_name}', {
				...fields,
				environment_name: target.environment,
			});
		} else {
			yield* github.endpoint(token, 'PUT /repos/{owner}/{repo}/actions/secrets/{secret_name}', fields);
		}
	});
}
