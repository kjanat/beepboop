// The published client requires an HTTPS origin. Give only this test subprocess
// a loopback transport while preserving the original request body and abort signal.
const send = globalThis.fetch;
globalThis.fetch = Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
	const url = new URL(input instanceof Request ? input.url : input);
	if (url.hostname !== '127.0.0.1' || url.origin !== process.env.SERVICE_ORIGIN) {
		throw new Error('The archived action may only call its test server');
	}
	url.protocol = 'http:';
	return send(url, init);
}, { preconnect: send.preconnect });
