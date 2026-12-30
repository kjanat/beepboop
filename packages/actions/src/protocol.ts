import { spawnSync } from 'node:child_process';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Data, Effect, Result, Schedule, Schema } from 'effect';
import type { AnyRoute } from '@/contract/routes.ts';
import { routes } from '@/contract/routes.ts';
import { validDistributionArtifact, validDistributionPath } from '@/domain/distribution-validation.ts';
import { gitFileModeOf } from '@/domain/git-file-modes.ts';
import { array, decode, record, text } from '@/domain/parsing/schema-result.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { publisherAuth, registryVariables } from '@/domain/publisher-auth.ts';
import type { TokenPurpose } from '@/domain/workflow-token-purposes.ts';
import { tokenPurposes } from '@/domain/workflow-token-purposes.ts';
import { attemptWith, awaitWith, errorMessage, failWith, rejectWith } from '@/kernel/errors/refusal.ts';
import { responseJson } from '@/kernel/http/body.ts';
import { parseRetryAfter } from '@/kernel/http/http-date.ts';
import { isJson } from '@/kernel/http/json-requests.ts';
import { retryTransient } from '@/kernel/http/retry.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { looseStruct, safeDecode } from '@/kernel/schema/structs.ts';
import { re2 } from '@/kernel/text/re2.ts';

export const modes = [
	'start',
	'begin',
	'prepared',
	'report',
	'credentials',
	'triage',
	'refs-plan',
	'publish-release',
	'token',
] as const;
export type Mode = (typeof modes)[number];

export const modeRoutes = {
	start: routes.workflowStart,
	begin: routes.workflowBegin,
	prepared: routes.workflowPrepared,
	report: routes.workflowReport,
	credentials: routes.workflowCredentials,
	triage: routes.workflowTriage,
	'refs-plan': routes.workflowRefsPlan,
	'publish-release': routes.workflowPublishRelease,
	token: routes.workflowToken,
} as const satisfies Record<Mode, AnyRoute>;

export class ActionFailure extends Data.TaggedError('ActionFailure')<{
	readonly message: string;
	readonly retryable?: boolean;
	readonly waitingForRelease?: true;
}> {}
export type Invalid = ActionFailure | DomainError;

function actionFailure(message: string): ActionFailure {
	return new ActionFailure({ message });
}

export const fail = failWith(actionFailure);
export const refuse = rejectWith(actionFailure);
export const attempt = attemptWith(actionFailure);
export const attemptAsync = awaitWith(actionFailure);

export function parseMode(value: string | undefined): Result.Result<Mode, ActionFailure> {
	const mode = modes.find(candidate => candidate === value);
	return mode ? Result.succeed(mode) : refuse('Unknown Beepboop action mode');
}

export type Environment = Readonly<Record<string, string | undefined>>;

export function executionIdFrom(environment: Environment): string | undefined {
	return environment.EXECUTION_ID || environment.BEEPBOOP_EXECUTION_ID || undefined;
}

export function required(environment: Environment, name: string): Result.Result<string, ActionFailure> {
	const value = environment[name];
	return value ? Result.succeed(value) : refuse(`${name} is required`);
}

function json(source: string): Result.Result<unknown, ActionFailure> {
	return attempt((): unknown => JSON.parse(source));
}

const permissionInput = re2(/^permission-([a-z]+(?:-[a-z]+)*)$/);
export const defaultTokenPermissions: Readonly<Record<string, 'read' | 'write'>> = {
	contents: 'write',
	pull_requests: 'write',
};

function tokenPurpose(value: string): Result.Result<TokenPurpose, ActionFailure> {
	const purpose = tokenPurposes.find(candidate => candidate === value);
	return purpose ? Result.succeed(purpose) : refuse(`Unknown token purpose ${value}`);
}

function permissionInputs(environment: Environment): Result.Result<Record<string, unknown>, Invalid> {
	return Result.gen(function*() {
		const inputs = yield* record(yield* json(environment.INPUTS || '{}'));
		const separate: [string, unknown][] = [];
		for (const [input, level] of Object.entries(inputs)) {
			if (!level || !(input.startsWith('permission-') || input.startsWith('permission_'))) continue;
			const name = permissionInput.exec(input)?.[1];
			if (!name) return yield* refuse(`Invalid Action input ${input}. Use hyphens, as in permission-pull-requests`);
			separate.push([name.replaceAll('-', '_'), level]);
		}
		if (separate.length && environment.PERMISSIONS) {
			return yield* refuse('Set either permissions or the permission-* inputs');
		}
		if (separate.length) return Object.fromEntries(separate);
		if (environment.PERMISSIONS) {
			const permissions = yield* record(yield* json(environment.PERMISSIONS));
			if (Object.hasOwn(permissions, 'pull-requests')) {
				return yield* refuse('Use the GitHub App permission pull_requests in permissions JSON');
			}
			return permissions;
		}
		const { TOKEN_REPOSITORY, GITHUB_REPOSITORY } = environment;
		return TOKEN_REPOSITORY && TOKEN_REPOSITORY.toLowerCase() !== GITHUB_REPOSITORY?.toLowerCase()
			? { contents: 'read' }
			: defaultTokenPermissions;
	});
}

