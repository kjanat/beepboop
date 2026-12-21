import { Effect, Schema } from 'effect';
import type { CliSession as StoredCliSession } from '@/auth/adapters/d1/cli-sessions.ts';
import type { Automation, AutomationBindings, AutomationService } from '@/automation/service.ts';
import { withAutomation } from '@/automation/service.ts';
import type { ActiveCredential } from '@/credentials/adapters/d1/credentials.ts';
import type { SecretDelivery } from '@/credentials/adapters/d1/secret-deliveries.ts';
import type { UnreadableRepository } from '@/discovery/adapters/d1/repositories.ts';
import { executionIdentifier } from '@/domain/execution-id.ts';
import type { RepositoryRecord } from '@/domain/inventory.ts';
import { textSchema } from '@/domain/parsing/schema-result.ts';
import { recover } from '@/domain/problems/classify.ts';
import type { Readable } from '@/domain/problems/decoding.ts';
import { readableValues } from '@/domain/problems/decoding.ts';
import type { DomainError } from '@/domain/problems/domain-error.ts';
import { streamNameSchema } from '@/domain/stream-name.ts';
import { ioConcurrency } from '@/kernel/http/retry.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { mutableStruct, numberFromInput, safeDecode } from '@/kernel/schema/structs.ts';
import { watchedPackages } from '@/notifications/package-watch.ts';
import type { Section } from '@/server/sections.ts';
import { platformParents } from '@/server/views/publications.ts';

export type Measure = <A, E, R>(step: string, work: Effect.Effect<A, E, R>) => Effect.Effect<A, E, R>;
const unmeasured: Measure = (_, work) => work;

export interface LoaderContext {
	env: AutomationBindings;
	actor: string;
	query: Readonly<Record<string, string>>;
	measure?: Measure;
}

const repositoryNameQuery = mutableStruct({ repository: Schema.optional(textSchema) });
const prepareQuery = mutableStruct({
	repository: Schema.optional(
		numberFromInput.check(Schema.isInt()).check(Schema.isGreaterThan(0)).check(
			Schema.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER),
		),
	),
	stream: Schema.optional(streamNameSchema),
});
type RepositoryNameQuery = Decoded<typeof repositoryNameQuery>;
type PrepareQuery = Decoded<typeof prepareQuery>;

function parsedRepositoryNameQuery(query: LoaderContext['query']): RepositoryNameQuery {
	const parsed = safeDecode(repositoryNameQuery, query);
	return parsed.success ? parsed.data : {};
}
function parsedPrepareQuery(query: LoaderContext['query']): PrepareQuery {
	const parsed = safeDecode(prepareQuery, query);
	return parsed.success ? parsed.data : {};
}

export type Panel<T> = { kind: 'loaded'; value: T } | { kind: 'failed'; message?: string };

export function panel<T, R>(name: string, work: Effect.Effect<T, DomainError, R>): Effect.Effect<Panel<T>, never, R> {
	return work.pipe(
		Effect.map((value): Panel<T> => ({ kind: 'loaded', value })),
		recover(error =>
			Effect.sync((): Panel<T> => {
				console.error('dashboard panel failed', name, error);
				return { kind: 'failed' };
			})
		),
	);
}

export type SecretSummary = ActiveCredential;
export type DeliverySummary = SecretDelivery;
export type CliSession = StoredCliSession;

interface Rows<T, U> {
	readable: T[];
	unreadable: U[];
}
function split<T, U extends { kind: 'unreadable' }>(rows: (Readable<T> | U)[]): Rows<T, U> {
	return {
		readable: readableValues(rows),
		unreadable: rows.flatMap(row => row.kind === 'unreadable' ? [row] : []),
	};
}

function repositories(
	service: AutomationService,
): Effect.Effect<Rows<RepositoryRecord, UnreadableRepository>, DomainError> {
	return service.store.repositories.read().pipe(Effect.map(split));
}
function runsWithCompletions(
	service: AutomationService,
	repositoryId?: number,
	linkedId?: string,
	measure = unmeasured,
) {
	return Effect.gen(function*() {
		const page = yield* measure('executions', service.store.readExecutions(repositoryId, linkedId));
		const rows = split(page);
		const [completed, replacements] = yield* Effect.all([
			measure('completion-evidence', service.store.completionEvidence(rows.readable)),
			measure('attempt-evidence', service.store.attemptEvidence(page)),
		], concurrent);
		return [{ ...rows, ...(replacements.length ? { replacements } : {}) }, completed] as const;
	});
}
const concurrent = { concurrency: ioConcurrency } as const;

