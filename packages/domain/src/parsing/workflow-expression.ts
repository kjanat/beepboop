import { data, Lexer, Parser } from '@actions/expressions';
import type { Expr } from '@actions/expressions/ast';
import { ContextAccess, FunctionCall, Grouping, IndexAccess, Literal, Logical } from '@actions/expressions/ast';
import { TokenType } from '@actions/expressions/lexer';
import { Result } from 'effect';

function ungroup(expr: Expr): Expr {
	while (expr instanceof Grouping) expr = expr.group;
	return expr;
}

function access(expr: Expr) {
	const keys: string[] = [];
	while (expr instanceof IndexAccess) {
		const key = ungroup(expr.index);
		if (!(key instanceof Literal && key.literal instanceof data.StringData)) return;
		keys.unshift(key.literal.value);
		expr = ungroup(expr.expr);
	}
	return { base: expr, keys };
}

function expression(value: unknown) {
	if (typeof value !== 'string') return;
	const text = value.trim();
	if (!text.startsWith('${{') || !text.endsWith('}}')) return;
	const parsed = Result.try(() =>
		new Parser(new Lexer(text.slice(3, -2)).lex().tokens, ['steps', 'needs'], []).parse()
	);
	if (Result.isFailure(parsed)) return;
	return ungroup(parsed.success);
}

function output(expr: Expr, context: 'steps' | 'needs') {
	const path = access(expr);
	if (!(path?.base instanceof ContextAccess) || path.base.name.lexeme.toLowerCase() !== context) return;
	const [id, property, name] = path.keys;
	if (path.keys.length === 3 && id && property === 'outputs' && name) return { id, name };
}

function fromJsonArgument(expr: Expr) {
	if (expr instanceof FunctionCall && expr.functionName.lexeme.toLowerCase() === 'fromjson' && expr.args[0]) {
		return ungroup(expr.args[0]);
	}
}

export function tokenStep(value: unknown) {
	const expr = expression(value);
	const ref = expr && output(expr, 'steps');
	if (ref?.name === 'token') return ref.id;
}

export function identityStep(value: unknown) {
	const expr = expression(value);
	const input = expr && fromJsonArgument(expr);
	if (!input) return;
	const candidates = input instanceof Logical ? input.args.slice(0, -1) : [input];
	if (input instanceof Logical) {
		const fallback = input.args.at(-1);
		if (input.operator.type !== TokenType.OR || !fallback) return;
		const literal = ungroup(fallback);
		if (!(literal instanceof Literal && literal.literal instanceof data.StringData && literal.literal.value === '{}')) {
			return;
		}
	}
	// Older generated steps may fall back from git-identity to gitId on the same token step.
	let step: string | undefined;
	for (const candidate of candidates) {
		const ref = output(ungroup(candidate), 'steps');
		if (!ref || !['gitid', 'git-identity'].includes(ref.name.toLowerCase()) || (step && ref.id !== step)) return;
		step = ref.id;
	}
	return step;
}

export function checkoutSource(value: unknown) {
	const expr = expression(value);
	if (!expr) return;
	const ref = output(expr, 'needs');
	if (ref) return { job: ref.id, output: ref.name };
	const path = access(expr);
	if (path?.keys.length !== 1 || path.keys[0] !== 'sourceSha') return;
	const input = fromJsonArgument(path.base);
	const context = input && output(input, 'steps');
	if (context?.name === 'context') return { step: context.id };
}

export function checksOutSource(value: unknown, step: unknown): boolean {
	return typeof step === 'string' && checkoutSource(value)?.step === step;
}
