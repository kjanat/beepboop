import type { Out } from '@kjanat/dreamcli';
import { Effect, Schema } from 'effect';
import { streamSchema } from '@/cli/commands/release/review.ts';
import { notificationPackageUrl } from '@/cli/package-reference.ts';
import type { Look } from '@/cli/render/look.ts';
import { changes, line, lookOf, notice, registryOf, section, table } from '@/cli/render/look.ts';
import { emit } from '@/cli/render/output.ts';
import { executionLookState, inventoryState } from '@/cli/render/states.ts';
import type { CredentialsView, ExecutionState, ExecutionView, PlanReview } from '@/contract/views.ts';
import { managerNames } from '@/domain/catalog.ts';
import type { RegistryGrantTarget, WorkflowGrantTarget } from '@/domain/credential-grants.ts';
import type { CredentialPolicy } from '@/domain/credential-policy.ts';
import { credentialExpired } from '@/domain/credential-policy.ts';
import { registryStateNames } from '@/domain/destinations.ts';
import type { NotificationsView } from '@/domain/notification-request-and-view-schemas.ts';
import { startsFrom } from '@/domain/release-start.ts';
import { stopNotice } from '@/domain/release-stop.ts';
import type { RepositoryView } from '@/domain/repository-release-view.ts';
import { defaultVersionLanding } from '@/domain/setup-terms.ts';
import { streamEntries, streamNameSchema } from '@/domain/stream-name.ts';
import type { Decoded } from '@/kernel/schema/structs.ts';
import { looseStruct, mutableArray, mutableRecord, safeDecode } from '@/kernel/schema/structs.ts';

function executionState(look: Look, state: ExecutionState): string {
	const kind = executionLookState(state);
	return `${look.mark(kind)} ${look.state(kind, state)}`;
}

function rows<T>(out: Out, value: T, render: (look: Look) => Record<string, string>[], empty: string) {
	if (out.jsonMode) return emit(out, value);
	return Effect.sync(() => {
		const rendered = render(lookOf(out));
		if (rendered.length) table(out, rendered);
		else line(out, lookOf(out).note(empty));
	});
}

function repositoryWarnings(repository: RepositoryView): string[] {
	return (repository.findings ?? []).flatMap(finding => finding.severity === 'warning' ? [finding.message] : []);
}

export function repositoryTable(out: Out, repositories: readonly RepositoryView[]) {
	return rows(out, repositories, look =>
		repositories.map(row => ({
			repository: look.pkg(row.name),
			branch: row.defaultBranch,
			commit: look.sha(row.sha),
			streams: Object.keys(row.configuration?.streams ?? {}).join(', '),
			problems: row.diagnostics.length
				? look.state('failed', row.diagnostics.join('; '))
				: repositoryWarnings(row).length
				? look.state('attention', repositoryWarnings(row).join('; '))
				: look.state('published', 'none'),
		})), 'No repositories are enrolled.');
}

const shownPackage = looseStruct({
	name: Schema.String,
	manager: Schema.Literals(managerNames),
	version: Schema.optional(Schema.String),
	manifest: Schema.String,
	publicationStatus: Schema.optional(Schema.Literals(registryStateNames)),
	published: Schema.optional(Schema.String),
});
const shownRepository = looseStruct({
	inventory: Schema.optional(looseStruct({ packages: mutableArray(shownPackage) })),
	configuration: Schema.optional(looseStruct({ streams: mutableRecord(streamNameSchema, streamSchema) })),
});

function startWorkflow(stream: Decoded<typeof streamSchema>): string | undefined {
	const start = startsFrom(stream.startFrom, 'action');
	return start?.via === 'action' ? start.workflow : undefined;
}

