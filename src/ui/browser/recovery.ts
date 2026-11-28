import type { Effect } from 'effect';
import type { RecoveryAction } from '@/contract/views';
import { recoveryActions } from '@/contract/views';
import type { Refused } from '@/ui/browser/dom.ts';
import { oneOf } from '@/ui/browser/dom.ts';

export function recoveryAction(value: string | undefined): Effect.Effect<RecoveryAction, Refused> {
	return oneOf(recoveryActions, value, 'Choose a recovery action.');
}
