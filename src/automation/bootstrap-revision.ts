import { Effect } from 'effect';
import type { AutomationService } from '@/automation/service.ts';
import { beepboopActionReference } from '@/discovery/domain/workflow-analysis/beepboop-action.ts';
import { beepboopActor } from '@/domain/audit.ts';

/** A moving Actions tag can change after the setup preview without a workflow edit. */
export const bootstrapRevisionSupported = Effect.fn('bootstrapRevisionSupported')(function*(
	service: Pick<AutomationService, 'gateway' | 'store'>,
	repository: string,
	number: number,
	revision = 'v1',
	scope?: { file: string; manager: string },
) {
	// Let GitHub transport failures reach the activation retry queue.
	if (yield* service.gateway.supportsBootstrap(revision)) return true;
	const action = beepboopActionReference('publish', revision);
	const target = scope ? ` for ${scope.manager} in ${scope.file}` : '';
	yield* service.store.audit(
		beepboopActor,
		'grant.review',
		`${repository}#${number} — Temporary access${target} was skipped. ${action} no longer resolves to a supported release. Run setup again with Beepboop Actions v1.17.8 or later.`,
	);
	return false;
});
