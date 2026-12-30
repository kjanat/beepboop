// @bun
import { errorMessage, fromResult, gen, mapError, suspend, tryPromise } from "./host-environment-545115b8.js";
import { ActionFailure, attempt, bearerHeaders, fail, modeRoutes, required, responseJson, retried } from "./main-33381546.js";
import { record } from "./schema-result-5a8a4d5e.js";
import { mask } from "./workflow-commands-b11861dd.js";
// packages/actions/src/session.ts
function post(url, init) {
	return tryPromise({
		try: (signal) => fetch(url, {
			...init,
			signal: init.signal ? AbortSignal.any([signal, init.signal]) : signal
		}),
		catch: (error) => new ActionFailure({
			message: errorMessage(error),
			retryable: true
		})
	});
}
function readServiceOrigin(environment) {
	return gen(function* () {
		const origin = yield* fromResult(attempt(() => new URL(environment.SERVICE_ORIGIN || "https://beepboop.kjanat.dev")));
		if (origin.protocol !== "https:" || origin.pathname !== "/" || origin.search || origin.hash || origin.username || origin.password) return yield* fail("Expected an HTTPS service origin");
		return origin;
	});
}
const serviceOrigin = suspend(() => readServiceOrigin(process.env));
function identityToken(origin, environment) {
	return gen(function* () {
		const requestUrl = yield* fromResult(required(environment, "ACTIONS_ID_TOKEN_REQUEST_URL"));
		const requestToken = yield* fromResult(required(environment, "ACTIONS_ID_TOKEN_REQUEST_TOKEN"));
		const endpoint = yield* fromResult(attempt(() => new URL(requestUrl)));
		endpoint.searchParams.set("audience", origin.origin);
		const identity = yield* post(endpoint, {
			headers: { Authorization: `Bearer ${requestToken}` },
			signal: AbortSignal.timeout(2e4)
		});
		if (!identity.ok) return yield* fail("Could not obtain workflow identity");
		const issued = yield* responseJson(identity).pipe(mapError(() => new ActionFailure({ message: "Could not obtain workflow identity" })));
		const token = (yield* fromResult(record(issued))).value;
		if (typeof token !== "string") return yield* fail("Missing workflow identity");
		yield* mask(token);
		return token;
	});
}
function postJson(origin, path, token, body) {
	return suspend(() => post(new URL(path, origin), {
		method: "POST",
		headers: {
			...bearerHeaders(token),
			...path === modeRoutes["refs-plan"].path ? { Prefer: "return=representation" } : {}
		},
		body,
		signal: AbortSignal.timeout(3e4)
	}));
}
function call(origin, path, body, attempts = 3) {
	return retried(gen(function* () {
		return yield* postJson(origin, path, yield* identityToken(origin, process.env), JSON.stringify(body));
	}), true, attempts);
}
export { call, identityToken, post, postJson, readServiceOrigin, serviceOrigin };

//# sourceMappingURL=session-3aef6306.js.map