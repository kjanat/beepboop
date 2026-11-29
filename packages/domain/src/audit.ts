export const systemComponents = ['beepboop', 'winget'] as const;
export type SystemComponent = (typeof systemComponents)[number];
export type Actor =
	| { kind: 'admin'; subject: string }
	| { kind: 'run'; runId: number; repositoryId?: never; attempt?: never }
	| { kind: 'run'; runId: number; repositoryId: number; attempt: number }
	| { kind: 'system'; component: SystemComponent }
	| { kind: 'setup'; execution: string }
	| { kind: 'setup-publishing' }
	| { kind: 'merge'; login: string }
	| { kind: 'notification'; destination: string }
	| { kind: 'action-start'; repository: string; runId: number };

export const auditActions = [
	'admin.reindex',
	'authenticator.remove',
	'cli.revoke',
	'cli.revoke-all',
	'credential.grant',
	'credential.replace',
	'credential.reveal',
	'execution.cancel',
	'execution.quarantined',
	'execution.reconcile',
	'execution.redispatch',
	'execution.retry',
	'grant.revoke',
	'hooks.prepare',
	'inbox.dead',
	'notification.remove',
	'notification.save',
	'notification.subscribe',
	'notification.unsubscribe',
	'observe.dead',
	'package.unwatch',
	'package.watch',
	'release.backfill',
	'release.checks.rerun',
	'release.checks.skip',
	'release.prepare',
	'release.prepare-set',
	'release.prepared',
	'release.publish',
	'release.push',
	'release.push.failed',
	'release.start',
	'release.start-set',
	'repository.package-tags',
	'repository.setup',
	'repository.setup.edited',
	'repository.setup.failed',
	'repository.setup.migrated',
	'repository.setup.refreshed',
	'stream.gate.restore',
	'stream.gate.skip',
	'token.issued',
	'track.dead',
	'winget.failed',
	'winget.request',
	'winget.submit',
] as const;
export type AuditAction = (typeof auditActions)[number];

export interface RunAttempt {
	readonly repositoryId: number;
	readonly runId: number;
	readonly attempt: number;
}

const setupPublishingActor = 'beepboop:setup-publishing';

const systemLabels = {
	beepboop: 'Beepboop',
	winget: 'WinGet automation',
} as const satisfies Record<SystemComponent, string>;

function identifier(digits: string | undefined): number | undefined {
	const value = Number(digits);
	return digits !== undefined && Number.isSafeInteger(value) ? value : undefined;
}

function parseRun(value: string): Actor | undefined {
	const run = /^run:(?:([1-9][0-9]*):)?([1-9][0-9]*)(?::([1-9][0-9]*))?$/.exec(value);
	const runId = identifier(run?.[2]);
	if (runId === undefined) return undefined;
	if (run?.[1] === undefined && run?.[3] === undefined) return { kind: 'run', runId };
	const repositoryId = identifier(run?.[1]);
	const attempt = identifier(run?.[3]);
	return repositoryId === undefined || attempt === undefined
		? undefined
		: { kind: 'run', runId, repositoryId, attempt };
}

function parseActionStart(value: string): Actor | undefined {
	const start = /^github-actions:([\w.-]+\/[\w.-]+)#([1-9][0-9]*)$/.exec(value);
	const runId = identifier(start?.[2]);
	return start?.[1] === undefined || runId === undefined
		? undefined
		: { kind: 'action-start', repository: start[1], runId };
}

export function parseActor(value: string): Actor {
	const run = parseRun(value) ?? parseActionStart(value);
	if (run) return run;
	const setup = /^setup:(.+)$/.exec(value)?.[1];
	if (setup) return { kind: 'setup', execution: setup };
	if (value === setupPublishingActor) return { kind: 'setup-publishing' };
	const login = /^merge:([A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\[bot\])?)$/.exec(value)?.[1];
	if (login) return { kind: 'merge', login };
	const destination = /^notify:(.+)$/.exec(value)?.[1];
	if (destination) return { kind: 'notification', destination };
	const component = systemComponents.find(name => name === value);
	return component ? { kind: 'system', component } : { kind: 'admin', subject: value };
}

export function formatActor(actor: Actor): string {
	switch (actor.kind) {
		case 'admin':
			return actor.subject;
		case 'run':
			return actor.repositoryId === undefined
				? `run:${actor.runId}`
				: `run:${actor.repositoryId}:${actor.runId}:${actor.attempt}`;
		case 'system':
			return actor.component;
		case 'setup':
			return `setup:${actor.execution}`;
		case 'setup-publishing':
			return setupPublishingActor;
		case 'merge':
			return `merge:${actor.login}`;
		case 'notification':
			return `notify:${actor.destination}`;
		case 'action-start':
			return `github-actions:${actor.repository}#${actor.runId}`;
	}
}

export function runActor(run: RunAttempt): string {
	return formatActor({ kind: 'run', runId: run.runId, repositoryId: run.repositoryId, attempt: run.attempt });
}

export function actorLabel(actor: Actor): string {
	switch (actor.kind) {
		case 'run':
		case 'action-start':
			return `Workflow run ${actor.runId}`;
		case 'system':
			return systemLabels[actor.component];
		case 'setup':
		case 'setup-publishing':
			return 'Beepboop setup';
		case 'merge':
			return `Setup PR merged by ${actor.login}`;
		case 'notification':
			return 'Notification delivery';
		case 'admin':
			return 'Administrator';
	}
}

export function runRepository(target: string): string | undefined {
	return /^(?:https:\/\/github\.com\/)?([\w.-]+\/[\w.-]+)/.exec(target)?.[1];
}
