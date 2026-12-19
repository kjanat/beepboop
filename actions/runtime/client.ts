// @bun
import { appendFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { a as currentTimeMillis, r as warning, t as mask } from "./shared/workflow-commands-c770e10a.js";
import { Ba as isNone, La as filter, N as re2, Sr as runPromise, X as String$1, Xn as gen, Yn as fromResult, Z as Struct, ct as decodeUnknownOption, ft as isGreaterThan, jr as suspend, vn as andThen, vt as isPattern, z as Int } from "./shared/host-environment-cd153f10.js";
import { a as exchange, c as modeRoutes, d as requestBody, f as required, l as parseMode, r as attempt, s as fail, t as runMain } from "./shared/main-80a1ea83.js";
import { i as readServiceOrigin, n as identityToken, r as postJson } from "./shared/session-c52ccb33.js";
import { r as writeOutputTo } from "./shared/github-output-c24c4998.js";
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
function writeCredentials(values, environment) {
	const writeOutput = outputWriter(environment);
	return gen(function* () {
		for (const [alias, value] of Object.entries(values)) {
			yield* mask(value);
			yield* writeOutput(alias, value);
		}
		yield* writeOutput("values", JSON.stringify(values));
	});
}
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
		const token = yield* identityToken(origin, environment);
		const body = JSON.stringify(yield* fromResult(requestBody(mode, environment, yield* currentTimeMillis)));
		const send = suspend(() => postJson(origin, modeRoutes[mode].path, token, body));
		switch (mode) {
			case "begin": {
				const begun = yield* exchange(modeRoutes.begin, send);
				return yield* writeBegin(begun.response, begun.body, environment);
			}
			case "credentials": return yield* writeCredentials((yield* exchange(modeRoutes.credentials, send)).response, environment);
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