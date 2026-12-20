#!/usr/bin/env bun
import { cli } from '@kjanat/dreamcli';
import { adopt } from '@/cli/commands/adopt/index.ts';
import { auth } from '@/cli/commands/auth.ts';
import { executions, runs } from '@/cli/commands/executions.ts';
import { notifications } from '@/cli/commands/notifications.ts';
import { releaseCommand } from '@/cli/commands/release/index.ts';
import { releases } from '@/cli/commands/releases.ts';
import { repositories } from '@/cli/commands/repositories.ts';
import { credentials } from '@/cli/commands/secrets.ts';
import { tags } from '@/cli/commands/tags.ts';

const commonFlags = new Set(['verbose', 'server']);

export const app = cli('beepboop')
	.manifest({ from: import.meta.url })
	.links()
	.help({
		sortFlags: (a, b) => Number(commonFlags.has(a)) - Number(commonFlags.has(b)),
		groupOrder: [
			'Plan',
			'Package',
			'Release policy',
			'Preparation',
			'Publication',
			'Binary',
			'Configuration',
			'Legacy',
		],
	})
	.command(auth)
	.command(adopt)
	.command(repositories)
	.command(releaseCommand)
	.command(releases)
	.command(executions)
	.command(runs)
	.command(tags)
	.command(credentials)
	.command(notifications)
	.completions();

if (import.meta.main) await app.run();