export const loaders = {
	overview: (_context) => withAutomation(service => {
		return Effect.all([repositories(service), runsWithCompletions(service)], concurrent).pipe(
			Effect.map(([repositoryRows, [executionRows, completed]]) => ({
				section: 'overview' as const,
				completed,
				repositories: repositoryRows,
				executions: executionRows,
			})),
		);
	}),
	repositories: ({ query }) => withAutomation(service => {
		return Effect.all([
			repositories(service),
			service.store.setupPullRequestUrls(),
			panel('credential-aliases', service.credentials.active().pipe(Effect.map(rows => rows.map(row => row.alias)))),
			panel('winget-latest', service.winget().latestByRepository()),
		], concurrent).pipe(
			Effect.map(([repositoryRows, setupPullRequestUrls, aliases, latestWinGet]) => ({
				section: 'repositories' as const,
				repositories: repositoryRows,
				selectedRepositoryName: parsedRepositoryNameQuery(query).repository,
				setupPullRequestUrls,
				credentialAliases: aliases.kind === 'loaded' ? aliases.value : [],
				latestWinGet,
			})),
		);
	}),
	packages: (_context) =>
		withAutomation(service => Effect.gen(function*() {
			const notifications = service.notifications();
			const [repositoryRows, destinations, subscriptions] = yield* Effect.all([
				repositories(service),
				notifications.destinations(),
				notifications.subscriptions(),
			], concurrent);
			return {
				section: 'packages' as const,
				packages: yield* watchedPackages(service.watchedPackages(), repositoryRows.readable),
				destinations,
				subscriptions,
			};
		})),
	notifications: ({ actor }) => withAutomation(service => {
		const notifications = service.notifications();
		return Effect.all([
			service.authentication.authenticators.list(actor),
			service.credentials.active(),
			notifications.destinations(),
			notifications.subscriptions(),
			notifications.recent(),
		], concurrent).pipe(
			Effect.map(([keys, secretRows, destinations, subscriptions, deliveries]) => ({
				section: 'notifications' as const,
				keys,
				secrets: secretRows,
				destinations,
				subscriptions,
				notifications: deliveries,
			})),
		);
	}),
	releases: ({ query }) => withAutomation(service => {
		return Effect.all([repositories(service), service.store.succeededExecutions()], concurrent).pipe(
			Effect.map(([repositoryRows, succeeded]) => ({
				section: 'releases' as const,
				repositories: repositoryRows.readable,
				executions: succeeded,
				selectedRepositoryId: parsedPrepareQuery(query).repository,
				selectedStreamName: parsedPrepareQuery(query).stream,
			})),
		);
	}),
	executions: ({ query, measure = unmeasured }) => withAutomation(service => Effect.clockWith(clock => {
		const { repository } = parsedRepositoryNameQuery(query);
		const linked = safeDecode(executionIdentifier, query.execution);
		return measure('repositories', repositories(service)).pipe(
			Effect.flatMap(repositoryRows => {
				const selected = repositoryRows.readable.find(entry => entry.name === repository);
				return runsWithCompletions(service, selected?.id, linked.success ? linked.data : undefined, measure).pipe(
					Effect.map(([executionRows, completed]) => ({
						section: 'executions' as const,
						completed,
						now: clock.currentTimeMillisUnsafe(),
						executions: executionRows,
						repositories: repositoryRows.readable.map(entry => entry.name).sort(),
						inventory: repositoryRows.readable,
						platformParents: new Map(
							repositoryRows.readable.map(entry => [entry.id, platformParents(entry.inventory.packages)]),
						),
						tagDispatch: new Map(repositoryRows.readable.map(entry => [
							entry.id,
							new Set(
								entry.inventory.workflows.filter(workflow => workflow.taggedRecovery).map(workflow => workflow.file),
							),
						])),
						selected: selected?.name,
					})),
				);
			}),
		);
	})),
	winget: (_context) => withAutomation(service => {
		return Effect.all([repositories(service), panel('winget-submissions', service.winget().list())], concurrent).pipe(
			Effect.map(([repositoryRows, submissions]) => ({
				section: 'winget' as const,
				repositories: repositoryRows.readable,
				submissions,
				ready: service.winget().setup(),
			})),
		);
	}),
	secrets: ({ actor }) => withAutomation(service => {
		return Effect.all([
			service.authentication.authenticators.list(actor),
			service.credentials.active(),
			service.grants.all(),
			service.grants.listRegistry(),
			service.secretDeliveries.list(),
			repositories(service),
		], concurrent).pipe(
			Effect.map(([keys, secretRows, grantRows, registryGrants, deliveryRows, repositoryRows]) => ({
				section: 'secrets' as const,
				keys,
				secrets: secretRows,
				grants: grantRows,
				registryGrants,
				deliveries: deliveryRows,
				repositories: repositoryRows.readable,
			})),
		);
	}),
	activity: (_context) =>
		withAutomation(service =>
			service.store.activity().pipe(
				Effect.map(activity => ({ section: 'activity' as const, activity })),
			)
		),
	security: ({ actor }) => withAutomation(service => {
		return Effect.all(
			[service.authentication.authenticators.list(actor), service.authentication.cliSessions.list()],
			concurrent,
		).pipe(
			Effect.map(([keys, sessions]) => ({ section: 'security' as const, keys, cliSessions: sessions })),
		);
	}),
} satisfies { [S in Section]: (context: LoaderContext) => Effect.Effect<{ section: S }, DomainError, Automation> };

export type SectionView = Effect.Success<ReturnType<(typeof loaders)[Section]>>;
export type ViewOf<S extends Section> = Extract<SectionView, { section: S }>;

export function load(section: Section, context: LoaderContext): Effect.Effect<SectionView, DomainError, Automation> {
	return loaders[section](context);
}
