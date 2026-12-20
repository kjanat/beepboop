/// <reference lib="esnext.temporal" />
import type { CLIError, InferFlags, Out } from '@kjanat/dreamcli';
import { arg, flag, group } from '@kjanat/dreamcli';
import { Effect, Schema } from 'effect';
import type { Client } from '@/cli/client/api.ts';
import { base, connected, enrolled } from '@/cli/command.ts';
import type { SecurityKeyPrompts } from '@/cli/fido2/index.ts';
import { operationFlag } from '@/cli/operation-flag.ts';
import { line, lookOf, step } from '@/cli/render/look.ts';
import { emit, failure, prompted, unprompted } from '@/cli/render/output.ts';
import { credentialTables, workflowGrantUse } from '@/cli/render/views.ts';
import { streamNameFlag } from '@/cli/stream-flag.ts';
import { routes } from '@/contract/routes.ts';
import { registryLabel, workflowFilePattern } from '@/domain/catalog.ts';
import { operations, streamValueFields } from '@/domain/configuration/schema.ts';
import {
	grantDeliveries,
	RegistryGrantTarget,
	registryAliases,
	WorkflowGrantTarget,
} from '@/domain/credential-grants.ts';
import {
	credentialAliasDescription,
	credentialAliasPattern,
	githubSecretNamePattern,
} from '@/domain/credential-names.ts';
import { CredentialPolicy } from '@/domain/credential-policy.ts';
import { qualifiedRefName } from '@/domain/git-ref-names.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { streamEntries } from '@/domain/stream-name.ts';
import { mutableStruct, safeDecode } from '@/kernel/schema/structs.ts';

function securityKey(
	ask: (prompt: { kind: 'password'; message: string }) => Promise<unknown>,
	review?: string,
): SecurityKeyPrompts<CLIError> {
	return {
		pin: unprompted(
			prompted(() => ask({ kind: 'password', message: 'Security key PIN' })),
			() =>
				Effect.fail(
					failure(
						'Security key PIN entry requires a terminal',
						'PIN_REQUIRED',
						'Run this command in an interactive terminal',
					),
				),
		).pipe(
			Effect.filterOrFail(
				(value): value is string => typeof value === 'string' && value.length > 0,
				() => failure('A security key PIN is required', 'PIN_REQUIRED'),
			),
		),
		touch() {
			if (review) process.stderr.write(`${review}\n`);
			process.stderr.write('Touch your security key.\n');
		},
	};
}

const listFlag = (description: string) =>
	flag.array(flag.string()).describe(`${description} (comma-separated or repeated)`).group('Token policy');

function policyList(values: readonly string[]) {
	return values.length ? values.flatMap(value => value.split(',').map(part => part.trim())) : undefined;
}

function storedCredential(client: Client, out: Out, alias: string) {
	const name = lookOf(out).pkg(alias);
	return step(
		out,
		`Checking stored versions of ${name}`,
		client.call(routes.credentialsList, {}),
		() => `Checked stored versions of ${name}`,
	).pipe(Effect.map(view => view.credentials.find(row => row.alias === alias && row.active)));
}

const reviewedCredential = Effect.fnUntraced(function*(client: Client, out: Out, alias: string) {
	const stored = yield* storedCredential(client, out, alias);
	if (!stored) return yield* Effect.fail(failure(`No active credential with alias ${alias}`, 'NOT_FOUND'));
	return { expectedVersion: stored.version, expectedGeneration: stored.generation };
});

