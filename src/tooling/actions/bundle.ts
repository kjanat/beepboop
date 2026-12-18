import { join, resolve } from 'node:path';
import { Effect } from 'effect';
import { re2 } from '@/kernel/text/re2.ts';
import { bundleRuntime, entrypoints, runtimeEnvironment } from '@/tooling/actions/runtime-bundle.ts';
import { attempt, attemptPromise, checkArguments, main, refuse, temporaryDirectory } from '@/tooling/runtime.ts';

const verify = Effect.scoped(Effect.gen(function*() {
	const output = yield* temporaryDirectory('beepboop-actions-');
	yield* bundleRuntime(output);
	yield* attemptPromise(() =>
		Bun.write(join(output, 'package.json'), Bun.file(join(import.meta.dir, '../../../package.json')))
	);
	for (const entry of entrypoints) {
		const probe = yield* attempt(() =>
			Bun.spawnSync(['bun', join(output, `${entry}.ts`)], {
				cwd: output,
				env: runtimeEnvironment(output),
				stdout: 'pipe',
				stderr: 'pipe',
			})
		);
		const report = `${probe.stdout.toString()}${probe.stderr.toString()}`;
		if (re2(/Cannot find (module|package)/).test(report)) {
			return yield* refuse(`actions/runtime/${entry}.ts failed to load dependencies: ${report.trim()}`);
		}
		if (entry === 'client' && (probe.exitCode === 0 || !report.includes('Unknown Beepboop action mode'))) {
			return yield* refuse(`The bundled action client did not reject its missing mode: ${report.trim()}`);
		}
	}
	console.log(`Bundled ${entrypoints.length} Actions runtime entrypoints with Bun auto-install`);
}));

await main(Effect.gen(function*() {
	const { values, positionals } = yield* checkArguments(true);
	if (values.check) return yield* verify;
	const [output] = positionals;
	if (!output) return yield* refuse('Expected an output directory or --check');
	yield* bundleRuntime(resolve(output));
}));
