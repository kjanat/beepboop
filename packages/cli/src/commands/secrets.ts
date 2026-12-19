/// <reference lib="esnext.temporal" />
import type { CLIError } from '@kjanat/dreamcli';
import { arg, flag, group } from '@kjanat/dreamcli';
import { Effect, Schema } from 'effect';
import { base, connected, enrolled } from '@/cli/command.ts';
import type { SecurityKeyPrompts } from '@/cli/fido2/index.ts';
import { operationFlag } from '@/cli/operation-flag.ts';
import { line, lookOf, step } from '@/cli/render/look.ts';
import { emit, failure, prompted, unprompted } from '@/cli/render/output.ts';
import { credentialTables, workflowGrantUse } from '@/cli/render/views.ts';
import { streamNameFlag } from '@/cli/stream-flag.ts';
import { routes } from '@/contract/routes.ts';
import { workflowFilePattern } from '@/domain/catalog.ts';
import { grantDeliveries, WorkflowGrantTarget } from '@/domain/credential-grants.ts';
import {
	credentialAliasDescription,
	credentialAliasPattern,
	githubSecretNamePattern,
} from '@/domain/credential-names.ts';
import { CredentialPolicy } from '@/domain/credential-policy.ts';
import { releaseOperation } from '@/domain/release-operation.ts';
import { streamEntries } from '@/domain/stream-name.ts';
import { safeDecode } from '@/kernel/schema/structs.ts';

function securityKey(
	ask: (prompt: { kind: 'password'; message: string }) => Promise<unknown>,
): SecurityKeyPrompts<CLIError> {
	return {
		pin: prompted(() => ask({ kind: 'password', message: 'Security key PIN' })).pipe(
			Effect.filterOrFail(
				(value): value is string => typeof value === 'string' && value.length > 0,
				() => failure('A security key PIN is required', 'PIN_REQUIRED'),
			),
		),
		touch() {
			process.stderr.write('Touch your security key.\n');
		},
	};
}

const listFlag = (description: string) =>
	flag.array(flag.string()).describe(`${description} (comma-separated or repeated)`).group('Token policy');

function policyList(values: readonly string[]) {
	return values.length ? values.flatMap(value => value.split(',').map(part => part.trim())) : undefined;
}

