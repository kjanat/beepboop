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
	alreadyWaiting = false,
) {
	// An unavailable GitHub ref listing is also temporary. Keep the approved scope pending.
	if (
		yield* service.gateway.supportsBootstrap(revision).pipe(
			Effect.catchIf(error => error.problem.code === 'upstream', () => Effect.succeed(false)),
		)
	) return true;
	if (alreadyWaiting) return false;
	const action = beepboopActionReference('publish', revision);
	const target = scope ? ` for ${scope.manager} in ${scope.file}` : '';
	yield* service.store.audit(
		beepboopActor,
		'grant.review',
		`${repository}#${number} — Temporary access${target} is pending. Beepboop will retry automatically when ${action} resolves to a supported release.`,
	);
	return false;
});
