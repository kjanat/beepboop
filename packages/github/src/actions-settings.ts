import { Effect, Schema } from 'effect';
import type { GitHubActionsSettings } from '@/domain/github-actions-settings.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { precondition } from '@/domain/problems/domain-error.ts';
import type { GitHubRead } from '@/github/transport.ts';
import { restRepository } from '@/github/transport.ts';
import { looseStruct, mutableArray, safeDecode } from '@/kernel/schema/structs.ts';

type SettingKind = 'secrets' | 'variables';
const organizationPageSize = 100;
const organizationPageLimit = 100;
const namedSetting = looseStruct({ name: Schema.String, value: Schema.optional(Schema.String) });
const organizationSettingPage = looseStruct({
	secrets: Schema.optional(mutableArray(namedSetting)),
	variables: Schema.optional(mutableArray(namedSetting)),
});

export function githubActionsSettings(
	github: GitHubRead,
	repository: string,
): GitHubActionsSettings {
	const repo = restRepository(repository);
	const cache = new Map<string, Effect.Effect<unknown, DomainError>>();
	const cached: GitHubRead = (route, ...args) =>
		Effect.gen(function*() {
			const key = JSON.stringify([route, ...args]);
			let found = cache.get(key);
			if (!found) {
				found = yield* Effect.cached(github(route, ...args));
				cache.set(key, found);
			}
			return yield* found;
		});
	const setting = (kind: SettingKind, name: string, environment?: string) =>
		Effect.gen(function*() {
			const repositorySetting = kind === 'secrets'
				? cached('GET /repos/{owner}/{repo}/actions/secrets/{secret_name}', { ...repo, secret_name: name })
				: cached('GET /repos/{owner}/{repo}/actions/variables/{name}', { ...repo, name });
			const lookups = environment
				? [
					cached('GET /repos/{owner}/{repo}/environments/{environment_name}/variables/{name}', {
						...repo,
						environment_name: environment,
						name,
					}),
					repositorySetting,
				]
				: [repositorySetting];
			for (const lookup of lookups) {
				const found = yield* lookup;
				if (found === null) continue;
				const decoded = safeDecode(namedSetting, found);
				if (!decoded.success) return yield* precondition(`Invalid GitHub ${kind} response`);
				return decoded.data;
			}
			for (let number = 1; number <= organizationPageLimit; number++) {
				const body = yield* cached(
					`GET /repos/{owner}/{repo}/actions/organization-${kind}`,
					{ ...repo, per_page: organizationPageSize, page: number },
				);
				if (body === null) return undefined;
				const decoded = safeDecode(organizationSettingPage, body);
				const items = decoded.success ? decoded.data[kind] : undefined;
				if (!items) return yield* precondition(`Invalid GitHub ${kind} response`);
				const match = items.find(item => item.name === name);
				if (match) return match;
				if (items.length < organizationPageSize) return undefined;
			}
			return yield* precondition(`GitHub ${kind} pagination limit exceeded`);
		});
	return {
		environmentExists: environment =>
			cached('GET /repos/{owner}/{repo}/environments/{environment_name}', {
				...repo,
				environment_name: environment,
			}).pipe(Effect.map(found => found !== null)),
		secretExistsInEnvironment: (environment, name) =>
			cached('GET /repos/{owner}/{repo}/environments/{environment_name}/secrets/{secret_name}', {
				...repo,
				environment_name: environment,
				secret_name: name,
			}).pipe(Effect.map(found => found !== null)),
		secretExistsInRepositoryOrOrganization: name =>
			setting('secrets', name).pipe(Effect.map(found => found !== undefined)),
		findVariableInEnvironmentRepositoryOrOrganization: (name, environment) => setting('variables', name, environment),
	};
}
