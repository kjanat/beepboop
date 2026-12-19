import type { Out } from '@kjanat/dreamcli';
import type { Look } from '@/cli/render/look.ts';
import { changes, line, lookOf, notice, publication, registryOf, section, table } from '@/cli/render/look.ts';
import { failsOn } from '@/domain/binary-platforms.ts';
import { choosesVersionLanding } from '@/domain/setup-choices-and-requests.ts';
import type { SetupPlan } from '@/domain/setup-plan.ts';
import { defaultPublishWhen, defaultVersionLanding } from '@/domain/setup-terms.ts';
import {
	actionReleaseNotes,
	defaultPolicyNotes,
	movingRefRisk,
	registryPublishingSteps,
	streamSummary,
} from '@/setup/summary.ts';

type Stream = SetupPlan['choices']['streams'][number];

export function describeStream(out: Out, plan: SetupPlan, stream: Stream, verbose = false) {
	const look = lookOf(out);
	const current = plan.repositoryPolicies?.[stream.name];
	const publishWhen = stream.publishWhen ?? current?.publishWhen ?? defaultPublishWhen;
	const landing = stream.versionLands ?? current?.versionLands ?? defaultVersionLanding;
	const merge = stream.versionPrMerge ?? current?.versionPrMerge ?? 'manual';
	const version = landing === 'via-direct-commit'
		? 'Direct version commit'
		: merge === 'manual'
		? 'Version PR'
		: `Version PR (auto-merge by ${merge})`;
	const defaults = defaultPolicyNotes(stream, publishWhen, landing).filter(note => plan.notes.includes(note));
	const label = (text: string, explicit: boolean) =>
		defaults.length && !explicit ? `${text} ${look.note('(default)')}` : text;
	section(out, `Stream  ${look.pkg(stream.name)}`);
	const modes = [
		...(choosesVersionLanding(stream) ? [label(version, !!stream.versionLands)] : []),
		...(stream.release ? [label(publication[publishWhen], !!stream.publishWhen)] : []),
	];
	for (const mode of modes) line(out, mode);
	table(out, packageRows(plan, stream.packages, stream.mustPublish, look));
	table(out, targetRows(plan, stream, look));
	if (verbose) {
		for (const text of streamSummary(stream, plan)) line(out, text);
		return defaults;
	}
	for (const text of actionReleaseNotes(stream)) notice(out, 'attention', text);
	const { prepare, release } = stream;
	if (prepare) line(out, `Prepare  ${prepare.file}`);
	if (release) line(out, `Release  ${release.file}${release.tagPrefix ? `  →  ${release.tagPrefix}<version>` : ''}`);
	for (const file of new Set(stream.observe?.map(entry => entry.file))) {
		const workflow = plan.workflows.find(entry => entry.file === file);
		const tags = workflow?.events.includes('push') ? workflow.tagPatterns : undefined;
		line(out, `Observe  ${file}  →  ${tags?.length ? tags.join(', ') : 'existing triggers'}`);
		for (const check of plan.publishingChecks ?? []) {
			if (check.file === file && check.status === 'passed') line(out, look.note(`${check.subject}  ${check.message}`));
		}
	}
	for (const operation of stream.operations ?? []) {
		const after = operation.needs.map(name => stream.observe?.find(entry => entry.name === name)?.file ?? name);
		line(
			out,
			`${operation.backfill ? 'Backfill' : 'Publish'}  ${operation.file}${
				after.length ? `  after ${after.join(', ')}` : ''
			}`,
		);
	}
	return defaults;
}

export function describeSetup(out: Out, plan: SetupPlan, verbose: boolean) {
	const look = lookOf(out);
	line(out, `${look.pkg(plan.repository)}  ${look.sha(plan.sourceSha)}`);
	const defaults = new Set(plan.choices.streams.flatMap(stream => describeStream(out, plan, stream, verbose)));
	changes(out, plan.edits, verbose ? 'diff' : 'summary');
	if (plan.blockers.length) {
		section(out, 'Blocked');
		for (const message of plan.blockers) notice(out, 'failed', message);
	}
	const notes = plan.notes.filter(note => verbose || !defaults.has(note));
	if (notes.length) {
		section(out, 'Review');
		for (const message of notes) {
			notice(
				out,
				'attention',
				verbose ? message : message.replace(movingRefRisk, 'Future runs may use different code.'),
			);
		}
	}
	const steps = registryPublishingSteps(plan);
	if (steps.length) {
		section(out, 'Before publishing');
		for (const message of steps) line(out, message);
	}
}

function packageRows(plan: SetupPlan, ids: readonly string[], required: readonly string[], look: Look) {
	return ids.flatMap(id => {
		const pkg = plan.inventory.packages[plan.packageIds.indexOf(id)];
		return pkg
			? [{
				package: look.pkg(pkg.name),
				registry: pkg.manager ? registryOf(pkg.manager) : 'unknown',
				manifest: pkg.manifest,
				release: required.includes(id) ? look.state('published', 'required') : look.state('skipped', 'optional'),
			}]
			: [];
	});
}
function targetRows(plan: SetupPlan, stream: SetupPlan['choices']['streams'][number], look: Look) {
	const release = stream.release?.binaries;
	return (release?.builds ?? []).flatMap(build =>
		release?.targets.map(target => ({
			binary: look.pkg(build.name),
			target,
			build: failsOn(plan.binaryCandidates, build, target)
				? look.state('failed', 'expected to fail')
				: look.state('published', 'builds'),
		})) ?? []
	);
}
