import { parseGoMod, splitModulePath } from '@/discovery/domain/managers/go.ts';
import type { Package } from '@/domain/inventory.ts';
import { parentDirectory } from '@/kernel/path/relative-path.ts';
import { escapeRegExp, within } from '@/kernel/text/patterns.ts';
import { re2 } from '@/kernel/text/re2.ts';

/** A Go module that a release takes from one major version to a later one, which changes its import path. */
export interface ModuleMove {
	readonly from: string;
	readonly to: string;
	/** The path below the repository, such as `cli/v2`, for a module with a major in its path. */
	readonly local?: string;
	readonly manifest: string;
	readonly version: string;
}

function majorOf(version: string): number {
	return Number(version.split('.')[0]);
}

const majorSuffix = re2(/([/.]v)\d+$/);

function atMajor(path: string, major: number): string {
	return majorSuffix.test(path) ? path.replace(majorSuffix, `$1${major}`) : `${path}/v${major}`;
}

/** Go refuses a version whose major is not the one in the module path. */
export function fitsModulePath(pkg: Package, version: string): boolean {
	return pkg.manager !== 'go' || splitModulePath(pkg.name)?.majors.includes(majorOf(version)) !== false;
}

/** Undefined where no edit gets the module there: an earlier major, or a module that has a directory per major. */
export function moduleMove(pkg: Package, version: string): ModuleMove | undefined {
	const split = splitModulePath(pkg.name);
	const major = majorOf(version);
	if (!split || major <= Math.max(...split.majors)) return undefined;
	if (split.suffix !== undefined && pkg.manifest.split('/').at(-2) === split.suffix) return undefined;
	const directory = parentDirectory(pkg.manifest);
	return {
		from: pkg.name,
		to: atMajor(pkg.name, major),
		...(split.suffix && directory ? { local: `${directory}/${split.suffix}` } : {}),
		manifest: pkg.manifest,
		version,
	};
}

/** Go refuses to read a `go.mod` that retracts versions of another major. */
function withoutRetractions(source: string): string {
	const lines: string[] = [];
	let block = false;
	let removed = false;
	for (const line of source.split('\n')) {
		if (block) {
			block = !line.trim().startsWith(')');
			continue;
		}
		if (re2(/^\s*retract\b/).test(line)) {
			block = line.replace(re2(/\/\/.*$/), '').trimEnd().endsWith('(');
			while (lines.at(-1)?.trim().startsWith('//')) lines.pop();
			removed = true;
			continue;
		}
		if (removed && line.trim() === '' && (lines.at(-1)?.trim() ?? '') === '') continue;
		removed = false;
		lines.push(line);
	}
	return removed && lines.at(-1) !== '' ? [...lines, ''].join('\n') : lines.join('\n');
}

/** Whether a `go.mod` or `go.work` takes the module from a directory of the repository. */
function replacedLocally(source: string, module: string): boolean {
	return new RegExp(
		`^\\s*(?:replace\\s+)?["\`]?${escapeRegExp(module)}["\`]?(?:\\s+v\\S+)?\\s*=>\\s*["\`]?\\.{1,2}/`,
		'm',
	).test(source);
}