function publication(value: unknown, now: number): Result.Result<unknown, Invalid> {
	return Result.gen(function*() {
		const entry = yield* record(value);
		if (entry.outcome !== 'rate-limited') return value;
		const field = yield* text(entry.retryAfter);
		const retryAfter = parseRetryAfter(field, now)
			?? (re2(/^\d+$/).test(field.trim()) ? Number.NaN : Date.parse(field));
		if (Number.isNaN(retryAfter)) return yield* refuse('A rate-limited publication needs a Retry-After value');
		return { ...entry, retryAfter: new Date(retryAfter).toISOString() };
	});
}

export function credentialInputs(environment: Environment) {
	return Result.gen(function*() {
		const publisher = publisherAuth(environment.PUBLISHER);
		if (environment.PUBLISHER && !publisher) return yield* refuse('Unsupported publisher');
		const variables: Record<string, readonly string[]> = {};
		if (environment.REGISTRY) {
			if (environment.ALIASES || environment.EXECUTION_ID || environment.PURL) {
				return yield* refuse('Use registry without aliases, an execution ID or a purl');
			}
			const registry = yield* json(environment.REGISTRY);
			const body = yield* decode(modeRoutes.credentials.request, { aliases: [], registry });
			if (!body.registry) return yield* refuse('Missing registry request');
			const { ecosystem } = body.registry;
			if (publisher && publisher.ecosystem !== ecosystem) {
				return yield* refuse(`Unsupported publisher for ${ecosystem}`);
			}
			variables.token = publisher?.variables ?? registryVariables[ecosystem];
			return { body, variables };
		}
		const executionId = executionIdFrom(environment);
		if (!environment.ALIASES) {
			const body = {
				aliases: [],
				auth: true,
				...(executionId ? { executionId } : {}),
				...(publisher ? { ecosystem: publisher.ecosystem } : {}),
			};
			if (publisher?.ecosystem !== 'cargo') variables.npm = publisher?.variables ?? registryVariables.npm;
			if (publisher?.ecosystem !== 'npm') variables.cargo = registryVariables.cargo;
			return { body, variables };
		}
		if (publisher) return yield* refuse('Use aliases without a publisher');
		const body = yield* decode(modeRoutes.credentials.request, {
			executionId,
			aliases: yield* json(environment.ALIASES),
		});
		return { body, variables: undefined };
	});
}

