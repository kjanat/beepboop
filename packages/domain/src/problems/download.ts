import { DomainError } from '@/domain/problems/domain-error.ts';
import { httpLinks } from '@/kernel/text/links.ts';
import { re2 } from '@/kernel/text/re2.ts';

export function retryableTransferStatus(status: number) {
	return status === 408 || status === 425 || status === 429 || status >= 500;
}

export function downloadFailure(error: unknown, { message, problem }: DomainError, token = ''): DomainError {
	const redact = (text: string) => {
		for (const { url, index, lastIndex } of httpLinks(text).reverse()) {
			if (url.username || url.password || url.search || url.hash) {
				text = text.slice(0, index) + url.origin + url.pathname + text.slice(lastIndex);
			}
		}
		return (token ? text.replaceAll(token, '[REDACTED]') : text)
			.replace(re2(/(\bauthorization[ \t]*:[ \t]*)(?:[a-z]+[ \t]+)?[^\s,;]+/gi), '$1[REDACTED]')
			.replace(re2(/(\bcookie[ \t]*:[ \t]*)[^\s;]+(?:;[ \t]*[^\s;=]+=[^\s;]*)*/gi), '$1[REDACTED]')
			.replace(re2(/(\b(?:bearer|basic)[ \t]+)[a-z0-9._~+/-]+=*/gi), '$1[REDACTED]');
	};
	const reasons: string[] = [];
	let cause = error;
	let keepOriginal = true;
	while (cause instanceof Error && reasons.length < 5) {
		const code = 'code' in cause && typeof cause.code === 'string' ? cause.code : undefined;
		const reason = cause.message || cause.name;
		reasons.push(code && !reason.includes(code) ? `${reason} (${code})` : reason);
		// Effect serializes enumerable error properties as well as nested stacks.
		const stack = cause.stack ?? cause.name;
		if (redact(stack) !== stack || Object.keys(cause).some(key => key !== 'code' || code === undefined)) {
			keepOriginal = false;
		}
		cause = cause.cause;
	}
	if (typeof cause === 'string') reasons.push(cause);
	const diagnostic = reasons.join(': ') || message;
	const detail = redact(diagnostic);
	return new DomainError({
		problem,
		message: detail === message ? message : `${message}: ${detail}`,
		detail,
		cause: keepOriginal && cause === undefined && diagnostic === detail ? error : new Error(detail),
	});
}
