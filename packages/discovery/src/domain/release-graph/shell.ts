import { defaultNpmRegistry } from '@/discovery/domain/managers/npm.ts';
import { within } from '@/kernel/text/patterns.ts';
import { findAll, re2, splitFields } from '@/kernel/text/re2.ts';

const dryRun =
	/--dry-run(?![\w-]|=(?:false|0)\b)|\bnpm_config_dry_run=["']?(?:true|1)\b|\bcargo\s+(?:\+\S+\s+)?publish\b[^\n;&|]*\s-[a-z]*n[a-z]*\b/i;
const cargoRehearsalRegistry =
	/\bcargo\s+(?:\+\S+\s+)?publish\b[^\n;&|]*\s--(?:registry[= ]["']?(?!crates-io\b)[\w.-]|index\b)/;
const registryFlag = re2(/(?:^|\s)--(registry|repository(?:-url)?)[= ]["']?([^\s"';&|]+)/g);
const nugetUpload = re2(/\b(?:dotnet\s+nuget|nuget(?:\.exe)?)\s+push\b/i);
const nugetSource = re2(/(?:^|\s)(?:--source|-source|-s)(?:=|\s+)["']?([^\s"';&|]+)/ig);
/** A source is an address, a folder or a name from the NuGet configuration. Only the run knows a variable. */
function possiblyNugetOrg(source: string): boolean {
	if (source.includes('$') || re2(/^nuget(?:\.org)?$/i).test(source)) return true;
	const url = URL.parse(source);
	return url?.protocol === 'https:' && !url.port && re2(/^(?:[a-z]+\.)?nuget\.org$/).test(url.hostname);
}
/** The commands, without the pushes to GitHub Packages, a private feed or a folder. */
export function withoutOtherNugetFeeds(text: string): string {
	return lines(text).flatMap(line => splitFields(line, re2(/[;&|]+/))).filter(command =>
		!nugetUpload.test(command)
		|| [...findAll(command, nugetSource)].every(([, source = '']) => possiblyNugetOrg(source))
	).join('\n');
}
export function pushesToNugetOrg(command: string): boolean {
	return nugetUpload.test(command) && nugetUpload.test(withoutOtherNugetFeeds(command));
}
function rehearsing(command: string): boolean {
	const literal = command.replace(re2(/\$\{\{[^}]*\}\}/g), '');
	if (dryRun.test(literal) || cargoRehearsalRegistry.test(literal)) return true;
	for (const [, flag, value] of findAll(literal, registryFlag)) {
		if (!value) continue;
		if (flag !== 'registry' && value === 'testpypi') return true;
		const url = URL.parse(value);
		if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) continue;
		if (flag === 'registry' ? !defaultNpmRegistry(url) : url.hostname === 'test.pypi.org') return true;
	}
	return false;
}
function withoutComment(line: string): string {
	let quote = '';
	for (let index = 0; index < line.length; index++) {
		const character = line[index] ?? '';
		if (quote) {
			if (character === '\\' && quote === '"') index++;
			else if (character === quote) quote = '';
		} else if (character === '\\') {
			index++;
		} else if (character === '"' || character === "'") {
			quote = character;
		} else if (character === '#' && (index === 0 || re2(/\s/).test(line[index - 1] ?? ''))) {
			return line.slice(0, index);
		}
	}
	return line;
}
const heredoc = /<<-?\s*(['"]?)([A-Za-z_]\w*)\1/;
export function posixShell(command: string): boolean {
	return re2(/^(?:bash|sh|zsh|dash)\b/).test(command);
}
function logicalLines(text: string): string[] {
	return splitFields(text.replace(re2(/\\\r?\n\s*/g), ' '), re2(/\r?\n/)).map(line => line.trim()).filter(Boolean);
}
export function lines(text: string): string[] {
	const found: string[] = [];
	let delimiter: { word: string; run: boolean } | undefined;
	for (const raw of logicalLines(text)) {
		if (delimiter) {
			if (raw === delimiter.word) delimiter = undefined;
			else if (delimiter.run) {
				const body = withoutComment(raw).trim();
				if (body) found.push(body);
			}
			continue;
		}
		const line = withoutComment(raw).trim();
		if (!line) continue;
		found.push(line);
		const opened = heredoc.exec(line);
		if (opened && !line.includes('<<<')) {
			delimiter = { word: opened[2] ?? '', run: posixShell(line.replace(re2(/^sudo\s+/), '')) };
		}
	}
	return found;
}
function splitCommands(line: string): string[] {
	const parts: string[] = [];
	let quote = '';
	let start = 0;
	for (let index = 0; index < line.length; index++) {
		const character = line[index] ?? '';
		if (quote) {
			if (character === '\\' && quote === '"') index++;
			else if (character === quote) quote = '';
			continue;
		}
		if (character === '\\') {
			index++;
		} else if (character === '"' || character === "'") {
			quote = character;
		} else if (character === ';' || character === '|' || character === '&' && line[index + 1] === '&') {
			parts.push(line.slice(start, index).trim());
			if ((character === '|' || character === '&') && line[index + 1] === character) index++;
			start = index + 1;
		}
	}
	parts.push(line.slice(start).trim());
	return parts;
}

function parentheses(part: string): { open: number; close: number; leading: number } {
	let quote = '';
	let open = 0;
	let close = 0;
	for (let index = 0; index < part.length; index++) {
		const character = part[index] ?? '';
		if (quote) {
			if (character === '\\' && quote === '"') index++;
			else if (character === quote) quote = '';
		} else if (character === '\\') {
			index++;
		} else if (character === '"' || character === "'") {
			quote = character;
		} else if (character === '(') {
			open++;
		} else if (character === ')') {
			close++;
		}
	}
	return { open, close, leading: re2(/^\(+/).exec(part)?.[0]?.length ?? 0 };
}

export function walkDirectories(text: string, directory: string, visit: (command: string, here: string) => void): void {
	let here = within('', directory);
	const enclosing: string[] = [];
	for (const line of lines(text)) {
		for (const part of splitCommands(line)) {
			const trimmed = part.replace(re2(/^(?:if|then|elif|else|do|fi|done)\b\s*/), '').trim();
			const { open, close, leading } = parentheses(trimmed);
			const closing = Math.max(0, close - (open - leading));
			let command = trimmed.slice(leading).trim();
			for (let index = 0; index < closing; index++) command = command.replace(re2(/\)\s*$/), '').trim();
			for (let index = 0; index < leading; index++) enclosing.push(here);
			const change = re2(/^cd\s+["']?([^\s"';&|)]+)["']?$/).exec(command);
			if (change) {
				here = within(here, change[1] ?? '');
			} else if (command && !rehearsing(command)) {
				visit(command, here);
			}
			for (let index = 0; index < closing && enclosing.length; index++) here = enclosing.pop() ?? here;
		}
	}
}
const packCommand = re2(/\b(?:npm|pnpm|yarn|bun(?:\s+pm)?)\s+pack\b|\bcargo\s+(?:\+\S+\s+)?package\b/);
export function packDirectories(run: string): string[] {
	const found: string[] = [];
	walkDirectories(run, '', (line, here) => {
		if (here && packCommand.test(line)) found.push(here);
	});
	return found;
}

const logging = re2(/^(?:echo|printf)\b/);
export function executed(command: string): string[] {
	if (!logging.test(command)) return [command];
	return [...findAll(command.replace(re2(/'[^']*'/g), "''"), re2(/\$\(([^()]*)\)|`([^`]*)`/g))].map(match =>
		(match[1] ?? match[2] ?? '').trim()
	).filter(Boolean);
}

export function isolatedLines(recipe: string): string {
	return logicalLines(recipe).map(line => line.startsWith('#') ? line : `(${line})`).join('\n');
}