export function repositoryView(out: Out, repository: RepositoryView) {
	if (out.jsonMode) return emit(out, repository);
	return Effect.sync(() => {
		const look = lookOf(out);
		const detail = safeDecode(shownRepository, repository);
		line(
			out,
			look.heading(`${look.pkg(repository.name)} on ${repository.defaultBranch} at ${look.sha(repository.sha)}`),
		);
		const streams = streamEntries(detail.success ? detail.data.configuration?.streams ?? {} : {});
		if (streams.length) {
			section(out, 'Release streams');
			table(
				out,
				streams.map(([name, stream]) => ({
					stream: name,
					'start workflow': startWorkflow(stream) ?? look.note('none'),
					'version lands': stream.prepare.versionLands ?? defaultVersionLanding,
					'publish when': stream.release.publishWhen,
				})),
			);
			for (const [name] of streams) {
				const summary = repository.releases[name]?.summary;
				if (summary) line(out, summary);
			}
		} else line(out, look.note('No release streams are configured.'));
		const packages = detail.success ? detail.data.inventory?.packages ?? [] : [];
		if (packages.length) {
			section(out, 'Packages');
			table(
				out,
				packages.map(pkg => {
					const state = inventoryState(pkg.publicationStatus);
					return {
						package: look.pkg(pkg.name),
						registry: registryOf(pkg.manager),
						version: look.version(pkg.version ?? 'unknown'),
						published: pkg.published ? look.version(pkg.published) : look.note('none'),
						status: `${look.mark(state)} ${look.state(state, pkg.publicationStatus ?? 'unchecked')}`,
					};
				}),
			);
		}
		for (const problem of repository.diagnostics) notice(out, 'failed', problem);
		for (const warning of repositoryWarnings(repository)) notice(out, 'attention', warning);
	});
}

export function executionTable(out: Out, executions: readonly ExecutionView[], json: unknown = executions) {
	return rows(out, json, look =>
		executions.map(row => ({
			id: look.id(row.id),
			repository: look.pkg(row.repository),
			stream: row.stream,
			operation: row.operation,
			version: row.version ? look.version(row.version) : '',
			commit: look.sha(row.sourceSha),
			state: executionState(look, row.state),
		})), 'No executions yet.');
}

const reasoned = looseStruct({ reason: Schema.optional(Schema.String) });

export function executionView(out: Out, execution: ExecutionView) {
	if (out.jsonMode) return emit(out, execution);
	return Effect.sync(() => {
		const look = lookOf(out);
		line(
			out,
			`${executionState(look, execution.state)} ${look.id(execution.id)} ${
				look.pkg(execution.repository)
			} / ${execution.stream} ${execution.operation}${
				execution.version ? ` ${look.version(execution.version)}` : ''
			} at ${look.sha(execution.sourceSha)}`,
		);
		if (execution.stopProgress) line(out, look.note(stopNotice(execution.stopProgress)));
		const reason = safeDecode(reasoned, execution);
		if (reason.success && reason.data.reason) {
			line(out, look.state(executionLookState(execution.state), reason.data.reason));
		}
	});
}

export function workflowGrantUse(target: WorkflowGrantTarget | RegistryGrantTarget) {
	const { workflow, ref, environment } = target;
	const use: string[] = [];
	if ('registry' in target) {
		const { registry, bootstrapOnly } = target;
		const resource = registry.scope
			? `scope ${registry.scope}`
			: registry.organization
			? `organization ${registry.organization}`
			: `package ${registry.package}`;
		use.push(`${registryOf(registry.ecosystem)} ${registry.access} ${resource}`);
		if (bootstrapOnly) use.push(`${bootstrapOnly.stream}/${bootstrapOnly.operation} first publication only`);
	} else if (target.secretName) use.push(`GitHub secret ${target.secretName}`);
	if (workflow) use.push(workflow);
	if (!use.length) use.push('all workflows');
	if (ref) use.push(ref);
	if (environment) use.push(`environment ${environment}`);
	return use.join(', ');
}

function policyColumns(policy?: CredentialPolicy): Record<string, string> {
	if (!policy) return { expires: '', policy: '' };
	const packages = [...policy.packages ?? [], ...policy.scopes ?? []];
	const permissions = [
		policy.ecosystem && registryOf(policy.ecosystem),
		(policy.packageAccess || packages.length)
		&& `packages ${policy.packageAccess ?? 'none'} ${packages.join(', ')}`.trim(),
		(policy.organizationAccess || policy.organizations?.length)
		&& `organizations ${policy.organizationAccess ?? 'none'} ${policy.organizations?.join(', ') ?? ''}`.trim(),
		policy.allowedIpRanges?.length && `IP ${policy.allowedIpRanges.join(', ')}`,
		policy.description,
	];
	return {
		expires: policy.expiresAt === undefined ? '' : new Date(policy.expiresAt).toISOString(),
		policy: permissions.filter(Boolean).join(' | '),
	};
}