export const secrets = group('secrets').description('Store secret values and list workflow access')
	.command(
		base('list', 'List secret names and workflow access')
			.action(connected((client, { out }) =>
				Effect.gen(function*() {
					const view = yield* step(
						out,
						'Listing secrets and workflow access',
						client.call(routes.credentialsList, {}),
						listed => `${listed.credentials.length} secrets, ${listed.grants.length} grants`,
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
		base('set', 'Store a secret value from stdin or a hidden prompt')
			.arg(
				'alias',
				arg.string({ pattern: credentialAliasPattern }).describe(
					credentialAliasDescription,
				),
			)
			.flag('value', flag.string().stdin({ argv: false, trim: true }).sensitive())
			.flag('ecosystem', flag.enum(['npm', 'cargo', 'crates.io']).describe('Token registry').group('Token policy'))
			.flag(
				'expires-at',
				flag.custom(value => Temporal.Instant.from(String(value)).epochMilliseconds)
					.describe('ISO 8601 expiry with time zone, e.g. 2027-01-15T12:00:00Z').group('Token policy'),
			)
			.flag('description', flag.string().describe('Description for this version').group('Token policy'))
			.flag('allowed-ip-ranges', listFlag('Allowed IPv4 or IPv6 CIDR ranges'))
			.flag(
				'package-access',
				flag.enum(['none', 'read', 'write', 'stage']).describe('Package permission').group('Token policy'),
			)
			.flag('packages', listFlag("Package names or '*' for all packages"))
			.flag('scopes', listFlag('npm scopes such as @octo'))
			.flag(
				'organization-access',
				flag.enum(['none', 'read', 'write']).describe('Organization permission').group('Token policy'),
			)
			.flag('organizations', listFlag('npm organization names'))
			.action(connected((client, { flags, args, ask, out }) =>
				Effect.gen(function*() {
					const metadata = {
						ecosystem: flags.ecosystem === 'crates.io' ? 'cargo' : flags.ecosystem,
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
					const stored = (yield* step(
						out,
						`Reading the stored versions of ${look.pkg(args.alias)}`,
						client.call(routes.credentialsList, {}),
						() => `Read ${look.pkg(args.alias)}`,
					)).credentials.find(row => row.alias === args.alias && row.active)?.version;
					const value = flags.value === undefined
						? yield* unprompted(
							Effect.gen(function*() {
								if (
									stored !== undefined
									&& !(yield* prompted(() =>
										ask({
											kind: 'confirm',
											message: `Overwrite secret ${args.alias} (version ${stored})?`,
											default: false,
										})
									))
								) {
									return yield* Effect.fail(failure('Secret left unchanged', 'ABORTED'));
								}
								return yield* prompted(() => ask({ kind: 'password', message: `Value for ${args.alias}` }));
							}),
							() => Effect.succeed(''),
						)
						: flags.value;
					if (!value) {
						return yield* Effect.fail(
							failure('Secret value is empty', 'EMPTY_VALUE', 'Pipe the value on stdin or type it at the prompt'),
						);
					}
					const { version } = yield* client.elevatedCall(
						routes.credentialsReplace,
						proof => ({ alias: args.alias, value, proof, expectedVersion: stored ?? null, policy: policy.data }),
						securityKey(ask),
					);
					if (out.jsonMode) return yield* emit(out, { alias: args.alias, version });
					line(
						out,
						`${look.mark('published')} Saved ${look.pkg(args.alias)} as version ${look.version(String(version))}.`,
					);
				})
			)),
	)
	.command(
		base('grant', 'Grant a GitHub Actions workflow permission to use a stored secret')
			.arg(
				'repository',
				arg.string().prompt({ kind: 'input', message: 'Repository (owner/repo or owner/*)' })
					.required().describe("Repository such as octo/widget or 'octo/*' for non-registry runtime grants"),
			)
			.arg('alias', arg.string({ pattern: credentialAliasPattern }).describe('Stored secret name'))
			.flag(
				'workflow',
				flag.string({ pattern: workflowFilePattern }).describe('Restrict runtime use to this workflow filename'),
			)
			.flag(
				'ref',
				flag.string().describe('Restrict runtime use to refs/heads/... or refs/tags/... (optional trailing *)'),
			)
			.flag('stream', streamNameFlag.describe('Release stream or explicit bootstrap stream'))
			.flag(
				'operation',
				operationFlag.describe('Release or bootstrap operation (defaults to release with --stream or --bootstrap)'),
			)
			.flag(
				'delivery',
				flag.enum(grantDeliveries).default('runtime').describe(
					'Fetch at runtime with the credentials action or copy to a GitHub repository or environment secret',
				),
			)
			.flag(
				'bootstrap',
				flag.enum(['npm', 'cargo']).describe(
					'Allow only first publication of new packages. Pass --stream to grant without release configuration.',
				),
			)
			.flag('secret-name', flag.string({ pattern: githubSecretNamePattern }).describe('GitHub secret name'))
			.flag('environment', flag.string().describe('Required GitHub environment for runtime use or secret delivery'))
			.action(connected((client, { flags, args, ask, out }) =>
				Effect.gen(function*() {
					const look = lookOf(out);
					const { workflow, ref, environment, delivery, 'secret-name': secretName } = flags;
					const operation = flags.operation ?? releaseOperation;
					const bootstrapOnly = flags.bootstrap && flags.stream
						? { manager: flags.bootstrap, stream: flags.stream, operation }
						: undefined;
					const release = flags.stream !== undefined || flags.operation !== undefined
						|| flags.bootstrap !== undefined;
					if (release && args.repository.includes('*')) {
						return yield* Effect.fail(failure('Release grants require a single repository', 'INVALID_GRANT'));
					}
					const configured = release && !bootstrapOnly;
					if (configured && (workflow !== undefined || ref !== undefined)) {
						return yield* Effect.fail(failure(
							'Use --workflow and --ref on a workflow grant or with both --bootstrap and --stream',
							'INVALID_GRANT',
						));
					}
					if (flags.bootstrap && delivery !== 'runtime') {
						return yield* Effect.fail(failure('--bootstrap requires runtime delivery', 'INVALID_GRANT'));
					}
					const target = configured
						? yield* step(
							out,
							`Reading ${look.pkg(args.repository)}`,
							enrolled(client, args.repository),
							found => `${look.pkg(found.name)} has ${Object.keys(found.configuration?.streams ?? {}).length} streams`,
						)
						: undefined;
					const request = safeDecode(WorkflowGrantTarget, {
						repository: target?.name ?? args.repository,
						alias: args.alias,
						workflow,
						ref,
						environment,
						delivery,
						secretName,
						bootstrapOnly,
					});
					if (!request.success) return yield* Effect.fail(failure(request.error.message, 'INVALID_GRANT'));
					if (!target) {
						const who = `${look.pkg(args.repository)} (${workflowGrantUse(request.data)})`;
						if (!out.jsonMode) line(out, `Granting ${who} access to ${look.pkg(args.alias)}.`);
						yield* client.elevatedCall(
							routes.credentialsGrantWorkflow,
							proof => ({ target: request.data, proof }),
							securityKey(ask),
						);
						if (out.jsonMode) return yield* emit(out, request.data);
						line(out, `${look.mark('published')} Granted ${look.pkg(args.alias)} to ${who}.`);
						return;
					}
					if (!target.configuration) return yield* Effect.fail(failure('Repository not configured', 'NOT_CONFIGURED'));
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
					const scope = flags.bootstrap ? ` for ${flags.bootstrap} bootstrap only` : '';
					const bootstrap = flags.bootstrap ? { bootstrap: flags.bootstrap } : {};
					line(
						out,
						`Granting ${look.pkg(target.name)} ${stream}/${operation} access to ${look.pkg(args.alias)}${scope}.`,
					);
					yield* client.elevatedCall(routes.credentialsGrant, proof => ({
						proof,
						selection: {
							alias: args.alias,
							repositoryId: target.id,
							stream,
							operation,
							delivery,
							...bootstrap,
							...(environment === undefined ? {} : { environment }),
							...(secretName ? { secretName } : {}),
						},
					}), securityKey(ask));
					if (out.jsonMode) {
						return yield* emit(out, {
							alias: args.alias,
							repository: target.name,
							stream,
							operation,
							...bootstrap,
						});
					}
					line(
						out,
						`${look.mark('published')} ${look.pkg(target.name)} ${stream}/${operation} can use ${
							look.pkg(args.alias)
						}${scope}.`,
					);
				})
			)),
	)
	.command(
		base('revoke', "Remove a workflow's access to a secret")
			.arg('grantId', arg.string().describe('Grant ID from beepboop secrets list'))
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
