import { Effect } from 'effect';
import { registryAliases } from '@/domain/credential-grants.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import { checkUnpublishedPackage, unpublishedPackage } from '@/publication/registries/trusted-publisher.ts';
import type { SetupDocument } from '@/setup/document.ts';
import type { PublishingAccess } from '@/setup/publishing.ts';
import { generatedPublishers, registryTokens } from '@/setup/summary.ts';

export const bootstrapOffers = Effect.fnUntraced(function*(
	plan: Pick<SetupPlan, 'choices' | 'edits' | 'inventory' | 'packageIds' | 'releasePublications'>,
	access: PublishingAccess,
	approved?: NonNullable<SetupDocument['approvedBootstrap']>,
) {
	const offers: NonNullable<SetupPlan['bootstrapOffers']> = [];
	for (const stream of plan.choices.streams) {
		for (const { workflow, packages } of generatedPublishers(stream, plan)) {
			for (const manager of ['npm', 'cargo'] as const) {
				if (registryTokens(workflow.credentials, manager).length) continue;
				const selection = stream.bootstrap?.find(entry =>
					entry.manager === manager && entry.operation === workflow.name
				);
				const scope = approved?.find(entry =>
					entry.stream === stream.name && entry.file === workflow.file && entry.manager === manager
					&& entry.operation === workflow.name && entry.alias === selection?.alias
				);
				const candidates = packages.filter(pkg =>
					pkg.manager === manager
					&& (!approved || scope?.packages.some(entry => entry.name === pkg.name && entry.id === pkg.id))
				);
				if (!candidates.length) continue;
				const check = approved ? checkUnpublishedPackage : unpublishedPackage;
				const missing = yield* Effect.filter(candidates, pkg => check(manager, pkg.name, access.request), {
					concurrency: ioConcurrency,
				});
				if (!missing.length) continue;
				const alias = selection?.alias ?? registryAliases[manager];
				const stored = access.credentialStored ? yield* access.credentialStored(alias) : false;
				offers.push({
					stream: stream.name,
					operation: workflow.name,
					file: workflow.file,
					manager,
					alias,
					packages: missing.map(pkg => pkg.name),
					packageIds: missing.map(pkg => pkg.id),
					stored,
				});
			}
		}
	}
	return offers;
});