export function credentialTables(out: Out, view: CredentialsView, names: ReadonlyMap<number, string>) {
	if (out.jsonMode) return emit(out, view);
	return Effect.sync(() => {
		const look = lookOf(out);
		if (!view.credentials.length) line(out, look.note('No credentials are stored.'));
		else {
			const showPolicy = view.credentials.some(row => row.policy);
			const now = Date.now();
			table(
				out,
				view.credentials.map(row => ({
					credential: look.pkg(row.alias),
					version: look.version(String(row.version)),
					state: !row.active
						? look.state('skipped', 'replaced')
						: credentialExpired(row.policy, now)
						? look.state('attention', 'expired')
						: `${look.mark('published')} ${look.state('published', 'active')}`,
					stored: new Date(row.createdAt).toISOString(),
					...(showPolicy ? policyColumns(row.policy) : {}),
				})),
			);
		}
		if (view.grants.length) {
			section(out, 'Grants');
			table(
				out,
				view.grants.map(row => {
					const grant = { grant: look.id(row.id), credential: look.pkg(row.alias) };
					if ('ownerId' in row) {
						return { ...grant, repository: row.repository, use: workflowGrantUse(row), delivery: row.delivery };
					}
					const bootstrap = row.delivery === 'runtime' ? row.bootstrap : undefined;
					return {
						...grant,
						repository: names.get(row.repositoryId) ?? String(row.repositoryId),
						use: bootstrap ? `${bootstrap.stream}/${row.operation}` : row.operation,
						delivery: bootstrap ? `runtime (${registryOf(bootstrap.manager)} first publication)` : row.delivery,
					};
				}),
			);
		}
		if (view.registryGrants.length) {
			section(out, 'Registry grants');
			table(
				out,
				view.registryGrants.map(row => ({
					grant: look.id(row.id),
					repository: row.repository,
					permission: workflowGrantUse(row),
				})),
			);
		}
	});
}

export function notificationTable(out: Out, view: NotificationsView) {
	return rows(out, view, look =>
		view.destinations.map(destination => ({
			id: look.id(destination.id),
			name: look.heading(destination.name),
			type: destination.kind,
			credential: destination.credential,
			'new packages': destination.subscribeNew ? 'yes' : 'no',
			enabled: destination.enabled
				? `${look.mark('published')} ${look.state('published', 'yes')}`
				: `${look.mark('skipped')} ${look.state('skipped', 'no')}`,
			packages: view.subscriptions.filter(row => row.destinationId === destination.id)
				.map(row => look.pkg(notificationPackageUrl(row))).join(', '),
		})), 'No notification destinations yet.');
}

export function planView(
	out: Out,
	reviewed: PlanReview,
	prepare: (sourceSha: string, planId: string) => string,
	verbose: boolean,
) {
	if (out.jsonMode) return emit(out, reviewed);
	return Effect.sync(() => {
		const look = lookOf(out);
		line(
			out,
			look.heading(
				`${reviewed.version ? `Version ${look.version(reviewed.version)}` : 'Release set'} from ${
					look.sha(reviewed.sourceSha)
				}`,
			),
		);
		if (reviewed.groups?.length) {
			section(out, 'Release groups');
			table(
				out,
				reviewed.groups.map(group => ({
					group: group.id,
					version: look.version(group.version),
					packages: group.packages.map(id => look.pkg(id)).join(', '),
				})),
			);
		}
		changes(out, reviewed.edits, verbose ? 'diff' : 'summary');
		if (reviewed.requiresPreparation) line(out, look.note('The preparation workflow writes the version changes.'));
		for (const note of reviewed.diagnostics ?? []) notice(out, 'attention', note);
		section(out, 'Prepare with');
		out.log(prepare(reviewed.sourceSha, reviewed.planId));
	});
}
