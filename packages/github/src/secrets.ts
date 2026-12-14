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
	| { readonly scope: 'environment'; readonly repositoryId: number; readonly environment: string }
	| { readonly scope: 'repository'; readonly repository: string };

export function putSecret(
	github: GitHubRequests,
	target: SecretTarget,
	name: string,
	value: string,
	token: string,
): Effect.Effect<void, DomainError> {
	return Effect.gen(function*() {
		const path = target.scope === 'environment'
			? `/repositories/${target.repositoryId}/environments/${encodeURIComponent(target.environment)}/secrets`
			: undefined;
		const publicKey = yield* (path
			? github.read(secretPublicKey, `${path}/public-key`, token)
			: readEndpoint(github, secretPublicKey, token, 'GET /repos/{owner}/{repo}/actions/secrets/public-key', restRepository(target.scope === 'repository' ? target.repository : '')));
		const encrypted = yield* fromSync(() => seal(new TextEncoder().encode(value), bytes(publicKey.key)));
		const fields = { encrypted_value: base64(encrypted), key_id: publicKey.key_id };
		if (target.scope === 'environment') {
			yield* github.call(`${path}/${name}`, token, 'PUT', fields);
		} else {
			yield* github.endpoint(token, 'PUT /repos/{owner}/{repo}/actions/secrets/{secret_name}', {
				...restRepository(target.repository), secret_name: name, ...fields,
			});
		}
	});
}