export function requestBody(mode: Mode, environment: Environment, now: number): Result.Result<unknown, Invalid> {
	const executionId = executionIdFrom(environment);
	return Result.gen(function*() {
		switch (mode) {
			case 'start':
				return {
					stream: yield* required(environment, 'STREAM'),
					version: yield* required(environment, 'VERSION'),
				};
			case 'begin':
				return executionId
					? { executionId }
					: {
						stream: environment.STREAM,
						...(environment.OPERATION ? { operation: environment.OPERATION } : {}),
						...(environment.VERSION ? { version: environment.VERSION } : {}),
					};
			case 'prepared': {
				const path = yield* required(environment, 'PREPARED_FILE');
				return yield* json(yield* attempt(() => readFileSync(path, 'utf8')));
			}
			case 'report': {
				const publications = yield* array(yield* json(environment.PUBLICATIONS || '[]'));
				return {
					executionId,
					publications: yield* Result.all(publications.map(entry => publication(entry, now))),
					artifacts: yield* array(yield* json(environment.ARTIFACTS || '[]')),
				};
			}
			case 'credentials':
				return (yield* credentialInputs(environment)).body;
			case 'triage':
				return {};
			case 'refs-plan': {
				const paths = yield* Result.all((yield* array(yield* json(environment.DISTRIBUTION_PATHS || '[]'))).map(text));
				if (environment.DISTRIBUTION_ARTIFACT_ID || environment.DISTRIBUTION_ARTIFACT_DIGEST) {
					if (paths.length) return yield* refuse('Use either distribution paths or an artifact');
					const id = Number(yield* required(environment, 'DISTRIBUTION_ARTIFACT_ID'));
					const digest = yield* required(environment, 'DISTRIBUTION_ARTIFACT_DIGEST');
					if (!validDistributionArtifact(id, digest)) {
						return yield* refuse('Invalid distribution artifact ID or SHA-256 digest');
					}
					return { executionId, artifact: { id, digest } };
				}
				if (paths.length === 0) return { executionId };
				const root = yield* required(environment, 'GITHUB_WORKSPACE');
				const files = yield* Result.all(paths.map(path => Result.gen(function*() {
					if (!validDistributionPath(path)) return yield* refuse('Invalid distribution path');
					const parts = path.split('/');
					for (let index = 1; index < parts.length; index++) {
						const directory = yield* attempt(() => lstatSync(join(root, ...parts.slice(0, index))));
						if (!directory.isDirectory()) return yield* refuse('Distribution directories must not be symlinks');
					}
					const status = yield* attempt(() => lstatSync(join(root, path)));
					if (!status.isFile()) return yield* refuse('Distribution paths must be regular files');
					const listed = spawnSync('git', ['ls-tree', '--name-only', 'HEAD', '--', path], {
						cwd: root,
						encoding: 'utf8',
					});
					if (listed.status !== 0) return yield* refuse('Could not read the reviewed source tree');
					let before = '';
					if (listed.stdout.trim()) {
						const original = spawnSync('git', ['show', `HEAD:${path}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
						if (original.status !== 0) return yield* refuse('Could not read the reviewed distribution file');
						before = original.stdout.toString('base64');
					}
					return {
						path,
						before,
						encoding: 'base64',
						mode: gitFileModeOf(status.mode),
						after: yield* attempt(() => readFileSync(join(root, path)).toString('base64')),
					};
				})));
				return { executionId, files };
			}
			case 'publish-release':
				return { executionId };
			case 'token':
				return {
					permissions: yield* permissionInputs(environment),
					...(environment.TOKEN_REPOSITORY ? { repository: environment.TOKEN_REPOSITORY } : {}),
					...(environment.TOKEN_PURPOSE ? { purpose: yield* tokenPurpose(environment.TOKEN_PURPOSE) } : {}),
					includeBotIdentity: true,
					...(executionId ? { executionId } : {}),
				};
		}
	});
}

export interface Failure {
	message: string;
	retryable: boolean;
	waitingForRelease?: true;
}

const failureEnvelope = looseStruct({
	error: Schema.optional(Schema.String),
	problem: Schema.optional(
		looseStruct({ code: Schema.optional(Schema.String), reason: Schema.optional(Schema.Unknown) }),
	),
});

export function failureOf(response: Response): Effect.Effect<Failure> {
	const prefix = `Beepboop request failed: HTTP ${response.status}`;
	if (!isJson(response)) return Effect.succeed({ message: prefix, retryable: false });
	return responseJson(response).pipe(
		Effect.orElseSucceed(() => undefined),
		Effect.map((body): Failure => {
			const envelope = safeDecode(failureEnvelope, body);
			if (!envelope.success) return { message: prefix, retryable: false };
			const { error } = envelope.data;
			const code = envelope.data.problem?.code;
			return {
				message: `${prefix}${code ? ` ${code}` : ''}${error ? `: ${error}` : ''}`,
				retryable: code === 'upstream',
				...(code === 'upstream' && envelope.data.problem?.reason === 'release-workflow-running'
					? { waitingForRelease: true }
					: {}),
			};
		}),
	);
}

export function retried<E>(
	send: Effect.Effect<Response, E>,
	idempotent: boolean,
	attempts: number,
): Effect.Effect<unknown, E | ActionFailure> {
	const once: Effect.Effect<unknown, E | ActionFailure> = Effect.gen(function*() {
		const response = yield* send;
		if (response.ok) {
			if (!isJson(response)) return yield* fail(`Beepboop answered HTTP ${response.status} without JSON`);
			return yield* responseJson(response).pipe(Effect.mapError(({ cause }) =>
				cause instanceof SyntaxError
					? actionFailure(`Beepboop answered HTTP ${response.status} with invalid JSON`)
					: new ActionFailure({ message: errorMessage(cause), retryable: true })
			));
		}
		const failure = yield* failureOf(response);
		return yield* new ActionFailure(failure);
	});
	return once.pipe(
		retryTransient({
			attempts,
			delay: 1000,
			while: (error: E | ActionFailure) =>
				idempotent && error instanceof ActionFailure && error.retryable === true && !error.waitingForRelease,
		}),
	);
}

export interface Exchanged<R extends AnyRoute> {
	readonly response: Decoded<R['response']>;
	readonly body: unknown;
}

export function exchange<R extends AnyRoute, E>(
	route: R,
	send: Effect.Effect<Response, E>,
	attempts = 3,
): Effect.Effect<Exchanged<R>, E | Invalid> {
	const request = retried(send, route.idempotent, attempts);
	const response = route.path === modeRoutes.begin.path
		? request.pipe(
			Effect.retry({
				schedule: Schedule.spaced('5 seconds').pipe(Schedule.upTo({ times: 24, duration: '2 minutes' })),
				while: (error: E | ActionFailure) => error instanceof ActionFailure && error.waitingForRelease === true,
			}),
			Effect.mapError(error =>
				error instanceof ActionFailure && error.waitingForRelease
					? actionFailure('The release workflow is still running after two minutes. Re-run this job once it finishes.')
					: error
			),
		)
		: request;
	return response.pipe(
		Effect.flatMap(body =>
			Effect.fromResult(decode(route.response, body)).pipe(Effect.map(response => ({ response, body })))
		),
	);
}