const goManifest = re2(/(?:^|\/)go\.(?:mod|work)$/);
const goContext = re2(
	/(?:pkg:golang\/|\bgo:|(?:pkg\.go\.dev|godoc\.org|proxy\.golang\.org|goreportcard\.com|sum\.golang\.org)\/(?:badge\/|report\/|lookup\/)?|-X[\s=]+["']?)$/i,
);
const goCommand = re2(/\bgo\s+(?:build|doc|get|install|list|run|test|vet)\s[^|;&]*$/);
const importEnd = /^(?:const|func|type|var)\b/m;

/**
 * A path without a major suffix can also be the address of the repository.
 * Only a mention that Go reads, or that names the module, moves with it.
 */
function namesTheModule(
	path: string,
	text: string,
	{ start, end, rest, pin }: { start: number; end: number; rest: string; pin: string },
): boolean {
	const line = text.slice(text.lastIndexOf('\n', start - 1) + 1, start);
	if (line.endsWith('://')) return false;
	if (goContext.test(line)) return true;
	if (goManifest.test(path) || goCommand.test(line) || pin) return true;
	const quoted = re2(/["'`]$/).test(line) && line.at(-1) === text[end];
	if (!quoted) return false;
	return path.endsWith('.go')
		? start < (importEnd.exec(text)?.index ?? text.length)
		: !rest && path.startsWith('.github/');
}

function movedText(path: string, source: string, move: ModuleMove, modules: readonly string[]): string {
	const { from, local, version } = move;
	const suffixed = majorSuffix.test(from);
	const major = majorOf(version);
	const mention = new RegExp(
		`(?<![\\w.-])(${escapeRegExp(from)})(?![\\w-]|\\.\\d)((?:/[\\w.~+-]+)*)`
			+ '(@v\\d+(?:\\.\\d+)*(?:-[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?|@latest)?'
			+ (goManifest.test(path) ? '(["`]?[ \\t]+v\\d\\S*)?' : '()'),
		'gi',
	);
	const text = source.replace(
		mention,
		(match: string, name: string, rest: string, pin = '', required = '', offset: number) => {
			const full = `${from}${rest}/`;
			if (modules.some(other => other.length > from.length && full.startsWith(`${other}/`))) return match;
			if (!suffixed) {
				if (re2(/^\/v(?:[2-9]|[1-9]\d+)(?:\/|$)/).test(rest)) return match;
				const end = offset + name.length + rest.length;
				if (!namesTheModule(path, source, { start: offset, end, rest, pin })) return match;
			}
			// A version rule of the stream may have written the new version already.
			const written = pin === '' || pin === '@latest' || re2(/^@v(\d+)/).exec(pin)?.[1] === String(major);
			const pinned = written ? pin : `@v${pin.includes('.') ? version : major}`;
			return atMajor(name, major) + rest + pinned + required.replace(re2(/v\d\S*$/), `v${version}`);
		},
	);
	// Only a word of its own: `cloud.google.com/go/v2` is not the module in `go/`.
	return local === undefined
		? text
		: text.replace(
			new RegExp(`(?<=(?:^|[\\s"'\`(\\[<|])/?)${escapeRegExp(local)}(?![\\w-]|\\.\\d)`, 'gm'),
			atMajor(local, major),
		);
}

/** The directory of a file and each directory above it, up to the root. */
function directoriesOf(path: string): string[] {
	const directory = parentDirectory(path);
	return directory ? [directory, ...directoriesOf(directory)] : [''];
}

export interface ModuleMover {
	/** Whether a file can name one of the modules, judged by its path. */
	readonly follows: (path: string) => boolean;
	readonly rewrite: (path: string, source: string) => string;
	/** The `go.mod` files that require a published version of a moving module, which stays valid. */
	readonly independent: readonly { readonly manifest: string; readonly move: ModuleMove }[];
}

const history = re2(/(?:^|\/)(?:changelog|changes|history|release[-_]?notes)(?:[-_.][\w.-]*)?$/i);
const generated = re2(/(?:^|\/)(?:go(?:\.work)?\.sum|(?:node_modules|vendor)\/.*)$/);

export function moduleMover(files: Readonly<Record<string, string>>, moves: readonly ModuleMove[]): ModuleMover {
	const owners = new Map<string, { module: string; requires: string[]; source: string }>();
	for (const [path, source] of Object.entries(files)) {
		const directory = re2(/^(?:(.*)\/)?go\.mod$/).exec(path);
		const parsed = directory && parseGoMod(source);
		if (parsed) owners.set(directory[1] ?? '', { ...parsed, source });
	}
	const usesPublished = (directory: string, move: ModuleMove) => {
		const owner = owners.get(directory);
		if (!owner?.requires.includes(move.from)) return false;
		const workspaces = directoriesOf(within(directory, 'go.work')).map(at => files[within(at, 'go.work')] ?? '');
		return ![owner.source, ...workspaces].some(source => replacedLocally(source, move.from));
	};
	const modules = [...owners.values()].map(owner => owner.module);
	const ownerOf = (path: string) => directoriesOf(path).find(directory => owners.has(directory));
	const movesIn = (path: string) => {
		const directory = ownerOf(path);
		return directory === undefined ? moves : moves.filter(move => !usesPublished(directory, move));
	};
	return {
		follows: path => (path.endsWith('.go') || !history.test(path)) && !generated.test(path) && movesIn(path).length > 0,
		rewrite(path, source) {
			const own = moves.some(move => move.manifest === path);
			return movesIn(path).reduce(
				(text, move) => movedText(path, text, move, modules),
				own ? withoutRetractions(source) : source,
			);
		},
		independent: [...owners.keys()].flatMap(directory =>
			moves.filter(move => usesPublished(directory, move)).map(move => ({
				manifest: within(directory, 'go.mod'),
				move,
			}))
		),
	};
}
