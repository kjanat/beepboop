#!/usr/bin/env bun
import { openSync, writeSync } from 'node:fs';
import { ReadStream } from 'node:tty';
import { cli } from '@kjanat/dreamcli';
import { createTerminalPrompter } from '@kjanat/dreamcli/prompt';
import { createNodeAdapter } from '@kjanat/dreamcli/runtime';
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

// Keep stdin for credential values. Other commands use redirected stdin to opt out of prompts.
function credentialPrompter() {
	if (process.stdin.isTTY || process.platform === 'win32') return;
	// Boolean global flags such as --json can precede the command.
	if (process.argv.slice(2).find(arg => !arg.startsWith('-')) !== 'credentials') return;
	let fd: number;
	try {
		fd = openSync('/dev/tty', 'r+');
	} catch (error) {
		if (error instanceof Error && 'code' in error && ['ENXIO', 'ENOENT', 'EACCES'].includes(String(error.code))) return;
		throw error;
	}
	const input = createNodeAdapter({
		stdin: new ReadStream(fd),
		stdout: process.stdout,
		stderr: process.stderr,
		argv: process.argv,
		env: process.env,
		platform: process.platform,
		cwd: process.cwd,
		exit: process.exit,
	});
	return createTerminalPrompter(input.stdin, text => writeSync(fd, text), input);
}

export function run() {
	return app.run({ prompter: credentialPrompter() });
}

if (import.meta.main) await run();
