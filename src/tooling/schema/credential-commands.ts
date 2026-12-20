import { generateSchema } from '@kjanat/dreamcli/json-schema';
import { Effect } from 'effect';
import { attemptPromise, readText, refuse } from '@/tooling/runtime.ts';

export const credentialCommandsPath = new URL('../../../packages/setup/src/credential-commands.json', import.meta.url)
	.pathname;

export const renderedCredentialCommands = Effect.gen(function*() {
	const { app } = yield* attemptPromise(() => import('@/cli/main.ts'));
	const { name, commands } = generateSchema(app.schema);
	const namespace = commands?.find(command => command.name === 'credentials');
	const set = namespace?.commands?.find(command => command.name === 'set');
	const grant = namespace?.commands?.find(command => command.name === 'grant');
	if (!namespace || !set || !grant) return yield* refuse('The CLI is missing its credential set or grant command');
	const command = (definition: typeof set | typeof grant) => ({
		name: definition.name,
		args: definition.args?.map(argument => argument.name) ?? [],
		flags: Object.fromEntries(Object.keys(definition.flags ?? {}).map(name => [name, `--${name}`])),
	});
	return `${
		JSON.stringify(
			{ name, namespace: namespace.name, commands: { set: command(set), grant: command(grant) } },
			null,
			'\t',
		)
	}\n`;
});

export const assertCredentialCommandsCurrent = Effect.gen(function*() {
	if ((yield* readText(credentialCommandsPath)) !== (yield* renderedCredentialCommands)) {
		return yield* refuse('The setup CLI commands are stale; run schema:generate');
	}
});
