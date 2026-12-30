import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import type { Scope } from 'effect';
import { Data, Effect, Schema } from 'effect';
import { filled, lacking, licenseFile, readmeFile } from '@/discovery/domain/analysis/metadata-fields.ts';
import { normalizedNugetVersion } from '@/discovery/domain/managers/nuget-version.ts';
import { nugetPackOptions } from '@/domain/nuget-pack.ts';
import type { LedgerEntry, LedgerManager, LedgerPackage } from '@/domain/publication-ledger-protocol.ts';
import {
	claimStep,
	deprecatedLedgerPackageChannel,
	ledgerManagers,
	nextStep,
	publishRunnerPaths,
	publishWaitMinutes,
	releasedState,
	settledStep,
} from '@/domain/publication-ledger-protocol.ts';
import { publisherAuth, registryVariables } from '@/domain/publisher-auth.ts';
import { terminate } from '@/host/process.ts';
import { mask } from '@/host/workflow-commands.ts';
import { sha256Hex } from '@/kernel/crypto/sha256.ts';
import { attemptWith, awaitWith, errorMessage, failWith } from '@/kernel/errors/refusal.ts';
import { decodeWith } from '@/kernel/schema/decode.ts';
import type { Contract, Decoded } from '@/kernel/schema/structs.ts';
import { decodeSync, mutableArray, mutableRecord, mutableStruct } from '@/kernel/schema/structs.ts';
import { re2, splitFields } from '@/kernel/text/re2.ts';
import {
	npmManifest,
	npmMissing,
	nugetMissing,
	pythonArchiveLicensed,
	pythonMissing,
} from '@/publication/runner/metadata.ts';

export class RunnerFailure extends Data.TaggedError('RunnerFailure')<{
	readonly message: string;
	readonly stage?: 'spawn';
}> {}

function runnerFailure(message: string): RunnerFailure {
	return new RunnerFailure({ message });
}

const fail = failWith(runnerFailure);
const attempt = attemptWith(runnerFailure);
const attemptAsync = awaitWith(runnerFailure);

export interface Command {
	code: number;
	stdout: string;
	output: string;
}
export interface Runner<E> {
	executionId: string;
	registryAuth?: 'auto' | 'job';
	credentials: Record<string, string>;
	provenance: boolean;
	tarballs?: string;
	call(path: `/api/workflow/${string}`, body: unknown): Effect.Effect<unknown, E>;
	run(command: string[], options: { cwd: string; env?: Record<string, string> }): Effect.Effect<Command, RunnerFailure>;
	sleep(milliseconds: number): Effect.Effect<void>;
	exists(path: string): boolean;
	now(): number;
	log(line: string): void;
}
interface Artifact {
	digest: string;
	files: string[];
	missing: string[];
}

const longestWait = publishWaitMinutes * 60_000;
const workspacePackers: readonly { readonly lockfiles: readonly string[]; readonly command: readonly string[] }[] = [
	{ lockfiles: ['bun.lock', 'bun.lockb'], command: ['bun', 'pm', 'pack', '--destination'] },
	{ lockfiles: ['pnpm-lock.yaml'], command: ['pnpm', 'pack', '--pack-destination'] },
];
const packageAttempts = 8;

function sha256(path: string): Effect.Effect<string, RunnerFailure> {
	return Effect.fromResult(attempt(() => readFileSync(path))).pipe(
		Effect.flatMap(bytes => attemptAsync(() => sha256Hex(bytes))),
	);
}

function scratch(name: string): Effect.Effect<string, RunnerFailure, Scope.Scope> {
	return Effect.acquireRelease(
		Effect.sync(() =>
			attempt(() =>
				mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), `beepboop-${name.replace(re2(/[^\w.-]+/g), '-')}-`))
			)
		).pipe(Effect.flatMap(Effect.fromResult)),
		directory => Effect.sync(() => rmSync(directory, { recursive: true, force: true })),
	);
}

