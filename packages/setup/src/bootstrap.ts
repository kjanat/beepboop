import { Effect } from 'effect';
import { registryAliases } from '@/domain/credential-grants.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import { checkUnpublishedPackage, unpublishedPackage } from '@/publication/registries/trusted-publisher.ts';
import type { PublishingAccess } from '@/setup/publishing.ts';
import { generatedPublishers, registryTokens } from '@/setup/summary.ts';

export const bootstrapOffers = Effect.fnUntraced(function*(
	plan: Pick<SetupPlan, 'choices' | 'edits' | 'inventory' | 'packageIds' | 'releasePublications'>,
	access: PublishingAccess,
	mode: 'preview' | 'activate' = 'preview',
) {
	const offers: NonNullable<SetupPlan['bootstrapOffers']> = [];
	for (const stream of plan.choices.streams) {
		for (const { workflow, packages } of generatedPublishers(stream, plan)) {
			for (const manager of ['npm', 'cargo'] as const) {
				if (registryTokens(workflow.credentials, manager).length) continue;
				if (
					mode === 'activate'
					&& !stream.bootstrap?.some(entry => entry.manager === manager && entry.operation === workflow.name)
				) continue;
				const names = packages.flatMap(pkg => pkg?.manager === manager ? [pkg.name] : []);
				if (!names.length) continue;
				const check = mode === 'activate' ? checkUnpublishedPackage : unpublishedPackage;
				const missing = yield* Effect.filter(names, name => check(manager, name, access.request), {
					concurrency: ioConcurrency,
				});
				if (!missing.length) continue;
				const alias =
					stream.bootstrap?.find(entry => entry.operation === workflow.name && entry.manager === manager)?.alias
						?? registryAliases[manager];
				const stored = access.credentialStored ? yield* access.credentialStored(alias) : false;
				offers.push({
					stream: stream.name,
					operation: workflow.name,
					file: workflow.file,
					manager,
					alias,
					packages: missing,
					stored,
				});
			}
		}
	}
	return offers;
});
