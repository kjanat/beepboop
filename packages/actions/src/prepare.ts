import { spawnSync } from 'node:child_process';
import {
	appendFileSync,
	closeSync,
	constants,
	existsSync,
	fstatSync,
	lstatSync,
	openSync,
	readFileSync,
	readSync,
	realpathSync,
	writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { Effect, Result } from 'effect';
import type { ActionFailure, Invalid } from '@/actions/protocol.ts';
import { attempt, refuse, required } from '@/actions/protocol.ts';
import { compactEdit, expandEdit, inlineEditLimit, maxVersionFileBytes } from '@/domain/compact-edit.ts';
import type { Edit } from '@/domain/inventory.ts';
import { array, decode, record, sha, strings, text } from '@/domain/parsing/schema-result.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import { workflowBeginPlannedEditView } from '@/domain/workflow-begin-views.ts';
import { checkoutAt, git } from '@/host/git.ts';
import { runMain } from '@/host/main.ts';
import { hasPathSegment } from '@/kernel/path/relative-path.ts';

interface Preparation {
	id: string;
	sourceSha: string;
	edits: Edit[];
	lockfiles: string[];
}

const preparationModes = ['apply', 'submit', 'combined'] as const;
type PreparationMode = (typeof preparationModes)[number];

export function preparationMode(value: string | undefined): Result.Result<PreparationMode, ActionFailure> {
	const mode = preparationModes.find(candidate => candidate === value);
	return mode ? Result.succeed(mode) : refuse('Preparation mode must be apply, submit or combined');
}

function preparation(source: string): Result.Result<Preparation, Invalid> {
	return Result.gen(function*() {
		const input = yield* record(yield* attempt((): unknown => JSON.parse(source)));
		const contextFile = input.contextFile;
		const context = typeof contextFile === 'string'
			? yield* record(yield* attempt((): unknown => JSON.parse(readFileSync(contextFile, 'utf8'))))
			: input;
		if (context.operation !== prepareOperation || !context.plan || !context.id) {
			return yield* refuse('Expected a preparation execution');
		}
		const plan = yield* record(context.plan);
		return {
			id: yield* text(context.id),
			sourceSha: yield* sha(context.sourceSha),
			edits: yield* Result.all((yield* array(plan.edits)).map(edit => decode(workflowBeginPlannedEditView, edit))),
			lockfiles: plan.lockfiles === undefined ? [] : yield* strings(plan.lockfiles),
		};
	});
}

function safe(root: string, path: string): Result.Result<string, ActionFailure> {
	if (isAbsolute(path) || hasPathSegment(path, ['..', '.git'])) {
		return refuse('Unsafe planned edit path');
	}
	return attempt(() => {
		const target = resolve(root, path), parent = realpathSync(dirname(target));
		const part = relative(root, parent);
		return {
			target,
			escapes: part === '..' || part.startsWith('../') || isAbsolute(part)
				|| existsSync(target) && lstatSync(target).isSymbolicLink(),
		};
	}).pipe(
		Result.flatMap(({ target, escapes }) =>
			escapes ? refuse('Planned edit escapes the checkout') : Result.succeed(target)
		),
	);
}

function readText(target: string): Result.Result<string, ActionFailure> {
	return attempt(() => {
		const descriptor = openSync(target, constants.O_RDONLY | constants.O_NOFOLLOW);
		try {
			const stat = fstatSync(descriptor);
			if (!stat.isFile()) throw new Error(`Expected a regular preparation file: ${target}`);
			if (stat.size > maxVersionFileBytes) throw new Error(`Preparation file exceeds 4 MiB: ${target}`);
			const bytes = new Uint8Array(stat.size + 1);
			let offset = 0;
			while (offset < bytes.length) {
				const count = readSync(descriptor, bytes, offset, bytes.length - offset, null);
				if (!count) break;
				offset += count;
			}
			if (offset !== stat.size) throw new Error(`Preparation file changed during read: ${target}`);
			return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes.subarray(0, offset));
		} finally {
			closeSync(descriptor);
		}
	});
}

