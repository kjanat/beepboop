import { group } from '@kjanat/dreamcli';
import { Effect } from 'effect';
import { base, connected, enrolled, repository, repositoryArg } from '@/cli/command.ts';
import { adoptCommand } from '@/cli/commands/adopt/index.ts';
import { lookOf, step } from '@/cli/render/look.ts';
import { repositoryTable, repositoryView } from '@/cli/render/views.ts';
import { routes } from '@/contract/routes.ts';

export const repositories = group('repositories').alias('repo').description('Inspect and configure repository releases')
	.command(
		adoptCommand('adopt', 'Plan repository release setup and open or refresh the setup PR', repositoryArg).alias(
			'setup',
		),
	)
	.command(
		base('list', 'List repositories enrolled in Beepboop').action(
			connected((client, { out }) =>
				Effect.gen(function*() {
					yield* repositoryTable(
						out,
						yield* step(
							out,
							'Listing enrolled repositories',
							client.call(routes.repositoriesList, {}),
							rows => `${rows.length} ${rows.length === 1 ? 'repository' : 'repositories'}`,
						),
					);
				})
			),
		),
	)
	.command(
		repository('show', 'Show the stored repository inspection and release configuration').action(
			connected((client, { args, out }) =>
				Effect.gen(function*() {
					const look = lookOf(out);
					yield* repositoryView(
						out,
						yield* step(
							out,
							`Reading ${look.pkg(args.repository)}`,
							enrolled(client, args.repository),
							found => `Read ${look.pkg(found.name)} at ${look.sha(found.sha)}`,
						),
					);
				})
			),
		),
	)
	.command(
		repository('inspect', 'Inspect the default branch and enroll the repository in Beepboop').alias('discover').action(
			connected((client, { args, out }) =>
				Effect.gen(function*() {
					const look = lookOf(out);
					yield* repositoryView(
						out,
						yield* step(
							out,
							`Inspecting ${look.pkg(args.repository)} on GitHub`,
							client.call(routes.repositoriesDiscover, { repository: args.repository }),
							found => `Inspected ${look.pkg(found.name)} at ${look.sha(found.sha)}`,
						),
					);
				})
			),
		),
	);
