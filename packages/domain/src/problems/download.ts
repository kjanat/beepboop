import { DomainError } from '@/domain/problems/domain-error.ts';
import { re2 } from '@/kernel/text/re2.ts';

export function retryableTransferStatus(status: number) {
	return status === 408 || status === 425 || status === 429 || status >= 500;
}

export function downloadFailure(error: unknown, { message, problem }: DomainError, token = ''): DomainError {
	const redact = (text: string) =>
		(token ? text.replaceAll(token, '[REDACTED]') : text)
			.replace(re2(/https?:\/\/\S+|\?\S+/gi), '[REDACTED]');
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