function overwrite(target: string, content: string): Result.Result<void, ActionFailure> {
	return attempt(() => {
		const descriptor = openSync(target, constants.O_WRONLY | constants.O_TRUNC | constants.O_NOFOLLOW);
		try {
			writeFileSync(descriptor, content);
		} finally {
			closeSync(descriptor);
		}
	});
}

function prepare(environment: NodeJS.ProcessEnv): Result.Result<void, Invalid> {
	return Result.gen(function*() {
		const { id, sourceSha, edits, lockfiles } = yield* preparation(yield* required(environment, 'EXECUTION_CONTEXT'));
		const mode = yield* preparationMode(environment.PREPARATION_MODE);
		const workspace = yield* required(environment, 'GITHUB_WORKSPACE');
		const root = yield* attempt(() => realpathSync(workspace));
		if (!checkoutAt(root, sourceSha)) return yield* refuse('Checkout must match the planned source commit');
		if (mode !== 'submit') {
			const writes: { path: string; after: string }[] = [];
			for (const edit of edits) {
				const source = yield* readText(yield* safe(root, edit.path));
				const { after } = yield* attempt(() => expandEdit(edit, source));
				writes.push({ path: edit.path, after });
			}
			for (const edit of writes) yield* overwrite(yield* safe(root, edit.path), edit.after);
			console.log(`Applied ${edits.length} planned edits.`);
		}
		if (mode !== 'apply') {
			const result = spawnSync('git', ['diff', '--name-only', '-z', 'HEAD'], { cwd: root, encoding: 'utf8' });
			if (result.status !== 0) return yield* refuse('Cannot inspect prepared changes');
			const planned = new Map(edits.map(edit => [edit.path, edit]));
			const paths = new Set([
				...planned.keys(),
				...lockfiles,
				...result.stdout.split('\0').filter(Boolean),
			]);
			const files: ({ path: string; content: string } | { path: string; oid: string } | {
				path: string;
				splice: NonNullable<Edit['splice']>;
			})[] = [];
			for (const path of paths) {
				const target = yield* safe(root, path);
				const splice = planned.get(path)?.splice;
				if (splice) {
					// Hash the actual checkout bytes without running filters or loading the file into JS again.
					const hash = git(['hash-object', '--no-filters', '--', target], { cwd: root });
					if (!hash.ok) return yield* refuse(`Cannot hash ${path}: ${hash.error ?? hash.stderr}`);
					if (hash.stdout !== splice.afterOid) return yield* refuse(`${path} differs from the reviewed plan`);
					files.push({ path, oid: hash.stdout });
				} else {
					const content = yield* readText(target);
					if (!planned.has(path) && lockfiles.includes(path) && Buffer.byteLength(content) >= inlineEditLimit) {
						const original = spawnSync('git', ['cat-file', 'blob', `HEAD:${path}`], {
							cwd: root,
							maxBuffer: maxVersionFileBytes,
						});
						if (original.status !== 0) {
							return yield* refuse(`Cannot read lockfile ${path}: ${original.error ?? original.stderr}`);
						}
						const before = yield* attempt(() =>
							new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(original.stdout)
						);
						const lock = compactEdit({ path, before, after: content });
						if (lock.splice) {
							files.push({ path, splice: lock.splice });
							continue;
						}
					}
					files.push({ path, content });
				}
			}
			const target = join(yield* required(environment, 'RUNNER_TEMP'), `prepared-files-${id}.json`);
			const variables = yield* required(environment, 'GITHUB_ENV');
			yield* attempt(() => writeFileSync(target, JSON.stringify({ executionId: id, files }), { mode: 0o600 }));
			yield* attempt(() => appendFileSync(variables, `PREPARED_FILE=${target}\n`));
		}
	});
}

if (import.meta.main) await runMain(Effect.fromResult(prepare(process.env)));
