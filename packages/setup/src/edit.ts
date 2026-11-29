import { Schema } from 'effect';
import { setupChoicesInputCodec } from '@/domain/setup-choices-and-requests.ts';
import { decodeSync, mutableStruct } from '@/kernel/schema/structs.ts';
import type { SetupEdit } from '@/setup/types.ts';

const storedSetupEditSchema = mutableStruct({
	repositoryId: Schema.Finite,
	number: Schema.Finite,
	head: Schema.String,
	body: Schema.String,
	choices: setupChoicesInputCodec,
	due: Schema.Finite,
});

export function decodeSetupEditV1(value: unknown): SetupEdit {
	const { choices, ...edit } = decodeSync(storedSetupEditSchema, value);
	return { ...edit, choices: choices.choices };
}
