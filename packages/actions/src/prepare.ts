import { spawnSync } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { Effect, Result } from 'effect';
import { applyEdits, preparationTarget, preparedLock, readText } from '@/actions/preparation-files.ts';
import type { ActionFailure, Invalid } from '@/actions/protocol.ts';
import { attempt, refuse, required } from '@/actions/protocol.ts';
import type { RequestOf, Routes } from '@/contract/routes.ts';
import { isLockfile } from '@/domain/catalog.ts';
import type { Edit } from '@/domain/inventory.ts';
import { array, decode, record, sha, strings, text } from '@/domain/parsing/schema-result.ts';
import { prepareOperation } from '@/domain/release-operation.ts';
import { workflowBeginPlannedEditView } from '@/domain/workflow-begin-views.ts';
import { checkoutAt, git } from '@/host/git.ts';
import { runMain } from '@/host/main.ts';

interface Preparation {
	id: string;
	contextFile?: string;
	sourceSha: string;
	edits: Edit[];
	lockfiles?: string[];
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
			contextFile: typeof contextFile === 'string' ? contextFile : undefined,
			sourceSha: yield* sha(context.sourceSha),
			edits: yield* Result.all((yield* array(plan.edits)).map(edit => decode(workflowBeginPlannedEditView, edit))),
			lockfiles: plan.lockfiles === undefined ? undefined : yield* strings(plan.lockfiles),
		};
	});
}

function prepare(environment: NodeJS.ProcessEnv): Result.Result<void, Invalid> {
	return Result.gen(function*() {
		const { id, sourceSha, edits, lockfiles, contextFile } = yield* preparation(
			yield* required(environment, 'EXECUTION_CONTEXT'),
		);
		const mode = yield* preparationMode(environment.PREPARATION_MODE);
		const workspace = yield* required(environment, 'GITHUB_WORKSPACE');
		const root = yield* attempt(() => realpathSync(workspace));
		if (!checkoutAt(root, sourceSha)) return yield* refuse('Checkout must match the planned source commit');
		if (mode !== 'submit') {
			yield* attempt(() => applyEdits(root, edits, contextFile));
			console.log(`Applied ${edits.length} planned edits.`);
		}
		if (mode !== 'apply') {
			const result = spawnSync('git', ['diff', '--name-only', '-z', 'HEAD'], { cwd: root, encoding: 'utf8' });
			if (result.status !== 0) return yield* refuse('Cannot inspect prepared changes');
			const planned = new Map(edits.map(edit => [edit.path, edit]));
			const paths = new Set([
				...planned.keys(),
				...(lockfiles ?? []),
				...result.stdout.split('\0').filter(Boolean),
			]);
			const files: RequestOf<Routes['workflowPrepared']>['files'] = [];
			// Reserve room in the 1 MiB JSON envelope for the planned files and their metadata.
			let lockBudget = 256 * 1024;
			for (const path of paths) {
				// Older plans discover changed lockfiles from the checkout. The server checks the pinned source.
				if (!planned.has(path) && !(lockfiles?.includes(path) ?? isLockfile(path))) {
					return yield* refuse(`Prepared file is outside the release plan: ${path}`);
				}
				const target = yield* attempt(() => preparationTarget(root, path));
				const splice = planned.get(path)?.splice;
				if (splice) {
					// Hash the actual checkout bytes without running filters or loading the file into JS again.
					const hash = git(['hash-object', '--no-filters', '--', target], { cwd: root });
					if (!hash.ok) return yield* refuse(`Cannot hash ${path}: ${hash.error ?? hash.stderr}`);
					if (hash.stdout !== splice.afterOid) return yield* refuse(`${path} differs from the reviewed plan`);
					files.push({ path, oid: hash.stdout });
				} else if (!planned.has(path)) {
					const file = yield* attempt(() => preparedLock(root, sourceSha, path, target, lockBudget));
					lockBudget -= Buffer.byteLength(JSON.stringify(file));
					files.push(file);
				} else {
					files.push({ path, content: yield* attempt(() => readText(target)) });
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
