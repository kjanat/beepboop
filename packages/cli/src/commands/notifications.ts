import { arg, flag, group } from '@kjanat/dreamcli';
import { Effect } from 'effect';
import { Client } from '@/cli/client/api.ts';
import { base, connected, runCommand } from '@/cli/command.ts';
import { notificationPackage, notificationPackageUrl } from '@/cli/package-reference.ts';
import { line, lookOf, step } from '@/cli/render/look.ts';
import { emit, failure } from '@/cli/render/output.ts';
import { notificationTable } from '@/cli/render/views.ts';
import { routes } from '@/contract/routes.ts';
import { credentialAliasPattern } from '@/domain/credential-names.ts';
import { notificationKinds } from '@/domain/notification-kinds.ts';

export const notifications = group('notifications').description('Send package releases to Slack and HTTPS webhooks')
	.command(
		base('list', 'List notification destinations and their packages').action(
			connected((client, { out }) =>
				Effect.gen(function*() {
					yield* notificationTable(
						out,
						yield* step(
							out,
							'Listing notification destinations',
							client.call(routes.notificationsList, {}),
							view => `${view.destinations.length} destinations`,
						),
					);
				})
			),
		),
	)
	.command(
		base('add', 'Add a notification destination using a stored webhook credential')
			.flag(
				'name',
				flag.string().alias('n').prompt({ kind: 'input', message: 'Destination name' }).required().describe(
					'Name to show in the destination list',
				),
			)
			.flag(
				'type',
				flag.enum(notificationKinds).alias('t').alias('kind', { hidden: true }).prompt({
					kind: 'select',
					message: 'Destination type',
				}).required().describe(
					'Notification destination type',
				),
			)
			.flag(
				'credential',
				flag.string({ pattern: credentialAliasPattern }).alias('c').alias('secret', { hidden: true }).prompt({
					kind: 'input',
					message: 'Credential alias for the webhook URL',
				})
					.required().describe('Credential alias for the webhook URL'),
			)
			.flag(
				'subscribe-new',
				flag.boolean().alias('s').default(false).describe('Subscribe this destination to every newly watched package'),
			)
			.action(connected((client, { flags, out }) =>
				Effect.gen(function*() {
					const look = lookOf(out);
					const { id } = yield* step(
						out,
						`Adding the ${flags.type} destination ${look.heading(flags.name)}`,
						client.call(routes.notificationsSave, {
							destination: {
								name: flags.name,
								kind: flags.type,
								credential: flags.credential,
								subscribeNew: flags['subscribe-new'],
								enabled: true,
							},
						}),
						saved => `Added ${look.id(saved.id)}`,
					);
					if (out.jsonMode) return yield* emit(out, { id });
					line(out, `${look.mark('published')} Added destination ${look.id(id)}.`);
				})
			)),
	)
	.command(
		base('subscribe', "Send a package's releases to a destination")
			.arg('destination', arg.string().describe('Destination ID from notifications list'))
			.arg(
				'package',
				arg.string().describe('Versionless npm or JSR package URL, such as pkg:npm/svgo'),
			)
			.action(({ flags, args, out }) =>
				runCommand(out)(Effect.gen(function*() {
					const watched = notificationPackage(args.package);
					if (!watched) {
						return yield* Effect.fail(
							failure('Use a versionless npm or JSR package URL, such as pkg:npm/svgo', 'INVALID_PACKAGE'),
						);
					}
					const { registry, name } = watched;
					const packageUrl = notificationPackageUrl(watched);
					const client = yield* Client.at(flags.server);
					const look = lookOf(out);
					yield* step(
						out,
						`Subscribing ${look.id(args.destination)} to ${look.pkg(packageUrl)}`,
						client.call(routes.notificationsSubscription, {
							destinationId: args.destination,
							registry,
							name,
							subscribed: true,
						}),
						() => `Subscribed to ${look.pkg(packageUrl)}`,
					);
					if (out.jsonMode) return yield* emit(out, { destination: args.destination, registry, name });
					line(
						out,
						`${look.mark('published')} Subscribed ${look.id(args.destination)} to ${look.pkg(packageUrl)}.`,
					);
				}))
			),
	);
