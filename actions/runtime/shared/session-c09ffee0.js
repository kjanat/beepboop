// @bun
import { Fr as tryPromise, Xn as gen, Yn as fromResult, ir as mapError, jr as suspend, o as errorMessage } from "./host-environment-cd153f10.js";
import { _ as responseJson, f as required, h as bearerHeaders, n as ActionFailure, p as retried, r as attempt, s as fail } from "./main-6fd5ef42.js";
import { i as record } from "./schema-result-78f62f07.js";
import { t as mask } from "./workflow-commands-c770e10a.js";
// packages/actions/src/session.ts
function post(url, init) {
	return tryPromise({
		try: (signal) => fetch(url, {
			...init,
			redirect: "error",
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
		headers: bearerHeaders(token),
		body,
		signal: AbortSignal.timeout(3e4)
	}));
}
function call(origin, path, body, attempts = 3) {
	return retried(gen(function* () {
		return yield* postJson(origin, path, yield* identityToken(origin, process.env), JSON.stringify(body));
	}), true, attempts);
}
export { serviceOrigin as a, readServiceOrigin as i, identityToken as n, postJson as r, call as t };

//# sourceMappingURL=session-c09ffee0.js.map