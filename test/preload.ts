import { setDefaultTimeout } from 'bun:test';
import { installAstroRuntime } from '@root/test/support/astro.ts';
import { repositoryVariablesIn } from '@root/test/support/git-environment.ts';

const inherited = repositoryVariablesIn(process.env);
if (inherited.length) {
	throw new Error(
		`Tests spawn git, and ${
			inherited.join(', ')
		} would point it at this repository. Run them through \`bun run test\`, which starts bun test without these variables.`,
	);
}

installAstroRuntime();
setDefaultTimeout(50_000);
