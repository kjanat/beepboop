import type { Out } from '@kjanat/dreamcli';
import { Result } from 'effect';
import type { Look, State } from '@/cli/render/look.ts';
import { githubUrl, registryOf, section, table } from '@/cli/render/look.ts';
import { buildState, publicationLookState } from '@/cli/render/states.ts';
import type { BinaryProgress, ExecutionProgress, ExecutionView } from '@/contract/views.ts';
import {
	identityPackageName,
	matchesPublication,
	parseIdentityUpgradingLegacyTypes,
} from '@/domain/package-identity.ts';

export function workflowLink(
	look: Look,
	execution: Pick<ExecutionView, 'workflowFile' | 'sourceSha'>,
	repository: string,
): string {
	const file = execution.workflowFile;
	if (!file) return 'the release workflow';
	return look.link(githubUrl(repository, 'blob', execution.sourceSha, '.github', 'workflows', file), file);
}

export function runLink(look: Look, execution: ExecutionView): string | undefined {
	if (execution.runId !== undefined) {
		const url = execution.runUrl ?? githubUrl(execution.repository, 'actions', 'runs', String(execution.runId));
		return look.link(url, String(execution.runId));
	}
	return execution.runUrl && look.link(execution.runUrl);
}

export function jobProgress(
	look: Look,
	execution: ExecutionView,
	progress: ExecutionProgress | undefined,
): string | undefined {
	const jobs = progress?.runId === execution.runId ? progress?.jobs ?? [] : [];
	const active = jobs.filter(job => job.state === 'running');
	const current = active.length ? active : jobs.filter(job => job.state === 'waiting');
	if (!current.length) return undefined;
	const labels = current.map(job => {
		const url = job.id === undefined || !execution.runUrl ? undefined : `${execution.runUrl}/job/${job.id}`;
		const name = url ? look.link(url, job.name) : job.name;
		const step = job.step && (url ? look.link(`${url}#step:${job.step.number}:1`, job.step.name) : job.step.name);
		return step ? `${name} | ${step}` : name;
	});
	return `${active.length ? 'Running' : 'Waiting for'} ${labels.join(', ')}`;
}

type PackageProgress = ExecutionProgress['packages'][number];

const packageStates = [
	['claimed', 'Publishing'],
	['uploaded', 'Waiting for registry confirmation'],
	['rate-limited', 'Waiting for registry rate limit'],
	['planned', 'Queued'],
	['failed-retryable', 'Needs retry'],
	['failed-permanent', 'Failed'],
] as const;

function packageProgress(look: Look, execution: ExecutionView, ledger: PackageProgress[]): string[] {
	const display = (row: Pick<PackageProgress, 'name' | 'version' | 'manager' | 'url'>) => {
		const label = `${row.name} ${row.version} (${registryOf(row.manager)})`;
		return row.url ? look.link(row.url, label) : label;
	};
	const parts: string[] = [];
	if (ledger.length) {
		const published = ledger.filter(row => row.state === 'published' || row.state === 'reused');
		parts.push(`Published ${published.length}/${ledger.length}`, published.map(display).join(', '));
		for (const [state, label] of packageStates) {
			const rows = ledger.filter(row => row.state === state);
			if (rows.length) parts.push(`${label} ${rows.map(display).join(', ')}`);
		}
		return parts;
	}

	// Workflows that report outcomes directly may have no package ledger.
	const reports = execution.publications.filter(row => row.manager !== 'workflow' && row.manager !== 'github-release');
	const published = reports.filter(row => row.outcome === 'succeeded');
	const expected = (execution.requiredPackageIds ?? []).flatMap(id => {
		const parsed = parseIdentityUpgradingLegacyTypes(id);
		return Result.isSuccess(parsed) ? [{ id, name: identityPackageName(parsed.success) }] : [];
	});
	if (!reports.length && !expected.length) return [];
	const pending = expected.filter(pkg => !published.some(row => matchesPublication(pkg.id, row)));
	const total = expected.length ? `/${published.length + pending.length}` : '';
	parts.push(`Published ${published.length}${total}`, published.map(display).join(', '));
	if (pending.length) parts.push(`Awaiting publication reports for ${pending.map(pkg => pkg.name).join(', ')}`);
	return parts;
}

export function binaryStatus({ legs, assets }: BinaryProgress): string[] {
	const parts: string[] = [];
	if (legs.length) {
		const completed = legs.filter(leg => buildState(leg) !== 'waiting');
		const failed = completed.filter(leg => buildState(leg) === 'failed');
		const running = legs.filter(leg => leg.state === 'running');
		parts.push(`Builds ${completed.length}/${legs.length}`);
		if (failed.length) parts.push(`${failed.length} failed`);
		if (running.length) parts.push(running.map(leg => leg.job).join(', '));
	}
	if (assets.length) {
		const uploaded = assets.filter(asset => asset.uploaded);
		parts.push(`Assets uploaded ${uploaded.length}/${assets.length}`);
		if (uploaded.length) parts.push(uploaded.map(asset => asset.name).join(', '));
	}
	return parts;
}

export function liveStatus(
	look: Look,
	execution: ExecutionView,
	sha: string,
	progress: ExecutionProgress | undefined,
	binaries: BinaryProgress,
) {
	const run = runLink(look, execution);
	const parts: string[] = [];
	const job = jobProgress(look, execution, progress);
	if (run && (job || execution.reason || execution.state === 'verifying')) parts.push(`Run ${run}`);
	if (job) parts.push(job);
	else if (execution.reason) parts.push(execution.reason, sha);
	else if (execution.state === 'verifying') parts.push(`Beepboop is verifying publication from ${sha}`);
	else if (run) parts.push(`Waiting for updates from workflow run ${run}`);
	else parts.push(`Waiting for ${workflowLink(look, execution, execution.repository)} on ${sha}`);
	return [...parts, ...packageProgress(look, execution, progress?.packages ?? []), ...binaryStatus(binaries)]
		.filter(Boolean).join(' | ');
}

function publicationRows(look: Look, execution: ExecutionView) {
	return execution.publications.map(publication => {
		const state = publicationLookState(publication.outcome);
		return {
			package: look.pkg(publication.name),
			registry: registryOf(publication.manager),
			version: publication.url ? look.link(publication.url, publication.version) : look.version(publication.version),
			state: `${look.mark(state)} ${look.state(state, publication.outcome)}`,
		};
	});
}

function binaryRows(look: Look, binaries: BinaryProgress) {
	return binaries.legs.map(leg => {
		const kind = leg.kind ?? leg.state;
		const built = buildState(leg);
		const asset = binaries.assets.find(entry => entry.build === leg.build && entry.target === leg.target);
		const upload: State = asset?.uploaded ? 'published' : 'waiting';
		return {
			binary: look.pkg(leg.build),
			target: leg.target,
			build: `${look.mark(built)} ${look.state(built, kind)}`,
			asset: asset?.name ?? '',
			upload: `${look.mark(upload)} ${look.state(upload, asset?.uploaded ? 'uploaded' : 'waiting')}`,
		};
	});
}

export function releaseReport(out: Out, look: Look, execution: ExecutionView, binaries: BinaryProgress) {
	if (execution.publications.length) {
		section(out, 'Publications');
		table(out, publicationRows(look, execution));
	}
	if (binaries.legs.length) {
		section(out, 'Binaries');
		table(out, binaryRows(look, binaries));
	}
}
