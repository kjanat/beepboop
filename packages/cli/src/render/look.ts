import type { Colors, Out } from '@kjanat/dreamcli';
import { osc8, visibleWidth } from '@kjanat/dreamcli';
import { Effect } from 'effect';
import { destinationLabels, destinationsOf, isManagerName } from '@/domain/catalog.ts';
import { githubWebOrigin } from '@/github/origins.ts';
import { re2 } from '@/kernel/text/re2.ts';

export type State = 'published' | 'waiting' | 'attention' | 'failed' | 'skipped';

export interface Look {
	state(state: State, text: string): string;
	mark(state: State): string;
	pkg(name: string): string;
	version(version: string): string;
	sha(sha: string): string;
	id(id: string): string;
	link(url: string, label?: string): string;
	commit(repository: string, sha: string): string;
	execution(origin: string, id: string): string;
	heading(text: string): string;
	note(text: string): string;
}

const marks: Record<State, string> = { published: '✔', waiting: '◷', attention: '▲', failed: '✖', skipped: '○' };

export function githubUrl(repository: string, ...segments: string[]) {
	const path = segments.flatMap(segment => segment.split('/')).map(encodeURIComponent).join('/');
	return new URL(path, `${githubWebOrigin}/${repository}/`).href;
}

export function releaseLookOf(out: Out): Look {
	return look(out.color, out.isHyperlinkSupported);
}

export function look(colors: Colors, hyperlinks: boolean): Look {
	const link = (url: string, label = url) => {
		const plain = label === url ? url : `${label} (${url})`;
		return colors.underline(colors.blue(hyperlinks ? osc8(url, label) : plain));
	};
	const tint: Record<State, (text: string) => string> = {
		published: colors.green,
		waiting: colors.yellow,
		attention: colors.yellow,
		failed: colors.red,
		skipped: colors.gray,
	};
	return {
		state: (state, text) => tint[state](text),
		mark: state => tint[state](marks[state]),
		pkg: name => colors.bold(colors.cyan(name)),
		version: version => colors.magenta(version),
		sha: sha => colors.blue(short(sha)),
		id: id => colors.blue(short(id)),
		link,
		commit: (repository, sha) => link(githubUrl(repository, 'commit', sha), short(sha)),
		execution: (origin, id) => {
			const url = new URL('/executions', origin);
			url.searchParams.set('execution', id);
			url.hash = encodeURIComponent(id);
			return link(url.href, short(id));
		},
		heading: text => colors.bold(text),
		note: text => colors.dim(text),
	};
}

export function short(value: string): string {
	return re2(/^[0-9a-f]{13,}$/).test(value) ? value.slice(0, 12) : value;
}

export function lookOf(out: Out): Look {
	return look(out.color, out.isHyperlinkSupported && out.color.isColorSupported);
}

export function step<A, E>(
	out: Out,
	text: string,
	work: Effect.Effect<A, E>,
	succeed: (value: A) => string,
): Effect.Effect<A, E> {
	return Effect.suspend(() => {
		const spinner = out.spinner(text, { concurrent: true });
		return work.pipe(
			Effect.tap(value => Effect.sync(() => spinner.succeed(succeed(value)))),
			Effect.tapError(() => Effect.sync(() => spinner.fail(text))),
		);
	});
}

export function registryOf(manager: string): string {
	if (!isManagerName(manager)) return manager;
	const [primary] = destinationsOf(manager);
	return primary ? destinationLabels[primary] : manager;
}

function columns(out: Out) {
	return out.isTTY && out.terminalSize?.columns ? out.terminalSize.columns : undefined;
}

export function line(out: Out, text: string): void {
	const width = columns(out);
	out.log(width ? Bun.wrapAnsi(text, width, { hard: true }) : text);
}

export function section(out: Out, title: string): void {
	line(out, `\n${out.color.bold(title)}`);
}

export function notice(out: Out, state: 'attention' | 'failed', text: string): void {
	const look = lookOf(out);
	line(out, `${look.mark(state)} ${text}`);
}

export function changes(
	out: Out,
	edits: readonly {
		path: string;
		before: string;
		after: string;
		splice?: { offset: number; remove: number; artifact?: { size: number; digest: string } };
	}[],
	mode: 'summary' | 'compact' | 'diff',
): void {
	if (!edits.length) return;
	section(out, 'Changes');
	for (const { path, before, after, splice } of edits) {
		if (mode === 'summary') {
			const mark = before || splice ? out.color.yellow('~') : out.color.green('+');
			line(out, `${mark} ${path}`);
			continue;
		}
		if (splice) line(out, `${path} — excerpt at byte ${splice.offset}, replacing ${splice.remove} bytes`);
		if (splice?.artifact) line(out, `Replacement: ${splice.artifact.size} bytes, SHA-256 ${splice.artifact.digest}`);
		const patch = Bun.diff.createPatch(before, after, {
			oldFileName: before ? `a/${path}` : '/dev/null',
			newFileName: `b/${path}`,
			context: mode === 'compact' ? 1 : 3,
		});
		if (!patch) continue;
		for (const row of patch.slice(0, -1).split('\n')) {
			if (row.startsWith('+')) out.log(out.color.green(row));
			else if (row.startsWith('-')) out.log(out.color.red(row));
			else if (row.startsWith('@@')) out.log(out.color.cyan(row));
			else out.log(row);
		}
	}
}

export function table(out: Out, rows: readonly Record<string, string>[]) {
	const [first] = rows;
	if (!first) return;
	const width = columns(out);
	if (!width || out.jsonMode) return out.table(rows);
	const keys = Object.keys(first);
	const required = keys.reduce(
		(total, key) => total + rows.reduce((max, row) => Math.max(max, visibleWidth(row[key] ?? '')), visibleWidth(key)),
		2 * (keys.length - 1),
	);
	if (required <= width) return out.table(rows, keys.map(key => ({ key, header: out.color.dim(key) })));

	for (const [index, row] of rows.entries()) {
		if (index) out.log('');
		for (const [key, value] of Object.entries(row)) {
			if (value) line(out, `${out.color.dim(key)}  ${value}`);
		}
	}
}

export const publication = {
	'approved-in-beepboop': 'Publish manually in Beepboop',
	'version-pr-merged': 'Publish after merge and passing checks',
	'version-commit-pushed': 'Publish after a signed version push and passing checks',
};