const grantFlags = {
	registry: flag.enum(['npm', 'cargo', 'crates.io']).alias('r').duplicates('error')
		.describe(
			'Registry for this grant, such as npm or crates.io',
		),
	access: flag.enum(['read', 'stage', 'write']).alias('a').duplicates('error').describe('Registry permission'),
	package: flag.string().alias('p').duplicates('error').describe('Exact package name such as @octo/sdk'),
	scope: flag.string().alias('c').duplicates('error').describe('npm package scope such as @octo'),
	organization: flag.string().alias('g').duplicates('error').describe('npm organization such as octo'),
	workflow: flag.string({ pattern: workflowFilePattern }).alias('w').describe(
		'Restrict runtime use to this workflow filename',
	),
	ref: flag.string().alias('f').describe(
		'Restrict runtime use to refs/heads/... or refs/tags/... (optional trailing *)',
	),
	stream: streamNameFlag.describe('Release stream for this grant'),
	operation: operationFlag.describe(
		'Release operation for this grant (defaults to release with --stream or --first-publication)',
	),
	delivery: flag.enum(grantDeliveries).alias('d').default('runtime').describe(
		'Fetch at runtime with the credentials action or copy to a GitHub repository or environment secret',
	),
	'first-publication': flag.enum(['npm', 'cargo', 'crates.io']).alias('b')
		.describe(
			'Allow only first publication of new packages. Pass --stream to grant without release configuration.',
		),
	'secret-name': flag.string({ pattern: githubSecretNamePattern }).alias('N').describe('GitHub secret name'),
	environment: flag.string().alias('e').describe('Required GitHub environment for runtime use or secret delivery'),
};

const invalidGrant = (message: string) => Effect.fail(failure(message, 'INVALID_GRANT'));

const registryTarget = Effect.fnUntraced(function*(
	repository: string,
	alias: string | undefined,
	flags: InferFlags<typeof grantFlags>,
) {
	const { workflow, ref, environment, stream, scope, organization } = flags;
	const bootstrap = flags['first-publication'] === 'crates.io' ? 'cargo' : flags['first-publication'];
	const bootstrapOnly = bootstrap && stream ? { stream, operation: flags.operation ?? releaseOperation } : undefined;
	const resources = [flags.package, scope, organization].filter(value => value !== undefined);
	if (!bootstrapOnly && !flags.registry && !flags.access && !resources.length) return;
	if (alias !== undefined && !(bootstrapOnly && bootstrap && registryAliases[bootstrap] === alias)) {
		return yield* invalidGrant('Omit the credential alias when granting registry access');
	}
	if (flags.delivery !== 'runtime' || flags['secret-name'] !== undefined) {
		return yield* invalidGrant('Registry permissions require runtime delivery');
	}
	if (!bootstrapOnly && (stream || flags.operation || bootstrap)) {
		return yield* invalidGrant('Registry access to a release operation requires both --first-publication and --stream');
	}
	const ecosystem = flags.registry === 'crates.io' ? 'cargo' : flags.registry ?? bootstrap;
	if (bootstrap && ecosystem !== bootstrap) return yield* invalidGrant('--registry and --first-publication must match');
	if (resources.length > 1 || (!bootstrapOnly && !resources.length)) {
		return yield* invalidGrant('Choose exactly one of --package, --scope or --organization');
	}
	if (!bootstrapOnly && (!ecosystem || !flags.access)) {
		return yield* invalidGrant('Specify --registry and --access for registry permissions');
	}
	const registry = {
		ecosystem,
		access: flags.access ?? 'write',
		package: resources.length ? flags.package : '*',
		scope,
		organization,
	};
	const parsed = safeDecode(RegistryGrantTarget, { repository, registry, workflow, ref, environment, bootstrapOnly });
	if (!parsed.success) return yield* invalidGrant(parsed.error.message);
	return parsed.data;
});

