// @bun
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { currentTimeMillis, mask, warning } from "./shared/workflow-commands-a4cb9f2a.js";
import { Int, String as String$1, Struct, andThen, decodeUnknownOption, filter, fnUntraced, fromResult, gen, isGreaterThan, isNone, isPattern, re2, runPromise, suspend } from "./shared/host-environment-604b0413.js";
import { attempt, credentialInputs, exchange, fail, modeRoutes, parseMode, requestBody, required, runMain } from "./shared/main-37e65a2b.js";
import { identityToken, postJson, readServiceOrigin } from "./shared/session-d2eb9132.js";
import { writeOutputTo } from "./shared/github-output-e2e6a3bb.js";
re2(/^[a-z0-9-]+$/);
function botIdentityOf(login, id) {
	return {
		login,
		id,
		email: `${id}+${login}@users.noreply.github.com`
	};
}
const claimedIdentity = Struct({
	login: String$1.check(isPattern(/^[a-z0-9-]+\[bot\]$/)),
	id: Int.check(isGreaterThan(0)),
	email: String$1
});
function parseBotIdentity(value) {
	return decodeUnknownOption(claimedIdentity)(value).pipe(filter((claimed) => claimed.email === botIdentityOf(claimed.login, claimed.id).email));
}
// packages/actions/src/client.ts
function outputWriter(environment) {
	return (name, value) => writeOutputTo(environment.GITHUB_OUTPUT, name, value);
}
function writeBegin(begun, body, environment) {
	const writeOutput = outputWriter(environment);
	return gen(function* () {
		yield* writeOutput("publication-url", begun.publicationUrl ?? "");
		yield* writeOutput("publication-urls", JSON.stringify(begun.publicationUrls));
		yield* writeOutput("execution-id", begun.id);
		const annotations = begun.configurationWarningAnnotations ?? begun.configurationWarnings.map((message) => ({
			file: ".github/beepboop.json",
			message
		}));
		for (const { file, message } of annotations) yield* warning(message, file);
		const directory = yield* fromResult(required(environment, "RUNNER_TEMP"));
		const contextFile = join(directory, `execution-context-${crypto.randomUUID()}.json`);
		yield* fromResult(attempt(() => writeFileSync(contextFile, JSON.stringify(body), { mode: 384 })));
		const { id, repositoryId, repository, stream, operation, state, version, sourceSha, updatedAt, draftRelease, upstreamRelease, force } = begun;
		yield* writeOutput("context", JSON.stringify({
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
			contextFile
		}));
		const environmentFile = yield* fromResult(required(environment, "GITHUB_ENV"));
		yield* fromResult(attempt(() => appendFileSync(environmentFile, `BEEPBOOP_EXECUTION_ID=${id}\n`)));
	});
}
const writeCredentials = fnUntraced(function* (values, environment, variables) {
	const writeOutput = outputWriter(environment);
	for (const value of Object.values(values)) {
		yield* mask(value);
		const escaped = JSON.stringify(value).slice(1, -1);
		if (escaped !== value) yield* mask(escaped);
	}
	if (!variables) return yield* writeOutput("values", JSON.stringify(values));
	const auth = {};
	for (const [key, names] of Object.entries(variables)) {
		const token = values[key];
		if (!token) continue;
		for (const name of names) auth[name] = token;
	}
	if (!Object.keys(auth).length) return yield* fail("Beepboop returned no registry token");
	yield* writeOutput("auth", JSON.stringify(auth));
});
function writeTriage(triage, environment) {
	return mask(triage.key).pipe(andThen(outputWriter(environment)("typesafe-api-key", triage.key)));
}
function writeToken(issued, environment) {
	const writeOutput = outputWriter(environment);
	return gen(function* () {
		const bot = parseBotIdentity(issued.bot);
		if (isNone(bot)) return yield* fail("Invalid bot identity response");
		const { login, id, email } = bot.value;
		yield* writeOutput("bot-login", login);
		yield* writeOutput("bot-id", String(id));
		yield* writeOutput("bot-email", email);
		const gitIdentity = JSON.stringify({
			GIT_AUTHOR_NAME: login,
			GIT_AUTHOR_EMAIL: email,
			GIT_COMMITTER_NAME: login,
			GIT_COMMITTER_EMAIL: email
		});
		yield* writeOutput("git-identity", gitIdentity);
		yield* writeOutput("gitId", gitIdentity);
		yield* mask(issued.token);
		yield* writeOutput("token", issued.token);
	});
}
function action(input, environment) {
	return gen(function* () {
		const mode = yield* fromResult(parseMode(input));
		const origin = yield* readServiceOrigin(environment);
		const credentials = mode === "credentials" ? yield* fromResult(credentialInputs(environment)) : void 0;
		const body = JSON.stringify(credentials?.body ?? (yield* fromResult(requestBody(mode, environment, yield* currentTimeMillis))));
		const token = yield* identityToken(origin, environment);
		const send = suspend(() => postJson(origin, modeRoutes[mode].path, token, body));
		switch (mode) {
			case "begin": {
				const begun = yield* exchange(modeRoutes.begin, send);
				return yield* writeBegin(begun.response, begun.body, environment);
			}
			case "credentials": return yield* writeCredentials((yield* exchange(modeRoutes.credentials, send)).response, environment, credentials?.variables);
			case "triage": return yield* writeTriage((yield* exchange(modeRoutes.triage, send)).response, environment);
			case "token": return yield* writeToken((yield* exchange(modeRoutes.token, send)).response, environment);
			default: {
				const answered = yield* exchange(modeRoutes[mode], send);
				return yield* outputWriter(environment)("result", JSON.stringify(answered.body));
			}
		}
	});
}
function run(input, environment) {
	return runPromise(action(input, environment));
}
if (import.meta.main) await runMain(action(process.argv[2], process.env));
export { run };

//# sourceMappingURL=client.ts.map