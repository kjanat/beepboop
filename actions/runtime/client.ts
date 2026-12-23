// @bun
import { appendFileSync, closeSync, constants, fstatSync, openSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { currentTimeMillis, mask, warning } from "./shared/workflow-commands-7dc5757a.js";
import { Int, String as String$1, Struct, acquireUseRelease, andThen, decodeUnknownOption, filter, fnUntraced, fromResult, gen, isGreaterThan, isNone, isPattern, mutableStruct, re2, runPromise, scoped, suspend, sync } from "./shared/host-environment-aee49418.js";
import { createHash } from "node:crypto";
import { lockArtifact, preparationTarget } from "./shared/preparation-files-20cd0fd9.js";
import { ActionFailure, artifactRefSchema, attempt, attemptAsync, credentialInputs, exchange, fail, failureOf, isLockfile, modeRoutes, parseMode, requestBody, required, retried, runMain, scopedResponse } from "./shared/main-45670f7f.js";
import { identityToken, post, postJson, readServiceOrigin } from "./shared/session-3ed91ed8.js";
import { decode } from "./shared/schema-result-cd29c663.js";
import { writeOutputTo } from "./shared/github-output-1f70c6ad.js";
// packages/actions/src/preparation-artifacts.ts
function artifactUrl(origin, executionId, path, digest) {
	const url = new URL("/api/workflow/preparation-artifact", origin);
	url.search = new URLSearchParams({
		executionId,
		path,
		digest
	}).toString();
	return url;
}
async function saveInsert(response, target, artifact, signal) {
	if (!response.body) throw new Error("Missing preparation artifact body");
	const fd = openSync(target, "wx", 384);
	let verified = false;
	try {
		const hash = createHash("sha256");
		let size = 0;
		await response.body.pipeTo(new WritableStream({ write(bytes) {
			size += bytes.byteLength;
			if (size > artifact.size) throw new Error("Preparation artifact exceeds declared size");
			hash.update(bytes);
			writeFileSync(fd, bytes);
		} }), { signal });
		if (size !== artifact.size || hash.digest("hex") !== artifact.digest) throw new Error("Preparation artifact size or SHA-256 mismatch");
		verified = true;
	} finally {
		closeSync(fd);
		if (!verified) rmSync(target, { force: true });
	}
}
const downloadInserts = fnUntraced(function* (origin, token, begun, contextFile) {
	const saved = /* @__PURE__ */ new Set();
	for (const { path, splice } of begun.plan?.edits ?? []) {
		const artifact = splice?.artifact;
		if (!artifact || saved.has(artifact.digest)) continue;
		const response = yield* scopedResponse(post(artifactUrl(origin, begun.id, path, artifact.digest), {
			headers: { authorization: `Bearer ${token}` },
			redirect: "error",
			signal: AbortSignal.timeout(3e4)
		}));
		if (!response.ok) return yield* new ActionFailure(yield* failureOf(response));
		yield* attemptAsync((signal) => saveInsert(response, `${contextFile}.${artifact.digest}`, artifact, signal));
		saved.add(artifact.digest);
	}
}, scoped);
const receipt = mutableStruct({ artifact: artifactRefSchema });
const uploadLocks = fnUntraced(function* (origin, token, request, environment) {
	const { executionId, files } = yield* fromResult(decode(modeRoutes.prepared.request, request));
	for (const file of files) {
		if (!("artifact" in file)) continue;
		const { path, artifact } = file;
		if (!isLockfile(path)) return yield* fail(`Cannot upload an unplanned file: ${path}`);
		const workspace = yield* fromResult(required(environment, "GITHUB_WORKSPACE"));
		const target = yield* fromResult(attempt(() => preparationTarget(realpathSync(workspace), path)));
		const url = artifactUrl(origin, executionId, path, artifact.digest);
		const send = acquireUseRelease(suspend(() => fromResult(attempt(() => openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW)))), (fd) => gen(function* () {
			const stat = yield* fromResult(attempt(() => fstatSync(fd)));
			if (!stat.isFile() || stat.size !== artifact.size) return yield* fail(`Lockfile changed: ${path}`);
			if ((yield* fromResult(attempt(() => lockArtifact(fd, stat.size)))).digest !== artifact.digest) return yield* fail(`Lockfile changed: ${path}`);
			return yield* post(url, {
				method: "PUT",
				headers: {
					authorization: `Bearer ${token}`,
					"content-type": "application/octet-stream",
					"content-length": String(artifact.size)
				},
				body: Bun.file(fd),
				redirect: "error",
				signal: AbortSignal.timeout(3e4)
			});
		}), (fd) => sync(() => closeSync(fd)));
		const value = yield* retried(send, true, 3);
		const { artifact: stored } = yield* fromResult(decode(receipt, value));
		if (stored.digest !== artifact.digest || stored.size !== artifact.size) return yield* fail(`Incorrect artifact receipt for ${path}`);
	}
});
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
function writeBegin(begun, body, environment, origin, token) {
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
		yield* downloadInserts(origin, token, begun, contextFile);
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
		const request = credentials?.body ?? (yield* fromResult(requestBody(mode, environment, yield* currentTimeMillis)));
		const body = JSON.stringify(request);
		const token = yield* identityToken(origin, environment);
		if (mode === "prepared") yield* uploadLocks(origin, token, request, environment);
		const send = suspend(() => postJson(origin, modeRoutes[mode].path, token, body));
		switch (mode) {
			case "begin": {
				const begun = yield* exchange(modeRoutes.begin, send);
				return yield* writeBegin(begun.response, begun.body, environment, origin, token);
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