import { Predicate } from 'effect';
import { preconditionDiagnostic } from '@/domain/problems/diagnostics.ts';
import { DomainError } from '@/domain/problems/domain-error.ts';
import { re2 } from '@/kernel/text/re2.ts';

const contextFields = [
	'what',
	'path',
	'got',
	'max',
	'expected',
	'actual',
	'status',
	'reason',
	'original',
	'msgId',
	'entry',
];

interface PackCause {
	message: string;
	code?: string;
	cause?: PackCause;
}

export function packFailure(error: unknown, token: string, operation = 'Git preparation'): DomainError {
	const basic = btoa(`x-access-token:${token}`);
	function redact(text: string) {
		if (token) text = text.replaceAll(basic, '[redacted]').replaceAll(token, '[redacted]');
		return text.replace(
			re2(/(?:bearer|basic)\s+\S+|(?:authorization|cookie|secret|token|password)\s*[:=]\s*[^\r\n]+/gi),
			'[redacted]',
		);
	}

	// Copy only scalar diagnostics. The original error may carry request headers,
	// response bodies and a non-enumerable cause that contains the actual failure.
	const seen = new Set<unknown>();
	const reasons: string[] = [];
	function describe(value: unknown): PackCause {
		seen.add(value);
		const fields = Predicate.isObject(value) ? value : undefined;
		const message = redact(String(fields?.message ?? value));
		const code = fields?.code == null ? undefined : redact(String(fields.code));
		reasons.push(code && reasons.length ? `${code}: ${message}` : message);
		const context: Record<string, string | number | null> = {};
		for (const key of contextFields) {
			const field = fields?.[key];
			if (typeof field === 'string') context[key] = redact(field);
			else if (typeof field === 'number' || field === null) context[key] = field;
		}
		const next = fields?.cause;
		const cause = next !== undefined && !seen.has(next) && seen.size < 8 ? describe(next) : undefined;
		return { code, message, ...context, cause };
	}

	const cause = describe(error);
	const code = cause.code ?? 'validation';
	const message = `${operation} (${code}): ${reasons.join(': ')}`;
	const blocked = ['validation', 'cas_conflict', 'push_rejected', 'bad_request', 'limit_exceeded'].includes(code);
	return new DomainError({
		problem: blocked
			? { code: 'precondition', diagnostics: [preconditionDiagnostic(message)] }
			: { code: 'upstream', service: 'github', retryable: true },
		message,
		cause,
	});
}
