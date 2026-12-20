import { Data, Effect } from 'effect';

export class ResponseReadError extends Data.TaggedError('ResponseReadError')<{ readonly cause: unknown }> {}
export class BodyTooLarge extends Data.TaggedError('BodyTooLarge')<{
	readonly maxBytes: number;
	readonly receivedBytes: number;
}> {}
const readFailure = (cause: unknown) => new ResponseReadError({ cause });

type Body = Pick<Response, 'body'>;

export function cancelStream(cancel: () => Promise<unknown>): Effect.Effect<void> {
	return Effect.tryPromise(cancel).pipe(Effect.interruptible, Effect.timeout('1 second'), Effect.ignore);
}

export function scopedResponse<E, R>(request: Effect.Effect<Response, E, R>) {
	return Effect.acquireRelease(
		request,
		response => {
			const body = response.body;
			return body ? cancelStream(() => body.cancel()) : Effect.void;
		},
		{ interruptible: true },
	);
}

function readBody<A>(
	response: Body,
	read: (reader: ReadableStreamDefaultReader<Uint8Array> | undefined) => Effect.Effect<A, ResponseReadError>,
): Effect.Effect<A, ResponseReadError> {
	return Effect.acquireUseRelease(
		Effect.try({ try: () => response.body?.getReader(), catch: readFailure }),
		read,
		reader =>
			reader
				? cancelStream(() => reader.cancel()).pipe(Effect.ensuring(Effect.sync(() => reader.releaseLock())))
				: Effect.void,
	);
}

export function responseText(
	response: Body,
	options: { readonly maxBytes?: number } = {},
): Effect.Effect<string, ResponseReadError> {
	return readBody(response, reader => Effect.gen(function*() {
		if (!reader) return '';
		const decoder = new TextDecoder();
		let text = '';
		let remaining = options.maxBytes ?? Infinity;
		for (;;) {
			if (remaining <= 0) return text + decoder.decode();
			const chunk = yield* Effect.tryPromise({ try: () => reader.read(), catch: readFailure });
			if (chunk.done) return text + decoder.decode();
			const bytes = remaining < chunk.value.byteLength ? chunk.value.subarray(0, remaining) : chunk.value;
			remaining -= bytes.byteLength;
			text += decoder.decode(bytes, { stream: true });
		}
	}));
}

function readChunks(response: Body, limit: number) {
	return readBody(response, reader => Effect.gen(function*() {
		const chunks: Uint8Array[] = [];
		let size = 0;
		while (reader && size < limit) {
			const chunk = yield* Effect.tryPromise({ try: () => reader.read(), catch: readFailure });
			if (chunk.done) break;
			chunks.push(chunk.value);
			size += chunk.value.byteLength;
		}
		return { chunks, size };
	}));
}

function joinChunks(chunks: Uint8Array[], size: number) {
	const bytes = new Uint8Array(size);
	let offset = 0;
	for (const chunk of chunks) {
		bytes.set(chunk.subarray(0, size - offset), offset);
		offset += chunk.byteLength;
	}
	return bytes;
}

export function responseBytes(
	response: Body,
	options: { readonly maxBytes?: number } = {},
): Effect.Effect<Uint8Array<ArrayBuffer>, ResponseReadError> {
	const limit = options.maxBytes ?? Infinity;
	return readChunks(response, limit).pipe(Effect.map(({ chunks, size }) => joinChunks(chunks, Math.min(size, limit))));
}

export function boundedBytes(
	body: Body,
	maxBytes: number,
): Effect.Effect<Uint8Array<ArrayBuffer>, ResponseReadError | BodyTooLarge> {
	return readChunks(body, maxBytes + 1).pipe(
		Effect.filterOrFail(
			({ size }) => size <= maxBytes,
			({ size }) => new BodyTooLarge({ maxBytes, receivedBytes: size }),
		),
		Effect.map(({ chunks, size }) => joinChunks(chunks, size)),
	);
}

export function responseJson(response: Body): Effect.Effect<unknown, ResponseReadError> {
	return responseText(response).pipe(
		Effect.flatMap(text => Effect.try({ try: (): unknown => JSON.parse(text), catch: readFailure })),
	);
}