const cargoMetadata = mutableStruct({
	target_directory: Schema.String,
	packages: mutableArray(mutableStruct({
		name: Schema.String,
		description: Schema.optional(Schema.NullOr(Schema.String)),
		license: Schema.optional(Schema.NullOr(Schema.String)),
		license_file: Schema.optional(Schema.NullOr(Schema.String)),
		repository: Schema.optional(Schema.NullOr(Schema.String)),
	})),
});
const secretValues = mutableRecord(Schema.String, Schema.String);
const tarball = mutableStruct({
	filename: Schema.String,
	integrity: Schema.String,
	files: mutableArray(mutableStruct({ path: Schema.String })),
});
const packed = Schema.mutable(Schema.TupleWithRest(Schema.Tuple([tarball]), [tarball]));

function checked(runner: Runner<unknown>, command: string[], cwd: string): Effect.Effect<string, RunnerFailure> {
	return runner.run(command, { cwd }).pipe(Effect.flatMap(result =>
		result.code === 0
			? Effect.succeed(result.stdout)
			: fail(`${command.slice(0, 2).join(' ')} exited ${result.code}\n${result.output.trim()}`)
	));
}

function packedManifest(
	runner: Runner<unknown>,
	file: string,
): Effect.Effect<Decoded<typeof npmManifest>, RunnerFailure> {
	return checked(runner, ['tar', '-xzOf', file, 'package/package.json'], '.').pipe(
		Effect.flatMap(packaged => Effect.fromResult(attempt(() => decodeSync(npmManifest, JSON.parse(packaged))))),
	);
}

function tarballIndex(runner: Runner<unknown>): Effect.Effect<Map<string, string>, RunnerFailure> {
	return Effect.gen(function*() {
		const index = new Map<string, string>();
		if (!runner.tarballs) return index;
		const directory = resolve(runner.tarballs);
		const names = yield* Effect.fromResult(
			attempt(() => readdirSync(directory).filter(name => name.endsWith('.tgz')).sort()),
		);
		for (const name of names) {
			const file = join(directory, name);
			const manifest = yield* packedManifest(runner, file);
			const key = `${String(manifest.name)}@${String(manifest.version)}`;
			if (index.has(key)) return yield* fail(`${runner.tarballs} holds two tarballs for ${key}`);
			index.set(key, file);
		}
		return index;
	});
}

