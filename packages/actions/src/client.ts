import { appendFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Clock, Effect, Option } from 'effect';
import type { Environment, Invalid } from '@/actions/protocol.ts';
import {
	attempt,
	credentialInputs,
	exchange,
	fail,
	modeRoutes,
	parseMode,
	requestBody,
	required,
} from '@/actions/protocol.ts';
import { identityToken, postJson, readServiceOrigin } from '@/actions/session.ts';
import type { ResponseOf, Routes } from '@/contract/routes.ts';
import { configurationPath } from '@/domain/configuration/path.ts';
import { parseBotIdentity } from '@/github/bot-identity.ts';
import type { OutputFailure } from '@/host/github-output.ts';
import { writeOutputTo } from '@/host/github-output.ts';
import { runMain } from '@/host/main.ts';
import { mask, runWarning, warning } from '@/host/workflow-commands.ts';

function outputWriter(environment: Environment) {
	return (name: string, value: string) => writeOutputTo(environment.GITHUB_OUTPUT, name, value);
}

function writeBegin(
	begun: Extract<ResponseOf<Routes['workflowBegin']>, { id: string }>,
	body: unknown,
	environment: Environment,
) {
	const writeOutput = outputWriter(environment);
	return Effect.gen(function*() {
		yield* writeOutput('publication-url', begun.publicationUrl ?? '');
		yield* writeOutput('publication-urls', JSON.stringify(begun.publicationUrls));
		yield* writeOutput('execution-id', begun.id);
		const annotations = begun.configurationWarningAnnotations
			?? begun.configurationWarnings.map(message => ({ file: configurationPath, message }));
		for (const { file, message } of annotations) yield* warning(message, file);
		const directory = yield* Effect.fromResult(required(environment, 'RUNNER_TEMP'));
		const contextFile = join(directory, `execution-context-${crypto.randomUUID()}.json`);
		yield* Effect.fromResult(attempt(() => writeFileSync(contextFile, JSON.stringify(body), { mode: 0o600 })));
		const {
			id,
			repositoryId,
			repository,
			stream,
			operation,
			state,
			version,
			sourceSha,
			updatedAt,
			draftRelease,
			upstreamRelease,
			force,
		} = begun;
		yield* writeOutput(
			'context',
			JSON.stringify({
				id,
				repositoryId,
				repository,
				stream,
				operation,
				state,
				version,
				sourceSha,
				updatedAt,
				draftRelease,
				upstreamRelease,
				force,
				contextFile,
			}),
		);
		const environmentFile = yield* Effect.fromResult(required(environment, 'GITHUB_ENV'));
		yield* Effect.fromResult(attempt(() => appendFileSync(environmentFile, `BEEPBOOP_EXECUTION_ID=${id}\n`)));
	});
}

const writeCredentials = Effect.fnUntraced(function*(
	values: ResponseOf<Routes['workflowCredentials']>,
	environment: Environment,
	variables?: Readonly<Record<string, readonly string[]>>,
) {
	const writeOutput = outputWriter(environment);
	for (const value of Object.values(values)) {
		yield* mask(value);
		const escaped = JSON.stringify(value).slice(1, -1);
		if (escaped !== value) yield* mask(escaped);
	}
	if (!variables) return yield* writeOutput('values', JSON.stringify(values));
	const auth: Record<string, string> = {};
	for (const [key, names] of Object.entries(variables)) {
		const token = values[key];
		if (!token) continue;
		for (const name of names) auth[name] = token;
	}
	if (!Object.keys(auth).length) return yield* fail('Beepboop returned no registry token');
	yield* writeOutput('auth', JSON.stringify(auth));
});

function writeTriage(triage: ResponseOf<Routes['workflowTriage']>, environment: Environment) {
	return mask(triage.key).pipe(Effect.andThen(outputWriter(environment)('typesafe-api-key', triage.key)));
}

function writeToken(issued: ResponseOf<Routes['workflowToken']>, environment: Environment) {
	const writeOutput = outputWriter(environment);
	return Effect.gen(function*() {
		const bot = parseBotIdentity(issued.bot);
		if (Option.isNone(bot)) return yield* fail('Invalid bot identity response');
		const { login, id, email } = bot.value;
		yield* writeOutput('bot-login', login);
		yield* writeOutput('bot-id', String(id));
		yield* writeOutput('bot-email', email);
		const gitIdentity = JSON.stringify({
			GIT_AUTHOR_NAME: login,
			GIT_AUTHOR_EMAIL: email,
			GIT_COMMITTER_NAME: login,
			GIT_COMMITTER_EMAIL: email,
		});
		yield* writeOutput('git-identity', gitIdentity);
		yield* writeOutput('gitId', gitIdentity);
		yield* mask(issued.token);
		yield* writeOutput('token', issued.token);
	});
}

function action(input: string | undefined, environment: Environment): Effect.Effect<void, Invalid | OutputFailure> {
	return Effect.gen(function*() {
		const mode = yield* Effect.fromResult(parseMode(input));
		const origin = yield* readServiceOrigin(environment);
		const credentials = mode === 'credentials' ? yield* Effect.fromResult(credentialInputs(environment)) : undefined;
		const body = JSON.stringify(
			credentials?.body
				?? (yield* Effect.fromResult(requestBody(mode, environment, yield* Clock.currentTimeMillis))),
		);
		const token = yield* identityToken(origin, environment);
		const send = Effect.suspend(() => postJson(origin, modeRoutes[mode].path, token, body));
		switch (mode) {
			case 'begin': {
				const begun = yield* exchange(modeRoutes.begin, send);
				if ('kind' in begun.response) {
					yield* runWarning(
						`Beepboop is continuing this release with changelog preparation ${begun.response.changelogPreparationId}. This run was superseded.`,
					);
					return yield* Effect.interrupt;
				}
				return yield* writeBegin(begun.response, begun.body, environment);
			}
			case 'credentials':
				return yield* writeCredentials(
					(yield* exchange(modeRoutes.credentials, send)).response,
					environment,
					credentials?.variables,
				);
			case 'triage':
				return yield* writeTriage((yield* exchange(modeRoutes.triage, send)).response, environment);
			case 'token':
				return yield* writeToken((yield* exchange(modeRoutes.token, send)).response, environment);
			default: {
				const answered = yield* exchange(modeRoutes[mode], send);
				return yield* outputWriter(environment)('result', JSON.stringify(answered.body));
			}
		}
	});
}

export function run(input: string | undefined, environment: Environment): Promise<void> {
	return Effect.runPromise(action(input, environment));
}

if (import.meta.main) await runMain(action(process.argv[2], process.env));
