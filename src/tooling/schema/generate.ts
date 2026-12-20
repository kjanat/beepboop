import { Effect } from 'effect';
import { attemptPromise, checkArguments, main } from '@/tooling/runtime.ts';
import {
	assertCredentialCommandsCurrent,
	credentialCommandsPath,
	renderedCredentialCommands,
} from '@/tooling/schema/credential-commands.ts';
import {
	assertCurrent,
	assertTargetsCurrent,
	renderedConfigurationSchema,
	renderedTargetsSchema,
	schemaPath,
	targetsSchemaPath,
} from '@/tooling/schema/render.ts';

await main(Effect.gen(function*() {
	const { values: { check } } = yield* checkArguments(false);
	if (check) {
		yield* assertCurrent(schemaPath);
		yield* assertTargetsCurrent;
		return yield* assertCredentialCommandsCurrent;
	}
	const schema = yield* renderedConfigurationSchema;
	yield* attemptPromise(() => Bun.write(schemaPath, schema));
	const targets = yield* renderedTargetsSchema;
	yield* attemptPromise(() => Bun.write(targetsSchemaPath, targets));
	const credentialCommands = yield* renderedCredentialCommands;
	yield* attemptPromise(() => Bun.write(credentialCommandsPath, credentialCommands));
}));