function prebuilt(runner: Runner<unknown>, file: string): Effect.Effect<Artifact, RunnerFailure> {
	return Effect.gen(function*() {
		const listing = yield* checked(runner, ['tar', '-tzf', file], '.');
		const files = listing.split('\n').map(line => line.trim().replace(re2(/^package\//), ''))
			.filter(line => line !== '' && !line.endsWith('/'));
		const manifest = yield* packedManifest(runner, file);
		const bytes = yield* Effect.fromResult(attempt(() => readFileSync(file)));
		return {
			digest: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
			files: [file],
			missing: npmMissing(files, manifest),
		};
	});
}

function build(
	runner: Runner<unknown>,
	pkg: LedgerPackage,
	toolchain: Effect.Effect<void, RunnerFailure>,
	tarballs: ReadonlyMap<string, string>,
): Effect.Effect<Artifact, RunnerFailure, Scope.Scope> {
	return Effect.gen(function*() {
		const dir = dirname(pkg.manifest);
		if (pkg.manager === 'cargo') {
			yield* toolchain;
			const metadata = yield* checked(runner, [
				'cargo',
				'metadata',
				'--format-version',
				'1',
				'--no-deps',
				'--manifest-path',
				pkg.manifest,
			], '.');
			const target = yield* Effect.fromResult(attempt(() => decodeSync(cargoMetadata, JSON.parse(metadata))));
			const listed = yield* checked(runner, ['cargo', 'package', '--list', '--manifest-path', pkg.manifest], '.');
			const own = target.packages.find(entry => entry.name === pkg.name);
			const lines = listed.split('\n').map(line => line.trim());
			const missing = lacking({
				README: lines.some(line => readmeFile.test(line)),
				description: filled(own?.description),
				license: filled(own?.license) || filled(own?.license_file),
				'a license file': lines.some(line =>
					licenseFile.test(line) || (own?.license_file && [own.license_file, basename(own.license_file)].includes(line))
				),
				repository: filled(own?.repository),
			});
			yield* checked(runner, ['cargo', 'package', '--manifest-path', pkg.manifest, '--locked'], '.');
			const file = join(target.target_directory, 'package', `${pkg.name}-${pkg.version}.crate`);
			return { digest: yield* sha256(file), files: [file], missing };
		}
		if (pkg.manager === 'pypi') {
			const out = yield* scratch(pkg.name);
			yield* checked(runner, ['uv', 'build', '--project', dir, '--out-dir', out], '.');
			const files = yield* Effect.fromResult(attempt(() => readdirSync(out).sort().map(file => join(out, file))));
			const sdist = files.find(file => file.endsWith('.tar.gz')) ?? files[0];
			if (!sdist) return yield* fail(`uv build produced no distribution for ${pkg.name}`);
			const metadata = yield* checked(
				runner,
				sdist.endsWith('.tar.gz')
					? ['tar', '-xzOf', sdist, `${basename(sdist, '.tar.gz')}/PKG-INFO`]
					: ['unzip', '-p', sdist, '*.dist-info/METADATA'],
				'.',
			);
			const listings = yield* Effect.forEach(
				files,
				file =>
					checked(runner, file.endsWith('.tar.gz') ? ['tar', '-tzf', file] : ['unzip', '-Z1', file], '.').pipe(
						Effect.map(listing => pythonArchiveLicensed(file, listing.split('\n').map(line => line.trim()))),
					),
			);
			return { digest: yield* sha256(sdist), files, missing: pythonMissing(metadata, listings.includes(true)) };
		}
		if (pkg.manager === 'nuget') {
			const out = yield* scratch(pkg.name);
			yield* checked(runner, ['dotnet', 'pack', pkg.manifest, ...nugetPackOptions, '--output', out], '.');
			const written = yield* Effect.fromResult(attempt(() => readdirSync(out).sort()));
			const expected = `${pkg.name}.${normalizedNugetVersion(pkg.version)}.nupkg`;
			const name = written.find(entry => entry.toLowerCase() === expected.toLowerCase());
			if (!name) return yield* fail(`dotnet pack wrote ${written.join(', ') || 'no files'}, not ${expected}`);
			const file = join(out, name);
			const nuspec = yield* checked(runner, ['unzip', '-p', file, '*.nuspec'], '.');
			const missing = yield* Effect.fromResult(attempt(() => nugetMissing(nuspec)));
			return { digest: yield* sha256(file), files: [file], missing };
		}
		const tarball = tarballs.get(`${pkg.name}@${pkg.version}`);
		if (tarball) return yield* prebuilt(runner, tarball);
		if (pkg.generated) {
			return yield* fail(
				runner.tarballs
					? `${runner.tarballs} holds no tarball for ${pkg.name} ${pkg.version}`
					: `${pkg.name} is generated; pass its tarball through the npm-tarballs input`,
			);
		}
		const out = yield* scratch(pkg.name);
		const packer = workspacePackers.find(({ lockfiles }) => lockfiles.some(file => runner.exists(file)));
		if (packer) {
			yield* checked(runner, [...packer.command, out], dir);
			const written = yield* Effect.fromResult(attempt(() => readdirSync(out).filter(name => name.endsWith('.tgz'))));
			const [file, ...extra] = written;
			if (!file || extra.length) {
				return yield* fail(`${packer.command.join(' ')} wrote ${written.length} tarballs for ${pkg.name}`);
			}
			return yield* prebuilt(runner, join(out, file));
		}
		const output = yield* checked(runner, ['npm', 'pack', '--json', '--pack-destination', out], dir);
		const start = output.startsWith('[') ? 0 : output.lastIndexOf('\n[') + 1;
		const [first] = yield* Effect.fromResult(attempt(() => decodeSync(packed, JSON.parse(output.slice(start)))));
		const file = join(out, first.filename);
		const manifest = yield* packedManifest(runner, file);
		const missing = npmMissing(first.files.map(entry => entry.path), manifest);
		return { digest: first.integrity, files: [file], missing };
	});
}

const publishCommands = {
	cargo: ['cargo', 'publish'],
	pypi: ['uv', 'publish'],
	npm: ['npm', 'publish'],
	nuget: ['dotnet', 'nuget', 'push'],
} as const satisfies Record<LedgerManager, readonly string[]>;

function publishesTo(manager: LedgerManager, argv: readonly string[]): boolean {
	return publishCommands[manager].every((word, index) => argv[index] === word);
}

function publishCommand(
	pkg: LedgerPackage,
	artifact: Artifact,
	provenance: boolean,
): { command: string[]; cwd: string } {
	const publish = publishCommands[pkg.manager];
	if (pkg.manager === 'cargo') {
		return { command: [...publish, '--manifest-path', pkg.manifest, '--locked', '--no-verify'], cwd: '.' };
	}
	if (pkg.manager === 'pypi') {
		return { command: [...publish, '--check-url', 'https://pypi.org/simple/', ...artifact.files], cwd: '.' };
	}
	if (pkg.manager === 'nuget') {
		return { command: [...publish, ...artifact.files, '--source', 'https://api.nuget.org/v3/index.json'], cwd: '.' };
	}
	return {
		command: [
			...publish,
			...artifact.files,
			'--access',
			'public',
			...(pkg.distTag ? ['--tag', pkg.distTag] : []),
			...(provenance ? ['--provenance'] : []),
		],
		cwd: dirname(pkg.manifest),
	};
}

const httpDate = String.raw`, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT`;
const retryAfter = re2(`try again after ((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)${httpDate})`, 'i');
const retryHeader = re2(String.raw`retry-after:\s*(\d+|[A-Z][a-z]{2}${httpDate})`, 'i');

type Report =
	| { outcome: 'published' }
	| { outcome: 'failed'; message: string; stage?: 'credentials' | 'spawn' | undefined }
	| { outcome: 'rate-limited'; retryAfter?: string };

function diagnostic(output: string): string {
	const printed = splitFields(output.trim(), re2(/\r?\n/));
	// dotnet prints its whole help text after an error.
	const help = printed.findIndex(line => line.startsWith('Usage: dotnet '));
	const lines = help > 0 ? printed.slice(0, help) : printed;
	const start = lines.findIndex(line => re2(/^npm (?:error|ERR!)\s/i).test(line));
	if (start < 0) return lines.slice(-20).join('\n');
	const errors = lines.slice(start).filter(line => !re2(/^npm notice\b/i).test(line));
	return (errors.length > 20 ? [...errors.slice(0, 10), '…', ...errors.slice(-10)] : errors).join('\n');
}

function classify(result: Command): Report {
	if (result.code === 0) return { outcome: 'published' };
	if (re2(/\b429\b|too many requests/i).test(result.output)) {
		const after = retryAfter.exec(result.output)?.[1] ?? retryHeader.exec(result.output)?.[1];
		return { outcome: 'rate-limited', ...(after ? { retryAfter: after } : {}) };
	}
	return { outcome: 'failed', message: diagnostic(result.output) || `exited ${result.code}` };
}

const registryNames = new Set<string>(Object.values(registryVariables).flat());

export function commandEnvironment(
	argv: string[],
	ambient: Record<string, string | undefined>,
	mapped: Record<string, string> = {},
) {
	const env = { ...ambient };
	for (const manager of ledgerManagers) {
		const names = registryVariables[manager];
		if (!publishesTo(manager, argv) || names.some(name => mapped[name] !== undefined)) {
			for (const name of names) delete env[name];
		}
	}
	return { ...env, ...mapped };
}

/** `dotnet nuget push` takes its key only from the command line. */
export function commandArguments(argv: string[], env: Record<string, string | undefined>): string[] {
	const key = env[registryVariables.nuget[0]];
	return key && publishesTo('nuget', argv) ? [...argv, '--api-key', key] : argv;
}

const credentialValues = (response: unknown) =>
	decodeWith(secretValues, response, () => runnerFailure('Beepboop returned an invalid credentials response'));

export const publicationEnvironment = Effect.fnUntraced(function*<E>(
	runner: Pick<Runner<E>, 'executionId' | 'registryAuth' | 'credentials' | 'call'>,
	pkg: Pick<LedgerPackage, 'manager' | 'purl'>,
) {
	const variables = registryVariables[pkg.manager];
	const mappings = Object.entries(runner.credentials).filter(([name]) =>
		!registryNames.has(name)
		|| variables.some(variable => variable === name)
	);
	const aliases = [...new Set(mappings.map(([, alias]) => alias))];
	const env: Record<string, string> = {};
	if (aliases.length) {
		const granted = yield* runner.call(publishRunnerPaths.credentials, { executionId: runner.executionId, aliases });
		const values = yield* credentialValues(granted);
		for (const value of Object.values(values)) yield* mask(value);
		for (const [name, alias] of mappings) {
			const value = values[alias];
			if (value === undefined) return yield* fail(`No credential was returned for ${name}`);
			env[name] = value;
		}
	}
	// Each claim can have a different token, even within the same registry.
	if (runner.registryAuth !== 'job' && publisherAuth(pkg.manager) && !variables.some(name => env[name] !== undefined)) {
		const granted = yield* runner.call(publishRunnerPaths.credentials, {
			executionId: runner.executionId,
			aliases: [],
			purl: pkg.purl,
			registryToken: true,
		});
		const { token, bootstrap } = yield* credentialValues(granted);
		const value = token ?? bootstrap;
		if (value) {
			yield* mask(value);
			for (const name of variables) env[name] = value;
		}
	}
	const npm = env.NODE_AUTH_TOKEN ?? env.NPM_TOKEN;
	if (npm) env['npm_config_//registry.npmjs.org/:_authToken'] = npm;
	return env;
});

export function publishPackages<E>(runner: Runner<E>): Effect.Effect<LedgerEntry[], E | RunnerFailure> {
	const step = <S extends Contract>(path: `/api/workflow/publish/${string}`, schema: S, body: object) =>
		runner.call(path, { executionId: runner.executionId, ...body }).pipe(
			Effect.tap(value =>
				Effect.sync(() => {
					const deprecated = deprecatedLedgerPackageChannel(value);
					if (deprecated) runner.log(`::warning::${deprecated}`);
				})
			),
			Effect.flatMap(value =>
				Effect.fromResult(attempt((): Decoded<S> => decodeSync(schema, value))).pipe(
					Effect.mapError(() => new RunnerFailure({ message: `Beepboop answered ${path} with an unknown step` })),
				)
			),
		);
	const next = () => step(publishRunnerPaths.next, nextStep, {});
	const claim = (pkg: LedgerPackage, digest: string) =>
		step(publishRunnerPaths.claim, claimStep, { purl: pkg.purl, digest });
	const report = (pkg: LedgerPackage, outcome: Report) =>
		step(publishRunnerPaths.report, settledStep, {
			purl: pkg.purl,
			...outcome,
			...(outcome.outcome === 'published' ? { moveOn: true } : {}),
		});
	const show = (entry: LedgerEntry) => `${entry.state}${'error' in entry ? ` (${entry.error})` : ''}`;
	const deadline = runner.now() + longestWait;
	const sleep = (until: number, reason: string) =>
		Effect.gen(function*() {
			const wait = until - runner.now();
			runner.log(`${reason}; waiting ${Math.ceil(Math.max(0, wait) / 1000)}s`);
			if (wait > 0) yield* runner.sleep(wait);
		});
	const pause = (until: number, reason: string) =>
		until > deadline ? Effect.succeed(false) : sleep(until, reason).pipe(Effect.as(true));
	let installed = false;
	const toolchain = Effect.gen(function*() {
		if (installed || !['rust-toolchain.toml', 'rust-toolchain'].some(file => runner.exists(file))) return;
		yield* checked(runner, ['rustup', 'toolchain', 'install'], '.');
		installed = true;
	});
	const one = (pkg: LedgerPackage, tarballs: ReadonlyMap<string, string>) =>
		Effect.gen(function*() {
			runner.log(`Building ${pkg.name} ${pkg.version}`);
			const built = yield* Effect.result(build(runner, pkg, toolchain, tarballs));
			if (built._tag === 'Failure') {
				const reported = yield* report(pkg, { outcome: 'failed', message: built.failure.message });
				if (reported.kind === 'settled') runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
				return;
			}
			const artifact = built.success;
			if (artifact.missing.length && !pkg.force) {
				const reported = yield* report(pkg, {
					outcome: 'failed',
					message: `The ${pkg.name} ${pkg.version} package lacks ${artifact.missing.join(', ')}`,
				});
				if (reported.kind === 'settled') runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
				return;
			}
			for (;;) {
				const claimed = yield* claim(pkg, artifact.digest);
				if (claimed.kind === 'publish') break;
				if (claimed.kind === 'settled') {
					runner.log(`${pkg.name} ${pkg.version}: ${show(claimed.entry)}`);
					return;
				}
				if (!(yield* pause(claimed.until, claimed.reason))) return;
			}
			const environment = yield* Effect.result(publicationEnvironment(runner, pkg));
			if (environment._tag === 'Failure') {
				const reported = yield* report(pkg, {
					outcome: 'failed',
					stage: 'credentials',
					message: `Could not resolve publication credentials: ${errorMessage(environment.failure)}`,
				});
				runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
				return;
			}
			const { command, cwd } = publishCommand(pkg, artifact, runner.provenance);
			runner.log(`Publishing ${pkg.name} ${pkg.version}`);
			const result = yield* Effect.result(runner.run(command, { cwd, env: environment.success }));
			const reported = yield* report(
				pkg,
				result._tag === 'Success'
					? classify(result.success)
					: { outcome: 'failed', message: result.failure.message, stage: result.failure.stage },
			);
			runner.log(`${pkg.name} ${pkg.version}: ${show(reported.entry)}`);
		}).pipe(Effect.scoped);
	return Effect.gen(function*() {
		const tarballs = yield* tarballIndex(runner);
		const tries = new Map<string, number>();
		for (;;) {
			const handed = yield* next();
			if (handed.kind === 'done') {
				for (const entry of handed.entries) {
					if (!entry.required || releasedState(entry.state)) runner.log(`${entry.purl}: ${show(entry)}`);
				}
				return handed.entries;
			}
			if (handed.kind === 'wait') {
				if (yield* pause(handed.until, handed.reason)) continue;
				return yield* fail(`${handed.reason}; the next attempt is due after this run`);
			}
			const count = (tries.get(handed.package.purl) ?? 0) + 1;
			if (count > packageAttempts) return yield* fail(`${handed.package.purl} did not settle in this run`);
			tries.set(handed.package.purl, count);
			yield* one(handed.package, tarballs);
		}
	});
}

export function requireAll(entries: LedgerEntry[]): Effect.Effect<void, RunnerFailure> {
	const missing = entries.filter(entry => entry.required && !releasedState(entry.state));
	if (!missing.length) return Effect.void;
	const details = missing.map(entry =>
		`${entry.purl} [${entry.state}]${'error' in entry ? `\n${diagnostic(entry.error)}` : ''}`
	);
	if (
		missing.some(entry => 'error' in entry && re2(/npm (?:error|ERR!) code TLOG_CREATE_ENTRY_ERROR/i).test(entry.error))
	) {
		details.push(
			'npm could not record publish provenance. Check https://status.npmjs.org/ before retrying the failed publish job.',
		);
	}
	return fail(
		[`${missing.length} required publication${missing.length === 1 ? '' : 's'} did not publish:`, ...details].join(
			'\n',
		),
	);
}

export function publicRepository(privateValue: string | undefined): boolean {
	return privateValue === 'false';
}

export function command(argv: string[], options: { cwd: string; env?: Record<string, string> }) {
	return Effect.acquireUseRelease(
		Effect.try({
			try: () => {
				const env = commandEnvironment(argv, process.env, options.env);
				return Bun.spawn(commandArguments(argv, env), { cwd: options.cwd, env, stdout: 'pipe', stderr: 'pipe' });
			},
			// Only acquisition proves no upload started. Stream errors need registry reconciliation.
			catch: cause => new RunnerFailure({ stage: 'spawn', message: errorMessage(cause) }),
		}),
		child => attemptAsync(async (): Promise<Command> => {
			const chunks: string[] = [], out: string[] = [];
			const drain = async (stream: ReadableStream<Uint8Array>, sink: NodeJS.WriteStream, own?: string[]) => {
				const decoder = new TextDecoder();
				for await (const chunk of stream) {
					sink.write(chunk);
					const text = decoder.decode(chunk, { stream: true });
					chunks.push(text);
					own?.push(text);
				}
			};
			await Promise.all([drain(child.stdout, process.stdout, out), drain(child.stderr, process.stderr)]);
			return { code: await child.exited, stdout: out.join(''), output: chunks.join('') };
		}),
		terminate,
	);
}