export const credentials = group('credentials').description(
	'Store credentials and manage workflow grants',
)
	.command(
		base('list', 'List credentials and workflow grants')
			.action(connected((client, { out }) =>
				Effect.gen(function*() {
					const view = yield* step(
						out,
						'Listing credentials and workflow grants',
						client.call(routes.credentialsList, {}),
						listed =>
							`${listed.credentials.length} credentials, ${listed.grants.length + listed.registryGrants.length} grants`,
					);
					const names = !out.jsonMode && view.grants.some(row => !('ownerId' in row))
						? new Map(
							(yield* step(
								out,
								'Naming the granted repositories',
								client.call(routes.repositoriesList, {}),
								rows => `${rows.length} repositories`,
							)).map(row => [row.id, row.name]),
						)
						: new Map<number, string>();
					yield* credentialTables(out, view, names);
				})
			)),
	)
	.command(
		base('set', 'Store a credential value from stdin or a hidden prompt')
			.arg(
				'alias',
				arg.string({ pattern: credentialAliasPattern }).describe(
					credentialAliasDescription,
				),
			)
			.flag('value', flag.string().stdin({ argv: false, trim: false }).sensitive())
			.flag('yes', flag.boolean().alias('y').default(false).describe('Replace the existing credential without asking'))
			.example('beepboop credentials set MY_SECRET', 'Type the value at a hidden prompt')
			.example('beepboop credentials set MY_SECRET < secret.txt', 'Read the value from a file')
			.example(
				'printf \'%s\' "$ENV_VALUE" | beepboop credentials set MY_SECRET',
				'Read the value from an environment variable through stdin',
			)
			.example('beepboop credentials set MY_SECRET --yes < secret.txt', 'Replace a stored value from a file')
			.flag(
				'registry',
				flag.enum(['npm', 'cargo', 'crates.io']).alias('r').describe(
					'Registry that issued this token',
				).group('Token policy'),
			)
			.flag(
				'expires-at',
				flag.custom(value => Temporal.Instant.from(String(value)).epochMilliseconds).alias('x')
					.describe('ISO 8601 expiry with time zone, e.g. 2027-01-15T12:00:00Z').group('Token policy'),
			)
			.flag('description', flag.string().alias('d').describe('Description for this version').group('Token policy'))
			.flag('allowed-ip-ranges', listFlag('Allowed IPv4 or IPv6 CIDR ranges').alias('i'))
			.flag(
				'package-access',
				flag.enum(['none', 'read', 'write', 'stage']).alias('a').describe('Package permission').group('Token policy'),
			)
			.flag('packages', listFlag("Package names or '*' for all packages").alias('p'))
			.flag('scopes', listFlag('npm scopes such as @octo').alias('c'))
			.flag(
				'organization-access',
				flag.enum(['none', 'read', 'write']).alias('G').describe('Organization permission').group('Token policy'),
			)
			.flag('organizations', listFlag('npm organization names').alias('g'))
			.action(connected((client, { flags, args, ask, out }) =>
				Effect.gen(function*() {
					const metadata = {
						ecosystem: flags.registry === 'crates.io' ? 'cargo' : flags.registry,
						expiresAt: flags['expires-at'],
						description: flags.description,
						allowedIpRanges: policyList(flags['allowed-ip-ranges']),
						packageAccess: flags['package-access'],
						packages: policyList(flags.packages),
						scopes: policyList(flags.scopes),
						organizationAccess: flags['organization-access'],
						organizations: policyList(flags.organizations),
					};
					const policy = safeDecode(
						Schema.optional(CredentialPolicy),
						Object.values(metadata).some(value => value !== undefined) ? metadata : undefined,
					);
					if (!policy.success) return yield* Effect.fail(failure(policy.error.message, 'INVALID_POLICY'));
					const look = lookOf(out);
					const stored = yield* storedCredential(client, out, args.alias);
					if (stored && !flags.yes) {
						const confirmed = yield* unprompted(
							prompted(() =>
								ask({
									kind: 'confirm',
									message: `Replace credential ${args.alias} (version ${stored.version})?`,
									default: false,
								})
							),
							() =>
								Effect.fail(
									failure(
										`Confirming replacement of ${args.alias} requires a terminal`,
										'OVERWRITE_REQUIRES_CONFIRMATION',
										'Pass --yes to replace the stored value',
									),
								),
						);
						if (!confirmed) return yield* Effect.fail(failure('Credential left unchanged', 'ABORTED'));
					}
					const value = flags.value === undefined
						? yield* unprompted(
							prompted(() => ask({ kind: 'password', message: `Value for ${args.alias}` })),
							() => Effect.succeed(''),
						)
						: flags.value;
					if (!value) {
						return yield* Effect.fail(
							failure('Credential value is empty', 'EMPTY_VALUE', 'Pipe the value on stdin or type it at the prompt'),
						);
					}
					const { version } = yield* client.call(routes.credentialsReplace, {
						alias: args.alias,
						value,
						expectedVersion: stored?.version ?? null,
						expectedGeneration: stored?.generation,
						policy: policy.data,
					});
					if (out.jsonMode) return yield* emit(out, { alias: args.alias, version });
					line(
						out,
						`${look.mark('published')} Saved ${look.pkg(args.alias)} as version ${look.version(String(version))}.`,
					);
				})
			)),
	)
	.command(
		base('reveal', 'Write the stored value to stdout after security-key approval')
			.arg('alias', arg.string({ pattern: credentialAliasPattern }).describe(credentialAliasDescription))
			.example('beepboop credentials reveal MY_SECRET', 'Read the stored value using your security key')
			.action(connected((client, { args, ask, out }) =>
				Effect.gen(function*() {
					const { value, version } = yield* client.elevatedCall(
						routes.credentialsReveal,
						proof => ({ alias: args.alias, proof }),
						securityKey(ask),
					);
					if (out.jsonMode) return yield* emit(out, { alias: args.alias, value, version });
					yield* Effect.tryPromise({
						try: () => Bun.write(Bun.stdout, value),
						catch: cause =>
							failure(
								`Could not write the credential to stdout: ${cause instanceof Error ? cause.message : String(cause)}`,
								'SECRET_OUTPUT_FAILED',
							),
					});
				})
			)),
	)
	.command(
		base('rename', 'Rename a stored credential')
			.arg('old', arg.string({ pattern: credentialAliasPattern }).describe('Current credential alias'))
			.arg('new', arg.string({ pattern: credentialAliasPattern }).describe('New credential alias'))
			.action(connected((client, { args, ask, out }) =>
				Effect.gen(function*() {
					const revision = yield* reviewedCredential(client, out, args.old);
					const result = yield* client.elevatedCall(
						routes.credentialsRename,
						proof => ({ alias: args.old, newAlias: args.new, ...revision, proof }),
						securityKey(ask),
					);
					if (out.jsonMode) return yield* emit(out, result);
					const look = lookOf(out);
					line(out, `${look.mark('published')} Renamed ${look.pkg(args.old)} to ${look.pkg(args.new)}.`);
				})
			)),
	)
	.command(
		base('grant', 'Grant a GitHub Actions workflow access to a credential or registry package')
			.arg(
				'repository',
				arg.string().prompt({ kind: 'input', message: 'Repository (owner/repo or owner/*)' })
					.required().describe("Repository such as octo/widget or 'octo/*' for non-registry runtime grants"),
			)
			.arg(
				'alias',
				arg.string({ pattern: credentialAliasPattern }).optional().describe(
					'Credential alias. Omit for registry permissions.',
				),
			)
			.flags(grantFlags)
			.action(connected((client, { flags, args, ask, out }) =>
				Effect.gen(function*() {
					const look = lookOf(out);
					const { alias, repository } = args;
					const registry = yield* registryTarget(repository, alias, flags);
					if (registry) {
						const permission = workflowGrantUse(registry);
						if (!out.jsonMode) line(out, `Granting ${permission} to ${look.pkg(repository)}.`);
						yield* client.elevatedCall(
							routes.credentialsGrantRegistry,
							proof => ({ target: registry, proof }),
							securityKey(ask),
						);
						if (out.jsonMode) return yield* emit(out, registry);
						line(out, `${look.mark('published')} Granted ${permission} to ${look.pkg(repository)}.`);
						return;
					}
					if (!alias) return yield* invalidGrant('Specify a credential alias or a registry permission');
					const { workflow, ref, environment, delivery, 'secret-name': secretName } = flags;
					const firstPublication = flags['first-publication'];
					const bootstrapManager = firstPublication === 'crates.io' ? 'cargo' : firstPublication;
					const operation = flags.operation ?? releaseOperation;
					const configured = flags.stream !== undefined || flags.operation !== undefined
						|| bootstrapManager !== undefined;
					if (configured && repository.includes('*')) {
						return yield* invalidGrant('Release grants require a single repository');
					}
					if (configured && (workflow !== undefined || ref !== undefined)) {
						return yield* invalidGrant(
							'Use --workflow and --ref on a workflow grant or with both --first-publication and --stream',
						);
					}
					if (bootstrapManager && delivery !== 'runtime') {
						return yield* invalidGrant('--first-publication requires runtime delivery');
					}
					const target = configured
						? yield* step(
							out,
							`Reading ${look.pkg(repository)}`,
							enrolled(client, repository),
							found => `${look.pkg(found.name)} has ${Object.keys(found.configuration?.streams ?? {}).length} streams`,
						)
						: undefined;
					const request = safeDecode(WorkflowGrantTarget, {
						repository: target?.name ?? repository,
						alias,
						workflow,
						ref,
						environment,
						delivery,
						secretName,
					});
					if (!request.success) return yield* invalidGrant(request.error.message);
					if (!target) {
						const revision = yield* reviewedCredential(client, out, alias);
						const who = `${look.pkg(repository)} (${workflowGrantUse(request.data)})`;
						const review = `Granting ${who} access to ${look.pkg(alias)} (version ${revision.expectedVersion}).`;
						if (!out.jsonMode) line(out, review);
						yield* client.elevatedCall(
							routes.credentialsGrantWorkflow,
							proof => ({ target: request.data, ...revision, proof }),
							securityKey(ask, out.jsonMode ? review : undefined),
						);
						if (out.jsonMode) return yield* emit(out, request.data);
						line(out, `${look.mark('published')} Granted ${look.pkg(alias)} to ${who}.`);
						return;
					}
					if (!target.configuration) {
						return yield* Effect.fail(failure('Repository has no release configuration', 'NOT_CONFIGURED'));
					}
					const streams = streamEntries(target.configuration.streams).map(([name]) => name);
					const [only, ...more] = streams;
					const stream = flags.stream ?? (only && !more.length ? only : undefined);
					if (!stream || !streams.includes(stream)) {
						return yield* Effect.fail(failure(
							`${target.name} has streams ${streams.join(', ') || 'none'}`,
							'STREAM_REQUIRED',
							'Pass --stream',
						));
					}
					const configuredStream = safeDecode(mutableStruct(streamValueFields), target.configuration.streams[stream]);
					if (!configuredStream.success) return yield* invalidGrant(configuredStream.error.message);
					const binding = operations(configuredStream.data).get(operation);
					if (!binding) return yield* invalidGrant(`No workflow configured for ${stream}/${operation}`);
					const revision = yield* reviewedCredential(client, out, alias);
					const source = { workflow: binding.file, ref: qualifiedRefName(binding.ref ?? target.defaultBranch) };
					const who = `${look.pkg(target.name)} ${stream}/${operation} (${source.workflow}@${source.ref})`;
					const scope = bootstrapManager ? ` for ${registryLabel(bootstrapManager)} first publication only` : '';
					const bootstrap = bootstrapManager ? { bootstrap: bootstrapManager } : {};
					const review = `Granting ${who} access to ${look.pkg(alias)} (version ${revision.expectedVersion})${scope}.`;
					if (!out.jsonMode) line(out, review);
					yield* client.elevatedCall(routes.credentialsGrant, proof => ({
						...revision,
						proof,
						selection: {
							alias,
							repositoryId: target.id,
							stream,
							operation,
							...source,
							delivery,
							...bootstrap,
							...(environment === undefined ? {} : { environment }),
							...(secretName ? { secretName } : {}),
						},
					}), securityKey(ask, out.jsonMode ? review : undefined));
					if (out.jsonMode) {
						return yield* emit(out, {
							alias,
							repository: target.name,
							stream,
							operation,
							...source,
							...bootstrap,
						});
					}
					line(out, `${look.mark('published')} ${who} can use ${look.pkg(alias)}${scope}.`);
				})
			)),
	)
	.command(
		base('revoke', 'Revoke a workflow grant')
			.arg('grantId', arg.string().describe('Grant ID from beepboop credentials list'))
			.action(connected((client, { args, ask, out }) =>
				Effect.gen(function*() {
					const look = lookOf(out);
					const result = yield* client.elevatedCall(
						routes.grantsRevoke,
						proof => ({ grantId: args.grantId, proof }),
						securityKey(ask),
					);
					if (out.jsonMode) return yield* emit(out, result);
					line(out, `${look.mark('published')} Revoked grant ${look.id(args.grantId)}.`);
				})
			)),
	);
